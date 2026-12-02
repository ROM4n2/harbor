#!/usr/bin/env python3
"""Verify M2 Nginx, Docker Compose, backup/restore scripts, and runbook invariants."""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

REQUIRED_M2_FILES = (
    "deploy/compose/Dockerfile.api",
    "deploy/compose/docker-compose.yml",
    "deploy/compose/.env.example",
    "deploy/nginx/http.conf.template",
    "scripts/backup_harbor.sh",
    "scripts/restore_harbor.sh",
    "docs/2026-12-02-m2-deployment-runbook.md",
)

REQUIRED_M2_5_FILES = (
    ".github/workflows/ci.yml",
    "scripts/verify_backup_freshness.py",
    "deploy/systemd/harbor-backup.service",
    "deploy/systemd/harbor-backup.timer",
    "deploy/systemd/harbor-restore-drill.service",
    "deploy/systemd/harbor-restore-drill.timer",
    "docs/2026-12-03-m2-5-ops-runbook.md",
)

REQUIRED_ENV_KEYS = (
    "HARBOR_DOMAIN",
    "HARBOR_PROXY_SNI",
    "HARBOR_ANYTLS_PORT",
    "HARBOR_HTTPS_INTERNAL_PORT",
    "HARBOR_SSL_CERT_DIR",
    "HARBOR_WEB_IMAGE",
    "HARBOR_API_IMAGE",
    "HARBOR_API_PORT",
    "HARBOR_POSTGRES_DB",
    "HARBOR_POSTGRES_USER",
    "HARBOR_POSTGRES_PASSWORD",
    "HARBOR_DATABASE_URL",
    "HARBOR_REDIS_PASSWORD",
    "HARBOR_SESSION_SECRET",
    "HARBOR_COOKIE_DOMAIN",
    "HARBOR_COOKIE_SECURE",
    "HARBOR_MAX_UPLOAD_BYTES",
    "HARBOR_DECODE_CONCURRENCY",
)

IPV4_RE = re.compile(r"\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b")
PRIVATE_KEY_RE = re.compile(r"BEGIN [A-Z0-9 ]*PRIVATE KEY")
ALLOWED_IPS = frozenset({"127.0.0.1", "0.0.0.0", "255.255.255.255", "172.16.0.0"})


def _read_text(rel_path: str, errors: list[str]) -> str:
    path = ROOT / rel_path
    if not path.is_file():
        errors.append(f"[MISSING] Required M2 file not found: {rel_path}")
        return ""
    return path.read_text(encoding="utf-8")


def _check_no_leaks(rel_path: str, text: str, errors: list[str]) -> None:
    if PRIVATE_KEY_RE.search(text):
        errors.append(f"[SECRET] Private key marker found in {rel_path}")
    for match in IPV4_RE.finditer(text):
        ip = match.group(0)
        if ip in ALLOWED_IPS or ip.startswith(("192.0.2.", "198.51.100.", "203.0.113.")):
            continue
        errors.append(f"[SECRET] Non-loopback/non-doc IPv4 {ip} found in {rel_path}")


def _extract_service_block(compose_text: str, service_name: str) -> str:
    lines = compose_text.splitlines()
    start = None
    for idx, line in enumerate(lines):
        if line == f"  {service_name}:":
            start = idx
            continue
        if start is not None and re.match(r"^(?:[a-z]+:|  [a-z0-9_-]+:)", line):
            return "\n".join(lines[start:idx])
    return "\n".join(lines[start:]) if start is not None else ""


def _check_compose(text: str, errors: list[str]) -> None:
    if not text:
        return
    for svc in ("harbor-web", "harbor-api", "harbor-postgres", "harbor-redis"):
        if not _extract_service_block(text, svc):
            errors.append(f"[COMPOSE] Missing service '{svc}'")

    for db_svc in ("harbor-postgres", "harbor-redis"):
        block = _extract_service_block(text, db_svc)
        if re.search(r"^\s+ports:", block, re.MULTILINE):
            errors.append(f"[COMPOSE] Service '{db_svc}' must not expose host ports")

    api_block = _extract_service_block(text, "harbor-api")
    if "127.0.0.1:${HARBOR_API_PORT}:8080" not in api_block:
        errors.append("[COMPOSE] harbor-api must bind loopback only: 127.0.0.1:${HARBOR_API_PORT}:8080")
    if "harbor-media:/var/lib/harbor/media:rw" not in api_block:
        errors.append("[COMPOSE] harbor-api must mount harbor-media:rw")

    web_block = _extract_service_block(text, "harbor-web")
    if "harbor-media:/var/lib/harbor/media:ro" not in web_block:
        errors.append("[COMPOSE] harbor-web must mount harbor-media:ro")
    if "harbor-net:" not in text:
        errors.append("[COMPOSE] Private bridge network harbor-net missing")


