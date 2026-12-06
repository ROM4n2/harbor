#!/usr/bin/env python3
"""Build the API image and assert non-root UID/GID (100:101) and writable media dir."""
from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCKERFILE = Path("deploy/compose/Dockerfile.api")
IMAGE_TAG = "harbor-api:gate"

PROBE = r"""
set -eu
uid="$(id -u)"
gid="$(id -g)"
echo "runtime uid=$uid gid=$gid user=$(id -un)"
[ "$uid" -eq 100 ] || { echo "FAIL: expected uid=100, got $uid"; exit 1; }
[ "$gid" -eq 101 ] || { echo "FAIL: expected gid=101, got $gid"; exit 1; }
for dir in /var/lib/harbor/media /var/lib/harbor/media/public /var/lib/harbor/media/private; do
  [ -d "$dir" ] || { echo "FAIL: missing directory $dir"; exit 1; }
  [ -w "$dir" ] || { echo "FAIL: $dir is not writable at runtime"; exit 1; }
  touch "$dir/.smoke-probe" && rm -f "$dir/.smoke-probe"
done
[ -x /usr/local/bin/harbor-api ] || { echo "FAIL: /usr/local/bin/harbor-api is not executable"; exit 1; }
echo API_IMAGE_SMOKE_OK
"""


def _available_docker() -> str | None:
    docker = shutil.which("docker")
    if docker is None:
        print("[SKIP] docker binary not found; api image smoke needs a docker daemon",
              file=sys.stderr)
        return None
    probe_daemon = subprocess.run(
        [docker, "info"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )
    if probe_daemon.returncode != 0:
        print("[SKIP] docker daemon is unavailable; skipping api image smoke",
              file=sys.stderr)
        return None
    return docker


def build(docker: str, tag: str) -> bool:
    cmd = [docker, "build", "-f", str(DOCKERFILE), "-t", tag, str(ROOT)]
    print(f"[INFO] {' '.join(cmd)}", flush=True)
    return subprocess.run(cmd, cwd=ROOT, check=False).returncode == 0


def probe(docker: str, tag: str) -> bool:
    cmd = [docker, "run", "--rm", "--entrypoint", "sh", tag, "-c", PROBE]
    return subprocess.run(cmd, cwd=ROOT, check=False).returncode == 0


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
            print("[FAIL] api image build failed", file=sys.stderr)
            return 1
        if not probe(docker, args.tag):
            print("[FAIL] api image runtime invariant probe failed", file=sys.stderr)
            return 1
    finally:
        if not args.keep:
            cleanup(docker, args.tag)

    print("[PASS] api image runs as uid=100 gid=101 with writable media directories")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
