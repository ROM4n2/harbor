package api

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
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
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/redis/go-redis/v9"
)

type fakePinger struct {
	err error
}

func (p *fakePinger) Ping(context.Context) error { return p.err }

type memRepo struct {
	mu       sync.Mutex
	users    map[string]db.User
	artworks map[uuid.UUID]db.Artwork
	media    map[uuid.UUID]db.MediaAsset
	audits   []db.AuditLog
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
	return cp
}

func (m *memRepo) WithTx(_ context.Context, fn func(q db.Querier) error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	snap := m.clone()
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
	var out []db.Artwork
	for _, a := range m.artworks {
		if vis == "" || a.Visibility == vis {
			out = append(out, a)
		}
	}
	return out, nil
}

func (m *memRepo) CountArtworksByVisibility(_ context.Context) (db.CountArtworksByVisibilityRow, error) {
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
	a, ok := m.artworks[arg.ID]
	if !ok {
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

func (m *memRepo) DeleteArtwork(_ context.Context, id uuid.UUID) (db.Artwork, error) {
	a, ok := m.artworks[id]
	if !ok {
		return db.Artwork{}, errors.New("no rows in result set")
	}
	delete(m.artworks, id)
	for mid, ma := range m.media {
		if ma.ArtworkID == id {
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
	var out []db.ListAuditLogsRow
	for i := len(m.audits) - 1; i >= 0; i-- {
		a := m.audits[i]
		out = append(out, db.ListAuditLogsRow{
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
	return out, nil
}

func (m *memRepo) CountAuditLogs(_ context.Context) (int64, error) {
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
	proc := media.NewProcessor(cfg.DecodeConcurrency, "")
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))

	router := NewRouter(Deps{
		Config:      cfg,
		Logger:      logger,
		Querier:     repo,
		TxRunner:    repo,
		DBPinger:    &fakePinger{},
		RedisPinger: NewRedisPinger(rdb),
		Sessions:    sessions,
		Limiter:     limiter,
		Processor:   proc,
		Store:       store,
		IPHashSalt:  "test-salt",
	})

	return &testStack{router: router, repo: repo, mr: mr, store: store, cfg: cfg}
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
