package mcp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	maxLineBytes   = 1 << 20 // 1 MiB max JSON-RPC message line
	toolTimeout    = 5 * time.Second
	maxWriteErrMsg = "write json-rpc response"

	// UntrustedToolOutputPrefix marks all MCP tools/call text payloads as
	// untrusted data per AISVS C10 / prompt-injection defense baselines.
	UntrustedToolOutputPrefix = "[UNTRUSTED-TOOL-OUTPUT]\n"
)

func wrapUntrustedToolOutput(text string) string {
	return UntrustedToolOutputPrefix + text
}

type registeredTool struct {
	def     ToolDefinition
	handler func(ctx context.Context, args json.RawMessage) (any, error)
}

// Server implements a pure-stdlib newline-delimited JSON-RPC 2.0 MCP server
// over stdio. All diagnostic logging is strictly routed to logger (stderr),
// keeping stdout exclusively for valid single-line JSON-RPC 2.0 frames.
type Server struct {
	tools  map[string]registeredTool
	logger *slog.Logger
	writeM sync.Mutex
}

// NewServer validates cfg and builds a closed-tool read-only MCP Server.
func NewServer(db ReadOnlyDB, cfg ToolsConfig, logger *slog.Logger) (*Server, error) {
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	if logger == nil {
		logger = slog.New(slog.NewJSONHandler(io.Discard, nil))
	}

	t := newToolbox(db, cfg, logger)
	s := &Server{
		tools:  t.registeredTools(),
		logger: logger,
	}
	return s, nil
}

type readEvent struct {
	line []byte
	err  error
}

// Serve processes newline-delimited JSON-RPC 2.0 messages from r and writes
// single-line JSON-RPC 2.0 responses to w until EOF or ctx cancellation.
func (s *Server) Serve(ctx context.Context, r io.Reader, w io.Writer) error {
	if r == nil || w == nil {
		return errors.New("stdio reader and writer must not be nil")
	}

	events := make(chan readEvent, 16)
	go func() {
		defer close(events)
		scanner := bufio.NewScanner(r)
		scanner.Buffer(make([]byte, 0, 64*1024), maxLineBytes)
		for scanner.Scan() {
			line := append([]byte(nil), scanner.Bytes()...)
			select {
			case events <- readEvent{line: line}:
			case <-ctx.Done():
				return
			}
		}
		if err := scanner.Err(); err != nil {
			select {
			case events <- readEvent{err: err}:
			case <-ctx.Done():
			}
		}
	}()

	for {
		select {
		case <-ctx.Done():
			s.logger.Info("mcp server stopping on context cancellation", "reason", ctx.Err())
			return ctx.Err()
		case ev, ok := <-events:
			if !ok {
				s.logger.Info("mcp server reached stdin EOF")
				return nil
			}
			if ev.err != nil {
				s.logger.Error("mcp stdio read error", "error", ev.err)
				return fmt.Errorf("read stdio stream: %w", ev.err)
			}
			if len(bytes.TrimSpace(ev.line)) == 0 {
				continue
			}
			resp, emit := s.handleLine(ctx, ev.line)
			if !emit {
				continue
			}
			if err := s.writeResponse(w, resp); err != nil {
				s.logger.Error(maxWriteErrMsg, "error", err)
				return fmt.Errorf("%s: %w", maxWriteErrMsg, err)
			}
		}
	}
}

func (s *Server) writeResponse(w io.Writer, resp Response) error {
	payload, err := json.Marshal(resp)
	if err != nil {
		return fmt.Errorf("marshal response: %w", err)
	}
	payload = append(payload, '\n')

	s.writeM.Lock()
	defer s.writeM.Unlock()
	_, err = w.Write(payload)
	return err
}

