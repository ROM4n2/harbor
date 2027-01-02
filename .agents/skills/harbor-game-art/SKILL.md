---
name: harbor-game-art
description: "Reusable asset pipeline and style bible for Harbor's multi-chapter paper-cut pop-up book game under web/src/features/game/paper/. Enforces consistent layered mulberry-paper diorama aesthetics, seed-frame lock for 3x2 courier sheets, RGBA VP8X+ICCP+ALPH+VP8 WebP encoding under the 500 KB hygiene cap, opposing-matte QA, and strict private asset boundaries."
---

# Harbor Game Paper-Cut Art Pipeline

Use this skill whenever adding or regenerating paper-cut cutout assets under `web/src/features/game/paper/`.

## Style Bible

Every chapter matches Changan's tactile **layered mulberry-paper pop-up book diorama** craft:
- **Die-cut rim**: thin warm cream cardboard border (`#f2e3c3`) with subtle dark-brown cut edge around every standee, plus a straight horizontal bottom ground tab so `StandeePiece` hinges flush onto the page.
- **Lighting & grain**: deep twilight indigo/slate backdrops, warm backlit amber paper lattice windows, gold-foil bevel lines, and fine cotton/mulberry paper fiber grain.
- **Tokens (`288x288` RGBA)**: hanging paper-cut lantern medallions/ornaments with a top brass ring and a bottom Chinese knot + silk tassel.
- **Couriers (`828x552` RGBA)**: 3x2 grid of six `276x276` bottom-center aligned cells facing RIGHT.
- **Chapter palettes**:
  - `changan`: indigo dusk, vermilion eaves, gilded honey amber, peony crimson.
  - `harbor`: deep sea-indigo & sea-glass teal, weathered cedar, coral-terracotta stripes, warm brass beam.
  - `chongqing`: ink-indigo misty cliffs, Hongyadong vermilion & timber, river fog cream, crimson camellia.

## Seed-Frame Lock Workflow (3x2 Courier Sheets)

1. Generate **one approved seed frame** (`1:1`, flat solid `#00FF00` chroma background, no shadows, generous margin, facing right).
2. Pass that seed frame as `ImagePaths` into a single `3:2` generation pass requesting **3 columns x 2 rows**, wide empty gutters, zero grid lines/text, and explicit pose descriptions per cell.
3. Split cells using empty row/column gap detection (never blind thirds), normalize one shared scale across all 6 poses so proportions never jump, and align each sprite **bottom-center** inside `276x276` cells (`828x552` sheet).

## Chroma Extraction & WebP Encoding (Pillow 13.0.0)

- Use flat, uniform, shadowless chroma backdrops: `#00FF00` (pure green) for white/cream/red subjects (seagulls, medallions, sails, camellias) and `#FF00FF` (pure magenta) for indigo/teal/pine standees.
- Keep extraction scripts strictly outside the repo (e.g., `/tmp/`). Perform global high-threshold chroma cutout (clearing enclosed ring/piling holes) + border-connected flood fill + 1 px alpha choke + RGB spill decontamination on edge pixels.
- Copy the sRGB ICC profile from `web/src/features/game/paper/moon.webp` so every WebP retains identical `VP8X + ICCP + ALPH + VP8` chunk layout.
- Encode RGBA WebP with `quality=82..86`, `alpha_quality=95`, `method=6`. Target **12-100 KB** per piece (well under the repo's **500 KB/file** hygiene cap in `scripts/check_repo_hygiene.py`).

## Opposing-Matte QA Checklist

Before accepting any cutout:
1. Composite all assets over both **`#111111`** (or chapter night indigo) and **`#FFFFFF`** in `/tmp/` contact sheets and inspect visually for green/magenta halos, clipped rims, or leftover specks.
2. Verify dimensions (`courier.webp` = exact `828x552`; tokens = `288x288`), `RGBA` mode, `icc_profile` present, and `size < 500 KB`.
3. Clean up scratch intermediates outside Git; never commit raw JPG/PNG masters or `/tmp` scripts.

## Private Asset Boundary

- Public generic paper-cut standees, tokens, and courier sheets live in `web/src/features/game/paper/`.
- Personal silhouettes (`travelers.svg`), postcard artwork (`6` `.webp` per chapter), and `stories.json` MUST remain strictly outside Git on the server under `/var/lib/harbor/media/private/game/<chapter>/`, served via `GET /api/v1/game/assets/:chapter/:id` (`X-Accel-Redirect`, `private, no-store`, `nosniff`).

## Optional Regeneration List (Chongqing SVG-Fallback Assets)

During initial Harbor/Chongqing expansion, `generate_image` hit a 5-hour quota cap after completing all 10 Harbor cutouts plus Chongqing `tram.webp` and `courier.webp`. The 8 Chongqing assets below were authored as textured multi-layer paper-cut SVGs rasterized at 2x via headless Chrome + Pillow into matching RGBA WebPs. Re-run `generate_image` with these prompts (flat chroma backdrop, zero shadow/text) if you later wish to swap them:

| Asset | Aspect | Backdrop | Prompt Sketch |
| --- | --- | --- | --- |
| `camellia.webp` | `1:1` | `#00FF00` | Layered crimson Chongqing camellia blossom lantern with gold stamens, dark jade leaves, top brass ring, bottom golden knot & crimson tassel. |
| `bridge.webp` | `1:1` | `#00FF00` | Circular antique brass medallion with top ring and crimson tassel framing a vermilion Qiansimen cable-stayed bridge over amber-lit misty river waves. |
| `cableway.webp` | `4:3` | `#FF00FF` | Layered paper-cut Yangtze cableway station & iron truss tower on craggy indigo cliffs with hanging vermilion gondola over swirling river mist, cream die-cut rim, flat base tab. |
| `stilthouse.webp` | `1:1` | `#FF00FF` | Hongyadong-inspired 5-tier vermilion & timber cliffside stilt houses with glowing amber lattice windows and slate upturned eaves, cream die-cut rim, flat base tab. |
| `bridge_arch.webp` | `16:9` | `#FF00FF` | Stylized Qiansimen arched cable-stayed bridge with slender vermilion diamond towers, gold stay cables, amber deck lights & river reflections, cream die-cut rim, flat base tab. |
| `hills.webp` | `16:9` | `#FF00FF` | Panoramic ink-indigo misty Chongqing mountain ridges with tiny lit hillside cottages, pine silhouettes, and layered cream fog bands, cream die-cut rim, flat base tab. |
| `stairs.webp` | `4:3` | `#FF00FF` | Steep mossy stone mountain alley stairway climbing past a slate terrace wall to a glowing vermilion teahouse, crimson hanging lanterns & camellia accent, cream die-cut rim, flat base tab. |
| `camellia_bush.webp` | `4:3` | `#FF00FF` | Foreground cluster of three layered crimson Chongqing camellia blossoms with gold-trimmed dark jade leaves, cream die-cut rim, flat base tab. |
