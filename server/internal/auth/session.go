package auth

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"harbor/server/internal/db"

	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
)

const defaultCookieName = "harbor_session"

// ErrSessionNotFound indicates the session is absent, expired, or revoked.
var ErrSessionNotFound = errors.New("session not found")

// SessionConfig configures cookie signing and Redis session storage.
type SessionConfig struct {
	Secret       string
	CookieName   string
	CookieDomain string
	CookieSecure bool
	TTL          time.Duration
}

// Session represents an authenticated user's session state.
type Session struct {
	ID            string    `json:"id"`
	UserID        uuid.UUID `json:"user_id"`
	Username      string    `json:"username"`
	Role          string    `json:"role"`
	CredentialTag string    `json:"credential_tag,omitempty"`
	IssuedAtNano  int64     `json:"issued_at_nano"`
	ExpiresAt     time.Time `json:"expires_at"`
}

// SessionStore manages Redis-backed sessions with single and per-user revocation.
type SessionStore struct {
	rdb *redis.Client
	cfg SessionConfig
	now func() time.Time
}

// NewSessionStore constructs a Redis session store.
func NewSessionStore(rdb *redis.Client, cfg SessionConfig) *SessionStore {
	if strings.TrimSpace(cfg.CookieName) == "" {
		cfg.CookieName = defaultCookieName
	}
	if cfg.TTL <= 0 {
		cfg.TTL = 24 * time.Hour
	}
	return &SessionStore{
		rdb: rdb,
		cfg: cfg,
		now: time.Now,
	}
}

// Create issues a new session in Redis and indexes it under the user's active session set.
func (s *SessionStore) Create(ctx context.Context, user db.User) (Session, error) {
	if s.rdb == nil {
		return Session{}, errors.New("redis client is nil")
	}
	id, err := randomToken(32)
	if err != nil {
		return Session{}, err
	}

	now := s.now().UTC()
	issuedNano := now.UnixNano()
	if revokedRaw, err := s.rdb.Get(ctx, userRevokedBeforeKey(user.ID)).Result(); err == nil {
		if revokedBefore, convErr := strconv.ParseInt(revokedRaw, 10, 64); convErr == nil && issuedNano <= revokedBefore {
			issuedNano = revokedBefore + 1
		}
	} else if !errors.Is(err, redis.Nil) {
		return Session{}, fmt.Errorf("read revocation epoch: %w", err)
	}

	sess := Session{
		ID:            id,
		UserID:        user.ID,
		Username:      user.Username,
		Role:          user.Role,
		IssuedAtNano:  issuedNano,
		CredentialTag: s.credentialTag(id, user.PasswordHash),
		ExpiresAt:     now.Add(s.cfg.TTL),
	}
	payload, err := json.Marshal(sess)
	if err != nil {
		return Session{}, fmt.Errorf("marshal session: %w", err)
	}

	pipe := s.rdb.TxPipeline()
	pipe.Set(ctx, sessionKey(id), payload, s.cfg.TTL)
	pipe.SAdd(ctx, userSessionsKey(user.ID), id)
	pipe.Expire(ctx, userSessionsKey(user.ID), s.cfg.TTL)
	if _, err := pipe.Exec(ctx); err != nil {
		return Session{}, fmt.Errorf("store session in redis: %w", err)
	}
	return sess, nil
}

// Get validates and fetches an active session from Redis, failing closed on backend errors.
func (s *SessionStore) Get(ctx context.Context, sessionID string) (Session, error) {
	if s.rdb == nil {
		return Session{}, errors.New("redis client is nil")
	}
	if strings.TrimSpace(sessionID) == "" {
		return Session{}, ErrSessionNotFound
	}

	raw, err := s.rdb.Get(ctx, sessionKey(sessionID)).Bytes()
	if errors.Is(err, redis.Nil) {
		return Session{}, ErrSessionNotFound
	}
	if err != nil {
		return Session{}, fmt.Errorf("read session from redis: %w", err)
	}

	var sess Session
	if err := json.Unmarshal(raw, &sess); err != nil {
		return Session{}, fmt.Errorf("decode session payload: %w", err)
	}

	revokedRaw, err := s.rdb.Get(ctx, userRevokedBeforeKey(sess.UserID)).Result()
	if err != nil && !errors.Is(err, redis.Nil) {
		return Session{}, fmt.Errorf("read revocation epoch: %w", err)
	}
	if err == nil {
		revokedBefore, convErr := strconv.ParseInt(revokedRaw, 10, 64)
		if convErr != nil {
			return Session{}, fmt.Errorf("parse revocation epoch: %w", convErr)
		}
		if sess.IssuedAtNano <= revokedBefore {
			return Session{}, ErrSessionNotFound
		}
	}
	return sess, nil
}

