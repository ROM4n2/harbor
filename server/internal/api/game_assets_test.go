package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"harbor/server/internal/db"

	"github.com/jackc/pgx/v5/pgtype"
)

func gameAssetCall(h http.Handler, cookie *http.Cookie, id string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, "/api/v1/game/assets/"+id, nil)
	if cookie != nil {
		req.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}

func TestGamePrivateAssetsAndStories(t *testing.T) {
	st := newTestStack(t)
	dir := filepath.Join(st.cfg.MediaRoot, "private", "game", "changan")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Unauthenticated requests are rejected.
	if w := gameAssetCall(st.router, nil, "travelers"); w.Code != http.StatusUnauthorized {
		t.Fatalf("unauth travelers: want 401, got %d", w.Code)
	}

	owner := loginCookie(t, st.router, "owner_user", "owner-pass-123")
	partner := loginCookie(t, st.router, "partner_user", "partner-pass-123")

	// Unknown / traversal IDs are rejected by the allowlist.
	for _, bad := range []string{"unknown", "..%2Fsecret", "stories.json"} {
		if w := gameAssetCall(st.router, owner, bad); w.Code != http.StatusNotFound {
			t.Fatalf("bad id %q: want 404, got %d", bad, w.Code)
		}
	}

	// Missing file returns 404 cleanly.
	if w := gameAssetCall(st.router, owner, "travelers"); w.Code != http.StatusNotFound {
		t.Fatalf("missing travelers: want 404, got %d", w.Code)
	}

	// Stage private files on disk.
	if err := os.WriteFile(filepath.Join(dir, "travelers.svg"), []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "scent.webp"), []byte("RIFFmockwebp"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Authenticated member can fetch travelers.svg with strict headers.
	w := gameAssetCall(st.router, owner, "travelers")
	if w.Code != http.StatusOK {
		t.Fatalf("travelers: want 200, got %d %s", w.Code, w.Body.String())
	}
	if got := w.Header().Get("X-Accel-Redirect"); got != "/_private_media/game/changan/travelers.svg" {
		t.Fatalf("unexpected X-Accel-Redirect: %q", got)
	}
	if got := w.Header().Get("Content-Type"); got != "image/svg+xml" {
		t.Fatalf("unexpected Content-Type: %q", got)
	}
	if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
		t.Fatalf("unexpected Cache-Control: %q", got)
	}
	if got := w.Header().Get("X-Content-Type-Options"); got != "nosniff" {
		t.Fatalf("unexpected nosniff: %q", got)
	}
	if got := w.Header().Get("Content-Security-Policy"); got != "default-src 'none'" {
		t.Fatalf("unexpected SVG CSP: %q", got)
	}

	// Locked postcard asset is denied until the pair collects it.
	if w := gameAssetCall(st.router, partner, "scent"); w.Code != http.StatusForbidden {
		t.Fatalf("locked scent: want 403, got %d", w.Code)
	}

	// Collect flower + moon for the active pair.
	ownerID := st.repo.users["owner_user"].ID
	partnerID := st.repo.users["partner_user"].ID
	now := time.Now().UTC()
	st.repo.cards = append(st.repo.cards, db.SavePostcardParams{
		OwnerID:      ownerID,
		PartnerID:    partnerID,
		Chapter:      "changan",
		RoundNo:      1,
		OwnerLight:   "flower",
		PartnerLight: "moon",
		DepartedAt:   pgtype.Timestamptz{Time: now.Add(-90 * time.Second), Valid: true},
		ReturnsAt:    pgtype.Timestamptz{Time: now, Valid: true},
		CollectedAt:  pgtype.Timestamptz{Time: now, Valid: true},
		Stars:        3,
	})

	// Unlocked postcard asset succeeds via X-Accel-Redirect.
	w = gameAssetCall(st.router, partner, "scent")
	if w.Code != http.StatusOK {
		t.Fatalf("unlocked scent: want 200, got %d %s", w.Code, w.Body.String())
	}
	if got := w.Header().Get("X-Accel-Redirect"); got != "/_private_media/game/changan/scent.webp" {
		t.Fatalf("unexpected postcard X-Accel-Redirect: %q", got)
	}
	if got := w.Header().Get("Content-Type"); got != "image/webp" {
		t.Fatalf("unexpected postcard Content-Type: %q", got)
	}
	if got := w.Header().Get("Cache-Control"); got != "private, no-store" {
		t.Fatalf("unexpected postcard Cache-Control: %q", got)
	}

	// Without stories.json, title/body are omitted without error.
	wGame := gameCall(st.router, owner, "")
	if wGame.Code != http.StatusOK {
		t.Fatalf("game without stories: want 200, got %d", wGame.Code)
	}
	var noStories gameView
	if err := json.Unmarshal(wGame.Body.Bytes(), &noStories); err != nil {
		t.Fatal(err)
	}
	if len(noStories.Album) != 1 || noStories.Album[0].Title != "" || noStories.Album[0].Body != "" {
		t.Fatalf("expected omitted stories when file absent, got %+v", noStories.Album)
	}

	// With stories.json present, title/body are attached to the unlocked card.
	storiesJSON := `{"flower:moon":{"title":"Private Title","body":"Private Body"},"moon:moon":{"title":"Locked Title","body":"Locked Body"}}`
	if err := os.WriteFile(filepath.Join(dir, "stories.json"), []byte(storiesJSON), 0o644); err != nil {
		t.Fatal(err)
	}
	wGame = gameCall(st.router, owner, "")
	if wGame.Code != http.StatusOK {
		t.Fatalf("game with stories: want 200, got %d", wGame.Code)
	}
	var withStories gameView
	if err := json.Unmarshal(wGame.Body.Bytes(), &withStories); err != nil {
		t.Fatal(err)
	}
	if len(withStories.Album) != 1 || withStories.Album[0].Title != "Private Title" || withStories.Album[0].Body != "Private Body" {
		t.Fatalf("expected attached private story, got %+v", withStories.Album)
	}

	// Rotated credentials and disabled users are rejected on asset endpoint too.
	u := st.repo.users["owner_user"]
	oldHash := u.PasswordHash
	u.PasswordHash = "rotated"
	st.repo.users[u.Username] = u
	if w := gameAssetCall(st.router, owner, "travelers"); w.Code != http.StatusUnauthorized {
		t.Fatalf("rotated creds asset: want 401, got %d", w.Code)
	}
	u.PasswordHash = oldHash
	u.IsActive = false
	st.repo.users[u.Username] = u
	if w := gameAssetCall(st.router, owner, "travelers"); w.Code != http.StatusForbidden {
		t.Fatalf("disabled user asset: want 403, got %d", w.Code)
	}
}
