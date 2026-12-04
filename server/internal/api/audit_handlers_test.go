package api

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"harbor/server/internal/db"

	"github.com/gin-gonic/gin"
)

func TestAPI_AuditLogsMalformedDetailWarnsAndReturnsEmptyDetail(t *testing.T) {
	st := newTestStack(t)
	ctx := context.Background()
	for _, entry := range []struct {
		targetID string
		detail   string
	}{
		{"malformed", `{"broken":`},
		{"valid", `{"visibility":"public"}`},
	} {
		if _, err := st.repo.InsertAuditLog(ctx, db.InsertAuditLogParams{
			Action:     "auth.login",
			TargetType: "user",
			TargetID:   entry.targetID,
			Result:     "ok",
			DetailJson: []byte(entry.detail),
		}); err != nil {
			t.Fatal(err)
		}
	}

	var logOutput bytes.Buffer
	logger := slog.New(slog.NewJSONHandler(&logOutput, nil))
	router := gin.New()
	router.GET("/api/v1/audit-logs", listAuditLogsHandler(Deps{Logger: logger, Querier: st.repo}))

	w := httptest.NewRecorder()
	router.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/v1/audit-logs", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("got %d, want 200; body=%s", w.Code, w.Body.String())
	}

	var body struct {
		Items []struct {
			TargetID string         `json:"target_id"`
			Detail   map[string]any `json:"detail"`
		} `json:"items"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode audit response: %v", err)
	}
	if len(body.Items) != 2 {
		t.Fatalf("expected 2 audit items, got %d", len(body.Items))
	}
	for _, item := range body.Items {
		switch item.TargetID {
		case "malformed":
			if len(item.Detail) != 0 {
				t.Fatalf("expected empty detail for malformed JSON, got %v", item.Detail)
			}
		case "valid":
			if item.Detail["visibility"] != "public" {
				t.Fatalf("expected valid detail to parse, got %v", item.Detail)
			}
		default:
			t.Fatalf("unexpected audit target %q", item.TargetID)
		}
	}
	if !strings.Contains(logOutput.String(), "invalid audit detail JSON") {
		t.Fatalf("expected warn log for malformed detail, got %q", logOutput.String())
	}
}