func (s *Server) handleLine(ctx context.Context, line []byte) (Response, bool) {
	var req Request
	if err := json.Unmarshal(line, &req); err != nil {
		s.logger.Warn("invalid JSON-RPC frame", "error", err)
		return Response{
			JSONRPC: "2.0",
			ID:      json.RawMessage("null"),
			Error: &RPCError{
				Code:    CodeParseError,
				Message: "parse error: invalid JSON",
				Data:    map[string]any{"error_kind": ErrorKindPermanent, "code": "parse_error"},
			},
		}, true
	}

	if req.JSONRPC != "2.0" || strings.TrimSpace(req.Method) == "" {
		if req.IsNotification() {
			return Response{}, false
		}
		return Response{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error: &RPCError{
				Code:    CodeInvalidRequest,
				Message: "invalid request: jsonrpc must be 2.0 and method must be non-empty",
				Data:    map[string]any{"error_kind": ErrorKindPermanent, "code": "invalid_request"},
			},
		}, true
	}

	switch req.Method {
	case "initialize":
		return s.handleInitialize(req), !req.IsNotification()
	case "notifications/initialized":
		s.logger.Info("mcp client initialized")
		if req.IsNotification() {
			return Response{}, false
		}
		return Response{JSONRPC: "2.0", ID: req.ID, Result: map[string]any{}}, true
	case "ping":
		if req.IsNotification() {
			return Response{}, false
		}
		return Response{JSONRPC: "2.0", ID: req.ID, Result: map[string]any{}}, true
	case "tools/list":
		if req.IsNotification() {
			return Response{}, false
		}
		return Response{
			JSONRPC: "2.0",
			ID:      req.ID,
			Result:  ListToolsResult{Tools: s.listToolsSorted()},
		}, true
	case "tools/call":
		if req.IsNotification() {
			return Response{}, false
		}
		return s.handleToolCall(ctx, req), true
	default:
		s.logger.Warn("unknown MCP method", "method", req.Method)
		if req.IsNotification() {
			return Response{}, false
		}
		return Response{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error: &RPCError{
				Code:    CodeMethodNotFound,
				Message: fmt.Sprintf("method not found: %s", req.Method),
				Data:    map[string]any{"error_kind": ErrorKindPermanent, "code": "method_not_found"},
			},
		}, true
	}
}

func (s *Server) handleInitialize(req Request) Response {
	var params InitializeParams
	if len(bytes.TrimSpace(req.Params)) > 0 {
		if err := json.Unmarshal(req.Params, &params); err != nil {
			s.logger.Warn("invalid initialize params", "error", err)
			return Response{
				JSONRPC: "2.0",
				ID:      req.ID,
				Error: &RPCError{
					Code:    CodeInvalidParams,
					Message: "invalid initialize params",
					Data:    map[string]any{"error_kind": ErrorKindPermanent, "code": "invalid_params"},
				},
			}
		}
	}

	s.logger.Info(
		"mcp initialize handled",
		"client_name", params.ClientInfo.Name,
		"client_version", params.ClientInfo.Version,
		"requested_protocol", params.ProtocolVersion,
	)

	return Response{
		JSONRPC: "2.0",
		ID:      req.ID,
		Result: InitializeResult{
			ProtocolVersion: ProtocolVersion,
			Capabilities: ServerCapabilities{
				Tools: &ToolsCapability{ListChanged: false},
			},
			ServerInfo: Implementation{
				Name:    ServerName,
				Version: ServerVersion,
			},
		},
	}
}

func (s *Server) listToolsSorted() []ToolDefinition {
	names := make([]string, 0, len(s.tools))
	for name := range s.tools {
		names = append(names, name)
	}
	sort.Strings(names)

	defs := make([]ToolDefinition, 0, len(names))
	for _, name := range names {
		defs = append(defs, s.tools[name].def)
	}
	return defs
}