SECRET_ENV_KEYS = (
    "HARBOR_POSTGRES_PASSWORD",
    "HARBOR_REDIS_PASSWORD",
    "HARBOR_SESSION_SECRET",
)
PLACEHOLDER_PREFIXES = ("replace-with-", "change-me-", "example-", "placeholder-")


def _is_placeholder_secret(val: str) -> bool:
    lowered = val.strip().lower()
    if lowered.startswith(PLACEHOLDER_PREFIXES):
        return True
    return lowered.startswith("<") and lowered.endswith(">")


def _check_env_example(text: str, errors: list[str]) -> None:
    if not text:
        return
    vals: dict[str, str] = {}
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        vals[key.strip()] = val.strip()
    for key in REQUIRED_ENV_KEYS:
        if key not in vals or not vals[key]:
            errors.append(f"[ENV] Missing or empty required key in .env.example: {key}")
    for sec_key in SECRET_ENV_KEYS:
        val = vals.get(sec_key, "")
        if val and not _is_placeholder_secret(val):
            errors.append(f"[SECRET] {sec_key} in .env.example must be an explicit placeholder (e.g. change-me-*)")
    dsn = vals.get("HARBOR_DATABASE_URL", "")
    dsn_match = re.match(r"^postgres(?:ql)?://[^:]+:([^@]+)@", dsn)
    if dsn_match and not _is_placeholder_secret(dsn_match.group(1)):
        errors.append("[SECRET] HARBOR_DATABASE_URL password in .env.example must be an explicit placeholder")


def _extract_location_blocks(http_text: str, prefix: str) -> list[str]:
    blocks: list[str] = []
    for match in re.finditer(rf"location\s+{re.escape(prefix)}\s*\{{", http_text):
        depth = 1
        idx = match.end()
        while idx < len(http_text) and depth > 0:
            if http_text[idx] == "{":
                depth += 1
            elif http_text[idx] == "}":
                depth -= 1
            idx += 1
        blocks.append(http_text[match.end():idx - 1])
    return blocks


def _check_nginx_and_ssot(http_text: str, errors: list[str]) -> None:
    if not http_text:
        return
    required = (
        "try_files $uri $uri/ /index.html;",
        "/space.html",
        "location /api/",
        "location /api/v1/public/",
        "location /media/public/",
        "location /_private_media/",
        "internal;",
        "alias /var/lib/harbor/media/private/;",
        "alias /var/lib/harbor/media/public/;",
        "client_max_body_size 25m;",
    )
    for token in required:
        if token not in http_text:
            errors.append(f"[NGINX] Missing required M2 directive '{token}' in http.conf.template")

    for loc_prefix in ("/assets/", "/media/public/"):
        blocks = _extract_location_blocks(http_text, loc_prefix)
        if not blocks:
            errors.append(f"[NGINX] Expected at least one location {loc_prefix} block")
        for body in blocks:
            if "Strict-Transport-Security" not in body or "X-Content-Type-Options" not in body:
                errors.append(f"[NGINX] {loc_prefix} location block missing re-declared security headers (P3)")

    media_handler = _read_text("server/internal/api/media_handlers.go", errors)
    if media_handler and '"/_private_media/"' not in media_handler:
        errors.append("[SSOT] Go serveMediaHandler must emit X-Accel-Redirect prefix '/_private_media/'")


def _check_scripts(errors: list[str]) -> None:
    for rel in ("scripts/backup_harbor.sh", "scripts/restore_harbor.sh"):
        path = ROOT / rel
        if not path.is_file():
            continue
        raw = path.read_bytes()
        if b"\r\n" in raw:
            errors.append(f"[EOL] {rel} must use LF line endings, found CRLF")
        text = raw.decode("utf-8", errors="replace")
        if "sha256sum" not in text:
            errors.append(f"[BACKUP] {rel} must verify or emit sha256sum")
        if "backup" in rel and "pg_dump" not in text:
            errors.append(f"[BACKUP] {rel} must invoke pg_dump")
        if "restore" in rel:
            if "pg_restore" not in text:
                errors.append(f"[BACKUP] {rel} must invoke pg_restore")
            for guard in ("HARBOR_POSTGRES_DB", "/var/lib/harbor/media", "^[a-zA-Z0-9_]+$"):
                if guard not in text:
                    errors.append(f"[BACKUP] {rel} missing production-clobber guard token '{guard}'")


