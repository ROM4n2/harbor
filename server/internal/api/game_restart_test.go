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
	"harbor/server/migrations"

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
	run(a, gameMove{Round: n, Action: "seek", Spot: riddle(db.GameState{Chapter: "changan", RoundNo: n}).spot, Step: &step})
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

func testGameMultiChapterUpgradeAndCycle(t *testing.T, admin *pgxpool.Pool, sessions *auth.SessionStore, a, b db.User) {
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	schema := "test_game_mc_" + strings.ReplaceAll(uuid.NewString(), "-", "")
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

	// 1. Apply ONLY 000001 and 000002 to simulate a pre-upgrade production database.
	migs, err := migrate.ParseMigrations(migrations.FS)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := setup.Exec(ctx, `CREATE TABLE schema_migrations (version BIGINT PRIMARY KEY, name TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`); err != nil {
		t.Fatal(err)
	}
	for _, mig := range migs {
		if mig.Version > 2 {
			continue
		}
		if _, err := setup.Exec(ctx, mig.UpSQL); err != nil {
			t.Fatalf("apply %06d_%s: %v", mig.Version, mig.Name, err)
		}
		if _, err := setup.Exec(ctx, `INSERT INTO schema_migrations (version, name) VALUES ($1, $2)`, mig.Version, mig.Name); err != nil {
			t.Fatal(err)
		}
	}

	q := db.New(setup)
	for _, u := range []db.User{a, b} {
		if _, err = q.UpsertWhitelistUser(ctx, db.UpsertWhitelistUserParams{ID: u.ID, Role: u.Role, Username: u.Username, PasswordHash: u.PasswordHash, IsActive: true}); err != nil {
			t.Fatal(err)
		}
	}

	// Seed a collected Changan round 1 and an active in-flight Changan round 2 before 000003.
	baseTime := time.Date(2027, 1, 2, 12, 0, 0, 0, time.UTC)
	if _, err := setup.Exec(ctx, `
		INSERT INTO game_states (owner_id, partner_id, round_no, owner_light, partner_light, departed_at, returns_at, stars)
		VALUES ($1, $2, 2, 'moon', 'flower', $3, $4, 1)
	`, a.ID, b.ID, baseTime, baseTime.Add(90*time.Second)); err != nil {
		t.Fatal(err)
	}
	if _, err := setup.Exec(ctx, `
		INSERT INTO game_events (owner_id, partner_id, round_no, owner_light, partner_light, departed_at, returns_at, collected_at, stars)
		VALUES ($1, $2, 1, 'fish', 'moon', $3, $4, $5, 2)
	`, a.ID, b.ID, baseTime.Add(-10*time.Minute), baseTime.Add(-510*time.Second), baseTime.Add(-500*time.Second)); err != nil {
		t.Fatal(err)
	}

	// 2. Upgrade with 000003 via migrate.ApplyUp and verify idempotence.
	if err := migrate.ApplyUp(ctx, setup); err != nil {
		t.Fatalf("upgrade to 000003: %v", err)
	}
	if err := migrate.ApplyUp(ctx, setup); err != nil {
		t.Fatalf("idempotent re-apply: %v", err)
	}

	// Verify DB-level down migration succeeds cleanly on changan-only rows (inside a rolled-back tx).
	var downSQL string
	for _, mig := range migs {
		if mig.Version == 3 {
			downSQL = mig.DownSQL
		}
	}
	rbTx, err := setup.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := rbTx.Exec(ctx, downSQL); err != nil {
		_ = rbTx.Rollback(ctx)
		t.Fatalf("000003 down migration on changan-only data failed: %v", err)
	}
	_ = rbTx.Rollback(ctx)

	now := baseTime.Add(45 * time.Second)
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
			t.Fatalf("move %+v failed: %v", m, err)
		}
		return got
	}

	// 3. Confirm lossless preservation of active Changan round 2 and round 1 postcard.
	v := run(a, gameMove{})
	if v.Chapter != "changan" || v.Round != 2 || v.Phase != "traveling" || v.Stars != 1 || v.Mine != "moon" || v.Other != "flower" {
		t.Fatalf("lossless backfill mismatch: %+v", v)
	}
	if len(v.Albums["changan"]) != 1 || v.Albums["changan"][0].Best != 2 || len(v.Albums["harbor"]) != 0 || len(v.Albums["chongqing"]) != 0 {
		t.Fatalf("backfilled albums mismatch: %+v", v.Albums)
	}

	// 4. Verify PostgreSQL CHECK constraints reject cross-chapter corruption.
	badSQLs := []struct {
		name string
		sql  string
		args []any
	}{
		{"cross-chapter game_events token", `INSERT INTO game_events (owner_id,partner_id,chapter,round_no,owner_light,partner_light,departed_at,returns_at,collected_at,stars) VALUES ($1,$2,'harbor',99,'moon','beacon',$3,$4,$5,0)`, []any{a.ID, b.ID, baseTime, baseTime.Add(time.Minute), baseTime.Add(2 * time.Minute)}},
		{"cross-chapter keepsake id", `INSERT INTO game_keepsakes (owner_id,partner_id,chapter,keepsake_id,found_by_role,found_round,found_at) VALUES ($1,$2,'changan','salt_bottle','owner',1,$3)`, []any{a.ID, b.ID, baseTime}},
		{"invalid echo route", `INSERT INTO game_echoes (owner_id,partner_id,echo_id,from_chapter,to_chapter,sent_by_role,sent_at) VALUES ($1,$2,'changan_to_harbor','changan','chongqing','owner',$3)`, []any{a.ID, b.ID, baseTime}},
		{"echo ack before sent", `INSERT INTO game_echoes (owner_id,partner_id,echo_id,from_chapter,to_chapter,sent_by_role,sent_at,acknowledged_at) VALUES ($1,$2,'changan_to_harbor','changan','harbor','owner',$3,$4)`, []any{a.ID, b.ID, baseTime, baseTime.Add(-time.Second)}},
	}
	for _, tc := range badSQLs {
		if _, err := setup.Exec(ctx, tc.sql, tc.args...); err == nil {
			t.Fatalf("expected CHECK failure for %s, got nil", tc.name)
		}
	}

	// 5. Finish Changan round 2, claim keepsake, send changan_to_harbor echo.
	now = baseTime.Add(90 * time.Second)
	v = run(b, gameMove{Round: 2, Chapter: "changan", Action: "collect"})
	if v.Round != 3 || v.Chapter != "changan" || len(v.Albums["changan"]) != 2 {
		t.Fatalf("changan round 2 collect mismatch: %+v", v)
	}
	run(a, gameMove{Round: 3, Chapter: "changan", Action: "keepsake", Keepsake: "ink_bell"})
	run(b, gameMove{Round: 3, Chapter: "changan", Action: "send_echo", Echo: "changan_to_harbor"})

	// 6. Switch to harbor, verify legacy omitted-chapter client gets 409, resonate, complete harbor round 3.
	run(a, gameMove{Round: 3, Chapter: "harbor", Action: "chapter"})
	var conflict *httperr.AppError
	if _, err := request(a, gameMove{Round: 3, Action: "light", Light: "moon"}); !errors.As(err, &conflict) || conflict.Status != http.StatusConflict {
		t.Fatalf("legacy client in harbor should 409, got %v", err)
	}
	// Cross-chapter milestone keepsake tide_shell blocked before harbor postcard.
	if _, err := request(a, gameMove{Round: 3, Chapter: "harbor", Action: "keepsake", Keepsake: "tide_shell"}); !errors.As(err, &conflict) || conflict.Status != http.StatusConflict {
		t.Fatalf("tide_shell should be locked before harbor postcard, got %v", err)
	}
	run(b, gameMove{Round: 3, Chapter: "harbor", Action: "resonate", Echo: "changan_to_harbor"})
	run(a, gameMove{Round: 3, Chapter: "harbor", Action: "light", Light: "beacon"})
	run(b, gameMove{Round: 3, Chapter: "harbor", Action: "light", Light: "sail"})
	now = now.Add(90 * time.Second)
	v = run(a, gameMove{Round: 3, Chapter: "harbor", Action: "collect"})
	if v.Round != 4 || v.Chapter != "harbor" || len(v.Albums["harbor"]) != 1 || len(v.Albums["changan"]) != 2 {
		t.Fatalf("harbor collect mismatch: %+v", v)
	}
	run(b, gameMove{Round: 4, Chapter: "harbor", Action: "keepsake", Keepsake: "tide_shell"})
	run(a, gameMove{Round: 4, Chapter: "harbor", Action: "send_echo", Echo: "harbor_to_chongqing"})

	// 7. Switch to chongqing, complete round 4, claim keepsake, send chongqing_to_changan, verify persistence via fresh pool.
	run(b, gameMove{Round: 4, Chapter: "chongqing", Action: "chapter"})
	run(a, gameMove{Round: 4, Chapter: "chongqing", Action: "resonate", Echo: "harbor_to_chongqing"})
	run(a, gameMove{Round: 4, Chapter: "chongqing", Action: "light", Light: "tram"})
	run(b, gameMove{Round: 4, Chapter: "chongqing", Action: "light", Light: "bridge"})
	now = now.Add(90 * time.Second)
	run(b, gameMove{Round: 4, Chapter: "chongqing", Action: "collect"})
	run(a, gameMove{Round: 5, Chapter: "chongqing", Action: "keepsake", Keepsake: "rain_charm"})
	run(b, gameMove{Round: 5, Chapter: "chongqing", Action: "send_echo", Echo: "chongqing_to_changan"})

	final := run(a, gameMove{})
	if final.Chapter != "chongqing" || final.Round != 5 || len(final.Albums["changan"]) != 2 || len(final.Albums["harbor"]) != 1 || len(final.Albums["chongqing"]) != 1 || len(final.Keepsakes) != 3 || len(final.Echoes) != 3 {
		t.Fatalf("final multi-chapter state mismatch: %+v", final)
	}

	// Verify 000003 down migration refuses to corrupt non-changan data.
	rbTx2, err := setup.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := rbTx2.Exec(ctx, downSQL); err == nil {
		_ = rbTx2.Rollback(ctx)
		t.Fatal("expected 000003 down migration to fail when harbor/chongqing rows exist")
	}
	_ = rbTx2.Rollback(ctx)
}
