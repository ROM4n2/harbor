package config

import (
	"crypto/rand"
	"encoding/hex"
	"os"
	"strings"
	"testing"
	"time"
)

func baseEnv() map[string]string {
	return map[string]string{
		"HARBOR_DATABASE_URL":   "postgres://harbor:test-db-password@harbor-postgres:5432/harbor?sslmode=verify-full&sslrootcert=/etc/harbor/certs/ca.crt",
		"HARBOR_REDIS_ADDR":     "harbor-redis:6379",
		"HARBOR_REDIS_PASSWORD": "test-redis-password-secret",
		"HARBOR_SESSION_SECRET": "0123456789abcdef0123456789abcdef",
		"HARBOR_COOKIE_DOMAIN":  "space.xn--my-qc1d4t.world",
	}
}

func mapLookup(m map[string]string) func(string) (string, bool) {
	return func(k string) (string, bool) {
		v, ok := m[k]
		return v, ok
	}
}

func TestLoadFromEnv_DefaultsAndSSOT(t *testing.T) {
	cfg, err := LoadFromEnv(mapLookup(baseEnv()))
	if err != nil {
		t.Fatalf("expected valid minimal env to succeed, got error: %v", err)
	}

	if cfg.MaxUploadBytes != 20<<20 {
		t.Fatalf("expected default MaxUploadBytes=%d (20 MiB), got %d", 20<<20, cfg.MaxUploadBytes)
	}
	if cfg.DecodeConcurrency != 2 {
		t.Fatalf("expected default DecodeConcurrency=2, got %d", cfg.DecodeConcurrency)
	}
	if cfg.ListenAddr != ":8080" {
		t.Fatalf("expected default ListenAddr=:8080, got %q", cfg.ListenAddr)
	}
	if !cfg.CookieSecure {
		t.Fatal("expected default CookieSecure=true")
	}
	if cfg.MediaRoot != "/var/lib/harbor/media" {
		t.Fatalf("expected default MediaRoot=/var/lib/harbor/media, got %q", cfg.MediaRoot)
	}
	if cfg.ReadHeaderTimeout <= 0 || cfg.ReadTimeout <= 0 || cfg.WriteTimeout <= 0 || cfg.IdleTimeout <= 0 || cfg.ShutdownTimeout <= 0 {
		t.Fatalf("expected all HTTP timeouts to be positive, got %+v", cfg)
	}
	if cfg.LoginMaxAttempts != 5 {
		t.Fatalf("expected default LoginMaxAttempts=5, got %d", cfg.LoginMaxAttempts)
	}
	if cfg.LoginWindow != 15*time.Minute {
		t.Fatalf("expected default LoginWindow=15m, got %v", cfg.LoginWindow)
	}
	wantProxies := []string{"127.0.0.1", "::1", "172.16.0.0/12"}
	if len(cfg.TrustedProxies) != len(wantProxies) {
		t.Fatalf("expected default TrustedProxies=%v, got %v", wantProxies, cfg.TrustedProxies)
	}
	for i, want := range wantProxies {
		if cfg.TrustedProxies[i] != want {
			t.Fatalf("TrustedProxies[%d]=%q, want %q", i, cfg.TrustedProxies[i], want)
		}
	}
}

func TestLoadFromEnv_MissingRequired(t *testing.T) {
	required := []string{
		"HARBOR_DATABASE_URL",
		"HARBOR_REDIS_ADDR",
		"HARBOR_REDIS_PASSWORD",
		"HARBOR_SESSION_SECRET",
		"HARBOR_COOKIE_DOMAIN",
	}
	for _, key := range required {
		t.Run("missing_"+key, func(t *testing.T) {
			env := baseEnv()
			delete(env, key)
			_, err := LoadFromEnv(mapLookup(env))
			if err == nil {
				t.Fatalf("expected error when %s is missing", key)
			}
			if !strings.Contains(err.Error(), key) {
				t.Fatalf("expected error to mention %s, got %v", key, err)
			}
		})
	}

	t.Run("short_session_secret", func(t *testing.T) {
		env := baseEnv()
		env["HARBOR_SESSION_SECRET"] = "too-short"
		_, err := LoadFromEnv(mapLookup(env))
		if err == nil || !strings.Contains(err.Error(), "HARBOR_SESSION_SECRET") {
			t.Fatalf("expected HARBOR_SESSION_SECRET length error, got %v", err)
		}
	})
}

func TestLoadFromEnv_OverridesAndValidation(t *testing.T) {
	env := baseEnv()
	env["HARBOR_LISTEN_ADDR"] = "127.0.0.1:9090"
	env["HARBOR_MAX_UPLOAD_BYTES"] = "10485760"
	env["HARBOR_DECODE_CONCURRENCY"] = "3"
	env["HARBOR_COOKIE_SECURE"] = "false"
	env["HARBOR_WATERMARK_TEXT"] = "Harbor"
	env["HARBOR_TRUSTED_PROXIES"] = "127.0.0.1,10.0.0.0/8"

	cfg, err := LoadFromEnv(mapLookup(env))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.ListenAddr != "127.0.0.1:9090" {
		t.Fatalf("ListenAddr=%q", cfg.ListenAddr)
	}
	if cfg.MaxUploadBytes != 10485760 {
		t.Fatalf("MaxUploadBytes=%d", cfg.MaxUploadBytes)
	}
	if cfg.DecodeConcurrency != 3 {
		t.Fatalf("DecodeConcurrency=%d", cfg.DecodeConcurrency)
	}
	if cfg.CookieSecure {
		t.Fatal("expected CookieSecure=false")
	}
	if cfg.WatermarkText != "Harbor" {
		t.Fatalf("WatermarkText=%q", cfg.WatermarkText)
	}
	if len(cfg.TrustedProxies) != 2 {
		t.Fatalf("TrustedProxies=%v", cfg.TrustedProxies)
	}

	for _, tc := range []struct {
		key string
		val string
	}{
		{"HARBOR_MAX_UPLOAD_BYTES", "0"},
		{"HARBOR_MAX_UPLOAD_BYTES", "abc"},
		{"HARBOR_DECODE_CONCURRENCY", "-1"},
		{"HARBOR_COOKIE_SECURE", "maybe"},
	} {
		bad := baseEnv()
		bad[tc.key] = tc.val
		if _, err := LoadFromEnv(mapLookup(bad)); err == nil {
			t.Fatalf("expected error for %s=%s", tc.key, tc.val)
		}
	}
}

