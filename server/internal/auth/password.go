package auth

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"

	"golang.org/x/crypto/argon2"
)

const (
	argonMemoryKiB uint32 = 64 * 1024
	argonTime      uint32 = 3
	argonThreads   uint8  = 2
	argonSaltLen          = 16
	argonKeyLen    uint32 = 32
	minPasswordLen        = 8

	maxArgonMemoryKiB uint32 = 256 * 1024
	maxArgonTime      uint32 = 10
	maxArgonThreads   uint8  = 8
	maxArgonSaltLen          = 64
	maxArgonHashLen          = 128

	// dummyArgon2idHash matches production Argon2id parameters (m=65536, t=3, p=2, 16B salt, 32B hash)
	// and is used to equalize login response timing for unknown or inactive accounts.
	dummyArgon2idHash = "$argon2id$v=19$m=65536,t=3,p=2$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
)

var (
	// ErrInvalidPasswordHash indicates a malformed or unsupported PHC string.
	ErrInvalidPasswordHash = errors.New("invalid argon2id password hash")
)

// HashPassword encodes a plaintext password using argon2id in standard PHC format.
func HashPassword(plain string) (string, error) {
	if plain == "" {
		return "", errors.New("password must not be empty")
	}

	salt := make([]byte, argonSaltLen)
	if _, err := rand.Read(salt); err != nil {
		return "", fmt.Errorf("generate password salt: %w", err)
	}

	hash := argon2.IDKey([]byte(plain), salt, argonTime, argonMemoryKiB, argonThreads, argonKeyLen)
	b64Salt := base64.RawStdEncoding.EncodeToString(salt)
	b64Hash := base64.RawStdEncoding.EncodeToString(hash)

	return fmt.Sprintf(
		"$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s",
		argon2.Version, argonMemoryKiB, argonTime, argonThreads, b64Salt, b64Hash,
	), nil
}

// VerifyPassword compares a plaintext password against a PHC argon2id hash in constant time.
func VerifyPassword(plain, encoded string) (bool, error) {
	if plain == "" || encoded == "" {
		return false, ErrInvalidPasswordHash
	}

	mem, iter, threads, salt, expectedHash, err := parseArgon2idPHC(encoded)
	if err != nil {
		return false, err
	}

	actual := argon2.IDKey([]byte(plain), salt, iter, mem, threads, uint32(len(expectedHash)))
	if subtle.ConstantTimeCompare(actual, expectedHash) == 1 {
		return true, nil
	}
	return false, nil
}

// VerifyDummyPassword performs a constant-time Argon2id computation matching production
// parameters so login failures for missing or disabled accounts have comparable latency.
func VerifyDummyPassword(plain string) {
	if plain == "" {
		plain = "dummy"
	}
	_, _ = VerifyPassword(plain, dummyArgon2idHash)
}

func parseArgon2idPHC(encoded string) (uint32, uint32, uint8, []byte, []byte, error) {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[0] != "" || parts[1] != "argon2id" {
		return 0, 0, 0, nil, nil, ErrInvalidPasswordHash
	}

	var version int
	if _, err := fmt.Sscanf(parts[2], "v=%d", &version); err != nil || version != argon2.Version {
		return 0, 0, 0, nil, nil, ErrInvalidPasswordHash
	}

	var mem, iter uint32
	var threads uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &mem, &iter, &threads); err != nil {
		return 0, 0, 0, nil, nil, ErrInvalidPasswordHash
	}
	if mem < 8*1024 || mem > maxArgonMemoryKiB || iter == 0 || iter > maxArgonTime || threads == 0 || threads > maxArgonThreads {
		return 0, 0, 0, nil, nil, ErrInvalidPasswordHash
	}

	salt, err := base64.RawStdEncoding.DecodeString(parts[4])
	if err != nil || len(salt) == 0 || len(salt) > maxArgonSaltLen {
		return 0, 0, 0, nil, nil, ErrInvalidPasswordHash
	}
	hash, err := base64.RawStdEncoding.DecodeString(parts[5])
	if err != nil || len(hash) == 0 || len(hash) > maxArgonHashLen {
		return 0, 0, 0, nil, nil, ErrInvalidPasswordHash
	}
	return mem, iter, threads, salt, hash, nil
}
