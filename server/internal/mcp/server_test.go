package mcp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

type fakeReadOnlyDB struct {
	pingErr       error
	stats         ArtworkStats
	statsErr      error
	auditLogs     []AuditLogEntry
	auditErr      error
	lastAuditLim  int
	lastAuditAct  string
}

func (f *fakeReadOnlyDB) Ping(context.Context) error {
	return f.pingErr
}

func (f *fakeReadOnlyDB) GetArtworkStats(context.Context) (ArtworkStats, error) {
	if f.statsErr != nil {
		return ArtworkStats{}, f.statsErr
	}
	return f.stats, nil
}

func (f *fakeReadOnlyDB) ListRecentAuditLogs(_ context.Context, limit int, action string) ([]AuditLogEntry, error) {
	f.lastAuditLim = limit
	f.lastAuditAct = action
	if f.auditErr != nil {
		return nil, f.auditErr
	}
	return f.auditLogs, nil
}

func newTestServer(t *testing.T, db ReadOnlyDB, cfg ToolsConfig) (*Server, *bytes.Buffer) {
	t.Helper()
	var stderr bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&stderr, &slog.HandlerOptions{Level: slog.LevelDebug}))
	srv, err := NewServer(db, cfg, logger)
	if err != nil {
		t.Fatalf("NewServer: %v", err)
	}
	return srv, &stderr
}

func runRPCRequests(t *testing.T, srv *Server, lines ...string) ([]Response, string) {
	t.Helper()
	input := strings.Join(lines, "\n") + "\n"
	var stdout bytes.Buffer
	if err := srv.Serve(context.Background(), strings.NewReader(input), &stdout); err != nil {
		t.Fatalf("Serve returned error: %v", err)
	}

	rawOut := stdout.String()
	var responses []Response
	scanner := bufio.NewScanner(strings.NewReader(rawOut))
	lineNo := 0
	for scanner.Scan() {
		lineNo++
		line := scanner.Text()
		if strings.TrimSpace(line) == "" {
			t.Fatalf("stdout line %d is blank; expected strict single-line JSON-RPC", lineNo)
		}
		var resp Response
		if err := json.Unmarshal([]byte(line), &resp); err != nil {
			t.Fatalf("stdout line %d is not valid JSON-RPC (possible log pollution): %v\nline=%q", lineNo, err, line)
		}
		if resp.JSONRPC != "2.0" {
			t.Fatalf("stdout line %d has jsonrpc=%q, want 2.0", lineNo, resp.JSONRPC)
		}
		responses = append(responses, resp)
	}
	if err := scanner.Err(); err != nil {
		t.Fatalf("scan stdout: %v", err)
	}
	return responses, rawOut
}

func decodeToolResult(t *testing.T, resp Response) (CallToolResult, map[string]any) {
	t.Helper()
	if resp.Error != nil {
		t.Fatalf("expected tool result, got RPC error: %+v", resp.Error)
	}
	raw, err := json.Marshal(resp.Result)
	if err != nil {
		t.Fatalf("marshal result: %v", err)
	}
	var res CallToolResult
	if err := json.Unmarshal(raw, &res); err != nil {
		t.Fatalf("unmarshal CallToolResult: %v", err)
	}
	if len(res.Content) != 1 || res.Content[0].Type != "text" {
		t.Fatalf("expected 1 text content block, got %+v", res.Content)
	}
	if !strings.HasPrefix(res.Content[0].Text, UntrustedToolOutputPrefix) {
		t.Fatalf("tool text content missing required untrusted prefix %q: %q", UntrustedToolOutputPrefix, res.Content[0].Text)
	}
	rawJSON := strings.TrimPrefix(res.Content[0].Text, UntrustedToolOutputPrefix)
	var payload map[string]any
	if err := json.Unmarshal([]byte(rawJSON), &payload); err != nil {
		t.Fatalf("tool text content after prefix is not valid JSON: %v\ntext=%q", err, res.Content[0].Text)
	}
	return res, payload
}

