package auth

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/redis/go-redis/v9"
)

var slidingWindowScript = redis.NewScript(`
local key = KEYS[1]
local now_ms = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local max_attempts = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now_ms - window_ms)
local count = redis.call('ZCARD', key)
if count >= max_attempts then
	local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
	local retry_ms = window_ms
	if oldest[2] ~= nil then
		retry_ms = math.max(1, (tonumber(oldest[2]) + window_ms) - now_ms)
	end
	return {0, retry_ms}
end

redis.call('ZADD', key, now_ms, member)
redis.call('PEXPIRE', key, window_ms)
return {1, 0}
`)

const (
	// UsernameLoginMaxAttempts is the global per-username failure quota across all source IPs.
	UsernameLoginMaxAttempts = 25
	usernameLoginWindow      = 15 * time.Minute
	loginKeyPrefix           = "harbor:rl:login:"
	usernameLoginKeyPrefix   = "harbor:rl:login:user:"
)

// LoginLimiter enforces an atomic Redis sliding-window rate limit.
type LoginLimiter struct {
	rdb         *redis.Client
	maxAttempts int
	window      time.Duration
	now         func() time.Time
	keyPrefix   string
}

// NewLoginLimiter constructs a Redis-backed sliding-window limiter keyed by IP and username.
func NewLoginLimiter(rdb *redis.Client, maxAttempts int, window time.Duration) *LoginLimiter {
	if maxAttempts <= 0 {
		maxAttempts = 5
	}
	if window <= 0 {
		window = 15 * time.Minute
	}
	return &LoginLimiter{
		rdb:         rdb,
		maxAttempts: maxAttempts,
		window:      window,
		now:         time.Now,
		keyPrefix:   loginKeyPrefix,
	}
}

// NewUsernameLoginLimiter constructs a limiter with a separate Redis namespace and quota for global per-username failures.
func NewUsernameLoginLimiter(rdb *redis.Client) *LoginLimiter {
	limiter := NewLoginLimiter(rdb, UsernameLoginMaxAttempts, usernameLoginWindow)
	limiter.keyPrefix = usernameLoginKeyPrefix
	return limiter
}

// Allow checks and records an attempt in the sliding window, failing closed if Redis errors.
func (l *LoginLimiter) Allow(ctx context.Context, key string) (bool, time.Duration, error) {
	if l.rdb == nil {
		return false, 0, errors.New("redis client is nil")
	}
	cleanKey := strings.TrimSpace(key)
	if cleanKey == "" {
		return false, 0, errors.New("rate limit key must not be empty")
	}

	nowMs := l.now().UTC().UnixMilli()
	windowMs := l.window.Milliseconds()
	nonce, err := randomHex(8)
	if err != nil {
		return false, 0, err
	}
	member := fmt.Sprintf("%d:%s", nowMs, nonce)

	res, err := slidingWindowScript.Run(ctx, l.rdb, []string{l.redisKey(cleanKey)}, nowMs, windowMs, l.maxAttempts, member).Int64Slice()
	if err != nil {
		return false, 0, fmt.Errorf("execute login rate limit script: %w", err)
	}
	if len(res) != 2 {
		return false, 0, fmt.Errorf("unexpected rate limit script result length: %d", len(res))
	}
	if res[0] == 1 {
		return true, 0, nil
	}
	return false, time.Duration(res[1]) * time.Millisecond, nil
}

// Reset clears the failure window for a key after a successful login.
func (l *LoginLimiter) Reset(ctx context.Context, key string) error {
	if l.rdb == nil {
		return errors.New("redis client is nil")
	}
	cleanKey := strings.TrimSpace(key)
	if cleanKey == "" {
		return nil
	}
	if err := l.rdb.Del(ctx, l.redisKey(cleanKey)).Err(); err != nil {
		return fmt.Errorf("reset rate limit key: %w", err)
	}
	return nil
}

func (l *LoginLimiter) redisKey(key string) string {
	return l.keyPrefix + key
}

func randomHex(n int) (string, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return "", fmt.Errorf("generate nonce: %w", err)
	}
	return hex.EncodeToString(b), nil
}
