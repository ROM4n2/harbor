package mcp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	defaultMaxBackupAgeHours = 26.0
	maxBackupAgeHoursLimit   = 720.0
	defaultAuditLimit        = 20
	maxAuditLimit            = 100
	defaultLogLines          = 50
	maxLogLines              = 200
	maxTailReadBytes         = 256 * 1024 // 256 KiB tail window
	probeHTTPTimeout         = 3 * time.Second
)

var allowedAuditActions = map[string]struct{}{
	"auth.login":      {},
	"auth.logout":     {},
	"auth.logout_all": {},
	"artwork.create":  {},
	"artwork.update":  {},
	"artwork.delete":  {},
}

var sensitiveDetailKeys = map[string]struct{}{
	"password":      {},
	"password_hash": {},
	"secret":        {},
	"token":         {},
	"access_token":  {},
	"refresh_token": {},
	"cookie":        {},
	"set-cookie":    {},
	"authorization": {},
	"session_id":    {},
	"private_key":   {},
}

var (
	reAuthHeader   = regexp.MustCompile(`(?i)(\bauthorization\s*[:=]\s*)(?:"[^"]*"|'[^']*'|(?:bearer|basic|digest)\s+[^\s",;]+|[^\s",;]+)`)
	reCookieQuoted = regexp.MustCompile(`(?i)(\b(?:set-)?cookie\s*[:=]\s*)(?:"[^"]*"|'[^']*')`)
	reCookieColon  = regexp.MustCompile(`(?i)(\b(?:set-)?cookie\s*:\s*)[^,\r\n"]+`)
	reCookieEqual  = regexp.MustCompile(`(?i)(\b(?:set-)?cookie\s*=\s*)[^\s",]+`)
	reBearerToken  = regexp.MustCompile(`(?i)\bbearer\s+[A-Za-z0-9._~+/=-]{8,}`)
	reIPv4Cand     = regexp.MustCompile(`\b(?:\d{1,3}\.){3}\d{1,3}\b`)
	reIPv6Cand     = regexp.MustCompile(`\[?[0-9a-fA-F:]{2,39}\]?`)
	reSeverity     = regexp.MustCompile(`\[(emerg|alert|crit|error|warn|notice|info)\]`)
)

// PGReadOnlyDB executes the closed read-only SQL queries via pgxpool.
type PGReadOnlyDB struct {
	pool *pgxpool.Pool
}

// NewPGReadOnlyDB wraps an existing pgxpool.Pool (connected as harbor_ro).
func NewPGReadOnlyDB(pool *pgxpool.Pool) *PGReadOnlyDB {
	return &PGReadOnlyDB{pool: pool}
}

// Ping runs a lightweight SELECT 1 health probe against PostgreSQL.
func (p *PGReadOnlyDB) Ping(ctx context.Context) error {
	if p == nil || p.pool == nil {
		return RetryableError("pg_unavailable", "postgres pool is not initialized", nil)
	}
	var one int
	if err := p.pool.QueryRow(ctx, `SELECT 1`).Scan(&one); err != nil {
		return classifyPGError("postgres ping failed", err)
	}
	return nil
}

