#!/usr/bin/env python3
"""Verify M1 edge templates, Docker Compose contract, and zero-credential hygiene."""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

REQUIRED_FILES = (
    "deploy/nginx/nginx.conf",
    "deploy/nginx/stream.conf.template",
    "deploy/nginx/http.conf.template",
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
)

IPV4_RE = re.compile(r"\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b")
PRIVATE_KEY_RE = re.compile(r"BEGIN [A-Z0-9 ]*PRIVATE KEY")
ALLOWED_IPS = frozenset({"127.0.0.1", "0.0.0.0", "255.255.255.255"})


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


def _check_http_template(text: str, errors: list[str]) -> None:
    if not text:
        return
    required_tokens = (
        "server_name ${HARBOR_DOMAIN};",
        "server_name art.${HARBOR_DOMAIN};",
        "server_name space.${HARBOR_DOMAIN};",
        "/index.html",
        "/art.html",
        "valid_referers",
        "/_private_media/",
        "internal;",
        "Strict-Transport-Security",
        "X-Content-Type-Options",
    )
    for token in required_tokens:
        if token not in text:
            errors.append(f"[HTTP] Missing required directive/token '{token}' in http.conf.template")


def _check_compose_and_dockerfile(dockerfile: str, compose: str, errors: list[str]) -> None:
    if dockerfile and ("npm run build" not in dockerfile or "/usr/share/nginx/html" not in dockerfile):
        errors.append("[DOCKER] Dockerfile.web must build static assets and copy to /usr/share/nginx/html")
    if compose:
        if ":ro" not in compose:
            errors.append("[COMPOSE] docker-compose.yml must mount Nginx config/certs read-only (:ro)")
        if "HARBOR_DOMAIN" not in compose:
            errors.append("[COMPOSE] docker-compose.yml must pass HARBOR_DOMAIN environment contract")


def main() -> int:
    errors: list[str] = []
    contents = {rel: _read_text(rel, errors) for rel in REQUIRED_FILES}

    for rel, text in contents.items():
        if text:
            _check_no_secrets(rel, text, errors)

    _check_env_example(contents["deploy/compose/.env.example"], errors)
    _check_stream_template(contents["deploy/nginx/stream.conf.template"], errors)
    _check_http_template(contents["deploy/nginx/http.conf.template"], errors)
    _check_compose_and_dockerfile(
        contents["deploy/compose/Dockerfile.web"],
        contents["deploy/compose/docker-compose.yml"],
        errors,
    )

    if errors:
        for err in errors:
            print(err, file=sys.stderr)
        return 1

    print(f"[PASS] M1 edge contract verified ({len(REQUIRED_FILES)} files, zero secrets, stream+http+compose OK).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
