package migrate

import (
	"context"
	"fmt"
	"io/fs"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"harbor/server/migrations"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Migration represents a paired up/down SQL schema migration.
type Migration struct {
	Version int64
	Name    string
	UpSQL   string
	DownSQL string
}

type txPool interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Begin(ctx context.Context) (pgx.Tx, error)
}

// ParseMigrations reads and validates paired NNNNNN_name.{up,down}.sql files from fsys.
func ParseMigrations(fsys fs.FS) ([]Migration, error) {
	entries, err := fs.ReadDir(fsys, ".")
	if err != nil {
		return nil, fmt.Errorf("read migrations directory: %w", err)
	}

	byVersion := make(map[int64]*Migration)
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".sql") {
			continue
		}
		version, name, direction, err := parseMigrationFilename(entry.Name())
		if err != nil {
			return nil, err
		}
		raw, err := fs.ReadFile(fsys, filepath.ToSlash(entry.Name()))
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", entry.Name(), err)
		}
		mig := ensureMigration(byVersion, version, name)
		if mig.Name != name {
			return nil, fmt.Errorf("migration %d name mismatch: %q vs %q", version, mig.Name, name)
		}
		if direction == "up" {
			mig.UpSQL = string(raw)
		} else {
			mig.DownSQL = string(raw)
		}
	}

	out := make([]Migration, 0, len(byVersion))
	for _, mig := range byVersion {
		if strings.TrimSpace(mig.UpSQL) == "" || strings.TrimSpace(mig.DownSQL) == "" {
			return nil, fmt.Errorf("migration %06d_%s must have non-empty up and down SQL", mig.Version, mig.Name)
		}
		out = append(out, *mig)
	}
	sort.Slice(out, func(i, j int) bool {
		return out[i].Version < out[j].Version
	})
	return out, nil
}

// ApplyUp idempotently applies all embedded up-migrations against PostgreSQL.
func ApplyUp(ctx context.Context, pool *pgxpool.Pool) error {
	if pool == nil {
		return fmt.Errorf("postgres pool must not be nil")
	}
	migs, err := ParseMigrations(migrations.FS)
	if err != nil {
		return err
	}
	return applyMigrations(ctx, pool, migs)
}

const advisoryLockSQL = `SELECT pg_advisory_xact_lock(742819304112)`

func applyMigrations(ctx context.Context, db txPool, migs []Migration) error {
	if err := ensureSchemaMigrationsTable(ctx, db); err != nil {
		return err
	}

	for _, mig := range migs {
		if err := applyOne(ctx, db, mig); err != nil {
			return err
		}
	}
	return nil
}

func ensureSchemaMigrationsTable(ctx context.Context, db txPool) error {
	const createTableSQL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
	version BIGINT PRIMARY KEY,
	name TEXT NOT NULL,
	applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`
	tx, err := db.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin schema_migrations setup: %w", err)
	}
	defer func() {
		rollbackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rollbackCtx)
	}()

	if _, err := tx.Exec(ctx, advisoryLockSQL); err != nil {
		return fmt.Errorf("acquire migration advisory lock: %w", err)
	}
	if _, err := tx.Exec(ctx, createTableSQL); err != nil {
		return fmt.Errorf("ensure schema_migrations table: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit schema_migrations setup: %w", err)
	}
	return nil
}

func applyOne(ctx context.Context, db txPool, mig Migration) error {
	tx, err := db.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin migration %06d: %w", mig.Version, err)
	}
	defer func() {
		rollbackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer cancel()
		_ = tx.Rollback(rollbackCtx)
	}()

	if _, err := tx.Exec(ctx, advisoryLockSQL); err != nil {
		return fmt.Errorf("acquire migration %06d advisory lock: %w", mig.Version, err)
	}

	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM schema_migrations WHERE version = $1)`, mig.Version).Scan(&exists); err != nil {
		return fmt.Errorf("check migration %06d state: %w", mig.Version, err)
	}
	if exists {
		return tx.Commit(ctx)
	}

	if _, err := tx.Exec(ctx, mig.UpSQL); err != nil {
		return fmt.Errorf("execute migration %06d_%s: %w", mig.Version, mig.Name, err)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO schema_migrations (version, name) VALUES ($1, $2)`, mig.Version, mig.Name); err != nil {
		return fmt.Errorf("record migration %06d_%s: %w", mig.Version, mig.Name, err)
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit migration %06d_%s: %w", mig.Version, mig.Name, err)
	}
	return nil
}

func parseMigrationFilename(filename string) (int64, string, string, error) {
	var direction string
	var stem string
	switch {
	case strings.HasSuffix(filename, ".up.sql"):
		direction = "up"
		stem = strings.TrimSuffix(filename, ".up.sql")
	case strings.HasSuffix(filename, ".down.sql"):
		direction = "down"
		stem = strings.TrimSuffix(filename, ".down.sql")
	default:
		return 0, "", "", fmt.Errorf("invalid migration filename %q: expected .up.sql or .down.sql", filename)
	}

	idx := strings.IndexByte(stem, '_')
	if idx <= 0 || idx == len(stem)-1 {
		return 0, "", "", fmt.Errorf("invalid migration filename %q: expected NNNNNN_name", filename)
	}
	version, err := strconv.ParseInt(stem[:idx], 10, 64)
	if err != nil || version <= 0 {
		return 0, "", "", fmt.Errorf("invalid migration version in %q", filename)
	}
	return version, stem[idx+1:], direction, nil
}

func ensureMigration(m map[int64]*Migration, version int64, name string) *Migration {
	if existing, ok := m[version]; ok {
		return existing
	}
	created := &Migration{Version: version, Name: name}
	m[version] = created
	return created
}