func TestMCP_HandshakeListAndToolCalls_CleanStdout(t *testing.T) {
	apiSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/healthz", "/readyz":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"status":"ok"}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer apiSrv.Close()

	webSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/healthz" {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("ok"))
			return
		}
		w.WriteHeader(http.StatusNotFound)
	}))
	defer webSrv.Close()

	tmp := t.TempDir()
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)
	snapDir := filepath.Join(tmp, "20261206T100000Z")
	if err := os.MkdirAll(snapDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(snapDir, "SHA256SUMS"), []byte("abcd1234  harbor.pgdump\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	statusFile := filepath.Join(tmp, "latest-status.json")
	statusJSON := map[string]any{
		"last_verified_backup_utc": now.Add(-2 * time.Hour).Format(time.RFC3339),
		"snapshot_dir":             snapDir,
		"offsite_synced":           true,
		"sha256_verified":          true,
	}
	rawStatus, _ := json.Marshal(statusJSON)
	if err := os.WriteFile(statusFile, rawStatus, 0o600); err != nil {
		t.Fatal(err)
	}

	logPath := filepath.Join(tmp, "error.log")
	if err := os.WriteFile(logPath, []byte("2026/12/06 11:00:00 [warn] 101#101: limiting requests, client: 203.0.113.42, server: art.example\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	db := &fakeReadOnlyDB{
		stats: ArtworkStats{
			TotalArtworks:    5,
			ByVisibility:     map[string]int64{"private": 2, "public": 3},
			ByCategory:       map[string]int64{"photography": 3, "sketch": 2},
			TotalMediaAssets: 5,
			TotalMediaBytes:  1048576,
			ActiveUsers:      2,
		},
		auditLogs: []AuditLogEntry{
			{
				ID:            42,
				ActorUsername: "owner",
				Action:        "artwork.create",
				TargetType:    "artwork",
				TargetID:      "art-1",
				IPHashPrefix:  "0123456789ab...",
				Result:        "ok",
				Detail:        map[string]any{"title": "Study I", "password": "should-never-leak"},
				CreatedAt:     now.Add(-10 * time.Minute),
			},
		},
	}

	srv, stderr := newTestServer(t, db, ToolsConfig{
		APIBaseURL:       apiSrv.URL,
		WebHealthURL:     webSrv.URL + "/healthz",
		BackupStatusFile: statusFile,
		NginxErrorLog:    logPath,
		Now:              func() time.Time { return now },
	})

	responses, _ := runRPCRequests(t, srv,
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"gemini-cli","version":"1.0"}}}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"ping"}`,
		`{"jsonrpc":"2.0","id":3,"method":"tools/list"}`,
		`{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"harbor_health_summary","arguments":{}}}`,
		`{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"harbor_artwork_stats","arguments":{}}}`,
		`{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"harbor_recent_audit_logs","arguments":{"limit":10,"action":"artwork.create"}}}`,
		`{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"harbor_backup_status","arguments":{}}}`,
		`{"jsonrpc":"2.0","id":8,"method":"tools/call","params":{"name":"harbor_service_log_summary","arguments":{"lines":20}}}`,
	)

	// Notification must NOT emit a response: 8 requests -> exactly 8 responses.
	if len(responses) != 8 {
		t.Fatalf("expected 8 responses (notification omitted), got %d", len(responses))
	}

	// 1. initialize
	initBytes, _ := json.Marshal(responses[0].Result)
	var initRes InitializeResult
	if err := json.Unmarshal(initBytes, &initRes); err != nil {
		t.Fatalf("unmarshal initialize result: %v", err)
	}
	if initRes.ProtocolVersion != ProtocolVersion {
		t.Fatalf("protocolVersion = %q, want %q", initRes.ProtocolVersion, ProtocolVersion)
	}
	if initRes.ServerInfo.Name != ServerName {
		t.Fatalf("serverInfo.name = %q, want %q", initRes.ServerInfo.Name, ServerName)
	}

	// 3. tools/list deterministic sorted order of exact 5 tools
	listBytes, _ := json.Marshal(responses[2].Result)
	var listRes ListToolsResult
	if err := json.Unmarshal(listBytes, &listRes); err != nil {
		t.Fatalf("unmarshal tools/list result: %v", err)
	}
	wantTools := []string{
		"harbor_artwork_stats",
		"harbor_backup_status",
		"harbor_health_summary",
		"harbor_recent_audit_logs",
		"harbor_service_log_summary",
	}
	gotTools := make([]string, 0, len(listRes.Tools))
	for _, tool := range listRes.Tools {
		gotTools = append(gotTools, tool.Name)
		if tool.InputSchema == nil {
			t.Fatalf("tool %q missing inputSchema", tool.Name)
		}
	}
	if !reflect.DeepEqual(gotTools, wantTools) {
		t.Fatalf("tools/list order = %v, want %v", gotTools, wantTools)
	}

	// 4. harbor_health_summary
	healthRes, healthPayload := decodeToolResult(t, responses[3])
	if healthRes.IsError {
		t.Fatalf("unexpected health error: %+v", healthPayload)
	}
	if healthPayload["overall_healthy"] != true {
		t.Fatalf("expected overall_healthy=true, got %+v", healthPayload)
	}

	// 5. harbor_artwork_stats
	statsRes, statsPayload := decodeToolResult(t, responses[4])
	if statsRes.IsError || statsPayload["total_artworks"] != float64(5) {
		t.Fatalf("unexpected stats payload: %+v", statsPayload)
	}

	// 6. harbor_recent_audit_logs (verifies sensitive key redaction)
	auditRes, auditPayload := decodeToolResult(t, responses[5])
	if auditRes.IsError || db.lastAuditLim != 10 || db.lastAuditAct != "artwork.create" {
		t.Fatalf("unexpected audit call state: lim=%d act=%q payload=%+v", db.lastAuditLim, db.lastAuditAct, auditPayload)
	}
	if strings.Contains(auditRes.Content[0].Text, "should-never-leak") {
		t.Fatalf("audit log detail leaked sensitive field: %s", auditRes.Content[0].Text)
	}

	// 7. harbor_backup_status
	backupRes, backupPayload := decodeToolResult(t, responses[6])
	if backupRes.IsError || backupPayload["healthy"] != true {
		t.Fatalf("expected healthy backup status, got %+v", backupPayload)
	}

	// 8. harbor_service_log_summary
	logRes, logPayload := decodeToolResult(t, responses[7])
	if logRes.IsError {
		t.Fatalf("unexpected log summary error: %+v", logPayload)
	}
	if strings.Contains(logRes.Content[0].Text, "203.0.113.42") {
		t.Fatalf("log summary leaked client IP: %s", logRes.Content[0].Text)
	}

	// Logs went to stderr (not stdout).
	if stderr.Len() == 0 {
		t.Fatal("expected structured logs on stderr, got empty stderr")
	}
}

func TestMCP_InvalidToolsArgsAndPathTraversalRejected(t *testing.T) {
	tmp := t.TempDir()
	logPath := filepath.Join(tmp, "error.log")
	if err := os.WriteFile(logPath, []byte("2026/12/06 11:00:00 [error] test\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	srv, _ := newTestServer(t, &fakeReadOnlyDB{}, ToolsConfig{
		APIBaseURL:       "http://127.0.0.1:18080",
		WebHealthURL:     "http://127.0.0.1:8081/healthz",
		BackupStatusFile: filepath.Join(tmp, "latest-status.json"),
		NginxErrorLog:    logPath,
	})

	cases := []struct {
		name     string
		req      string
		wantCode int
	}{
		{
			name:     "unknown_tool",
			req:      `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"harbor_drop_tables","arguments":{}}}`,
			wantCode: CodeInvalidParams,
		},
		{
			name:     "audit_limit_out_of_range",
			req:      `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"harbor_recent_audit_logs","arguments":{"limit":999}}}`,
			wantCode: CodeInvalidParams,
		},
		{
			name:     "audit_limit_zero",
			req:      `{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"harbor_recent_audit_logs","arguments":{"limit":0}}}`,
			wantCode: CodeInvalidParams,
		},
		{
			name:     "audit_invalid_action",
			req:      `{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"harbor_recent_audit_logs","arguments":{"action":"sql.exec"}}}`,
			wantCode: CodeInvalidParams,
		},
		{
			name:     "log_path_traversal_dotdot",
			req:      `{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"harbor_service_log_summary","arguments":{"log_file":"../.env"}}}`,
			wantCode: CodeInvalidParams,
		},
		{
			name:     "log_path_non_whitelisted",
			req:      `{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"harbor_service_log_summary","arguments":{"log_file":"/etc/passwd"}}}`,
			wantCode: CodeInvalidParams,
		},
		{
			name:     "log_lines_over_200",
			req:      `{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"harbor_service_log_summary","arguments":{"lines":201}}}`,
			wantCode: CodeInvalidParams,
		},
		{
			name:     "unknown_method",
			req:      `{"jsonrpc":"2.0","id":8,"method":"resources/read"}`,
			wantCode: CodeMethodNotFound,
		},
		{
			name:     "malformed_json",
			req:      `{not-valid-json`,
			wantCode: CodeParseError,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			resps, _ := runRPCRequests(t, srv, tc.req)
			if len(resps) != 1 {
				t.Fatalf("expected 1 response, got %d", len(resps))
			}
			if resps[0].Error == nil {
				t.Fatalf("expected RPC error for %s, got result=%+v", tc.name, resps[0].Result)
			}
			if resps[0].Error.Code != tc.wantCode {
				t.Fatalf("error code = %d, want %d (msg=%q)", resps[0].Error.Code, tc.wantCode, resps[0].Error.Message)
			}
		})
	}
}

func TestMCP_LogRedaction_IPCookieAndAuthorization(t *testing.T) {
	tmp := t.TempDir()
	logPath := filepath.Join(tmp, "error.log")
	rawLog := strings.Join([]string{
		`2026/12/06 11:01:02 [error] 101#101: *99 upstream error, client: 198.51.100.24, server: space.example, Cookie: harbor_session=super-secret-cookie; prefs=dark`,
		`2026/12/06 11:02:03 [warn] 101#101: *100 denied, client: 2001:db8::42, Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret.sig`,
		`2026/12/06 11:03:04 [error] 101#101: *101 header set-cookie=harbor_session=another-secret authorization="Basic dXNlcjpwYXNz"`,
	}, "\n") + "\n"
	if err := os.WriteFile(logPath, []byte(rawLog), 0o600); err != nil {
		t.Fatal(err)
	}

	srv, _ := newTestServer(t, &fakeReadOnlyDB{}, ToolsConfig{
		APIBaseURL:       "http://127.0.0.1:18080",
		WebHealthURL:     "http://127.0.0.1:8081/healthz",
		BackupStatusFile: filepath.Join(tmp, "latest-status.json"),
		NginxErrorLog:    logPath,
	})

	resps, _ := runRPCRequests(t, srv,
		`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"harbor_service_log_summary","arguments":{"lines":50}}}`,
	)
	res, payload := decodeToolResult(t, resps[0])
	if res.IsError {
		t.Fatalf("unexpected error: %+v", payload)
	}

	body := res.Content[0].Text
	forbidden := []string{
		"198.51.100.24",
		"2001:db8::42",
		"super-secret-cookie",
		"another-secret",
		"eyJhbGciOiJIUzI1NiJ9",
		"dXNlcjpwYXNz",
	}
	for _, secret := range forbidden {
		if strings.Contains(body, secret) {
			t.Fatalf("redacted log summary still contains %q:\n%s", secret, body)
		}
	}
	// Preserve timestamps (must not corrupt HH:MM:SS as IPv6).
	if !strings.Contains(body, "11:01:02") || !strings.Contains(body, "11:02:03") {
		t.Fatalf("timestamps were corrupted by IP redaction:\n%s", body)
	}
	if !strings.Contains(body, "[REDACTED_IP]") || !strings.Contains(body, "[REDACTED]") {
		t.Fatalf("expected redaction markers in output:\n%s", body)
	}
}

