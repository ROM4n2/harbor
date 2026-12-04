package api

import (
	"encoding/json"
	"net/http"
	"strconv"
	"time"

	"harbor/server/internal/db"
	"harbor/server/internal/httperr"

	"github.com/gin-gonic/gin"
)

type auditLogItem struct {
	ID            int64          `json:"id"`
	ActorUsername string         `json:"actor_username"`
	Action        string         `json:"action"`
	TargetType    string         `json:"target_type"`
	TargetID      string         `json:"target_id"`
	IPHash        string         `json:"ip_hash"`
	Result        string         `json:"result"`
	Detail        map[string]any `json:"detail"`
	CreatedAt     time.Time      `json:"created_at"`
}

func listAuditLogsHandler(deps Deps) gin.HandlerFunc {
	return func(c *gin.Context) {
		limit := int32(50)
		if raw := c.Query("limit"); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil || n <= 0 || n > 200 {
				httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_limit", "limit must be between 1 and 200", err))
				return
			}
			limit = int32(n)
		}

		offset := int32(0)
		if raw := c.Query("offset"); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil || n < 0 {
				httperr.WriteError(c, deps.Logger, httperr.BadRequest("invalid_offset", "offset must be >= 0", err))
				return
			}
			offset = int32(n)
		}

		ctx := c.Request.Context()
		total, err := deps.Querier.CountAuditLogs(ctx)
		if err != nil {
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}
		rows, err := deps.Querier.ListAuditLogs(ctx, db.ListAuditLogsParams{
			Limit:  limit,
			Offset: offset,
		})
		if err != nil {
			httperr.WriteError(c, deps.Logger, classifyDBError(err))
			return
		}

		items := make([]auditLogItem, 0, len(rows))
		for _, r := range rows {
			detail := map[string]any{}
			if len(r.DetailJson) > 0 {
				if err := json.Unmarshal(r.DetailJson, &detail); err != nil {
					if deps.Logger != nil {
						deps.Logger.Warn("invalid audit detail JSON", "error", err, "audit_id", r.ID)
					}
					detail = map[string]any{}
				}
			}
			items = append(items, auditLogItem{
				ID:            r.ID,
				ActorUsername: r.ActorUsername,
				Action:        r.Action,
				TargetType:    r.TargetType,
				TargetID:      r.TargetID,
				IPHash:        r.IpHash,
				Result:        r.Result,
				Detail:        detail,
				CreatedAt:     r.CreatedAt.Time,
			})
		}

		c.JSON(http.StatusOK, gin.H{
			"items":  items,
			"total":  total,
			"limit":  limit,
			"offset": offset,
		})
	}
}
