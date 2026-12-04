package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"

	"harbor/server/internal/auth"
	"harbor/server/internal/config"
)

func TestAPI_LoginRateLimitReturns429WithRetryAfter(t *testing.T) {
	st := newTestStack(t)
	badPayload := []byte(`{"username":"partner_user","password":"wrong-password"}`)

	for i := 0; i < 3; i++ {
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(badPayload))
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		st.router.ServeHTTP(w, req)
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d: got %d, want 401", i+1, w.Code)
		}
	}

	req4 := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(badPayload))
	req4.Header.Set("Content-Type", "application/json")
	w4 := httptest.NewRecorder()
	st.router.ServeHTTP(w4, req4)
	if w4.Code != http.StatusTooManyRequests {
		t.Fatalf("4th attempt: got %d, want 429", w4.Code)
	}
	if w4.Header().Get("Retry-After") == "" {
		t.Fatal("expected non-empty Retry-After header on 429")
	}

	// Ensure private directory stays clean on unused test root
	_ = os.RemoveAll(st.cfg.MediaRoot)
}

type loginErrorBody struct {
	Error struct {
		Code    string `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

func postLoginAttempt(t *testing.T, st *testStack, payload []byte, realIP, forwardedFor string) (*httptest.ResponseRecorder, loginErrorBody) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	if realIP != "" {
		req.Header.Set("X-Real-IP", realIP)
	}
	if forwardedFor != "" {
		req.Header.Set("X-Forwarded-For", forwardedFor)
	}
	w := httptest.NewRecorder()
	st.router.ServeHTTP(w, req)
	var body loginErrorBody
	if w.Body.Len() > 0 {
		if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
			t.Fatalf("decode login response: %v (body %q)", err, w.Body.String())
		}
	}
	return w, body
}

func TestAPI_LoginRateLimitIgnoresSpoofedForwardedFor(t *testing.T) {
	st := newTestStack(t)
	payload := []byte(`{"username":"partner_user","password":"wrong-password"}`)

	for i := 1; i <= 5; i++ {
		w, body := postLoginAttempt(t, st, payload, "203.0.113.10", fmt.Sprintf("198.51.100.%d", i))
		want := http.StatusUnauthorized
		if i > st.cfg.LoginMaxAttempts {
			want = http.StatusTooManyRequests
		}
		if w.Code != want {
			t.Fatalf("attempt %d with spoofed XFF: got %d, want %d; body=%s", i, w.Code, want, w.Body.String())
		}
		if want == http.StatusTooManyRequests && body.Error.Code != "rate_limited" {
			t.Fatalf("attempt %d error code = %q, want rate_limited", i, body.Error.Code)
		}
	}

	wantHash := auth.HashIP("203.0.113.10", "test-salt")
	for _, a := range st.repo.audits {
		if a.Action != "auth.login" {
			continue
		}
		if a.IpHash != wantHash {
			t.Fatalf("audit IP hash %q was derived from spoofed XFF, want %q", a.IpHash, wantHash)
		}
	}
}

func TestAPI_LoginUsernameGlobalRateLimitAcrossTrustedIPs(t *testing.T) {
	st := newTestStack(t)
	payload := []byte(`{"username":"owner_user","password":"wrong-password"}`)

	for i := 0; i < auth.UsernameLoginMaxAttempts; i++ {
		w, body := postLoginAttempt(t, st, payload, fmt.Sprintf("203.0.113.%d", i+1), "")
		if w.Code != http.StatusUnauthorized || body.Error.Code != "unauthorized" {
			t.Fatalf("attempt %d: got %d/%q, want 401/unauthorized", i+1, w.Code, body.Error.Code)
		}
	}

	w, body := postLoginAttempt(t, st, payload, "203.0.113.200", "")
	if w.Code != http.StatusTooManyRequests || body.Error.Code != "rate_limited" {
		t.Fatalf("fresh IP after username quota: got %d/%q, want 429/rate_limited", w.Code, body.Error.Code)
	}
	if w.Header().Get("Retry-After") == "" {
		t.Fatal("expected Retry-After header on username rate limit")
	}

	other, otherBody := postLoginAttempt(t, st, []byte(`{"username":"partner_user","password":"wrong-password"}`), "203.0.113.201", "")
	if other.Code != http.StatusUnauthorized || otherBody.Error.Code != "unauthorized" {
		t.Fatalf("different username: got %d/%q, want 401/unauthorized", other.Code, otherBody.Error.Code)
	}
}

func TestAPI_LoginDisabledUserIndistinguishableFromInvalidCredentials(t *testing.T) {
	st := newTestStack(t)
	samples := []struct {
		name    string
		payload []byte
		ip      string
	}{
		{"unknown_user", []byte(`{"username":"unknown_user","password":"any-password"}`), "203.0.113.11"},
		{"wrong_password", []byte(`{"username":"owner_user","password":"wrong-password"}`), "203.0.113.12"},
		{"disabled_user", []byte(`{"username":"partner_user","password":"partner-pass-123"}`), "203.0.113.13"},
	}

	disabledUser := st.repo.users["partner_user"]
	disabledUser.IsActive = false
	st.repo.users["partner_user"] = disabledUser

	var wantCode, wantMessage string
	for i, sample := range samples {
		w, body := postLoginAttempt(t, st, sample.payload, sample.ip, "")
		if w.Code != http.StatusUnauthorized {
			t.Fatalf("%s: got %d, want 401; body=%s", sample.name, w.Code, w.Body.String())
		}
		if body.Error.Code != "unauthorized" {
			t.Fatalf("%s: error code = %q, want unauthorized", sample.name, body.Error.Code)
		}
		if i == 0 {
			wantCode, wantMessage = body.Error.Code, body.Error.Message
			continue
		}
		if body.Error.Code != wantCode || body.Error.Message != wantMessage {
			t.Fatalf("%s: got %q/%q, want identical %q/%q", sample.name, body.Error.Code, body.Error.Message, wantCode, wantMessage)
		}
	}

	found := false
	for _, a := range st.repo.audits {
		if a.Action == "auth.login" && a.Result == "denied" && a.TargetType == "user" && a.TargetID == "partner_user" {
			found = true
		}
	}
	if !found {
		t.Fatal("expected denied auth.login audit for disabled user")
	}
}

func TestAPI_TrustedProxiesRejectsInvalidCIDR(t *testing.T) {
	cfg := config.Config{TrustedProxies: []string{"127.0.0.1/invalid"}}
	if _, err := NewRouterChecked(Deps{Config: cfg}); err == nil {
		t.Fatal("expected NewRouterChecked to reject invalid TrustedProxies CIDR")
	}
}
