package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func gameChapterAssetCall(h http.Handler, cookie *http.Cookie, chapter, id string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodGet, "/api/v1/game/assets/"+chapter+"/"+id, nil)
	if cookie != nil {
		req.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, req)
	return w
}

func TestGameMultiChapter_ValidationAndDefaults(t *testing.T) {
	st := newTestStack(t)
	owner := loginCookie(t, st.router, "owner_user", "owner-pass-123")

	// Empty GET defaults to changan with all 3 album keys and non-nil slices.
	w := gameCall(st.router, owner, "")
	if w.Code != http.StatusOK {
		t.Fatalf("initial GET: want 200 got %d %s", w.Code, w.Body.String())
	}
	var raw map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &raw); err != nil {
		t.Fatal(err)
	}
	if raw["chapter"] != "changan" {
		t.Fatalf("default chapter=%v, want changan", raw["chapter"])
	}
	albums, ok := raw["albums"].(map[string]any)
	if !ok {
		t.Fatalf("albums not object: %T", raw["albums"])
	}
	for _, ch := range allChapters {
		arr, ok := albums[ch].([]any)
		if !ok || len(arr) != 0 {
			t.Fatalf("albums[%q]=%#v, want empty array", ch, albums[ch])
		}
	}
	if ks, ok := raw["keepsakes"].([]any); !ok || len(ks) != 0 {
		t.Fatalf("keepsakes=%#v, want empty array", raw["keepsakes"])
	}
	if es, ok := raw["echoes"].([]any); !ok || len(es) != 0 {
		t.Fatalf("echoes=%#v, want empty array", raw["echoes"])
	}

	// Bad inputs -> 400 invalid_move.
	badMoves := []string{
		`{"round":1,"action":"chapter"}`,
		`{"round":1,"action":"chapter","chapter":"atlantis"}`,
		`{"round":1,"action":"chapter","chapter":"harbor","light":"beacon"}`,
		`{"round":1,"action":"chapter","chapter":"harbor","keepsake":"salt_bottle"}`,
		`{"round":1,"action":"light","chapter":"atlantis","light":"beacon"}`,
		`{"round":1,"action":"light","chapter":"harbor","light":"moon"}`,
		`{"round":1,"action":"light","chapter":"chongqing","light":"shell"}`,
		`{"round":1,"action":"seek","chapter":"harbor","spot":"tower","step":0}`,
		`{"round":1,"action":"keepsake","chapter":"changan","keepsake":"salt_bottle"}`,
		`{"round":1,"action":"keepsake","chapter":"harbor","keepsake":"unknown"}`,
		`{"round":1,"action":"send_echo","chapter":"changan","echo":"nope"}`,
		`{"round":1,"action":"resonate","chapter":"harbor","echo":"nope"}`,
	}
	for _, body := range badMoves {
		if w := gameCall(st.router, owner, body); w.Code != http.StatusBadRequest {
			t.Fatalf("bad move %s: want 400 got %d %s", body, w.Code, w.Body.String())
		}
	}
}

