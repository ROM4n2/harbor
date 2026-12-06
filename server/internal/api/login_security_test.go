package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"harbor/server/internal/auth"
	"harbor/server/internal/config"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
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
	return postLoginAttemptFromRemote(t, st, "127.0.0.1:41234", payload, realIP, forwardedFor)
}

func postLoginAttemptFromRemote(t *testing.T, st *testStack, remoteAddr string, payload []byte, realIP, forwardedFor string) (*httptest.ResponseRecorder, loginErrorBody) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(payload))
	req.RemoteAddr = remoteAddr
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

func TestAPI_ProxyTrustChainUntrustedIgnoredAndDockerBridgeHonoredUniformly(t *testing.T) {
	st := newTestStack(t)

	// 1. Untrusted RemoteAddr spoofing X-Real-IP / X-Forwarded-For must be IGNORED.
	badPayload := []byte(`{"username":"partner_user","password":"wrong-password"}`)
	wUntrusted, _ := postLoginAttemptFromRemote(t, st, "198.51.100.77:54321", badPayload, "203.0.113.99", "203.0.113.88")
	if wUntrusted.Code != http.StatusUnauthorized {
		t.Fatalf("untrusted login got %d, want 401", wUntrusted.Code)
	}
	wantUntrustedHash := auth.HashIP("198.51.100.77", "test-salt")
	if len(st.repo.audits) == 0 || st.repo.audits[len(st.repo.audits)-1].IpHash != wantUntrustedHash {
		t.Fatalf("untrusted remote spoofed X-Real-IP was trusted! got hash=%q want=%q",
			st.repo.audits[len(st.repo.audits)-1].IpHash, wantUntrustedHash)
	}

	// 2. Trusted Docker bridge proxy 172.18.0.1 (matches 172.16.0.0/12) forwarding X-Real-IP=203.0.113.42
	// must be honored uniformly across login, artwork create/update/delete, and logout audits.
	wantClientHash := auth.HashIP("203.0.113.42", "test-salt")
	loginBody := []byte(`{"username":"owner_user","password":"owner-pass-123"}`)
	reqLogin := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(loginBody))
	reqLogin.RemoteAddr = "172.18.0.1:43210"
	reqLogin.Header.Set("Content-Type", "application/json")
	reqLogin.Header.Set("X-Real-IP", "203.0.113.42")
	wLogin := httptest.NewRecorder()
	st.router.ServeHTTP(wLogin, reqLogin)
	if wLogin.Code != http.StatusOK {
		t.Fatalf("trusted proxy login got %d body=%s", wLogin.Code, wLogin.Body.String())
	}
	cookie := wLogin.Result().Cookies()[0]

	// Upload artwork via trusted proxy 172.18.0.1
	ownerArt := uploadArtwork(t, st, cookie, "Proxy Audit Piece", "private")

	// Patch via 172.18.0.1 with X-Real-IP=203.0.113.42
	reqPatch := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+ownerArt.ID, bytes.NewReader([]byte(`{"title":"Updated"}`)))
	reqPatch.RemoteAddr = "172.18.0.1:43211"
	reqPatch.Header.Set("Content-Type", "application/json")
	reqPatch.Header.Set("X-Real-IP", "203.0.113.42")
	reqPatch.AddCookie(cookie)
	wPatch := httptest.NewRecorder()
	st.router.ServeHTTP(wPatch, reqPatch)
	if wPatch.Code != http.StatusOK {
		t.Fatalf("patch via trusted proxy got %d", wPatch.Code)
	}

	// Delete via 127.0.0.1 with X-Real-IP=203.0.113.42
	reqDel := httptest.NewRequest(http.MethodDelete, "/api/v1/artworks/"+ownerArt.ID, nil)
	reqDel.RemoteAddr = "127.0.0.1:43212"
	reqDel.Header.Set("X-Real-IP", "203.0.113.42")
	reqDel.AddCookie(cookie)
	wDel := httptest.NewRecorder()
	st.router.ServeHTTP(wDel, reqDel)
	if wDel.Code != http.StatusOK {
		t.Fatalf("delete via trusted proxy got %d", wDel.Code)
	}

	// Logout via 172.18.0.1 with X-Real-IP=203.0.113.42
	reqLogout := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	reqLogout.RemoteAddr = "172.18.0.1:43213"
	reqLogout.Header.Set("X-Real-IP", "203.0.113.42")
	reqLogout.AddCookie(cookie)
	wLogout := httptest.NewRecorder()
	st.router.ServeHTTP(wLogout, reqLogout)
	if wLogout.Code != http.StatusOK {
		t.Fatalf("logout via trusted proxy got %d", wLogout.Code)
	}

	seenActions := map[string]string{}
	for _, a := range st.repo.audits {
		if a.Result == "ok" {
			seenActions[a.Action] = a.IpHash
		}
	}
	for _, action := range []string{"auth.login", "artwork.update", "artwork.delete", "auth.logout"} {
		if got := seenActions[action]; got != wantClientHash {
			t.Fatalf("action %s audit ip_hash = %q, want %q", action, got, wantClientHash)
		}
	}

	// 3. Trusted proxy without X-Real-IP falls back to right-most untrusted X-Forwarded-For hop.
	wXFF, _ := postLoginAttemptFromRemote(t, st, "172.18.0.1:43214", badPayload, "", "198.51.100.1, 203.0.113.55, 172.18.0.2")
	if wXFF.Code != http.StatusUnauthorized {
		t.Fatalf("trusted XFF fallback got %d, want 401", wXFF.Code)
	}
	wantXFFHash := auth.HashIP("203.0.113.55", "test-salt")
	if got := st.repo.audits[len(st.repo.audits)-1].IpHash; got != wantXFFHash {
		t.Fatalf("trusted XFF fallback ip_hash = %q, want %q", got, wantXFFHash)
	}
}

