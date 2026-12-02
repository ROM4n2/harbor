package media

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// SavedMedia records relative object keys inside MediaStore.
type SavedMedia struct {
	FullKey  string
	ThumbKey string
}

// MediaStore abstracts physical media storage (local volume in M2, R2/OSS in future).
type MediaStore interface {
	Save(ctx context.Context, visibility, assetID string, fullBytes, thumbBytes []byte) (SavedMedia, error)
	MoveVisibility(ctx context.Context, fromVis, toVis, fullKey, thumbKey string) (SavedMedia, error)
	Delete(ctx context.Context, keys ...string) error
}

// LocalStore stores WebP files under <root>/public and <root>/private with atomic writes.
type LocalStore struct {
	root                     string
	testHookAfterFullWrite   func()
	testHookBeforeThumbMove  func() error
}

// NewLocalStore initializes public/ and private/ directories under root.
func NewLocalStore(root string) (*LocalStore, error) {
	clean := filepath.Clean(root)
	if clean == "." || clean == "" {
		return nil, errors.New("media root must not be empty")
	}
	absRoot, err := filepath.Abs(clean)
	if err != nil {
		return nil, fmt.Errorf("resolve media root: %w", err)
	}
	for _, sub := range []string{"public", "private"} {
		if err := os.MkdirAll(filepath.Join(absRoot, sub), 0o755); err != nil {
			return nil, fmt.Errorf("create media subdir %s: %w", sub, err)
		}
	}
	return &LocalStore{root: absRoot}, nil
}

// Save atomically writes full and thumbnail WebP payloads under public/ or private/.
func (s *LocalStore) Save(ctx context.Context, visibility, assetID string, fullBytes, thumbBytes []byte) (SavedMedia, error) {
	if err := validateVisibility(visibility); err != nil {
		return SavedMedia{}, err
	}
	if err := validateSegment(assetID); err != nil {
		return SavedMedia{}, err
	}
	if ctx.Err() != nil {
		return SavedMedia{}, ctx.Err()
	}

	fullKey := fmt.Sprintf("%s/%s.webp", visibility, assetID)
	thumbKey := fmt.Sprintf("%s/%s_thumb.webp", visibility, assetID)

	fullPath, err := s.resolveKey(fullKey)
	if err != nil {
		return SavedMedia{}, err
	}
	thumbPath, err := s.resolveKey(thumbKey)
	if err != nil {
		return SavedMedia{}, err
	}

	if err := writeAtomic(ctx, fullPath, fullBytes); err != nil {
		return SavedMedia{}, err
	}
	if s.testHookAfterFullWrite != nil {
		s.testHookAfterFullWrite()
	}
	if err := writeAtomic(ctx, thumbPath, thumbBytes); err != nil {
		_ = removeIfExists(context.WithoutCancel(ctx), fullPath)
		return SavedMedia{}, err
	}
	if ctx.Err() != nil {
		cleanupCtx := context.WithoutCancel(ctx)
		_ = removeIfExists(cleanupCtx, fullPath)
		_ = removeIfExists(cleanupCtx, thumbPath)
		return SavedMedia{}, ctx.Err()
	}

	return SavedMedia{FullKey: fullKey, ThumbKey: thumbKey}, nil
}

