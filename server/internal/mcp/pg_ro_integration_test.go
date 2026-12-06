package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"harbor/server/internal/migrate"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

func assertPGSQLState(t *testing.T, op string, err error, allowedCodes ...string) {
	t.Helper()
	if err == nil {
		t.Fatalf("%s: expected PostgreSQL error (%v), got nil", op, allowedCodes)
	}
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) {
		t.Fatalf("%s: expected *pgconn.PgError (%v), got %T: %v", op, allowedCodes, err, err)
	}
	if !slices.Contains(allowedCodes, pgErr.Code) {
		t.Fatalf("%s: got SQLSTATE %q (%s), want one of %v", op, pgErr.Code, pgErr.Message, allowedCodes)
	}
}

func TestInitHarborROSQL_StaticContract(t *testing.T) {
	sqlPath := filepath.Join("..", "..", "..", "deploy", "postgres", "init-harbor-ro.sql")
	raw, err := os.ReadFile(sqlPath)
	if err != nil {
		t.Fatalf("read init-harbor-ro.sql: %v", err)
	}
	text := string(raw)

	requiredTokens := []string{
		":'harbor_ro_password'",
		"NOSUPERUSER NOCREATEDB NOCREATEROLE",
		"default_transaction_read_only = on",
		"statement_timeout = '3s'",
		"CREATE OR REPLACE VIEW public.harbor_ro_users",
		"REVOKE ALL ON TABLE public.users FROM harbor_ro",
		"REVOKE CREATE ON SCHEMA public FROM harbor_ro",
		"GRANT USAGE ON SCHEMA public TO harbor_ro",
		"GRANT SELECT ON TABLE public.artworks TO harbor_ro",
		"GRANT SELECT ON TABLE public.media_assets TO harbor_ro",
		"GRANT SELECT ON TABLE public.audit_logs TO harbor_ro",
		"GRANT SELECT ON TABLE public.harbor_ro_users TO harbor_ro",
	}
	for _, tok := range requiredTokens {
		if !strings.Contains(text, tok) {
			t.Errorf("init-harbor-ro.sql missing required clause %q", tok)
		}
	}

	viewStart := strings.Index(text, "CREATE OR REPLACE VIEW public.harbor_ro_users")
	if viewStart < 0 {
		t.Fatal("missing harbor_ro_users view")
	}
	viewEnd := strings.Index(text[viewStart:], ";")
	if viewEnd < 0 {
		t.Fatal("unterminated harbor_ro_users view definition")
	}
	viewDef := text[viewStart : viewStart+viewEnd]
	if strings.Contains(strings.ToLower(viewDef), "password_hash") {
		t.Fatalf("harbor_ro_users view must NOT select password_hash:\n%s", viewDef)
	}
}

