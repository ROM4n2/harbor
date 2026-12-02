package media

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"harbor/server/internal/httperr"

	"github.com/gen2brain/webp"
)

func makeTestImage(w, h int) image.Image {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{R: uint8((x * 7) % 255), G: uint8((y * 5) % 255), B: 180, A: 255})
		}
	}
	return img
}

func encodePNG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("png.Encode: %v", err)
	}
	return buf.Bytes()
}

func encodeJPEG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85}); err != nil {
		t.Fatalf("jpeg.Encode: %v", err)
	}
	return buf.Bytes()
}

func encodeWebP(t *testing.T, img image.Image) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := webp.Encode(&buf, img, webp.Options{Quality: 80}); err != nil {
		t.Fatalf("webp.Encode: %v", err)
	}
	return buf.Bytes()
}

func assertValidWebPHeader(t *testing.T, data []byte) {
	t.Helper()
	if len(data) < 12 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WEBP" {
		t.Fatalf("expected RIFF/WEBP header, got %x", data[:min(12, len(data))])
	}
}

func TestProcessor_ValidPNGJPEGWebPAndThumbnailScaling(t *testing.T) {
	proc := NewProcessor(2, "Harbor Test")
	src := makeTestImage(1280, 640)

	cases := []struct {
		name  string
		bytes []byte
	}{
		{"png", encodePNG(t, src)},
		{"jpeg", encodeJPEG(t, src)},
		{"webp", encodeWebP(t, src)},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			res, err := proc.Process(context.Background(), bytes.NewReader(tc.bytes), 5<<20)
			if err != nil {
				t.Fatalf("Process(%s) failed: %v", tc.name, err)
			}
			assertValidWebPHeader(t, res.FullBytes)
			assertValidWebPHeader(t, res.ThumbBytes)
			if res.Width != 1280 || res.Height != 640 {
				t.Fatalf("full dimensions=%dx%d, want 1280x640", res.Width, res.Height)
			}
			if res.ThumbWidth != 640 || res.ThumbHeight != 320 {
				t.Fatalf("thumb dimensions=%dx%d, want 640x320", res.ThumbWidth, res.ThumbHeight)
			}
			if len(res.SHA256) != 64 {
				t.Fatalf("expected 64-char sha256 hex, got %q", res.SHA256)
			}
			if res.MimeType != "image/webp" {
				t.Fatalf("MimeType=%q, want image/webp", res.MimeType)
			}
		})
	}
}

func TestProcessor_RejectsSpoofedMagicBytesAndOversize(t *testing.T) {
	proc := NewProcessor(2, "")

	spoofed := []struct {
		name string
		data []byte
	}{
		{"svg", []byte(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`)},
		{"plain_text", []byte("not really a png file")},
		{"html", []byte("<!doctype html><html><body>hi</body></html>")},
	}
	for _, tc := range spoofed {
		t.Run("spoofed_"+tc.name, func(t *testing.T) {
			_, err := proc.Process(context.Background(), bytes.NewReader(tc.data), 1<<20)
			var appErr *httperr.AppError
			if !errors.As(err, &appErr) || appErr.Status != http.StatusUnsupportedMediaType {
				t.Fatalf("expected 415 UnsupportedMediaType, got %v", err)
			}
		})
	}

	validPNG := encodePNG(t, makeTestImage(100, 100))
	_, err := proc.Process(context.Background(), bytes.NewReader(validPNG), int64(len(validPNG)-1))
	var appErr *httperr.AppError
	if !errors.As(err, &appErr) || appErr.Status != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 PayloadTooLarge, got %v", err)
	}
}

func TestProcessor_BoundedConcurrencySemaphore(t *testing.T) {
	proc := NewProcessor(2, "")
	var active atomic.Int32
	var maxObserved atomic.Int32
	proc.testHookBeforeDecode = func() {
		cur := active.Add(1)
		for {
			prev := maxObserved.Load()
			if cur <= prev || maxObserved.CompareAndSwap(prev, cur) {
				break
			}
		}
		time.Sleep(20 * time.Millisecond)
		active.Add(-1)
	}

	payload := encodePNG(t, makeTestImage(120, 80))
	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := proc.Process(context.Background(), bytes.NewReader(payload), 1<<20); err != nil {
				t.Errorf("concurrent Process failed: %v", err)
			}
		}()
	}
	wg.Wait()

	if maxObserved.Load() > 2 {
		t.Fatalf("concurrency exceeded cap=2: observed %d", maxObserved.Load())
	}
	if maxObserved.Load() == 0 {
		t.Fatal("expected testHookBeforeDecode to run")
	}
}
