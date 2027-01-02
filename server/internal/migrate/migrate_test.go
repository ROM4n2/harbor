package migrate

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"harbor/server/migrations"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func TestParseMigrations_Embedded(t *testing.T) {
	migs, err := ParseMigrations(migrations.FS)
	if err != nil {
		t.Fatalf("ParseMigrations(migrations.FS) failed: %v", err)
	}
	if len(migs) == 0 {
		t.Fatal("expected at least 1 embedded migration")
	}
	first := migs[0]
	if first.Version != 1 {
		t.Fatalf("expected first migration version=1, got %d", first.Version)
	}
	if strings.TrimSpace(first.UpSQL) == "" || strings.TrimSpace(first.DownSQL) == "" {
		t.Fatal("expected both UpSQL and DownSQL to be non-empty")
	}

	requiredFragments := []string{
		"CREATE TABLE users",
		"CREATE TABLE artworks",
		"CREATE TABLE media_assets",
		"CREATE TABLE audit_logs",
		"CHECK (visibility IN ('public', 'private'))",
		"CHECK (role IN ('owner', 'partner'))",
		"idx_artworks_visibility_sort",
	}
	for _, frag := range requiredFragments {
		if !strings.Contains(first.UpSQL, frag) {
			t.Fatalf("000001_init.up.sql missing required fragment %q", frag)
		}
	}
}

func TestParseMigrations_MultiChapter(t *testing.T) {
	migs, err := ParseMigrations(migrations.FS)
	if err != nil {
		t.Fatalf("ParseMigrations(migrations.FS) failed: %v", err)
	}
	var third *Migration
	for i := range migs {
		if migs[i].Version == 3 {
			third = &migs[i]
			break
		}
	}
	if third == nil {
		t.Fatal("expected embedded migration version=3 (000003_multi_chapter)")
	}
	for _, frag := range []string{
		"ADD COLUMN chapter TEXT NOT NULL DEFAULT 'changan'",
		"idx_game_events_pair_chapter",
		"CREATE TABLE game_keepsakes",
		"CREATE TABLE game_echoes",
		"game_keepsakes_id_check",
		"game_echoes_route_check",
	} {
		if !strings.Contains(third.UpSQL, frag) {
			t.Fatalf("000003_multi_chapter.up.sql missing %q", frag)
		}
	}
	for _, frag := range []string{
		"DROP TABLE game_echoes",
		"DROP TABLE game_keepsakes",
		"DROP INDEX idx_game_events_pair_chapter",
		"DROP COLUMN chapter",
	} {
		if !strings.Contains(third.DownSQL, frag) {
			t.Fatalf("000003_multi_chapter.down.sql missing %q", frag)
		}
	}
}

func TestParseMigrations_RejectsUnpaired(t *testing.T) {
	fsys := fstest.MapFS{
		"000001_init.up.sql": &fstest.MapFile{Data: []byte("CREATE TABLE t (id int);")},
	}
	if _, err := ParseMigrations(fsys); err == nil {
		t.Fatal("expected error for unpaired up migration without down")
	}

	fsysDown := fstest.MapFS{
		"000001_init.down.sql": &fstest.MapFile{Data: []byte("DROP TABLE t;")},
	}
	if _, err := ParseMigrations(fsysDown); err == nil {
		t.Fatal("expected error for unpaired down migration without up")
	}
}

type fakeRow struct {
	exists bool
	err    error
}

func (r fakeRow) Scan(dest ...any) error {
	if r.err != nil {
		return r.err
	}
	if len(dest) > 0 {
		if b, ok := dest[0].(*bool); ok {
			*b = r.exists
		}
	}
	return nil
}

type fakeDB struct {
	mu            sync.Mutex
	advisoryMu    sync.Mutex
	applied       map[int64]bool
	execSQLs      []string
	txActive      bool
	upExecCount   int
	delayOnUpExec time.Duration
}

func (f *fakeDB) Exec(_ context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	f.mu.Lock()
	f.execSQLs = append(f.execSQLs, sql)
	if strings.Contains(sql, "INSERT INTO schema_migrations") && len(args) >= 1 {
		if v, ok := args[0].(int64); ok {
			f.applied[v] = true
		}
	}
	if strings.Contains(sql, "CREATE TABLE users") {
		f.upExecCount++
	}
	delay := f.delayOnUpExec
	f.mu.Unlock()
	if delay > 0 && strings.Contains(sql, "CREATE TABLE users") {
		time.Sleep(delay)
	}
	return pgconn.CommandTag{}, nil
}

