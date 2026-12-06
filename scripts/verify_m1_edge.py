#!/usr/bin/env python3
"""Verify M1 edge templates, Nginx SSOT headers, ops configs, and zero-credential hygiene."""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

REQUIRED_FILES = (
    "deploy/nginx/edge.conf",
    "deploy/nginx/nginx.conf",
    "deploy/nginx/security-headers.conf",
    "deploy/nginx/stream.conf.template",
    "deploy/nginx/http.conf.template",
    "deploy/logrotate/harbor-nginx",
    "deploy/acme/README.md",
    "deploy/compose/Dockerfile.web",
    "deploy/compose/docker-compose.yml",
    "deploy/compose/.env.example",
    "docs/runbooks/archive/2026-12-02-m1-deployment-runbook.md",
)

REQUIRED_ENV_KEYS = (
    "HARBOR_DOMAIN",
    "HARBOR_PROXY_SNI",
    "HARBOR_ANYTLS_PORT",
    "HARBOR_HTTPS_INTERNAL_PORT",
    "HARBOR_SSL_CERT_DIR",
    "HARBOR_WEB_IMAGE",
    "HARBOR_TRUSTED_PROXIES",
)

SECURITY_HEADERS = (
    ("Content-Security-Policy", "frame-ancestors 'none'"),
    ("Permissions-Policy", "camera=()"),
    ("Strict-Transport-Security", "max-age=31536000"),
    ("X-Content-Type-Options", '"nosniff"'),
    ("X-Frame-Options", '"DENY"'),
    ("Referrer-Policy", '"strict-origin-when-cross-origin"'),
)

SNIPPET_INCLUDE = "include /etc/nginx/snippets/security-headers.conf;"

IPV4_RE = re.compile(r"\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b")
PRIVATE_KEY_RE = re.compile(r"BEGIN [A-Z0-9 ]*PRIVATE KEY")
ALLOWED_IPS = frozenset({"127.0.0.1", "0.0.0.0", "255.255.255.255", "172.16.0.0"})


def _read_text(rel_path: str, errors: list[str]) -> str:
    path = ROOT / rel_path
    if not path.is_file():
        errors.append(f"[MISSING] Required M1 edge file not found: {rel_path}")
        return ""
    return path.read_text(encoding="utf-8")


def _check_no_secrets(rel_path: str, text: str, errors: list[str]) -> None:
    if PRIVATE_KEY_RE.search(text):
        errors.append(f"[SECRET] Private key marker found in {rel_path}")
    for match in IPV4_RE.finditer(text):
        ip = match.group(0)
        if ip in ALLOWED_IPS or ip.startswith("192.0.2.") or ip.startswith("198.51.100."):
            continue
        errors.append(f"[SECRET] Non-loopback IPv4 {ip} found in {rel_path}")


def _check_env_example(text: str, errors: list[str]) -> None:
    if not text:
        return
    keys_found: dict[str, str] = {}
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, val = line.split("=", 1)
        keys_found[key.strip()] = val.strip()

    for req in REQUIRED_ENV_KEYS:
        if req not in keys_found or not keys_found[req]:
            errors.append(f"[ENV] Missing or empty required key in .env.example: {req}")


def _check_nginx_conf(web_text: str, edge_text: str, errors: list[str]) -> None:
    if web_text:
        if re.search(r"^\s*user\s+nginx\s*;", web_text, re.MULTILINE):
            errors.append("[NGINX] deploy/nginx/nginx.conf must not declare redundant 'user nginx;'")
        if re.search(r"^\s*stream\s*\{", web_text, re.MULTILINE):
            errors.append("[NGINX] deploy/nginx/nginx.conf must not declare 'stream {' (migrated to proxy-edge edge.conf)")
    if edge_text:
        if re.search(r"^\s*user\s+nginx\s*;", edge_text, re.MULTILINE):
            errors.append("[NGINX] deploy/nginx/edge.conf must not declare redundant 'user nginx;'")
        if "include /etc/nginx/conf.d/stream.conf;" not in edge_text or not re.search(r"^\s*stream\s*\{", edge_text, re.MULTILINE):
            errors.append("[NGINX] deploy/nginx/edge.conf must declare stream {} including /etc/nginx/conf.d/stream.conf")
        if re.search(r"^\s*http\s*\{", edge_text, re.MULTILINE):
            errors.append("[NGINX] deploy/nginx/edge.conf must remain L4 stream-only (no http {} block)")


