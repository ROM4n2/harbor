package httperr

import (
	"bytes"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func init() {
	gin.SetMode(gin.TestMode)
}

type errorEnvelope struct {
	Error struct {
		Code              string `json:"code"`
		Message           string `json:"message"`
		ErrorClass        string `json:"error_class"`
		RequestID         string `json:"request_id"`
		RetryAfterSeconds int    `json:"retry_after_seconds"`
	} `json:"error"`
}

func newTestLogger(buf *bytes.Buffer) *slog.Logger {
	return slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelDebug}))
}

func TestErrorClassificationAndRetryAfter(t *testing.T) {
	cases := []struct {
		name           string
		err            *AppError
		wantStatus     int
		wantClass      ErrorClass
		wantRetryAfter string
	}{
		{"bad_request", BadRequest("invalid_input", "bad", nil), http.StatusBadRequest, ClassPermanent, ""},
		{"unauthorized", Unauthorized("auth required", nil), http.StatusUnauthorized, ClassPermanent, ""},
		{"forbidden", Forbidden("forbidden", nil), http.StatusForbidden, ClassPermanent, ""},
		{"not_found", NotFound("not found", nil), http.StatusNotFound, ClassPermanent, ""},
		{"too_large", PayloadTooLarge("too big", nil), http.StatusRequestEntityTooLarge, ClassPermanent, ""},
		{"unsupported_media", UnsupportedMediaType("bad media", nil), http.StatusUnsupportedMediaType, ClassPermanent, ""},
		{"rate_limited", TooManyRequests("slow down", 1500*time.Millisecond, nil), http.StatusTooManyRequests, ClassPermanent, "2"},
		{"service_unavailable", ServiceUnavailable("redis_down", "temporarily unavailable", errors.New("dial timeout")), http.StatusServiceUnavailable, ClassRetryable, ""},
		{"internal", Internal("internal error", errors.New("boom")), http.StatusInternalServerError, ClassInternal, ""},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var logBuf bytes.Buffer
			logger := newTestLogger(&logBuf)

			r := gin.New()
			r.Use(RequestIDMiddleware())
			r.GET("/test", func(c *gin.Context) {
				WriteError(c, logger, tc.err)
			})

			req := httptest.NewRequest(http.MethodGet, "/test", nil)
			req.Header.Set("X-Request-ID", "req-test-123")
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)

			if w.Code != tc.wantStatus {
				t.Fatalf("status=%d, want %d", w.Code, tc.wantStatus)
			}
			if got := w.Header().Get("Retry-After"); got != tc.wantRetryAfter {
				t.Fatalf("Retry-After=%q, want %q", got, tc.wantRetryAfter)
			}

			var env errorEnvelope
			if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
				t.Fatalf("unmarshal response: %v", err)
			}
			if env.Error.ErrorClass != string(tc.wantClass) {
				t.Fatalf("error_class=%q, want %q", env.Error.ErrorClass, tc.wantClass)
			}
			if env.Error.RequestID != "req-test-123" {
				t.Fatalf("request_id=%q, want req-test-123", env.Error.RequestID)
			}
		})
	}
}

func TestWriteError_UnknownErrorReturns500AndHidesDetails(t *testing.T) {
	var logBuf bytes.Buffer
	logger := newTestLogger(&logBuf)

	r := gin.New()
	r.Use(RequestIDMiddleware())
	r.GET("/sql-err", func(c *gin.Context) {
		WriteError(c, logger, errors.New(`ERROR: syntax error at or near "SELECT secret_table"`))
	})

	req := httptest.NewRequest(http.MethodGet, "/sql-err", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("unknown error must map to 500, not 503; got %d", w.Code)
	}
	body := w.Body.String()
	if strings.Contains(body, "SELECT") || strings.Contains(body, "secret_table") || strings.Contains(body, "syntax error") {
		t.Fatalf("response leaked internal error details: %s", body)
	}
	var env errorEnvelope
	if err := json.Unmarshal(w.Body.Bytes(), &env); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if env.Error.ErrorClass != string(ClassInternal) {
		t.Fatalf("error_class=%q, want %q", env.Error.ErrorClass, ClassInternal)
	}
	if env.Error.RequestID == "" {
		t.Fatal("expected generated request_id")
	}
	logged := logBuf.String()
	if !strings.Contains(logged, env.Error.RequestID) || !strings.Contains(logged, "secret_table") {
		t.Fatalf("expected structured log to include request_id and root cause, got %s", logged)
	}
}

func TestSafeRecovery_PanicMapsTo500Not503(t *testing.T) {
	var logBuf bytes.Buffer
	logger := newTestLogger(&logBuf)

	r := gin.New()
	r.Use(RequestIDMiddleware(), SafeRecovery(logger))
	r.GET("/panic", func(c *gin.Context) {
		panic("nil pointer in secret handler")
	})

	req := httptest.NewRequest(http.MethodGet, "/panic", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusInternalServerError {
		t.Fatalf("panic must return 500, not 503; got %d", w.Code)
	}
	if strings.Contains(w.Body.String(), "nil pointer") {
		t.Fatalf("panic details leaked to client: %s", w.Body.String())
	}
	if !strings.Contains(logBuf.String(), "nil pointer") {
		t.Fatalf("expected panic root cause in logs, got %s", logBuf.String())
	}
}

func TestRequestIDMiddleware_ValidatesWhitelistAndReplacesInvalid(t *testing.T) {
	r := gin.New()
	r.Use(RequestIDMiddleware())
	r.GET("/ping", func(c *gin.Context) {
		c.String(http.StatusOK, RequestID(c))
	})

	validIDs := []string{
		"req-test-123",
		"A_b.C-9",
		strings.Repeat("a", 128),
	}
	for _, id := range validIDs {
		req := httptest.NewRequest(http.MethodGet, "/ping", nil)
		req.Header.Set("X-Request-ID", id)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		if got := w.Header().Get("X-Request-ID"); got != id {
			t.Fatalf("valid X-Request-ID %q was altered to %q", id, got)
		}
	}

	invalidIDs := []string{
		"",
		"has space",
		"bad/slash",
		"<script>alert(1)</script>",
		"line1\nline2",
		"quote\"inject",
		strings.Repeat("a", 129),
	}
	for _, id := range invalidIDs {
		req := httptest.NewRequest(http.MethodGet, "/ping", nil)
		req.Header.Set("X-Request-ID", id)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, req)
		got := w.Header().Get("X-Request-ID")
		if got == "" || got == id {
			t.Fatalf("invalid X-Request-ID %q was not replaced with fresh UUID; got %q", id, got)
		}
		if len(got) != 36 || strings.Count(got, "-") != 4 {
			t.Fatalf("expected fresh UUID replacement for %q, got %q", id, got)
		}
	}
}
