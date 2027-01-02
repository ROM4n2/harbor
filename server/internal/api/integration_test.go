package api

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"harbor/server/internal/auth"
	"harbor/server/internal/config"
	"harbor/server/internal/db"
	"harbor/server/internal/media"
	"harbor/server/internal/migrate"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

func TestIntegration_RealPostgresAndRedis(t *testing.T) {
	dbURL := os.Getenv("HARBOR_TEST_DATABASE_URL")
	redisAddr := os.Getenv("HARBOR_TEST_REDIS_ADDR")
	if dbURL == "" || redisAddr == "" {
		t.Skip("HARBOR_TEST_DATABASE_URL or HARBOR_TEST_REDIS_ADDR not set; skipping live DB/Redis integration test")
	}

	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		t.Fatalf("pgxpool.New: %v", err)
	}
	defer pool.Close()

	// Verify concurrent ApplyUp calls are serialized cleanly via pg_advisory_xact_lock.
	var migWG sync.WaitGroup
	migErrs := make(chan error, 4)
	for i := 0; i < 4; i++ {
		migWG.Add(1)
		go func() {
			defer migWG.Done()
			migErrs <- migrate.ApplyUp(ctx, pool)
		}()
	}
	migWG.Wait()
	close(migErrs)
	for mErr := range migErrs {
		if mErr != nil {
			t.Fatalf("concurrent migrate.ApplyUp: %v", mErr)
		}
	}

	rdb := redis.NewClient(&redis.Options{
		Addr:         redisAddr,
		Password:     os.Getenv("HARBOR_TEST_REDIS_PASSWORD"),
		DialTimeout:  3 * time.Second,
		ReadTimeout:  3 * time.Second,
		WriteTimeout: 3 * time.Second,
	})
	defer func() { _ = rdb.Close() }()
	if err := rdb.Ping(ctx).Err(); err != nil {
		t.Fatalf("redis Ping: %v", err)
	}

	q := db.New(pool)
	if err := auth.SeedWhitelistUser(ctx, q, "int_owner", "owner", "integration-owner-123"); err != nil {
		t.Fatalf("SeedWhitelistUser owner: %v", err)
	}
	if err := auth.SeedWhitelistUser(ctx, q, "int_partner", "partner", "integration-partner-123"); err != nil {
		t.Fatalf("SeedWhitelistUser partner: %v", err)
	}

	ownerUser, err := q.GetUserByUsername(ctx, "int_owner")
	if err != nil || ownerUser.Role != "owner" {
		t.Fatalf("GetUserByUsername owner: user=%+v err=%v", ownerUser, err)
	}
	partnerUser, err := q.GetUserByUsername(ctx, "int_partner")
	if err != nil || partnerUser.Role != "partner" {
		t.Fatalf("GetUserByUsername partner: user=%+v err=%v", partnerUser, err)
	}

	mediaRoot := t.TempDir()
	store, err := media.NewLocalStore(mediaRoot)
	if err != nil {
		t.Fatalf("NewLocalStore: %v", err)
	}

	cfg := config.Config{
		ListenAddr:        ":8080",
		DatabaseURL:       dbURL,
		RedisAddr:         redisAddr,
		SessionSecret:     "0123456789abcdef0123456789abcdef",
		CookieDomain:      "",
		CookieSecure:      false,
		MediaRoot:         mediaRoot,
		MaxUploadBytes:    20 << 20,
		DecodeConcurrency: 2,
		SessionTTL:        time.Hour,
		LoginMaxAttempts:  5,
		LoginWindow:       15 * time.Minute,
		TrustedProxies:    []string{"127.0.0.1", "::1", "172.16.0.0/12"},
	}

	sessions := auth.NewSessionStore(rdb, auth.SessionConfig{
		Secret:       cfg.SessionSecret,
		CookieDomain: cfg.CookieDomain,
		CookieSecure: cfg.CookieSecure,
		TTL:          cfg.SessionTTL,
	})
	router := NewRouter(Deps{
		Config:          cfg,
		Logger:          slog.New(slog.NewJSONHandler(io.Discard, nil)),
		Querier:         q,
		TxRunner:        &PGXTxRunner{Pool: pool},
		DBPinger:        NewPGPinger(pool),
		RedisPinger:     NewRedisPinger(rdb),
		Sessions:        sessions,
		Limiter:         auth.NewLoginLimiter(rdb, cfg.LoginMaxAttempts, cfg.LoginWindow),
		UsernameLimiter: auth.NewUsernameLoginLimiter(rdb),
		Processor:       media.NewProcessor(cfg.DecodeConcurrency, ""),
		Store:           store,
		IPHashSalt:      cfg.SessionSecret,
	})

	doReq := func(req *http.Request) *httptest.ResponseRecorder {
		req.RemoteAddr = "172.18.0.1:41234"
		req.Header.Set("Origin", "http://"+req.Host)
		req.Header.Set("X-Real-IP", "203.0.113.25")
		w := httptest.NewRecorder()
		router.ServeHTTP(w, req)
		return w
	}

	loginAs := func(username, password string) *http.Cookie {
		body, _ := json.Marshal(map[string]string{"username": username, "password": password})
		req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		w := doReq(req)
		if w.Code != http.StatusOK {
			t.Fatalf("integration login(%s) got %d body=%s", username, w.Code, w.Body.String())
		}
		return w.Result().Cookies()[0]
	}

	ownerCookie := loginAs("int_owner", "integration-owner-123")
	partnerCookie := loginAs("int_partner", "integration-partner-123")

	t.Run("game survives new pool", func(t *testing.T) {
		testGameRestart(t, pool, sessions, ownerUser, partnerUser, ownerCookie, partnerCookie)
	})
	t.Run("multi-chapter migration upgrade and cycle", func(t *testing.T) {
		testGameMultiChapterUpgradeAndCycle(t, pool, sessions, ownerUser, partnerUser)
	})

	// Owner uploads a private artwork.
	var upBuf bytes.Buffer
	mw := multipart.NewWriter(&upBuf)
	_ = mw.WriteField("title", "Integration Co-Creation")
	_ = mw.WriteField("visibility", "private")
	fw, err := mw.CreateFormFile("file", "int.png")
	if err != nil {
		t.Fatal(err)
	}
	_, _ = fw.Write(samplePNG(t))
	_ = mw.Close()

	reqUp := httptest.NewRequest(http.MethodPost, "/api/v1/artworks", &upBuf)
	reqUp.Header.Set("Content-Type", mw.FormDataContentType())
	reqUp.AddCookie(ownerCookie)
	wUp := doReq(reqUp)
	if wUp.Code != http.StatusCreated {
		t.Fatalf("integration upload got %d body=%s", wUp.Code, wUp.Body.String())
	}
	var upResp struct {
		Item artworkResponse `json:"item"`
	}
	if err := json.Unmarshal(wUp.Body.Bytes(), &upResp); err != nil {
		t.Fatal(err)
	}
	if upResp.Item.AuthorID != ownerUser.ID.String() {
		t.Fatalf("upload author_id=%q, want %s", upResp.Item.AuthorID, ownerUser.ID)
	}

	// Anonymous write must return 401.
	reqAnon := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+upResp.Item.ID, strings.NewReader(`{"title":"anon"}`))
	reqAnon.Header.Set("Content-Type", "application/json")
	if w := doReq(reqAnon); w.Code != http.StatusUnauthorized {
		t.Fatalf("anonymous PATCH got %d, want 401", w.Code)
	}

	// Partner PATCHes owner's artwork -> 200 OK under ADR-0003 co-creation waiver.
	reqPatch := httptest.NewRequest(http.MethodPatch, "/api/v1/artworks/"+upResp.Item.ID, strings.NewReader(`{"visibility":"public","title":"Co-Edited"}`))
	reqPatch.Header.Set("Content-Type", "application/json")
	reqPatch.AddCookie(partnerCookie)
	if w := doReq(reqPatch); w.Code != http.StatusOK {
		t.Fatalf("partner PATCH got %d body=%s", w.Code, w.Body.String())
	}

	// Public endpoint omits author_id.
	wPub := doReq(httptest.NewRequest(http.MethodGet, "/api/v1/public/artworks", nil))
	if wPub.Code != http.StatusOK || strings.Contains(wPub.Body.String(), "author_id") {
		t.Fatalf("public artworks status=%d body=%s", wPub.Code, wPub.Body.String())
	}

	// Partner accessing /api/v1/audit-logs must remain 403.
	reqPartnerAudit := httptest.NewRequest(http.MethodGet, "/api/v1/audit-logs", nil)
	reqPartnerAudit.AddCookie(partnerCookie)
	if w := doReq(reqPartnerAudit); w.Code != http.StatusForbidden {
		t.Fatalf("partner audit-logs got %d, want 403", w.Code)
	}

	// Partner DELETEs owner's artwork -> 200 OK.
	reqDel := httptest.NewRequest(http.MethodDelete, "/api/v1/artworks/"+upResp.Item.ID, nil)
	reqDel.AddCookie(partnerCookie)
	if w := doReq(reqDel); w.Code != http.StatusOK {
		t.Fatalf("partner DELETE got %d body=%s", w.Code, w.Body.String())
	}

	// Owner reads /api/v1/audit-logs and sees partner as actor with original author_id in detail.
	reqOwnerAudit := httptest.NewRequest(http.MethodGet, "/api/v1/audit-logs?limit=20", nil)
	reqOwnerAudit.AddCookie(ownerCookie)
	wAudit := doReq(reqOwnerAudit)
	if wAudit.Code != http.StatusOK {
		t.Fatalf("owner audit-logs got %d body=%s", wAudit.Code, wAudit.Body.String())
	}
	var auditResp struct {
		Items []auditLogItem `json:"items"`
	}
	if err := json.Unmarshal(wAudit.Body.Bytes(), &auditResp); err != nil {
		t.Fatal(err)
	}
	var sawUpdate, sawDelete bool
	for _, item := range auditResp.Items {
		if item.TargetID != upResp.Item.ID || item.ActorUsername != "int_partner" {
			continue
		}
		if item.Detail["author_id"] != ownerUser.ID.String() {
			t.Fatalf("audit %s detail.author_id=%v, want %s", item.Action, item.Detail["author_id"], ownerUser.ID)
		}
		if item.Action == "artwork.update" {
			sawUpdate = true
		}
		if item.Action == "artwork.delete" {
			sawDelete = true
		}
	}
	if !sawUpdate || !sawDelete {
		t.Fatalf("expected both artwork.update and artwork.delete audits by int_partner; got %+v", auditResp.Items)
	}

	// SeedWhitelistUserWithRevoke revokes partner's active Redis session immediately.
	if _, err := auth.SeedWhitelistUserWithRevoke(ctx, q, sessions, "int_partner", "partner", "integration-partner-rotated-456"); err != nil {
		t.Fatalf("SeedWhitelistUserWithRevoke: %v", err)
	}
	reqMe := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	reqMe.AddCookie(partnerCookie)
	if w := doReq(reqMe); w.Code != http.StatusUnauthorized {
		t.Fatalf("expected partner session revoked after seed-user rotation, got %d", w.Code)
	}
}
