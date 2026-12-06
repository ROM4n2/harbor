package media

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"io"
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

type trackingReader struct {
	r           io.Reader
	readStarted atomic.Bool
}

func (tr *trackingReader) Read(p []byte) (int, error) {
	tr.readStarted.Store(true)
	return tr.r.Read(p)
}

func TestProcessor_AcquiresSemaphoreBeforeReadingStream(t *testing.T) {
	proc := NewProcessor(1, "")
	inFirst := make(chan struct{})
	releaseFirst := make(chan struct{})
	var firstOnce sync.Once
	proc.testHookBeforeDecode = func() {
		firstOnce.Do(func() {
			close(inFirst)
			<-releaseFirst
		})
	}

	payload := encodePNG(t, makeTestImage(64, 64))
	firstDone := make(chan error, 1)
	go func() {
		_, err := proc.Process(context.Background(), bytes.NewReader(payload), 1<<20)
		firstDone <- err
	}()

	<-inFirst

	secondReader := &trackingReader{r: bytes.NewReader(payload)}
	secondDone := make(chan error, 1)
	go func() {
		_, err := proc.Process(context.Background(), secondReader, 1<<20)
		secondDone <- err
	}()

	time.Sleep(40 * time.Millisecond)
	if secondReader.readStarted.Load() {
		close(releaseFirst)
		<-firstDone
		<-secondDone
		t.Fatal("second Process called Read before acquiring semaphore slot")
	}

	close(releaseFirst)
	if err := <-firstDone; err != nil {
		t.Fatalf("first Process failed: %v", err)
	}
	if err := <-secondDone; err != nil {
		t.Fatalf("second Process failed: %v", err)
	}
	if !secondReader.readStarted.Load() {
		t.Fatal("expected second reader to be read once semaphore was released")
	}
}

func makeQuadrantImage(w, h int) image.Image {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var c color.RGBA
			switch {
			case x < w/2 && y < h/2:
				c = color.RGBA{R: 240, G: 20, B: 20, A: 255} // TL: red
			case x >= w/2 && y < h/2:
				c = color.RGBA{R: 20, G: 220, B: 20, A: 255} // TR: green
			case x < w/2 && y >= h/2:
				c = color.RGBA{R: 20, G: 20, B: 240, A: 255} // BL: blue
			default:
				c = color.RGBA{R: 240, G: 230, B: 20, A: 255} // BR: yellow
			}
			img.SetRGBA(x, y, c)
		}
	}
	return img
}

func injectJPEGExifOrientation(t *testing.T, jpegData []byte, orientation uint16, bigEndian bool) []byte {
	t.Helper()
	if len(jpegData) < 2 || jpegData[0] != 0xFF || jpegData[1] != 0xD8 {
		t.Fatal("invalid JPEG SOI")
	}
	var order binary.ByteOrder = binary.LittleEndian
	endianTag := []byte("II")
	if bigEndian {
		order = binary.BigEndian
		endianTag = []byte("MM")
	}

	// Build minimal TIFF with IFD0 at offset 8 containing 1 entry (Tag 0x0112 SHORT count=1).
	tiff := make([]byte, 8+2+12+4)
	copy(tiff[0:2], endianTag)
	order.PutUint16(tiff[2:4], 42)
	order.PutUint32(tiff[4:8], 8)  // IFD0 offset
	order.PutUint16(tiff[8:10], 1) // 1 entry
	// Entry at offset 10
	order.PutUint16(tiff[10:12], 0x0112) // Orientation tag
	order.PutUint16(tiff[12:14], 3)      // SHORT
	order.PutUint32(tiff[14:18], 1)      // count=1
	order.PutUint16(tiff[18:20], orientation)
	// Next IFD offset = 0 (already zeroed)

	payload := append([]byte("Exif\x00\x00"), tiff...)
	segLen := uint16(len(payload) + 2)

	var out bytes.Buffer
	out.Write(jpegData[:2])
	out.Write([]byte{0xFF, 0xE1, byte(segLen >> 8), byte(segLen)})
	out.Write(payload)
	out.Write(jpegData[2:])
	return out.Bytes()
}

func classifyPixelColor(c color.Color) string {
	r16, g16, b16, _ := c.RGBA()
	r, g, b := r16>>8, g16>>8, b16>>8
	switch {
	case r > 170 && g < 90 && b < 90:
		return "red"
	case g > 160 && r < 90 && b < 90:
		return "green"
	case b > 170 && r < 90 && g < 90:
		return "blue"
	case r > 170 && g > 160 && b < 90:
		return "yellow"
	default:
		return "other"
	}
}