func TestMCP_BackupStatus_StaleAndMissingSHA256SUMS(t *testing.T) {
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)

	t.Run("stale_over_26h", func(t *testing.T) {
		tmp := t.TempDir()
		snapDir := filepath.Join(tmp, "snap")
		if err := os.MkdirAll(snapDir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(snapDir, "SHA256SUMS"), []byte("deadbeef harbor.pgdump\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		statusFile := filepath.Join(tmp, "latest-status.json")
		raw, _ := json.Marshal(map[string]any{
			"last_verified_backup_utc": now.Add(-(26*time.Hour + 5*time.Minute)).Format(time.RFC3339),
			"snapshot_dir":             snapDir,
			"offsite_synced":           true,
			"sha256_verified":          true,
		})
		if err := os.WriteFile(statusFile, raw, 0o600); err != nil {
			t.Fatal(err)
		}

		srv, _ := newTestServer(t, &fakeReadOnlyDB{}, ToolsConfig{
			APIBaseURL:       "http://127.0.0.1:18080",
			WebHealthURL:     "http://127.0.0.1:8081/healthz",
			BackupStatusFile: statusFile,
			NginxErrorLog:    filepath.Join(tmp, "error.log"),
			Now:              func() time.Time { return now },
		})

		resps, _ := runRPCRequests(t, srv, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"harbor_backup_status","arguments":{}}}`)
		_, payload := decodeToolResult(t, resps[0])
		if payload["healthy"] != false {
			t.Fatalf("expected stale backup healthy=false, got %+v", payload)
		}
		if !strings.Contains(strings.ToLower(payload["reason"].(string)), "stale") {
			t.Fatalf("expected stale reason, got %+v", payload["reason"])
		}
	})

	t.Run("missing_sha256sums", func(t *testing.T) {
		tmp := t.TempDir()
		snapDir := filepath.Join(tmp, "snap")
		if err := os.MkdirAll(snapDir, 0o755); err != nil {
			t.Fatal(err)
		}
		statusFile := filepath.Join(tmp, "latest-status.json")
		raw, _ := json.Marshal(map[string]any{
			"last_verified_backup_utc": now.Add(-1 * time.Hour).Format(time.RFC3339),
			"snapshot_dir":             snapDir,
			"offsite_synced":           true,
			"sha256_verified":          true,
		})
		if err := os.WriteFile(statusFile, raw, 0o600); err != nil {
			t.Fatal(err)
		}

		srv, _ := newTestServer(t, &fakeReadOnlyDB{}, ToolsConfig{
			APIBaseURL:       "http://127.0.0.1:18080",
			WebHealthURL:     "http://127.0.0.1:8081/healthz",
			BackupStatusFile: statusFile,
			NginxErrorLog:    filepath.Join(tmp, "error.log"),
			Now:              func() time.Time { return now },
		})

		resps, _ := runRPCRequests(t, srv, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"harbor_backup_status","arguments":{}}}`)
		_, payload := decodeToolResult(t, resps[0])
		if payload["healthy"] != false {
			t.Fatalf("expected missing SHA256SUMS healthy=false, got %+v", payload)
		}
		if !strings.Contains(payload["reason"].(string), "SHA256SUMS") {
			t.Fatalf("expected SHA256SUMS reason, got %+v", payload["reason"])
		}
	})
}