// GetArtworkStats queries artwork visibility/category counts, media byte totals,
// and active users via the redacted harbor_ro_users view.
func (p *PGReadOnlyDB) GetArtworkStats(ctx context.Context) (ArtworkStats, error) {
	if p == nil || p.pool == nil {
		return ArtworkStats{}, RetryableError("pg_unavailable", "postgres pool is not initialized", nil)
	}
	stats := ArtworkStats{
		ByVisibility: map[string]int64{},
		ByCategory:   map[string]int64{},
	}

	visRows, err := p.pool.Query(ctx, `
		SELECT visibility, COUNT(*)::bigint
		FROM public.artworks
		GROUP BY visibility
		ORDER BY visibility
	`)
	if err != nil {
		return ArtworkStats{}, classifyPGError("query artwork counts by visibility", err)
	}
	defer visRows.Close()
	for visRows.Next() {
		var vis string
		var cnt int64
		if err := visRows.Scan(&vis, &cnt); err != nil {
			return ArtworkStats{}, classifyPGError("scan visibility stats", err)
		}
		stats.ByVisibility[vis] = cnt
		stats.TotalArtworks += cnt
	}
	if err := visRows.Err(); err != nil {
		return ArtworkStats{}, classifyPGError("iterate visibility stats", err)
	}

	catRows, err := p.pool.Query(ctx, `
		SELECT COALESCE(NULLIF(category, ''), 'uncategorized') AS category, COUNT(*)::bigint
		FROM public.artworks
		GROUP BY 1
		ORDER BY 1
	`)
	if err != nil {
		return ArtworkStats{}, classifyPGError("query artwork counts by category", err)
	}
	defer catRows.Close()
	for catRows.Next() {
		var cat string
		var cnt int64
		if err := catRows.Scan(&cat, &cnt); err != nil {
			return ArtworkStats{}, classifyPGError("scan category stats", err)
		}
		stats.ByCategory[cat] = cnt
	}
	if err := catRows.Err(); err != nil {
		return ArtworkStats{}, classifyPGError("iterate category stats", err)
	}

	if err := p.pool.QueryRow(ctx, `
		SELECT COUNT(*)::bigint, COALESCE(SUM(size_bytes), 0)::bigint
		FROM public.media_assets
	`).Scan(&stats.TotalMediaAssets, &stats.TotalMediaBytes); err != nil {
		return ArtworkStats{}, classifyPGError("query media asset totals", err)
	}

	if err := p.pool.QueryRow(ctx, `
		SELECT COUNT(*)::bigint
		FROM public.harbor_ro_users
		WHERE is_active = true
	`).Scan(&stats.ActiveUsers); err != nil {
		return ArtworkStats{}, classifyPGError("query active user count", err)
	}

	return stats, nil
}

// ListRecentAuditLogs queries recent audit_logs joined with the redacted
// harbor_ro_users view, never touching public.users directly.
func (p *PGReadOnlyDB) ListRecentAuditLogs(ctx context.Context, limit int, action string) ([]AuditLogEntry, error) {
	if p == nil || p.pool == nil {
		return nil, RetryableError("pg_unavailable", "postgres pool is not initialized", nil)
	}
	rows, err := p.pool.Query(ctx, `
		SELECT
			a.id,
			COALESCE(u.username, '') AS actor_username,
			a.action,
			a.target_type,
			a.target_id,
			a.ip_hash,
			a.result,
			a.detail_json,
			a.created_at
		FROM public.audit_logs a
		LEFT JOIN public.harbor_ro_users u ON u.id = a.actor_id
		WHERE ($1 = '' OR a.action = $1)
		ORDER BY a.created_at DESC, a.id DESC
		LIMIT $2
	`, action, limit)
	if err != nil {
		return nil, classifyPGError("query recent audit logs", err)
	}
	defer rows.Close()

	entries := make([]AuditLogEntry, 0, limit)
	for rows.Next() {
		var entry AuditLogEntry
		var rawIPHash string
		var rawDetail []byte
		if err := rows.Scan(
			&entry.ID,
			&entry.ActorUsername,
			&entry.Action,
			&entry.TargetType,
			&entry.TargetID,
			&rawIPHash,
			&entry.Result,
			&rawDetail,
			&entry.CreatedAt,
		); err != nil {
			return nil, classifyPGError("scan audit log row", err)
		}
		entry.IPHashPrefix = truncateIPHash(rawIPHash)
		detail := map[string]any{}
		if len(rawDetail) > 0 {
			_ = json.Unmarshal(rawDetail, &detail)
		}
		entry.Detail = redactDetailMap(detail)
		entries = append(entries, entry)
	}
	if err := rows.Err(); err != nil {
		return nil, classifyPGError("iterate audit logs", err)
	}
	return entries, nil
}

