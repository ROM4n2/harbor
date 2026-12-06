package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"harbor/server/internal/auth"
	"harbor/server/internal/db"
	"harbor/server/internal/httperr"
	"harbor/server/internal/media"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const (
	maxPatchBodyBytes    int64 = 1 << 20 // 1 MiB
	maxArtworkListLimit        = 500
	maxArtworkTitleRunes       = 200
	maxArtworkDescRunes        = 4000
	maxArtworkCatRunes         = 64
	maxArtworkTagsCount        = 20
	maxArtworkTagRunes         = 48
)

type artworkResponse struct {
	ID          string    `json:"id"`
	AuthorID    string    `json:"author_id,omitempty"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Category    string    `json:"category"`
	Year        int32     `json:"year"`
	Visibility  string    `json:"visibility"`
	Tags        []string  `json:"tags"`
	CoverURL    string    `json:"cover_url"`
	ThumbURL    string    `json:"thumb_url"`
	SortOrder   int32     `json:"sort_order"`
	Width       int32     `json:"width"`
	Height      int32     `json:"height"`
	SizeBytes   int64     `json:"size_bytes"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

type updateArtworkRequest struct {
	Title       *string   `json:"title"`
	Description *string   `json:"description"`
	Category    *string   `json:"category"`
	Year        *int32    `json:"year"`
	Visibility  *string   `json:"visibility"`
	Tags        *[]string `json:"tags"`
	SortOrder   *int32    `json:"sort_order"`
}

func parseArtworkPagination(c *gin.Context) (int, int, bool, error) {
	hasLimit := false
	limit := 0
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > maxArtworkListLimit {
			return 0, 0, false, httperr.BadRequest("invalid_limit", "limit must be between 1 and 500", err)
		}
		limit = n
		hasLimit = true
	}
	offset := 0
	if raw := strings.TrimSpace(c.Query("offset")); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 0 {
			return 0, 0, false, httperr.BadRequest("invalid_offset", "offset must be >= 0", err)
		}
		offset = n
	}
	return limit, offset, hasLimit, nil
}

func sliceArtworks(rows []db.Artwork, limit, offset int, hasLimit bool) []db.Artwork {
	if offset >= len(rows) {
		return nil
	}
	sliced := rows[offset:]
	if hasLimit && limit < len(sliced) {
		sliced = sliced[:limit]
	}
	return sliced
}

func validateArtworkFields(title, description, category string, tags []string) error {
	titleRunes := utf8.RuneCountInString(title)
	if titleRunes == 0 {
		return httperr.BadRequest("missing_title", "title is required", nil)
	}
	if titleRunes > maxArtworkTitleRunes {
		return httperr.BadRequest("invalid_title", "title must be at most 200 characters", nil)
	}
	if utf8.RuneCountInString(description) > maxArtworkDescRunes {
		return httperr.BadRequest("invalid_description", "description must be at most 4000 characters", nil)
	}
	if utf8.RuneCountInString(category) > maxArtworkCatRunes {
		return httperr.BadRequest("invalid_category", "category must be at most 64 characters", nil)
	}
	if len(tags) > maxArtworkTagsCount {
		return httperr.BadRequest("invalid_tags", "at most 20 tags are allowed", nil)
	}
	for _, tag := range tags {
		if utf8.RuneCountInString(tag) > maxArtworkTagRunes {
			return httperr.BadRequest("invalid_tags", "each tag must be at most 48 characters", nil)
		}
	}
	return nil
}

func listPublicArtworksHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		limit, offset, hasLimit, pageErr := parseArtworkPagination(c)
		if pageErr != nil {
			httperr.WriteError(c, deps.Logger, pageErr)
			return
		}
		ctx := c.Request.Context()
		total, err := deps.Querier.CountPublicArtworks(ctx)
		if err != nil {
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}
		rows, err := deps.Querier.ListPublicArtworks(ctx)
		if err != nil {
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}
		rows = sliceArtworks(rows, limit, offset, hasLimit)
		items, err := hydrateArtworks(ctx, deps.Querier, rows, false)
		if err != nil {
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}
		c.JSON(http.StatusOK, gin.H{"items": items, "total": total})
	}
}

func listAllArtworksHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		vis := strings.TrimSpace(c.Query("visibility"))
		if vis != "" && vis != "public" && vis != "private" {
			httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_visibility", "visibility filter must be public or private", nil))
			return
		}
		limit, offset, hasLimit, pageErr := parseArtworkPagination(c)
		if pageErr != nil {
			httperr.WriteError(c, deps.Logger, pageErr)
			return
		}
		ctx := c.Request.Context()
		counts, err := deps.Querier.CountArtworksByVisibility(ctx)
		if err != nil {
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}
		rows, err := deps.Querier.ListAllArtworks(ctx, vis)
		if err != nil {
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}
		rows = sliceArtworks(rows, limit, offset, hasLimit)
		items, err := hydrateArtworks(ctx, deps.Querier, rows, true)
		if err != nil {
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}
		c.JSON(http.StatusOK, gin.H{
			"items": items,
			"counts": gin.H{
				"public":  counts.PublicCount,
				"private": counts.PrivateCount,
				"total":   counts.TotalCount,
			},
		})
	}
}

func createArtworkHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		sess, ok := auth.CurrentSession(c)
		if !ok {
			httperr.WriteError(c, deps.Logger, httperr.Unauthorized("authentication required", nil))
			return
		}

		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, deps.Config.MaxUploadBytes+(1<<20))
		if err := c.Request.ParseMultipartForm(4 << 20); err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				httperr.WriteError(c, deps.Logger, httperr.PayloadTooLarge("upload payload exceeds size limit", err))
				return
			}
			httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_multipart", "invalid multipart upload payload", err))
			return
		}
		defer func() {
			if c.Request.MultipartForm != nil {
				_ = c.Request.MultipartForm.RemoveAll()
			}
		}()

		title := strings.TrimSpace(c.PostForm("title"))
		tags := parseFormTags(c.PostForm("tags"))
		description := strings.TrimSpace(c.PostForm("description"))
		category := strings.TrimSpace(c.PostForm("category"))
		if err := validateArtworkFields(title, description, category, tags); err != nil {
			httperr.WriteError(c, deps.Logger, err)
			return
		}
		visibility := strings.TrimSpace(c.PostForm("visibility"))
		if visibility == "" {
			visibility = "private"
		}
		if visibility != "public" && visibility != "private" {
			httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_visibility", "visibility must be public or private", nil))
			return
		}

		year := int32(time.Now().UTC().Year())
		if rawYear := strings.TrimSpace(c.PostForm("year")); rawYear != "" {
			parsedYear, err := strconv.Atoi(rawYear)
			if err != nil || parsedYear < 1900 || parsedYear > 2100 {
				httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_year", "year must be between 1900 and 2100", err))
				return
			}
			year = int32(parsedYear)
		}

		var sortOrder int32
		if rawSort := strings.TrimSpace(c.PostForm("sort_order")); rawSort != "" {
			parsedSort, err := strconv.ParseInt(rawSort, 10, 32)
			if err != nil {
				httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_sort_order", "sort_order must be a 32-bit integer", err))
				return
			}
			sortOrder = int32(parsedSort)
		}

		file, _, err := c.Request.FormFile("file")
		if err != nil {
			httperr.WriteError(c, deps.Logger, httperr.BadRequest("missing_file", "image file is required", err))
			return
		}
		defer func() { _ = file.Close() }()

		ctx := c.Request.Context()
		processed, err := deps.Processor.Process(ctx, file, deps.Config.MaxUploadBytes)
		if err != nil {
			httperr.WriteError(c, deps.Logger, err)
			return
		}

		artworkID := uuid.New()
		assetID := uuid.New()
		saved, err := deps.Store.Save(ctx, visibility, assetID.String(), processed.FullBytes, processed.ThumbBytes)
		if err != nil {
			httperr.WriteError(c, deps.Logger, httperr.ServiceUnavailable("media_store_error", "failed to persist uploaded media", err))
			return
		}

		var createdArtwork db.Artwork
		var createdAsset db.MediaAsset
		txErr := deps.TxRunner.WithTx(ctx, func(q db.Querier) error {
			var err error
			createdArtwork, err = q.CreateArtwork(ctx, db.CreateArtworkParams{
				ID:             artworkID,
				AuthorID:       sess.UserID,
				Title:          title,
				Description:    description,
				Category:       category,
				Year:           year,
				Visibility:     visibility,
				Tags:           tags,
				CoverObjectKey: saved.FullKey,
				SortOrder:      sortOrder,
			})
			if err != nil {
				return err
			}
			createdAsset, err = q.CreateMediaAsset(ctx, db.CreateMediaAssetParams{
				ID:         assetID,
				ArtworkID:  artworkID,
				ObjectKey:  saved.FullKey,
				ThumbKey:   saved.ThumbKey,
				MimeType:   processed.MimeType,
				SizeBytes:  int64(len(processed.FullBytes)),
				Width:      int32(processed.Width),
				Height:     int32(processed.Height),
				Sha256:     processed.SHA256,
				Visibility: visibility,
			})
			return err
		})
		if txErr != nil {
			cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
			defer cancel()
			if delErr := deps.Store.Delete(cleanupCtx, saved.FullKey, saved.ThumbKey); delErr != nil {
				deps.Logger.Error("failed to clean up media after DB error", "error", delErr)
			}
			httperr.WriteError(c, deps.Logger, classifyDBError(txErr))
			return
		}

		recordAuditBestEffort(c, deps, auth.AuditEntry{
			ActorID:    uuid.NullUUID{UUID: sess.UserID, Valid: true},
			Action:     "artwork.create",
			TargetType: "artwork",
			TargetID:   createdArtwork.ID.String(),
			IPHash:     auth.HashIP(clientIP(c, deps.Config.TrustedProxies), deps.IPHashSalt),
			Result:     "ok",
			Detail:     map[string]any{"visibility": visibility, "title": title},
		})

		c.JSON(http.StatusCreated, gin.H{"item": toArtworkResponse(createdArtwork, &createdAsset, true)})
	}
}

func updateArtworkHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		sess, ok := auth.CurrentSession(c)
		if !ok {
			httperr.WriteError(c, deps.Logger, httperr.Unauthorized("authentication required", nil))
			return
		}
		id, err := uuid.Parse(c.Param("id"))
		if err != nil {
			httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_id", "invalid artwork id", err))
			return
		}

		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxPatchBodyBytes)
		var req updateArtworkRequest
		if err := c.ShouldBindJSON(&req); err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				httperr.WriteError(c, deps.Logger, httperr.PayloadTooLarge("update payload exceeds size limit", err))
				return
			}
			httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_json", "invalid update payload", err))
			return
		}

		ctx := c.Request.Context()
		var updatedArtwork db.Artwork
		var updatedAsset db.MediaAsset
		var existingAuthorID uuid.UUID
		var movedOnDisk bool
		var fromVis string
		var toVis string
		var moved media.SavedMedia
		var visChanged bool

		txErr := deps.TxRunner.WithArtworkTx(ctx, id, func(q db.Querier) error {
			existing, err := q.GetArtworkByID(ctx, id)
			if err != nil {
				if isNoRows(err) {
					return httperr.NotFound("artwork not found", err)
				}
				return err
			}
			existingAuthorID = existing.AuthorID
			asset, err := q.GetMediaAssetByArtworkID(ctx, id)
			if err != nil {
				if isNoRows(err) {
					return httperr.NotFound("artwork media asset not found", err)
				}
				return err
			}

			nextTitle, nextDesc, nextCat, nextYear, nextVis, nextTags, nextSort, valErr := applyArtworkPatch(existing, req)
			if valErr != nil {
				return valErr
			}

			fromVis = existing.Visibility
			toVis = nextVis
			visChanged = nextVis != existing.Visibility
			moved = media.SavedMedia{FullKey: asset.ObjectKey, ThumbKey: asset.ThumbKey}
			if visChanged {
				moved, err = deps.Store.MoveVisibility(ctx, existing.Visibility, nextVis, asset.ObjectKey, asset.ThumbKey)
				if err != nil {
					return httperr.ServiceUnavailable("media_move_failed", "failed to update media visibility", err)
				}
				movedOnDisk = true
			}

			updatedArtwork, err = q.UpdateArtwork(ctx, db.UpdateArtworkParams{
				ID:             id,
				Title:          nextTitle,
				Description:    nextDesc,
				Category:       nextCat,
				Year:           nextYear,
				Visibility:     nextVis,
				Tags:           nextTags,
				CoverObjectKey: moved.FullKey,
				SortOrder:      nextSort,
			})
			if err != nil {
				return err
			}
			updatedAsset, err = q.UpdateMediaAssetVisibility(ctx, db.UpdateMediaAssetVisibilityParams{
				ID:         asset.ID,
				Visibility: nextVis,
				ObjectKey:  moved.FullKey,
				ThumbKey:   moved.ThumbKey,
			})
			return err
		})
		if txErr != nil {
			if movedOnDisk {
				rbCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
				defer cancel()
				if _, rbErr := deps.Store.MoveVisibility(rbCtx, toVis, fromVis, moved.FullKey, moved.ThumbKey); rbErr != nil {
					deps.Logger.Error("failed to roll back media visibility move", "error", rbErr)
				}
			}
			if isNoRows(txErr) {
				httperr.WriteError(c, deps.Logger, httperr.NotFound("artwork not found", txErr))
				return
			}
			httperr.WriteError(c, deps.Logger, classifyDBError(txErr))
			return
		}

		recordAuditBestEffort(c, deps, auth.AuditEntry{
			ActorID:    uuid.NullUUID{UUID: sess.UserID, Valid: true},
			Action:     "artwork.update",
			TargetType: "artwork",
			TargetID:   updatedArtwork.ID.String(),
			IPHash:     auth.HashIP(clientIP(c, deps.Config.TrustedProxies), deps.IPHashSalt),
			Result:     "ok",
			Detail: map[string]any{
				"visibility":         toVis,
				"visibility_changed": visChanged,
				"author_id":          existingAuthorID.String(),
			},
		})

		c.JSON(http.StatusOK, gin.H{"item": toArtworkResponse(updatedArtwork, &updatedAsset, true)})
	}
}

