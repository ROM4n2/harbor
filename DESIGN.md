---
name: Harbor · Cobalt Glaze River
description: Chalk-white ceramic kiln stoneware paired with kiln-fired cobalt oxide glaze runs and vitrified sapphire ink across Harbor's three isolated subdomains.
world: "clay-ceramics-fracture-glaze-river-shelf"
colors:
  shelf: "#F2F1EC"
  ceramic-paper: "#FAF9F6"
  ash: "#D8D5CE"
  grog: "#A7A39A"
  cobalt-run: "#1E3FAE"
  thin-flow: "#8EA6DD"
  glassy-sapphire: "#0B1E4D"
  drip-ghost: "#D7E3F5"
  oxide-alert: "#9F1239"
  oxide-alert-bg: "#FFF1F2"
typography:
  display:
    fontFamily: "\"Barlow Condensed\", \"Oswald\", \"Noto Sans SC\", \"PingFang SC\", sans-serif"
    fontSize: "3.75rem"
    fontWeight: 700
    lineHeight: 1.06
    letterSpacing: "-0.015em"
  headline:
    fontFamily: "\"Barlow Condensed\", \"Noto Sans SC\", \"PingFang SC\", sans-serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.18
    letterSpacing: "-0.01em"
  title:
    fontFamily: "\"Noto Sans SC\", \"PingFang SC\", \"Hiragino Sans GB\", system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "\"Noto Sans SC\", \"PingFang SC\", \"Hiragino Sans GB\", system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.72
  label:
    fontFamily: "\"JetBrains Mono\", \"IBM Plex Mono\", ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.4
    letterSpacing: "0.08em"
rounded:
  xs: "3px"
  sm: "6px"
  md: "8px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  "2xl": "56px"
components:
  button-primary:
    backgroundColor: "{colors.cobalt-run}"
    textColor: "{colors.ceramic-paper}"
    rounded: "{rounded.sm}"
    padding: "10px 20px"
  button-primary-active:
    backgroundColor: "{colors.glassy-sapphire}"
    textColor: "{colors.ceramic-paper}"
    rounded: "{rounded.sm}"
    padding: "10px 20px"
  button-secondary:
    backgroundColor: "{colors.shelf}"
    textColor: "{colors.glassy-sapphire}"
    rounded: "{rounded.sm}"
    padding: "10px 18px"
  button-secondary-active:
    backgroundColor: "{colors.drip-ghost}"
    textColor: "{colors.glassy-sapphire}"
    rounded: "{rounded.sm}"
    padding: "10px 18px"
  card-specimen:
    backgroundColor: "{colors.ceramic-paper}"
    textColor: "{colors.glassy-sapphire}"
    rounded: "{rounded.sm}"
    padding: "20px"
  tab-active:
    backgroundColor: "{colors.drip-ghost}"
    textColor: "{colors.glassy-sapphire}"
    rounded: "{rounded.sm}"
    padding: "8px 14px"
---

# Design System: Harbor · Cobalt Glaze River

## Overview

**Creative North Star: "The Cobalt Kiln Shelf"**

Harbor abandons sterile dark-neon developer templates and generic gray SaaS cards in favor of a tactile, blue-and-white ceramic stoneware world inspired by high-fired cobalt oxide glazes pooling on a speckled kiln shelf (`clay-ceramics-fracture-glaze-river-shelf`). Every surface behaves like physical studio material: chalk-white speckled stoneware carries the ground, deep vitrified sapphire replaces harsh pure black for sustained reading clarity, and saturated cobalt oxide flows organically where action, curation, or live architectural state gathers.

Across Harbor's three isolated subdomains, the system scales its material commitment strictly to each visitor's mode: bold organic glaze flow and condensed cobalt display headlines anchor the `/` navigation portal (Persuade); disciplined stoneware recipe cards and monospaced architecture readouts power `/cv` for 3-second interviewer scanning (Read + Persuade); neutral uncolored ceramic matboards protect artwork color fidelity on `art.` (Experience); and a sunlit kiln-log workbench makes 3-step WebP publishing effortless for a non-technical partner on `space.` (Operate).

