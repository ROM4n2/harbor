package auth

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func newOriginTestRouter(t *testing.T) *gin.Engine {
	t.Helper()
	r := gin.New()
	r.Use(RequireSameOrigin(slog.New(slog.NewJSONHandler(io.Discard, nil))))
	r.POST("/write", func(c *gin.Context) { c.Status(http.StatusOK) })
	r.GET("/read", func(c *gin.Context) { c.Status(http.StatusOK) })
	r.OPTIONS("/write", func(c *gin.Context) { c.Status(http.StatusOK) })
	return r
}

func TestRequireSameOrigin(t *testing.T) {
	r := newOriginTestRouter(t)
	cases := []struct {
		name    string
		method  string
		target  string
		origin  string
		referer string
		want    int
	}{
		{"same_origin_post", http.MethodPost, "http://example.com/write", "http://example.com", "", http.StatusOK},
		{"same_origin_referer", http.MethodPost, "http://example.com/write", "", "http://example.com/page", http.StatusOK},
		{"sibling_subdomain", http.MethodPost, "http://example.com/write", "https://art.example.com", "", http.StatusForbidden},
		{"cross_site", http.MethodPost, "http://example.com/write", "https://evil.test", "", http.StatusForbidden},
		{"missing_both", http.MethodPost, "http://example.com/write", "", "", http.StatusForbidden},
		{"malformed_origin", http.MethodPost, "http://example.com/write", "not a url", "", http.StatusForbidden},
		{"scheme_mismatch", http.MethodPost, "https://example.com/write", "http://example.com", "", http.StatusForbidden},
		{"get_unaffected", http.MethodGet, "http://example.com/read", "", "", http.StatusOK},
		{"options_unaffected", http.MethodOptions, "http://example.com/write", "https://evil.test", "", http.StatusOK},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.target, nil)
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			if tc.referer != "" {
				req.Header.Set("Referer", tc.referer)
			}
			w := httptest.NewRecorder()
			r.ServeHTTP(w, req)
			if w.Code != tc.want {
				t.Fatalf("got %d, want %d; body=%s", w.Code, tc.want, w.Body.String())
			}
			if tc.want != http.StatusForbidden {
				return
			}
			var body struct {
				Error struct {
					Code string `json:"code"`
				} `json:"error"`
			}
			if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil || body.Error.Code != "forbidden" {
				t.Fatalf("expected forbidden error body, got %s (err=%v)", w.Body.String(), err)
			}
		})
	}
}
