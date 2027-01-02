package api

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"strings"
	"time"

	"harbor/server/internal/auth"
	"harbor/server/internal/config"
	"harbor/server/internal/db"
	"harbor/server/internal/httperr"
	"harbor/server/internal/media"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

// TxRunner executes database mutations inside a single transaction.
type TxRunner interface {
	WithTx(ctx context.Context, fn func(q db.Querier) error) error
	WithArtworkTx(ctx context.Context, artworkID uuid.UUID, fn func(q db.Querier) error) error
}

// Pinger checks readiness of a backend dependency.
type Pinger interface {
	Ping(ctx context.Context) error
}

// PGXTxRunner adapts *pgxpool.Pool to TxRunner.
type PGXTxRunner struct {
	Pool *pgxpool.Pool
}

// WithTx runs fn inside a PostgreSQL transaction and rolls back cleanly on error.
func (r *PGXTxRunner) WithTx(ctx context.Context, fn func(q db.Querier) error) error {
	if r == nil || r.Pool == nil {
		return errors.New("postgres pool is nil")
	}
	tx, err := r.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		rollbackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rollbackCtx)
	}()

	q := db.New(r.Pool).WithTx(tx)
	if err := fn(q); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// WithArtworkTx locks the target artwork row FOR UPDATE and runs fn inside a transaction.
func (r *PGXTxRunner) WithArtworkTx(ctx context.Context, artworkID uuid.UUID, fn func(q db.Querier) error) error {
	if r == nil || r.Pool == nil {
		return errors.New("postgres pool is nil")
	}
	tx, err := r.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		rollbackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rollbackCtx)
	}()

	var lockedID uuid.UUID
	if err := tx.QueryRow(ctx, `SELECT id FROM artworks WHERE id = $1 FOR UPDATE`, artworkID).Scan(&lockedID); err != nil {
		return err
	}
	q := db.New(r.Pool).WithTx(tx)
	if err := fn(q); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

type pgPoolPinger struct {
	pool *pgxpool.Pool
}

func (p pgPoolPinger) Ping(ctx context.Context) error {
	if p.pool == nil {
		return errors.New("postgres pool is nil")
	}
	return p.pool.Ping(ctx)
}

// NewPGPinger wraps *pgxpool.Pool as a Pinger.
func NewPGPinger(pool *pgxpool.Pool) Pinger {
	return pgPoolPinger{pool: pool}
}

type redisPinger struct {
	rdb interface {
		Ping(context.Context) *redis.StatusCmd
	}
}

func (p redisPinger) Ping(ctx context.Context) error {
	if p.rdb == nil {
		return errors.New("redis client is nil")
	}
	return p.rdb.Ping(ctx).Err()
}

// NewRedisPinger wraps *redis.Client as a Pinger.
func NewRedisPinger(rdb *redis.Client) Pinger {
	return redisPinger{rdb: rdb}
}

// Deps holds all runtime dependencies for the HTTP router.
type Deps struct {
	Config          config.Config
	Logger          *slog.Logger
	Querier         db.Querier
	TxRunner        TxRunner
	DBPinger        Pinger
	RedisPinger     Pinger
	Sessions        *auth.SessionStore
	Limiter         *auth.LoginLimiter
	UsernameLimiter *auth.LoginLimiter
	Processor       *media.Processor
	Store           media.MediaStore
	IPHashSalt      string
}

// NewRouter builds the Gin engine and panics if TrustedProxies configuration is invalid.
func NewRouter(deps Deps) *gin.Engine {
	r, err := NewRouterChecked(deps)
	if err != nil {
		panic(err)
	}
	return r
}

// NewRouterChecked builds the Gin engine and returns an error on invalid proxy configuration.
func NewRouterChecked(deps Deps) (*gin.Engine, error) {
	if deps.Logger == nil {
		deps.Logger = slog.Default()
	}

	r := gin.New()
	if err := r.SetTrustedProxies(deps.Config.TrustedProxies); err != nil {
		return nil, err
	}
	r.Use(httperr.RequestIDMiddleware(), accessLogMiddleware(deps), httperr.SafeRecovery(deps.Logger), auth.RequireSameOrigin(deps.Logger))

	r.GET("/healthz", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok"})
	})
	r.GET("/readyz", readyHandler(deps))

	v1 := r.Group("/api/v1")
	v1.GET("/meta/limits", metaLimitsHandler(deps))
	v1.GET("/public/artworks", listPublicArtworksHandler(deps))

	authGroup := v1.Group("/auth")
	authGroup.POST("/login", loginHandler(deps))

	protected := v1.Group("")
	protected.Use(auth.RequireAuth(deps.Sessions, deps.Logger))
	protected.POST("/auth/logout", logoutHandler(deps))
	protected.POST("/auth/logout-all", logoutAllHandler(deps))
	protected.GET("/auth/me", meHandler(deps))
	game := protected.Group("/game", auth.RequireRole(deps.Logger, "owner", "partner"))
	game.GET("", gameHandler(deps))
	game.POST("", gameHandler(deps))
	game.GET("/assets/:id", gameAssetHandler(deps))
	game.GET("/assets/:id/:asset", gameChapterAssetHandler(deps))

	protected.GET("/artworks", listAllArtworksHandler(deps))
	protected.POST("/artworks", createArtworkHandler(deps))
	protected.PATCH("/artworks/:id", updateArtworkHandler(deps))
	protected.DELETE("/artworks/:id", deleteArtworkHandler(deps))
	protected.GET("/media/:id", serveMediaHandler(deps))

	ownerOnly := protected.Group("")
	ownerOnly.Use(auth.RequireRole(deps.Logger, "owner"))
	ownerOnly.GET("/audit-logs", listAuditLogsHandler(deps))

	return r, nil
}

