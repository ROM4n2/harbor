package media

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/draw"
)

const (
	exifOrientationTag   uint16 = 0x0112
	exifTypeShort        uint16 = 3
	tiffMagic            uint16 = 42
	jpegMarkerPrefix     byte   = 0xFF
	jpegMarkerSOI        byte   = 0xD8
	jpegMarkerEOI        byte   = 0xD9
	jpegMarkerSOS        byte   = 0xDA
	jpegMarkerAPP1       byte   = 0xE1
	jpegMarkerTEM        byte   = 0x01
	jpegMarkerRST0       byte   = 0xD0
	jpegMarkerRST7       byte   = 0xD7
	minTIFFHeaderBytes          = 8
	ifdEntryBytes               = 12
	maxScannedIFDEntries        = 256
)

var exifApp1Header = []byte("Exif\x00\x00")

// parseJPEGExifOrientation extracts EXIF Orientation (Tag 0x0112, values 1..8)
// from a JPEG APP1 EXIF segment using only the Go standard library.
// Returns 1 (normal) when absent, malformed, or out of range.
func parseJPEGExifOrientation(raw []byte) int {
	if len(raw) < 4 || raw[0] != jpegMarkerPrefix || raw[1] != jpegMarkerSOI {
		return 1
	}

	pos := 2
	for pos < len(raw) {
		if raw[pos] != jpegMarkerPrefix {
			return 1
		}
		for pos < len(raw) && raw[pos] == jpegMarkerPrefix {
			pos++
		}
		if pos >= len(raw) {
			return 1
		}
		marker := raw[pos]
		pos++

		if marker == jpegMarkerSOS || marker == jpegMarkerEOI {
			return 1
		}
		if marker == jpegMarkerTEM || marker == jpegMarkerSOI || (marker >= jpegMarkerRST0 && marker <= jpegMarkerRST7) {
			continue
		}

		if pos+2 > len(raw) {
			return 1
		}
		segLen := int(binary.BigEndian.Uint16(raw[pos : pos+2]))
		if segLen < 2 || pos+segLen > len(raw) {
			return 1
		}
		payload := raw[pos+2 : pos+segLen]
		pos += segLen

		if marker == jpegMarkerAPP1 && len(payload) >= len(exifApp1Header)+minTIFFHeaderBytes && bytes.HasPrefix(payload, exifApp1Header) {
			if orient := parseTIFFOrientation(payload[len(exifApp1Header):]); orient >= 1 && orient <= 8 {
				return orient
			}
		}
	}
	return 1
}

func parseTIFFOrientation(tiff []byte) int {
	if len(tiff) < minTIFFHeaderBytes {
		return 1
	}

	var order binary.ByteOrder
	switch {
	case tiff[0] == 'I' && tiff[1] == 'I':
		order = binary.LittleEndian
	case tiff[0] == 'M' && tiff[1] == 'M':
		order = binary.BigEndian
	default:
		return 1
	}

	if order.Uint16(tiff[2:4]) != tiffMagic {
		return 1
	}

	ifdOffset := order.Uint32(tiff[4:8])
	if uint64(ifdOffset)+2 > uint64(len(tiff)) {
		return 1
	}
	off := int(ifdOffset)
	numEntries := int(order.Uint16(tiff[off : off+2]))
	off += 2

	if numEntries > maxScannedIFDEntries {
		numEntries = maxScannedIFDEntries
	}

	for i := 0; i < numEntries; i++ {
		if off+ifdEntryBytes > len(tiff) {
			return 1
		}
		entry := tiff[off : off+ifdEntryBytes]
		off += ifdEntryBytes

		tag := order.Uint16(entry[0:2])
		if tag != exifOrientationTag {
			continue
		}
		fieldType := order.Uint16(entry[2:4])
		count := order.Uint32(entry[4:8])
		if fieldType != exifTypeShort || count != 1 {
			return 1
		}
		val := int(order.Uint16(entry[8:10]))
		if val >= 1 && val <= 8 {
			return val
		}
		return 1
	}
	return 1
}

// applyOrientation transforms src according to EXIF Orientation (1..8).
func applyOrientation(src image.Image, orientation int) image.Image {
	if src == nil || orientation <= 1 || orientation > 8 {
		return src
	}

	rgba := toNormalizedRGBA(src)
	w := rgba.Bounds().Dx()
	h := rgba.Bounds().Dy()

	dstW, dstH := w, h
	if orientation >= 5 && orientation <= 8 {
		dstW, dstH = h, w
	}
	dst := image.NewRGBA(image.Rect(0, 0, dstW, dstH))

	for sy := 0; sy < h; sy++ {
		srcRowOff := sy * rgba.Stride
		for sx := 0; sx < w; sx++ {
			var dx, dy int
			switch orientation {
			case 2: // Mirror horizontal
				dx, dy = w-1-sx, sy
			case 3: // Rotate 180
				dx, dy = w-1-sx, h-1-sy
			case 4: // Mirror vertical
				dx, dy = sx, h-1-sy
			case 5: // Mirror horizontal + rotate 270 CW (transpose)
				dx, dy = sy, sx
			case 6: // Rotate 90 CW
				dx, dy = h-1-sy, sx
			case 7: // Mirror horizontal + rotate 90 CW (transverse)
				dx, dy = h-1-sy, w-1-sx
			case 8: // Rotate 270 CW (90 CCW)
				dx, dy = sy, w-1-sx
			}
			srcOff := srcRowOff + sx*4
			dstOff := dy*dst.Stride + dx*4
			copy(dst.Pix[dstOff:dstOff+4], rgba.Pix[srcOff:srcOff+4])
		}
	}
	return dst
}

func toNormalizedRGBA(src image.Image) *image.RGBA {
	b := src.Bounds()
	if existing, ok := src.(*image.RGBA); ok && b.Min.X == 0 && b.Min.Y == 0 {
		return existing
	}
	dst := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(dst, dst.Bounds(), src, b.Min, draw.Src)
	return dst
}
