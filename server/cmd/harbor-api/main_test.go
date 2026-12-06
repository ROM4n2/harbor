package main

import (
	"bytes"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"harbor/server/internal/config"

	"github.com/gin-gonic/gin"
)

func TestBuildHTTPServer_ExplicitTimeouts(t *testing.T) {
	cfg := config.Config{
		ListenAddr:        ":8080",
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	srv := buildHTTPServer(cfg, http.NewServeMux())
	if srv.Addr != ":8080" ||
		srv.ReadHeaderTimeout != 5*time.Second ||
		srv.ReadTimeout != 30*time.Second ||
		srv.WriteTimeout != 30*time.Second ||
		srv.IdleTimeout != 60*time.Second {
		t.Fatalf("unexpected server timeout configuration: %+v", srv)
	}
}

func TestRunCLI_UnknownCommandAndMissingSeedFlags(t *testing.T) {
	var stdout, stderr bytes.Buffer
	lookup := func(string) (string, bool) { return "", false }

	if err := run([]string{"unknown-cmd"}, lookup, &stdout, &stderr); err == nil {
		t.Fatal("expected unknown subcommand to fail")
	}
	if err := run([]string{"seed-user"}, lookup, &stdout, &stderr); err == nil {
		t.Fatal("expected seed-user without env/flags to fail")
	}
}

func TestRunServeSetsGinReleaseMode(t *testing.T) {
	original := gin.Mode()
	t.Cleanup(func() { gin.SetMode(original) })

	lookup := func(string) (string, bool) { return "", false }
	if err := runServe(lookup, io.Discard); err == nil {
		t.Fatal("expected runServe to fail without configuration")
	}
	if got := gin.Mode(); got != gin.ReleaseMode {
		t.Fatalf("gin.Mode() = %q, want %q", got, gin.ReleaseMode)
	}
}

func seedEnvLookup() config.LookupFunc {
	env := map[string]string{
		"HARBOR_DATABASE_URL":  "postgres://harbor:seed-password@127.0.0.1:1/harbor?connect_timeout=1&sslmode=disable",
		"HARBOR_SEED_USERNAME": "owner",
		"HARBOR_SEED_ROLE":     "owner",
		"HARBOR_SEED_PASSWORD": "seed-password-123",
	}
	return func(key string) (string, bool) {
		value, ok := env[key]
		return value, ok
	}
}

func TestRunCLI_SeedUserRejectsPasswordFlag(t *testing.T) {
	var stdout, stderr bytes.Buffer
	err := run([]string{"seed-user", "-password", "leaked-password"}, seedEnvLookup(), &stdout, &stderr)
	if err == nil || !strings.Contains(err.Error(), "flag provided but not defined") {
		t.Fatalf("expected -password to be rejected as undefined, got %v", err)
	}
}

func TestRunCLI_SeedUserReadsPasswordFromEnvironment(t *testing.T) {
	var stdout, stderr bytes.Buffer
	err := run([]string{"seed-user"}, seedEnvLookup(), &stdout, &stderr)
	if err == nil {
		t.Fatal("expected DB connection failure because no database is running in this unit test")
	}
	if strings.Contains(err.Error(), "flag") || strings.Contains(err.Error(), "password is required") {
		t.Fatalf("environment password was not accepted: %v", err)
	}
	if !strings.Contains(err.Error(), "upsert whitelist user") {
		t.Fatalf("expected seed-user to reach the database write, got %v", err)
	}
}

func TestBuildPGPoolConfigAndRedisOptions_ExplicitTimeoutsAndLifetimes(t *testing.T) {
	poolCfg, err := buildPGPoolConfig("postgres://harbor:pass@127.0.0.1:5432/harbor?sslmode=disable")
	if err != nil {
		t.Fatalf("buildPGPoolConfig: %v", err)
	}
	if poolCfg.MaxConnLifetime != 30*time.Minute {
		t.Fatalf("MaxConnLifetime = %v, want 30m", poolCfg.MaxConnLifetime)
	}
	if poolCfg.MaxConnIdleTime != 5*time.Minute {
		t.Fatalf("MaxConnIdleTime = %v, want 5m", poolCfg.MaxConnIdleTime)
	}
	if poolCfg.HealthCheckPeriod != 1*time.Minute {
		t.Fatalf("HealthCheckPeriod = %v, want 1m", poolCfg.HealthCheckPeriod)
	}

	opts := buildRedisOptions("harbor-redis:6379", "secret-pass")
	if opts.Addr != "harbor-redis:6379" || opts.Password != "secret-pass" {
		t.Fatalf("unexpected redis addr/password: %+v", opts)
	}
	if opts.DialTimeout != 3*time.Second || opts.ReadTimeout != 3*time.Second || opts.WriteTimeout != 3*time.Second {
		t.Fatalf("redis timeouts = (%v, %v, %v), want (3s, 3s, 3s)", opts.DialTimeout, opts.ReadTimeout, opts.WriteTimeout)
	}
}
