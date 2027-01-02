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

const maxGameStoriesBytes = 64 << 10

// albumCard mirrors db.AlbumByChapterRow with optional server-supplied private postcard copy.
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

func gamePrivateDir(mediaRoot, chapter string) (string, bool) {
	ch, ok := gameChapters[chapter]
	if !ok {
		return "", false
	}
	return filepath.Join(mediaRoot, filepath.FromSlash(ch.privateSubdir)), true
}

func loadGameStories(mediaRoot, chapter string, logger *slog.Logger) map[string]gameStoryEntry {
	if strings.TrimSpace(mediaRoot) == "" {
		return nil
	}
	dir, ok := gamePrivateDir(mediaRoot, chapter)
	if !ok {
		return nil
	}
	path := filepath.Join(dir, "stories.json")
	f, err := os.Open(path)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) && logger != nil {
			logger.Warn("failed to open private game stories", "chapter", chapter, "error", err)
		}
		return nil
	}
	defer func() { _ = f.Close() }()

	raw, err := io.ReadAll(io.LimitReader(f, maxGameStoriesBytes+1))
	if err != nil {
		if logger != nil {
			logger.Warn("failed to read private game stories", "chapter", chapter, "error", err)
		}
		return nil
	}
	if len(raw) > maxGameStoriesBytes {
		if logger != nil {
			logger.Warn("private game stories exceeds size limit", "chapter", chapter, "limit_bytes", maxGameStoriesBytes)
		}
		return nil
	}

	var stories map[string]gameStoryEntry
	if err := json.Unmarshal(raw, &stories); err != nil {
		if logger != nil {
			logger.Warn("failed to parse private game stories", "chapter", chapter, "error", err)
		}
		return nil
	}
	return stories
}

func enrichAlbumAll(rows []db.AlbumAllRow) map[string][]albumCard {
	albums := make(map[string][]albumCard, len(allChapters))
	for _, ch := range allChapters {
		albums[ch] = []albumCard{}
	}
	for _, r := range rows {
		if _, ok := albums[r.Chapter]; !ok {
			continue
		}
		albums[r.Chapter] = append(albums[r.Chapter], albumCard{
			FirstLight:  r.FirstLight,
			SecondLight: r.SecondLight,
			Copies:      r.Copies,
			Best:        r.Best,
			CollectedAt: r.CollectedAt,
		})
	}
	return albums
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
		serveGameAsset(c, deps, defaultChapter, c.Param("id"))
	}
}

func gameChapterAssetHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		serveGameAsset(c, deps, c.Param("id"), c.Param("asset"))
	}
}

func serveGameAsset(c *gin.Context, deps Deps, chapter, id string) {
	c.Header("Cache-Control", "private, no-store")
	sess, ok := auth.CurrentSession(c)
	if !ok {
		httperr.WriteError(c, deps.Logger, httperr.Unauthorized("authentication required", nil))
		return
	}
	ch, ok := gameChapters[chapter]
	if !ok {
		httperr.WriteError(c, deps.Logger, httperr.NotFound("game asset not found", nil))
		return
	}
	spec, exists := ch.assets[id]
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
		rows, err := q.AlbumByChapter(ctx, db.AlbumByChapterParams{
			OwnerID:   key.OwnerID,
			PartnerID: key.PartnerID,
			Chapter:   chapter,
		})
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
	dir, ok := gamePrivateDir(deps.Config.MediaRoot, chapter)
	if !ok {
		httperr.WriteError(c, deps.Logger, httperr.NotFound("game asset not found", nil))
		return
	}
	info, err := os.Stat(filepath.Join(dir, spec.filename))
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
	c.Header("X-Accel-Redirect", ch.privateURLPrefix+spec.filename)
	c.Status(http.StatusOK)
}
