package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"harbor/server/internal/auth"
	"harbor/server/internal/config"
	"harbor/server/internal/db"
	"harbor/server/internal/media"

	"github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/redis/go-redis/v9"
)

type fakePinger struct {
	err error
}

func (p *fakePinger) Ping(context.Context) error { return p.err }

type memRepo struct {
	mu             sync.Mutex
	inTx           bool
	users          map[string]db.User
	artworks       map[uuid.UUID]db.Artwork
	media          map[uuid.UUID]db.MediaAsset
	audits         []db.AuditLog
	failNextUpdate bool
	failNextCreate bool
}

func (m *memRepo) lock() func() {
	if m.inTx {
		return func() {}
	}
	m.mu.Lock()
	return m.mu.Unlock
}

func newMemRepo() *memRepo {
	return &memRepo{
		users:    map[string]db.User{},
		artworks: map[uuid.UUID]db.Artwork{},
		media:    map[uuid.UUID]db.MediaAsset{},
	}
}

func (m *memRepo) clone() *memRepo {
	cp := newMemRepo()
	cp.inTx = true
	for k, v := range m.users {
		cp.users[k] = v
	}
	for k, v := range m.artworks {
		cp.artworks[k] = v
	}
	for k, v := range m.media {
		cp.media[k] = v
	}
	cp.audits = append(cp.audits, m.audits...)
	cp.failNextCreate = m.failNextCreate
	cp.failNextUpdate = m.failNextUpdate
	return cp
}

func (m *memRepo) WithTx(_ context.Context, fn func(q db.Querier) error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	snap := m.clone()
	m.failNextCreate = false
	m.failNextUpdate = false
	if err := fn(snap); err != nil {
		return err
	}
	m.users = snap.users
	m.artworks = snap.artworks
	m.media = snap.media
	m.audits = snap.audits
	return nil
}

func (m *memRepo) WithArtworkTx(_ context.Context, artworkID uuid.UUID, fn func(q db.Querier) error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.artworks[artworkID]; !ok {
		return pgx.ErrNoRows
	}
	snap := m.clone()
	m.failNextCreate = false
	m.failNextUpdate = false
	if err := fn(snap); err != nil {
		return err
	}
	m.users = snap.users
	m.artworks = snap.artworks
	m.media = snap.media
	m.audits = snap.audits
	return nil
}

func (m *memRepo) GetUserByUsername(_ context.Context, username string) (db.User, error) {
	for _, u := range m.users {
		if u.Username == username {
			return u, nil
		}
	}
	return db.User{}, errors.New("no rows in result set")
}

func (m *memRepo) GetUserByID(_ context.Context, id uuid.UUID) (db.User, error) {
	for _, u := range m.users {
		if u.ID == id {
			return u, nil
		}
	}
	return db.User{}, errors.New("no rows in result set")
}

func (m *memRepo) UpsertWhitelistUser(_ context.Context, arg db.UpsertWhitelistUserParams) (db.User, error) {
	u := db.User{
		ID:           arg.ID,
		Username:     arg.Username,
		Role:         arg.Role,
		PasswordHash: arg.PasswordHash,
		IsActive:     arg.IsActive,
		CreatedAt:    pgtype.Timestamptz{Time: time.Now().UTC(), Valid: true},
	}
	m.users[arg.Username] = u
	return u, nil
}

func (m *memRepo) CreateArtwork(_ context.Context, arg db.CreateArtworkParams) (db.Artwork, error) {
	if m.failNextCreate {
		m.failNextCreate = false
		return db.Artwork{}, errors.New("simulated create failure")
	}
	now := pgtype.Timestamptz{Time: time.Now().UTC(), Valid: true}
	a := db.Artwork{
		ID:             arg.ID,
		AuthorID:       arg.AuthorID,
		Title:          arg.Title,
		Description:    arg.Description,
		Category:       arg.Category,
		Year:           arg.Year,
		Visibility:     arg.Visibility,
		Tags:           append([]string{}, arg.Tags...),
		CoverObjectKey: arg.CoverObjectKey,
		SortOrder:      arg.SortOrder,
		CreatedAt:      now,
		UpdatedAt:      now,
	}
	m.artworks[a.ID] = a
	return a, nil
}

