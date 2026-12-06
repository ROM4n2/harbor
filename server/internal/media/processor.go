package media

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	_ "image/jpeg"
	_ "image/png"
	"io"

	"harbor/server/internal/httperr"

	"github.com/gen2brain/webp"
	xdraw "golang.org/x/image/draw"
	"golang.org/x/image/font"
	"golang.org/x/image/font/basicfont"
	"golang.org/x/image/math/fixed"
)

const (
	// ThumbMaxDimension bounds thumbnail width and height while preserving aspect ratio.
	ThumbMaxDimension = 640
	maxImageDimension = 12000
	maxTotalPixels    = 64_000_000
	fullWebPQuality   = 85
	thumbWebPQuality  = 80
)

// ProcessedImage contains the transcoded WebP full and thumbnail payloads plus metadata.
type ProcessedImage struct {
	FullBytes   []byte
	ThumbBytes  []byte
	Width       int
	Height      int
	ThumbWidth  int
	ThumbHeight int
	SHA256      string
	MimeType    string
}

// Processor decodes, validates, optionally watermarks, and encodes uploaded images as WebP.
type Processor struct {
	sem                  chan struct{}
	watermarkText        string
	testHookBeforeDecode func()
}

// NewProcessor constructs a bounded-concurrency image processor.
func NewProcessor(concurrency int, watermarkText string) *Processor {
	if concurrency <= 0 {
		concurrency = 2
	}
	return &Processor{
		sem:           make(chan struct{}, concurrency),
		watermarkText: watermarkText,
	}
}

// Process validates size and magic bytes, then transcodes full + thumbnail WebP images.
func (p *Processor) Process(ctx context.Context, r io.Reader, maxBytes int64) (*ProcessedImage, error) {
	if r == nil {
		return nil, httperr.BadRequest("missing_file", "image payload is required", nil)
	}
	if maxBytes <= 0 {
		return nil, httperr.Internal("invalid upload byte limit", nil)
	}

	select {
	case p.sem <- struct{}{}:
		defer func() { <-p.sem }()
	case <-ctx.Done():
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return nil, httperr.ServiceUnavailable("media_decode_timeout", "image processing timed out", ctx.Err())
		}
		return nil, httperr.BadRequest("upload_canceled", "upload canceled", ctx.Err())
	}

	raw, err := io.ReadAll(io.LimitReader(r, maxBytes+1))
	if err != nil {
		return nil, httperr.BadRequest("read_upload_failed", "failed to read upload stream", err)
	}
	if int64(len(raw)) > maxBytes {
		return nil, httperr.PayloadTooLarge("image exceeds maximum allowed upload size", nil)
	}

	detectedType, ok := detectSupportedMagic(raw)
	if !ok {
		return nil, httperr.UnsupportedMediaType("only PNG, JPEG, and WebP images are supported", nil)
	}

	if p.testHookBeforeDecode != nil {
		p.testHookBeforeDecode()
	}

	cfg, err := decodeImageConfig(raw, detectedType)
	if err != nil {
		return nil, httperr.UnsupportedMediaType("invalid or corrupted image header", err)
	}
	if cfg.Width <= 0 || cfg.Height <= 0 || cfg.Width > maxImageDimension || cfg.Height > maxImageDimension || int64(cfg.Width)*int64(cfg.Height) > maxTotalPixels {
		return nil, httperr.UnsupportedMediaType("image dimensions exceed safety limits", nil)
	}

	img, err := decodeImage(raw, detectedType)
	if err != nil {
		return nil, httperr.UnsupportedMediaType("failed to decode image", err)
	}

	fullImg := img
	if p.watermarkText != "" {
		fullImg = applyWatermark(img, p.watermarkText)
	}

	fullBytes, err := encodeWebPBytes(fullImg, fullWebPQuality)
	if err != nil {
		return nil, httperr.Internal("failed to encode WebP image", err)
	}

	thumbImg, thumbW, thumbH := buildThumbnail(fullImg, ThumbMaxDimension)
	thumbBytes, err := encodeWebPBytes(thumbImg, thumbWebPQuality)
	if err != nil {
		return nil, httperr.Internal("failed to encode WebP thumbnail", err)
	}

	sum := sha256.Sum256(fullBytes)
	return &ProcessedImage{
		FullBytes:   fullBytes,
		ThumbBytes:  thumbBytes,
		Width:       img.Bounds().Dx(),
		Height:      img.Bounds().Dy(),
		ThumbWidth:  thumbW,
		ThumbHeight: thumbH,
		SHA256:      hex.EncodeToString(sum[:]),
		MimeType:    "image/webp",
	}, nil
}

func detectSupportedMagic(raw []byte) (string, bool) {
	if len(raw) >= 8 && bytes.Equal(raw[:8], []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}) {
		return "image/png", true
	}
	if len(raw) >= 3 && raw[0] == 0xff && raw[1] == 0xd8 && raw[2] == 0xff {
		return "image/jpeg", true
	}
	if len(raw) >= 12 && string(raw[:4]) == "RIFF" && string(raw[8:12]) == "WEBP" {
		return "image/webp", true
	}
	return "", false
}

func decodeImageConfig(raw []byte, mime string) (image.Config, error) {
	if mime == "image/webp" {
		return webp.DecodeConfig(bytes.NewReader(raw))
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(raw))
	return cfg, err
}

func decodeImage(raw []byte, mime string) (image.Image, error) {
	if mime == "image/webp" {
		return webp.Decode(bytes.NewReader(raw), webp.Options{AutoRotate: true})
	}
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	if mime == "image/jpeg" {
		if orient := parseJPEGExifOrientation(raw); orient > 1 {
			img = applyOrientation(img, orient)
		}
	}
	return img, nil
}

func encodeWebPBytes(img image.Image, quality int) ([]byte, error) {
	var buf bytes.Buffer
	if err := webp.Encode(&buf, img, webp.Options{Quality: quality, Method: webp.DefaultMethod}); err != nil {
		return nil, fmt.Errorf("webp encode: %w", err)
	}
	return buf.Bytes(), nil
}

func buildThumbnail(src image.Image, maxDim int) (image.Image, int, int) {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= maxDim && h <= maxDim {
		return src, w, h
	}

	var targetW, targetH int
	if w >= h {
		targetW = maxDim
		targetH = max(1, int(float64(h)*float64(maxDim)/float64(w)))
	} else {
		targetH = maxDim
		targetW = max(1, int(float64(w)*float64(maxDim)/float64(h)))
	}

	dst := image.NewRGBA(image.Rect(0, 0, targetW, targetH))
	xdraw.CatmullRom.Scale(dst, dst.Bounds(), src, b, xdraw.Over, nil)
	return dst, targetW, targetH
}

func applyWatermark(src image.Image, label string) image.Image {
	b := src.Bounds()
	rgba := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(rgba, rgba.Bounds(), src, b.Min, draw.Src)

	face := basicfont.Face7x13
	textWidth := font.MeasureString(face, label).Ceil()
	x := max(8, b.Dx()-textWidth-12)
	y := max(18, b.Dy()-12)

	d := &font.Drawer{
		Dst:  rgba,
		Src:  image.NewUniform(color.RGBA{R: 255, G: 255, B: 255, A: 140}),
		Face: face,
		Dot:  fixed.P(x, y),
	}
	d.DrawString(label)
	return rgba
}