// clientIP extracts the real client IP using a single trust rule: forwarded headers
// (X-Real-IP, then right-most untrusted X-Forwarded-For entry) are ONLY honored when
// the immediate TCP peer (c.RemoteIP()) matches trustedProxies.
func clientIP(c *gin.Context, trustedProxies []string) string {
	remote := strings.TrimSpace(c.RemoteIP())
	if !isTrustedProxyIP(remote, trustedProxies) {
		return remote
	}
	if realIP := strings.TrimSpace(c.GetHeader("X-Real-IP")); realIP != "" {
		if addr, err := netip.ParseAddr(realIP); err == nil {
			return addr.Unmap().String()
		}
	}
	if xff := strings.TrimSpace(c.GetHeader("X-Forwarded-For")); xff != "" {
		parts := strings.Split(xff, ",")
		for i := len(parts) - 1; i >= 0; i-- {
			candidate := strings.TrimSpace(parts[i])
			if addr, err := netip.ParseAddr(candidate); err == nil {
				normalized := addr.Unmap().String()
				if !isTrustedProxyIP(normalized, trustedProxies) {
					return normalized
				}
			}
		}
	}
	return remote
}

func isTrustedProxyIP(remote string, trustedProxies []string) bool {
	addr, err := netip.ParseAddr(remote)
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	for _, entry := range trustedProxies {
		entry = strings.TrimSpace(entry)
		if prefix, err := netip.ParsePrefix(entry); err == nil {
			if prefix.Contains(addr) {
				return true
			}
			continue
		}
		if trusted, err := netip.ParseAddr(entry); err == nil && trusted.Unmap() == addr {
			return true
		}
	}
	return false
}

func accessLogMiddleware(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		start := time.Now()
		c.Next()
		latencyMs := float64(time.Since(start).Microseconds()) / 1000.0
		ip := clientIP(c, deps.Config.TrustedProxies)
		deps.Logger.Info("http access",
			"request_id", httperr.RequestID(c),
			"method", c.Request.Method,
			"path", c.Request.URL.Path,
			"status", c.Writer.Status(),
			"latency_ms", latencyMs,
			"ip_hash", auth.HashIP(ip, deps.IPHashSalt),
		)
	}
}

func readyHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Second)
		defer cancel()

		if deps.DBPinger == nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("db_unavailable", "database not configured", nil))
			return
		}
		if err := deps.DBPinger.Ping(ctx); err != nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("db_unavailable", "database unavailable", err))
			return
		}
		if deps.RedisPinger == nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("redis_unavailable", "redis not configured", nil))
			return
		}
		if err := deps.RedisPinger.Ping(ctx); err != nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("redis_unavailable", "redis unavailable", err))
			return
		}
		c.JSON(http.StatusOK, gin.H{"status": "ready"})
	}
}

func isNoRows(err error) bool {
	if err == nil {
		return false
	}
	return errors.Is(err, pgx.ErrNoRows) || strings.Contains(err.Error(), "no rows")
}

func classifyDBError(err error) error {
	if err == nil {
		return nil
	}
	var appErr *httperr.AppError
	if errors.As(err, &appErr) {
		return appErr
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return httperr.ServiceUnavailable("db_timeout", "database request timed out", err)
	}
	var netErr net.Error
	if errors.As(err, &netErr) {
		return httperr.ServiceUnavailable("db_network_error", "database temporarily unavailable", err)
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		if strings.HasPrefix(pgErr.Code, "08") || strings.HasPrefix(pgErr.Code, "53") || strings.HasPrefix(pgErr.Code, "57") {
			return httperr.ServiceUnavailable("db_transient", "database temporarily unavailable", err)
		}
		if strings.HasPrefix(pgErr.Code, "22") || strings.HasPrefix(pgErr.Code, "23") {
			return httperr.BadRequest("invalid_data", "request violates data constraints", err)
		}
	}
	return httperr.Internal("internal server error", err)
}
