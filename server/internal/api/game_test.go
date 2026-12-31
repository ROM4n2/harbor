package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func gameCall(h http.Handler, cookie *http.Cookie, body string) *httptest.ResponseRecorder {
	method := "GET"
	if body != "" {
		method = "POST"
	}
	req := httptest.NewRequest(method, "/api/v1/game", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Origin", "http://"+req.Host)
	if cookie != nil {
		req.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}

func TestGamePrivate(t *testing.T) {
	st := newTestStack(t)
	for _, body := range []string{"", `{"action":"light","round":1,"light":"fish"}`} {
		w := gameCall(st.router, nil, body)
		if w.Code != 401 || w.Header().Get("X-Request-ID") == "" {
			t.Fatalf("private game: want 401 with request id, got %d", w.Code)
		}
	}
	cookie := loginCookie(t, st.router, "owner_user", "owner-pass-123")
	for _, body := range []string{`{"action":"light","round":1,"light":"star"}`, `{"action":"collect","round":0}`, `{"action":"light","round":1,"light":"moon","role":"partner"}`, `{}{}`} {
		if w := gameCall(st.router, cookie, body); w.Code != 400 {
			t.Fatalf("invalid body %q: %d", body, w.Code)
		}
	}
	u := st.repo.users["owner_user"]
	old := u.PasswordHash
	u.PasswordHash = "rotated"
	st.repo.users[u.Username] = u
	if w := gameCall(st.router, cookie, ""); w.Code != 401 {
		t.Fatalf("rotated credentials: %d", w.Code)
	}
	u.PasswordHash = old
	u.IsActive = false
	st.repo.users[u.Username] = u
	for _, body := range []string{"", `{"action":"light","round":1,"light":"fish"}`} {
		if w := gameCall(st.router, cookie, body); w.Code != 403 {
			t.Fatalf("disabled: %d", w.Code)
		}
	}
}