func applyArtworkPatch(existing db.Artwork, req updateArtworkRequest) (string, string, string, int32, string, []string, int32, error) {
	nextTitle := existing.Title
	if req.Title != nil {
		nextTitle = strings.TrimSpace(*req.Title)
	}
	nextDesc := existing.Description
	if req.Description != nil {
		nextDesc = strings.TrimSpace(*req.Description)
	}
	nextCat := existing.Category
	if req.Category != nil {
		nextCat = strings.TrimSpace(*req.Category)
	}
	nextYear := existing.Year
	if req.Year != nil {
		if *req.Year < 1900 || *req.Year > 2100 {
			return "", "", "", 0, "", nil, 0, httperr.BadRequest("invalid_year", "year must be between 1900 and 2100", nil)
		}
		nextYear = *req.Year
	}
	nextVis := existing.Visibility
	if req.Visibility != nil {
		nextVis = strings.TrimSpace(*req.Visibility)
		if nextVis != "public" && nextVis != "private" {
			return "", "", "", 0, "", nil, 0, httperr.BadRequest("invalid_visibility", "visibility must be public or private", nil)
		}
	}
	nextTags := existing.Tags
	if req.Tags != nil {
		nextTags = cleanTags(*req.Tags)
	}
	if err := validateArtworkFields(nextTitle, nextDesc, nextCat, nextTags); err != nil {
		return "", "", "", 0, "", nil, 0, err
	}
	nextSort := existing.SortOrder
	if req.SortOrder != nil {
		nextSort = *req.SortOrder
	}
	return nextTitle, nextDesc, nextCat, nextYear, nextVis, nextTags, nextSort, nil
}

func deleteArtworkHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		sess, ok := auth.CurrentSession(c)
		if !ok {
			httperr.WriteError(c, deps.Logger, httperr.Unauthorized("authentication required", nil))
			return
		}
		id, err := uuid.Parse(c.Param("id"))
		if err != nil {
			httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_id", "invalid artwork id", err))
			return
		}

		ctx := c.Request.Context()
		var asset db.MediaAsset
		var hasAsset bool
		var existingAuthorID uuid.UUID
		txErr := deps.TxRunner.WithArtworkTx(ctx, id, func(q db.Querier) error {
			existing, err := q.GetArtworkByID(ctx, id)
			if err != nil {
				if isNoRows(err) {
					return httperr.NotFound("artwork not found", err)
				}
				return err
			}
			existingAuthorID = existing.AuthorID
			asset, err = q.GetMediaAssetByArtworkID(ctx, id)
			if err == nil {
				hasAsset = true
			} else if !isNoRows(err) {
				return err
			}
			_, err = q.DeleteArtwork(ctx, id)
			return err
		})
		if txErr != nil {
			if isNoRows(txErr) {
				httperr.WriteError(c, deps.Logger, httperr.NotFound("artwork not found", txErr))
				return
			}
			httperr.WriteError(c, deps.Logger, classifyDBError(txErr))
			return
		}

		if hasAsset {
			delCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
			defer cancel()
			if delErr := deps.Store.Delete(delCtx, asset.ObjectKey, asset.ThumbKey); delErr != nil {
				deps.Logger.Warn("failed to delete media files after artwork deletion", "artwork_id", id.String(), "error", delErr)
			}
		}

		recordAuditBestEffort(c, deps, auth.AuditEntry{
			ActorID:    uuid.NullUUID{UUID: sess.UserID, Valid: true},
			Action:     "artwork.delete",
			TargetType: "artwork",
			TargetID:   id.String(),
			IPHash:     auth.HashIP(clientIP(c, deps.Config.TrustedProxies), deps.IPHashSalt),
			Result:     "ok",
			Detail: map[string]any{
				"author_id": existingAuthorID.String(),
			},
		})

		c.JSON(http.StatusOK, gin.H{"deleted_id": id.String()})
	}
}