func (f *fakeDB) QueryRow(_ context.Context, sql string, args ...any) pgx.Row {
	f.mu.Lock()
	defer f.mu.Unlock()
	if strings.Contains(sql, "FROM schema_migrations") && len(args) >= 1 {
		if v, ok := args[0].(int64); ok {
			return fakeRow{exists: f.applied[v]}
		}
	}
	return fakeRow{err: errors.New("unexpected query")}
}

func (f *fakeDB) Begin(ctx context.Context) (pgx.Tx, error) {
	f.mu.Lock()
	f.txActive = true
	f.mu.Unlock()
	return &fakeTx{db: f}, nil
}

type fakeTx struct {
	pgx.Tx
	db        *fakeDB
	committed bool
	rolled    bool
	hasLock   bool
}

func (t *fakeTx) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	if strings.Contains(sql, "pg_advisory_xact_lock(742819304112)") && !t.hasLock {
		t.db.advisoryMu.Lock()
		t.hasLock = true
	}
	return t.db.Exec(ctx, sql, args...)
}

func (t *fakeTx) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	return t.db.QueryRow(ctx, sql, args...)
}

func (t *fakeTx) releaseLock() {
	if t.hasLock {
		t.hasLock = false
		t.db.advisoryMu.Unlock()
	}
}

func (t *fakeTx) Commit(_ context.Context) error {
	t.committed = true
	t.db.mu.Lock()
	t.db.txActive = false
	t.db.mu.Unlock()
	t.releaseLock()
	return nil
}

func (t *fakeTx) Rollback(_ context.Context) error {
	t.rolled = true
	t.db.mu.Lock()
	t.db.txActive = false
	t.db.mu.Unlock()
	t.releaseLock()
	return nil
}

func TestApplyUpWith_Idempotent(t *testing.T) {
	db := &fakeDB{applied: map[int64]bool{}}
	migs := []Migration{
		{Version: 1, Name: "init", UpSQL: "CREATE TABLE users (id uuid);", DownSQL: "DROP TABLE users;"},
	}

	if err := applyMigrations(context.Background(), db, migs); err != nil {
		t.Fatalf("first applyMigrations failed: %v", err)
	}
	if !db.applied[1] {
		t.Fatal("expected migration 1 to be marked applied")
	}
	if db.upExecCount != 1 {
		t.Fatalf("expected UpSQL to run once, ran %d times", db.upExecCount)
	}

	// Verify advisory lock preceded both schema_migrations DDL and migration step.
	lockCount := 0
	for _, sql := range db.execSQLs {
		if strings.Contains(sql, "pg_advisory_xact_lock(742819304112)") {
			lockCount++
		}
	}
	if lockCount < 2 {
		t.Fatalf("expected pg_advisory_xact_lock(742819304112) before schema table creation and migration step; got %d locks in %v", lockCount, db.execSQLs)
	}

	if err := applyMigrations(context.Background(), db, migs); err != nil {
		t.Fatalf("second applyMigrations failed: %v", err)
	}
	if db.upExecCount != 1 {
		t.Fatalf("expected idempotent second run to skip migration SQL; upExecCount=%d", db.upExecCount)
	}
}

func TestApplyMigrations_ConcurrentAdvisoryLockSerializesExecution(t *testing.T) {
	db := &fakeDB{
		applied:       map[int64]bool{},
		delayOnUpExec: 25 * time.Millisecond,
	}
	migs := []Migration{
		{Version: 1, Name: "init", UpSQL: "CREATE TABLE users (id uuid);", DownSQL: "DROP TABLE users;"},
	}

	var wg sync.WaitGroup
	errs := make(chan error, 4)
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs <- applyMigrations(context.Background(), db, migs)
		}()
	}
	wg.Wait()
	close(errs)

	for err := range errs {
		if err != nil {
			t.Fatalf("concurrent applyMigrations error: %v", err)
		}
	}
	if db.upExecCount != 1 {
		t.Fatalf("expected UpSQL to execute exactly once under concurrency, got %d", db.upExecCount)
	}
}
