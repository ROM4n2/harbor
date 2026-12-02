package auth

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"harbor/server/internal/db"
	"harbor/server/internal/httperr"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func init() {
	gin.SetMode(gin.TestMode)
}

type mockAuditQuerier struct {
	db.Querier
	inserted        []db.InsertAuditLogParams
	ctxErrAtCall    error
	deadlinePresent bool
	returnErr       error
}

func (m *mockAuditQuerier) InsertAuditLog(ctx context.Context, arg db.InsertAuditLogParams) (db.AuditLog, error) {
	m.ctxErrAtCall = ctx.Err()
	_, m.deadlinePresent = ctx.Deadline()
	m.inserted = append(m.inserted, arg)
	if m.returnErr != nil {
		return db.AuditLog{}, m.returnErr
	}
	return db.AuditLog{ID: int64(len(m.inserted)), Action: arg.Action, Result: arg.Result}, nil
}

func TestRequireAuthAndRequireRole(t *testing.T) {
	mr, rdb := newTestRedis(t)
	store := NewSessionStore(rdb, SessionConfig{
		Secret:       "0123456789abcdef0123456789abcdef",
		CookieName:   "harbor_session",
		CookieDomain: "space.xn--my-qc1d4t.world",
		CookieSecure: false,
		TTL:          time.Hour,
	})
	logger := slog.New(slog.NewJSONHandler(io.Discard, nil))

	partner := db.User{ID: uuid.New(), Username: "partner", Role: "partner", IsActive: true}
	owner := db.User{ID: uuid.New(), Username: "owner", Role: "owner", IsActive: true}
	partnerSess, err := store.Create(context.Background(), partner)
	if err != nil {
		t.Fatal(err)
	}
	ownerSess, err := store.Create(context.Background(), owner)
	if err != nil {
		t.Fatal(err)
	}

	r := gin.New()
	r.Use(httperr.RequestIDMiddleware())
	r.GET("/me", RequireAuth(store, logger), func(c *gin.Context) {
		sess, _ := CurrentSession(c)
		c.JSON(http.StatusOK, gin.H{"role": sess.Role})
	})
	r.GET("/audit", RequireAuth(store, logger), RequireRole(logger, "owner"), func(c *gin.Context) {
		c.Status(http.StatusOK)
	})

	// 1. No cookie -> 401
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/me", nil))
	if w.Code != http.StatusUnauthorized {
		t.Fatalf("no cookie: got %d, want 401", w.Code)
	}

	// 2. Partner accessing owner route -> 403
	recPartner := httptest.NewRecorder()
	store.SetSessionCookie(recPartner, partnerSess.ID)
	reqAuditPartner := httptest.NewRequest(http.MethodGet, "/audit", nil)
	reqAuditPartner.AddCookie(recPartner.Result().Cookies()[0])
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, reqAuditPartner)
	if w2.Code != http.StatusForbidden {
		t.Fatalf("partner on /audit: got %d, want 403", w2.Code)
	}

	// 3. Owner accessing owner route -> 200
	recOwner := httptest.NewRecorder()
	store.SetSessionCookie(recOwner, ownerSess.ID)
	reqAuditOwner := httptest.NewRequest(http.MethodGet, "/audit", nil)
	reqAuditOwner.AddCookie(recOwner.Result().Cookies()[0])
	w3 := httptest.NewRecorder()
	r.ServeHTTP(w3, reqAuditOwner)
	if w3.Code != http.StatusOK {
		t.Fatalf("owner on /audit: got %d, want 200", w3.Code)
	}

	// 4. Redis down -> 503 Fail-Closed
	mr.Close()
	reqRedisDown := httptest.NewRequest(http.MethodGet, "/me", nil)
	reqRedisDown.AddCookie(recOwner.Result().Cookies()[0])
	w4 := httptest.NewRecorder()
	r.ServeHTTP(w4, reqRedisDown)
	if w4.Code != http.StatusServiceUnavailable {
		t.Fatalf("redis down: got %d, want 503", w4.Code)
	}
}

func TestRecordAudit_UsesWithoutCancelAndBoundedTimeout(t *testing.T) {
	reqCtx, cancel := context.WithCancel(context.Background())
	cancel() // Simulate client disconnect before teardown audit write

	mq := &mockAuditQuerier{}
	actorID := uuid.New()
	err := RecordAudit(reqCtx, mq, AuditEntry{
		ActorID:    uuid.NullUUID{UUID: actorID, Valid: true},
		Action:     "artwork.upload",
		TargetType: "artwork",
		TargetID:   "art-1",
		IPHash:     "abc123",
		Result:     "ok",
		Detail:     map[string]any{"visibility": "private"},
	})
	if err != nil {
		t.Fatalf("RecordAudit failed on cancelled parent ctx: %v", err)
	}
	if mq.ctxErrAtCall != nil {
		t.Fatalf("expected detached ctx.Err() == nil, got %v", mq.ctxErrAtCall)
	}
	if !mq.deadlinePresent {
		t.Fatal("expected bounded timeout deadline on detached audit context")
	}
	if len(mq.inserted) != 1 || mq.inserted[0].Action != "artwork.upload" {
		t.Fatalf("unexpected inserted audit logs: %+v", mq.inserted)
	}

	mqErr := &mockAuditQuerier{returnErr: errors.New("db failure")}
	if err := RecordAudit(context.Background(), mqErr, AuditEntry{Action: "login", TargetType: "user", Result: "fail"}); err == nil {
		t.Fatal("expected RecordAudit to surface db error")
	}
}