func (m *memRepo) GetArtworkByID(_ context.Context, id uuid.UUID) (db.Artwork, error) {
	a, ok := m.artworks[id]
	if !ok {
		return db.Artwork{}, errors.New("no rows in result set")
	}
	return a, nil
}

func (m *memRepo) ListPublicArtworks(_ context.Context) ([]db.Artwork, error) {
	var out []db.Artwork
	for _, a := range m.artworks {
		if a.Visibility == "public" {
			out = append(out, a)
		}
	}
	return out, nil
}

func (m *memRepo) CountPublicArtworks(_ context.Context) (int64, error) {
	var n int64
	for _, a := range m.artworks {
		if a.Visibility == "public" {
			n++
		}
	}
	return n, nil
}

func (m *memRepo) ListAllArtworks(_ context.Context, vis string) ([]db.Artwork, error) {
	defer m.lock()()
	var out []db.Artwork
	for _, a := range m.artworks {
		if vis == "" || a.Visibility == vis {
			out = append(out, a)
		}
	}
	return out, nil
}

func (m *memRepo) CountArtworksByVisibility(_ context.Context) (db.CountArtworksByVisibilityRow, error) {
	defer m.lock()()
	var row db.CountArtworksByVisibilityRow
	for _, a := range m.artworks {
		row.TotalCount++
		if a.Visibility == "public" {
			row.PublicCount++
		} else {
			row.PrivateCount++
		}
	}
	return row, nil
}

func (m *memRepo) UpdateArtwork(_ context.Context, arg db.UpdateArtworkParams) (db.Artwork, error) {
	if m.failNextUpdate {
		m.failNextUpdate = false
		return db.Artwork{}, errors.New("simulated update failure")
	}
	a, ok := m.artworks[arg.ID]
	if !ok || a.AuthorID != arg.AuthorID {
		return db.Artwork{}, errors.New("no rows in result set")
	}
	a.Title = arg.Title
	a.Description = arg.Description
	a.Category = arg.Category
	a.Year = arg.Year
	a.Visibility = arg.Visibility
	a.Tags = append([]string{}, arg.Tags...)
	a.CoverObjectKey = arg.CoverObjectKey
	a.SortOrder = arg.SortOrder
	a.UpdatedAt = pgtype.Timestamptz{Time: time.Now().UTC(), Valid: true}
	m.artworks[arg.ID] = a
	return a, nil
}

func (m *memRepo) DeleteArtwork(_ context.Context, arg db.DeleteArtworkParams) (db.Artwork, error) {
	a, ok := m.artworks[arg.ID]
	if !ok || a.AuthorID != arg.AuthorID {
		return db.Artwork{}, errors.New("no rows in result set")
	}
	delete(m.artworks, arg.ID)
	for mid, ma := range m.media {
		if ma.ArtworkID == arg.ID {
			delete(m.media, mid)
		}
	}
	return a, nil
}

func (m *memRepo) CreateMediaAsset(_ context.Context, arg db.CreateMediaAssetParams) (db.MediaAsset, error) {
	ma := db.MediaAsset{
		ID:         arg.ID,
		ArtworkID:  arg.ArtworkID,
		ObjectKey:  arg.ObjectKey,
		ThumbKey:   arg.ThumbKey,
		MimeType:   arg.MimeType,
		SizeBytes:  arg.SizeBytes,
		Width:      arg.Width,
		Height:     arg.Height,
		Sha256:     arg.Sha256,
		Visibility: arg.Visibility,
		CreatedAt:  pgtype.Timestamptz{Time: time.Now().UTC(), Valid: true},
	}
	m.media[ma.ID] = ma
	return ma, nil
}

func (m *memRepo) GetMediaAssetByID(_ context.Context, id uuid.UUID) (db.MediaAsset, error) {
	ma, ok := m.media[id]
	if !ok {
		return db.MediaAsset{}, errors.New("no rows in result set")
	}
	return ma, nil
}

func (m *memRepo) GetMediaAssetByArtworkID(_ context.Context, artworkID uuid.UUID) (db.MediaAsset, error) {
	for _, ma := range m.media {
		if ma.ArtworkID == artworkID {
			return ma, nil
		}
	}
	return db.MediaAsset{}, errors.New("no rows in result set")
}