def _check_security_headers_snippet(text: str, errors: list[str]) -> None:
    if not text:
        return
    for header, expected_fragment in SECURITY_HEADERS:
        pattern = re.compile(
            rf"^\s*add_header\s+{re.escape(header)}\s+.*{re.escape(expected_fragment)}.*\balways\s*;",
            re.MULTILINE,
        )
        if not pattern.search(text):
            errors.append(
                f"[HEADERS] security-headers.conf missing '{header}' with '{expected_fragment}' and 'always;'"
            )


def _check_stream_template(text: str, errors: list[str]) -> None:
    if not text:
        return
    required_tokens = (
        "ssl_preread on;",
        "$ssl_preread_server_name",
        "${HARBOR_PROXY_SNI}",
        "${HARBOR_ANYTLS_PORT}",
        "${HARBOR_HTTPS_INTERNAL_PORT}",
    )
    for token in required_tokens:
        if token not in text:
            errors.append(f"[STREAM] Missing required directive/token '{token}' in stream.conf.template")


def _extract_all_locations(http_text: str) -> list[tuple[str, str]]:
    locations: list[tuple[str, str]] = []
    for match in re.finditer(r"location\s+([^{]+?)\s*\{", http_text):
        depth = 1
        idx = match.end()
        while idx < len(http_text) and depth > 0:
            if http_text[idx] == "{":
                depth += 1
            elif http_text[idx] == "}":
                depth -= 1
            idx += 1
        locations.append((match.group(1).strip(), http_text[match.end():idx - 1]))
    return locations


def _check_http_locations(http_text: str, errors: list[str]) -> None:
    locations = _extract_all_locations(http_text)
    if not locations:
        errors.append("[HTTP] No location blocks found in http.conf.template")
        return
    media_blocks = [body for target, body in locations if target == "/api/v1/media/"]
    if not media_blocks or any("limit_req zone=harbor_media burst=120 nodelay;" not in b for b in media_blocks):
        errors.append("[HTTP] location /api/v1/media/ must enforce 'limit_req zone=harbor_media burst=120 nodelay;'")
    plates_blocks = [body for target, body in locations if target == "/plates/"]
    if len(plates_blocks) < 3:
        errors.append("[HTTP] Expected location /plates/ in all 3 HTTPS servers (apex, art., space.)")
    for body in plates_blocks:
        if "expires 7d;" not in body or 'Cache-Control "public, max-age=604800"' not in body:
            errors.append("[HTTP] location /plates/ must declare expires 7d and Cache-Control public, max-age=604800")
    for target, body in locations:
        if SNIPPET_INCLUDE not in body:
            errors.append(f"[HTTP] location '{target}' missing '{SNIPPET_INCLUDE}'")


def _check_http_template(text: str, errors: list[str]) -> None:
    if not text:
        return
    required_tokens = (
        "limit_req_zone $binary_remote_addr zone=harbor_media:10m rate=60r/s;",
        "server_name ${HARBOR_DOMAIN};",
        "server_name art.${HARBOR_DOMAIN};",
        "server_name space.${HARBOR_DOMAIN};",
        "/index.html",
        "/art.html",
        "valid_referers",
        "/_private_media/",
        "internal;",
        'Cache-Control "no-cache"',
        SNIPPET_INCLUDE,
    )
    for token in required_tokens:
        if token not in text:
            errors.append(f"[HTTP] Missing required directive/token '{token}' in http.conf.template")
    if not re.search(
        r"listen\s+127\.0\.0\.1:\$\{HARBOR_HTTPS_INTERNAL_PORT\}\s+ssl\s+default_server\b[^;]*;[\s\S]*?return\s+444;",
        text,
    ):
        errors.append("[HTTP] Missing HTTPS default_server block returning 444 in http.conf.template")
    for header, _ in SECURITY_HEADERS:
        if re.search(rf"add_header\s+{re.escape(header)}\b", text):
            errors.append(
                f"[HTTP] Inline security header '{header}' found in http.conf.template; use security-headers.conf SSOT"
            )
    _check_http_locations(text, errors)


