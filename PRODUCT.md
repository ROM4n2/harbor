# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

1. **Technical Interviewers & Hiring Managers (`/cv`)**: Arriving directly from a resume PDF or application link during active job recruiting (Agent full-stack, Go backend, cloud-native/cloud-defense, Android/client roles). They scan for core engineering projects, architecture trade-offs, and quantified impact within seconds, with zero tolerance for personal-life clutter or broken links.
2. **Design Recruiters, Academic Reviewers & External Visitors (`art.`)**: Evaluating the partner's visual design, UI/UX prototyping, and illustration work for career applications, graduate portfolios, or commissions. They expect the artwork itself to lead cleanly and honestly without placeholder or demo filler.
3. **Harbor Owner & Non-Technical Designer Partner (`space.`)**: Two whitelisted co-creators operating a private workspace to upload high-resolution artworks (auto-converted to WebP + thumbnails), write creation notes, toggle public (`art.`) vs. private visibility, and (owner only) inspect security audit logs.
4. **General Visitors arriving at Apex (`/`)**: Entering via `my小宇.world` (`xn--my-qc1d4t.world`) and orienting toward either the engineering resume (`/cv`) or the public design gallery (`art.`).

## Product Purpose

Harbor (`Harbor · 港湾`) is a personal multi-subdomain web platform on a single 2C4G VPS that cleanly serves three distinct jobs ("一鱼多吃") without cross-contaminating audiences:

- **U1 — Job-Search Storefront (`/cv`)**: Static, zero-backend-dependency engineering resume and architecture case-study viewer that opens reliably even during backend maintenance.
- **U2 — Partner Public Portfolio & Co-Creation Studio (`art.` & `space.`)**: Real-time PostgreSQL + Go WebP media pipeline giving a non-technical designer a calm 3-step publish flow while physically isolating private drafts via Nginx `internal;` + `X-Accel-Redirect`.
- **U3 — Production Engineering Practice**: Real-world operations covering Nginx 443 SNI splitting, PostgreSQL (`sqlc`/`pgx`), Redis rate limiting, Docker Compose, automated backups, and CI guardrails.

Success means an interviewer reaches `/cv` directly and inspects architecture details in one click without seeing private or game artifacts; `art.` displays only live published works (or honest empty/retryable error states); and the partner uploads and publishes works on `space.` without needing developer assistance.

## Positioning

Unlike single-purpose developer resume templates or SaaS portfolio builders, Harbor separates three mutually incompatible audiences at the subdomain and infrastructure boundary (static Nginx `/cv`, live public API `art.`, and whitelist-only `X-Accel-Redirect` `space.`), all verified by deterministic repository gates on one resource-constrained 2C4G host.

## Operating Context

- **Architecture**: Vite MPA static bundle (`index.html`, `art.html`, `space.html`) served by Nginx behind 443 SNI multiplexing alongside an existing proxy; Go/Gin + PostgreSQL + Redis backend bound strictly to `127.0.0.1` for `art.` and `space.` APIs.
- **Language**: Simplified Chinese (`zh-CN`) primary interface with concise English technical terminology where standard in engineering and design portfolios.
- **Operations**: Repository owner executes all server, DNS, certificate, and database commands manually; no secrets, real server IPs, or automated remote SSH deploys live in the repository.

## Capabilities and Constraints

- **Apex `/` and `/cv` Static Isolation**: Pure static TypeScript data (`web/src/data/profile.ts`, `web/src/data/projects.ts`); zero runtime backend/DB/Redis calls. `/cv` MUST NOT link to `space.` or mention private drafts or future games.
- **`art.` Zero-Mock-Fallback Rule**: Consumes `/api/v1/public/artworks` via TanStack Query; must explicitly distinguish loading, genuine empty (`200 []`), and retryable failure (`503`/network with retry action). Never fall back to static mock artworks.
- **`space.` Whitelist-Only Co-Creation**: No public registration or signup UI. Supports `429` rate-limit countdown (`Retry-After`), 3-step upload (drag/drop validated against `/api/v1/meta/limits`, metadata, public/private visibility), inline edit, visibility toggle, delete, owner-only audit log tab, and full cache clearing on logout or `401` session expiry.
- **Frontend Ownership**: React 19, TypeScript, Tailwind CSS v4, React Router v7 (Apex only), TanStack Query v5 (`art.` and `space.`), and owned Radix-backed UI primitives under `web/src/shared/ui/`.
- **Undecided / Deferred Scope**: M3 private space expansion (posts/albums/notes/SSE), read-only SSH MCP server, and M4 k8s drill / Travel Frog game are explicitly deferred beyond M2.5.

## Brand Commitments

- **Brand Name**: `Harbor · 港湾` (Apex portal); `Harbor Studio` (`art.` public design portfolio); `Harbor Space` (`space.` private co-creation studio).
- **Domain**: `xn--my-qc1d4t.world` (human-readable input `my小宇.world`).
- **Tone**: Calm, engineering-rigorous, and non-promotional on `/cv`; curatorial and restrained on `art.`; clear, approachable, and jargon-free for a non-technical creator on `space.`.

## Evidence on Hand

- **Live Codebase & Data Contracts**:
  - Static resume & project structures: `web/src/data/profile.ts`, `web/src/data/projects.ts`
  - Layered frontend architecture & owned primitives: `web/src/apps/`, `web/src/features/`, `web/src/shared/ui/`
  - Real Go backend API & media pipeline: `server/internal/api/`, `server/internal/media/`
- **Explicitly Pending / Placeholder Content (Do Not Fabricate)**:
  - `web/src/data/profile.ts` currently holds placeholder contact `github.com/harbor-owner` and draft headline/summary; real GitHub URL, email (if any), and finalized project metrics from the external Chance workspace will be supplied by the user before M4 final delivery.
  - Partner's personalized `art.` bio/intro copy currently uses `Harbor Studio` baseline copy and may be refined before M4.
  - No testimonials, third-party client logos, or external press claims exist; future UI work must not invent them.

## Product Principles

1. **Strict Audience Isolation**: Keep career recruiting (`/cv`), public design curation (`art.`), and private co-creation (`space.`) physically and visually separated so each visitor sees only what belongs to their job.
2. **Truthful States Over Cosmetic Fallback**: Never mask API failures or empty galleries with fake sample data; make loading, empty, and retryable error states calm and actionable.
3. **Artifact First, Interface Second**: On `/cv` and `art.`, engineering architecture details and uploaded visual works carry the spotlight; chrome stays quiet.
4. **Zero-Jargon Co-Creation**: Every control in `space.` must be immediately understandable to a designer without a computer science background.
5. **Static Reliability Where Possible**: Keep `/` and `/cv` completely decoupled from backend availability while investing dynamic state strictly where real data lives (`art.` and `space.`).

## Accessibility & Inclusion

- Keyboard-navigable interactive dialogs (`ProjectModal`, `ArtworkLightbox`), tab switching (`SpaceApp` studio/audit), and form controls backed by Radix UI primitives.
- WCAG AA text contrast across all three surfaces, visible focus rings, Chinese-legible body sizing and line-height, and respect for `prefers-reduced-motion`.
