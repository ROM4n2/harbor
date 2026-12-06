#!/usr/bin/env python3
"""Build the web image and assert non-root runtime + real Nginx template rendering.

Validates both:
1. ``harbor-web``: mounts ``nginx.conf``, ``security-headers.conf``,
   ``http.conf.template`` and a temporary self-signed certificate into the
   built non-root image, renders templates with ``envsubst``, and runs ``nginx -t``.
2. ``proxy-edge``: runs the pinned ``nginx:1.27-alpine`` image as ``101:101``
   with ``tmpfs`` mounts, ``edge.conf``, and ``stream.conf.template``, renders
   with ``envsubst``, runs ``nginx -t``, and confirms ``nc`` is available for
   the TCP healthcheck.
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCKERFILE = Path("deploy/compose/Dockerfile.web")
IMAGE_TAG = "harbor-web:gate"
EDGE_IMAGE = "nginx:1.27-alpine@sha256:65645c7bb6a0661892a8b03b89d0743208a18dd2f3f17a54ef4b76fb8e2f2a10"

PROBE_ENV = {
    "HARBOR_DOMAIN": "smoke.invalid",
    "HARBOR_PROXY_SNI": "proxy-smoke.invalid",
    "HARBOR_ANYTLS_PORT": "8443",
    "HARBOR_HTTPS_INTERNAL_PORT": "8444",
    "HARBOR_API_PORT": "18080",
    "NGINX_ENVSUBST_OUTPUT_DIR": "/etc/nginx/conf.d",
}

# Probe runs inside the built harbor-web image as the image's own USER (non-root nginx).
PROBE = r"""
set -eu
uid="$(id -u)"
echo "runtime uid=$uid user=$(id -un)"
[ "$uid" -ne 0 ] || { echo "FAIL: image still runs as root"; exit 1; }
for dir in /etc/nginx/conf.d /etc/nginx/templates /run /var/cache/nginx /var/log/nginx; do
  [ -d "$dir" ] || { echo "FAIL: missing directory $dir"; exit 1; }
  [ -w "$dir" ] || { echo "FAIL: $dir is not writable at runtime"; exit 1; }
done
defined_envs='${HARBOR_DOMAIN} ${HARBOR_HTTPS_INTERNAL_PORT} ${HARBOR_API_PORT}'
envsubst "$defined_envs" < /etc/nginx/templates/http.conf.template > /etc/nginx/conf.d/http.conf
if grep -q '\${HARBOR_' /etc/nginx/conf.d/http.conf; then
  echo "FAIL: unrendered HARBOR template placeholder remained after envsubst"
  exit 1
fi
set +e
nginx_out="$(nginx -t 2>&1)"
rc=$?
set -e
echo "$nginx_out"
[ "$rc" -eq 0 ] || exit "$rc"
if echo "$nginx_out" | grep -qi 'the "user" directive makes sense only'; then
  echo "FAIL: redundant user directive warning detected in nginx -t output"
  exit 1
fi
echo IMAGE_SMOKE_OK
"""

# Probe runs inside the pinned nginx:1.27-alpine image as 101:101 with tmpfs (proxy-edge contract).
EDGE_PROBE = r"""
set -eu
uid="$(id -u)"
gid="$(id -g)"
echo "edge runtime uid=$uid gid=$gid"
[ "$uid" -eq 101 ] && [ "$gid" -eq 101 ] || { echo "FAIL: proxy-edge must run as 101:101"; exit 1; }
command -v nc >/dev/null 2>&1 || { echo "FAIL: nc missing for proxy-edge healthcheck"; exit 1; }
for dir in /etc/nginx/conf.d /run /var/cache/nginx; do
  [ -d "$dir" ] || { echo "FAIL: missing directory $dir"; exit 1; }
  [ -w "$dir" ] || { echo "FAIL: $dir is not writable at runtime"; exit 1; }
done
defined_envs='${HARBOR_DOMAIN} ${HARBOR_PROXY_SNI} ${HARBOR_ANYTLS_PORT} ${HARBOR_HTTPS_INTERNAL_PORT}'
envsubst "$defined_envs" < /etc/nginx/templates/stream.conf.template > /etc/nginx/conf.d/stream.conf
if grep -q '\${HARBOR_' /etc/nginx/conf.d/stream.conf; then
  echo "FAIL: unrendered HARBOR template placeholder remained in stream.conf"
  exit 1
fi
set +e
nginx_out="$(nginx -t 2>&1)"
rc=$?
set -e
echo "$nginx_out"
[ "$rc" -eq 0 ] || exit "$rc"
if echo "$nginx_out" | grep -qi 'the "user" directive makes sense only'; then
  echo "FAIL: redundant user directive warning detected in edge nginx -t output"
  exit 1
