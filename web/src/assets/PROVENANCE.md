# Web Asset Provenance

Every shipping raster and self-hosted font binary under `web/src/assets/` is documented below per Harbor's Impeccable Surface Brief `FINISH` contract (`seed:de4d6261e39f6186`, locked world `clay-ceramics-fracture-glaze-river-shelf`).

## Shipping Raster Plates

- **`web/src/assets/cobalt-glaze-plate.webp`** (`1152x496` WebP, ~44 KB)
  - **Role**: Primary hero centerpiece plate on Apex Portal (`/`), depicting three unglazed stoneware vessels linked by a high-fired cobalt oxide glaze river on a `#F2F1EC` speckled kiln shelf (echoing Harbor's three isolated subdomains).
  - **Provenance**: Generated bespoke for Harbor M4 via Antigravity `image-generator` (2026-12-03), cropped to `1152x496` panoramic ratio, white-balanced to exact Shelf `#F2F1EC` (`rgb(242, 241, 236)`), and encoded to lossless-quality WebP (`quality=86, method=6`) for Vite `/assets/` immutable caching.
  - **Rights & Constraints**: Original project asset; contains zero text, trademarks, or third-party watermarks. Never overlaid onto `art.` uploaded artworks (Neutral Matboard Rule).

## Self-Hosted Typography (`web/src/assets/fonts/`)

Fetched on 2026-12-03 via `.agents/skills/impeccable/scripts/impeccable font-fetch` from Google Fonts and bundled through Vite `/assets/` (`Cache-Control: public, immutable`):

- `barlow-condensed-500-latin.woff2` / `barlow-condensed-500-latin-ext.woff2` (Barlow Condensed 500, SIL Open Font License 1.1)
- `barlow-condensed-700-latin.woff2` / `barlow-condensed-700-latin-ext.woff2` (Barlow Condensed 700, SIL Open Font License 1.1)
- `jetbrains-mono-latin.woff2` / `jetbrains-mono-latin-ext.woff2` (JetBrains Mono variable 400–600, SIL Open Font License 1.1)
