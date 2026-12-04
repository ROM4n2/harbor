#!/usr/bin/env python3
"""Build the web image and assert its non-root runtime invariants.

This gate exists because a static ``docker compose config -q`` cannot see
filesystem ownership inside the image. Every assertion here maps to a real
2026-12-04 production failure (see docs/reports/2026-12-04-p2-hardening-incident-review.md).
"""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCKERFILE = Path("deploy/compose/Dockerfile.web")
IMAGE_TAG = "harbor-web:gate"

# Probe runs inside the built image as the image's own USER.
PROBE = r"""
set -eu
uid="$(id -u)"
echo "runtime uid=$uid user=$(id -un)"
[ "$uid" -ne 0 ] || { echo "FAIL: image still runs as root"; exit 1; }
for dir in /etc/nginx/conf.d /etc/nginx/templates /run /var/cache/nginx /var/log/nginx; do
  [ -d "$dir" ] || { echo "FAIL: missing directory $dir"; exit 1; }
  [ -w "$dir" ] || { echo "FAIL: $dir is not writable at runtime"; exit 1; }
done
nginx -t
echo IMAGE_SMOKE_OK
"""


def _docker() -> str | None:
    return shutil.which("docker")


def build(docker: str, tag: str) -> bool:
    cmd = [docker, "build", "-f", str(DOCKERFILE), "-t", tag, str(ROOT)]
    print(f"[INFO] {' '.join(cmd)}", flush=True)
    return subprocess.run(cmd, cwd=ROOT).returncode == 0


def probe(docker: str, tag: str) -> bool:
    cmd = [docker, "run", "--rm", "--entrypoint", "sh", tag, "-c", PROBE]
    return subprocess.run(cmd, cwd=ROOT).returncode == 0


def cleanup(docker: str, tag: str) -> None:
    subprocess.run([docker, "rmi", "-f", tag], check=False,
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", default=IMAGE_TAG)
    parser.add_argument("--keep", action="store_true", help="keep the built image")
    args = parser.parse_args(argv)

    docker = _docker()
    if docker is None:
        print("[SKIP] docker binary not found; image smoke needs a docker daemon",
              file=sys.stderr)
        return 0

    try:
        if not build(docker, args.tag):
            print("[FAIL] image build failed", file=sys.stderr)
            return 1
        if not probe(docker, args.tag):
            print("[FAIL] runtime invariant probe failed", file=sys.stderr)
            return 1
    finally:
        if not args.keep:
            cleanup(docker, args.tag)

    print("[PASS] web image runs as non-root with writable config, run and log dirs")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
