package api

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"testing"
	"time"

	"harbor/server/internal/auth"
	"harbor/server/internal/db"
	"harbor/server/internal/httperr"
	"harbor/server/internal/migrate"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Each request uses a fresh pool and transaction; only PostgreSQL survives.
// Invoked by TestIntegration_RealPostgresAndRedis in the live service suite.
func testGameRestart(t *testing.T, admin *pgxpool.Pool, sessions *auth.SessionStore, a, b db.User, cookies ...*http.Cookie) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	// The parallel read-only integration suite seeds another active owner in public.
	schema := "test_game_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	if _, err := admin.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	defer func() {
		clean, stop := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		defer stop()
		if _, err := admin.Exec(clean, "DROP SCHEMA "+schema+" CASCADE"); err != nil {
			t.Error(err)
		}
	}()
	cfg := admin.Config()
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	setup, err := pgxpool.NewWithConfig(ctx, cfg.Copy())
	if err != nil {
		t.Fatal(err)
	}
	defer setup.Close()
	if err = migrate.ApplyUp(ctx, setup); err != nil {
		t.Fatal(err)
	}
	q := db.New(setup)
	for _, u := range []db.User{a, b} {
		if _, err = q.UpsertWhitelistUser(ctx, db.UpsertWhitelistUserParams{ID: u.ID, Role: u.Role, Username: u.Username, PasswordHash: u.PasswordHash, IsActive: true}); err != nil {
			t.Fatal(err)
		}
	}
	router := NewRouter(Deps{Querier: q, TxRunner: &PGXTxRunner{Pool: setup}, Sessions: sessions})
	for _, cookie := range cookies {
		if res := gameCall(router, cookie, ""); res.Code != 200 {
			t.Fatalf("game REST: %d %s", res.Code, res.Body)
		}
	}
	now := time.Now().UTC().Truncate(time.Microsecond)
	request := func(u db.User, m gameMove) (gameView, error) {
		t.Helper()
		pool, err := pgxpool.NewWithConfig(ctx, cfg.Copy())
		if err != nil {
			return gameView{}, err
		}
		defer pool.Close()
		sess, err := sessions.Create(ctx, u)
		if err != nil {
			return gameView{}, err
		}
		tx := PGXTxRunner{Pool: pool}
		var got gameView
		err = tx.WithTx(ctx, func(q db.Querier) error {
			var e error
			got, e = play(ctx, q, sessions, sess, m, func() time.Time { return now })
			return e
		})
		return got, err
	}
	run := func(u db.User, m gameMove) gameView {
		t.Helper()
		got, err := request(u, m)
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	start := run(a, gameMove{})
	if start.Phase != "ready" {
		t.Fatalf("expected clean round: %s", start.Phase)
	}
	n := start.Round
	run(a, gameMove{Round: n, Action: "light", Light: "flower"})
	if run(b, gameMove{}).Other != "flower" {
		t.Fatal("first light lost")
	}
	run(b, gameMove{Round: n, Action: "light", Light: "fish"})
	step := int16(0)
	run(a, gameMove{Round: n, Action: "seek", Spot: riddle(db.GameState{RoundNo: n}).spot, Step: &step})
	now = now.Add(90*time.Second - time.Microsecond)
	if v := run(a, gameMove{}); v.Stars != 1 || v.Phase != "traveling" || !v.ReturnsAt.Equal(now.Add(time.Microsecond)) {
		t.Fatal("trip lost")
	}
	now = now.Add(time.Microsecond)
	if run(b, gameMove{}).Phase != "returned" {
		t.Fatal("UTC boundary")
	}
	results := make(chan error, 2)
	for _, u := range []db.User{a, b} {
		go func() {
			_, err := request(u, gameMove{Round: n, Action: "collect"})
			results <- err
		}()
	}
	x, y := <-results, <-results
	if x == nil {
		x, y = y, x
	}
	var conflict *httperr.AppError
	if y != nil || !errors.As(x, &conflict) || conflict.Status != http.StatusConflict {
		t.Fatalf("expected one commit and one stale round: %v %v", x, y)
	}
	v := run(b, gameMove{})
	if v.Round != n+1 || len(v.Album) == 0 || v.Album[0].Copies != 1 || v.Album[0].Best != 1 || !v.Album[0].CollectedAt.Time.Equal(now) {
		t.Fatal("card lost")
	}
}
