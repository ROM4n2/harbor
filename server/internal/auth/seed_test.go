package auth

import (
	"context"
	"errors"
	"testing"
	"time"

	"harbor/server/internal/db"

	"github.com/google/uuid"
)

type mockSeedQuerier struct {
	db.Querier
	upserted []db.UpsertWhitelistUserParams
	byUser   map[string]uuid.UUID
}

func (m *mockSeedQuerier) UpsertWhitelistUser(_ context.Context, arg db.UpsertWhitelistUserParams) (db.User, error) {
	m.upserted = append(m.upserted, arg)
	id := arg.ID
	if m.byUser == nil {
		m.byUser = map[string]uuid.UUID{}
	}
	if existing, ok := m.byUser[arg.Username]; ok {
		id = existing
	} else {
		m.byUser[arg.Username] = id
	}
	return db.User{
		ID:           id,
		Username:     arg.Username,
		Role:         arg.Role,
		PasswordHash: arg.PasswordHash,
		IsActive:     arg.IsActive,
	}, nil
}

func TestSeedWhitelistUser_ValidationAndIdempotency(t *testing.T) {
	mq := &mockSeedQuerier{}
	ctx := context.Background()

	// Reject invalid roles and empty/short passwords
	if err := SeedWhitelistUser(ctx, mq, "alice", "admin", "strong-password-123"); err == nil {
		t.Fatal("expected non-whitelist role 'admin' to be rejected")
	}
	if err := SeedWhitelistUser(ctx, mq, "alice", "partner", ""); err == nil {
		t.Fatal("expected empty password to be rejected")
	}
	if err := SeedWhitelistUser(ctx, mq, "", "owner", "strong-password-123"); err == nil {
		t.Fatal("expected empty username to be rejected")
	}

	// Valid owner & partner upsert
	if err := SeedWhitelistUser(ctx, mq, "haoyu", "owner", "owner-secret-1234"); err != nil {
		t.Fatalf("seed owner failed: %v", err)
	}
	if err := SeedWhitelistUser(ctx, mq, "partner", "partner", "partner-secret-1234"); err != nil {
		t.Fatalf("seed partner failed: %v", err)
	}
	if len(mq.upserted) != 2 {
		t.Fatalf("expected 2 upserted users, got %d", len(mq.upserted))
	}
	ok, err := VerifyPassword("partner-secret-1234", mq.upserted[1].PasswordHash)
	if err != nil || !ok {
		t.Fatalf("expected seeded password hash to verify, got ok=%v err=%v", ok, err)
	}
}

func TestSeedWhitelistUserWithRevoke_InvalidatesExistingRedisSessions(t *testing.T) {
	_, rdb := newTestRedis(t)
	store := NewSessionStore(rdb, SessionConfig{
		Secret:       "0123456789abcdef0123456789abcdef",
		CookieName:   "harbor_session",
		CookieDomain: "space.xn--my-qc1d4t.world",
		CookieSecure: true,
		TTL:          time.Hour,
	})
	mq := &mockSeedQuerier{}
	ctx := context.Background()

	user, err := SeedWhitelistUserWithRevoke(ctx, mq, store, "haoyu", "owner", "initial-pass-1234")
	if err != nil {
		t.Fatalf("initial seed failed: %v", err)
	}
	sess, err := store.Create(ctx, user)
	if err != nil {
		t.Fatalf("Create session failed: %v", err)
	}
	if _, err := store.Get(ctx, sess.ID); err != nil {
		t.Fatalf("expected session active before re-seed, got %v", err)
	}

	// Rotating password via seed-user must revoke all existing sessions for that user.
	updated, err := SeedWhitelistUserWithRevoke(ctx, mq, store, "haoyu", "owner", "rotated-pass-5678")
	if err != nil {
		t.Fatalf("re-seed failed: %v", err)
	}
	if updated.ID != user.ID {
		t.Fatalf("expected stable user ID %s, got %s", user.ID, updated.ID)
	}
	if _, err := store.Get(ctx, sess.ID); !errors.Is(err, ErrSessionNotFound) {
		t.Fatalf("expected old session revoked after seed-user password rotation, got %v", err)
	}
}
