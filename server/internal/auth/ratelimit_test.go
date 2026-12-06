package auth

import (
	"context"
	"testing"
	"time"
)

func TestLoginLimiter_SlidingWindowAndRecovery(t *testing.T) {
	_, rdb := newTestRedis(t)

	now := time.Unix(1700000000, 0).UTC()
	limiter := NewLoginLimiter(rdb, 3, time.Minute)
	limiter.now = func() time.Time { return now }

	ctx := context.Background()
	key := "198.51.100.10:partner"

	for i := 0; i < 3; i++ {
		allowed, retryAfter, err := limiter.Allow(ctx, key)
		if err != nil {
			t.Fatalf("attempt %d unexpected err: %v", i+1, err)
		}
		if !allowed || retryAfter != 0 {
			t.Fatalf("attempt %d expected allowed=true, retryAfter=0; got allowed=%v retryAfter=%v", i+1, allowed, retryAfter)
		}
		now = now.Add(5 * time.Second)
	}

	// 4th attempt within window must be blocked with positive retryAfter.
	allowed, retryAfter, err := limiter.Allow(ctx, key)
	if err != nil {
		t.Fatalf("4th attempt err: %v", err)
	}
	if allowed {
		t.Fatal("expected 4th attempt within window to be rejected")
	}
	if retryAfter <= 0 || retryAfter > time.Minute {
		t.Fatalf("expected 0 < retryAfter <= 1m, got %v", retryAfter)
	}

	// Advance past oldest entry expiration (1m after attempt 1 at t=0, currently t=15s -> advance 46s -> t=61s).
	now = now.Add(46 * time.Second)
	allowed, retryAfter, err = limiter.Allow(ctx, key)
	if err != nil {
		t.Fatalf("post-window attempt err: %v", err)
	}
	if !allowed || retryAfter != 0 {
		t.Fatalf("expected recovery after window slide, got allowed=%v retryAfter=%v", allowed, retryAfter)
	}
}

func TestUsernameLoginLimiterSeparateNamespaceAndThreshold(t *testing.T) {
	if UsernameLoginMaxAttempts != 25 {
		t.Fatalf("UsernameLoginMaxAttempts = %d, want 25", UsernameLoginMaxAttempts)
	}
	_, rdb := newTestRedis(t)
	userLimiter := NewUsernameLoginLimiter(rdb)
	ipLimiter := NewLoginLimiter(rdb, 5, time.Minute)
	ctx := context.Background()

	for i := 0; i < UsernameLoginMaxAttempts; i++ {
		allowed, _, err := userLimiter.Allow(ctx, "shared:key")
		if err != nil {
			t.Fatalf("username attempt %d err: %v", i+1, err)
		}
		if !allowed {
			t.Fatalf("username attempt %d blocked before threshold %d", i+1, UsernameLoginMaxAttempts)
		}
	}
	allowed, _, err := userLimiter.Allow(ctx, "shared:key")
	if err != nil || allowed {
		t.Fatalf("expected username attempt %d to be blocked; got allowed=%v err=%v", UsernameLoginMaxAttempts+1, allowed, err)
	}

	allowed, _, err = ipLimiter.Allow(ctx, "shared:key")
	if err != nil || !allowed {
		t.Fatalf("IP limiter must use a separate Redis namespace; got allowed=%v err=%v", allowed, err)
	}
}

func TestLoginLimiter_RedisFailureIsFailClosed(t *testing.T) {
	mr, rdb := newTestRedis(t)
	limiter := NewLoginLimiter(rdb, 5, 15*time.Minute)
	mr.Close()

	allowed, _, err := limiter.Allow(context.Background(), "ip:user")
	if err == nil {
		t.Fatal("expected Redis error to fail closed")
	}
	if allowed {
		t.Fatal("expected allowed=false when Redis is down")
	}
}
