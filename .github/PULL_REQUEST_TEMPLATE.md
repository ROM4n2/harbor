## Summary

<!-- Describe what changed and why. Link related issues, specs, or ADRs if applicable. -->

## Scope

- [ ] `server/` (Go API / `harbor-mcp` / SQL migrations)
- [ ] `web/` (MPA frontend: Apex, `/cv`, `art.`, `space.`)
- [ ] `deploy/` (Nginx, Compose, systemd, Kubernetes)
- [ ] `scripts/` (Verification gates, backup/restore)
- [ ] `docs/` (Specs, ADRs, runbooks, reports)

## Verification

Run locally before requesting review (see `AGENTS.md`):

- [ ] `python3 scripts/check_repo_hygiene.py --all`
- [ ] `python3 scripts/check_repo_structure.py --all`
- [ ] `python3 scripts/verify_m1_edge.py && python3 scripts/verify_m2_stack.py`
- [ ] `python3 scripts/verify_k8s_manifests.py`
- [ ] `go -C server test -race ./... && go -C server vet ./...`
- [ ] `npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build`

## Security & Hygiene Checklist

- [ ] No real secrets, `.env` files, private keys, TLS certs, or private host identifiers committed
- [ ] Shell scripts (`*.sh`) and `.githooks/*` preserve LF line endings
- [ ] No generated build artifacts (`web/dist/`, `node_modules/`, `server/*.exe`) committed