// MoveVisibility atomically moves full and thumbnail files between public/ and private/.
func (s *LocalStore) MoveVisibility(ctx context.Context, fromVis, toVis, fullKey, thumbKey string) (SavedMedia, error) {
	if err := validateVisibility(fromVis); err != nil {
		return SavedMedia{}, err
	}
	if err := validateVisibility(toVis); err != nil {
		return SavedMedia{}, err
	}
	if err := validateKeyPrefix(fromVis, fullKey); err != nil {
		return SavedMedia{}, err
	}
	if err := validateKeyPrefix(fromVis, thumbKey); err != nil {
		return SavedMedia{}, err
	}

	if fromVis == toVis {
		return SavedMedia{FullKey: fullKey, ThumbKey: thumbKey}, nil
	}
	if ctx.Err() != nil {
		return SavedMedia{}, ctx.Err()
	}

	newFullKey := toVis + "/" + strings.TrimPrefix(fullKey, fromVis+"/")
	newThumbKey := toVis + "/" + strings.TrimPrefix(thumbKey, fromVis+"/")

	srcFull, err := s.resolveKey(fullKey)
	if err != nil {
		return SavedMedia{}, err
	}
	srcThumb, err := s.resolveKey(thumbKey)
	if err != nil {
		return SavedMedia{}, err
	}
	dstFull, err := s.resolveKey(newFullKey)
	if err != nil {
		return SavedMedia{}, err
	}
	dstThumb, err := s.resolveKey(newThumbKey)
	if err != nil {
		return SavedMedia{}, err
	}

	if err := os.Rename(srcFull, dstFull); err != nil {
		return SavedMedia{}, fmt.Errorf("move full media: %w", err)
	}
	if s.testHookBeforeThumbMove != nil {
		if hookErr := s.testHookBeforeThumbMove(); hookErr != nil {
			_ = os.Rename(dstFull, srcFull)
			return SavedMedia{}, hookErr
		}
	}
	if err := os.Rename(srcThumb, dstThumb); err != nil {
		_ = os.Rename(dstFull, srcFull)
		return SavedMedia{}, fmt.Errorf("move thumb media: %w", err)
	}
	return SavedMedia{FullKey: newFullKey, ThumbKey: newThumbKey}, nil
}

// Delete removes stored media objects, rejecting any path traversal outside MediaRoot.
func (s *LocalStore) Delete(_ context.Context, keys ...string) error {
	for _, key := range keys {
		if strings.TrimSpace(key) == "" {
			continue
		}
		if err := validateAnyVisibilityKey(key); err != nil {
			return err
		}
		path, err := s.resolveKey(key)
		if err != nil {
			return err
		}
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return fmt.Errorf("remove media %q: %w", key, err)
		}
	}
	return nil
}

func (s *LocalStore) resolveKey(key string) (string, error) {
	if strings.Contains(key, "\\") || strings.HasPrefix(key, "/") || strings.Contains(key, "..") {
		return "", fmt.Errorf("unsafe media key %q", key)
	}
	joined := filepath.Join(s.root, filepath.FromSlash(key))
	rel, err := filepath.Rel(s.root, joined)
	if err != nil || strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
		return "", fmt.Errorf("media key escapes root: %q", key)
	}
	return joined, nil
}

func writeAtomic(ctx context.Context, dstPath string, data []byte) error {
	dir := filepath.Dir(dstPath)
	tmp, err := os.CreateTemp(dir, ".tmp-*.webp")
	if err != nil {
		return fmt.Errorf("create temp media file: %w", err)
	}
	tmpPath := tmp.Name()
	cleanup := func() {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
	}

	if _, err := tmp.Write(data); err != nil {
		cleanup()
		return fmt.Errorf("write temp media file: %w", err)
	}
	if err := tmp.Chmod(0o644); err != nil {
		cleanup()
		return fmt.Errorf("chmod temp media file: %w", err)
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("close temp media file: %w", err)
	}
	if ctx.Err() != nil {
		_ = os.Remove(tmpPath)
		return ctx.Err()
	}
	if err := os.Rename(tmpPath, dstPath); err != nil {
		_ = os.Remove(tmpPath)
		return fmt.Errorf("commit media file: %w", err)
	}
	return nil
}

func removeIfExists(_ context.Context, path string) error {
	if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}

func validateVisibility(vis string) error {
	if vis != "public" && vis != "private" {
		return fmt.Errorf("invalid visibility %q: must be public or private", vis)
	}
	return nil
}

func validateSegment(seg string) error {
	if seg == "" || seg == "." || seg == ".." || strings.ContainsAny(seg, "/\\\x00") {
		return fmt.Errorf("invalid asset identifier %q", seg)
	}
	return nil
}

func validateKeyPrefix(vis, key string) error {
	if !strings.HasPrefix(key, vis+"/") {
		return fmt.Errorf("key %q does not match visibility %q", key, vis)
	}
	return validateAnyVisibilityKey(key)
}

func validateAnyVisibilityKey(key string) error {
	if !strings.HasPrefix(key, "public/") && !strings.HasPrefix(key, "private/") {
		return fmt.Errorf("key %q must be under public/ or private/", key)
	}
	if strings.Contains(key, "..") || strings.ContainsAny(key, "\\\x00") {
		return fmt.Errorf("unsafe media key %q", key)
	}
	return nil
}