// Revoke removes a single session from Redis and synchronously removes it from the user's session set.
func (s *SessionStore) Revoke(ctx context.Context, sessionID string) error {
	if s.rdb == nil {
		return errors.New("redis client is nil")
	}
	if strings.TrimSpace(sessionID) == "" {
		return nil
	}

	raw, err := s.rdb.Get(ctx, sessionKey(sessionID)).Bytes()
	if errors.Is(err, redis.Nil) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("read session before revoke: %w", err)
	}

	var sess Session
	if unmarshalErr := json.Unmarshal(raw, &sess); unmarshalErr == nil && sess.UserID != uuid.Nil {
		pipe := s.rdb.TxPipeline()
		pipe.Del(ctx, sessionKey(sessionID))
		pipe.SRem(ctx, userSessionsKey(sess.UserID), sessionID)
		if _, err := pipe.Exec(ctx); err != nil {
			return fmt.Errorf("revoke session in redis: %w", err)
		}
		return nil
	}

	if err := s.rdb.Del(ctx, sessionKey(sessionID)).Err(); err != nil {
		return fmt.Errorf("delete session from redis: %w", err)
	}
	return nil
}

// RevokeAllForUser invalidates every active session belonging to userID.
func (s *SessionStore) RevokeAllForUser(ctx context.Context, userID uuid.UUID) error {
	if s.rdb == nil {
		return errors.New("redis client is nil")
	}
	revokedAt := strconv.FormatInt(s.now().UTC().UnixNano(), 10)
	ids, err := s.rdb.SMembers(ctx, userSessionsKey(userID)).Result()
	if err != nil && !errors.Is(err, redis.Nil) {
		return fmt.Errorf("list user sessions: %w", err)
	}

	pipe := s.rdb.TxPipeline()
	pipe.Set(ctx, userRevokedBeforeKey(userID), revokedAt, s.cfg.TTL)
	if len(ids) > 0 {
		keys := make([]string, 0, len(ids)+1)
		for _, id := range ids {
			keys = append(keys, sessionKey(id))
		}
		keys = append(keys, userSessionsKey(userID))
		pipe.Del(ctx, keys...)
	} else {
		pipe.Del(ctx, userSessionsKey(userID))
	}
	if _, err := pipe.Exec(ctx); err != nil {
		return fmt.Errorf("revoke all user sessions: %w", err)
	}
	return nil
}

// SetSessionCookie writes an HttpOnly, SameSite=Strict signed session cookie.
func (s *SessionStore) SetSessionCookie(w http.ResponseWriter, sessionID string) {
	http.SetCookie(w, &http.Cookie{
		Name:     s.cfg.CookieName,
		Value:    s.sign(sessionID),
		Path:     "/",
		Domain:   s.cfg.CookieDomain,
		MaxAge:   int(s.cfg.TTL.Seconds()),
		HttpOnly: true,
		Secure:   s.cfg.CookieSecure,
		SameSite: http.SameSiteStrictMode,
	})
}

// ClearSessionCookie expires the session cookie immediately.
func (s *SessionStore) ClearSessionCookie(w http.ResponseWriter) {
	http.SetCookie(w, &http.Cookie{
		Name:     s.cfg.CookieName,
		Value:    "",
		Path:     "/",
		Domain:   s.cfg.CookieDomain,
		MaxAge:   -1,
		Expires:  time.Unix(0, 0).UTC(),
		HttpOnly: true,
		Secure:   s.cfg.CookieSecure,
		SameSite: http.SameSiteStrictMode,
	})
}

// ReadSessionCookie extracts and verifies the HMAC-signed session ID from the request cookie.
func (s *SessionStore) ReadSessionCookie(r *http.Request) (string, bool) {
	c, err := r.Cookie(s.cfg.CookieName)
	if err != nil || c.Value == "" {
		return "", false
	}
	return s.verifySigned(c.Value)
}

// A server-only binding for endpoints that recheck credentials against the
// active whitelist. Never put a password hash in Redis or in a client cookie.
func (s *SessionStore) credentialTag(id, hash string) string {
	mac := hmac.New(sha256.New, []byte(s.cfg.Secret))
	mac.Write([]byte("credential-v1\x00" + id + "\x00" + hash))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// MatchesCredentials rejects unbound sessions and sessions predating a re-seed.
func (s *SessionStore) MatchesCredentials(sess Session, user db.User) bool {
	return sess.UserID == user.ID && user.PasswordHash != "" && hmac.Equal([]byte(sess.CredentialTag), []byte(s.credentialTag(sess.ID, user.PasswordHash)))
}

func (s *SessionStore) sign(sessionID string) string {
	mac := hmac.New(sha256.New, []byte(s.cfg.Secret))
	mac.Write([]byte(sessionID))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return sessionID + "." + sig
}

func (s *SessionStore) verifySigned(token string) (string, bool) {
	dot := strings.IndexByte(token, '.')
	if dot <= 0 || dot == len(token)-1 {
		return "", false
	}
	sessionID := token[:dot]
	providedSig, err := base64.RawURLEncoding.DecodeString(token[dot+1:])
	if err != nil {
		return "", false
	}
	mac := hmac.New(sha256.New, []byte(s.cfg.Secret))
	mac.Write([]byte(sessionID))
	expectedSig := mac.Sum(nil)
	if subtle.ConstantTimeCompare(providedSig, expectedSig) != 1 {
		return "", false
	}
	return sessionID, true
}

func sessionKey(id string) string {
	return "harbor:sess:" + id
}

func userSessionsKey(userID uuid.UUID) string {
	return "harbor:user_sess:" + userID.String()
}

func userRevokedBeforeKey(userID uuid.UUID) string {
	return "harbor:user_revoked_before:" + userID.String()
}

func randomToken(numBytes int) (string, error) {
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate random token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}
