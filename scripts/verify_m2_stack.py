#!/usr/bin/env python3
"""Verify M2 Nginx, Docker Compose, backup/restore scripts, and runbook invariants."""
from __future__ import annotations

import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

REQUIRED_M2_FILES = (
    "deploy/compose/Dockerfile.api",
    "deploy/compose/docker-compose.yml",
    "deploy/compose/.env.example",
    "deploy/nginx/security-headers.conf",
    "deploy/nginx/http.conf.template",
    "scripts/backup_harbor.sh",
    "scripts/restore_harbor.sh",
    "docs/runbooks/2026-12-02-m2-deployment-runbook.md",
)

REQUIRED_M2_5_FILES = (
    ".github/workflows/ci.yml",
    "scripts/verify_backup_freshness.py",
    "scripts/smoke_web_image.py",
    "scripts/smoke_api_image.py",
    "deploy/systemd/harbor-backup.service",
    "deploy/systemd/harbor-backup.timer",
    "deploy/systemd/harbor-restore-drill.service",
    "deploy/systemd/harbor-restore-drill.timer",
    "docs/runbooks/2026-12-03-m2-5-ops-runbook.md",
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
    "HARBOR_TRUSTED_PROXIES",
)

IPV4_RE = re.compile(r"\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b")
PRIVATE_KEY_RE = re.compile(r"BEGIN [A-Z0-9 ]*PRIVATE KEY")
ALLOWED_IPS = frozenset({"127.0.0.1", "0.0.0.0", "255.255.255.255", "172.16.0.0"})
SNIPPET_INCLUDE = "include /etc/nginx/snippets/security-headers.conf;"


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


def _check_compose_db_and_redis(text: str, errors: list[str]) -> None:
    pg_block = _extract_service_block(text, "harbor-postgres")
    redis_block = _extract_service_block(text, "harbor-redis")
    for db_svc, block in (("harbor-postgres", pg_block), ("harbor-redis", redis_block)):
        if re.search(r"^\s+ports:", block, re.MULTILINE):
            errors.append(f"[COMPOSE] Service '{db_svc}' must not expose host ports")
    if 'cpus: "0.75"' not in pg_block:
        errors.append('[COMPOSE] harbor-postgres must declare cpus: "0.75"')
    if 'cpus: "0.50"' not in redis_block:
        errors.append('[COMPOSE] harbor-redis must declare cpus: "0.50"')
    if "--requirepass" in redis_block:
        errors.append("[COMPOSE] harbor-redis must not pass --requirepass in process argv")
    if "umask 077" not in redis_block or "/tmp/redis.conf" not in redis_block:
        errors.append("[COMPOSE] harbor-redis must write /tmp/redis.conf under umask 077")


def _check_compose(text: str, errors: list[str]) -> None:
    if not text:
        return
    for svc in ("proxy-edge", "harbor-web", "harbor-api", "harbor-postgres", "harbor-redis"):
        if not _extract_service_block(text, svc):
            errors.append(f"[COMPOSE] Missing service '{svc}'")

    _check_compose_db_and_redis(text, errors)

    edge_block = _extract_service_block(text, "proxy-edge")
    if edge_block:
        for req in (
            'user: "101:101"',
            "no-new-privileges:true",
            "network_mode: host",
            "../nginx/edge.conf:/etc/nginx/nginx.conf:ro",
            "../nginx/stream.conf.template:/etc/nginx/templates/stream.conf.template:ro",
            "HARBOR_PROXY_SNI",
            "HARBOR_ANYTLS_PORT",
        ):
            if req not in edge_block:
                errors.append(f"[COMPOSE] proxy-edge missing required isolation/config directive: {req}")
        if "cap_drop:" not in edge_block or "- ALL" not in edge_block:
            errors.append("[COMPOSE] proxy-edge must drop all Linux capabilities (cap_drop: [ALL])")
        if "depends_on:" in edge_block:
            errors.append("[COMPOSE] proxy-edge must not depend on harbor-web/harbor-api")

    api_block = _extract_service_block(text, "harbor-api")
    if "127.0.0.1:${HARBOR_API_PORT}:8080" not in api_block:
        errors.append("[COMPOSE] harbor-api must bind loopback only: 127.0.0.1:${HARBOR_API_PORT}:8080")
    if "harbor-media:/var/lib/harbor/media:rw" not in api_block:
        errors.append("[COMPOSE] harbor-api must mount harbor-media:rw")
    if "172.16.0.0/12" not in api_block:
        errors.append("[COMPOSE] harbor-api HARBOR_TRUSTED_PROXIES default must include 172.16.0.0/12")

    web_block = _extract_service_block(text, "harbor-web")
    if "harbor-media:/var/lib/harbor/media:ro" not in web_block:
        errors.append("[COMPOSE] harbor-web must mount harbor-media:ro")
    if "../nginx/security-headers.conf:/etc/nginx/snippets/security-headers.conf:ro" not in web_block:
        errors.append("[COMPOSE] harbor-web must mount security-headers.conf read-only")
    if "stream.conf.template" in web_block:
        errors.append("[COMPOSE] harbor-web must not mount stream.conf.template (owned by proxy-edge)")
    if "NET_BIND_SERVICE" in web_block:
        errors.append("[COMPOSE] harbor-web must not declare ineffective NET_BIND_SERVICE capability")
    if "harbor-net:" not in text:
        errors.append("[COMPOSE] Private bridge network harbor-net missing")


