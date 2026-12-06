package config

import (
	"errors"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	// DefaultMaxUploadBytes is the SSOT upload size limit (20 MiB).
	DefaultMaxUploadBytes int64 = 20 << 20
	// DefaultDecodeConcurrency bounds concurrent image decoding on 2C4G hosts.
	DefaultDecodeConcurrency = 2
	// MinSessionSecretBytes enforces at least 256-bit secret length.
	MinSessionSecretBytes = 32
)

var placeholderPrefixes = []string{"replace-with-", "change-me-", "example-", "placeholder-"}

func isPlaceholderSecret(value string) bool {
	lowered := strings.ToLower(strings.TrimSpace(value))
	for _, prefix := range placeholderPrefixes {
		if strings.HasPrefix(lowered, prefix) {
			return true
		}
	}
	return strings.HasPrefix(lowered, "<") && strings.HasSuffix(lowered, ">")
}

func validateDatabaseURL(raw string) error {
	parsed, err := url.Parse(raw)
	if err != nil {
		return fmt.Errorf("invalid HARBOR_DATABASE_URL: %w", err)
	}
	params := parsed.Query()
	if mode := strings.ToLower(strings.TrimSpace(params.Get("sslmode"))); mode != "verify-full" {
		return fmt.Errorf("HARBOR_DATABASE_URL must use sslmode=verify-full, got %q", mode)
	}
	if strings.TrimSpace(params.Get("sslrootcert")) == "" {
		return errors.New("HARBOR_DATABASE_URL must specify sslrootcert for certificate verification")
	}
	if parsed.User != nil {
		if password, ok := parsed.User.Password(); ok && isPlaceholderSecret(password) {
			return errors.New("HARBOR_DATABASE_URL contains a placeholder database password")
		}
	}
	return nil
}

// Config holds validated runtime settings for harbor-api.
type Config struct {
	ListenAddr        string
	DatabaseURL       string
	RedisAddr         string
	RedisPassword     string
	SessionSecret     string
	CookieDomain      string
	CookieSecure      bool
	MediaRoot         string
	MaxUploadBytes    int64
	DecodeConcurrency int
	WatermarkText     string
	SessionTTL        time.Duration
	LoginMaxAttempts  int
	LoginWindow       time.Duration
	ReadHeaderTimeout time.Duration
	ReadTimeout       time.Duration
	WriteTimeout      time.Duration
	IdleTimeout       time.Duration
	ShutdownTimeout   time.Duration
	TrustedProxies    []string
}

// LookupFunc matches os.LookupEnv for deterministic testing.
type LookupFunc func(string) (string, bool)

// Load reads and validates configuration from process environment variables.
func Load() (Config, error) {
	return LoadFromEnv(os.LookupEnv)
}

