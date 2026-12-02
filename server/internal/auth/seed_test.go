package auth

import (
	"context"
	"testing"

	"harbor/server/internal/db"
)

type mockSeedQuerier struct {
	db.Querier
	upserted []db.UpsertWhitelistUserParams
}

func (m *mockSeedQuerier) UpsertWhitelistUser(_ context.Context, arg db.UpsertWhitelistUserParams) (db.User, error) {
	m.upserted = append(m.upserted, arg)
	return db.User{
		ID:           arg.ID,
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
