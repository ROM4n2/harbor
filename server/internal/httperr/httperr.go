package httperr

import (
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"regexp"
	"runtime/debug"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const requestIDContextKey = "harbor_request_id"

var validRequestIDPattern = regexp.MustCompile(`^[A-Za-z0-9._-]{1,128}$`)

// ErrorClass distinguishes permanent client failures, retryable dependencies, and internal bugs.
type ErrorClass string

const (
	ClassPermanent ErrorClass = "permanent"
	ClassRetryable ErrorClass = "retryable"
	ClassInternal  ErrorClass = "internal"
)

// AppError represents a classified HTTP error whose internal cause is never exposed to clients.
type AppError struct {
	Status     int
	Code       string
	Class      ErrorClass
	Message    string
	RetryAfter time.Duration
	Err        error
}

func (e *AppError) Error() string {
	if e.Err != nil {
		return fmt.Sprintf("%s (%s): %v", e.Code, e.Class, e.Err)
	}
	return fmt.Sprintf("%s (%s): %s", e.Code, e.Class, e.Message)
}

func (e *AppError) Unwrap() error {
	return e.Err
}

// BadRequest builds a 400 permanent validation error.
func BadRequest(code, msg string, err error) *AppError {
	return &AppError{Status: http.StatusBadRequest, Code: code, Class: ClassPermanent, Message: msg, Err: err}
}

// Unauthorized builds a 401 permanent authentication error.
func Unauthorized(msg string, err error) *AppError {
	return &AppError{Status: http.StatusUnauthorized, Code: "unauthorized", Class: ClassPermanent, Message: msg, Err: err}
}

// Forbidden builds a 403 permanent authorization error.
func Forbidden(msg string, err error) *AppError {
	return &AppError{Status: http.StatusForbidden, Code: "forbidden", Class: ClassPermanent, Message: msg, Err: err}
}

// NotFound builds a 404 permanent resource error.
func NotFound(msg string, err error) *AppError {
	return &AppError{Status: http.StatusNotFound, Code: "not_found", Class: ClassPermanent, Message: msg, Err: err}
}

// PayloadTooLarge builds a 413 permanent upload limit error.
func PayloadTooLarge(msg string, err error) *AppError {
	return &AppError{Status: http.StatusRequestEntityTooLarge, Code: "payload_too_large", Class: ClassPermanent, Message: msg, Err: err}
}

// UnsupportedMediaType builds a 415 permanent media validation error.
func UnsupportedMediaType(msg string, err error) *AppError {
	return &AppError{Status: http.StatusUnsupportedMediaType, Code: "unsupported_media_type", Class: ClassPermanent, Message: msg, Err: err}
}

// TooManyRequests builds a 429 permanent rate-limit error with a positive Retry-After duration.
func TooManyRequests(msg string, retryAfter time.Duration, err error) *AppError {
	if retryAfter < time.Second {
		retryAfter = time.Second
	}
	return &AppError{
		Status:     http.StatusTooManyRequests,
		Code:       "rate_limited",
		Class:      ClassPermanent,
		Message:    msg,
		RetryAfter: retryAfter,
		Err:        err,
	}
}

// ServiceUnavailable builds a 503 retryable dependency error.
func ServiceUnavailable(code, msg string, err error) *AppError {
	return &AppError{Status: http.StatusServiceUnavailable, Code: code, Class: ClassRetryable, Message: msg, Err: err}
}

// Internal builds a 500 internal error for unexpected server or SQL semantic failures.
func Internal(msg string, err error) *AppError {
	return &AppError{Status: http.StatusInternalServerError, Code: "internal_error", Class: ClassInternal, Message: msg, Err: err}
}

// RequestIDMiddleware attaches a sanitized or newly generated X-Request-ID to every request.
func RequestIDMiddleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		reqID := c.GetHeader("X-Request-ID")
		if !validRequestIDPattern.MatchString(reqID) {
			reqID = uuid.NewString()
		}
		c.Set(requestIDContextKey, reqID)
		c.Header("X-Request-ID", reqID)
		c.Next()
	}
}

// RequestID returns the request correlation ID from Gin context.
func RequestID(c *gin.Context) string {
	if c == nil {
		return ""
	}
	if v, ok := c.Get(requestIDContextKey); ok {
		if s, ok := v.(string); ok {
			return s
		}
	}
	return ""
}

type errorBody struct {
	Code              string `json:"code"`
	Message           string `json:"message"`
	ErrorClass        string `json:"error_class"`
	RequestID         string `json:"request_id"`
	RetryAfterSeconds int    `json:"retry_after_seconds,omitempty"`
}

// WriteError logs the structured cause internally and writes a safe JSON error response.
func WriteError(c *gin.Context, logger *slog.Logger, err error) {
	reqID := RequestID(c)
	if reqID == "" {
		reqID = uuid.NewString()
		c.Set(requestIDContextKey, reqID)
		c.Header("X-Request-ID", reqID)
	}

	appErr := normalizeError(err)
	retrySecs := 0
	if appErr.Status == http.StatusTooManyRequests {
		retrySecs = max(1, int(math.Ceil(appErr.RetryAfter.Seconds())))
		c.Header("Retry-After", strconv.Itoa(retrySecs))
	}

	logError(logger, c, reqID, appErr, err)

	c.AbortWithStatusJSON(appErr.Status, gin.H{
		"error": errorBody{
			Code:              appErr.Code,
			Message:           appErr.Message,
			ErrorClass:        string(appErr.Class),
			RequestID:         reqID,
			RetryAfterSeconds: retrySecs,
		},
	})
}

// SafeRecovery catches panics and responds with 500 internal_error rather than masking as 503.
func SafeRecovery(logger *slog.Logger) gin.HandlerFunc {
	return func(c *gin.Context) {
		defer func() {
			rec := recover()
			if rec == nil {
				return
			}
			err := fmt.Errorf("panic recovered: %v\n%s", rec, debug.Stack())
			WriteError(c, logger, Internal("internal server error", err))
		}()
		c.Next()
	}
}

func normalizeError(err error) *AppError {
	var appErr *AppError
	if errors.As(err, &appErr) && appErr != nil {
		return appErr
	}
	return Internal("internal server error", err)
}

func logError(logger *slog.Logger, c *gin.Context, reqID string, appErr *AppError, rawErr error) {
	if logger == nil {
		logger = slog.Default()
	}
	cause := ""
	if appErr.Err != nil {
		cause = appErr.Err.Error()
	} else if rawErr != nil {
		cause = rawErr.Error()
	}

	attrs := []any{
		"request_id", reqID,
		"error_class", string(appErr.Class),
		"code", appErr.Code,
		"status", appErr.Status,
		"method", c.Request.Method,
		"path", c.Request.URL.Path,
		"cause", cause,
	}
	if appErr.Status >= http.StatusInternalServerError {
		logger.Error("request failed", attrs...)
		return
	}
	logger.Warn("request rejected", attrs...)
}
