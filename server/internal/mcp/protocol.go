package mcp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"
)

const (
	// ProtocolVersion is the MCP stdio protocol version supported by harbor-mcp.
	ProtocolVersion = "2025-03-26"
	// ServerName identifies this MCP server in initialize responses.
	ServerName = "harbor-mcp"
	// ServerVersion is the reported MCP server implementation version.
	ServerVersion = "0.1.0"

	// Standard JSON-RPC 2.0 error codes.
	CodeParseError     = -32700
	CodeInvalidRequest = -32600
	CodeMethodNotFound = -32601
	CodeInvalidParams  = -32602
	CodeInternalError  = -32603
)

// ErrInvalidConfig is returned when ToolsConfig violates safety invariants
// (such as non-loopback health probe URLs or empty required paths).
var ErrInvalidConfig = errors.New("invalid mcp server configuration")

// ErrorKind classifies MCP tool failures into permanent vs retryable classes.
type ErrorKind string

const (
	ErrorKindPermanent ErrorKind = "permanent"
	ErrorKindRetryable ErrorKind = "retryable"
)

// ToolError carries structured classification for MCP tool execution errors.
type ToolError struct {
	Kind          ErrorKind
	Code          string
	Message       string
	Cause         error
	InvalidParams bool
}

func (e *ToolError) Error() string {
	if e == nil {
		return ""
	}
	if e.Cause != nil {
		return fmt.Sprintf("%s (%s): %s: %v", e.Kind, e.Code, e.Message, e.Cause)
	}
	return fmt.Sprintf("%s (%s): %s", e.Kind, e.Code, e.Message)
}

func (e *ToolError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Cause
}

// InvalidParamsError constructs a permanent argument/tool validation error
// mapped to JSON-RPC -32602.
func InvalidParamsError(code, msg string, cause error) *ToolError {
	return &ToolError{
		Kind:          ErrorKindPermanent,
		Code:          code,
		Message:       msg,
		Cause:         cause,
		InvalidParams: true,
	}
}

// PermanentError constructs a permanent runtime error surfaced via isError=true.
func PermanentError(code, msg string, cause error) *ToolError {
	return &ToolError{
		Kind:    ErrorKindPermanent,
		Code:    code,
		Message: msg,
		Cause:   cause,
	}
}

// RetryableError constructs a transient/retryable error (e.g., DB timeout or
// connection failure) surfaced via isError=true and logged to stderr.
func RetryableError(code, msg string, cause error) *ToolError {
	return &ToolError{
		Kind:    ErrorKindRetryable,
		Code:    code,
		Message: msg,
		Cause:   cause,
	}
}

// Request models an incoming JSON-RPC 2.0 request or notification.
type Request struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

// IsNotification reports whether the JSON-RPC message omits an id field.
func (r Request) IsNotification() bool {
	return len(bytes.TrimSpace(r.ID)) == 0
}

// Response models an outgoing JSON-RPC 2.0 response.
type Response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *RPCError       `json:"error,omitempty"`
}

// RPCError models a JSON-RPC 2.0 error object.
type RPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data,omitempty"`
}

// Implementation describes an MCP client or server.
type Implementation struct {
	Name    string `json:"name"`
	Version string `json:"version"`
}

// InitializeParams models the params payload for the MCP initialize request.
type InitializeParams struct {
	ProtocolVersion string         `json:"protocolVersion"`
	Capabilities    map[string]any `json:"capabilities,omitempty"`
	ClientInfo      Implementation `json:"clientInfo"`
}

// ToolsCapability advertises tool support in MCP initialize responses.
type ToolsCapability struct {
	ListChanged bool `json:"listChanged"`
}

// ServerCapabilities declares the MCP capabilities supported by harbor-mcp.
type ServerCapabilities struct {
	Tools *ToolsCapability `json:"tools,omitempty"`
}

// InitializeResult is returned in response to an MCP initialize request.
type InitializeResult struct {
	ProtocolVersion string             `json:"protocolVersion"`
	Capabilities    ServerCapabilities `json:"capabilities"`
	ServerInfo      Implementation     `json:"serverInfo"`
}

