package api

import (
	"context"
	"os"
	"testing"

	"harbor/server/internal/auth"
	"harbor/server/internal/db"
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

	if err := migrate.ApplyUp(ctx, pool); err != nil {
		t.Fatalf("migrate.ApplyUp: %v", err)
	}
	if err := migrate.ApplyUp(ctx, pool); err != nil {
		t.Fatalf("idempotent second migrate.ApplyUp: %v", err)
	}

	rdb := redis.NewClient(&redis.Options{Addr: redisAddr})
	defer func() { _ = rdb.Close() }()
	if err := rdb.Ping(ctx).Err(); err != nil {
		t.Fatalf("redis Ping: %v", err)
	}

	q := db.New(pool)
	if err := auth.SeedWhitelistUser(ctx, q, "int_owner", "owner", "integration-pass-123"); err != nil {
		t.Fatalf("SeedWhitelistUser: %v", err)
	}
	user, err := q.GetUserByUsername(ctx, "int_owner")
	if err != nil {
		t.Fatalf("GetUserByUsername: %v", err)
	}
	if user.Role != "owner" {
		t.Fatalf("expected owner role, got %q", user.Role)
	}
}