func hydrateArtworks(ctx context.Context, q db.Querier, rows []db.Artwork, includeAuthor bool) ([]artworkResponse, error) {
	if len(rows) == 0 {
		return []artworkResponse{}, nil
	}
	ids := make([]uuid.UUID, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	assets, err := q.ListMediaAssetsByArtworkIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	byArtwork := make(map[uuid.UUID]db.MediaAsset, len(assets))
	for _, a := range assets {
		if _, exists := byArtwork[a.ArtworkID]; !exists {
			byArtwork[a.ArtworkID] = a
		}
	}

	out := make([]artworkResponse, 0, len(rows))
	for _, r := range rows {
		var assetPtr *db.MediaAsset
		if a, ok := byArtwork[r.ID]; ok {
			copyA := a
			assetPtr = &copyA
		}
		out = append(out, toArtworkResponse(r, assetPtr, includeAuthor))
	}
	return out, nil
}

func toArtworkResponse(a db.Artwork, asset *db.MediaAsset, includeAuthor bool) artworkResponse {
	tags := a.Tags
	if tags == nil {
		tags = []string{}
	}
	coverURL := "/media/" + strings.TrimPrefix(a.CoverObjectKey, "/")
	thumbURL := coverURL
	var width, height int32
	var sizeBytes int64
	if asset != nil {
		width = asset.Width
		height = asset.Height
		sizeBytes = asset.SizeBytes
		if a.Visibility == "private" {
			coverURL = "/api/v1/media/" + asset.ID.String()
			thumbURL = "/api/v1/media/" + asset.ID.String() + "?variant=thumb"
		} else {
			coverURL = "/media/" + strings.TrimPrefix(asset.ObjectKey, "/")
			thumbURL = "/media/" + strings.TrimPrefix(asset.ThumbKey, "/")
		}
	}

	authorID := ""
	if includeAuthor && a.AuthorID != uuid.Nil {
		authorID = a.AuthorID.String()
	}

	return artworkResponse{
		ID:          a.ID.String(),
		AuthorID:    authorID,
		Title:       a.Title,
		Description: a.Description,
		Category:    a.Category,
		Year:        a.Year,
		Visibility:  a.Visibility,
		Tags:        tags,
		CoverURL:    coverURL,
		ThumbURL:    thumbURL,
		SortOrder:   a.SortOrder,
		Width:       width,
		Height:      height,
		SizeBytes:   sizeBytes,
		CreatedAt:   a.CreatedAt.Time,
		UpdatedAt:   a.UpdatedAt.Time,
	}
}

func parseFormTags(raw string) []string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return []string{}
	}
	if strings.HasPrefix(trimmed, "[") {
		var parsed []string
		if err := json.Unmarshal([]byte(trimmed), &parsed); err == nil {
			return cleanTags(parsed)
		}
	}
	return cleanTags(strings.Split(trimmed, ","))
}

func cleanTags(in []string) []string {
	out := make([]string, 0, len(in))
	seen := make(map[string]struct{}, len(in))
	for _, item := range in {
		tag := strings.TrimSpace(item)
		if tag == "" {
			continue
		}
		if _, exists := seen[tag]; exists {
			continue
		}
		seen[tag] = struct{}{}
		out = append(out, tag)
	}
	return out
}
