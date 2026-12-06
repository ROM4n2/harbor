package auth

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"harbor/server/internal/db"

	"github.com/google/uuid"
)

// SessionRevoker revokes all existing sessions belonging to a user.
type SessionRevoker interface {
	RevokeAllForUser(ctx context.Context, userID uuid.UUID) error
}

// SeedWhitelistUser idempotently creates or updates an owner/partner whitelist account.
func SeedWhitelistUser(ctx context.Context, q db.Querier, username, role, password string) error {
	_, err := SeedWhitelistUserWithRevoke(ctx, q, nil, username, role, password)
	return err
}

// SeedWhitelistUserWithRevoke idempotently creates or updates an owner/partner whitelist account
// and revokes all existing sessions for that user when revoker is non-nil.
func SeedWhitelistUserWithRevoke(ctx context.Context, q db.Querier, revoker SessionRevoker, username, role, password string) (db.User, error) {
	if q == nil {
		return db.User{}, errors.New("querier must not be nil")
	}
	cleanUser := strings.TrimSpace(username)
	if cleanUser == "" {
		return db.User{}, errors.New("username must not be empty")
	}
	cleanRole := strings.TrimSpace(role)
	if cleanRole != "owner" && cleanRole != "partner" {
		return db.User{}, fmt.Errorf("invalid whitelist role %q: must be owner or partner", role)
	}
	if len(password) < minPasswordLen {
		return db.User{}, fmt.Errorf("password must be at least %d characters", minPasswordLen)
	}

	hash, err := HashPassword(password)
	if err != nil {
		return db.User{}, err
	}

	user, err := q.UpsertWhitelistUser(ctx, db.UpsertWhitelistUserParams{
		ID:           uuid.New(),
		Username:     cleanUser,
		Role:         cleanRole,
		PasswordHash: hash,
		IsActive:     true,
	})
	if err != nil {
		return db.User{}, fmt.Errorf("upsert whitelist user %q: %w", cleanUser, err)
	}
	if revoker != nil {
		if err := revoker.RevokeAllForUser(ctx, user.ID); err != nil {
			return db.User{}, fmt.Errorf("revoke sessions for whitelist user %q: %w", cleanUser, err)
		}
	}
	return user, nil
}
