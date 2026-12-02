package api

import (
	"net/http"

	"harbor/server/internal/media"

	"github.com/gin-gonic/gin"
)

func metaLimitsHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{
			"max_upload_bytes":    deps.Config.MaxUploadBytes,
			"allowed_mime_types":  []string{"image/png", "image/jpeg", "image/webp"},
			"allowed_extensions":  []string{".png", ".jpg", ".jpeg", ".webp"},
			"thumb_max_dimension": media.ThumbMaxDimension,
		})
	}
}
