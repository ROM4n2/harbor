package api

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"harbor/server/internal/auth"
	"harbor/server/internal/db"
	"harbor/server/internal/httperr"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgtype"
)

const (
	gamePrivateSubdir     = "private/game/changan"
	maxGameStoriesBytes   = 64 << 10
	gamePrivateURLPrefix  = "/_private_media/game/changan/"
)

// albumCard mirrors db.AlbumRow with optional server-supplied private postcard copy.
type albumCard struct {
	FirstLight  string             `json:"first_light"`
	SecondLight string             `json:"second_light"`
	Copies      int64              `json:"copies"`
	Best        int16              `json:"best"`
	CollectedAt pgtype.Timestamptz `json:"collected_at"`
	Title       string             `json:"title,omitempty"`
	Body        string             `json:"body,omitempty"`
}

type gameStoryEntry struct {
	Title string `json:"title"`
	Body  string `json:"body"`
}

type gameAssetSpec struct {
	filename    string
	contentType string
	firstLight  string
	secondLight string
}

// Strict allowlist: never join user input directly into a filesystem path.
var gameAssets = map[string]gameAssetSpec{
	"travelers": {filename: "travelers.svg", contentType: "image/svg+xml"},
	"twins":     {filename: "twins.webp", contentType: "image/webp", firstLight: "moon", secondLight: "moon"},
	"carps":     {filename: "carps.webp", contentType: "image/webp", firstLight: "fish", secondLight: "fish"},
	"bloom":     {filename: "bloom.webp", contentType: "image/webp", firstLight: "flower", secondLight: "flower"},
	"gate":      {filename: "gate.webp", contentType: "image/webp", firstLight: "fish", secondLight: "moon"},
	"scent":     {filename: "scent.webp", contentType: "image/webp", firstLight: "flower", secondLight: "moon"},
	"tide":      {filename: "tide.webp", contentType: "image/webp", firstLight: "fish", secondLight: "flower"},
}

func gamePrivateDir(mediaRoot string) string {
	return filepath.Join(mediaRoot, filepath.FromSlash(gamePrivateSubdir))
}

func loadGameStories(mediaRoot string, logger *slog.Logger) map[string]gameStoryEntry {
	if strings.TrimSpace(mediaRoot) == "" {
		return nil
	}
	path := filepath.Join(gamePrivateDir(mediaRoot), "stories.json")
	f, err := os.Open(path)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) && logger != nil {
			logger.Warn("failed to open private game stories", "error", err)
		}
		return nil
	}
	defer func() { _ = f.Close() }()

	raw, err := io.ReadAll(io.LimitReader(f, maxGameStoriesBytes+1))
	if err != nil {
		if logger != nil {
			logger.Warn("failed to read private game stories", "error", err)
		}
		return nil
	}
	if len(raw) > maxGameStoriesBytes {
		if logger != nil {
			logger.Warn("private game stories exceeds size limit", "limit_bytes", maxGameStoriesBytes)
		}
		return nil
	}

	var stories map[string]gameStoryEntry
	if err := json.Unmarshal(raw, &stories); err != nil {
		if logger != nil {
			logger.Warn("failed to parse private game stories", "error", err)
		}
		return nil
	}
	return stories
}

func enrichAlbum(rows []db.AlbumRow, stories map[string]gameStoryEntry) []albumCard {
	cards := make([]albumCard, 0, len(rows))
	for _, r := range rows {
		card := albumCard{
			FirstLight:  r.FirstLight,
			SecondLight: r.SecondLight,
			Copies:      r.Copies,
			Best:        r.Best,
			CollectedAt: r.CollectedAt,
		}
		if stories != nil {
			if entry, ok := stories[r.FirstLight+":"+r.SecondLight]; ok {
				card.Title = entry.Title
				card.Body = entry.Body
			}
		}
		cards = append(cards, card)
	}
	return cards
}

func applyGameStories(cards []albumCard, stories map[string]gameStoryEntry) {
	if stories == nil {
		return
	}
	for i := range cards {
		if entry, ok := stories[cards[i].FirstLight+":"+cards[i].SecondLight]; ok {
			cards[i].Title = entry.Title
			cards[i].Body = entry.Body
		}
	}
}

func gameAssetHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "private, no-store")
		sess, ok := auth.CurrentSession(c)
		if !ok {
			httperr.WriteError(c, deps.Logger, httperr.Unauthorized("authentication required", nil))
			return
		}
		spec, exists := gameAssets[c.Param("id")]
		if !exists {
			httperr.WriteError(c, deps.Logger, httperr.NotFound("game asset not found", nil))
			return
		}

		ctx, cancel := context.WithTimeout(c.Request.Context(), 5*time.Second)
		defer cancel()

		err := deps.TxRunner.WithTx(ctx, func(q db.Querier) error {
			key, err := gamePair(ctx, q, deps.Sessions, sess)
			if err != nil {
				return err
			}
			if spec.firstLight == "" {
				return nil
			}
			rows, err := q.Album(ctx, db.AlbumParams(key))
			if err != nil {
				return err
			}
			for _, r := range rows {
				if r.FirstLight == spec.firstLight && r.SecondLight == spec.secondLight {
					return nil
				}
			}
			return httperr.Forbidden("postcard not unlocked", nil)
		})
		if err != nil {
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}

		if strings.TrimSpace(deps.Config.MediaRoot) == "" {
			httperr.WriteError(c, deps.Logger, httperr.NotFound("game asset not found", nil))
			return
		}
		info, err := os.Stat(filepath.Join(gamePrivateDir(deps.Config.MediaRoot), spec.filename))
		if err != nil || info.IsDir() {
			httperr.WriteError(c, deps.Logger, httperr.NotFound("game asset not found", nil))
			return
		}

		c.Header("Content-Type", spec.contentType)
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("Cache-Control", "private, no-store")
		if spec.contentType == "image/svg+xml" {
			c.Header("Content-Security-Policy", "default-src 'none'")
		}
		c.Header("X-Accel-Redirect", gamePrivateURLPrefix+spec.filename)
		c.Status(http.StatusOK)
	}
}
