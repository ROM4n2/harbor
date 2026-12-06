package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"harbor/server/internal/api"
	"harbor/server/internal/auth"
	"harbor/server/internal/config"
	"harbor/server/internal/db"
	"harbor/server/internal/media"
	"harbor/server/internal/migrate"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

func main() {
	if err := run(os.Args[1:], os.LookupEnv, os.Stdout, os.Stderr); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "harbor-api: %v\n", err)
		os.Exit(1)
	}
}

func run(args []string, lookup config.LookupFunc, stdout, stderr io.Writer) error {
	cmd := "serve"
	rest := args
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		cmd = args[0]
		rest = args[1:]
	}

	switch cmd {
	case "serve":
		return runServe(lookup, stdout)
	case "migrate":
		return runMigrate(lookup, stdout)
	case "seed-user":
		return runSeedUser(rest, lookup, stdout, stderr)
	default:
		return fmt.Errorf("unknown subcommand %q (expected serve, migrate, or seed-user)", cmd)
	}
}

func buildHTTPServer(cfg config.Config, handler http.Handler) *http.Server {
	return &http.Server{
		Addr:              cfg.ListenAddr,
		Handler:           handler,
		ReadHeaderTimeout: cfg.ReadHeaderTimeout,
		ReadTimeout:       cfg.ReadTimeout,
		WriteTimeout:      cfg.WriteTimeout,
		IdleTimeout:       cfg.IdleTimeout,
	}
}

func runServe(lookup config.LookupFunc, stdout io.Writer) error {
	gin.SetMode(gin.ReleaseMode)

	cfg, err := config.LoadFromEnv(lookup)
	if err != nil {
		return err
	}
	logger := slog.New(slog.NewJSONHandler(stdout, &slog.HandlerOptions{Level: slog.LevelInfo}))

	ctx := context.Background()
	pool, err := openPGPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	if err := migrate.ApplyUp(ctx, pool); err != nil {
		return fmt.Errorf("apply startup migrations: %w", err)
	}

	rdb := redis.NewClient(buildRedisOptions(cfg.RedisAddr, cfg.RedisPassword))
	defer func() { _ = rdb.Close() }()

	store, err := media.NewLocalStore(cfg.MediaRoot)
	if err != nil {
		return err
	}

	sessions := auth.NewSessionStore(rdb, auth.SessionConfig{
		Secret:       cfg.SessionSecret,
		CookieName:   "harbor_session",
		CookieDomain: cfg.CookieDomain,
		CookieSecure: cfg.CookieSecure,
		TTL:          cfg.SessionTTL,
	})
	limiter := auth.NewLoginLimiter(rdb, cfg.LoginMaxAttempts, cfg.LoginWindow)
	usernameLimiter := auth.NewUsernameLoginLimiter(rdb)
	proc := media.NewProcessor(cfg.DecodeConcurrency, cfg.WatermarkText)

	router, err := api.NewRouterChecked(api.Deps{
		Config:          cfg,
		Logger:          logger,
		Querier:         db.New(pool),
		TxRunner:        &api.PGXTxRunner{Pool: pool},
		DBPinger:        api.NewPGPinger(pool),
		RedisPinger:     api.NewRedisPinger(rdb),
		Sessions:        sessions,
		Limiter:         limiter,
		UsernameLimiter: usernameLimiter,
		Processor:       proc,
		Store:           store,
		IPHashSalt:      cfg.SessionSecret,
	})
	if err != nil {
		return fmt.Errorf("configure HTTP router: %w", err)
	}

	srv := buildHTTPServer(cfg, router)
	errCh := make(chan error, 1)
	go func() {
		logger.Info("harbor-api listening", "addr", cfg.ListenAddr)
		if serveErr := srv.ListenAndServe(); serveErr != nil && !errors.Is(serveErr, http.ErrServerClosed) {
			errCh <- serveErr
			return
		}
		errCh <- nil
	}()

	sigCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	select {
	case serveErr := <-errCh:
		return serveErr
	case <-sigCtx.Done():
		logger.Info("shutdown signal received, draining HTTP connections")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
		defer cancel()
		if err := srv.Shutdown(shutdownCtx); err != nil {
			_ = srv.Close()
			return fmt.Errorf("graceful shutdown: %w", err)
		}
		return <-errCh
	}
}