def _check_ci_workflow(text: str, errors: list[str]) -> None:
    if not text:
        return
    required_commands = (
        "scripts/check_repo_hygiene.py --all",
        "scripts/check_repo_structure.py --all",
        "scripts/verify_m1_edge.py",
        "scripts/verify_m2_stack.py",
        "scripts/verify_backup_freshness.py --self-test",
        "go -C server test -race ./...",
        "go -C server vet ./...",
        "npm --prefix web run typecheck",
        "npm --prefix web test",
        "npm --prefix web run build",
    )
    for cmd in required_commands:
        if cmd not in text:
            errors.append(f"[CI] Missing AGENTS.md verification gate in ci.yml: {cmd}")
    forbidden_deploy = ("ssh ", "scp ", "rsync ", "ssh-action", "ssh-agent")
    lowered = text.lower()
    for token in forbidden_deploy:
        if token in lowered:
            errors.append(f"[CI] Remote SSH deploy token '{token.strip()}' is forbidden in ci.yml")


def _check_backup_hardening(backup_text: str, errors: list[str]) -> None:
    if not backup_text:
        return
    if '[[ -n "${RCLONE_REMOTE}" ]] && command -v rclone' in backup_text:
        errors.append("[BACKUP] backup_harbor.sh must not silently skip missing rclone when RCLONE_REMOTE is set")
    required_tokens = (
        "command -v rclone",
        "latest-status.json",
        "last_verified_backup_utc",
        "snapshot_dir",
        "offsite_synced",
        "sha256_verified",
        "HARBOR_BACKUP_WEBHOOK_URL",
    )
    for token in required_tokens:
        if token not in backup_text:
            errors.append(f"[BACKUP] backup_harbor.sh missing hardened contract token: {token}")
    if "exit 2" not in backup_text and "exit 1" not in backup_text:
        errors.append("[BACKUP] backup_harbor.sh must exit non-zero on missing rclone config error")


def _check_systemd_and_runbook(contents: dict[str, str], errors: list[str]) -> None:
    for unit_name in ("harbor-backup", "harbor-restore-drill"):
        svc = contents.get(f"deploy/systemd/{unit_name}.service", "")
        tmr = contents.get(f"deploy/systemd/{unit_name}.timer", "")
        if svc and "ExecStart=" not in svc:
            errors.append(f"[SYSTEMD] {unit_name}.service missing ExecStart=")
        if tmr and ("OnCalendar=" not in tmr or "Persistent=true" not in tmr):
            errors.append(f"[SYSTEMD] {unit_name}.timer must declare OnCalendar= and Persistent=true")
    backup_svc = contents.get("deploy/systemd/harbor-backup.service", "")
    if backup_svc and ("backup_harbor.sh" not in backup_svc or "verify_backup_freshness.py" not in backup_svc):
        errors.append("[SYSTEMD] harbor-backup.service must invoke backup_harbor.sh and verify_backup_freshness.py")
    drill_svc = contents.get("deploy/systemd/harbor-restore-drill.service", "")
    if drill_svc and "restore_harbor.sh" not in drill_svc:
        errors.append("[SYSTEMD] harbor-restore-drill.service must invoke restore_harbor.sh")
    runbook = contents.get("docs/2026-12-03-m2-5-ops-runbook.md", "")
    if runbook:
        for topic in ("systemd", "restore_harbor.sh", "fail2ban", "unattended-upgrades", "DIRECT", "latest-status.json"):
            if topic not in runbook:
                errors.append(f"[RUNBOOK] docs/2026-12-03-m2-5-ops-runbook.md missing topic: {topic}")


def main() -> int:
    errors: list[str] = []
    all_required = REQUIRED_M2_FILES + REQUIRED_M2_5_FILES
    contents = {rel: _read_text(rel, errors) for rel in all_required}
    for rel, text in contents.items():
        if text:
            _check_no_leaks(rel, text, errors)

    _check_compose(contents["deploy/compose/docker-compose.yml"], errors)
    _check_env_example(contents["deploy/compose/.env.example"], errors)
    _check_nginx_and_ssot(contents["deploy/nginx/http.conf.template"], errors)
    _check_scripts(errors)
    _check_ci_workflow(contents[".github/workflows/ci.yml"], errors)
    _check_backup_hardening(contents["scripts/backup_harbor.sh"], errors)
    _check_systemd_and_runbook(contents, errors)

    if errors:
        for err in errors:
            print(err, file=sys.stderr)
        return 1

    print(f"[PASS] M2+M2.5 stack contract verified ({len(all_required)} files, zero secrets, Compose+Nginx+Backup+CI+Systemd OK).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