func classifyPGError(op string, err error) *ToolError {
	if err == nil {
		return nil
	}
	var existing *ToolError
	if errors.As(err, &existing) {
		return existing
	}
	if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return RetryableError("pg_timeout", op+": database query timed out", err)
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch {
		case pgErr.Code == "57014":
			return RetryableError("pg_statement_timeout", op+": database statement_timeout exceeded", err)
		case pgErr.Code == "42501" || pgErr.Code == "25006":
			return PermanentError("pg_permission_denied", op+": database permission or read-only violation", err)
		case strings.HasPrefix(pgErr.Code, "08") || strings.HasPrefix(pgErr.Code, "53") ||
			strings.HasPrefix(pgErr.Code, "57") || strings.HasPrefix(pgErr.Code, "40"):
			return RetryableError("pg_transient", op+": transient database failure", err)
		default:
			return PermanentError("pg_permanent_error", op+": non-retryable database error", err)
		}
	}
	var connErr *pgconn.ConnectError
	if errors.As(err, &connErr) {
		return RetryableError("pg_connection_error", op+": database connection failed", err)
	}
	var netErr net.Error
	if errors.As(err, &netErr) {
		return RetryableError("pg_network_error", op+": database network error", err)
	}
	return RetryableError("pg_query_error", op+": database query failed", err)
}

type toolbox struct {
	db     ReadOnlyDB
	cfg    ToolsConfig
	client *http.Client
	now    func() time.Time
	logger *slog.Logger
}

func newToolbox(db ReadOnlyDB, cfg ToolsConfig, logger *slog.Logger) *toolbox {
	client := cfg.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: probeHTTPTimeout}
	}
	nowFn := cfg.Now
	if nowFn == nil {
		nowFn = func() time.Time { return time.Now().UTC() }
	}
	return &toolbox{
		db:     db,
		cfg:    cfg,
		client: client,
		now:    nowFn,
		logger: logger,
	}
}

func (t *toolbox) registeredTools() map[string]registeredTool {
	return map[string]registeredTool{
		"harbor_health_summary": {
			def: ToolDefinition{
				Name:        "harbor_health_summary",
				Description: "Check PostgreSQL (SELECT 1) and local loopback /healthz and /readyz probes.",
				InputSchema: map[string]any{
					"type":                 "object",
					"properties":           map[string]any{},
					"additionalProperties": false,
				},
			},
			handler: t.handleHealthSummary,
		},
		"harbor_artwork_stats": {
			def: ToolDefinition{
				Name:        "harbor_artwork_stats",
				Description: "Return read-only artwork counts by visibility and category plus total media size.",
				InputSchema: map[string]any{
					"type":                 "object",
					"properties":           map[string]any{},
					"additionalProperties": false,
				},
			},
			handler: t.handleArtworkStats,
		},
		"harbor_recent_audit_logs": {
			def: ToolDefinition{
				Name:        "harbor_recent_audit_logs",
				Description: "Return recent redacted audit log entries with optional closed action enum filter.",
				InputSchema: map[string]any{
					"type": "object",
					"properties": map[string]any{
						"limit": map[string]any{
							"type":        "integer",
							"minimum":     1,
							"maximum":     maxAuditLimit,
							"default":     defaultAuditLimit,
							"description": "Number of recent audit entries to return (1-100).",
						},
						"action": map[string]any{
							"type": "string",
							"enum": []string{
								"artwork.create",
								"artwork.delete",
								"artwork.update",
								"auth.login",
								"auth.logout",
								"auth.logout_all",
							},
							"description": "Optional exact audit action filter.",
						},
					},
					"additionalProperties": false,
				},
			},
			handler: t.handleRecentAuditLogs,
		},
		"harbor_backup_status": {
			def: ToolDefinition{
				Name:        "harbor_backup_status",
				Description: "Inspect configured latest-status.json for absolute UTC freshness (<=26h) and SHA256SUMS presence.",
				InputSchema: map[string]any{
					"type": "object",
					"properties": map[string]any{
						"max_age_hours": map[string]any{
							"type":        "number",
							"exclusiveMinimum": 0,
							"maximum":     maxBackupAgeHoursLimit,
							"default":     defaultMaxBackupAgeHours,
							"description": "Maximum allowed backup age in hours (default 26).",
						},
						"require_offsite": map[string]any{
							"type":        "boolean",
							"default":     false,
							"description": "When true, require offsite_synced=true.",
						},
					},
					"additionalProperties": false,
				},
			},
			handler: t.handleBackupStatus,
		},
		"harbor_service_log_summary": {
			def: ToolDefinition{
				Name:        "harbor_service_log_summary",
				Description: "Read tail (max 200 lines) of the whitelisted Nginx error log with IP, Cookie, and Authorization redacted.",
				InputSchema: map[string]any{
					"type": "object",
					"properties": map[string]any{
						"lines": map[string]any{
							"type":        "integer",
							"minimum":     1,
							"maximum":     maxLogLines,
							"default":     defaultLogLines,
							"description": "Maximum number of trailing log lines to return (1-200).",
						},
						"log_file": map[string]any{
							"type":        "string",
							"description": "Optional whitelisted Nginx error log file name (defaults to configured error.log).",
						},
					},
					"additionalProperties": false,
				},
			},
			handler: t.handleServiceLogSummary,
		},
	}
}

