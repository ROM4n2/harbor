package auth

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"harbor/server/internal/db"
	"harbor/server/internal/httperr"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const (
	sessionContextKey = "harbor_session"
	auditWriteTimeout = 5 * time.Second
)

// AuditEntry describes an audit log event persisted independently of request cancellation.
type AuditEntry struct {
	ActorID    uuid.NullUUID
	Action     string
	TargetType string
	TargetID   string
	IPHash     string
	Result     string
	Detail     map[string]any
}

// RequireAuth enforces a valid signed session cookie backed by Redis (Fail-Closed on Redis outage).
func RequireAuth(store *SessionStore, logger *slog.Logger) gin.HandlerFunc {
	return func(c *gin.Context) {
		if store == nil {
			httperr.WriteError(c, logger, httperr.ServiceUnavailable("session_store_unavailable", "authentication service unavailable", errors.New("nil session store")))
			return
		}
		sessionID, ok := store.ReadSessionCookie(c.Request)
		if !ok {
			httperr.WriteError(c, logger, httperr.Unauthorized("authentication required", nil))
			return
		}

		sess, err := store.Get(c.Request.Context(), sessionID)
		if errors.Is(err, ErrSessionNotFound) {
			httperr.WriteError(c, logger, httperr.Unauthorized("session expired or revoked", err))
			return
		}
		if err != nil {
			httperr.WriteError(c, logger, httperr.ServiceUnavailable("session_store_unavailable", "authentication service temporarily unavailable", err))
			return
		}

		c.Set(sessionContextKey, sess)
		c.Next()
	}
}

// RequireRole restricts access to sessions holding one of the allowed roles.
func RequireRole(logger *slog.Logger, roles ...string) gin.HandlerFunc {
	allowed := make(map[string]struct{}, len(roles))
	for _, r := range roles {
		allowed[r] = struct{}{}
	}
	return func(c *gin.Context) {
		sess, ok := CurrentSession(c)
		if !ok {
			httperr.WriteError(c, logger, httperr.Unauthorized("authentication required", nil))
			return
		}
		if _, match := allowed[sess.Role]; !match {
			httperr.WriteError(c, logger, httperr.Forbidden("insufficient permissions", nil))
			return
		}
		c.Next()
	}
}

// CurrentSession retrieves the authenticated session stored by RequireAuth.
func CurrentSession(c *gin.Context) (Session, bool) {
	if c == nil {
		return Session{}, false
	}
	v, ok := c.Get(sessionContextKey)
	if !ok {
		return Session{}, false
	}
	sess, ok := v.(Session)
	return sess, ok
}

// RecordAudit persists an audit event using a detached context with a 5s bounded timeout.
func RecordAudit(ctx context.Context, q db.Querier, entry AuditEntry) error {
	if q == nil {
		return errors.New("audit querier must not be nil")
	}
	detailBytes := []byte("{}")
	if len(entry.Detail) > 0 {
		encoded, err := json.Marshal(entry.Detail)
		if err != nil {
			return fmt.Errorf("marshal audit detail: %w", err)
		}
		detailBytes = encoded
	}

	if ctx == nil {
		ctx = context.Background()
	}
	auditCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), auditWriteTimeout)
	defer cancel()

	_, err := q.InsertAuditLog(auditCtx, db.InsertAuditLogParams{
		ActorID:    entry.ActorID,
		Action:     entry.Action,
		TargetType: entry.TargetType,
		TargetID:   entry.TargetID,
		IpHash:     entry.IPHash,
		Result:     entry.Result,
		DetailJson: detailBytes,
	})
	if err != nil {
		return fmt.Errorf("insert audit log: %w", err)
	}
	return nil
}

// HashIP hashes a client IP with a deployment salt so raw IPs are not stored in audit_logs.
func HashIP(ip, salt string) string {
	sum := sha256.Sum256([]byte(salt + ":" + ip))
	return hex.EncodeToString(sum[:16])
}
