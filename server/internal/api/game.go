package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"harbor/server/internal/auth"
	"harbor/server/internal/db"
	"harbor/server/internal/httperr"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

type gameMove struct {
	Round  int64  `json:"round"`
	Action string `json:"action"`
	Light  string `json:"light"`
	Spot   string `json:"spot"`
	Step   *int16 `json:"step"`
}

type gameView struct {
	Round      int64         `json:"round"`
	ServerTime time.Time     `json:"serverTime"`
	Stars      int16         `json:"stars"`
	Clue       string        `json:"clue,omitempty"`
	Phase      string        `json:"phase"`
	Mine       string        `json:"mine"`
	Other      string        `json:"other"`
	DepartedAt *time.Time  `json:"departedAt,omitempty"`
	ReturnsAt  *time.Time  `json:"returnsAt,omitempty"`
	Album      []albumCard `json:"album"`
}

func (m gameMove) valid() bool {
	if m.Round < 1 {
		return false
	}
	if m.Action == "seek" {
		return m.Light == "" && m.Step != nil && (*m.Step >= 0 && *m.Step <= 3) && (m.Spot == "tower" || m.Spot == "hall" || m.Spot == "moon")
	}
	if m.Spot != "" || m.Step != nil {
		return false
	}
	switch m.Action {
	case "light":
		return m.Light == "fish" || m.Light == "moon" || m.Light == "flower"
	case "collect":
		return m.Light == ""
	default:
		return false
	}
}

func gameHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		sess, ok := auth.CurrentSession(c)
		if !ok {
			httperr.WriteError(c, deps.Logger, httperr.Unauthorized("authentication required", nil))
			return
		}
		var move gameMove
		if c.Request.Method == http.MethodPost {
			d := json.NewDecoder(http.MaxBytesReader(c.Writer, c.Request.Body, 1024))
			d.DisallowUnknownFields()
			if d.Decode(&move) != nil || d.Decode(new(any)) != io.EOF || !move.valid() {
				httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_move", "invalid game action", nil))
				return
			}
		}
		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()
		var view gameView
		err := deps.TxRunner.WithTx(ctx, func(q db.Querier) error {
			var err error
			view, err = play(ctx, q, deps.Sessions, sess, move, time.Now)
			return err
		})
		if err != nil {
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}
		// Load private postcard copy outside the DB transaction.
		applyGameStories(view.Album, loadGameStories(deps.Config.MediaRoot, deps.Logger))
		c.JSON(http.StatusOK, view)
	}
}

// Never use a role alone as an archive key. Even an unexpired cookie must still
// refer to a current active member of the single unambiguous pair.
func gamePair(ctx context.Context, q db.Querier, store *auth.SessionStore, s auth.Session) (db.LockGameParams, error) {
	seats, err := q.GameSeats(ctx)
	if err != nil {
		return db.LockGameParams{}, err
	}
	if len(seats) != 2 || seats[0].Role != "owner" || seats[1].Role != "partner" {
		return db.LockGameParams{}, httperr.Forbidden("game requires one active pair", nil)
	}
	key := db.LockGameParams{OwnerID: seats[0].ID, PartnerID: seats[1].ID}
	if (s.Role == "owner" && key.OwnerID == s.UserID) || (s.Role == "partner" && key.PartnerID == s.UserID) {
		user, err := q.GetUserByID(ctx, s.UserID)
		if err != nil {
			return db.LockGameParams{}, err
		}
		if !store.MatchesCredentials(s, user) {
			return db.LockGameParams{}, httperr.Unauthorized("sign in again to play", nil)
		}
		return key, nil
	}
	return db.LockGameParams{}, httperr.Forbidden("not a member of this pair", nil)
}