func decodeStrictArgs(raw json.RawMessage, dst any) error {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return nil
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.DisallowUnknownFields()
	if err := dec.Decode(dst); err != nil {
		return InvalidParamsError("invalid_arguments", "invalid tool arguments: "+err.Error(), err)
	}
	var trailing any
	if err := dec.Decode(&trailing); err != io.EOF {
		return InvalidParamsError("invalid_arguments", "unexpected trailing data in tool arguments", nil)
	}
	return nil
}

type probeStatus struct {
	Name       string `json:"name"`
	URL        string `json:"url"`
	OK         bool   `json:"ok"`
	StatusCode int    `json:"status_code,omitempty"`
	LatencyMS  int64  `json:"latency_ms"`
	ErrorKind  string `json:"error_kind,omitempty"`
	Error      string `json:"error,omitempty"`
}

func (t *toolbox) handleHealthSummary(ctx context.Context, rawArgs json.RawMessage) (any, error) {
	var args struct{}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		return nil, err
	}

	pgStart := time.Now()
	pgHealthy := true
	pgErrKind := ""
	pgErrMsg := ""
	if t.db == nil {
		pgHealthy = false
		pgErrKind = string(ErrorKindRetryable)
		pgErrMsg = "database pool unavailable"
	} else if err := t.db.Ping(ctx); err != nil {
		pgHealthy = false
		te := classifyPGError("postgres ping", err)
		pgErrKind = string(te.Kind)
		pgErrMsg = te.Message
		t.logger.Error("health probe postgres failed", "error", err)
	}
	pgLatency := time.Since(pgStart).Milliseconds()

	base := strings.TrimRight(t.cfg.APIBaseURL, "/")
	targets := []struct {
		name string
		url  string
	}{
		{name: "api_healthz", url: base + "/healthz"},
		{name: "api_readyz", url: base + "/readyz"},
		{name: "web_healthz", url: t.cfg.WebHealthURL},
	}

	overall := pgHealthy
	probes := make([]probeStatus, 0, len(targets))
	for _, target := range targets {
		ps := t.probeHTTP(ctx, target.name, target.url)
		if !ps.OK {
			overall = false
		}
		probes = append(probes, ps)
	}

	pgObj := map[string]any{
		"ok":         pgHealthy,
		"latency_ms": pgLatency,
	}
	if !pgHealthy {
		pgObj["error_kind"] = pgErrKind
		pgObj["error"] = pgErrMsg
	}

	return map[string]any{
		"overall_healthy": overall,
		"checked_at_utc":  t.now().UTC().Format(time.RFC3339),
		"postgres":        pgObj,
		"probes":          probes,
	}, nil
}

