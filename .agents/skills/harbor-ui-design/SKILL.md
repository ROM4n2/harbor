---
name: harbor-ui-design
description: "Project-level UI design and visual craft skill for Harbor (Apex /, /cv engineer resume, art. public design gallery, space. private co-creation studio). Pairs Harbor's locked Cobalt Glaze River (clay-ceramics-fracture-glaze-river-shelf) visual system and strict subdomain isolation guardrails with the Impeccable design workflow and deterministic detector."
---

# Harbor UI Design System & Subdomain Craft

Apply this skill whenever designing, redesigning, styling, auditing, or polishing any frontend surface inside `web/`. It enforces Harbor's locked **Cobalt Glaze River** (`clay-ceramics-fracture-glaze-river-shelf`) visual world alongside ADR-0002's non-negotiable audience isolation and truthful-state contracts.

## Prerequisites & Local Impeccable Mounting

The third-party `impeccable` skill bundle is intentionally gitignored (`.agents/skills/impeccable/`) because its bundled `font-index.json` (1,075 KB) and `live-browser.js` (13,930 lines) exceed repository hygiene limits. On a fresh checkout, restore it locally in one command before running visual iterations:

```bash
npx --yes impeccable install -y --project --no-hooks --providers=codex
```

Always read `PRODUCT.md`, `DESIGN.md`, and [references/subdomain-personas.md](references/subdomain-personas.md) before modifying UI components or tokens.

## Locked Visual World: Cobalt Glaze River (窑棚钴蓝流釉)

- **Reference World**: `clay-ceramics-fracture-glaze-river-shelf` (chalk-white stoneware kiln shelf `#F2F1EC` meeting luminous kiln-fired cobalt oxide `#1E3FAE`, thin cobalt wash `#8EA6DD`, deep vitrified sapphire ink `#0B1E4D`, and pale drip-ghost wash `#D7E3F5`).
- **Tailwind v4 `@theme` Single Source of Truth**: Define all semantic color, typography, radius, and motion tokens inside `web/src/styles/index.css` using Tailwind CSS v4 `@theme` / CSS custom properties (`--color-shelf`, `--color-ash`, `--color-grog`, `--color-cobalt-run`, `--color-thin-flow`, `--color-glassy-sapphire`, `--color-drip-ghost`, `--color-ceramic-paper`). Never scatter hardcoded generic Tailwind `slate-*` / `sky-*` / `stone-*` hexes across feature components.
- **Owned Headless Primitives**: Build interactive overlays, dialogs, tabs, and actions strictly on `web/src/shared/ui/{button,dialog,tabs}.tsx` (Radix-backed, keyboard-accessible, `prefers-reduced-motion` compliant).

## Non-Negotiable Subdomain Guardrails

1. **Apex `/` (Portal — Mode: Persuade)**: Pure static navigation entry splitting cleanly into `/cv` and `art.`. Zero runtime backend calls. Carry the signature cobalt glaze flow focal composition and batch coordinate header without collapsing into generic rounded-card boxes.
2. **Apex `/cv` (Engineer Resume — Mode: Read + Persuade)**: 100% career-pure static storefront backed only by `web/src/data/{profile,projects}.ts`. **MUST NEVER** link to `space.`, reference private drafts, or display game UI/copy. Interviewers must scan core positioning and open `ProjectModal` (`role="dialog"`) in 1 click.
3. **`art.` (Harbor Studio — Mode: Experience)**: Public design gallery consuming `/api/v1/public/artworks` via TanStack Query. **ZERO mock/demo artwork fallback**: render explicit loading, honest unglazed empty (`200 []`), and retryable error (`503`/network with retry button) states. Frame uploaded artworks on neutral `#FAF9F6` ceramic matboard so cobalt UI accents never cast color onto the partner's images.
4. **`space.` (Partner Co-Creation Studio — Mode: Operate)**: Whitelist-only workspace for a non-technical designer partner. Zero signup UI; preserve 429 countdown, 3-step WebP publish flow (`01 选择图片 -> 02 作品信息 -> 03 可见性签发`), owner-only Radix `Tabs` audit log, and full private cache reset on logout or `401` expiry.

## Impeccable Execution & Verification Workflow

1. **Context & Floor**: Read `PRODUCT.md`, `DESIGN.md`, and `.agents/skills/impeccable/reference/craft-floor.md` immediately before any UI code edit.
2. **Surface Implementation**: Translate approved visual tokens into `web/src/styles/index.css`, `web/src/shared/ui/*`, and `web/src/features/*` while keeping every M2 functional & isolation test green.
3. **Deterministic Anti-Slop Scan**: After UI changes, run the Impeccable detector against both source files and built/served pages:
   ```bash
   npx impeccable detect --json web/src/
   ```
   Resolve every unwaived high-severity finding (contrast, AI-slop tells, motion violations, layout defects) before requesting review.
4. **Full Repo Verification**: Confirm `npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build` plus `python scripts/check_repo_hygiene.py --all && python scripts/check_repo_structure.py --all` exit `0`.
