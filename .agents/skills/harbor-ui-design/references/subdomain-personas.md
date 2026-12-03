# Harbor Subdomain Personas, Modes & Guardrails

Single reference for tailoring Harbor's **Cobalt Glaze River** (`clay-ceramics-fracture-glaze-river-shelf`) visual system across all four routes without cross-contaminating audiences.

## Surface Matrix

| Surface | URL / Entry | Primary Audience | Impeccable Mode | Data Source | Hard Isolation & Truth Rules |
|---|---|---|---|---|---|
| **Apex Portal** | `/` (`index.html`) | General visitors, direct domain entrants (`my小宇.world`) | **Persuade** | Static TS (`profile.ts`) | Zero backend calls; clean fork to `/cv` and `art.`; never expose `space.` admin links in primary portal chrome |
| **Engineer Resume** | `/cv` (`index.html`) | Technical recruiters, engineering interviewers | **Read + Persuade** | Static TS (`profile.ts`, `projects.ts`) | **100% career-pure**: zero `a[href*="space."]`, zero private draft / Travel Frog / `_private_media` strings; 1-click `ProjectModal` |
| **Harbor Studio** | `art.` (`art.html`) | Design recruiters, academic reviewers, external art visitors | **Experience** | Live Go API (`/api/v1/public/artworks`) | **Zero mock fallback**: `200 []` shows honest empty state; `503`/network shows retryable `role="alert"` banner; neutral matboard around artworks |
| **Harbor Space** | `space.` (`space.html`) | Owner (`owner`) & non-technical designer partner (`partner`) | **Operate** | Live Go API (`/api/v1/auth/*`, `/api/v1/artworks`, `/api/v1/meta/limits`, `/api/v1/audit-logs`) | Whitelist-only login (zero signup links); `429` countdown; partner never sees `audit` tab; logout & `401` expiry purge all private query caches |

## Subdomain Visual Calibration Rules

### 1. Apex `/` — Cobalt Glaze River Portal
- **Role**: Establish Harbor's unmistakable blue-and-white stoneware identity in the first viewport while routing visitors immediately to `/cv` or `art.`.
- **Visual Gravity**: Chalk kiln ground (`#F2F1EC`), high-impact Cobalt Run (`#1E3FAE`) display headline with single signature glaze-drip underline (no decorative kicker above heading), bespoke organic cobalt glaze flow visual centerpiece (high-craft raster plate, never cheap wavy CSS borders or `feTurbulence`), and crisp monospace telemetry coordinates (`443 SNI · 2C4G · STATIC /CV · LIVE ART.`).
- **Action Hierarchy**: Primary Cobalt Run solid action (`#1E3FAE`) leads to `/cv`; outlined stoneware secondary action (`border: #1E3FAE`) leads to `art.`.

### 2. Apex `/cv` — Career-Pure Architectural Specification Sheet
- **Role**: Let an interviewer evaluate positioning, core systems architecture, and quantified impact in under 30 seconds.
- **Visual Gravity**: Calm kiln-shelf reading cadence (`#F2F1EC` ground, `#0B1E4D` Glassy Sapphire body ink at `14.21:1` WCAG AAA contrast, `#4A5D82` Kiln Slate secondary metadata at `5.84:1`, `#1E3FAE` section headers). Borrow the reference hero's **summary stat ledger** to present concise engineering coordinates (`443 SNI`, `P99 < 3ms`, `0 BACKEND DEP`).
- **Project Specimen Cards**: Crisp `6px` (`rounded-md`) stoneware sheets (`#FAF9F6`) with uniform full-perimeter `1px solid #8EA6DD` border (shifting to `#1E3FAE` on hover/focus) and a leading `#D7E3F5` Drip Ghost batch chip (no one-sided left bars); clicking opens `ProjectModal` (`role="dialog"`) with full architecture narrative, highlights, metrics, and tech stack.

### 3. `art.` — Neutral-Matboard Ceramic Exhibition Gallery
- **Role**: Let the partner's uploaded visual designs, prototypes, and illustrations command 100% of the visual focus without color distortion.
- **Visual Gravity**: Outer shelf remains `#F2F1EC`, while every artwork card and `ArtworkLightbox` image sits inside an uncolored `#FAF9F6` neutral matboard with crisp `1px solid #D8D5CE` framing. Blue accents (`#1E3FAE`, `#D7E3F5`) are restricted to header identity, active category pills, and retry/close controls.
- **Truthful States**:
  - *Loading*: Calm stoneware placeholder row ("正在从服务端加载公开作品…").
  - *Genuine Empty (`200 []`)*: Unglazed shelf notice ("窑架尚空 · 暂无公开作品，敬请期待").
  - *Retryable Error (`503` / network)*: High-contrast Oxide Alert banner (`#FFF1F2` + `#C8234E` border + `#9F1239` text, `role="alert"`) with immediate `重新加载` Cobalt Run button.

### 4. `space.` — Calm Kiln-Log Co-Creation Workbench
- **Role**: Empower a non-technical designer to upload, caption, and publish works to `art.` or save private drafts in three frictionless steps.
- **Visual Gravity**: Directly mirrors the calm studio atmosphere of the *Kiln Log* reference hero: `#F2F1EC` ground, `#FAF9F6` structured recipe cards, `#D7E3F5` Drip Ghost active tabs (`创作与管理` / owner-only `审计日志`), generous touch targets, `#4A5D82` Kiln Slate input borders & placeholders, and plain Chinese labels with zero backend jargon.
- **Feedback Discipline**: Explicit stage numbering (`01 · 选择设计图片`, `02 · 填写作品信息`, `03 · 选择可见性与签发`), persistent form preservation on upload errors (`413` / `503`), and crisp `Glassy Sapphire` (`#0B1E4D`) vs. `Oxide Alert` (`#9F1239`) status badges distinguishing `公开到 art.` / `仅两人私密` / failure alerts.
