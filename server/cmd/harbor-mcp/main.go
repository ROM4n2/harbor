package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"harbor/server/internal/mcp"

	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	defaultAPIBaseURL       = "http://127.0.0.1:18080"
	defaultWebHealthURL     = "http://127.0.0.1:8081/healthz"
	defaultBackupStatusFile = "/var/backups/harbor/latest-status.json"
	defaultNginxErrorLog    = "/srv/harbor/logs/nginx/error.log"
	shutdownCloseTimeout    = 3 * time.Second
)

type envLookup func(string) (string, bool)

func main() {
	if err := run(context.Background(), os.LookupEnv, os.Stdin, os.Stdout, os.Stderr); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, "harbor-mcp: %v\n", err)
		os.Exit(1)
	}
}

func run(parentCtx context.Context, lookup envLookup, stdin io.Reader, stdout, stderr io.Writer) error {
	logger := slog.New(slog.NewJSONHandler(stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))

	dsn := envString(lookup, "HARBOR_MCP_DATABASE_URL", "")
	if dsn == "" {
		return errors.New("missing required configuration HARBOR_MCP_DATABASE_URL (must use harbor_ro credentials)")
	}

	toolsCfg := mcp.ToolsConfig{
		APIBaseURL:       envString(lookup, "HARBOR_MCP_API_BASE_URL", defaultAPIBaseURL),
		WebHealthURL:     envString(lookup, "HARBOR_MCP_WEB_HEALTH_URL", defaultWebHealthURL),
		BackupStatusFile: envString(lookup, "HARBOR_MCP_BACKUP_STATUS_FILE", defaultBackupStatusFile),
		NginxErrorLog:    envString(lookup, "HARBOR_MCP_NGINX_ERROR_LOG", defaultNginxErrorLog),
	}
	if err := toolsCfg.Validate(); err != nil {
		return err
	}

	sigCtx, stop := signal.NotifyContext(parentCtx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	pool, err := openReadOnlyPool(sigCtx, dsn)
	if err != nil {
		return err
	}
	defer func() {
		if closeErr := closeWithDetachedTimeout(sigCtx, shutdownCloseTimeout, func(context.Context) {
			pool.Close()
		}); closeErr != nil {
			logger.Error("pgxpool close exceeded detached timeout", "error", closeErr)
		}
	}()

	srv, err := mcp.NewServer(mcp.NewPGReadOnlyDB(pool), toolsCfg, logger)
	if err != nil {
		return err
	}

	logger.Info("harbor-mcp stdio server started")
	err = srv.Serve(sigCtx, stdin, stdout)
	stop()
	if err != nil && errors.Is(err, context.Canceled) {
		logger.Info("harbor-mcp shut down cleanly on signal")
		return nil
	}
	return err
}

func envString(lookup envLookup, key, fallback string) string {
	if lookup == nil {
		return fallback
	}
	if val, ok := lookup(key); ok {
		trimmed := strings.TrimSpace(val)
		if trimmed != "" {
			return trimmed
		}
	}
	return fallback
}

func openReadOnlyPool(ctx context.Context, dsn string) (*pgxpool.Pool, error) {
	poolCfg, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		return nil, fmt.Errorf("parse HARBOR_MCP_DATABASE_URL: %w", err)
	}
	poolCfg.MaxConns = 2
	poolCfg.MinConns = 0
	poolCfg.MaxConnLifetime = 5 * time.Minute
	poolCfg.MaxConnIdleTime = 1 * time.Minute
	poolCfg.ConnConfig.ConnectTimeout = 3 * time.Second

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return nil, fmt.Errorf("create read-only postgres pool: %w", err)
	}
	return pool, nil
}

// closeWithDetachedTimeout runs fn with a context detached from parentCtx
// cancellation and bounded by timeout, ensuring graceful teardown on EOF/SIGINT/SIGTERM.
func closeWithDetachedTimeout(parentCtx context.Context, timeout time.Duration, fn func(context.Context)) error {
	closeCtx, cancel := context.WithTimeout(context.WithoutCancel(parentCtx), timeout)
	defer cancel()

	done := make(chan struct{})
	go func() {
		defer close(done)
		fn(closeCtx)
	}()

	select {
	case <-done:
		return nil
	case <-closeCtx.Done():
		return closeCtx.Err()
	}
}
