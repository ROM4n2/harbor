package api

import (
	"net/http"
	"net/netip"
	"strings"
	"time"

	"harbor/server/internal/auth"
	"harbor/server/internal/httperr"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

// loginClientIP prefers the proxy-overwritten X-Real-IP; inside the trusted proxy chain the
// direct peer is used instead of client-controlled X-Forwarded-For when that header is absent.
func loginClientIP(c *gin.Context, trustedProxies []string) string {
	if realIP := strings.TrimSpace(c.GetHeader("X-Real-IP")); realIP != "" {
		return realIP
	}
	remote := strings.TrimSpace(c.RemoteIP())
	if isTrustedProxyIP(remote, trustedProxies) {
		return remote
	}
	return c.ClientIP()
}

func isTrustedProxyIP(remote string, trustedProxies []string) bool {
	addr, err := netip.ParseAddr(remote)
	if err != nil {
		return false
	}
	for _, entry := range trustedProxies {
		entry = strings.TrimSpace(entry)
		if prefix, err := netip.ParsePrefix(entry); err == nil {
			if prefix.Contains(addr) {
				return true
			}
			continue
		}
		if trusted, err := netip.ParseAddr(entry); err == nil && trusted == addr {
			return true
		}
	}
	return false
}

func loginHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		var req loginRequest
		if err := c.ShouldBindJSON(&req); err != nil {
			httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_json", "invalid login payload", err))
			return
		}
		username := strings.TrimSpace(req.Username)
		if username == "" || req.Password == "" {
			httperr.WriteError(c, deps.Logger, httperr.BadRequest("missing_credentials", "username and password are required", nil))
			return
		}

		loginIP := loginClientIP(c, deps.Config.TrustedProxies)
		ipHash := auth.HashIP(loginIP, deps.IPHashSalt)
		limitKey := loginIP + ":" + username

		if deps.Limiter == nil || deps.UsernameLimiter == nil || deps.Sessions == nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("auth_unavailable", "authentication service unavailable", nil))
			return
		}

		rateLimited := func(retryAfter time.Duration) {
			recordAuditBestEffort(c, deps, auth.AuditEntry{
				Action:     "auth.login",
				TargetType: "user",
				TargetID:   username,
				IPHash:     ipHash,
				Result:     "rate_limited",
			})
			httperr.WriteError(c, deps.Logger, httperr.TooManyRequests("too many login attempts, please try again later", retryAfter, nil))
		}

		allowed, retryAfter, err := deps.Limiter.Allow(c.Request.Context(), limitKey)
		if err != nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("rate_limiter_unavailable", "authentication service temporarily unavailable", err))
			return
		}
		if !allowed {
			rateLimited(retryAfter)
			return
		}

		allowed, retryAfter, err = deps.UsernameLimiter.Allow(c.Request.Context(), username)
		if err != nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("rate_limiter_unavailable", "authentication service temporarily unavailable", err))
			return
		}
		if !allowed {
			rateLimited(retryAfter)
			return
		}

		user, err := deps.Querier.GetUserByUsername(c.Request.Context(), username)
		if err != nil {
			if isNoRows(err) {
				recordAuditBestEffort(c, deps, auth.AuditEntry{
					Action:     "auth.login",
					TargetType: "user",
					TargetID:   username,
					IPHash:     ipHash,
					Result:     "denied",
				})
				httperr.WriteError(c, deps.Logger, httperr.Unauthorized("invalid username or password", nil))
				return
			}
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}

		if !user.IsActive {
			recordAuditBestEffort(c, deps, auth.AuditEntry{
				Action:     "auth.login",
				TargetType: "user",
				TargetID:   username,
				IPHash:     ipHash,
				Result:     "denied",
			})
			httperr.WriteError(c, deps.Logger, httperr.Unauthorized("invalid username or password", nil))
			return
		}

		ok, verifyErr := auth.VerifyPassword(req.Password, user.PasswordHash)
		if verifyErr != nil || !ok {
			recordAuditBestEffort(c, deps, auth.AuditEntry{
				ActorID:    uuid.NullUUID{UUID: user.ID, Valid: true},
				Action:     "auth.login",
				TargetType: "user",
				TargetID:   user.ID.String(),
				IPHash:     ipHash,
				Result:     "denied",
			})
			httperr.WriteError(c, deps.Logger, httperr.Unauthorized("invalid username or password", verifyErr))
			return
		}

		if err := deps.Limiter.Reset(c.Request.Context(), limitKey); err != nil {
			deps.Logger.Warn("failed to reset login rate limit", "error", err)
		}
		if err := deps.UsernameLimiter.Reset(c.Request.Context(), username); err != nil {
			deps.Logger.Warn("failed to reset username login rate limit", "error", err)
		}

		sess, err := deps.Sessions.Create(c.Request.Context(), user)
		if err != nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("session_store_unavailable", "authentication service temporarily unavailable", err))
			return
		}

		deps.Sessions.SetSessionCookie(c.Writer, sess.ID)
		recordAuditBestEffort(c, deps, auth.AuditEntry{
			ActorID:    uuid.NullUUID{UUID: user.ID, Valid: true},
			Action:     "auth.login",
			TargetType: "user",
			TargetID:   user.ID.String(),
			IPHash:     ipHash,
			Result:     "ok",
		})

		c.JSON(http.StatusOK, gin.H{
			"user": gin.H{
				"id":       user.ID.String(),
				"username": user.Username,
				"role":     user.Role,
			},
		})
	}
}

func logoutHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		sess, ok := auth.CurrentSession(c)
		if !ok {
			httperr.WriteError(c, deps.Logger, httperr.Unauthorized("authentication required", nil))
			return
		}
		if err := deps.Sessions.Revoke(c.Request.Context(), sess.ID); err != nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("session_store_unavailable", "failed to revoke session", err))
			return
		}
		deps.Sessions.ClearSessionCookie(c.Writer)
		recordAuditBestEffort(c, deps, auth.AuditEntry{
			ActorID:    uuid.NullUUID{UUID: sess.UserID, Valid: true},
			Action:     "auth.logout",
			TargetType: "session",
			TargetID:   sess.UserID.String(),
			IPHash:     auth.HashIP(c.ClientIP(), deps.IPHashSalt),
			Result:     "ok",
		})
		c.JSON(http.StatusOK, gin.H{"ok": true})
	}
}

func logoutAllHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		sess, ok := auth.CurrentSession(c)
		if !ok {
			httperr.WriteError(c, deps.Logger, httperr.Unauthorized("authentication required", nil))
			return
		}
		if err := deps.Sessions.RevokeAllForUser(c.Request.Context(), sess.UserID); err != nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("session_store_unavailable", "failed to revoke all sessions", err))
			return
		}
		deps.Sessions.ClearSessionCookie(c.Writer)
		recordAuditBestEffort(c, deps, auth.AuditEntry{
			ActorID:    uuid.NullUUID{UUID: sess.UserID, Valid: true},
			Action:     "auth.logout_all",
			TargetType: "user",
			TargetID:   sess.UserID.String(),
			IPHash:     auth.HashIP(c.ClientIP(), deps.IPHashSalt),
			Result:     "ok",
		})
		c.JSON(http.StatusOK, gin.H{"ok": true})
	}
}

func meHandler() gin.HandlerFunc {
	return func(c *gin.Context) {
		sess, ok := auth.CurrentSession(c)
		if !ok {
			c.AbortWithStatus(http.StatusUnauthorized)
			return
		}
		c.JSON(http.StatusOK, gin.H{
			"user": gin.H{
				"id":       sess.UserID.String(),
				"username": sess.Username,
				"role":     sess.Role,
			},
		})
	}
}

func recordAuditBestEffort(c *gin.Context, deps Deps, entry auth.AuditEntry) {
	if deps.Querier == nil {
		return
	}
	if err := auth.RecordAudit(c.Request.Context(), deps.Querier, entry); err != nil {
		deps.Logger.Error("audit log write failed", "action", entry.Action, "error", err)
	}
}
