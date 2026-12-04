---
name: Harbor · Architectural Plate System
description: Photographic architectural plates paired with 0px sharp geometry, 4-point CSS matrix3d perspective screens, deep sapphire/cobalt telemetry, and zero-blue-cast raw concrete gallery neutrality across Harbor's four surfaces.
world: "harbor-architectural-plate-0px"
colors:
  shelf: "#F2F1EC"
  ceramic-paper: "#FAF9F6"
  ash: "#D8D5CE"
  grog: "#A7A39A"
  kiln-slate: "#4A5D82"
  cobalt-run: "#1E3FAE"
  thin-flow: "#8EA6DD"
  glassy-sapphire: "#0B1E4D"
  drip-ghost: "#D7E3F5"
  oxide-alert: "#9F1239"
  oxide-border: "#C8234E"
  oxide-alert-bg: "#FFF1F2"
  gallery-void: "#0E0E10"
  lightbox-bg: "#121212"
  concrete-base: "#1A1A1A"
  pure-mat: "#FFFFFF"
  ink-black: "#0A0A0C"
typography:
  display:
    fontFamily: "\"Barlow Condensed\", \"Noto Sans SC\", \"PingFang SC\", sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.03em"
  body:
    fontFamily: "\"Noto Sans SC\", \"PingFang SC\", \"Hiragino Sans GB\", system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.72
  label:
    fontFamily: "\"JetBrains Mono\", ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.08em"
rounded:
  sm: "0px"
  md: "0px"
  lg: "0px"
  pill: "0px"
---

# Design System: Harbor · Architectural Plate System

## Overview

Harbor renders all four routes (`/`, `/cv`, `art.`, `space.`) onto bespoke clean architectural WebP plates (`web/public/plates/*.webp`) synchronized via `ViewportStage` (`cover` / `contain-width` unified coordinate frame) and 4-point CSS `matrix3d` homography (`/` `/cv` `art.`) or 0° flat zone positioning (`space.`), with zero WebGL/Three.js dependencies and zero rounded card templates.

## Non-Negotiable Geometric & Color Rules

- **Strict `0px` Sharp Geometry**: All containers, buttons, nav tiles, matboards, and drawers use `0px` (`rounded-none`), zero card `box-shadow`, zero single-sided accent bars, and zero gradient buttons.
- **Retained Semantic CSS Token Names**: `web/src/styles/index.css` preserves all original `@theme` names (`--color-shelf` through `--color-oxide-alert-bg`) alongside neutral museum/concrete tokens (`--color-gallery-void: #0E0E10`, `--color-lightbox-bg: #121212`, `--color-concrete-base: #1A1A1A`, `--color-pure-mat: #FFFFFF`, `--color-ink-black: #0A0A0C`).
- **Four-Surface Spatial Allocation**:
  - **Apex `/` (Harbor Terminal Elevation)**: `home-desktop.webp` / `home-mobile.webp`, deep sapphire dock (`rgba(11,30,77,0.88)`), electric cobalt `#1E3FAE` CV screen, wrapped static ART graphic screen, 3-point hover/focus spotlight + SVG `<polyline>` callouts, desktop water-level ruler, low-key `SPACE.` corner badge.
  - **Apex `/cv` (BERTH 01 Tower Command Bridge)**: `cv-desktop.webp`, 3 tilted `matrix3d` console screens bound to `projects[0..2]`, 0° right-side Architecture Detail Drawer, below-the-fold `#F2F1EC`/`#FAF9F6` full resume, and `@media print` pure-white PDF export. **100% career-pure: zero `space.` links.**
  - **`art.` (BERTH 02 Raw Concrete Gallery)**: `art-desktop.webp`, 4 wall slots hanging live `/api/v1/public/artworks` WebP works in pure `#FFFFFF` matboards, 0° `#121212` lossless lightbox (`← / →`, `Esc`, zoom), below-the-fold neutral exhibition archive. **100% zero blue tint, zero `space.` links, zero mock fallback.**
  - **`space.` (90° Overhead Concrete Curatorial Desk)**: `space-desktop.webp`, pure 0° `flat_zones_0deg` (zero `matrix3d`), left `#FFFFFF` matboard drag/drop + slide-up Step 02 Chinese metadata sheet + bottom equal-width `01 | 02 | 03` cobalt publish slip bar, right real prints stack opening 0° Artwork Library Drawer, bottom-right matte black 《`LOG / 审计`》 notebook rendered **strictly for `owner`**.

## Motion & Accessibility

- **Cinematic Spatial Choreography (GPU-composited `transform` / `opacity` / `clip-path` / `stroke-dashoffset`, zero bounce/spring)**:
  - `--ease-kiln`: `cubic-bezier(0.2, 0, 0, 1)` — `150ms` micro-interactions and button/berth state swaps.
  - `--ease-stage`: `cubic-bezier(0.22, 1, 0.36, 1)` — `240–320ms` spotlight dimming and SVG polyline callouts.
  - `--ease-cinema`: `cubic-bezier(0.16, 1, 0.3, 1)` — `450–650ms` authored spatial transitions: focal lens-dive (`scale(1.065)` into target berth), cross-subdomain & same-origin architectural gate curtains (`#0B1E4D` for `/` & `/cv`, strict neutral `#0E0E10` for `art.`, `#1A1A1A` for `space.`), inline zero-flash HTML shells, staggered perspective screen reveals, smooth GPU-gliding `/cv` & `art.` callout plaques, `#121212` lightbox cross-fade stepping, physical `space.` prints stack fan-out, matboard corner crop-mark drag lock, and Step `02` slide-up sheet.
  - `--ease-exit`: `cubic-bezier(0.4, 0, 1, 1)` — brisk `200–240ms` exits for overlays, drawers, and modals (exits faster than entrances).
- **Restrained Living Atmosphere**: Live `HH:MM:SS` (`tabular-nums`) beacon telemetry in `HarborTopBar` (strict monochrome `#FFFFFF` on `art.`), subtle architectural scanline beam inside `/` cobalt CV screen, and slow SVG `stroke-dashoffset` data pulses across `/cv` console topologies.
- **Accessibility & Edge Resilience**:
  - `prefers-reduced-motion: reduce`: disables lens-dive, gate curtains, parallax, water-level ruler tracking, ambient scanline/pulses, and print tilt (`0.01ms` instant swap).
  - Modifier clicks (`Ctrl`/`Cmd`/`Shift`/`Alt`/middle-click) bypass transition interception for native new-tab/window behavior; `pageshow` (`event.persisted`) resets curtains cleanly on browser bfcache Back/Forward.
  - WCAG AA contrast, semantic `<a>`/`<button>` + `aria-label`, `Tab`/`Enter`/`Esc` keyboard navigation, and `?debug=1` 4-corner alignment overlay.