func (m *memRepo) ListMediaAssetsByArtworkIDs(_ context.Context, ids []uuid.UUID) ([]db.MediaAsset, error) {
	defer m.lock()()
	set := make(map[uuid.UUID]struct{}, len(ids))
	for _, id := range ids {
		set[id] = struct{}{}
	}
	var out []db.MediaAsset
	for _, ma := range m.media {
		if _, ok := set[ma.ArtworkID]; ok {
			out = append(out, ma)
		}
	}
	return out, nil
}

func (m *memRepo) UpdateMediaAssetVisibility(_ context.Context, arg db.UpdateMediaAssetVisibilityParams) (db.MediaAsset, error) {
	ma, ok := m.media[arg.ID]
	if !ok {
		return db.MediaAsset{}, errors.New("no rows in result set")
	}
	ma.Visibility = arg.Visibility
	ma.ObjectKey = arg.ObjectKey
	ma.ThumbKey = arg.ThumbKey
	m.media[arg.ID] = ma
	return ma, nil
}

func (m *memRepo) InsertAuditLog(_ context.Context, arg db.InsertAuditLogParams) (db.AuditLog, error) {
	defer m.lock()()
	row := db.AuditLog{
		ID:         int64(len(m.audits) + 1),
		ActorID:    arg.ActorID,
		Action:     arg.Action,
		TargetType: arg.TargetType,
		TargetID:   arg.TargetID,
		IpHash:     arg.IpHash,
		Result:     arg.Result,
		DetailJson: arg.DetailJson,
		CreatedAt:  pgtype.Timestamptz{Time: time.Now().UTC(), Valid: true},
	}
	m.audits = append(m.audits, row)
	return row, nil
}

func (m *memRepo) ListAuditLogs(_ context.Context, arg db.ListAuditLogsParams) ([]db.ListAuditLogsRow, error) {
	defer m.lock()()
	var all []db.ListAuditLogsRow
	for i := len(m.audits) - 1; i >= 0; i-- {
		a := m.audits[i]
		all = append(all, db.ListAuditLogsRow{
			ID:            a.ID,
			ActorID:       a.ActorID,
			ActorUsername: "actor",
			Action:        a.Action,
			TargetType:    a.TargetType,
			TargetID:      a.TargetID,
			IpHash:        a.IpHash,
			Result:        a.Result,
			DetailJson:    a.DetailJson,
			CreatedAt:     a.CreatedAt,
		})
	}
	start := min(int(arg.Offset), len(all))
	end := min(start+int(arg.Limit), len(all))
	return all[start:end], nil
}

func (m *memRepo) CountAuditLogs(_ context.Context) (int64, error) {
	defer m.lock()()
	return int64(len(m.audits)), nil
}

type testStack struct {
	router http.Handler
	repo   *memRepo
	mr     *miniredis.Miniredis
	store  *media.LocalStore
	cfg    config.Config
}

func newTestStack(t *testing.T) *testStack {
	t.Helper()
	mr := miniredis.RunT(t)
	rdb := redis.NewClient(&redis.Options{Addr: mr.Addr()})
	t.Cleanup(func() { _ = rdb.Close() })

	mediaRoot := t.TempDir()
	store, err := media.NewLocalStore(mediaRoot)
	if err != nil {
		t.Fatal(err)
	}

	cfg := config.Config{
		ListenAddr:        ":8080",
		DatabaseURL:       "postgres://test",
		RedisAddr:         mr.Addr(),
		SessionSecret:     "0123456789abcdef0123456789abcdef",
		CookieDomain:      "",
		CookieSecure:      false,
		MediaRoot:         mediaRoot,
		MaxUploadBytes:    20 << 20,
		DecodeConcurrency: 2,
		SessionTTL:        time.Hour,
		LoginMaxAttempts:  3,
		LoginWindow:       15 * time.Minute,
	}

	repo := newMemRepo()
	ctx := context.Background()
	if err := auth.SeedWhitelistUser(ctx, repo, "owner_user", "owner", "owner-pass-123"); err != nil {
		t.Fatal(err)
	}
	if err := auth.SeedWhitelistUser(ctx, repo, "partner_user", "partner", "partner-pass-123"); err != nil {
		t.Fatal(err)
	}

	sessions := auth.NewSessionStore(rdb, auth.SessionConfig{
		Secret:       cfg.SessionSecret,
		CookieDomain: cfg.CookieDomain,
		CookieSecure: cfg.CookieSecure,
		TTL:          cfg.SessionTTL,
	})
	limiter := auth.NewLoginLimiter(rdb, cfg.LoginMaxAttempts, cfg.LoginWindow)
	usernameLimiter := auth.NewUsernameLoginLimiter(rdb)
	proc := media.NewProcessor(cfg.DecodeConcurrency, "")
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))

	router := NewRouter(Deps{
		Config:          cfg,
		Logger:          logger,
		Querier:         repo,
		TxRunner:        repo,
		DBPinger:        &fakePinger{},
		RedisPinger:     NewRedisPinger(rdb),
		Sessions:        sessions,
		Limiter:         limiter,
		UsernameLimiter: usernameLimiter,
		Processor:       proc,
		Store:           store,
		IPHashSalt:      "test-salt",
	})

	handler := http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Header.Get("Origin") == "" && req.Header.Get("Referer") == "" {
			clone := req.Clone(req.Context())
			scheme := req.URL.Scheme
			if scheme == "" {
				scheme = "http"
			}
			clone.Header.Set("Origin", scheme+"://"+req.Host)
			router.ServeHTTP(w, clone)
			return
		}
		router.ServeHTTP(w, req)
	})

	return &testStack{router: handler, repo: repo, mr: mr, store: store, cfg: cfg}
}

func samplePNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 80, 60))
	for y := 0; y < 60; y++ {
		for x := 0; x < 80; x++ {
			img.Set(x, y, color.RGBA{R: 40, G: 120, B: 200, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func loginCookie(t *testing.T, router http.Handler, username, password string) *http.Cookie {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"username": username, "password": password})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("login(%s) status=%d body=%s", username, w.Code, w.Body.String())
	}
	cookies := w.Result().Cookies()
	if len(cookies) == 0 {
		t.Fatal("expected session cookie on login")
	}
	return cookies[0]
}

func TestAPI_MetaLimitsMatchesConfigSSOT(t *testing.T) {
	st := newTestStack(t)
	w := httptest.NewRecorder()
	st.router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/v1/meta/limits", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("status=%d", w.Code)
	}
	var resp struct {
		MaxUploadBytes int64 `json:"max_upload_bytes"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	if resp.MaxUploadBytes != st.cfg.MaxUploadBytes {
		t.Fatalf("max_upload_bytes=%d, want %d", resp.MaxUploadBytes, st.cfg.MaxUploadBytes)
	}
}

func TestAPI_PrivateUploadXAccelRedirectVisibilityToggleAndRedisOutage(t *testing.T) {
	st := newTestStack(t)
	partnerCookie := loginCookie(t, st.router, "partner_user", "partner-pass-123")
	ownerCookie := loginCookie(t, st.router, "owner_user", "owner-pass-123")

	// Upload private artwork as partner
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("title", "Secret Sketch")
	_ = mw.WriteField("description", "Draft")
	_ = mw.WriteField("category", "Sketch")
	_ = mw.WriteField("year", "2026")
	_ = mw.WriteField("visibility", "private")
	_ = mw.WriteField("tags", "draft,concept")
	fw, err := mw.CreateFormFile("file", "sketch.png")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = fw.Write(samplePNG(t))
	_ = mw.Close()

	reqUpload := httptest.NewRequest(http.MethodPost, "/api/v1/artworks", &body)
	reqUpload.Header.Set("Content-Type", mw.FormDataContentType())
	reqUpload.AddCookie(partnerCookie)
	wUp := httptest.NewRecorder()
	st.router.ServeHTTP(wUp, reqUpload)
	if wUp.Code != http.StatusCreated {
		t.Fatalf("upload status=%d body=%s", wUp.Code, wUp.Body.String())
	}

	var upResp struct {
		Item struct {
			ID         string `json:"id"`
			Visibility string `json:"visibility"`
			CoverURL   string `json:"cover_url"`
		} `json:"item"`
	}
	if err := json.Unmarshal(wUp.Body.Bytes(), &upResp); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(upResp.Item.CoverURL, "/api/v1/media/") {
		t.Fatalf("expected private cover_url via /api/v1/media/, got %q", upResp.Item.CoverURL)
	}

	// Anonymous access to private media must return 401
	wAnonMedia := httptest.NewRecorder()
	st.router.ServeHTTP(wAnonMedia, httptest.NewRequest(http.MethodGet, upResp.Item.CoverURL, nil))
	if wAnonMedia.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous private media: got %d, want 401", wAnonMedia.Code)
	}

	// Authenticated access returns 200 + X-Accel-Redirect: /_private_media/... + no-store
	reqAuthMedia := httptest.NewRequest(http.MethodGet, upResp.Item.CoverURL, nil)
	reqAuthMedia.AddCookie(partnerCookie)
	wAuthMedia := httptest.NewRecorder()
	st.router.ServeHTTP(wAuthMedia, reqAuthMedia)
	if wAuthMedia.Code != http.StatusOK {
		t.Fatalf("auth private media: got %d, want 200", wAuthMedia.Code)
	}
	accel := wAuthMedia.Header().Get("X-Accel-Redirect")
	if !strings.HasPrefix(accel, "/_private_media/") || strings.Contains(accel, "/_private_media/private/") {
		t.Fatalf("invalid X-Accel-Redirect=%q", accel)
	}
	if cc := wAuthMedia.Header().Get("Cache-Control"); !strings.Contains(cc, "private") {
		t.Fatalf("expected private Cache-Control, got %q", cc)
	}

	// Public artworks endpoint must NOT leak private item
	wPub := httptest.NewRecorder()
	st.router.ServeHTTP(wPub, httptest.NewRequest(http.MethodGet, "/api/v1/public/artworks", nil))
	if wPub.Code != http.StatusOK || strings.Contains(wPub.Body.String(), "Secret Sketch") {
		t.Fatalf("public artworks leaked private item or failed: code=%d body=%s", wPub.Code, wPub.Body.String())
	}

	// Toggle visibility private -> public (moves files + updates DB)
	patchBody := []byte(`{"visibility":"public"}`)
	reqPatch := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+upResp.Item.ID, bytes.NewReader(patchBody))
	reqPatch.Header.Set("Content-Type", "application/json")
	reqPatch.AddCookie(partnerCookie)
	wPatch := httptest.NewRecorder()
	st.router.ServeHTTP(wPatch, reqPatch)
	if wPatch.Code != http.StatusOK {
		t.Fatalf("patch visibility failed: %d %s", wPatch.Code, wPatch.Body.String())
	}
	pubMatches, _ := filepath.Glob(filepath.Join(st.cfg.MediaRoot, "public", "*.webp"))
	if len(pubMatches) < 2 {
		t.Fatalf("expected full+thumb moved to public/, found %v", pubMatches)
	}
	privMatches, _ := filepath.Glob(filepath.Join(st.cfg.MediaRoot, "private", "*.webp"))
	if len(privMatches) != 0 {
		t.Fatalf("expected private/ empty after move, found %v", privMatches)
	}

	// Audit logs: partner 403, owner 200
	reqAuditPartner := httptest.NewRequest(http.MethodGet, "/api/v1/audit-logs", nil)
	reqAuditPartner.AddCookie(partnerCookie)
	wAuditP := httptest.NewRecorder()
	st.router.ServeHTTP(wAuditP, reqAuditPartner)
	if wAuditP.Code != http.StatusForbidden {
		t.Fatalf("partner audit-logs: got %d, want 403", wAuditP.Code)
	}

	reqAuditOwner := httptest.NewRequest(http.MethodGet, "/api/v1/audit-logs", nil)
	reqAuditOwner.AddCookie(ownerCookie)
	wAuditO := httptest.NewRecorder()
	st.router.ServeHTTP(wAuditO, reqAuditOwner)
	if wAuditO.Code != http.StatusOK {
		t.Fatalf("owner audit-logs: got %d, want 200", wAuditO.Code)
	}

	// Redis outage: /api/v1/public/artworks stays 200 with public item; /api/v1/auth/login fails closed with 503
	st.mr.Close()
	wPubDown := httptest.NewRecorder()
	st.router.ServeHTTP(wPubDown, httptest.NewRequest(http.MethodGet, "/api/v1/public/artworks", nil))
	if wPubDown.Code != http.StatusOK || !strings.Contains(wPubDown.Body.String(), "Secret Sketch") {
		t.Fatalf("expected public artworks 200 during Redis outage, got %d body=%s", wPubDown.Code, wPubDown.Body.String())
	}

	loginPayload := []byte(`{"username":"owner_user","password":"owner-pass-123"}`)
	reqLoginDown := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(loginPayload))
	reqLoginDown.Header.Set("Content-Type", "application/json")
	wLoginDown := httptest.NewRecorder()
	st.router.ServeHTTP(wLoginDown, reqLoginDown)
	if wLoginDown.Code != http.StatusServiceUnavailable {
		t.Fatalf("login during Redis outage must fail closed 503, got %d", wLoginDown.Code)
	}
}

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

func TestAPI_DBTxFailureRollbackConcurrentPatchAuthLifecycleAndDelete(t *testing.T) {
	st := newTestStack(t)
	partnerCookie := loginCookie(t, st.router, "partner_user", "partner-pass-123")

	// /readyz & /api/v1/auth/me
	wReady := httptest.NewRecorder()
	st.router.ServeHTTP(wReady, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	if wReady.Code != http.StatusOK {
		t.Fatalf("/readyz got %d, want 200", wReady.Code)
	}
	reqMe := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	reqMe.AddCookie(partnerCookie)
	wMe := httptest.NewRecorder()
	st.router.ServeHTTP(wMe, reqMe)
	if wMe.Code != http.StatusOK || !strings.Contains(wMe.Body.String(), "partner_user") {
		t.Fatalf("/auth/me got %d body=%s", wMe.Code, wMe.Body.String())
	}

	// Simulate DB failure on POST -> disk files must be cleaned up
	st.repo.failNextCreate = true
	var bodyFail bytes.Buffer
	mwFail := multipart.NewWriter(&bodyFail)
	_ = mwFail.WriteField("title", "Rollback Create")
	_ = mwFail.WriteField("visibility", "private")
	fwFail, _ := mwFail.CreateFormFile("file", "a.png")
	_, _ = fwFail.Write(samplePNG(t))
	_ = mwFail.Close()
	reqFail := httptest.NewRequest(http.MethodPost, "/api/v1/artworks", &bodyFail)
	reqFail.Header.Set("Content-Type", mwFail.FormDataContentType())
	reqFail.AddCookie(partnerCookie)
	wFail := httptest.NewRecorder()
	st.router.ServeHTTP(wFail, reqFail)
	if wFail.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 on DB create failure, got %d", wFail.Code)
	}
	privAfterFail, _ := filepath.Glob(filepath.Join(st.cfg.MediaRoot, "private", "*.webp"))
	if len(privAfterFail) != 0 {
		t.Fatalf("expected zero orphan files after DB create rollback, found %v", privAfterFail)
	}

	// Valid private upload
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("title", "Atomic Piece")
	_ = mw.WriteField("visibility", "private")
	fw, _ := mw.CreateFormFile("file", "ok.png")
	_, _ = fw.Write(samplePNG(t))
	_ = mw.Close()
	reqUp := httptest.NewRequest(http.MethodPost, "/api/v1/artworks", &body)
	reqUp.Header.Set("Content-Type", mw.FormDataContentType())
	reqUp.AddCookie(partnerCookie)
	wUp := httptest.NewRecorder()
	st.router.ServeHTTP(wUp, reqUp)
	if wUp.Code != http.StatusCreated {
		t.Fatalf("upload got %d body=%s", wUp.Code, wUp.Body.String())
	}
	var upResp struct {
		Item struct {
			ID string `json:"id"`
		} `json:"item"`
	}
	_ = json.Unmarshal(wUp.Body.Bytes(), &upResp)

	// Simulate DB failure on PATCH visibility change -> disk move must roll back to private/
	st.repo.failNextUpdate = true
	reqPatchFail := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+upResp.Item.ID, bytes.NewReader([]byte(`{"visibility":"public"}`)))
	reqPatchFail.Header.Set("Content-Type", "application/json")
	reqPatchFail.AddCookie(partnerCookie)
	wPatchFail := httptest.NewRecorder()
	st.router.ServeHTTP(wPatchFail, reqPatchFail)
	if wPatchFail.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500 on simulated update failure, got %d", wPatchFail.Code)
	}
	privRB, _ := filepath.Glob(filepath.Join(st.cfg.MediaRoot, "private", "*.webp"))
	pubRB, _ := filepath.Glob(filepath.Join(st.cfg.MediaRoot, "public", "*.webp"))
	if len(privRB) != 2 || len(pubRB) != 0 {
		t.Fatalf("expected files rolled back to private/, priv=%d pub=%d", len(privRB), len(pubRB))
	}

	// Concurrent PATCH: one toggles visibility->public, one renames title & normalizes tags
	var wg sync.WaitGroup
	wg.Add(2)
	go func() {
		defer wg.Done()
		req := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+upResp.Item.ID, bytes.NewReader([]byte(`{"visibility":"public"}`)))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(partnerCookie)
		w := httptest.NewRecorder()
		st.router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Errorf("concurrent visibility toggle got %d body=%s", w.Code, w.Body.String())
		}
	}()
	go func() {
		defer wg.Done()
		req := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+upResp.Item.ID, bytes.NewReader([]byte(`{"title":"Renamed","tags":[" ui ","ui",""]}`)))
		req.Header.Set("Content-Type", "application/json")
		req.AddCookie(partnerCookie)
		w := httptest.NewRecorder()
		st.router.ServeHTTP(w, req)
		if w.Code != http.StatusOK {
			t.Errorf("concurrent rename got %d body=%s", w.Code, w.Body.String())
		}
	}()
	wg.Wait()

	// Verify DB visibility matches physical file placement and public counts
	wList := httptest.NewRecorder()
	reqList := httptest.NewRequest(http.MethodGet, "/api/v1/artworks", nil)
	reqList.AddCookie(partnerCookie)
	st.router.ServeHTTP(wList, reqList)
	if wList.Code != http.StatusOK {
		t.Fatalf("list artworks got %d", wList.Code)
	}
	var listResp struct {
		Items  []artworkResponse `json:"items"`
		Counts struct {
			Public  int64 `json:"public"`
			Private int64 `json:"private"`
			Total   int64 `json:"total"`
		} `json:"counts"`
	}
	_ = json.Unmarshal(wList.Body.Bytes(), &listResp)
	if listResp.Counts.Public != 1 || listResp.Counts.Total != 1 || len(listResp.Items) != 1 {
		t.Fatalf("unexpected artwork counts: %+v", listResp.Counts)
	}
	if len(listResp.Items[0].Tags) != 1 || listResp.Items[0].Tags[0] != "ui" {
		t.Fatalf("expected normalized tags [ui], got %v", listResp.Items[0].Tags)
	}
	pubNow, _ := filepath.Glob(filepath.Join(st.cfg.MediaRoot, "public", "*.webp"))
	if len(pubNow) != 2 {
		t.Fatalf("expected 2 public files matching DB visibility=public, got %d", len(pubNow))
	}

	// DELETE removes DB row and physical files
	reqDel := httptest.NewRequest(http.MethodDelete, "/api/v1/artworks/"+upResp.Item.ID, nil)
	reqDel.AddCookie(partnerCookie)
	wDel := httptest.NewRecorder()
	st.router.ServeHTTP(wDel, reqDel)
	if wDel.Code != http.StatusOK {
		t.Fatalf("delete got %d", wDel.Code)
	}
	pubAfterDel, _ := filepath.Glob(filepath.Join(st.cfg.MediaRoot, "public", "*.webp"))
	if len(pubAfterDel) != 0 {
		t.Fatalf("expected zero public files after DELETE, found %v", pubAfterDel)
	}

	// Logout & LogoutAll invalidate session cookies
	reqLogout := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout", nil)
	reqLogout.AddCookie(partnerCookie)
	wLogout := httptest.NewRecorder()
	st.router.ServeHTTP(wLogout, reqLogout)
	if wLogout.Code != http.StatusOK {
		t.Fatalf("logout got %d", wLogout.Code)
	}
	reqMeAfter := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	reqMeAfter.AddCookie(partnerCookie)
	wMeAfter := httptest.NewRecorder()
	st.router.ServeHTTP(wMeAfter, reqMeAfter)
	if wMeAfter.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after logout, got %d", wMeAfter.Code)
	}

	cookie2 := loginCookie(t, st.router, "partner_user", "partner-pass-123")
	reqLogoutAll := httptest.NewRequest(http.MethodPost, "/api/v1/auth/logout-all", nil)
	reqLogoutAll.AddCookie(cookie2)
	wLogoutAll := httptest.NewRecorder()
	st.router.ServeHTTP(wLogoutAll, reqLogoutAll)
	if wLogoutAll.Code != http.StatusOK {
		t.Fatalf("logout-all got %d", wLogoutAll.Code)
	}
	reqMeAfterAll := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	reqMeAfterAll.AddCookie(cookie2)
	wMeAfterAll := httptest.NewRecorder()
	st.router.ServeHTTP(wMeAfterAll, reqMeAfterAll)
	if wMeAfterAll.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 after logout-all, got %d", wMeAfterAll.Code)
	}
}

func uploadArtwork(t *testing.T, st *testStack, cookie *http.Cookie, title, visibility string) artworkResponse {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("title", title)
	_ = mw.WriteField("visibility", visibility)
	fw, err := mw.CreateFormFile("file", "idor.png")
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

func artworksForUser(t *testing.T, st *testStack, cookie *http.Cookie) []artworkResponse {
	t.Helper()
	req := httptest.NewRequest(http.MethodGet, "/api/v1/artworks", nil)
	req.AddCookie(cookie)
	w := httptest.NewRecorder()
	st.router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("list status=%d body=%s", w.Code, w.Body.String())
	}
	var resp struct {
		Items []artworkResponse `json:"items"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatal(err)
	}
	return resp.Items
}