func readEnvExample(t *testing.T) map[string]string {
	t.Helper()
	data, err := os.ReadFile("../../../deploy/compose/.env.example")
	if err != nil {
		t.Fatalf("read .env.example: %v", err)
	}
	env := map[string]string{}
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if key, value, ok := strings.Cut(line, "="); ok {
			env[strings.TrimSpace(key)] = strings.TrimSpace(value)
		}
	}
	return env
}

func randomSessionSecret(t *testing.T) string {
	t.Helper()
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		t.Fatalf("generate session secret: %v", err)
	}
	return hex.EncodeToString(buf)
}

func TestLoadFromEnv_RejectsEnvExamplePlaceholders(t *testing.T) {
	env := readEnvExample(t)
	env["HARBOR_REDIS_ADDR"] = "harbor-redis:6379"
	env["HARBOR_DATABASE_URL"] = "postgres://harbor:test-db-password@harbor-postgres:5432/harbor?sslmode=verify-full&sslrootcert=/etc/harbor/certs/ca.crt"
	env["HARBOR_POSTGRES_PASSWORD"] = "test-db-password"

	if _, err := LoadFromEnv(mapLookup(env)); err == nil || !strings.Contains(err.Error(), "HARBOR_REDIS_PASSWORD") {
		t.Fatalf("expected .env.example placeholder redis password to fail startup, got %v", err)
	}

	env["HARBOR_REDIS_PASSWORD"] = "test-redis-password-secret"
	secret := env["HARBOR_SESSION_SECRET"]
	if !strings.HasPrefix(secret, "change-me-") || len(secret) < MinSessionSecretBytes {
		t.Fatalf("unexpected .env.example session secret fixture: %q", secret)
	}
	if _, err := LoadFromEnv(mapLookup(env)); err == nil || !strings.Contains(err.Error(), "HARBOR_SESSION_SECRET") {
		t.Fatalf("expected .env.example placeholder secret to fail startup, got %v", err)
	}
}

func TestLoadFromEnv_RequiresVerifiedTLSAndRealSecrets(t *testing.T) {
	valid := baseEnv()
	valid["HARBOR_SESSION_SECRET"] = randomSessionSecret(t)
	if _, err := LoadFromEnv(mapLookup(valid)); err != nil {
		t.Fatalf("expected verify-full DSN with CA and random secret to pass, got %v", err)
	}

	cases := []struct {
		name string
		dsn  string
		want string
	}{
		{"disable", "postgres://harbor:test-db-password@harbor-postgres:5432/harbor?sslmode=disable", "sslmode"},
		{"require", "postgres://harbor:test-db-password@harbor-postgres:5432/harbor?sslmode=require", "sslmode"},
		{"missing_mode", "postgres://harbor:test-db-password@harbor-postgres:5432/harbor", "sslmode"},
		{"no_ca", "postgres://harbor:test-db-password@harbor-postgres:5432/harbor?sslmode=verify-full", "sslrootcert"},
		{"placeholder_password", "postgres://harbor:change-me-db-password@harbor-postgres:5432/harbor?sslmode=verify-full&sslrootcert=/etc/harbor/certs/ca.crt", "password"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			env := baseEnv()
			env["HARBOR_DATABASE_URL"] = tc.dsn
			_, err := LoadFromEnv(mapLookup(env))
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("expected error mentioning %q, got %v", tc.want, err)
			}
		})
	}

	for _, secret := range []string{
		"change-me-generate-at-least-32-bytes",
		"replace-with-a-long-placeholder-secret-32b",
		"<generate-a-real-secret-at-least-32-bytes>",
	} {
		env := baseEnv()
		env["HARBOR_SESSION_SECRET"] = secret
		_, err := LoadFromEnv(mapLookup(env))
		if err == nil || !strings.Contains(err.Error(), "HARBOR_SESSION_SECRET") {
			t.Fatalf("expected placeholder secret %q to fail startup, got %v", secret, err)
		}
	}

	env := baseEnv()
	env["HARBOR_POSTGRES_PASSWORD"] = "replace-with-strong-postgres-password"
	if _, err := LoadFromEnv(mapLookup(env)); err == nil || !strings.Contains(err.Error(), "HARBOR_POSTGRES_PASSWORD") {
		t.Fatalf("expected placeholder HARBOR_POSTGRES_PASSWORD to fail startup, got %v", err)
	}

	for _, redisPwd := range []string{
		"",
		"   ",
		"replace-with-strong-redis-password",
		"change-me-redis-pass",
		"example-redis-pass",
		"placeholder-redis-pass",
		"<redis-password>",
	} {
		rEnv := baseEnv()
		rEnv["HARBOR_REDIS_PASSWORD"] = redisPwd
		if _, err := LoadFromEnv(mapLookup(rEnv)); err == nil || !strings.Contains(err.Error(), "HARBOR_REDIS_PASSWORD") {
			t.Fatalf("expected empty/placeholder HARBOR_REDIS_PASSWORD %q to fail startup, got %v", redisPwd, err)
		}
	}
}