func TestMCP_HarborROReadOnlyEnforcement(t *testing.T) {
	adminURL := strings.TrimSpace(os.Getenv("HARBOR_TEST_DATABASE_URL"))
	if adminURL == "" {
		t.Skip("HARBOR_TEST_DATABASE_URL not set; skipping live PostgreSQL harbor_ro integration test")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	adminPool, err := pgxpool.New(ctx, adminURL)
	if err != nil {
		t.Fatalf("open admin pool: %v", err)
	}
	defer adminPool.Close()

	if err := migrate.ApplyUp(ctx, adminPool); err != nil {
		t.Fatalf("migrate.ApplyUp: %v", err)
	}

	// Execute deploy/postgres/init-harbor-ro.sql twice to verify idempotency.
	sqlPath := filepath.Join("..", "..", "..", "deploy", "postgres", "init-harbor-ro.sql")
	rawSQL, err := os.ReadFile(sqlPath)
	if err != nil {
		t.Fatalf("read init-harbor-ro.sql: %v", err)
	}
	const roPassword = "harbor-ro-integration-pass-2026"
	renderedSQL := strings.ReplaceAll(string(rawSQL), ":'harbor_ro_password'", "'"+strings.ReplaceAll(roPassword, "'", "''")+"'")
	if renderedSQL == string(rawSQL) {
		t.Fatal("init-harbor-ro.sql did not contain :'harbor_ro_password' placeholder")
	}

	for attempt := 1; attempt <= 2; attempt++ {
		if _, err := adminPool.Exec(ctx, renderedSQL); err != nil {
			t.Fatalf("execute init-harbor-ro.sql (attempt %d): %v", attempt, err)
		}
	}

	// Seed minimal fixture data as admin user so read-only queries return real rows.
	var userID uuid.UUID
	err = adminPool.QueryRow(ctx, `
		INSERT INTO public.users (username, role, password_hash, is_active)
		VALUES ('mcp_ro_owner', 'owner', '$argon2id$v=19$m=65536,t=3,p=2$fake$hash', true)
		ON CONFLICT (username) DO UPDATE SET is_active = true
		RETURNING id
	`).Scan(&userID)
	if err != nil {
		t.Fatalf("seed user: %v", err)
	}

	var artworkID uuid.UUID
	err = adminPool.QueryRow(ctx, `
		INSERT INTO public.artworks (author_id, title, description, category, year, visibility, tags, cover_object_key, sort_order)
		VALUES ($1, 'MCP RO Test Plate', 'Integration test artwork', 'photography', 2026, 'public', ARRAY['test'], $2, 10)
		RETURNING id
	`, userID, "public/mcp-ro-"+uuid.NewString()+".webp").Scan(&artworkID)
	if err != nil {
		t.Fatalf("seed artwork: %v", err)
	}

	_, err = adminPool.Exec(ctx, `
		INSERT INTO public.media_assets (artwork_id, object_key, thumb_key, mime_type, size_bytes, width, height, sha256, visibility)
		VALUES ($1, $2, $3, 'image/webp', 4096, 800, 600, 'deadbeef', 'public')
	`, artworkID, "public/obj-"+uuid.NewString()+".webp", "public/thumb-"+uuid.NewString()+".webp")
	if err != nil {
		t.Fatalf("seed media_asset: %v", err)
	}

	_, err = adminPool.Exec(ctx, `
		INSERT INTO public.audit_logs (actor_id, action, target_type, target_id, ip_hash, result, detail_json)
		VALUES ($1, 'artwork.create', 'artwork', $2, 'abcdef0123456789abcdef', 'ok', '{"title":"MCP RO Test Plate"}'::jsonb)
	`, userID, artworkID.String())
	if err != nil {
		t.Fatalf("seed audit_log: %v", err)
	}

	// Build harbor_ro connection DSN from HARBOR_TEST_DATABASE_URL.
	parsed, err := url.Parse(adminURL)
	if err != nil {
		t.Fatalf("parse HARBOR_TEST_DATABASE_URL: %v", err)
	}
	parsed.User = url.UserPassword("harbor_ro", roPassword)
	roPool, err := pgxpool.New(ctx, parsed.String())
	if err != nil {
		t.Fatalf("open harbor_ro pool: %v", err)
	}
	defer roPool.Close()

	// 1. Physical rejection of INSERT, UPDATE, DELETE on artworks with explicit SQLSTATE checks.
	_, err = roPool.Exec(ctx, `
		INSERT INTO public.artworks (author_id, title, year, visibility, cover_object_key)
		VALUES ($1, 'Illegal Write', 2026, 'public', 'public/illegal.webp')
	`, userID)
	assertPGSQLState(t, "harbor_ro INSERT artworks", err, "25006", "42501")

	// Prove ACL enforcement holds even if a session explicitly turns off default_transaction_read_only.
	conn, err := roPool.Acquire(ctx)
	if err != nil {
		t.Fatalf("acquire dedicated harbor_ro connection: %v", err)
	}
	defer conn.Release()

	if _, err := conn.Exec(ctx, `SET default_transaction_read_only = off`); err != nil {
		t.Fatalf("standalone SET default_transaction_read_only = off: %v", err)
	}
	_, err = conn.Exec(ctx, `UPDATE public.artworks SET title = 'Tampered' WHERE id = $1`, artworkID)
	assertPGSQLState(t, "harbor_ro UPDATE artworks after SET read_only=off", err, "42501")
	if _, err := conn.Exec(ctx, `SET default_transaction_read_only = on`); err != nil {
		t.Fatalf("restore SET default_transaction_read_only = on: %v", err)
	}

	_, err = roPool.Exec(ctx, `DELETE FROM public.artworks WHERE id = $1`, artworkID)
	assertPGSQLState(t, "harbor_ro DELETE artworks", err, "25006", "42501")

	// 2. Physical rejection of reading users.password_hash.
	var leakedHash string
	err = roPool.QueryRow(ctx, `SELECT password_hash FROM public.users LIMIT 1`).Scan(&leakedHash)
	assertPGSQLState(t, "harbor_ro SELECT password_hash FROM users", err, "42501")

	// 3. Verify all 5 read-only MCP tools succeed using harbor_ro.
	apiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"status":"ok"}`))
	}))
	defer apiSrv.Close()

	tmp := t.TempDir()
	now := time.Now().UTC()
	snapDir := filepath.Join(tmp, "snap")
	if err := os.MkdirAll(snapDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(snapDir, "SHA256SUMS"), []byte("1234 harbor.pgdump\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	statusFile := filepath.Join(tmp, "latest-status.json")
	rawStatus, _ := json.Marshal(map[string]any{
		"last_verified_backup_utc": now.Add(-1 * time.Hour).Format(time.RFC3339),
		"snapshot_dir":             snapDir,
		"offsite_synced":           true,
		"sha256_verified":          true,
	})
	if err := os.WriteFile(statusFile, rawStatus, 0o600); err != nil {
		t.Fatal(err)
	}
	logPath := filepath.Join(tmp, "error.log")
	if err := os.WriteFile(logPath, []byte("2026/12/06 11:00:00 [warn] client: 198.51.100.99\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	roDB := NewPGReadOnlyDB(roPool)
	srv, _ := newTestServer(t, roDB, ToolsConfig{
		APIBaseURL:       apiSrv.URL,
		WebHealthURL:     apiSrv.URL + "/healthz",
		BackupStatusFile: statusFile,
		NginxErrorLog:    logPath,
	})

	resps, _ := runRPCRequests(t, srv,
		`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"harbor_health_summary","arguments":{}}}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"harbor_artwork_stats","arguments":{}}}`,
		`{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"harbor_recent_audit_logs","arguments":{"limit":5,"action":"artwork.create"}}}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"harbor_backup_status","arguments":{}}}`,
		`{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"harbor_service_log_summary","arguments":{"lines":10}}}`,
	)

	if len(resps) != 5 {
		t.Fatalf("expected 5 tool responses, got %d", len(resps))
	}
	for i, resp := range resps {
		res, payload := decodeToolResult(t, resp)
		if res.IsError {
			t.Fatalf("tool #%d failed under harbor_ro: %+v", i+1, payload)
		}
	}
}
