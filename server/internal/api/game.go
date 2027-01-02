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
	Round    int64  `json:"round"`
	Chapter  string `json:"chapter"`
	Action   string `json:"action"`
	Light    string `json:"light"`
	Spot     string `json:"spot"`
	Step     *int16 `json:"step"`
	Keepsake string `json:"keepsake"`
	Echo     string `json:"echo"`
}

type gameKeepsakeView struct {
	Chapter     string    `json:"chapter"`
	ID          string    `json:"id"`
	FoundByRole string    `json:"found_by_role"`
	FoundRound  int64     `json:"found_round"`
	FoundAt     time.Time `json:"found_at"`
}

type gameEchoView struct {
	ID             string     `json:"id"`
	FromChapter    string     `json:"from_chapter"`
	ToChapter      string     `json:"to_chapter"`
	SentByRole     string     `json:"sent_by_role"`
	SentAt         time.Time  `json:"sent_at"`
	AcknowledgedAt *time.Time `json:"acknowledged_at,omitempty"`
}

type gameView struct {
	Chapter    string                 `json:"chapter"`
	Round      int64                  `json:"round"`
	ServerTime time.Time              `json:"serverTime"`
	Stars      int16                  `json:"stars"`
	Clue       string                 `json:"clue,omitempty"`
	Phase      string                 `json:"phase"`
	Mine       string                 `json:"mine"`
	Other      string                 `json:"other"`
	DepartedAt *time.Time             `json:"departedAt,omitempty"`
	ReturnsAt  *time.Time             `json:"returnsAt,omitempty"`
	Album      []albumCard            `json:"album"`
	Albums     map[string][]albumCard `json:"albums"`
	Keepsakes  []gameKeepsakeView     `json:"keepsakes"`
	Echoes     []gameEchoView         `json:"echoes"`
}

func (m gameMove) effectiveChapter() string {
	if m.Chapter == "" {
		return defaultChapter
	}
	return m.Chapter
}