// ToolDefinition describes a single closed read-only tool in tools/list.
type ToolDefinition struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
}

// ListToolsResult is returned in response to tools/list.
type ListToolsResult struct {
	Tools []ToolDefinition `json:"tools"`
}

// CallToolParams models the params payload for tools/call.
type CallToolParams struct {
	Name      string          `json:"name"`
	Arguments json.RawMessage `json:"arguments,omitempty"`
}

// ToolContent represents a single content block returned by tools/call.
type ToolContent struct {
	Type string `json:"type"`
	Text string `json:"text"`
}

// CallToolResult is returned in response to tools/call.
type CallToolResult struct {
	Content []ToolContent `json:"content"`
	IsError bool          `json:"isError,omitempty"`
}

// ArtworkStats summarizes persisted Harbor gallery and media counts.
type ArtworkStats struct {
	TotalArtworks    int64            `json:"total_artworks"`
	ByVisibility     map[string]int64 `json:"by_visibility"`
	ByCategory       map[string]int64 `json:"by_category"`
	TotalMediaAssets int64            `json:"total_media_assets"`
	TotalMediaBytes  int64            `json:"total_media_bytes"`
	ActiveUsers      int64            `json:"active_users"`
}

// AuditLogEntry represents a single redacted audit record.
type AuditLogEntry struct {
	ID            int64          `json:"id"`
	ActorUsername string         `json:"actor_username"`
	Action        string         `json:"action"`
	TargetType    string         `json:"target_type"`
	TargetID      string         `json:"target_id"`
	IPHashPrefix  string         `json:"ip_hash_prefix"`
	Result        string         `json:"result"`
	Detail        map[string]any `json:"detail"`
	CreatedAt     time.Time      `json:"created_at"`
}

// ReadOnlyDB defines the closed set of read-only queries used by harbor-mcp.
type ReadOnlyDB interface {
	Ping(ctx context.Context) error
	GetArtworkStats(ctx context.Context) (ArtworkStats, error)
	ListRecentAuditLogs(ctx context.Context, limit int, action string) ([]AuditLogEntry, error)
}

// ToolsConfig holds server-controlled paths and loopback probe endpoints.
type ToolsConfig struct {
	APIBaseURL       string
	WebHealthURL     string
	BackupStatusFile string
	NginxErrorLog    string
	HTTPClient       *http.Client
	Now              func() time.Time
}

// Validate enforces loopback-only probe targets and non-empty file paths.
func (c ToolsConfig) Validate() error {
	if err := ValidateLoopbackURL(c.APIBaseURL); err != nil {
		return fmt.Errorf("%w: APIBaseURL: %v", ErrInvalidConfig, err)
	}
	if err := ValidateLoopbackURL(c.WebHealthURL); err != nil {
		return fmt.Errorf("%w: WebHealthURL: %v", ErrInvalidConfig, err)
	}
	if strings.TrimSpace(c.BackupStatusFile) == "" {
		return fmt.Errorf("%w: BackupStatusFile must not be empty", ErrInvalidConfig)
	}
	if strings.TrimSpace(c.NginxErrorLog) == "" {
		return fmt.Errorf("%w: NginxErrorLog must not be empty", ErrInvalidConfig)
	}
	return nil
}

// ValidateLoopbackURL verifies that raw is an http(s) URL targeting localhost,
// 127.0.0.1, or ::1 to prevent SSRF from ops health probes.
func ValidateLoopbackURL(raw string) error {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return errors.New("URL must not be empty")
	}
	parsed, err := url.Parse(trimmed)
	if err != nil {
		return fmt.Errorf("parse URL: %w", err)
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return fmt.Errorf("scheme %q must be http or https", parsed.Scheme)
	}
	host := parsed.Hostname()
	if host == "" {
		return errors.New("URL host must not be empty")
	}
	if strings.EqualFold(host, "localhost") {
		return nil
	}
	addr, err := netip.ParseAddr(host)
	if err != nil || !addr.IsLoopback() {
		return fmt.Errorf("host %q must be loopback (127.0.0.1, ::1, or localhost)", host)
	}
	return nil
}