func TestGameMultiChapter_CycleKeepsakesEchoesAndIsolation(t *testing.T) {
	st := newTestStack(t)
	owner := loginCookie(t, st.router, "owner_user", "owner-pass-123")
	partner := loginCookie(t, st.router, "partner_user", "partner-pass-123")

	call := func(cookie *http.Cookie, body string, want int) gameView {
		t.Helper()
		w := gameCall(st.router, cookie, body)
		if w.Code != want {
			t.Fatalf("body=%s want %d got %d %s", body, want, w.Code, w.Body.String())
		}
		var v gameView
		if want == http.StatusOK {
			if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
				t.Fatal(err)
			}
		}
		return v
	}

	expireTrip := func() {
		t.Helper()
		for k, g := range st.repo.games {
			g.ReturnsAt.Time = time.Now().UTC().Add(-time.Second)
			g.DepartedAt.Time = g.ReturnsAt.Time.Add(-90 * time.Second)
			st.repo.games[k] = g
		}
	}

	// Idempotent same-chapter switch in ready.
	v := call(owner, `{"round":1,"action":"chapter","chapter":"changan"}`, http.StatusOK)
	if v.Chapter != "changan" {
		t.Fatalf("expected changan, got %s", v.Chapter)
	}

	// Milestone keepsake blocked before any postcard in changan.
	call(owner, `{"round":1,"action":"keepsake","chapter":"changan","keepsake":"ink_bell"}`, http.StatusConflict)
	// Cannot send echo without postcard + keepsake.
	call(owner, `{"round":1,"action":"send_echo","chapter":"changan","echo":"changan_to_harbor"}`, http.StatusConflict)

	// Free keepsake works in ready; duplicate returns 409.
	v = call(owner, `{"round":1,"action":"keepsake","chapter":"changan","keepsake":"jade_hare"}`, http.StatusOK)
	if len(v.Keepsakes) != 1 || v.Keepsakes[0].ID != "jade_hare" || v.Keepsakes[0].FoundByRole != "owner" {
		t.Fatalf("unexpected keepsakes: %+v", v.Keepsakes)
	}
	call(partner, `{"round":1,"action":"keepsake","chapter":"changan","keepsake":"jade_hare"}`, http.StatusConflict)

	// Still cannot send echo without postcard.
	call(owner, `{"round":1,"action":"send_echo","chapter":"changan","echo":"changan_to_harbor"}`, http.StatusConflict)

	// Start changan round 1 and verify switching chapter during waiting is blocked.
	call(owner, `{"round":1,"action":"light","chapter":"changan","light":"moon"}`, http.StatusOK)
	call(partner, `{"round":1,"action":"chapter","chapter":"harbor"}`, http.StatusConflict)
	// Free keepsake works in waiting phase too.
	call(partner, `{"round":1,"action":"keepsake","chapter":"changan","keepsake":"silk_map"}`, http.StatusOK)
	call(partner, `{"round":1,"action":"light","chapter":"changan","light":"fish"}`, http.StatusOK)
	// Switching chapter during traveling is blocked.
	call(owner, `{"round":1,"action":"chapter","chapter":"harbor"}`, http.StatusConflict)
	expireTrip()
	// Switching chapter during returned is blocked.
	call(owner, `{"round":1,"action":"chapter","chapter":"harbor"}`, http.StatusConflict)
	v = call(owner, `{"round":1,"action":"collect","chapter":"changan"}`, http.StatusOK)
	if v.Round != 2 || v.Chapter != "changan" || len(v.Albums["changan"]) != 1 || len(v.Album) != 1 {
		t.Fatalf("post-collect changan view: round=%d ch=%s albums=%+v", v.Round, v.Chapter, v.Albums)
	}

	// Milestone keepsake in changan unlocks now.
	call(partner, `{"round":2,"action":"keepsake","chapter":"changan","keepsake":"ink_bell"}`, http.StatusOK)

	// Wrong echo route for active chapter -> 409.
	call(owner, `{"round":2,"action":"send_echo","chapter":"changan","echo":"harbor_to_chongqing"}`, http.StatusConflict)
	// Valid echo changan -> harbor.
	v = call(owner, `{"round":2,"action":"send_echo","chapter":"changan","echo":"changan_to_harbor"}`, http.StatusOK)
	if len(v.Echoes) != 1 || v.Echoes[0].ID != "changan_to_harbor" || v.Echoes[0].AcknowledgedAt != nil {
		t.Fatalf("unexpected echoes: %+v", v.Echoes)
	}
	// Duplicate send_echo -> 409.
	call(partner, `{"round":2,"action":"send_echo","chapter":"changan","echo":"changan_to_harbor"}`, http.StatusConflict)
	// Cannot resonate from source chapter.
	call(partner, `{"round":2,"action":"resonate","chapter":"changan","echo":"changan_to_harbor"}`, http.StatusConflict)

	// Switch to harbor.
	v = call(partner, `{"round":2,"action":"chapter","chapter":"harbor"}`, http.StatusOK)
	if v.Chapter != "harbor" || len(v.Album) != 0 || len(v.Albums["changan"]) != 1 {
		t.Fatalf("harbor switch: ch=%s album=%d changan=%d", v.Chapter, len(v.Album), len(v.Albums["changan"]))
	}

	// Legacy client omitting chapter is rejected with 409 while harbor is active.
	call(owner, `{"round":2,"action":"light","light":"moon"}`, http.StatusConflict)
	call(owner, `{"round":2,"action":"collect"}`, http.StatusConflict)

	// Changan postcard must NOT unlock harbor's milestone keepsake tide_shell.
	call(owner, `{"round":2,"action":"keepsake","chapter":"harbor","keepsake":"tide_shell"}`, http.StatusConflict)

	// Resonate changan_to_harbor in harbor; duplicate fails 409.
	v = call(partner, `{"round":2,"action":"resonate","chapter":"harbor","echo":"changan_to_harbor"}`, http.StatusOK)
	if v.Echoes[0].AcknowledgedAt == nil {
		t.Fatal("expected acknowledged_at to be set after resonate")
	}
	call(owner, `{"round":2,"action":"resonate","chapter":"harbor","echo":"changan_to_harbor"}`, http.StatusConflict)

	// Play harbor round 2 (beacon + shell -> harbor_glint).
	call(owner, `{"round":2,"action":"light","chapter":"harbor","light":"beacon"}`, http.StatusOK)
	v = call(partner, `{"round":2,"action":"light","chapter":"harbor","light":"shell"}`, http.StatusOK)
	if v.Clue != "木桩插进退潮处，屋檐挂满咸风。" {
		t.Fatalf("unexpected harbor clue for round 2 step 0: %q", v.Clue)
	}
	call(owner, `{"round":2,"action":"seek","chapter":"harbor","spot":"lighthouse","step":0}`, http.StatusUnprocessableEntity)
	call(owner, `{"round":2,"action":"seek","chapter":"harbor","spot":"pier","step":0}`, http.StatusOK)
	call(partner, `{"round":2,"action":"seek","chapter":"harbor","spot":"boathouse","step":1}`, http.StatusOK)
	call(owner, `{"round":2,"action":"seek","chapter":"harbor","spot":"lighthouse","step":2}`, http.StatusOK)
	expireTrip()
	v = call(owner, `{"round":2,"action":"collect","chapter":"harbor"}`, http.StatusOK)
	if v.Round != 3 || v.Chapter != "harbor" || len(v.Albums["harbor"]) != 1 {
		t.Fatalf("harbor collect should preserve chapter: round=%d ch=%s", v.Round, v.Chapter)
	}
	// Postcard alone without harbor keepsake must NOT allow harbor_to_chongqing echo.
	call(owner, `{"round":3,"action":"send_echo","chapter":"harbor","echo":"harbor_to_chongqing"}`, http.StatusConflict)
	call(owner, `{"round":3,"action":"keepsake","chapter":"harbor","keepsake":"tide_shell"}`, http.StatusOK)
	call(owner, `{"round":3,"action":"send_echo","chapter":"harbor","echo":"harbor_to_chongqing"}`, http.StatusOK)

	// Switch to chongqing, resonate, collect round 3, unlock rain_charm, send chongqing_to_changan.
	call(owner, `{"round":3,"action":"chapter","chapter":"chongqing"}`, http.StatusOK)
	call(owner, `{"round":3,"action":"keepsake","chapter":"chongqing","keepsake":"rain_charm"}`, http.StatusConflict)
	call(partner, `{"round":3,"action":"resonate","chapter":"chongqing","echo":"harbor_to_chongqing"}`, http.StatusOK)
	call(owner, `{"round":3,"action":"light","chapter":"chongqing","light":"bridge"}`, http.StatusOK)
	v = call(partner, `{"round":3,"action":"light","chapter":"chongqing","light":"camellia"}`, http.StatusOK)
	if v.Clue != "长虹横过两江口，车灯落进水波里。" {
		t.Fatalf("unexpected chongqing clue for round 3 step 0: %q", v.Clue)
	}
	call(owner, `{"round":3,"action":"seek","chapter":"chongqing","spot":"bridge","step":0}`, http.StatusOK)
	call(partner, `{"round":3,"action":"seek","chapter":"chongqing","spot":"cableway","step":1}`, http.StatusOK)
	call(owner, `{"round":3,"action":"seek","chapter":"chongqing","spot":"stilthouse","step":2}`, http.StatusOK)
	expireTrip()
	v = call(partner, `{"round":3,"action":"collect","chapter":"chongqing"}`, http.StatusOK)
	if v.Round != 4 || v.Chapter != "chongqing" || len(v.Albums["chongqing"]) != 1 {
		t.Fatalf("chongqing collect: round=%d ch=%s", v.Round, v.Chapter)
	}
	call(owner, `{"round":4,"action":"keepsake","chapter":"chongqing","keepsake":"rain_charm"}`, http.StatusOK)
	call(partner, `{"round":4,"action":"send_echo","chapter":"chongqing","echo":"chongqing_to_changan"}`, http.StatusOK)

	// Return to changan and close the tri-city loop.
	call(owner, `{"round":4,"action":"chapter","chapter":"changan"}`, http.StatusOK)
	v = call(owner, `{"round":4,"action":"resonate","chapter":"changan","echo":"chongqing_to_changan"}`, http.StatusOK)
	if len(v.Echoes) != 3 {
		t.Fatalf("expected 3 echoes, got %d", len(v.Echoes))
	}
	for _, e := range v.Echoes {
		if e.AcknowledgedAt == nil {
			t.Fatalf("echo %s missing acknowledged_at", e.ID)
		}
	}

	// Verify asset routes enforce strict allowlist + per-chapter unlock isolation.
	harborDir := filepath.Join(st.cfg.MediaRoot, "private", "game", "harbor")
	cqDir := filepath.Join(st.cfg.MediaRoot, "private", "game", "chongqing")
	if err := os.MkdirAll(harborDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(cqDir, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, pair := range []struct{ dir, file, data string }{
		{harborDir, "travelers.svg", `<svg xmlns="http://www.w3.org/2000/svg"/>`},
		{harborDir, "harbor_glint.webp", "RIFFharbor"},
		{harborDir, "harbor_twins.webp", "RIFFlocked"},
		{cqDir, "cq_reflection.webp", "RIFFcq"},
		{cqDir, "cq_gondolas.webp", "RIFFlocked"},
		{harborDir, "stories.json", `{"beacon:shell":{"title":"Harbor Title","body":"Harbor Body"}}`},
		{cqDir, "stories.json", `{"bridge:camellia":{"title":"CQ Title","body":"CQ Body"}}`},
	} {
		if err := os.WriteFile(filepath.Join(pair.dir, pair.file), []byte(pair.data), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	// Unknown chapter or mismatched asset ID -> 404.
	for _, tc := range []struct{ ch, id string }{
		{"atlantis", "travelers"},
		{"harbor", "scent"},
		{"changan", "harbor_glint"},
		{"chongqing", "harbor_glint"},
		{"harbor", "stories.json"},
		{"harbor", "..%2Fsecret"},
	} {
		if w := gameChapterAssetCall(st.router, owner, tc.ch, tc.id); w.Code != http.StatusNotFound {
			t.Fatalf("bad chapter asset %s/%s: want 404 got %d", tc.ch, tc.id, w.Code)
		}
	}

	// Locked postcards -> 403.
	if w := gameChapterAssetCall(st.router, owner, "harbor", "harbor_twins"); w.Code != http.StatusForbidden {
		t.Fatalf("locked harbor_twins: want 403 got %d", w.Code)
	}
	if w := gameChapterAssetCall(st.router, partner, "chongqing", "cq_gondolas"); w.Code != http.StatusForbidden {
		t.Fatalf("locked cq_gondolas: want 403 got %d", w.Code)
	}

	// Unlocked postcards + SVG headers -> 200.
	wSVG := gameChapterAssetCall(st.router, owner, "harbor", "travelers")
	if wSVG.Code != http.StatusOK ||
		wSVG.Header().Get("X-Accel-Redirect") != "/_private_media/game/harbor/travelers.svg" ||
		wSVG.Header().Get("Content-Security-Policy") != "default-src 'none'" ||
		wSVG.Header().Get("X-Content-Type-Options") != "nosniff" ||
		wSVG.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatalf("harbor travelers headers mismatch: status=%d headers=%v", wSVG.Code, wSVG.Header())
	}
	wH := gameChapterAssetCall(st.router, owner, "harbor", "harbor_glint")
	if wH.Code != http.StatusOK || wH.Header().Get("X-Accel-Redirect") != "/_private_media/game/harbor/harbor_glint.webp" {
		t.Fatalf("harbor_glint: status=%d redirect=%q", wH.Code, wH.Header().Get("X-Accel-Redirect"))
	}
	wC := gameChapterAssetCall(st.router, partner, "chongqing", "cq_reflection")
	if wC.Code != http.StatusOK || wC.Header().Get("X-Accel-Redirect") != "/_private_media/game/chongqing/cq_reflection.webp" {
		t.Fatalf("cq_reflection: status=%d redirect=%q", wC.Code, wC.Header().Get("X-Accel-Redirect"))
	}

	// Missing file on disk for unlocked changan card returns 404 (legacy & chapter route).
	if w := gameAssetCall(st.router, owner, "gate"); w.Code != http.StatusNotFound {
		t.Fatalf("legacy missing gate: want 404 got %d", w.Code)
	}
	if w := gameChapterAssetCall(st.router, owner, "changan", "gate"); w.Code != http.StatusNotFound {
		t.Fatalf("chapter missing gate: want 404 got %d", w.Code)
	}

	// Per-chapter stories.json loaded into Albums even while active chapter is changan.
	final := call(owner, "", http.StatusOK)
	if len(final.Albums["harbor"]) != 1 || final.Albums["harbor"][0].Title != "Harbor Title" {
		t.Fatalf("missing harbor story: %+v", final.Albums["harbor"])
	}
	if len(final.Albums["chongqing"]) != 1 || final.Albums["chongqing"][0].Body != "CQ Body" {
		t.Fatalf("missing chongqing story: %+v", final.Albums["chongqing"])
	}

	// Concurrent fresh keepsake claims: exactly one 200 and one 409.
	call(owner, fmt.Sprintf(`{"round":%d,"action":"chapter","chapter":"harbor"}`, final.Round), http.StatusOK)
	results := make(chan int, 2)
	for _, cookie := range []*http.Cookie{owner, partner} {
		body := fmt.Sprintf(`{"round":%d,"action":"keepsake","chapter":"harbor","keepsake":"salt_bottle"}`, final.Round)
		go func() { results <- gameCall(st.router, cookie, body).Code }()
	}
	x, y := <-results, <-results
	if min(x, y) != http.StatusOK || max(x, y) != http.StatusConflict {
		t.Fatalf("concurrent salt_bottle: want 200,409 got %d,%d", x, y)
	}
}