func play(ctx context.Context, q db.Querier, store *auth.SessionStore, s auth.Session, m gameMove, clock func() time.Time) (gameView, error) {
	var v gameView
	key, err := gamePair(ctx, q, store, s)
	if err != nil {
		return v, err
	}
	if m.Action != "" {
		if err = q.StartGame(ctx, db.StartGameParams(key)); err != nil {
			return v, err
		}
	}
	g, err := q.LockGame(ctx, key)
	if errors.Is(err, pgx.ErrNoRows) && m.Action == "" {
		g = db.GameState{OwnerID: key.OwnerID, PartnerID: key.PartnerID, RoundNo: 1}
	} else if err != nil {
		return v, err
	}
	// Sample only after the row lock: the other player may just have started a trip.
	now := clock().UTC().Truncate(time.Microsecond)
	if m.Action != "" {
		if err = advanceGame(ctx, q, &g, m, s.Role, now); err != nil {
			return v, err
		}
		if err = q.UpdateGame(ctx, db.UpdateGameParams(g)); err != nil {
			return v, err
		}
	}
	v = gameView{Stars: g.Stars, Round: g.RoundNo, ServerTime: now, Phase: "ready", Mine: g.OwnerLight, Other: g.PartnerLight}
	if s.Role == "partner" {
		v.Mine, v.Other = v.Other, v.Mine
	}
	if g.ReturnsAt.Valid {
		start, end := g.DepartedAt.Time.UTC(), g.ReturnsAt.Time.UTC()
		v.DepartedAt, v.ReturnsAt = &start, &end
		v.Phase = "traveling"
		if !now.Before(*v.ReturnsAt) {
			v.Phase = "returned"
		} else if g.Stars < 3 {
			v.Clue = riddle(g).clue
		}
	} else if v.Mine != "" || v.Other != "" {
		v.Phase = "waiting"
	}
	rows, err := q.Album(ctx, db.AlbumParams(key))
	if err != nil {
		return v, err
	}
	v.Album = enrichAlbum(rows, nil)
	return v, nil
}

type landmark struct{ spot, clue string }

func riddle(g db.GameState) landmark {
	route := [...]landmark{
		{"tower", "七层叠起，藏一城暮色。"},
		{"hall", "飞檐向上挑，窗里灯火正好。"},
		{"moon", "不用火点，夜夜照长安。"},
	}
	return route[((g.RoundNo-1)%3+int64(g.Stars))%3]
}

func advanceGame(ctx context.Context, q db.Querier, g *db.GameState, m gameMove, role string, now time.Time) error {
	conflict := &httperr.AppError{Status: http.StatusConflict, Code: "game_changed", Class: httperr.ClassPermanent, Message: "refresh game before taking this action"}
	if m.Round != g.RoundNo {
		return conflict
	}
	if m.Action == "seek" {
		if !g.ReturnsAt.Valid || !now.Before(g.ReturnsAt.Time) || g.Stars >= 3 || m.Step == nil || *m.Step != g.Stars {
			return conflict
		}
		if m.Spot != riddle(*g).spot {
			return &httperr.AppError{Status: http.StatusUnprocessableEntity, Code: "wrong_star", Class: httperr.ClassPermanent, Message: "try another landmark"}
		}
		g.Stars++
		return nil
	}
	if m.Action == "collect" {
		if !g.ReturnsAt.Valid || now.Before(g.ReturnsAt.Time) {
			return conflict
		}
		err := q.SavePostcard(ctx, db.SavePostcardParams{
			Stars: g.Stars, OwnerID: g.OwnerID, PartnerID: g.PartnerID, RoundNo: g.RoundNo,
			OwnerLight: g.OwnerLight, PartnerLight: g.PartnerLight,
			DepartedAt: g.DepartedAt, ReturnsAt: g.ReturnsAt, CollectedAt: pgtype.Timestamptz{Time: now, Valid: true},
		})
		if err != nil {
			return err
		}
		*g = db.GameState{OwnerID: g.OwnerID, PartnerID: g.PartnerID, RoundNo: g.RoundNo + 1}
		return nil
	}
	choice := &g.OwnerLight
	if role == "partner" {
		choice = &g.PartnerLight
	}
	if *choice != "" {
		return conflict
	}
	*choice = m.Light
	if g.OwnerLight != "" && g.PartnerLight != "" {
		g.DepartedAt = pgtype.Timestamptz{Time: now, Valid: true}
		g.ReturnsAt = pgtype.Timestamptz{Time: now.Add(90 * time.Second), Valid: true}
	}
	return nil
}