func TestMCP_RetryableDBErrorLoggedToStderr(t *testing.T) {
	tmp := t.TempDir()
	db := &fakeReadOnlyDB{
		statsErr: context.DeadlineExceeded,
	}
	srv, stderr := newTestServer(t, db, ToolsConfig{
		APIBaseURL:       "http://127.0.0.1:18080",
		WebHealthURL:     "http://127.0.0.1:8081/healthz",
		BackupStatusFile: filepath.Join(tmp, "latest-status.json"),
		NginxErrorLog:    filepath.Join(tmp, "error.log"),
	})

	resps, _ := runRPCRequests(t, srv, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"harbor_artwork_stats","arguments":{}}}`)
	res, payload := decodeToolResult(t, resps[0])
	if !res.IsError {
		t.Fatalf("expected isError=true for DB timeout, got %+v", payload)
	}
	if payload["error_kind"] != "retryable" {
		t.Fatalf("expected error_kind=retryable, got %+v", payload)
	}
	if !strings.Contains(stderr.String(), "deadline exceeded") {
		t.Fatalf("expected root cause logged to stderr, got %q", stderr.String())
	}
}

func TestMCP_RejectsNonLoopbackProbeURL(t *testing.T) {
	tmp := t.TempDir()
	_, err := NewServer(&fakeReadOnlyDB{}, ToolsConfig{
		APIBaseURL:       "http://169.254.169.254",
		WebHealthURL:     "http://127.0.0.1:8081/healthz",
		BackupStatusFile: filepath.Join(tmp, "latest-status.json"),
		NginxErrorLog:    filepath.Join(tmp, "error.log"),
	}, nil)
	if err == nil {
		t.Fatal("expected non-loopback APIBaseURL to be rejected")
	}
	if !errors.Is(err, ErrInvalidConfig) {
		t.Fatalf("expected ErrInvalidConfig, got %v", err)
	}
}

func TestMCP_ServiceLogSummary_TailCapAndTruncation(t *testing.T) {
	tmp := t.TempDir()
	logPath := filepath.Join(tmp, "error.log")
	var sb strings.Builder
	for i := 1; i <= 250; i++ {
		sb.WriteString("2026/12/06 11:00:00 [warn] entry\n")
	}
	if err := os.WriteFile(logPath, []byte(sb.String()), 0o600); err != nil {
		t.Fatal(err)
	}

	srv, _ := newTestServer(t, &fakeReadOnlyDB{}, ToolsConfig{
		APIBaseURL:       "http://127.0.0.1:18080",
		WebHealthURL:     "http://127.0.0.1:8081/healthz",
		BackupStatusFile: filepath.Join(tmp, "latest-status.json"),
		NginxErrorLog:    logPath,
	})

	resps, _ := runRPCRequests(t, srv, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"harbor_service_log_summary","arguments":{"lines":10}}}`)
	res, payload := decodeToolResult(t, resps[0])
	if res.IsError {
		t.Fatalf("unexpected error: %+v", payload)
	}
	if payload["lines_returned"] != float64(10) || payload["truncated"] != true {
		t.Fatalf("expected 10 truncated lines, got %+v", payload)
	}
}