**Key Characteristics:**
- Chalk-white speckled stoneware ground (`#F2F1EC`) with zero pure `#000000` black or neon dark-mode glow.
- High-fired Cobalt Run (`#1E3FAE`) reserved for display typography, primary actions, and signature single-drip accents; Glassy Sapphire (`#0B1E4D`) anchors all high-contrast body copy and active states.
- Organic ceramic glaze flow plates carry visual gravity at focal points instead of repetitive rounded box grids.
- Monospaced batch coordinates (`443 SNI`, `2C4G`, `P99 < 3ms`, `WEBP`) establish technical authority alongside warm Chinese readability.

## Colors

A focused high-fire stoneware and cobalt oxide palette where warm-cool chalk neutrals hold 80%+ of the viewport and vitrified blue carries every hierarchy cue.

### Primary
- **Cobalt Run** (`#1E3FAE`): Display headings, primary call-to-action buttons, signature brand underline with glaze drip, and active specimen rail bars.
- **Glassy Sapphire** (`#0B1E4D`): Primary body text, pressed/active primary button fill, modal titles, and high-emphasis status pills ("FUSED" / live published badges) delivering WCAG AAA contrast on `#F2F1EC` and `#FAF9F6`.

### Secondary
- **Thin Flow** (`#8EA6DD`): Secondary borders on stoneware specimen cards, subtle hover outlines, and thin glaze wash accents.
- **Drip Ghost** (`#D7E3F5`): Active tab pills, secondary button active fill, focused navigation rail highlights, and selected filter chip backgrounds.

### Tertiary
- **Oxide Alert** (`#9F1239`) & **Oxide Wash** (`#FFF1F2`): Reserved strictly for actionable error alerts (`503` retry banner on `art.`, `429` rate-limit countdown and `413` upload errors on `space.`) and destructive delete controls.

### Neutral
- **Shelf** (`#F2F1EC`): Primary page canvas carrying a subtle stoneware grog fleck texture.
- **Ceramic Paper** (`#FAF9F6`): Elevated card/sheet inset surface and neutral artwork matboard on `art.` so blue UI tones never bleed into uploaded art.
- **Ash** (`#D8D5CE`): Recessed shelf tracks, subtle table dividers, and inactive dropzone frames.
- **Grog** (`#A7A39A`): Muted secondary metadata, inactive borders, placeholder input text, and ceramic grain speckles.

### Named Rules
**The No-Pure-Black Rule.** Never set text or surfaces to `#000000` or generic Tailwind `slate-950`; all deep ink resolves to Glassy Sapphire (`#0B1E4D`) so every character feels fired from the same cobalt pigment family.

**The Neutral Matboard Rule.** On `art.`, uploaded artworks and lightbox previews always rest inside uncolored Ceramic Paper (`#FAF9F6`) bordered by Ash (`#D8D5CE`); cobalt glaze flourishes never overlap or tint the designer's images.

**The Single-Drip Restraint Rule.** The organic glaze-drip mark appears at most once per viewport (the brand wordmark rule or primary active action), never duplicated onto every card or button.

## Typography

**Display Font:** `Barlow Condensed` / `Oswald` (paired with bold `Noto Sans SC` / `PingFang SC` for Chinese headlines)
**Body Font:** `Noto Sans SC` / `PingFang SC` / `Hiragino Sans GB` (with `system-ui, sans-serif` fallback)
**Label/Mono Font:** `JetBrains Mono` / `IBM Plex Mono` (`ui-monospace, SFMono-Regular, monospace` with `font-variant-numeric: tabular-nums`)

**Character:** Tall, kiln-stamped architectural display letterforms paired with crisp laboratory monospace numerals and calm, generous Simplified Chinese body rhythm.

### Hierarchy
- **Display** (`700`, `clamp(2.5rem, 5vw, 3.75rem)`, `1.06` line-height): Portal hero thesis and top-level page identity in Cobalt Run (`#1E3FAE`).
- **Headline** (`700`, `1.75rem–2rem`, `1.18` line-height): Major section openings (`/cv` core projects, `art.` gallery intro, `space.` studio header) in Cobalt Run or Glassy Sapphire.
- **Title** (`600`, `1.125rem`, `1.4` line-height): Project specimen titles, artwork titles, and modal headers in Glassy Sapphire (`#0B1E4D`).
- **Body** (`400`, `0.9375rem` / `15px`, `1.72` line-height, max measure `65ch`): Architecture narratives, creation notes, and workspace guidance.
- **Label** (`500`, `0.75rem` / `12px`, `0.08em` tracking, uppercase Latin + tabular digits): Batch codes (`01 /CV`, `443 SNI`, `P99 < 3ms`, timestamps, audit actions, visibility status pills).

