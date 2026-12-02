package api

import (
	"net/http"
	"strings"

	"harbor/server/internal/httperr"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func serveMediaHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, err := uuid.Parse(c.Param("id"))
		if err != nil {
			httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_id", "invalid media id", err))
			return
		}

		asset, err := deps.Querier.GetMediaAssetByID(c.Request.Context(), id)
		if err != nil {
			if isNoRows(err) {
				httperr.WriteError(c, deps.Logger, httperr.NotFound("media asset not found", err))
				return
			}
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}

		key := asset.ObjectKey
		if c.Query("variant") == "thumb" {
			key = asset.ThumbKey
		}

		c.Header("Content-Type", asset.MimeType)
		c.Header("X-Content-Type-Options", "nosniff")

		if asset.Visibility == "private" {
			rel := strings.TrimPrefix(key, "private/")
			c.Header("X-Accel-Redirect", "/_private_media/"+rel)
			c.Header("Cache-Control", "private, no-store")
			c.Status(http.StatusOK)
			return
		}

		c.Header("X-Accel-Redirect", "/media/"+strings.TrimPrefix(key, "/"))
		c.Header("Cache-Control", "public, max-age=3600")
		c.Status(http.StatusOK)
	}
}
