package auth

import (
	"log/slog"
	"net/http"
	"net/url"
	"strings"

	"harbor/server/internal/httperr"

	"github.com/gin-gonic/gin"
)

// RequireSameOrigin rejects unsafe HTTP methods whose Origin (or Referer fallback)
// does not match the request's scheme and host exactly.
func RequireSameOrigin(logger *slog.Logger) gin.HandlerFunc {
	return func(c *gin.Context) {
		if isSafeMethod(c.Request.Method) {
			c.Next()
			return
		}

		source := strings.TrimSpace(c.GetHeader("Origin"))
		if source == "" {
			source = strings.TrimSpace(c.GetHeader("Referer"))
		}
		if !isSameOrigin(source, c) {
			httperr.WriteError(c, logger, httperr.Forbidden("cross-origin request rejected", nil))
			return
		}
		c.Next()
	}
}

func isSafeMethod(method string) bool {
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodOptions:
		return true
	default:
		return false
	}
}

func isSameOrigin(source string, c *gin.Context) bool {
	if source == "" {
		return false
	}
	parsed, err := url.Parse(source)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") {
		return false
	}
	if !strings.EqualFold(parsed.Host, c.Request.Host) {
		return false
	}
	requestScheme := strings.TrimSpace(c.GetHeader("X-Forwarded-Proto"))
	if requestScheme == "" {
		requestScheme = c.Request.URL.Scheme
	}
	if requestScheme == "" && c.Request.TLS != nil {
		requestScheme = "https"
	}
	if requestScheme != "" && !strings.EqualFold(parsed.Scheme, requestScheme) {
		return false
	}
	return true
}