### Named Rules
**The Tabular Coordinate Rule.** Every metric, latency reading, year, file size, and audit timestamp uses monospace `tabular-nums` so numbers align vertically like kiln firing logs.

## Layout

Harbor replaces monotonous symmetric card walls with an asymmetric, shelf-anchored spatial grammar on an `8px` spacing base (`8 / 16 / 24 / 32 / 56px`):

- **Container Measure**: `max-w-6xl` (`1152px`) for `art.` gallery and `space.` workbench; `max-w-5xl` (`1024px`) for `/` portal and `/cv` resume reading comfort.
- **Portal (`/`)**: Top full-width hairline coordinate bar (`my小宇.world · /cv · art.`), expansive open first viewport led by condensed Cobalt Run display thesis + bespoke cobalt glaze flow plate + summary coordinate ledger, flowing directly into asymmetric `/cv` and `art.` specimen entries (never two identical generic boxed tiles).
- **Resume (`/cv`)**: Header anchored by career-only anchor links (`核心项目`, `技术栈`, `联系方式`) with zero `space.` links; hero pairs positioning statement with a bordered stoneware metrics ledger (`443 SNI`, `0 BACKEND DEP`, `P99 < 3ms`); projects render as asymmetric stoneware specimen sheets (lead flagship project spanning wider emphasis on desktop, followed by paired sheets) with 1-click `ProjectModal`.
- **Gallery (`art.`)**: Quiet header bar + compact curatorial statement + pill filter rail (`全部` + live categories) + breathable `1 / 2 / 3`-column masonry-rhythm artwork grid (`gap-6` to `gap-8`) so art leads immediately in the first viewport.
- **Studio (`space.`)**: Persistent header with Radix `Tabs` (`创作与管理` / owner-only `审计日志`) and session actions; clean vertical flow separating the numbered 3-step publish workbench (`01` -> `02` -> `03`) from the filterable artwork inventory shelf below.

## Elevation & Depth

Harbor is **flat and tactile by default**. Depth is communicated through stoneware surface shifts (`#F2F1EC` Shelf -> `#FAF9F6` Ceramic Paper), hairline borders (`1px solid #8EA6DD` or `#D8D5CE`), and crisp `3px` Cobalt Run left-edge active bars—never heavy blurry drop shadows.

### Shadow Vocabulary
- **Dialog Backdrop Scrim** (`background: rgba(11, 30, 77, 0.52); backdrop-filter: blur(4px)`): Used exclusively behind modal overlays (`ProjectModal`, `ArtworkLightbox`) to isolate focused inspection.
- **Modal Plate Lift** (`0 18px 40px -16px rgba(11, 30, 77, 0.22)`): Subtle cool sapphire shadow reserved strictly for elevated Radix `DialogContent` planes.

### Named Rules
**The Flat-Shelf Rule.** Resting cards, buttons, and inputs carry zero box-shadow; state changes signal through border weight (`#D8D5CE` -> `#1E3FAE`), Drip Ghost fills (`#D7E3F5`), and crisp `1px` vertical lift (disabled under `prefers-reduced-motion`).

## Shapes

- **Crisp Stoneware Corners**: Primary buttons, inputs, tabs, and specimen cards use disciplined `6px` (`rounded-md`) corners—deliberately rejecting bubbly `24px` consumer cards while avoiding razor-harsh `0px` brutalist rigidity.
- **Filter Chips & Status Badges**: Small inline status badges (`公开到 art.`, `仅两人私密`, `STATIC`) use compact `4px` ceramic recipe tags or subtle `9999px` pills for category filters.
- **Left-Edge Glaze Bar**: Active or featured specimen cards carry a `3px` solid Cobalt Run (`#1E3FAE`) left border accent (replacing all-around heavy frames).
- **Organic Focal Plates**: Glaze-flow textures and pooling shapes appear as deliberate organic raster/SVG ceramic plates at focal moments (never clipped onto buttons with jagged polygons).

## Components

Every component feels kiln-stamped, restrained, and immediately legible in Chinese and English.