fi
echo EDGE_SMOKE_OK
"""


def _available_docker() -> str | None:
    docker = shutil.which("docker")
    if docker is None:
        print("[SKIP] docker binary not found; image smoke needs a docker daemon",
              file=sys.stderr)
        return None
    probe_daemon = subprocess.run(
        [docker, "info"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    if probe_daemon.returncode != 0:
        print("[SKIP] docker daemon is unavailable; skipping web image smoke",
              file=sys.stderr)
        return None
    return docker


def _generate_temp_cert(docker: str, tag: str, cert_dir: Path) -> bool:
    key_path = cert_dir / "privkey.pem"
    cert_path = cert_dir / "fullchain.pem"
    openssl = shutil.which("openssl")
    if openssl:
        cmd = [
            openssl, "req", "-x509", "-newkey", "ec",
            "-pkeyopt", "ec_paramgen_curve:prime256v1",
            "-nodes", "-days", "1",
            "-subj", "/CN=harbor-smoke.invalid",
            "-keyout", str(key_path),
            "-out", str(cert_path),
        ]
        res = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, check=False)
        if res.returncode != 0:
            print(f"[FAIL] openssl self-signed cert generation failed: {res.stderr.decode('utf-8', 'replace')}",
                  file=sys.stderr)
            return False
    else:
        gen_script = (
            "apk add --no-cache openssl >/dev/null 2>&1 && "
            "openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 "
            "-nodes -days 1 -subj /CN=harbor-smoke.invalid "
            "-keyout /certs/privkey.pem -out /certs/fullchain.pem"
        )
        res = subprocess.run(
            [docker, "run", "--rm", "--user", "0", "-v", f"{cert_dir}:/certs", "--entrypoint", "sh", tag, "-c", gen_script],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            check=False,
        )
        if res.returncode != 0:
            print(f"[FAIL] container self-signed cert generation failed: {res.stderr.decode('utf-8', 'replace')}",
                  file=sys.stderr)
            return False

    if os.name == "posix":
        os.chmod(cert_dir, 0o755)
        os.chmod(key_path, 0o644)
        os.chmod(cert_path, 0o644)
    return True


def build(docker: str, tag: str) -> bool:
    cmd = [docker, "build", "-f", str(DOCKERFILE), "-t", tag, str(ROOT)]
    print(f"[INFO] {' '.join(cmd)}", flush=True)
    return subprocess.run(cmd, cwd=ROOT, check=False).returncode == 0


def probe(docker: str, tag: str) -> bool:
    with tempfile.TemporaryDirectory(prefix="harbor-web-smoke-certs-") as tmp:
        cert_dir = Path(tmp)
        if not _generate_temp_cert(docker, tag, cert_dir):
            return False
        mounts = (
            (ROOT / "deploy/nginx/nginx.conf", "/etc/nginx/nginx.conf"),
            (ROOT / "deploy/nginx/security-headers.conf", "/etc/nginx/snippets/security-headers.conf"),
            (ROOT / "deploy/nginx/http.conf.template", "/etc/nginx/templates/http.conf.template"),
            (cert_dir, "/etc/nginx/certs"),
        )
        cmd = [docker, "run", "--rm"]
        for key, val in PROBE_ENV.items():
            cmd.extend(["-e", f"{key}={val}"])
        for src, dst in mounts:
            cmd.extend(["-v", f"{src}:{dst}:ro"])
        cmd.extend(["--entrypoint", "sh", tag, "-c", PROBE])
        if subprocess.run(cmd, cwd=ROOT, check=False).returncode != 0:
            return False

    edge_cmd = [
        docker, "run", "--rm",
        "--user", "101:101",
        "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges:true",
        "--tmpfs", "/run:uid=101,gid=101,mode=0755",
        "--tmpfs", "/var/cache/nginx:uid=101,gid=101,mode=0755",
        "--tmpfs", "/etc/nginx/conf.d:uid=101,gid=101,mode=0755",
    ]
    for key, val in PROBE_ENV.items():
        edge_cmd.extend(["-e", f"{key}={val}"])
    edge_mounts = (
        (ROOT / "deploy/nginx/edge.conf", "/etc/nginx/nginx.conf"),
        (ROOT / "deploy/nginx/stream.conf.template", "/etc/nginx/templates/stream.conf.template"),
    )
    for src, dst in edge_mounts:
        edge_cmd.extend(["-v", f"{src}:{dst}:ro"])
    edge_cmd.extend(["--entrypoint", "sh", EDGE_IMAGE, "-c", EDGE_PROBE])
    return subprocess.run(edge_cmd, cwd=ROOT, check=False).returncode == 0


def cleanup(docker: str, tag: str) -> None:
    subprocess.run([docker, "rmi", "-f", tag], check=False,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", default=IMAGE_TAG)
    parser.add_argument("--keep", action="store_true", help="keep the built image")
    args = parser.parse_args(argv)

    docker = _available_docker()
    if docker is None:
        return 0

    try:
        if not build(docker, args.tag):
            print("[FAIL] image build failed", file=sys.stderr)
            return 1
        if not probe(docker, args.tag):
            print("[FAIL] runtime invariant & real Nginx template probe failed", file=sys.stderr)
            return 1
    finally:
        if not args.keep:
            cleanup(docker, args.tag)

    print("[PASS] web image runs as non-root and passes nginx -t on rendered real templates")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
