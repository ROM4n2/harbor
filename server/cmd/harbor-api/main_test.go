package main

import (
	"bytes"
	"io"
	"net/http"
	"testing"
	"time"

	"harbor/server/internal/config"

	"github.com/gin-gonic/gin"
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

func TestRunServeSetsGinReleaseMode(t *testing.T) {
	original := gin.Mode()
	t.Cleanup(func() { gin.SetMode(original) })

	lookup := func(string) (string, bool) { return "", false }
	if err := runServe(lookup, io.Discard); err == nil {
		t.Fatal("expected runServe to fail without configuration")
	}
	if got := gin.Mode(); got != gin.ReleaseMode {
		t.Fatalf("gin.Mode() = %q, want %q", got, gin.ReleaseMode)
	}
}
