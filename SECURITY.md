# Security Policy

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Report vulnerabilities privately through GitHub Private Vulnerability Reporting:

- **Primary channel**: <https://github.com/ROM4n2/harbor/security/advisories/new>

When submitting a report, please include:

1. Affected component or endpoint (`server/`, `web/`, `deploy/`, `scripts/`, or live subdomain).
2. Clear reproduction steps or a minimal proof of concept.
3. Impact assessment and any suggested remediation.

## Response SLA

- **Acknowledgement**: within **72 hours** (3 business days).
- **Initial triage & severity assessment**: within **7 calendar days**.
- **Remediation & coordinated disclosure**: target fix within **14 days** for critical/high-severity issues and **30 days** for medium-severity issues, coordinated with the reporter prior to public advisory publication.

## Supported Versions

Harbor is continuously delivered from `master`. Security fixes apply to the latest commit on `master`.

| Target | Supported |
|---|---|
| `master` (HEAD) | Yes |
| Historical commits / archived docs | No |

## Scope & Safe Harbor

### In Scope

- Harbor Go API (`server/`), including authentication, session handling, media upload/processing, and `harbor-mcp`.
- Harbor Web MPA (`web/`) across Apex (`/` and `/cv`), `art.`, and `space.`.
- Edge/deployment templates (`deploy/nginx/`, `deploy/compose/`, `deploy/k8s/`, `scripts/`).

### Out of Scope

- Denial-of-Service (volumetric floods or resource exhaustion against the live personal VPS).
- Social engineering, phishing, or physical attacks.
- Automated scanner noise without a demonstrable security impact.
- Findings in third-party dependencies without a reachable exploit path in Harbor.

Good-faith security research following this policy—without accessing or modifying other users' private data, degrading service availability, or exfiltrating production data—will not face legal action from the repository owner.
