# Web Asset Provenance

Every shipping raster plate and self-hosted font binary in `web/` is documented below.

## Shipping Architectural Plates (`web/public/plates/`)

Clean text-free photographic WebP plates served statically via `/plates/*.webp` (all strictly under the 500 KB repository hygiene cap and 2C4G first-screen budgets: desktop ≤ 180 KB, mobile ≤ 90 KB):

- **`web/public/plates/home-desktop.webp`** (`1376x768` WebP, 67 KB): Harbor terminal twilight elevation for Apex `/` desktop portal.
- **`web/public/plates/home-mobile.webp`** (`768x1376` WebP, 67 KB): Vertical Harbor terminal elevation for Apex `/` 375px mobile portal.
- **`web/public/plates/cv-desktop.webp`** (`1376x768` WebP, 43 KB): BERTH 01 Tower Command Bridge overlooking twilight harbor cranes with 3 tilted console bays for `/cv`.
- **`web/public/plates/art-desktop.webp`** (`1376x768` WebP, 74 KB): BERTH 02 raw concrete museum corridor with 4 neutral wall hanging planes for `art.`.
- **`web/public/plates/space-desktop.webp`** (`1376x768` WebP, 132 KB): 90° overhead concrete curatorial desk with left metal ruler and grayscale calibration strip for `space.`.

All 5 plates contain zero baked text, trademarks, or third-party watermarks. Interactive overlays map strictly via `web/src/config/geometry-manifest.json` inside synchronized `ViewportStage` containers.

## Self-Hosted Typography (`web/src/assets/fonts/`)

Bundled through Vite `/assets/` (`Cache-Control: public, immutable`):

- `barlow-condensed-500-latin.woff2` / `barlow-condensed-500-latin-ext.woff2` (Barlow Condensed 500, SIL Open Font License 1.1)
- `barlow-condensed-700-latin.woff2` / `barlow-condensed-700-latin-ext.woff2` (Barlow Condensed 700, SIL Open Font License 1.1)
- `jetbrains-mono-latin.woff2` / `jetbrains-mono-latin-ext.woff2` (JetBrains Mono variable 400–600, SIL Open Font License 1.1)