func runMigrate(lookup config.LookupFunc, stdout io.Writer) error {
	dbURL, ok := lookup("HARBOR_DATABASE_URL")
	if !ok || strings.TrimSpace(dbURL) == "" {
		return errors.New("missing required configuration HARBOR_DATABASE_URL")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	pool, err := openPGPool(ctx, strings.TrimSpace(dbURL))
	if err != nil {
		return err
	}
	defer pool.Close()

	if err := migrate.ApplyUp(ctx, pool); err != nil {
		return err
	}
	_, _ = fmt.Fprintln(stdout, "migrations applied successfully")
	return nil
}

func runSeedUser(args []string, lookup config.LookupFunc, stdout, stderr io.Writer) error {
	fs := flag.NewFlagSet("seed-user", flag.ContinueOnError)
	fs.SetOutput(stderr)

	defaultUser, _ := lookup("HARBOR_SEED_USERNAME")
	defaultRole, _ := lookup("HARBOR_SEED_ROLE")
	password, _ := lookup("HARBOR_SEED_PASSWORD")

	username := fs.String("username", defaultUser, "Whitelist username")
	role := fs.String("role", defaultRole, "Whitelist role (owner|partner)")
	if err := fs.Parse(args); err != nil {
		return err
	}

	dbURL, ok := lookup("HARBOR_DATABASE_URL")
	if !ok || strings.TrimSpace(dbURL) == "" {
		return errors.New("missing required configuration HARBOR_DATABASE_URL")
	}
	if strings.TrimSpace(*username) == "" || strings.TrimSpace(*role) == "" || password == "" {
		return errors.New("username, role, and password are required")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	pool, err := openPGPool(ctx, strings.TrimSpace(dbURL))
	if err != nil {
		return err
	}
	defer pool.Close()

	var revoker auth.SessionRevoker
	if redisAddr, ok := lookup("HARBOR_REDIS_ADDR"); ok && strings.TrimSpace(redisAddr) != "" {
		redisPassword, _ := lookup("HARBOR_REDIS_PASSWORD")
		sessionTTL := 24 * time.Hour
		if rawTTL, ok := lookup("HARBOR_SESSION_TTL"); ok && strings.TrimSpace(rawTTL) != "" {
			if parsedTTL, err := time.ParseDuration(strings.TrimSpace(rawTTL)); err == nil && parsedTTL > 0 {
				sessionTTL = parsedTTL
			}
		}
		rdb := redis.NewClient(buildRedisOptions(strings.TrimSpace(redisAddr), strings.TrimSpace(redisPassword)))
		defer func() { _ = rdb.Close() }()
		revoker = auth.NewSessionStore(rdb, auth.SessionConfig{TTL: sessionTTL})
	}

	if _, err := auth.SeedWhitelistUserWithRevoke(ctx, db.New(pool), revoker, *username, *role, password); err != nil {
		return err
	}
	_, _ = fmt.Fprintf(stdout, "seeded whitelist user %q (%s)\n", strings.TrimSpace(*username), strings.TrimSpace(*role))
	return nil
}

func buildPGPoolConfig(dsn string) (*pgxpool.Config, error) {
	poolCfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse HARBOR_DATABASE_URL: %w", err)
	}
	poolCfg.MaxConns = 10
	poolCfg.MinConns = 1
	poolCfg.MaxConnLifetime = 30 * time.Minute
	poolCfg.MaxConnIdleTime = 5 * time.Minute
	poolCfg.HealthCheckPeriod = 1 * time.Minute
	return poolCfg, nil
}

func buildRedisOptions(addr, password string) *redis.Options {
	return &redis.Options{
		Addr:         addr,
		Password:     password,
		DialTimeout:  3 * time.Second,
		ReadTimeout:  3 * time.Second,
		WriteTimeout: 3 * time.Second,
	}
}

func openPGPool(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	poolCfg, err := buildPGPoolConfig(dsn)
	if err != nil {
		return nil, err
	}
	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return nil, fmt.Errorf("create postgres pool: %w", err)
	}
	return pool, nil
}