func (t *toolbox) probeHTTP(ctx context.Context, name, targetURL string) probeStatus {
	start := time.Now()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		t.logger.Warn("invalid probe request", "probe", name, "error", err)
		return probeStatus{
			Name:      name,
			URL:       targetURL,
			OK:        false,
			LatencyMS: time.Since(start).Milliseconds(),
			ErrorKind: string(ErrorKindPermanent),
			Error:     "failed to build probe request",
		}
	}

	resp, err := t.client.Do(req)
	latency := time.Since(start).Milliseconds()
	if err != nil {
		t.logger.Warn("health probe request failed", "probe", name, "url", targetURL, "error", err)
		return probeStatus{
			Name:      name,
			URL:       targetURL,
			OK:        false,
			LatencyMS: latency,
			ErrorKind: string(ErrorKindRetryable),
			Error:     "probe request failed",
		}
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
		_ = resp.Body.Close()
	}()

	ok := resp.StatusCode >= 200 && resp.StatusCode < 300
	ps := probeStatus{
		Name:       name,
		URL:        targetURL,
		OK:         ok,
		StatusCode: resp.StatusCode,
		LatencyMS:  latency,
	}
	if !ok {
		ps.ErrorKind = string(ErrorKindRetryable)
		ps.Error = fmt.Sprintf("unexpected status %d", resp.StatusCode)
	}
	return ps
}

func (t *toolbox) handleArtworkStats(ctx context.Context, rawArgs json.RawMessage) (any, error) {
	var args struct{}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		return nil, err
	}
	if t.db == nil {
		return nil, RetryableError("pg_unavailable", "database pool unavailable", nil)
	}
	stats, err := t.db.GetArtworkStats(ctx)
	if err != nil {
		return nil, classifyPGError("harbor_artwork_stats", err)
	}
	return stats, nil
}

func (t *toolbox) handleRecentAuditLogs(ctx context.Context, rawArgs json.RawMessage) (any, error) {
	var args struct {
		Limit  *int   `json:"limit"`
		Action string `json:"action"`
	}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		return nil, err
	}

	limit := defaultAuditLimit
	if args.Limit != nil {
		limit = *args.Limit
	}
	if limit < 1 || limit > maxAuditLimit {
		return nil, InvalidParamsError(
			"invalid_limit",
			fmt.Sprintf("limit must be between 1 and %d, got %d", maxAuditLimit, limit),
			nil,
		)
	}

	action := strings.TrimSpace(args.Action)
	if action != "" {
		if _, ok := allowedAuditActions[action]; !ok {
			return nil, InvalidParamsError(
				"invalid_action",
				fmt.Sprintf("unsupported audit action filter %q", action),
				nil,
			)
		}
	}

	if t.db == nil {
		return nil, RetryableError("pg_unavailable", "database pool unavailable", nil)
	}
	items, err := t.db.ListRecentAuditLogs(ctx, limit, action)
	if err != nil {
		return nil, classifyPGError("harbor_recent_audit_logs", err)
	}

	sanitized := make([]AuditLogEntry, 0, len(items))
	for _, item := range items {
		item.IPHashPrefix = truncateIPHash(item.IPHashPrefix)
		item.Detail = redactDetailMap(item.Detail)
		sanitized = append(sanitized, item)
	}

	return map[string]any{
		"count":         len(sanitized),
		"limit":         limit,
		"action_filter": action,
		"items":         sanitized,
	}, nil
}

