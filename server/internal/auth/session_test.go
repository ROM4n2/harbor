package auth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"harbor/server/internal/db"

	"github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

func newTestRedis(t *testing.T) (*miniredis.Miniredis, *redis.Client) {
	t.Helper()
	mr := miniredis.RunT(t)
	rdb := redis.NewClient(&redis.Options{Addr: mr.Addr()})
	t.Cleanup(func() { _ = rdb.Close() })
	return mr, rdb
}

func TestSessionStore_LifecycleAndRevokeAll(t *testing.T) {
	_, rdb := newTestRedis(t)
	store := NewSessionStore(rdb, SessionConfig{
		Secret:       "0123456789abcdef0123456789abcdef",
		CookieName:   "harbor_session",
		CookieDomain: "space.xn--my-qc1d4t.world",
		CookieSecure: true,
		TTL:          time.Hour,
	})

	user := db.User{
		ID:       uuid.New(),
		Username: "partner_alice",
		Role:     "partner",
		IsActive: true,
	}

	ctx := context.Background()
	s1, err := store.Create(ctx, user)
	if err != nil {
		t.Fatalf("Create s1 failed: %v", err)
	}
	s2, err := store.Create(ctx, user)
	if err != nil {
		t.Fatalf("Create s2 failed: %v", err)
	}

	got1, err := store.Get(ctx, s1.ID)
	if err != nil {
		t.Fatalf("Get s1 failed: %v", err)
	}
	if got1.UserID != user.ID || got1.Role != "partner" {
		t.Fatalf("unexpected session payload: %+v", got1)
	}

	// Revoke single session
	if err := store.Revoke(ctx, s1.ID); err != nil {
		t.Fatalf("Revoke s1 failed: %v", err)
	}
	if _, err := store.Get(ctx, s1.ID); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("expected ErrSessionNotFound after revoke, got %v", err)
	}
	inSet1, err := rdb.SIsMember(ctx, userSessionsKey(user.ID), s1.ID).Result()
	if err != nil {
		t.Fatalf("SIsMember s1: %v", err)
	}
	if inSet1 {
		t.Fatal("expected Revoke to synchronously SRem s1 from harbor:user_sess:<uid>")
	}
	inSet2, err := rdb.SIsMember(ctx, userSessionsKey(user.ID), s2.ID).Result()
	if err != nil || !inSet2 {
		t.Fatalf("expected s2 to remain in harbor:user_sess:<uid>, got member=%v err=%v", inSet2, err)
	}
	if _, err := store.Get(ctx, s2.ID); err != nil {
		t.Fatalf("expected s2 to remain active, got %v", err)
	}

	// RevokeAllForUser invalidates remaining active sessions
	if err := store.RevokeAllForUser(ctx, user.ID); err != nil {
		t.Fatalf("RevokeAllForUser failed: %v", err)
	}
	if _, err := store.Get(ctx, s2.ID); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("expected ErrSessionNotFound for s2 after RevokeAllForUser, got %v", err)
	}
}

func TestSessionStore_CookiesAndTampering(t *testing.T) {
	_, rdb := newTestRedis(t)
	store := NewSessionStore(rdb, SessionConfig{
		Secret:       "0123456789abcdef0123456789abcdef",
		CookieName:   "harbor_session",
		CookieDomain: "space.xn--my-qc1d4t.world",
		CookieSecure: true,
		TTL:          time.Hour,
	})

	rec := httptest.NewRecorder()
	store.SetSessionCookie(rec, "sess-abc")
	cookies := rec.Result().Cookies()
	if len(cookies) != 1 {
		t.Fatalf("expected 1 Set-Cookie, got %d", len(cookies))
	}
	c := cookies[0]
	if !c.HttpOnly || !c.Secure || c.SameSite != http.SameSiteStrictMode {
		t.Fatalf("cookie security flags missing: HttpOnly=%v Secure=%v SameSite=%v", c.HttpOnly, c.Secure, c.SameSite)
	}

	req := httptest.NewRequest(http.MethodGet, "/", nil)
	req.AddCookie(c)
	id, ok := store.ReadSessionCookie(req)
	if !ok || id != "sess-abc" {
		t.Fatalf("ReadSessionCookie=%q, ok=%v; want sess-abc, true", id, ok)
	}

	// Tampered signature must fail
	reqTampered := httptest.NewRequest(http.MethodGet, "/", nil)
	reqTampered.AddCookie(&http.Cookie{Name: "harbor_session", Value: strings.Replace(c.Value, "sess-abc", "sess-xyz", 1)})
	if _, ok := store.ReadSessionCookie(reqTampered); ok {
		t.Fatal("expected tampered cookie to be rejected")
	}

	recClear := httptest.NewRecorder()
	store.ClearSessionCookie(recClear)
	cleared := recClear.Result().Cookies()[0]
	if cleared.MaxAge != -1 || cleared.Value != "" || cleared.SameSite != http.SameSiteStrictMode {
		t.Fatalf("expected cleared cookie MaxAge=-1, empty value, SameSite=Strict; got %+v", cleared)
	}
}

func TestSessionStore_RedisFailureIsFailClosed(t *testing.T) {
	mr, rdb := newTestRedis(t)
	store := NewSessionStore(rdb, SessionConfig{
		Secret:       "0123456789abcdef0123456789abcdef",
		CookieName:   "harbor_session",
		CookieDomain: "space.xn--my-qc1d4t.world",
		CookieSecure: true,
		TTL:          time.Hour,
	})

	mr.Close()

	ctx := context.Background()
	_, err := store.Create(ctx, db.User{ID: uuid.New(), Username: "owner", Role: "owner"})
	if err == nil || errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("expected backend Redis error on Create (Fail-Closed), got %v", err)
	}
	_, err = store.Get(ctx, "any-session-id")
	if err == nil || errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("expected backend Redis error on Get (Fail-Closed), got %v", err)
	}
}