def _check_dockerfile_api(text: str, errors: list[str]) -> None:
    if not text:
        return
    if "addgroup -S -g 101 harbor" not in text or "adduser -S -u 100 -G harbor harbor" not in text:
        errors.append("[DOCKER] Dockerfile.api must pin UID/GID 100:101 via addgroup -S -g 101 / adduser -S -u 100")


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
    if "172.16.0.0/12" not in vals.get("HARBOR_TRUSTED_PROXIES", ""):
        errors.append("[ENV] HARBOR_TRUSTED_PROXIES in .env.example must include 172.16.0.0/12")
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


def _check_nginx_and_ssot(http_text: str, headers_text: str, errors: list[str]) -> None:
    if not http_text:
        return
    required = (
        "try_files $uri $uri/ /index.html;",
        "/space.html",
        "location /api/",
        "location /api/v1/public/",
        "location /api/v1/media/",
        "limit_req zone=harbor_media burst=120 nodelay;",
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

    for loc_prefix in ("/assets/", "/media/public/", "/plates/"):
        blocks = _extract_location_blocks(http_text, loc_prefix)
        if not blocks:
            errors.append(f"[NGINX] Expected at least one location {loc_prefix} block")
        for body in blocks:
            if SNIPPET_INCLUDE not in body:
                errors.append(f"[NGINX] {loc_prefix} location block missing SSOT '{SNIPPET_INCLUDE}'")

    if headers_text and ("Strict-Transport-Security" not in headers_text or 'X-Frame-Options "DENY"' not in headers_text):
        errors.append("[NGINX] security-headers.conf missing HSTS or X-Frame-Options DENY")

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
            for guard in ("HARBOR_POSTGRES_DB", "/var/lib/harbor/media", "^[a-zA-Z0-9_]+$", "tar -tvzf", "^[lh]"):
                if guard not in text:
                    errors.append(f"[BACKUP] {rel} missing guard token '{guard}'")


def _check_ci_workflow(text: str, errors: list[str]) -> None:
    if not text:
        return
    required_commands = (
        "scripts/check_repo_hygiene.py --all",
        "scripts/check_repo_structure.py --all",
        "scripts/verify_m1_edge.py",
        "scripts/verify_m2_stack.py",
        "scripts/verify_backup_freshness.py --self-test",
        "scripts/verify_host_prereqs.py --self-test",
        "scripts/smoke_web_image.py",
        "scripts/smoke_api_image.py",
        "scripts/verify_k8s_manifests.py",
        "HARBOR_TEST_DATABASE_URL",
        "HARBOR_TEST_REDIS_ADDR",
        "go -C server test -race ./...",
        "go -C server vet ./...",
        "npm --prefix web run typecheck",
        "npm --prefix web test",
        "npm --prefix web run build",
    )
    for cmd in required_commands:
        if cmd not in text:
            errors.append(f"[CI] Missing required verification gate/contract in ci.yml: {cmd}")
    forbidden_deploy = ("ssh ", "scp ", "rsync ", "ssh-action", "ssh-agent")
    lowered = text.lower()
    for token in forbidden_deploy:
        if token in lowered:
            errors.append(f"[CI] Remote SSH deploy token '{token.strip()}' is forbidden in ci.yml")


def _run_backup_rclone_probe(errors: list[str]) -> None:
    bash_bin = shutil.which("bash")
    if not bash_bin:
        return
    probe_ok = subprocess.run(
        [bash_bin, "-c", "echo ok"],
        capture_output=True,
        text=True,
        check=False,
    )
    if probe_ok.returncode != 0 or probe_ok.stdout.strip() != "ok":
        return

    script = """set -u
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
printf 'HARBOR_POSTGRES_DB=harbor\\nHARBOR_POSTGRES_USER=harbor\\n' > "$tmp/env_only"
PATH=/usr/bin:/bin HARBOR_ENV_FILE="$tmp/env_only" HARBOR_BACKUP_ROOT="$tmp" HARBOR_RCLONE_REMOTE="remote:harbor" bash scripts/backup_harbor.sh >/dev/null 2>&1
rc_env=$?
printf 'HARBOR_POSTGRES_DB=harbor\\nHARBOR_POSTGRES_USER=harbor\\nHARBOR_RCLONE_REMOTE=remote:harbor\\n' > "$tmp/env_file"
PATH=/usr/bin:/bin HARBOR_ENV_FILE="$tmp/env_file" HARBOR_BACKUP_ROOT="$tmp" bash scripts/backup_harbor.sh >/dev/null 2>&1
rc_file=$?
echo "RC_ENV=$rc_env RC_FILE=$rc_file"
"""
    proc = subprocess.run(
        [bash_bin, "-s"],
        cwd=ROOT,
        input=script.encode("utf-8"),
        capture_output=True,
        check=False,
    )
    stdout = proc.stdout.decode("utf-8", errors="replace")
    if "RC_ENV=2 RC_FILE=2" not in stdout:
        errors.append(
            f"[BACKUP] backup_harbor.sh behavioral rclone guard failed (expected RC_ENV=2 RC_FILE=2, got {stdout.strip()!r})"
        )


def _check_backup_hardening(backup_text: str, errors: list[str]) -> None:
    if not backup_text:
        return
    if '[[ -n "${RCLONE_REMOTE}" ]] && command -v rclone' in backup_text:
        errors.append("[BACKUP] backup_harbor.sh must not silently skip missing rclone when RCLONE_REMOTE is set")
    source_idx = backup_text.find('source "${ENV_FILE}"')
    rclone_bind_idx = backup_text.find("\nRCLONE_REMOTE=")
    rclone_guard_idx = backup_text.find("command -v rclone")
    if source_idx < 0 or rclone_bind_idx < 0 or rclone_guard_idx < 0:
        errors.append("[BACKUP] backup_harbor.sh missing ENV_FILE source or rclone guard")
    elif not (source_idx < rclone_bind_idx < rclone_guard_idx):
        errors.append("[BACKUP] backup_harbor.sh must source ENV_FILE before binding RCLONE_REMOTE and guarding rclone")

    required_tokens = (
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
    _run_backup_rclone_probe(errors)


def _check_systemd_and_runbook(contents: dict[str, str], errors: list[str]) -> None:
    for unit_name in ("harbor-backup", "harbor-restore-drill"):
        svc = contents.get(f"deploy/systemd/{unit_name}.service", "")
        tmr = contents.get(f"deploy/systemd/{unit_name}.timer", "")
        if svc:
            exec_lines = [ln for ln in svc.splitlines() if ln.startswith("ExecStart=")]
            if not exec_lines:
                errors.append(f"[SYSTEMD] {unit_name}.service missing ExecStart=")
            for ln in exec_lines:
                if "$" in ln or "%" in ln:
                    errors.append(f"[SYSTEMD] {unit_name}.service ExecStart must avoid unescaped $ or % expansion: {ln}")
        if tmr and ("OnCalendar=" not in tmr or "Persistent=true" not in tmr):
            errors.append(f"[SYSTEMD] {unit_name}.timer must declare OnCalendar= and Persistent=true")
    backup_svc = contents.get("deploy/systemd/harbor-backup.service", "")
    if backup_svc and ("backup_harbor.sh" not in backup_svc or "verify_backup_freshness.py" not in backup_svc):
        errors.append("[SYSTEMD] harbor-backup.service must invoke backup_harbor.sh and verify_backup_freshness.py")
    drill_svc = contents.get("deploy/systemd/harbor-restore-drill.service", "")
    if drill_svc and ("restore_harbor.sh" not in drill_svc or "latest-status.json" not in drill_svc):
        errors.append("[SYSTEMD] harbor-restore-drill.service must invoke restore_harbor.sh using latest-status.json")
    runbook = contents.get("docs/runbooks/2026-12-03-m2-5-ops-runbook.md", "")
    if runbook:
        for topic in ("systemd", "restore_harbor.sh", "fail2ban", "unattended-upgrades", "DIRECT", "latest-status.json"):
            if topic not in runbook:
                errors.append(f"[RUNBOOK] docs/runbooks/2026-12-03-m2-5-ops-runbook.md missing topic: {topic}")


def main() -> int:
    errors: list[str] = []
    all_required = REQUIRED_M2_FILES + REQUIRED_M2_5_FILES
    contents = {rel: _read_text(rel, errors) for rel in all_required}
    for rel, text in contents.items():
        if text:
            _check_no_leaks(rel, text, errors)

    _check_dockerfile_api(contents["deploy/compose/Dockerfile.api"], errors)
    _check_compose(contents["deploy/compose/docker-compose.yml"], errors)
    _check_env_example(contents["deploy/compose/.env.example"], errors)
    _check_nginx_and_ssot(
        contents["deploy/nginx/http.conf.template"],
        contents["deploy/nginx/security-headers.conf"],
        errors,
    )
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