type backupStatusFilePayload struct {
	LastVerifiedBackupUTC *string `json:"last_verified_backup_utc"`
	SnapshotDir           *string `json:"snapshot_dir"`
	OffsiteSynced         *bool   `json:"offsite_synced"`
	SHA256Verified        *bool   `json:"sha256_verified"`
}

func (t *toolbox) handleBackupStatus(_ context.Context, rawArgs json.RawMessage) (any, error) {
	var args struct {
		MaxAgeHours    *float64 `json:"max_age_hours"`
		RequireOffsite bool     `json:"require_offsite"`
	}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		return nil, err
	}

	maxAge := defaultMaxBackupAgeHours
	if args.MaxAgeHours != nil {
		maxAge = *args.MaxAgeHours
	}
	if math.IsNaN(maxAge) || math.IsInf(maxAge, 0) || maxAge <= 0 || maxAge > maxBackupAgeHoursLimit {
		return nil, InvalidParamsError(
			"invalid_max_age_hours",
			fmt.Sprintf("max_age_hours must be finite and within (0, %.0f]", maxBackupAgeHoursLimit),
			nil,
		)
	}

	return evaluateBackupStatus(t.cfg.BackupStatusFile, maxAge, args.RequireOffsite, t.now().UTC()), nil
}

func evaluateBackupStatus(statusFile string, maxAgeHours float64, requireOffsite bool, nowUTC time.Time) map[string]any {
	res := map[string]any{
		"healthy":         false,
		"status_file":     statusFile,
		"max_age_hours":   maxAgeHours,
		"require_offsite": requireOffsite,
		"checked_at_utc":  nowUTC.Format(time.RFC3339),
	}

	raw, err := os.ReadFile(statusFile)
	if err != nil {
		res["reason"] = fmt.Sprintf("Backup status file unreadable or missing: %s", statusFile)
		return res
	}

	var payload backupStatusFilePayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		res["reason"] = fmt.Sprintf("Malformed status JSON in %s", statusFile)
		return res
	}

	if payload.LastVerifiedBackupUTC == nil || payload.SnapshotDir == nil ||
		payload.OffsiteSynced == nil || payload.SHA256Verified == nil {
		res["reason"] = "Missing required backup status keys (last_verified_backup_utc, snapshot_dir, offsite_synced, sha256_verified)"
		return res
	}

	res["last_verified_backup_utc"] = *payload.LastVerifiedBackupUTC
	res["snapshot_dir"] = *payload.SnapshotDir
	res["offsite_synced"] = *payload.OffsiteSynced
	res["sha256_verified"] = *payload.SHA256Verified

	if !*payload.SHA256Verified {
		res["reason"] = "Backup status reports sha256_verified != true"
		return res
	}
	if requireOffsite && !*payload.OffsiteSynced {
		res["reason"] = "Backup status reports offsite_synced != true"
		return res
	}

	backupTime, err := parseUTCISO(*payload.LastVerifiedBackupUTC)
	if err != nil {
		res["reason"] = "Invalid UTC ISO-8601 timestamp in last_verified_backup_utc"
		return res
	}

	ageSeconds := nowUTC.Sub(backupTime).Seconds()
	ageHours := ageSeconds / 3600.0
	res["age_hours"] = math.Round(ageHours*100) / 100

	if ageSeconds < -300 {
		res["reason"] = "Backup timestamp is unexpectedly in the future"
		return res
	}
	if ageHours > maxAgeHours {
		res["reason"] = fmt.Sprintf("Backup is stale: age %.2fh exceeds %.2fh", ageHours, maxAgeHours)
		return res
	}

	snapDir := strings.TrimSpace(*payload.SnapshotDir)
	if snapDir == "" || hasPathTraversal(snapDir) {
		res["reason"] = "Invalid or missing snapshot_dir in status file"
		return res
	}
	sumsPath := filepath.Join(snapDir, "SHA256SUMS")
	info, err := os.Stat(sumsPath)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		res["sha256sums_present"] = false
		res["reason"] = fmt.Sprintf("Missing or empty SHA256SUMS in snapshot_dir: %s", sumsPath)
		return res
	}

	res["sha256sums_present"] = true
	res["healthy"] = true
	res["reason"] = fmt.Sprintf("Backup fresh (age=%.2fh <= %.2fh, SHA256SUMS verified)", ageHours, maxAgeHours)
	return res
}

