package auth

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"harbor/server/internal/db"

	"github.com/google/uuid"
)

// SeedWhitelistUser idempotently creates or updates an owner/partner whitelist account.
func SeedWhitelistUser(ctx context.Context, q db.Querier, username, role, password string) error {
	if q == nil {
		return errors.New("querier must not be nil")
	}
	cleanUser := strings.TrimSpace(username)
	if cleanUser == "" {
		return errors.New("username must not be empty")
	}
	cleanRole := strings.TrimSpace(role)
	if cleanRole != "owner" && cleanRole != "partner" {
		return fmt.Errorf("invalid whitelist role %q: must be owner or partner", role)
	}
	if len(password) < minPasswordLen {
		return fmt.Errorf("password must be at least %d characters", minPasswordLen)
	}

	hash, err := HashPassword(password)
	if err != nil {
		return err
	}

	_, err = q.UpsertWhitelistUser(ctx, db.UpsertWhitelistUserParams{
		ID:           uuid.New(),
		Username:     cleanUser,
		Role:         cleanRole,
		PasswordHash: hash,
		IsActive:     true,
	})
	if err != nil {
		return fmt.Errorf("upsert whitelist user %q: %w", cleanUser, err)
	}
	return nil
}