func (s *Server) handleToolCall(ctx context.Context, req Request) Response {
	var params CallToolParams
	if len(bytes.TrimSpace(req.Params)) == 0 {
		return Response{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error: &RPCError{
				Code:    CodeInvalidParams,
				Message: "tools/call requires params with tool name",
				Data:    map[string]any{"error_kind": ErrorKindPermanent, "code": "missing_params"},
			},
		}
	}
	if err := json.Unmarshal(req.Params, &params); err != nil || strings.TrimSpace(params.Name) == "" {
		return Response{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error: &RPCError{
				Code:    CodeInvalidParams,
				Message: "invalid tools/call params: non-empty tool name required",
				Data:    map[string]any{"error_kind": ErrorKindPermanent, "code": "invalid_params"},
			},
		}
	}

	tool, ok := s.tools[params.Name]
	if !ok {
		s.logger.Warn("rejected unknown MCP tool", "tool", params.Name)
		return Response{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error: &RPCError{
				Code:    CodeInvalidParams,
				Message: fmt.Sprintf("unknown tool: %s", params.Name),
				Data:    map[string]any{"error_kind": ErrorKindPermanent, "code": "unknown_tool"},
			},
		}
	}

	callCtx, cancel := context.WithTimeout(ctx, toolTimeout)
	defer cancel()

	out, err := tool.handler(callCtx, params.Arguments)
	if err != nil {
		return s.mapToolError(req.ID, params.Name, err)
	}

	encoded, err := json.Marshal(out)
	if err != nil {
		s.logger.Error("failed to marshal tool output", "tool", params.Name, "error", err)
		return Response{
			JSONRPC: "2.0",
			ID:      req.ID,
			Error: &RPCError{
				Code:    CodeInternalError,
				Message: "failed to encode tool response",
			},
		}
	}

	s.logger.Info("mcp tool call succeeded", "tool", params.Name)
	return Response{
		JSONRPC: "2.0",
		ID:      req.ID,
		Result: CallToolResult{
			Content: []ToolContent{{Type: "text", Text: wrapUntrustedToolOutput(string(encoded))}},
		},
	}
}

func (s *Server) mapToolError(id json.RawMessage, toolName string, err error) Response {
	var toolErr *ToolError
	if errors.As(err, &toolErr) {
		if toolErr.InvalidParams {
			s.logger.Warn("mcp tool invalid arguments", "tool", toolName, "code", toolErr.Code, "error", toolErr.Error())
			return Response{
				JSONRPC: "2.0",
				ID:      id,
				Error: &RPCError{
					Code:    CodeInvalidParams,
					Message: toolErr.Message,
					Data: map[string]any{
						"error_kind": toolErr.Kind,
						"code":       toolErr.Code,
					},
				},
			}
		}

		if toolErr.Kind == ErrorKindRetryable {
			s.logger.Error("mcp tool retryable error", "tool", toolName, "code", toolErr.Code, "error", toolErr.Error())
		} else {
			s.logger.Warn("mcp tool permanent error", "tool", toolName, "code", toolErr.Code, "error", toolErr.Error())
		}

		payload, _ := json.Marshal(map[string]any{
			"error_kind": toolErr.Kind,
			"code":       toolErr.Code,
			"message":    toolErr.Message,
		})
		return Response{
			JSONRPC: "2.0",
			ID:      id,
			Result: CallToolResult{
				IsError: true,
				Content: []ToolContent{{Type: "text", Text: wrapUntrustedToolOutput(string(payload))}},
			},
		}
	}

	s.logger.Error("mcp tool unexpected error", "tool", toolName, "error", err)
	payload, _ := json.Marshal(map[string]any{
		"error_kind": ErrorKindRetryable,
		"code":       "tool_execution_failed",
		"message":    "tool execution failed; inspect stderr logs for root cause",
	})
	return Response{
		JSONRPC: "2.0",
		ID:      id,
		Result: CallToolResult{
			IsError: true,
			Content: []ToolContent{{Type: "text", Text: wrapUntrustedToolOutput(string(payload))}},
		},
	}
}
