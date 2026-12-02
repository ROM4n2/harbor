package main

import (
	"bytes"
	"net/http"
	"testing"
	"time"

	"harbor/server/internal/config"
)

func TestBuildHTTPServer_ExplicitTimeouts(t *testing.T) {
	cfg := config.Config{
		ListenAddr:        ":8080",
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}
	srv := buildHTTPServer(cfg, http.NewServeMux())
	if srv.Addr != ":8080" ||
		srv.ReadHeaderTimeout != 5*time.Second ||
		srv.ReadTimeout != 30*time.Second ||
		srv.WriteTimeout != 30*time.Second ||
		srv.IdleTimeout != 60*time.Second {
		t.Fatalf("unexpected server timeout configuration: %+v", srv)
	}
}

func TestRunCLI_UnknownCommandAndMissingSeedFlags(t *testing.T) {
	var stdout, stderr bytes.Buffer
	lookup := func(string) (string, bool) { return "", false }

	if err := run([]string{"unknown-cmd"}, lookup, &stdout, &stderr); err == nil {
		t.Fatal("expected unknown subcommand to fail")
	}
	if err := run([]string{"seed-user"}, lookup, &stdout, &stderr); err == nil {
		t.Fatal("expected seed-user without env/flags to fail")
	}
}
