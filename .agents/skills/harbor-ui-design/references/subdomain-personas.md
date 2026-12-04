# Harbor Subdomain Personas, Modes & Guardrails

Single reference for Harbor's **Architectural Plate 0px System** (`docs/specs/2026-12-03-harbor-redesign-spec.md`) across all four routes without cross-contaminating audiences.

## Surface Matrix

| Surface | URL / Entry | Plate Asset | Primary Audience | Data Source | Hard Isolation & Truth Rules |
|---|---|---|---|---|---|
| **Apex Portal** | `/` (`index.html`) | `home-desktop.webp` / `home-mobile.webp` | General visitors (`my小宇.world`) | Static TS (`profile.ts`) | Zero backend calls; 3-point linked spotlight to `/cv` and `art.`; low-key `SPACE.` corner badge only |
| **Engineer Resume** | `/cv` (`index.html`) | `cv-desktop.webp` | Technical recruiters & interviewers | Static TS (`profile.ts`, `projects.ts`) | **100% career-pure**: zero `a[href*="space."]`, zero private/game strings; 3 console bays -> 0° `ProjectModal` drawer + `@media print` white PDF |
| **Harbor Studio** | `art.` (`art.html`) | `art-desktop.webp` | Design recruiters & art visitors | Live Go API (`/api/v1/public/artworks`) | **100% zero blue tint**, **zero `space.` links**, **zero mock fallback**: truthful loading, empty `200 []`, retryable `503`/network; `#FFFFFF` matboards + `#121212` lossless lightbox |
| **Harbor Space** | `space.` (`space.html`) | `space-desktop.webp` | Owner (`owner`) & non-technical partner (`partner`) | Live Go API (`/api/v1/auth/*`, `/api/v1/artworks`, `/api/v1/meta/limits`, `/api/v1/audit-logs`) | Pure 0° `flat_zones_0deg` (zero `matrix3d`); whitelist login (zero signup, `429` countdown); owner-only 《`LOG / 审计`》 notebook; full cache + drawer purge on logout/`401` |
