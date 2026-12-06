# Harbor

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Harbor CI](https://github.com/ROM4n2/harbor/actions/workflows/ci.yml/badge.svg)](https://github.com/ROM4n2/harbor/actions/workflows/ci.yml)
[![Go 1.26](https://img.shields.io/badge/Go-1.26-00ADD8.svg)](server/go.mod)
[![React 19 + TypeScript](https://img.shields.io/badge/Web-React%2019%20%2B%20TS-61DAFB.svg)](web/package.json)

[简体中文](README.md) | **English**

Personal multi-purpose site platform (monorepo). Domain: `xn--my-qc1d4t.world` (`my小宇.world`).

Status: **M2 / Wave 1 shipped** — static career portal (apex `/` and `/cv`), public design portfolio (`art.` backed by live API), private co-creation studio (`space.` with allowlisted login, 3-step WebP upload pipeline, and public/private media zones), Go + PostgreSQL + Redis backend, Nginx L4 SNI multiplexing with `X-Accel-Redirect`, and a zero-daemon read-only operational MCP server (`harbor-mcp`).

## Subdomain & Entry Map

| Entrypoint | Role | Backend & Media Boundary |
|---|---|---|
| `https://xn--my-qc1d4t.world/` & `/cv` | Static portal & career showcase (Tower Command Bridge) | Pure static serving, zero backend session dependency |
| `https://art.xn--my-qc1d4t.world/` | Public design portfolio (Raw Concrete Museum) | Read-only `/api/v1/public/` consumer |
| `https://space.xn--my-qc1d4t.world/` | Private co-creation studio (Curatorial Desk) | Reverse-proxies `/api/` + `internal;` `/_private_media/` auth dispatch |
| `proxy-edge` (`443` L4 SNI) | `ssl_preread` edge ingress | Isolates site traffic and `HARBOR_PROXY_SNI` on port 443 |

## Architecture Decisions (ADR-0001 — ADR-0004)

| Dimension | Selected Approach | Evolution & Boundaries |
|---|---|---|
| Ingress & 443 Coexistence | Subdomain isolation (apex `/` + `/cv` / `art.` / `space.`) + Nginx `stream` 443 SNI routing | Shares 443 with existing proxy; `/cv` served as pure static; `art.` consumes `/api/v1/public/`, `space.` proxies `/api/` and `internal;` private media |
| Frontend Stack & Layering | React + TS + Vite MPA + Tailwind v4 + layered modules (`shared`/`features`/`apps`) + on-demand shadcn primitives | Zero Node SSR; static/dynamic split (apex from Git static build; `art.`/`space.` strictly backed by Go API with zero mock fallback); visual craft governed by project UI skill |
| Backend & Realtime | Go + Gin + `pgx/v5` + `sqlc` + `go-redis` + PostgreSQL + Redis; REST -> SSE -> WS only when needed | Allowlisted `argon2id` auth, Redis sliding-window brute-force rate limiting, single/all-session revocation; REST/SSE preferred for M3/M4 |
| Orchestration, Ops & Security | Single-VPS Compose + GitHub Actions CI + `systemd timer` backups/monthly restore drills + external probes/alerts + `fail2ban` | No automated remote deployment; local `kind` + VPS2 k8s drills; AI/MCP restricted to `127.0.0.1` + forced-command SSH + physically read-only PG `harbor_ro` |
| Media & Repository Model | Local persistent volume + pure-Go WebP transcoding/thumbnails + `X-Accel-Redirect` + off-site backup | `MediaStore` abstraction reserved for R2/OSS migration; Apache-2.0 code + `NOTICE` reserving plates and personal portfolio copy (ADR-0004) |

## Directory Layout

```text
docs/     Doc index, requirements & specs (specs/), ADRs (adr/), ops runbooks (runbooks/), and audit reports (reports/)
web/      React + TS + Vite + Tailwind frontend (MPA multi-subdomain entrypoints)
server/   Go + Gin + sqlc + pgx + go-redis backend, SQL migrations, and harbor-mcp
deploy/   Nginx stream/http templates, Dockerfile.web/api, Docker Compose, systemd, and k8s manifests
scripts/  Repository gates (hygiene / structure), edge/stack/k8s verifiers, and backup/restore scripts
```

## Quickstart & Local Verification Gates

```bash
# 1. Enable local pre-commit hook (recommended)
git config core.hooksPath .githooks

# 2. Prepare local environment & frontend dependencies (see docs/runbooks/2026-12-02-m2-deployment-runbook.md)
cp deploy/compose/.env.example deploy/compose/.env   # Fill strong random dev credentials (never commit .env)
npm --prefix web ci

# 3. Run all local verification gates (aligned with AGENTS.md & CI)
python3 scripts/check_repo_hygiene.py --all
python3 scripts/check_repo_structure.py --all
python3 scripts/verify_m1_edge.py && python3 scripts/verify_m2_stack.py
python3 scripts/verify_k8s_manifests.py
go -C server test -race ./... && go -C server vet ./...
npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build
```

## Documentation & Security Governance

- Documentation index: [`docs/README.md`](docs/README.md)
- Requirements & system design: [`docs/specs/2026-12-02-harbor-requirements.md`](docs/specs/2026-12-02-harbor-requirements.md), [`docs/specs/2026-12-02-harbor-design.md`](docs/specs/2026-12-02-harbor-design.md)
- Architecture Decision Records: [`docs/adr/README.md`](docs/adr/README.md) (including [`ADR-0004`](docs/adr/0004-public-repository-and-license.md) on public repository & licensing)
- Deployment & operations runbooks: [`docs/runbooks/2026-12-02-m2-deployment-runbook.md`](docs/runbooks/2026-12-02-m2-deployment-runbook.md), [`docs/runbooks/2026-12-06-mcp-ops-runbook.md`](docs/runbooks/2026-12-06-mcp-ops-runbook.md)
- Security audits & defense research: [`docs/reports/2026-12-04-harbor-security-audit.md`](docs/reports/2026-12-04-harbor-security-audit.md), [`docs/reports/2026-12-06-harbor-security-defense-research.md`](docs/reports/2026-12-06-harbor-security-defense-research.md)
- Contributing & guidelines: [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), [`AGENTS.md`](AGENTS.md)
- Private vulnerability reporting: [`SECURITY.md`](SECURITY.md) ([GitHub Private Vulnerability Reporting](https://github.com/ROM4n2/harbor/security/advisories/new))

## License & Media Rights

- **Source code & technical documentation**: Licensed under the [Apache License 2.0](LICENSE).
- **Reserved personal assets (All Rights Reserved)**: The 5 architectural photographic plates in [`web/public/plates/*.webp`](web/src/assets/PROVENANCE.md) and personal biography/portfolio copy under `web/src/data/` are **excluded** from Apache-2.0 and remain All Rights Reserved; replace them with your own assets and copy in derivative deployments (see [`NOTICE`](NOTICE)).
- **Self-hosted third-party fonts**: Barlow Condensed and JetBrains Mono under `web/src/assets/fonts/` are licensed under the **SIL Open Font License 1.1** (see [`NOTICE`](NOTICE) and [`web/src/assets/PROVENANCE.md`](web/src/assets/PROVENANCE.md)).

## Operational Boundaries

- All server, DNS, certificate, and database operations are executed by the repository owner; this repository contains no automated remote deployment.
- Never commit passwords, private keys, TLS certificates, proxy subscription files, or real server credentials.
