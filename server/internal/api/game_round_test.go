package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"testing"
	"time"

	"harbor/server/internal/db"
	"harbor/server/internal/httperr"

	"github.com/google/uuid"
)

func TestGameJourney(t *testing.T) {
	st := newTestStack(t)
	a := loginCookie(t, st.router, "owner_user", "owner-pass-123")
	b := loginCookie(t, st.router, "partner_user", "partner-pass-123")
	call := func(c *http.Cookie, body string, want int) map[string]any {
		t.Helper()
		w := gameCall(st.router, c, body)
		if w.Code != want {
			t.Fatalf("want %d got %d %s", want, w.Code, w.Body.String())
		}
		var got map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	first := `{"action":"light","light":"moon","round":1}`
	second := `{"action":"light","light":"fish","round":1}`
	collect := `{"action":"collect","round":1}`
	if call(b, "", 200)["phase"] != "ready" {
		t.Fatal("expected empty spread")
	}
	call(a, first, 200)
	call(a, second, 409)
	if s := call(b, "", 200); s["other"] != "moon" || s["mine"] != "" || s["phase"] != "waiting" {
		t.Fatal(s)
	}
	s := call(b, second, 200)
	if s["phase"] != "traveling" || s["mine"] != "fish" {
		t.Fatal(s)
	}
	call(a, collect, 409)
	seek := func(step int, spot string) string {
		return fmt.Sprintf(`{"round":1,"action":"seek","step":%d,"spot":"%s"}`, step, spot)
	}
	call(a, seek(0, "moon"), 422)
	call(b, seek(0, "tower"), 200)
	call(a, seek(0, "tower"), 409)
	call(a, seek(1, "hall"), 200)
	if v := call(b, seek(2, "moon"), 200); v["stars"] != float64(3) {
		t.Fatal(v)
	}
	call(a, seek(3, "moon"), 409)
	for k, g := range st.repo.games {
		if g.ReturnsAt.Time.Sub(g.DepartedAt.Time) != 90*time.Second {
			t.Fatal("trip duration")
		}
		g.ReturnsAt.Time = time.Now().Add(-time.Second)
		g.DepartedAt.Time = g.ReturnsAt.Time.Add(-90 * time.Second)
		st.repo.games[k] = g
	}
	if s := call(a, "", 200); s["phase"] != "returned" {
		t.Fatal(s)
	}
	call(b, seek(2, "moon"), 409)
	results := make(chan int, 2)
	for _, cookie := range []*http.Cookie{a, b} {
		go func() { results <- gameCall(st.router, cookie, collect).Code }()
	}
	x, y := <-results, <-results
	if min(x, y) != 200 || max(x, y) != 409 || len(st.repo.cards) != 1 {
		t.Fatalf("collect twice %d,%d", x, y)
	}
	call(b, second, 409)
	if call(a, "", 200)["album"].([]any)[0].(map[string]any)["best"] != float64(3) {
		t.Fatal("seal not stored")
	}
	if s := call(a, "", 200); s["round"] != float64(2) || len(s["album"].([]any)) != 1 || s["phase"] != "ready" {
		t.Fatal(s)
	}
	u := st.repo.users["partner_user"]
	u.ID = uuid.New()
	st.repo.users[u.Username] = u
	call(b, "", 403)
	if s := call(a, "", 200); s["round"] != float64(1) || len(s["album"].([]any)) != 0 {
		t.Fatal("leaked old pair")
	}
	u.ID = uuid.New()
	st.repo.users["extra"] = u
	call(a, "", 403)
}

// Simulate a cold load without keeping a clock or a live game instance.
func TestGameRehydrateBoundary(t *testing.T) {
	ctx := context.Background()
	repo := newMemRepo()
	now := time.Date(2026, 12, 19, 15, 59, 0, 0, time.UTC)
	state := db.GameState{Chapter: "changan", RoundNo: 7, OwnerLight: "flower"}
	if err := advanceGame(ctx, repo, &state, gameMove{Action: "light", Light: "moon", Round: 7}, "partner", now); err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(state)
	if err != nil {
		t.Fatal(err)
	}
	var restored db.GameState
	if err = json.Unmarshal(raw, &restored); err != nil {
		t.Fatal(err)
	}
	collect := gameMove{Round: 7, Action: "collect"}
	due := now.Add(90 * time.Second)
	var early *httperr.AppError
	if err = advanceGame(ctx, repo, &restored, collect, "owner", due.Add(-time.Microsecond)); !errors.As(err, &early) || early.Status != 409 || len(repo.cards) != 0 {
		t.Fatalf("early collect: %v", err)
	}
	if err = advanceGame(ctx, repo, &restored, collect, "owner", due); err != nil {
		t.Fatal(err)
	}
	if len(repo.cards) != 1 || restored.RoundNo != 8 || restored.ReturnsAt.Valid || repo.cards[0].OwnerLight != "flower" || repo.cards[0].PartnerLight != "moon" || !repo.cards[0].ReturnsAt.Time.Equal(due) {
		t.Fatal("cold start lost or changed postcard")
	}
}
