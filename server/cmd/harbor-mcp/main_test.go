package main

import (
	"bytes"
	"context"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestRun_MissingDatabaseURLFailsCleanly(t *testing.T) {
	var stdout, stderr bytes.Buffer
	lookup := func(string) (string, bool) { return "", false }

	err := run(context.Background(), lookup, strings.NewReader(""), &stdout, &stderr)
	if err == nil {
		t.Fatal("expected error when HARBOR_MCP_DATABASE_URL is missing")
	}
	if !strings.Contains(err.Error(), "HARBOR_MCP_DATABASE_URL") {
		t.Fatalf("expected error mentioning HARBOR_MCP_DATABASE_URL, got %v", err)
	}
	if stdout.Len() != 0 {
		t.Fatalf("expected zero stdout output on startup error, got %q", stdout.String())
	}
}

func TestRun_RejectsNonLoopbackProbeURL(t *testing.T) {
	var stdout, stderr bytes.Buffer
	env := map[string]string{
		"HARBOR_MCP_DATABASE_URL": "postgres://harbor_ro:pass@127.0.0.1:5432/harbor?sslmode=disable",
		"HARBOR_MCP_API_BASE_URL": "http://example.com:8080",
	}
	lookup := func(k string) (string, bool) { v, ok := env[k]; return v, ok }

	err := run(context.Background(), lookup, strings.NewReader(""), &stdout, &stderr)
	if err == nil {
		t.Fatal("expected non-loopback HARBOR_MCP_API_BASE_URL to fail")
	}
	if stdout.Len() != 0 {
		t.Fatalf("expected zero stdout output on config error, got %q", stdout.String())
	}
}

func TestCloseWithDetachedTimeout_RunsAfterParentCancelled(t *testing.T) {
	parentCtx, cancel := context.WithCancel(context.Background())
	cancel()

	var closed atomic.Bool
	err := closeWithDetachedTimeout(parentCtx, 3*time.Second, func(ctx context.Context) {
		if ctx.Err() != nil {
			t.Errorf("detached teardown context was already cancelled: %v", ctx.Err())
		}
		time.Sleep(20 * time.Millisecond)
		closed.Store(true)
	})
	if err != nil {
		t.Fatalf("expected detached close to succeed, got %v", err)
	}
	if !closed.Load() {
		t.Fatal("expected close callback to complete")
	}
}

func TestCloseWithDetachedTimeout_ReturnsDeadlineExceededWhenHung(t *testing.T) {
	parentCtx, cancel := context.WithCancel(context.Background())
	cancel()

	unblock := make(chan struct{})
	defer close(unblock)

	err := closeWithDetachedTimeout(parentCtx, 30*time.Millisecond, func(context.Context) {
		<-unblock
	})
	if err == nil {
		t.Fatal("expected timeout error when closer hangs")
	}
}

func TestRun_StdioHandshakeAndEOFExitsCleanly(t *testing.T) {
	tmp := t.TempDir()
	env := map[string]string{
		"HARBOR_MCP_DATABASE_URL":       "postgres://harbor_ro:pass@127.0.0.1:5432/harbor?sslmode=disable",
		"HARBOR_MCP_API_BASE_URL":       "http://127.0.0.1:18080",
		"HARBOR_MCP_WEB_HEALTH_URL":     "http://127.0.0.1:8081/healthz",
		"HARBOR_MCP_BACKUP_STATUS_FILE": tmp + "/latest-status.json",
		"HARBOR_MCP_NGINX_ERROR_LOG":    tmp + "/error.log",
	}
	lookup := func(k string) (string, bool) { v, ok := env[k]; return v, ok }

	input := strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"test","version":"1.0"}}}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"ping"}`,
	}, "\n") + "\n"

	var stdout, stderr bytes.Buffer
	if err := run(context.Background(), lookup, strings.NewReader(input), &stdout, &stderr); err != nil {
		t.Fatalf("run returned error: %v (stderr=%s)", err, stderr.String())
	}

	lines := strings.Split(strings.TrimSpace(stdout.String()), "\n")
	if len(lines) != 2 {
		t.Fatalf("expected 2 JSON-RPC lines on stdout, got %d: %q", len(lines), stdout.String())
	}
	if !strings.Contains(lines[0], `"protocolVersion":"2025-03-26"`) {
		t.Fatalf("unexpected initialize line: %s", lines[0])
	}
	if stderr.Len() == 0 {
		t.Fatal("expected startup/shutdown logs on stderr")
	}
}
