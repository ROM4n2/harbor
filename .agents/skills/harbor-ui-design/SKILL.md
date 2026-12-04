---
name: harbor-ui-design
description: "Project-level UI design and visual craft skill for Harbor (Apex /, /cv tower command bridge, art. raw concrete museum, space. 90-deg curatorial desk). Enforces Harbor's Architectural Plate 0px system, synchronized ViewportStage + matrix3d homography, and strict ADR-0002 subdomain isolation guardrails."
---

# Harbor UI Design System & Subdomain Craft

Apply this skill whenever designing, redesigning, styling, auditing, or polishing any frontend surface inside `web/`. It enforces Harbor's **Architectural Plate 0px System** (`docs/specs/2026-12-03-harbor-redesign-spec.md`) alongside ADR-0002's non-negotiable audience isolation and truthful-state contracts.

## Prerequisites & References

Always read `PRODUCT.md`, `DESIGN.md`, `docs/specs/2026-12-03-harbor-redesign-spec.md`, `web/src/config/geometry-manifest.json`, and [references/subdomain-personas.md](references/subdomain-personas.md) before modifying UI components or tokens.

## Locked Visual Architecture: Architectural Plate 0px System

- **Photographic Plate + Synchronized Stage**: Never hand-draw CSS buildings or dark SaaS sidebars. Render `web/public/plates/*.webp` inside `ViewportStage` (`web/src/shared/stage/ViewportStage.tsx`) with unified `cover`/`contain-width` scaling, 4-point `computeHomographyMatrix3d` (`/` `/cv` `art.`), or `flat_zones_0deg` (`space.`), verifiable via `?debug=1`.
- **Strict `0px` Geometry**: All components, buttons, nav tiles, matboards, and drawers use `rounded-none` (`0px`), zero card `box-shadow`, zero single-sided accent bars, and zero gradient buttons.
- **Retained CSS Token Names**: Preserve all semantic token names inside `web/src/styles/index.css` (`@theme`) plus neutral gallery/concrete tokens (`--color-gallery-void`, `--color-lightbox-bg`, `--color-concrete-base`, `--color-pure-mat`, `--color-ink-black`).
- **Zero Heavy Dependencies**: Never introduce Three.js, WebGL, or heavy animation libraries. Use owned Radix primitives (`web/src/shared/ui/{button,dialog,tabs}.tsx`) and CSS/SVG transitions respecting `prefers-reduced-motion: reduce`.

## Non-Negotiable Subdomain Guardrails

1. **Apex `/` (Harbor Terminal Portal)**: Pure static (`home-desktop.webp` / `home-mobile.webp`), zero runtime `fetch`, 3-point linked spotlight & SVG callouts to `/cv` and `art.`, low-key `SPACE.` corner badge.
2. **Apex `/cv` (BERTH 01 Tower Command Bridge)**: 100% career-pure static storefront backed only by `web/src/data/{profile,projects}.ts`. **MUST NEVER** render any `a[href*="space."]`, private draft, or game copy. 3 console screens open `0°` `ProjectModal` drawer; `下载 PDF ↗` prints clean white-ground `@media print` resume.
3. **`art.` (BERTH 02 Raw Concrete Museum)**: Public gallery consuming `/api/v1/public/artworks`. **100% ZERO blue cast** (no cobalt/sapphire/blue classes, borders, or overlays), **ZERO `space.` links**, and **ZERO mock/demo artwork fallback**. Hang up to 4 real WebP works in `#FFFFFF` matboards on concrete walls; open 0° `#121212` lossless `ArtworkLightbox` (`← / →`, `Esc`, zoom).
4. **`space.` (90° Overhead Curatorial Desk)**: Whitelist-only workspace (zero signup UI, `429` countdown). Pure 0° `flat_zones_0deg` layout (`space-desktop.webp`): left `#FFFFFF` matboard drag/drop + slide-up Step `02` metadata sheet + equal-width `01 | 02 | 03` publish slip bar; right real prints stack opening Artwork Library Drawer; bottom-right black linen 《`LOG / 审计`》 notebook rendered **strictly for `owner`**; full cache and drawer reset on logout or `401` expiry.

## Verification Workflow

1. Run `npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build`.
2. Run repository gates: `python scripts/check_repo_hygiene.py --all && python scripts/check_repo_structure.py --all && python scripts/verify_m1_edge.py && python scripts/verify_m2_stack.py`.
3. Run Playwright visual self-check at `1440×900` and `375×812` (including `?debug=1` 4-corner alignment ≤ 2px) plus `.agents/skills/impeccable/scripts/impeccable detect --json web/src/` when installed locally.