func TestAPI_LoginBodyAndPasswordLengthLimits(t *testing.T) {
	st := newTestStack(t)

	// Body > 64 KiB -> 413
	hugeBody := []byte(`{"username":"owner_user","password":"` + strings.Repeat("a", (64<<10)+100) + `"}`)
	wHuge, _ := postLoginAttempt(t, st, hugeBody, "203.0.113.50", "")
	if wHuge.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("login body > 64KiB got %d, want 413 body=%s", wHuge.Code, wHuge.Body.String())
	}

	// Password > 256 bytes -> 400 invalid_credentials_length
	longPwdBody := []byte(`{"username":"owner_user","password":"` + strings.Repeat("p", 257) + `"}`)
	wLong, body := postLoginAttempt(t, st, longPwdBody, "203.0.113.51", "")
	if wLong.Code != http.StatusBadRequest || body.Error.Code != "invalid_credentials_length" {
		t.Fatalf("password > 256 bytes got %d/%q, want 400/invalid_credentials_length", wLong.Code, body.Error.Code)
	}
}

func TestAPI_StructuredAccessLogMiddleware(t *testing.T) {
	st := newTestStack(t)

	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	req.RemoteAddr = "172.18.0.1:49000"
	req.Header.Set("X-Real-IP", "203.0.113.77")
	req.Header.Set("X-Request-ID", "req-access-log-1")
	w := httptest.NewRecorder()
	st.router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("/healthz got %d", w.Code)
	}

	wantHash := auth.HashIP("203.0.113.77", "test-salt")
	found := false
	for _, line := range strings.Split(strings.TrimSpace(st.logs.String()), "\n") {
		if strings.TrimSpace(line) == "" {
			continue
		}
		var entry map[string]any
		if err := json.Unmarshal([]byte(line), &entry); err != nil {
			continue
		}
		if entry["request_id"] == "req-access-log-1" && entry["path"] == "/healthz" {
			if entry["method"] != http.MethodGet {
				t.Fatalf("access log method=%v", entry["method"])
			}
			if entry["status"] != float64(http.StatusOK) {
				t.Fatalf("access log status=%v", entry["status"])
			}
			if _, ok := entry["latency_ms"]; !ok {
				t.Fatalf("access log missing latency_ms: %v", entry)
			}
			if entry["ip_hash"] != wantHash {
				t.Fatalf("access log ip_hash=%v, want %s", entry["ip_hash"], wantHash)
			}
			found = true
		}
	}
	if !found {
		t.Fatalf("expected structured JSON HTTP access log for /healthz, got logs:\n%s", st.logs.String())
	}
}