func parseUTCISO(raw string) (time.Time, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return time.Time{}, errors.New("empty timestamp")
	}
	if t, err := time.Parse(time.RFC3339Nano, trimmed); err == nil {
		return t.UTC(), nil
	}
	if t, err := time.Parse(time.RFC3339, trimmed); err == nil {
		return t.UTC(), nil
	}
	return time.Time{}, errors.New("timestamp must be RFC3339 UTC/offset ISO-8601")
}

func (t *toolbox) handleServiceLogSummary(_ context.Context, rawArgs json.RawMessage) (any, error) {
	var args struct {
		Lines   *int   `json:"lines"`
		LogFile string `json:"log_file"`
	}
	if err := decodeStrictArgs(rawArgs, &args); err != nil {
		return nil, err
	}

	maxLines := defaultLogLines
	if args.Lines != nil {
		maxLines = *args.Lines
	}
	if maxLines < 1 || maxLines > maxLogLines {
		return nil, InvalidParamsError(
			"invalid_lines",
			fmt.Sprintf("lines must be between 1 and %d, got %d", maxLogLines, maxLines),
			nil,
		)
	}

	targetPath, err := resolveWhitelistedLogPath(t.cfg.NginxErrorLog, args.LogFile)
	if err != nil {
		return nil, err
	}

	lines, truncated, err := readTailLines(targetPath, maxLines)
	if err != nil {
		return nil, PermanentError("log_read_failed", "unable to read whitelisted nginx error log", err)
	}

	redacted := make([]string, 0, len(lines))
	severities := map[string]int{}
	for _, line := range lines {
		clean := RedactLogLine(line)
		redacted = append(redacted, clean)
		if match := reSeverity.FindStringSubmatch(clean); len(match) == 2 {
			severities[match[1]]++
		}
	}

	return map[string]any{
		"log_file":        filepath.Base(targetPath),
		"lines_requested": maxLines,
		"lines_returned":  len(redacted),
		"truncated":       truncated,
		"severity_counts": severities,
		"lines":           redacted,
	}, nil
}

func hasPathTraversal(p string) bool {
	if strings.ContainsRune(p, '\x00') {
		return true
	}
	normalized := strings.ReplaceAll(p, "\\", "/")
	for _, seg := range strings.Split(normalized, "/") {
		if seg == ".." {
			return true
		}
	}
	return false
}

// resolveWhitelistedLogPath strictly constrains log access to the single
// server-configured Nginx error log path, blocking traversal and non-whitelisted files.
func resolveWhitelistedLogPath(configuredPath, requested string) (string, error) {
	allowedClean := filepath.Clean(configuredPath)
	req := strings.TrimSpace(requested)
	if req != "" {
		if hasPathTraversal(req) {
			return "", InvalidParamsError("invalid_log_file", "path traversal is forbidden in log_file", nil)
		}
		allowedBase := filepath.Base(allowedClean)
		reqClean := filepath.Clean(req)
		if req != allowedBase && reqClean != allowedClean {
			return "", InvalidParamsError(
				"invalid_log_file",
				fmt.Sprintf("log_file %q is not in the Nginx error log whitelist (%q)", req, allowedBase),
				nil,
			)
		}
	}

	// Verify symlink resolution cannot escape the configured path's directory.
	resolvedAllowed, err := filepath.EvalSymlinks(allowedClean)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return allowedClean, nil
		}
		return "", PermanentError("log_resolve_failed", "cannot resolve configured log file", err)
	}
	allowedDir, err := filepath.EvalSymlinks(filepath.Dir(allowedClean))
	if err != nil {
		return "", PermanentError("log_resolve_failed", "cannot resolve configured log directory", err)
	}
	if filepath.Dir(resolvedAllowed) != allowedDir {
		return "", InvalidParamsError("invalid_log_file", "log file symlink escapes allowed directory", nil)
	}
	return resolvedAllowed, nil
}