func (m gameMove) valid() bool {
	if m.Round < 1 {
		return false
	}
	if m.Action == "chapter" {
		if m.Chapter == "" {
			return false
		}
		_, ok := gameChapters[m.Chapter]
		return ok && m.Light == "" && m.Spot == "" && m.Step == nil && m.Keepsake == "" && m.Echo == ""
	}
	ch, ok := gameChapters[m.effectiveChapter()]
	if !ok {
		return false
	}
	switch m.Action {
	case "light":
		return ch.hasToken(m.Light) && m.Spot == "" && m.Step == nil && m.Keepsake == "" && m.Echo == ""
	case "seek":
		return m.Light == "" && m.Keepsake == "" && m.Echo == "" && m.Step != nil && (*m.Step >= 0 && *m.Step <= 3) && ch.hasSpot(m.Spot)
	case "collect":
		return m.Light == "" && m.Spot == "" && m.Step == nil && m.Keepsake == "" && m.Echo == ""
	case "keepsake":
		_, ok := ch.keepsake(m.Keepsake)
		return ok && m.Light == "" && m.Spot == "" && m.Step == nil && m.Echo == ""
	case "send_echo", "resonate":
		_, ok := gameEchoes[m.Echo]
		return ok && m.Light == "" && m.Spot == "" && m.Step == nil && m.Keepsake == ""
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
		// Load private postcard copy outside the DB transaction for each chapter with cards.
		for _, ch := range allChapters {
			if len(view.Albums[ch]) == 0 {
				continue
			}
			applyGameStories(view.Albums[ch], loadGameStories(deps.Config.MediaRoot, ch, deps.Logger))
		}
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
		g = db.GameState{OwnerID: key.OwnerID, PartnerID: key.PartnerID, Chapter: defaultChapter, RoundNo: 1}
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
	v = gameView{
		Chapter:    g.Chapter,
		Stars:      g.Stars,
		Round:      g.RoundNo,
		ServerTime: now,
		Phase:      "ready",
		Mine:       g.OwnerLight,
		Other:      g.PartnerLight,
	}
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
	albumRows, err := q.AlbumAll(ctx, db.AlbumAllParams(key))
	if err != nil {
		return v, err
	}
	v.Albums = enrichAlbumAll(albumRows)
	v.Album = v.Albums[g.Chapter]
	if v.Album == nil {
		v.Album = []albumCard{}
	}

	kRows, err := q.ListKeepsakes(ctx, db.ListKeepsakesParams(key))
	if err != nil {
		return v, err
	}
	v.Keepsakes = make([]gameKeepsakeView, 0, len(kRows))
	for _, k := range kRows {
		v.Keepsakes = append(v.Keepsakes, gameKeepsakeView{
			Chapter:     k.Chapter,
			ID:          k.KeepsakeID,
			FoundByRole: k.FoundByRole,
			FoundRound:  k.FoundRound,
			FoundAt:     k.FoundAt.Time.UTC(),
		})
	}

	eRows, err := q.ListEchoes(ctx, db.ListEchoesParams(key))
	if err != nil {
		return v, err
	}
	v.Echoes = make([]gameEchoView, 0, len(eRows))
	for _, e := range eRows {
		ev := gameEchoView{
			ID:          e.EchoID,
			FromChapter: e.FromChapter,
			ToChapter:   e.ToChapter,
			SentByRole:  e.SentByRole,
			SentAt:      e.SentAt.Time.UTC(),
		}
		if e.AcknowledgedAt.Valid {
			ack := e.AcknowledgedAt.Time.UTC()
			ev.AcknowledgedAt = &ack
		}
		v.Echoes = append(v.Echoes, ev)
	}
	return v, nil
}

func riddle(g db.GameState) landmark {
	ch := gameChapters[g.Chapter]
	return ch.route[((g.RoundNo-1)%3+int64(g.Stars))%3]
}

func gameConflict(msg string) *httperr.AppError {
	return &httperr.AppError{
		Status:  http.StatusConflict,
		Code:    "game_changed",
		Class:   httperr.ClassPermanent,
		Message: msg,
	}
}

func advanceGame(ctx context.Context, q db.Querier, g *db.GameState, m gameMove, role string, now time.Time) error {
	conflict := gameConflict("refresh game before taking this action")
	if m.Round != g.RoundNo {
		return conflict
	}
	if m.Action == "chapter" {
		if g.OwnerLight != "" || g.PartnerLight != "" || g.ReturnsAt.Valid {
			return conflict
		}
		if g.Chapter == m.Chapter {
			return nil
		}
		g.Chapter = m.Chapter
		return nil
	}
	// Protect active Harbor/Chongqing rounds from legacy clients that omit chapter.
	if m.effectiveChapter() != g.Chapter {
		return conflict
	}
	switch m.Action {
	case "seek":
		if !g.ReturnsAt.Valid || !now.Before(g.ReturnsAt.Time) || g.Stars >= 3 || m.Step == nil || *m.Step != g.Stars {
			return conflict
		}
		if m.Spot != riddle(*g).spot {
			return &httperr.AppError{Status: http.StatusUnprocessableEntity, Code: "wrong_star", Class: httperr.ClassPermanent, Message: "try another landmark"}
		}
		g.Stars++
		return nil
	case "collect":
		if !g.ReturnsAt.Valid || now.Before(g.ReturnsAt.Time) {
			return conflict
		}
		err := q.SavePostcard(ctx, db.SavePostcardParams{
			OwnerID: g.OwnerID, PartnerID: g.PartnerID, Chapter: g.Chapter, RoundNo: g.RoundNo,
			OwnerLight: g.OwnerLight, PartnerLight: g.PartnerLight,
			DepartedAt: g.DepartedAt, ReturnsAt: g.ReturnsAt, CollectedAt: pgtype.Timestamptz{Time: now, Valid: true},
			Stars: g.Stars,
		})
		if err != nil {
			return err
		}
		*g = db.GameState{OwnerID: g.OwnerID, PartnerID: g.PartnerID, Chapter: g.Chapter, RoundNo: g.RoundNo + 1}
		return nil
	case "keepsake":
		spec, ok := gameChapters[g.Chapter].keepsake(m.Keepsake)
		if !ok {
			return httperr.BadRequest("invalid_move", "invalid keepsake for chapter", nil)
		}
		if spec.needsPostcard {
			cards, err := q.AlbumByChapter(ctx, db.AlbumByChapterParams{OwnerID: g.OwnerID, PartnerID: g.PartnerID, Chapter: g.Chapter})
			if err != nil {
				return err
			}
			if len(cards) == 0 {
				return gameConflict("collect a postcard in this chapter first")
			}
		}
		n, err := q.InsertKeepsake(ctx, db.InsertKeepsakeParams{
			OwnerID: g.OwnerID, PartnerID: g.PartnerID, Chapter: g.Chapter,
			KeepsakeID: m.Keepsake, FoundByRole: role, FoundRound: g.RoundNo,
			FoundAt: pgtype.Timestamptz{Time: now, Valid: true},
		})
		if err != nil {
			return err
		}
		if n == 0 {
			return gameConflict("keepsake already collected")
		}
		return nil
	case "send_echo":
		echo, ok := gameEchoes[m.Echo]
		if !ok || echo.fromChapter != g.Chapter {
			return conflict
		}
		cards, err := q.AlbumByChapter(ctx, db.AlbumByChapterParams{OwnerID: g.OwnerID, PartnerID: g.PartnerID, Chapter: g.Chapter})
		if err != nil {
			return err
		}
		if len(cards) == 0 {
			return gameConflict("collect a postcard in this chapter first")
		}
		keepsakes, err := q.ListKeepsakes(ctx, db.ListKeepsakesParams{OwnerID: g.OwnerID, PartnerID: g.PartnerID})
		if err != nil {
			return err
		}
		hasChapterKeepsake := false
		for _, k := range keepsakes {
			if k.Chapter == g.Chapter {
				hasChapterKeepsake = true
				break
			}
		}
		if !hasChapterKeepsake {
			return gameConflict("find a keepsake in this chapter first")
		}
		n, err := q.InsertEcho(ctx, db.InsertEchoParams{
			OwnerID: g.OwnerID, PartnerID: g.PartnerID, EchoID: echo.id,
			FromChapter: echo.fromChapter, ToChapter: echo.toChapter,
			SentByRole: role, SentAt: pgtype.Timestamptz{Time: now, Valid: true},
		})
		if err != nil {
			return err
		}
		if n == 0 {
			return gameConflict("echo already sent")
		}
		return nil
	case "resonate":
		echo, ok := gameEchoes[m.Echo]
		if !ok || echo.toChapter != g.Chapter {
			return conflict
		}
		n, err := q.AcknowledgeEcho(ctx, db.AcknowledgeEchoParams{
			OwnerID: g.OwnerID, PartnerID: g.PartnerID, EchoID: echo.id,
			AcknowledgedAt: pgtype.Timestamptz{Time: now, Valid: true},
		})
		if err != nil {
			return err
		}
		if n == 0 {
			return gameConflict("echo not ready to resonate")
		}
		return nil
	default:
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
}