def _check_ops_configs(logrotate: str, acme_readme: str, errors: list[str]) -> None:
    if logrotate:
        if not re.search(r"^\s*su\s+101\s+101\s*$", logrotate, re.MULTILINE):
            errors.append("[LOGROTATE] deploy/logrotate/harbor-nginx must declare 'su 101 101'")
        if not re.search(r"^\s*create\s+0640\s+101\s+101\s*$", logrotate, re.MULTILINE):
            errors.append("[LOGROTATE] deploy/logrotate/harbor-nginx must declare 'create 0640 101 101'")
    if acme_readme:
        if "install -d -m 700 /root/.acme.sh" not in acme_readme:
            errors.append("[ACME] deploy/acme/README.md must use 'install -d -m 700 /root/.acme.sh'")
        reload_match = re.search(r"--reloadcmd\s+'([^']+)'", acme_readme)
        if not reload_match:
            errors.append("[ACME] deploy/acme/README.md missing --reloadcmd command")
            return
        reload_cmd = reload_match.group(1)
        for token in ("chown root:101", "chmod 640", "chmod 644", "docker exec harbor-web nginx -s reload"):
            if token not in reload_cmd:
                errors.append(f"[ACME] --reloadcmd missing required step '{token}'")
        if "|| true" in reload_cmd:
            errors.append("[ACME] --reloadcmd must not suppress errors with '|| true'")


def _check_compose_and_dockerfile(dockerfile: str, compose: str, errors: list[str]) -> None:
    if dockerfile and ("npm run build" not in dockerfile or "/usr/share/nginx/html" not in dockerfile):
        errors.append("[DOCKER] Dockerfile.web must build static assets and copy to /usr/share/nginx/html")
    if compose:
        if ":ro" not in compose:
            errors.append("[COMPOSE] docker-compose.yml must mount Nginx config/certs read-only (:ro)")
        if "HARBOR_DOMAIN" not in compose:
            errors.append("[COMPOSE] docker-compose.yml must pass HARBOR_DOMAIN environment contract")
        if "../nginx/edge.conf:/etc/nginx/nginx.conf:ro" not in compose:
            errors.append("[COMPOSE] docker-compose.yml must mount edge.conf read-only into proxy-edge")
        if "../nginx/security-headers.conf:/etc/nginx/snippets/security-headers.conf:ro" not in compose:
            errors.append("[COMPOSE] docker-compose.yml must mount security-headers.conf read-only into harbor-web")
        if "NET_BIND_SERVICE" in compose:
            errors.append("[COMPOSE] docker-compose.yml must remove ineffective NET_BIND_SERVICE capability")


def main() -> int:
    errors: list[str] = []
    contents = {rel: _read_text(rel, errors) for rel in REQUIRED_FILES}

    for rel, text in contents.items():
        if text:
            _check_no_secrets(rel, text, errors)

    _check_env_example(contents["deploy/compose/.env.example"], errors)
    _check_nginx_conf(contents["deploy/nginx/nginx.conf"], contents["deploy/nginx/edge.conf"], errors)
    _check_security_headers_snippet(contents["deploy/nginx/security-headers.conf"], errors)
    _check_stream_template(contents["deploy/nginx/stream.conf.template"], errors)
    _check_http_template(contents["deploy/nginx/http.conf.template"], errors)
    _check_ops_configs(contents["deploy/logrotate/harbor-nginx"], contents["deploy/acme/README.md"], errors)
    _check_compose_and_dockerfile(
        contents["deploy/compose/Dockerfile.web"],
        contents["deploy/compose/docker-compose.yml"],
        errors,
    )

    if errors:
        for err in errors:
            print(err, file=sys.stderr)
        return 1

    print(f"[PASS] M1 edge contract verified ({len(REQUIRED_FILES)} files, zero secrets, stream+http+headers+ops OK).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