func TestClassifyPGError_RetryableVsPermanent(t *testing.T) {
	if got := classifyPGError("op", &pgconn.PgError{Code: "57014"}); got.Kind != ErrorKindRetryable {
		t.Fatalf("57014 should be retryable, got %+v", got)
	}
	if got := classifyPGError("op", &pgconn.PgError{Code: "42501"}); got.Kind != ErrorKindPermanent {
		t.Fatalf("42501 should be permanent, got %+v", got)
	}
	if got := classifyPGError("op", &pgconn.PgError{Code: "42601"}); got.Kind != ErrorKindPermanent {
		t.Fatalf("42601 syntax error should be permanent, got %+v", got)
	}
}

func TestMCP_UntrustedToolOutputPrefix_SuccessAndToolErrors(t *testing.T) {
	const wantPrefix = "[UNTRUSTED-TOOL-OUTPUT]\n"
	if UntrustedToolOutputPrefix != wantPrefix {
		t.Fatalf("UntrustedToolOutputPrefix = %q, want %q", UntrustedToolOutputPrefix, wantPrefix)
	}

	t.Run("success_response_prefixed_valid_json", func(t *testing.T) {
		tmp := t.TempDir()
		srv, _ := newTestServer(t, &fakeReadOnlyDB{
			stats: ArtworkStats{TotalArtworks: 3},
		}, ToolsConfig{
			APIBaseURL:       "http://127.0.0.1:18080",
			WebHealthURL:     "http://127.0.0.1:8081/healthz",
			BackupStatusFile: filepath.Join(tmp, "latest-status.json"),
			NginxErrorLog:    filepath.Join(tmp, "error.log"),
		})
		resps, _ := runRPCRequests(t, srv, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"harbor_artwork_stats","arguments":{}}}`)
		res, payload := decodeToolResult(t, resps[0])
		if res.IsError {
			t.Fatalf("unexpected isError=true: %+v", payload)
		}
		if payload["total_artworks"] != float64(3) {
			t.Fatalf("expected total_artworks=3, got %+v", payload)
		}
	})

	t.Run("tool_error_retryable_prefixed_valid_json", func(t *testing.T) {
		tmp := t.TempDir()
		srv, _ := newTestServer(t, &fakeReadOnlyDB{
			statsErr: &ToolError{Kind: ErrorKindRetryable, Code: "db_timeout", Message: "query timed out"},
		}, ToolsConfig{
			APIBaseURL:       "http://127.0.0.1:18080",
			WebHealthURL:     "http://127.0.0.1:8081/healthz",
			BackupStatusFile: filepath.Join(tmp, "latest-status.json"),
			NginxErrorLog:    filepath.Join(tmp, "error.log"),
		})
		resps, _ := runRPCRequests(t, srv, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"harbor_artwork_stats","arguments":{}}}`)
		res, payload := decodeToolResult(t, resps[0])
		if !res.IsError {
			t.Fatalf("expected isError=true, got %+v", payload)
		}
		if payload["error_kind"] != string(ErrorKindRetryable) || payload["code"] != "db_timeout" {
			t.Fatalf("unexpected error payload: %+v", payload)
		}
	})

	t.Run("unexpected_error_prefixed_valid_json", func(t *testing.T) {
		tmp := t.TempDir()
		srv, _ := newTestServer(t, &fakeReadOnlyDB{}, ToolsConfig{
			APIBaseURL:       "http://127.0.0.1:18080",
			WebHealthURL:     "http://127.0.0.1:8081/healthz",
			BackupStatusFile: filepath.Join(tmp, "latest-status.json"),
			NginxErrorLog:    filepath.Join(tmp, "error.log"),
		})
		resp := srv.mapToolError(json.RawMessage("1"), "harbor_artwork_stats", errors.New("boom"))
		res, payload := decodeToolResult(t, resp)
		if !res.IsError {
			t.Fatalf("expected isError=true, got %+v", payload)
		}
		if payload["error_kind"] != string(ErrorKindRetryable) || payload["code"] != "tool_execution_failed" {
			t.Fatalf("unexpected error payload: %+v", payload)
		}
	})
}
