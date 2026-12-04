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
		name           string
		method         string
		target         string
		origin         string
		referer        string
		forwardedProto string
		want           int
	}{
		{name: "same_origin_post", method: http.MethodPost, target: "http://example.com/write", origin: "http://example.com", want: http.StatusOK},
		{name: "same_origin_referer", method: http.MethodPost, target: "http://example.com/write", referer: "http://example.com/page", want: http.StatusOK},
		{name: "sibling_subdomain", method: http.MethodPost, target: "http://example.com/write", origin: "https://art.example.com", want: http.StatusForbidden},
		{name: "cross_site", method: http.MethodPost, target: "http://example.com/write", origin: "https://evil.test", want: http.StatusForbidden},
		{name: "missing_both", method: http.MethodPost, target: "http://example.com/write", want: http.StatusForbidden},
		{name: "malformed_origin", method: http.MethodPost, target: "http://example.com/write", origin: "not a url", want: http.StatusForbidden},
		{name: "scheme_mismatch", method: http.MethodPost, target: "https://example.com/write", origin: "http://example.com", want: http.StatusForbidden},
		{name: "forwarded_proto_mismatch", method: http.MethodPost, target: "http://example.com/write", origin: "http://example.com", forwardedProto: "https", want: http.StatusForbidden},
		{name: "get_unaffected", method: http.MethodGet, target: "http://example.com/read", want: http.StatusOK},
		{name: "options_unaffected", method: http.MethodOptions, target: "http://example.com/write", origin: "https://evil.test", want: http.StatusOK},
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
			if tc.forwardedProto != "" {
				req.Header.Set("X-Forwarded-Proto", tc.forwardedProto)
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
