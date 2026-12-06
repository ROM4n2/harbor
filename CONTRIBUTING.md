# Contributing to Harbor

Thank you for your interest in contributing to Harbor!

## Development Workflow

1. **Fork & Branch**: Never commit directly to `master`. Create a descriptive branch from `master` (for example `feat/<slug>`, `fix/<slug>`, `docs/<slug>`, or `chore/<slug>`).
2. **Commit Prefixes**: Prefix commit messages with `feat:`, `fix:`, `docs:`, or `chore:`, describing what changed and why.
3. **Line Endings & Hygiene**:
   - Keep shell scripts (`*.sh`) and `.githooks/*` with **LF** line endings (never CRLF).
   - Never commit secrets, `.env` files (only `.env.example` placeholders), private keys, TLS certificates, or generated build outputs (`web/dist/`, `node_modules/`, `server/*.exe`).
   - Optionally enable the repository pre-commit hook locally: `git config core.hooksPath .githooks`.
4. **Documentation Rules**:
   - Place new docs in the matching `docs/` subdirectory (`specs/`, `adr/`, `runbooks/`, `reports/`) using `*-YYYY-MM-DD.md` naming.
   - Archive superseded docs under `<subdir>/archive/` and update `docs/README.md`.

## Local Verification Gates

Run the repository verification checks before opening a pull request:

```bash
python3 scripts/check_repo_hygiene.py --all
python3 scripts/check_repo_structure.py --all
python3 scripts/verify_m1_edge.py && python3 scripts/verify_m2_stack.py
python3 scripts/verify_k8s_manifests.py
go -C server test -race ./... && go -C server vet ./...
npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build
```

## Pull Requests

- Use the pull request template (`.github/PULL_REQUEST_TEMPLATE.md`) and complete every verification item.
- All CI checks and `CODEOWNERS` review are required before merging to `master`.

## Security Vulnerabilities

Do **not** open a public issue or pull request for security vulnerabilities. Follow [SECURITY.md](SECURITY.md) and submit privately via <https://github.com/ROM4n2/harbor/security/advisories/new>.

## Code of Conduct & Licensing

- Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
- By submitting a contribution, you agree that your code and documentation contributions are licensed under the **Apache License, Version 2.0** (see [LICENSE](LICENSE) and [NOTICE](NOTICE)).