func TestProcessor_JPEGExifOrientation6And3PixelTransforms(t *testing.T) {
	proc := NewProcessor(2, "")
	baseJPEG := encodeJPEG(t, makeQuadrantImage(64, 32))

	cases := []struct {
		name        string
		orientation uint16
		bigEndian   bool
		wantW       int
		wantH       int
		wantTL      string
		wantTR      string
		wantBL      string
		wantBR      string
	}{
		{
			name:        "orientation_6_little_endian_90cw",
			orientation: 6,
			bigEndian:   false,
			wantW:       32,
			wantH:       64,
			wantTL:      "blue",
			wantTR:      "red",
			wantBL:      "yellow",
			wantBR:      "green",
		},
		{
			name:        "orientation_6_big_endian_90cw",
			orientation: 6,
			bigEndian:   true,
			wantW:       32,
			wantH:       64,
			wantTL:      "blue",
			wantTR:      "red",
			wantBL:      "yellow",
			wantBR:      "green",
		},
		{
			name:        "orientation_3_180deg",
			orientation: 3,
			bigEndian:   false,
			wantW:       64,
			wantH:       32,
			wantTL:      "yellow",
			wantTR:      "blue",
			wantBL:      "green",
			wantBR:      "red",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			withExif := injectJPEGExifOrientation(t, baseJPEG, tc.orientation, tc.bigEndian)
			res, err := proc.Process(context.Background(), bytes.NewReader(withExif), 5<<20)
			if err != nil {
				t.Fatalf("Process failed: %v", err)
			}
			if res.Width != tc.wantW || res.Height != tc.wantH {
				t.Fatalf("dimensions = %dx%d, want %dx%d", res.Width, res.Height, tc.wantW, tc.wantH)
			}
			decoded, err := webp.Decode(bytes.NewReader(res.FullBytes))
			if err != nil {
				t.Fatalf("decode output webp: %v", err)
			}
			b := decoded.Bounds()
			if b.Dx() != tc.wantW || b.Dy() != tc.wantH {
				t.Fatalf("decoded webp bounds = %dx%d, want %dx%d", b.Dx(), b.Dy(), tc.wantW, tc.wantH)
			}

			gotTL := classifyPixelColor(decoded.At(b.Dx()/4, b.Dy()/4))
			gotTR := classifyPixelColor(decoded.At(3*b.Dx()/4, b.Dy()/4))
			gotBL := classifyPixelColor(decoded.At(b.Dx()/4, 3*b.Dy()/4))
			gotBR := classifyPixelColor(decoded.At(3*b.Dx()/4, 3*b.Dy()/4))

			if gotTL != tc.wantTL || gotTR != tc.wantTR || gotBL != tc.wantBL || gotBR != tc.wantBR {
				t.Fatalf("quadrants = (TL=%s, TR=%s, BL=%s, BR=%s), want (TL=%s, TR=%s, BL=%s, BR=%s)",
					gotTL, gotTR, gotBL, gotBR, tc.wantTL, tc.wantTR, tc.wantBL, tc.wantBR)
			}
		})
	}
}

func TestExifOrientation_AllTransformValuesAndMalformedSafety(t *testing.T) {
	// 3x2 image with unique R values encoding (sx, sy): R = sy*10 + sx + 1
	// Row 0: [1, 2, 3]
	// Row 1: [11, 12, 13]
	src := image.NewRGBA(image.Rect(0, 0, 3, 2))
	for sy := 0; sy < 2; sy++ {
		for sx := 0; sx < 3; sx++ {
			src.SetRGBA(sx, sy, color.RGBA{R: uint8(sy*10 + sx + 1), G: 0, B: 0, A: 255})
		}
	}

	cases := []struct {
		orient int
		want   [][]uint8
	}{
		{1, [][]uint8{{1, 2, 3}, {11, 12, 13}}},
		{2, [][]uint8{{3, 2, 1}, {13, 12, 11}}},
		{3, [][]uint8{{13, 12, 11}, {3, 2, 1}}},
		{4, [][]uint8{{11, 12, 13}, {1, 2, 3}}},
		{5, [][]uint8{{1, 11}, {2, 12}, {3, 13}}},
		{6, [][]uint8{{11, 1}, {12, 2}, {13, 3}}},
		{7, [][]uint8{{13, 3}, {12, 2}, {11, 1}}},
		{8, [][]uint8{{3, 13}, {2, 12}, {1, 11}}},
	}

	for _, tc := range cases {
		dst := applyOrientation(src, tc.orient)
		wantH := len(tc.want)
		wantW := len(tc.want[0])
		if dst.Bounds().Dx() != wantW || dst.Bounds().Dy() != wantH {
			t.Fatalf("orient=%d bounds=%dx%d, want %dx%d", tc.orient, dst.Bounds().Dx(), dst.Bounds().Dy(), wantW, wantH)
		}
		for y := 0; y < wantH; y++ {
			for x := 0; x < wantW; x++ {
				r16, _, _, _ := dst.At(x, y).RGBA()
				got := uint8(r16 >> 8)
				if got != tc.want[y][x] {
					t.Fatalf("orient=%d pixel(%d,%d)=%d, want %d", tc.orient, x, y, got, tc.want[y][x])
				}
			}
		}
	}

	// Malformed or truncated inputs must return 1 without panicking.
	malformed := [][]byte{
		nil,
		{},
		{0xFF, 0xD8},
		{0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x01},
		{0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x20, 'E', 'x', 'i', 'f', 0, 0, 'X', 'X'},
		{0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x12, 'E', 'x', 'i', 'f', 0, 0, 'I', 'I', 42, 0, 0xFF, 0xFF, 0xFF, 0x7F},
	}
	for i, raw := range malformed {
		if got := parseJPEGExifOrientation(raw); got != 1 {
			t.Fatalf("malformed[%d] orientation=%d, want 1", i, got)
		}
	}
}
