package auth

import (
	"strings"
	"testing"
)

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