func TestAPI_MeHandlerUnauthorizedUsesStructuredHTTPError(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.GET("/me-direct", meHandler(Deps{Logger: slog.New(slog.NewJSONHandler(io.Discard, nil))}))

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/me-direct", nil))
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("status=%d, want 401", w.Code)
	}
	var body loginErrorBody
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("expected structured JSON error from meHandler, got %q: %v", w.Body.String(), err)
	}
	if body.Error.Code != "unauthorized" {
		t.Fatalf("error.code=%q, want unauthorized", body.Error.Code)
	}
}

func uploadArtworkWithSort(t *testing.T, st *testStack, cookie *http.Cookie, title, visibility string, sortOrder int) artworkResponse {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("title", title)
	_ = mw.WriteField("visibility", visibility)
	_ = mw.WriteField("sort_order", strconv.Itoa(sortOrder))
	fw, err := mw.CreateFormFile("file", "piece.png")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = fw.Write(samplePNG(t))
	_ = mw.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/v1/artworks", &body)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.AddCookie(cookie)
	w := httptest.NewRecorder()
	st.router.ServeHTTP(w, req)
	if w.Code != http.StatusCreated {
		t.Fatalf("upload status=%d body=%s", w.Code, w.Body.String())
	}
	var resp struct {
		Item artworkResponse `json:"item"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	return resp.Item
}

func TestAPI_CoCreationSharedUpdateAndDeleteWithAuditAndNonWaivedGuards(t *testing.T) {
	st := newTestStack(t)
	partnerCookie := loginCookie(t, st.router, "partner_user", "partner-pass-123")
	ownerCookie := loginCookie(t, st.router, "owner_user", "owner-pass-123")
	ownerID := st.repo.users["owner_user"].ID
	partnerID := st.repo.users["partner_user"].ID

	ownerArtwork := uploadArtwork(t, st, ownerCookie, "Owner Piece", "private")

	// Authenticated list must expose author_id.
	reqListAuth := httptest.NewRequest(http.MethodGet, "/api/v1/artworks", nil)
	reqListAuth.AddCookie(partnerCookie)
	wListAuth := httptest.NewRecorder()
	st.router.ServeHTTP(wListAuth, reqListAuth)
	if wListAuth.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/artworks got %d", wListAuth.Code)
	}
	if !strings.Contains(wListAuth.Body.String(), `"author_id":"`+ownerID.String()+`"`) {
		t.Fatalf("expected authenticated /api/v1/artworks to include author_id=%s, got %s", ownerID, wListAuth.Body.String())
	}

	// Anonymous write must still return 401.
	reqAnonPatch := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+ownerArtwork.ID,
		bytes.NewReader([]byte(`{"title":"anon"}`)))
	reqAnonPatch.Header.Set("Content-Type", "application/json")
	wAnonPatch := httptest.NewRecorder()
	st.router.ServeHTTP(wAnonPatch, reqAnonPatch)
	if wAnonPatch.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous PATCH got %d, want 401", wAnonPatch.Code)
	}
	wAnonDel := httptest.NewRecorder()
	st.router.ServeHTTP(wAnonDel, httptest.NewRequest(http.MethodDelete, "/api/v1/artworks/"+ownerArtwork.ID, nil))
	if wAnonDel.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous DELETE got %d, want 401", wAnonDel.Code)
	}

	// Partner can PATCH owner's artwork under ADR-0003 co-creation waiver.
	reqPatch := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+ownerArtwork.ID,
		bytes.NewReader([]byte(`{"visibility":"public","title":"Co-Curated Piece"}`)))
	reqPatch.Header.Set("Content-Type", "application/json")
	reqPatch.AddCookie(partnerCookie)
	wPatch := httptest.NewRecorder()
	st.router.ServeHTTP(wPatch, reqPatch)
	if wPatch.Code != http.StatusOK {
		t.Fatalf("co-creation PATCH got %d, want 200 body=%s", wPatch.Code, wPatch.Body.String())
	}
	if !strings.Contains(wPatch.Body.String(), `"author_id":"`+ownerID.String()+`"`) {
		t.Fatalf("expected PATCH response to include original author_id=%s, got %s", ownerID, wPatch.Body.String())
	}

	// Public artworks endpoint must NOT expose author_id.
	wPub := httptest.NewRecorder()
	st.router.ServeHTTP(wPub, httptest.NewRequest(http.MethodGet, "/api/v1/public/artworks", nil))
	if wPub.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/public/artworks got %d", wPub.Code)
	}
	if strings.Contains(wPub.Body.String(), "author_id") || strings.Contains(wPub.Body.String(), ownerID.String()) {
		t.Fatalf("public artworks must omit author_id, got %s", wPub.Body.String())
	}

	// Partner accessing /api/v1/audit-logs must remain 403.
	reqAuditPartner := httptest.NewRequest(http.MethodGet, "/api/v1/audit-logs", nil)
	reqAuditPartner.AddCookie(partnerCookie)
	wAuditP := httptest.NewRecorder()
	st.router.ServeHTTP(wAuditP, reqAuditPartner)
	if wAuditP.Code != http.StatusForbidden {
		t.Fatalf("partner audit-logs got %d, want 403", wAuditP.Code)
	}

	// Verify update audit recorded actor_id=partner and detail.author_id=owner.
	foundUpdateAudit := false
	for _, a := range st.repo.audits {
		if a.Action == "artwork.update" && a.TargetID == ownerArtwork.ID {
			if !a.ActorID.Valid || a.ActorID.UUID != partnerID {
				t.Fatalf("artwork.update actor_id = %v, want partner %s", a.ActorID, partnerID)
			}
			var detail map[string]any
			_ = json.Unmarshal(a.DetailJson, &detail)
			if detail["author_id"] != ownerID.String() {
				t.Fatalf("artwork.update detail.author_id = %v, want %s", detail["author_id"], ownerID)
			}
			foundUpdateAudit = true
		}
	}
	if !foundUpdateAudit {
		t.Fatal("expected artwork.update audit entry")
	}

	// Partner can DELETE owner's artwork under ADR-0003 co-creation waiver.
	reqDel := httptest.NewRequest(http.MethodDelete, "/api/v1/artworks/"+ownerArtwork.ID, nil)
	reqDel.AddCookie(partnerCookie)
	wDel := httptest.NewRecorder()
	st.router.ServeHTTP(wDel, reqDel)
	if wDel.Code != http.StatusOK {
		t.Fatalf("co-creation DELETE got %d, want 200 body=%s", wDel.Code, wDel.Body.String())
	}
	afterDel := artworksForUser(t, st, ownerCookie)
	if len(afterDel) != 0 {
		t.Fatalf("expected artwork deleted, still found %+v", afterDel)
	}
	pubFiles, _ := filepath.Glob(filepath.Join(st.cfg.MediaRoot, "public", "*.webp"))
	if len(pubFiles) != 0 {
		t.Fatalf("expected public media removed after co-creation delete, found %v", pubFiles)
	}

	foundDeleteAudit := false
	for _, a := range st.repo.audits {
		if a.Action == "artwork.delete" && a.TargetID == ownerArtwork.ID {
			if !a.ActorID.Valid || a.ActorID.UUID != partnerID {
				t.Fatalf("artwork.delete actor_id = %v, want partner %s", a.ActorID, partnerID)
			}
			var detail map[string]any
			_ = json.Unmarshal(a.DetailJson, &detail)
			if detail["author_id"] != ownerID.String() {
				t.Fatalf("artwork.delete detail.author_id = %v, want %s", detail["author_id"], ownerID)
			}
			foundDeleteAudit = true
		}
	}
	if !foundDeleteAudit {
		t.Fatal("expected artwork.delete audit entry")
	}

	// Unknown artwork still returns 404.
	reqUnknown := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+uuid.NewString(),
		bytes.NewReader([]byte(`{"title":"x"}`)))
	reqUnknown.Header.Set("Content-Type", "application/json")
	reqUnknown.AddCookie(partnerCookie)
	wUnknown := httptest.NewRecorder()
	st.router.ServeHTTP(wUnknown, reqUnknown)
	if wUnknown.Code != http.StatusNotFound {
		t.Fatalf("unknown artwork PATCH got %d, want 404", wUnknown.Code)
	}
}

func TestAPI_ArtworksPaginationAndValidationLimits(t *testing.T) {
	st := newTestStack(t)
	ownerCookie := loginCookie(t, st.router, "owner_user", "owner-pass-123")

	a1 := uploadArtworkWithSort(t, st, ownerCookie, "First", "public", 10)
	a2 := uploadArtworkWithSort(t, st, ownerCookie, "Second", "public", 20)
	a3 := uploadArtworkWithSort(t, st, ownerCookie, "Third", "public", 30)

	// Default omitted limit/offset returns full list (sorted 30, 20, 10).
	wAllPub := httptest.NewRecorder()
	st.router.ServeHTTP(wAllPub, httptest.NewRequest(http.MethodGet, "/api/v1/public/artworks", nil))
	if wAllPub.Code != http.StatusOK {
		t.Fatalf("public list got %d", wAllPub.Code)
	}
	var pubResp struct {
		Items []artworkResponse `json:"items"`
		Total int64             `json:"total"`
	}
	_ = json.Unmarshal(wAllPub.Body.Bytes(), &pubResp)
	if len(pubResp.Items) != 3 || pubResp.Total != 3 {
		t.Fatalf("expected 3 items and total=3, got len=%d total=%d", len(pubResp.Items), pubResp.Total)
	}
	if pubResp.Items[0].ID != a3.ID || pubResp.Items[1].ID != a2.ID || pubResp.Items[2].ID != a1.ID {
		t.Fatalf("unexpected sort order: %+v", pubResp.Items)
	}

	// Paginated public list: limit=1&offset=1 returns only Second, total stays 3.
	wPagePub := httptest.NewRecorder()
	st.router.ServeHTTP(wPagePub, httptest.NewRequest(http.MethodGet, "/api/v1/public/artworks?limit=1&offset=1", nil))
	if wPagePub.Code != http.StatusOK {
		t.Fatalf("paginated public list got %d body=%s", wPagePub.Code, wPagePub.Body.String())
	}
	pubResp = struct {
		Items []artworkResponse `json:"items"`
		Total int64             `json:"total"`
	}{}
	_ = json.Unmarshal(wPagePub.Body.Bytes(), &pubResp)
	if len(pubResp.Items) != 1 || pubResp.Items[0].ID != a2.ID || pubResp.Total != 3 {
		t.Fatalf("expected [Second] with total=3, got items=%+v total=%d", pubResp.Items, pubResp.Total)
	}

	// Paginated authenticated list: limit=2&offset=1 returns [Second, First].
	reqPageAuth := httptest.NewRequest(http.MethodGet, "/api/v1/artworks?limit=2&offset=1", nil)
	reqPageAuth.AddCookie(ownerCookie)
	wPageAuth := httptest.NewRecorder()
	st.router.ServeHTTP(wPageAuth, reqPageAuth)
	if wPageAuth.Code != http.StatusOK {
		t.Fatalf("paginated auth list got %d body=%s", wPageAuth.Code, wPageAuth.Body.String())
	}
	var authResp struct {
		Items []artworkResponse `json:"items"`
	}
	_ = json.Unmarshal(wPageAuth.Body.Bytes(), &authResp)
	if len(authResp.Items) != 2 || authResp.Items[0].ID != a2.ID || authResp.Items[1].ID != a1.ID {
		t.Fatalf("expected [Second, First], got %+v", authResp.Items)
	}

	// Invalid limit/offset return 400 on both endpoints.
	for _, query := range []string{"?limit=0", "?limit=501", "?limit=abc", "?offset=-1", "?offset=xyz"} {
		w1 := httptest.NewRecorder()
		st.router.ServeHTTP(w1, httptest.NewRequest(http.MethodGet, "/api/v1/public/artworks"+query, nil))
		if w1.Code != http.StatusBadRequest {
			t.Fatalf("public %s got %d, want 400", query, w1.Code)
		}
		req2 := httptest.NewRequest(http.MethodGet, "/api/v1/artworks"+query, nil)
		req2.AddCookie(ownerCookie)
		w2 := httptest.NewRecorder()
		st.router.ServeHTTP(w2, req2)
		if w2.Code != http.StatusBadRequest {
			t.Fatalf("auth %s got %d, want 400", query, w2.Code)
		}
	}

	// PATCH body > 1 MiB must return 413.
	oversizePatch := `{"description":"` + strings.Repeat("a", (1<<20)+64) + `"}`
	reqBig := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+a1.ID, strings.NewReader(oversizePatch))
	reqBig.Header.Set("Content-Type", "application/json")
	reqBig.AddCookie(ownerCookie)
	wBig := httptest.NewRecorder()
	st.router.ServeHTTP(wBig, reqBig)
	if wBig.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversize PATCH got %d, want 413", wBig.Code)
	}

	// PATCH field validation limits (title>200, desc>4000, category>64, >20 tags, tag>48).
	tooManyTags := make([]string, 21)
	for i := range tooManyTags {
		tooManyTags[i] = "tag-" + strconv.Itoa(i)
	}
	tooManyTagsJSON, _ := json.Marshal(map[string]any{"tags": tooManyTags})
	badPatches := []struct {
		name string
		body string
	}{
		{"title_too_long", `{"title":"` + strings.Repeat("画", 201) + `"}`},
		{"desc_too_long", `{"description":"` + strings.Repeat("x", 4001) + `"}`},
		{"category_too_long", `{"category":"` + strings.Repeat("c", 65) + `"}`},
		{"too_many_tags", string(tooManyTagsJSON)},
		{"tag_too_long", `{"tags":["` + strings.Repeat("t", 49) + `"]}`},
	}
	for _, tc := range badPatches {
		req := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+a1.ID, strings.NewReader(tc.body))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(ownerCookie)
		w := httptest.NewRecorder()
		st.router.ServeHTTP(w, req)
		if w.Code != http.StatusBadRequest {
			t.Fatalf("PATCH %s got %d, want 400 body=%s", tc.name, w.Code, w.Body.String())
		}
	}

	// POST with title > 200 runes returns 400.
	var badPostBody bytes.Buffer
	mw := multipart.NewWriter(&badPostBody)
	_ = mw.WriteField("title", strings.Repeat("字", 201))
	fw, _ := mw.CreateFormFile("file", "x.png")
	_, _ = fw.Write(samplePNG(t))
	_ = mw.Close()
	reqBadPost := httptest.NewRequest(http.MethodPost, "/api/v1/artworks", &badPostBody)
	reqBadPost.Header.Set("Content-Type", mw.FormDataContentType())
	reqBadPost.AddCookie(ownerCookie)
	wBadPost := httptest.NewRecorder()
	st.router.ServeHTTP(wBadPost, reqBadPost)
	if wBadPost.Code != http.StatusBadRequest {
		t.Fatalf("POST title>200 got %d, want 400", wBadPost.Code)
	}
}
