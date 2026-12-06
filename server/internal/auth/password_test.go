package auth

import (
	"bytes"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"testing"

	"golang.org/x/crypto/argon2"
)

func phcWithParams(mem, iter uint32, threads uint8, salt, hash string) string {
	return fmt.Sprintf("$argon2id$v=%d$m=%d,t=%d,p=%d$%s$%s", argon2.Version, mem, iter, threads, salt, hash)
}

func TestHashAndVerifyPassword_Argon2id(t *testing.T) {
	h1, err := HashPassword("correct-horse-battery-staple")
	if err != nil {
		t.Fatalf("HashPassword failed: %v", err)
	}
	if !strings.HasPrefix(h1, "$argon2id$v=19$") {
		t.Fatalf("expected PHC argon2id prefix, got %q", h1)
	}

	h2, err := HashPassword("correct-horse-battery-staple")
	if err != nil {
		t.Fatalf("second HashPassword failed: %v", err)
	}
	if h1 == h2 {
		t.Fatal("expected random salt so two hashes differ")
	}

	ok, err := VerifyPassword("correct-horse-battery-staple", h1)
	if err != nil || !ok {
		t.Fatalf("expected valid password to verify true, got ok=%v err=%v", ok, err)
	}

	ok, err = VerifyPassword("wrong-password", h1)
	if err != nil {
		t.Fatalf("unexpected error on wrong password: %v", err)
	}
	if ok {
		t.Fatal("expected wrong password to return false")
	}
}

func TestVerifyPassword_MalformedPHCAndEmptyPassword(t *testing.T) {
	if _, err := HashPassword(""); err == nil {
		t.Fatal("expected empty password to be rejected")
	}

	malformed := []string{
		"",
		"$bcrypt$v=19$m=65536,t=3,p=2$abc$def",
		"$argon2id$v=19$badparams$abc$def",
		"$argon2id$v=19$m=65536,t=3,p=2$not-base64!$def",
		"$argon2id$v=99$m=65536,t=3,p=2$c2FsdHNhbHQ$aGFzaGhhc2g",
		"$argon2id$v=19$m=0,t=0,p=0$c2FsdHNhbHQ$aGFzaGhhc2g",
	}
	for _, encoded := range malformed {
		ok, err := VerifyPassword("anything", encoded)
		if ok || err == nil {
			t.Fatalf("expected malformed PHC %q to return ok=false and non-nil error, got ok=%v err=%v", encoded, ok, err)
		}
	}
}

func TestVerifyPassword_RejectsExcessivePHCParameters(t *testing.T) {
	salt := base64.RawStdEncoding.EncodeToString(bytes.Repeat([]byte("s"), 16))
	hash := base64.RawStdEncoding.EncodeToString(bytes.Repeat([]byte("h"), 32))
	longSalt := base64.RawStdEncoding.EncodeToString(bytes.Repeat([]byte("s"), maxArgonSaltLen+1))
	longHash := base64.RawStdEncoding.EncodeToString(bytes.Repeat([]byte("h"), maxArgonHashLen+1))

	cases := []string{
		phcWithParams(4294967295, 3, 2, salt, hash),
		phcWithParams(maxArgonMemoryKiB+1, 3, 2, salt, hash),
		phcWithParams(65536, 4294967295, 2, salt, hash),
		phcWithParams(65536, maxArgonTime+1, 2, salt, hash),
		phcWithParams(65536, 3, 255, salt, hash),
		phcWithParams(65536, 3, maxArgonThreads+1, salt, hash),
		phcWithParams(65536, 3, 2, longSalt, hash),
		phcWithParams(65536, 3, 2, salt, longHash),
	}
	for _, encoded := range cases {
		ok, err := VerifyPassword("anything", encoded)
		if ok || !errors.Is(err, ErrInvalidPasswordHash) {
			t.Fatalf("expected PHC %q to be rejected as invalid, got ok=%v err=%v", encoded, ok, err)
		}
	}
}

func TestParseArgon2idPHC_AcceptsDocumentedUpperBounds(t *testing.T) {
	salt := base64.RawStdEncoding.EncodeToString(bytes.Repeat([]byte("s"), 64))
	hash := base64.RawStdEncoding.EncodeToString(bytes.Repeat([]byte("h"), 128))
	encoded := phcWithParams(256*1024, 10, 8, salt, hash)

	mem, iter, threads, gotSalt, gotHash, err := parseArgon2idPHC(encoded)
	if err != nil {
		t.Fatalf("expected boundary PHC to parse, got %v", err)
	}
	if mem != 256*1024 || iter != 10 || threads != 8 {
		t.Fatalf("parsed params = (%d,%d,%d), want (262144,10,8)", mem, iter, threads)
	}
	if len(gotSalt) != 64 || len(gotHash) != 128 {
		t.Fatalf("parsed salt/hash lengths = (%d,%d), want (64,128)", len(gotSalt), len(gotHash))
	}
}

func TestVerifyDummyPassword_UsesValidProductionPHC(t *testing.T) {
	mem, iter, threads, salt, hash, err := parseArgon2idPHC(dummyArgon2idHash)
	if err != nil {
		t.Fatalf("dummyArgon2idHash must be valid PHC: %v", err)
	}
	if mem != argonMemoryKiB || iter != argonTime || threads != argonThreads {
		t.Fatalf("dummy params = (%d,%d,%d), want (%d,%d,%d)", mem, iter, threads, argonMemoryKiB, argonTime, argonThreads)
	}
	if len(salt) != argonSaltLen || len(hash) != int(argonKeyLen) {
		t.Fatalf("dummy salt/hash lens = (%d,%d), want (%d,%d)", len(salt), len(hash), argonSaltLen, argonKeyLen)
	}
	// Must execute cleanly for non-empty and empty inputs without panicking.
	VerifyDummyPassword("wrong-password")
	VerifyDummyPassword("")
}