### Buttons
- **Shape:** Crisp stoneware rectangle (`6px` radius).
- **Primary (`variant="default"`):** Cobalt Run fill (`#1E3FAE`), Ceramic Paper text (`#FAF9F6`), `10px 20px` padding, `500` weight.
- **Hover / Active / Focus:** Transitions smoothly (`150ms cubic-bezier(0.2, 0, 0, 1)`) to Glassy Sapphire (`#0B1E4D`); `2px` Cobalt Run offset focus ring (`outline-offset: 2px`).
- **Secondary / Outline (`variant="outline"`):** Shelf (`#F2F1EC`) or Ceramic Paper (`#FAF9F6`) background, `1px solid #1E3FAE` border, Glassy Sapphire text (`#0B1E4D`), shifting to Drip Ghost (`#D7E3F5`) on hover/active.
- **Destructive (`variant="destructive"`):** Oxide Wash (`#FFF1F2`) fill, `1px solid #FECDD3` border, Oxide Alert (`#9F1239`) text—used only for artwork deletion.

### Tabs (`web/src/shared/ui/tabs.tsx`)
- **Style:** Backed by `@radix-ui/react-tabs`; inactive triggers sit on `#FAF9F6` with `1px solid #D8D5CE` border and muted Glassy Sapphire text (`#0B1E4D/75`).
- **Active State:** Shifts to Drip Ghost fill (`#D7E3F5`), `1px solid #1E3FAE` border, crisp `#0B1E4D` text, and a `2px` Cobalt Run bottom/top indicator rule.

### Cards / Specimen Sheets
- **Corner Style:** `6px` radius (`rounded-md`).
- **Background:** Ceramic Paper (`#FAF9F6`) over Shelf (`#F2F1EC`).
- **Border:** `1px solid #D8D5CE` at rest; `1px solid #1E3FAE` with `3px` Cobalt Run left accent on hover/active specimen.
- **Internal Padding:** `20px–24px` (`p-5` / `p-6`) with clear monospace header strip separating metadata from title and summary.

### Inputs / Fields & Dropzone
- **Style:** Ceramic Paper (`#FAF9F6`) fill, `1px solid #A7A39A` border, `6px` radius, `10px 14px` padding, Glassy Sapphire text (`#0B1E4D`).
- **Focus:** Border shifts to `1.5px solid #1E3FAE` with subtle Drip Ghost (`#D7E3F5`) outer halo; never drops visible focus indicator.
- **Upload Dropzone:** Dashed `1.5px dashed #8EA6DD` stoneware tray on `#F2F1EC`, shifting to `#D7E3F5` wash + `#1E3FAE` border while dragging files.

### Dialogs (`ProjectModal` & `ArtworkLightbox`)
- **Style:** Backed by `@radix-ui/react-dialog`; Ceramic Paper (`#FAF9F6`) surface, `1px solid #1E3FAE` crisp hairline frame, `8px` radius, `DialogBackdrop` cool sapphire scrim, explicit `aria-label="关闭"` close button, full keyboard Escape & focus trap support.

### Navigation
- **Style:** Full-width `1px solid #8EA6DD` bottom hairline over translucent Shelf (`rgba(242, 241, 236, 0.92)` with subtle backdrop blur). Brand wordmark in Cobalt Run (`#1E3FAE`) with monospace domain/route coordinate; navigation links use crisp underline reveal on hover and Drip Ghost pill on active route.

## Do's and Don'ts

### Do:
- **Do** define every token once in `web/src/styles/index.css` (`@theme`) and consume semantic variables across all three apps.
- **Do** respect `prefers-reduced-motion: reduce` globally—collapse hover lifts, fade transitions, and glaze shimmer to instant state swaps.
- **Do** keep `/cv` 100% career-pure (zero `space.` links, zero private/game strings) and keep `art.` 100% free of static mock artwork fallbacks.
- **Do** pair Chinese copy with tabular monospace technical labels (`443 SNI`, `P99 < 3ms`, `WEBP`) to preserve the laboratory-studio craft voice.
- **Do** use real photographic/high-craft ceramic glaze plates for organic focal visuals rather than flat clip-art waves.

### Don't:
- **Don't** fall back to dark-slate + cyan/purple glow (`slate-950` + `sky-400`) or generic bubbly `rounded-2xl` SaaS card stacks.
- **Don't** use pure `#000000` black text or heavy multi-layer drop shadows on resting cards.
- **Don't** tint or overlay blue glaze graphics onto uploaded artworks inside `art.` gallery cards or `ArtworkLightbox`.
- **Don't** spam the glaze-drip motif on every button, badge, or divider—keep it rare so it remains a signature.
- **Don't** fabricate unverified resume metrics, client logos, or placeholder artworks; keep pending personal links explicitly marked until confirmed for M4.
