package media

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLocalStore_SaveMoveVisibilityAndTraversalGuard(t *testing.T) {
	root := t.TempDir()
	store, err := NewLocalStore(root)
	if err != nil {
		t.Fatalf("NewLocalStore failed: %v", err)
	}

	ctx := context.Background()
	saved, err := store.Save(ctx, "private", "asset-1", []byte("webp-full"), []byte("webp-thumb"))
	if err != nil {
		t.Fatalf("Save failed: %v", err)
	}
	if !strings.HasPrefix(saved.FullKey, "private/") || !strings.HasPrefix(saved.ThumbKey, "private/") {
		t.Fatalf("expected private/ prefix keys, got %+v", saved)
	}

	privFullPath := filepath.Join(root, filepath.FromSlash(saved.FullKey))
	if _, err := os.Stat(privFullPath); err != nil {
		t.Fatalf("expected private file on disk: %v", err)
	}

	// Path traversal attempts must be rejected
	if _, err := store.Save(ctx, "private", "../escape", []byte("a"), []byte("b")); err == nil {
		t.Fatal("expected path traversal assetID to be rejected")
	}
	if err := store.Delete(ctx, "../../etc/passwd"); err == nil {
		t.Fatal("expected path traversal delete key to be rejected")
	}
	if _, err := store.MoveVisibility(ctx, "private", "public", "../evil.webp", saved.ThumbKey); err == nil {
		t.Fatal("expected path traversal MoveVisibility key to be rejected")
	}

	// Move private -> public
	moved, err := store.MoveVisibility(ctx, "private", "public", saved.FullKey, saved.ThumbKey)
	if err != nil {
		t.Fatalf("MoveVisibility failed: %v", err)
	}
	if !strings.HasPrefix(moved.FullKey, "public/") || !strings.HasPrefix(moved.ThumbKey, "public/") {
		t.Fatalf("expected public/ keys after move, got %+v", moved)
	}
	if _, err := os.Stat(privFullPath); !os.IsNotExist(err) {
		t.Fatalf("expected old private file to be removed, stat err=%v", err)
	}
	pubFullPath := filepath.Join(root, filepath.FromSlash(moved.FullKey))
	if _, err := os.Stat(pubFullPath); err != nil {
		t.Fatalf("expected moved public file on disk: %v", err)
	}

	// Delete removes public files cleanly
	if err := store.Delete(ctx, moved.FullKey, moved.ThumbKey); err != nil {
		t.Fatalf("Delete failed: %v", err)
	}
	if _, err := os.Stat(pubFullPath); !os.IsNotExist(err) {
		t.Fatalf("expected deleted file to be gone, stat err=%v", err)
	}
}

func TestLocalStore_CancelledContextCleansOrphanFiles(t *testing.T) {
	root := t.TempDir()
	store, err := NewLocalStore(root)
	if err != nil {
		t.Fatalf("NewLocalStore failed: %v", err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	hookTriggered := false
	store.testHookAfterFullWrite = func() {
		hookTriggered = true
		// Verify full file was physically written before mid-flight cancellation.
		if _, statErr := os.Stat(filepath.Join(root, "private", "orphan-asset.webp")); statErr != nil {
			t.Errorf("expected full file to exist before cancel: %v", statErr)
		}
		cancel()
	}

	_, err = store.Save(ctx, "private", "orphan-asset", []byte("full"), []byte("thumb"))
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("expected context.Canceled on mid-flight Save cancellation, got %v", err)
	}
	if !hookTriggered {
		t.Fatal("expected testHookAfterFullWrite to fire")
	}

	// Ensure WithoutCancel removed full orphan file and no .tmp-* files remain under root/private.
	entries, err := os.ReadDir(filepath.Join(root, "private"))
	if err != nil {
		t.Fatalf("ReadDir private failed: %v", err)
	}
	if len(entries) != 0 {
		t.Fatalf("expected zero orphan files in private/, found %d", len(entries))
	}
}

func TestLocalStore_MoveVisibilityRollsBackOnSecondFailure(t *testing.T) {
	root := t.TempDir()
	store, err := NewLocalStore(root)
	if err != nil {
		t.Fatalf("NewLocalStore failed: %v", err)
	}

	ctx := context.Background()
	saved, err := store.Save(ctx, "private", "asset-rb", []byte("full"), []byte("thumb"))
	if err != nil {
		t.Fatalf("Save failed: %v", err)
	}

	store.testHookBeforeThumbMove = func() error {
		return errors.New("simulated thumb rename error")
	}
	if _, err := store.MoveVisibility(ctx, "private", "public", saved.FullKey, saved.ThumbKey); err == nil {
		t.Fatal("expected MoveVisibility to fail on second file")
	}

	// Full file must be rolled back to private/ and absent from public/.
	if _, err := os.Stat(filepath.Join(root, filepath.FromSlash(saved.FullKey))); err != nil {
		t.Fatalf("expected full file rolled back to private/: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "public", "asset-rb.webp")); !os.IsNotExist(err) {
		t.Fatalf("expected no leaked full file in public/, stat err=%v", err)
	}
}