func TestAPI_IDORCrossAccountUpdateAndDeleteRejected(t *testing.T) {
	st := newTestStack(t)
	partnerCookie := loginCookie(t, st.router, "partner_user", "partner-pass-123")
	ownerCookie := loginCookie(t, st.router, "owner_user", "owner-pass-123")

	ownerArtwork := uploadArtwork(t, st, ownerCookie, "Owner Secret", "private")
	before := artworksForUser(t, st, ownerCookie)
	if len(before) != 1 || before[0].ID != ownerArtwork.ID || before[0].Title != "Owner Secret" || before[0].Visibility != "private" {
		t.Fatalf("unexpected owner artwork baseline: %+v", before)
	}

	reqPatch := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+ownerArtwork.ID,
		bytes.NewReader([]byte(`{"visibility":"public","title":"hijacked"}`)))
	reqPatch.Header.Set("Content-Type", "application/json")
	reqPatch.AddCookie(partnerCookie)
	wPatch := httptest.NewRecorder()
	st.router.ServeHTTP(wPatch, reqPatch)
	if wPatch.Code != http.StatusNotFound {
		t.Fatalf("cross-account PATCH got %d, want 404 body=%s", wPatch.Code, wPatch.Body.String())
	}

	afterPatch := artworksForUser(t, st, ownerCookie)
	if len(afterPatch) != 1 || afterPatch[0].Title != "Owner Secret" || afterPatch[0].Visibility != "private" {
		t.Fatalf("cross-account PATCH mutated owner artwork: %+v", afterPatch)
	}
	privFiles, _ := filepath.Glob(filepath.Join(st.cfg.MediaRoot, "private", "*.webp"))
	pubFiles, _ := filepath.Glob(filepath.Join(st.cfg.MediaRoot, "public", "*.webp"))
	if len(privFiles) != 2 || len(pubFiles) != 0 {
		t.Fatalf("cross-account PATCH moved media: priv=%d pub=%d", len(privFiles), len(pubFiles))
	}

	reqDel := httptest.NewRequest(http.MethodDelete, "/api/v1/artworks/"+ownerArtwork.ID, nil)
	reqDel.AddCookie(partnerCookie)
	wDel := httptest.NewRecorder()
	st.router.ServeHTTP(wDel, reqDel)
	if wDel.Code != http.StatusNotFound {
		t.Fatalf("cross-account DELETE got %d, want 404 body=%s", wDel.Code, wDel.Body.String())
	}

	afterDel := artworksForUser(t, st, ownerCookie)
	if len(afterDel) != 1 || afterDel[0].ID != ownerArtwork.ID {
		t.Fatalf("cross-account DELETE removed owner artwork: %+v", afterDel)
	}
	privFiles, _ = filepath.Glob(filepath.Join(st.cfg.MediaRoot, "private", "*.webp"))
	if len(privFiles) != 2 {
		t.Fatalf("cross-account DELETE removed media: priv=%d", len(privFiles))
	}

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