// LoadFromEnv reads and validates configuration from the provided lookup function.
func LoadFromEnv(lookup LookupFunc) (Config, error) {
	if lookup == nil {
		return Config{}, fmt.Errorf("config lookup function must not be nil")
	}

	dbURL, err := requireNonEmpty(lookup, "HARBOR_DATABASE_URL")
	if err != nil {
		return Config{}, err
	}
	if err := validateDatabaseURL(dbURL); err != nil {
		return Config{}, err
	}
	if dbPassword, ok := lookup("HARBOR_POSTGRES_PASSWORD"); ok && isPlaceholderSecret(dbPassword) {
		return Config{}, errors.New("HARBOR_POSTGRES_PASSWORD must be replaced with a real secret")
	}
	redisAddr, err := requireNonEmpty(lookup, "HARBOR_REDIS_ADDR")
	if err != nil {
		return Config{}, err
	}
	redisPassword, err := requireNonEmpty(lookup, "HARBOR_REDIS_PASSWORD")
	if err != nil {
		return Config{}, err
	}
	if isPlaceholderSecret(redisPassword) {
		return Config{}, errors.New("HARBOR_REDIS_PASSWORD must be replaced with a real secret")
	}
	sessionSecret, err := requireNonEmpty(lookup, "HARBOR_SESSION_SECRET")
	if err != nil {
		return Config{}, err
	}
	if len(sessionSecret) < MinSessionSecretBytes {
		return Config{}, fmt.Errorf("HARBOR_SESSION_SECRET must be at least %d bytes", MinSessionSecretBytes)
	}
	if isPlaceholderSecret(sessionSecret) {
		return Config{}, errors.New("HARBOR_SESSION_SECRET must be replaced with a real secret")
	}
	cookieDomain, err := requireNonEmpty(lookup, "HARBOR_COOKIE_DOMAIN")
	if err != nil {
		return Config{}, err
	}

	cookieSecure, err := parseBool(lookup, "HARBOR_COOKIE_SECURE", true)
	if err != nil {
		return Config{}, err
	}
	maxUploadBytes, err := parsePositiveInt64(lookup, "HARBOR_MAX_UPLOAD_BYTES", DefaultMaxUploadBytes)
	if err != nil {
		return Config{}, err
	}
	decodeConc, err := parsePositiveInt(lookup, "HARBOR_DECODE_CONCURRENCY", DefaultDecodeConcurrency)
	if err != nil {
		return Config{}, err
	}
	sessionTTL, err := parsePositiveDuration(lookup, "HARBOR_SESSION_TTL", 24*time.Hour)
	if err != nil {
		return Config{}, err
	}
	loginMax, err := parsePositiveInt(lookup, "HARBOR_LOGIN_MAX_ATTEMPTS", 5)
	if err != nil {
		return Config{}, err
	}
	loginWin, err := parsePositiveDuration(lookup, "HARBOR_LOGIN_WINDOW", 15*time.Minute)
	if err != nil {
		return Config{}, err
	}
	readHeaderTimeout, err := parsePositiveDuration(lookup, "HARBOR_READ_HEADER_TIMEOUT", 5*time.Second)
	if err != nil {
		return Config{}, err
	}
	readTimeout, err := parsePositiveDuration(lookup, "HARBOR_READ_TIMEOUT", 30*time.Second)
	if err != nil {
		return Config{}, err
	}
	writeTimeout, err := parsePositiveDuration(lookup, "HARBOR_WRITE_TIMEOUT", 30*time.Second)
	if err != nil {
		return Config{}, err
	}
	idleTimeout, err := parsePositiveDuration(lookup, "HARBOR_IDLE_TIMEOUT", 60*time.Second)
	if err != nil {
		return Config{}, err
	}
	shutdownTimeout, err := parsePositiveDuration(lookup, "HARBOR_SHUTDOWN_TIMEOUT", 15*time.Second)
	if err != nil {
		return Config{}, err
	}

	watermarkText, _ := lookup("HARBOR_WATERMARK_TEXT")

	return Config{
		ListenAddr:        stringOrDefault(lookup, "HARBOR_LISTEN_ADDR", ":8080"),
		DatabaseURL:       dbURL,
		RedisAddr:         redisAddr,
		RedisPassword:     redisPassword,
		SessionSecret:     sessionSecret,
		CookieDomain:      cookieDomain,
		CookieSecure:      cookieSecure,
		MediaRoot:         stringOrDefault(lookup, "HARBOR_MEDIA_ROOT", "/var/lib/harbor/media"),
		MaxUploadBytes:    maxUploadBytes,
		DecodeConcurrency: decodeConc,
		WatermarkText:     strings.TrimSpace(watermarkText),
		SessionTTL:        sessionTTL,
		LoginMaxAttempts:  loginMax,
		LoginWindow:       loginWin,
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      writeTimeout,
		IdleTimeout:       idleTimeout,
		ShutdownTimeout:   shutdownTimeout,
		TrustedProxies:    parseCSVOrDefault(lookup, "HARBOR_TRUSTED_PROXIES", []string{"127.0.0.1", "::1", "172.16.0.0/12"}),
	}, nil
}

func requireNonEmpty(lookup LookupFunc, key string) (string, error) {
	val, ok := lookup(key)
	trimmed := strings.TrimSpace(val)
	if !ok || trimmed == "" {
		return "", fmt.Errorf("missing required configuration %s", key)
	}
	return trimmed, nil
}

func stringOrDefault(lookup LookupFunc, key, def string) string {
	val, ok := lookup(key)
	trimmed := strings.TrimSpace(val)
	if !ok || trimmed == "" {
		return def
	}
	return trimmed
}

func parseBool(lookup LookupFunc, key string, def bool) (bool, error) {
	val, ok := lookup(key)
	trimmed := strings.TrimSpace(val)
	if !ok || trimmed == "" {
		return def, nil
	}
	parsed, err := strconv.ParseBool(trimmed)
	if err != nil {
		return false, fmt.Errorf("invalid boolean for %s: %w", key, err)
	}
	return parsed, nil
}

func parsePositiveInt(lookup LookupFunc, key string, def int) (int, error) {
	val, ok := lookup(key)
	trimmed := strings.TrimSpace(val)
	if !ok || trimmed == "" {
		return def, nil
	}
	parsed, err := strconv.Atoi(trimmed)
	if err != nil || parsed <= 0 {
		return 0, fmt.Errorf("%s must be a positive integer", key)
	}
	return parsed, nil
}

func parsePositiveInt64(lookup LookupFunc, key string, def int64) (int64, error) {
	val, ok := lookup(key)
	trimmed := strings.TrimSpace(val)
	if !ok || trimmed == "" {
		return def, nil
	}
	parsed, err := strconv.ParseInt(trimmed, 10, 64)
	if err != nil || parsed <= 0 {
		return 0, fmt.Errorf("%s must be a positive integer", key)
	}
	return parsed, nil
}

func parsePositiveDuration(lookup LookupFunc, key string, def time.Duration) (time.Duration, error) {
	val, ok := lookup(key)
	trimmed := strings.TrimSpace(val)
	if !ok || trimmed == "" {
		return def, nil
	}
	parsed, err := time.ParseDuration(trimmed)
	if err != nil || parsed <= 0 {
		return 0, fmt.Errorf("%s must be a positive duration", key)
	}
	return parsed, nil
}

func parseCSVOrDefault(lookup LookupFunc, key string, def []string) []string {
	val, ok := lookup(key)
	trimmed := strings.TrimSpace(val)
	if !ok || trimmed == "" {
		return def
	}
	parts := strings.Split(trimmed, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if item := strings.TrimSpace(p); item != "" {
			out = append(out, item)
		}
	}
	if len(out) == 0 {
		return def
	}
	return out
}