func readTailLines(path string, maxLines int) ([]string, bool, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, false, err
	}
	defer func() { _ = f.Close() }()

	info, err := f.Stat()
	if err != nil {
		return nil, false, err
	}
	if !info.Mode().IsRegular() {
		return nil, false, errors.New("log path is not a regular file")
	}

	size := info.Size()
	startOffset := int64(0)
	truncated := false
	if size > maxTailReadBytes {
		startOffset = size - maxTailReadBytes
		truncated = true
		if _, err := f.Seek(startOffset, io.SeekStart); err != nil {
			return nil, false, err
		}
	}

	data, err := io.ReadAll(io.LimitReader(f, maxTailReadBytes))
	if err != nil {
		return nil, false, err
	}

	text := strings.ReplaceAll(string(data), "\r\n", "\n")
	text = strings.TrimSuffix(text, "\n")
	if text == "" {
		return []string{}, truncated, nil
	}
	all := strings.Split(text, "\n")
	// If we seeked into the middle of a line, drop the partial leading fragment.
	if startOffset > 0 && len(all) > 1 {
		all = all[1:]
	}
	if len(all) > maxLines {
		all = all[len(all)-maxLines:]
		truncated = true
	}
	return all, truncated, nil
}

// RedactLogLine strips Authorization headers, Cookie/Set-Cookie values,
// Bearer tokens, and IPv4/IPv6 addresses from a single Nginx log line.
func RedactLogLine(line string) string {
	out := reAuthHeader.ReplaceAllString(line, "${1}[REDACTED]")
	out = reCookieQuoted.ReplaceAllString(out, "${1}[REDACTED]")
	out = reCookieColon.ReplaceAllString(out, "${1}[REDACTED]")
	out = reCookieEqual.ReplaceAllString(out, "${1}[REDACTED]")
	out = reBearerToken.ReplaceAllString(out, "Bearer [REDACTED]")

	out = reIPv4Cand.ReplaceAllStringFunc(out, func(match string) string {
		if addr, err := netip.ParseAddr(match); err == nil && addr.Is4() {
			return "[REDACTED_IP]"
		}
		return match
	})

	out = reIPv6Cand.ReplaceAllStringFunc(out, func(match string) string {
		trimmed := strings.TrimPrefix(strings.TrimSuffix(match, "]"), "[")
		if strings.Count(trimmed, ":") < 2 {
			return match
		}
		if addr, err := netip.ParseAddr(trimmed); err == nil && addr.Is6() {
			return "[REDACTED_IP]"
		}
		return match
	})
	return out
}

func truncateIPHash(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if len(trimmed) <= 12 {
		return trimmed
	}
	if strings.HasSuffix(trimmed, "...") && len(trimmed) <= 15 {
		return trimmed
	}
	return trimmed[:12] + "..."
}

func redactDetailMap(in map[string]any) map[string]any {
	if len(in) == 0 {
		return map[string]any{}
	}
	out := make(map[string]any, len(in))
	for k, v := range in {
		if _, sensitive := sensitiveDetailKeys[strings.ToLower(strings.TrimSpace(k))]; sensitive {
			out[k] = "[REDACTED]"
			continue
		}
		out[k] = redactAny(v)
	}
	return out
}

func redactAny(v any) any {
	switch typed := v.(type) {
	case string:
		return RedactLogLine(typed)
	case map[string]any:
		return redactDetailMap(typed)
	case []any:
		cp := make([]any, len(typed))
		for i, elem := range typed {
			cp[i] = redactAny(elem)
		}
		return cp
	default:
		return v
	}
}
