#!/usr/bin/env python3
"""Audit host prerequisites required by the non-root Harbor containers.

Run this on the VPS before switching containers. It answers one question that
no CI gate can: given the files and sysctls that already exist on this machine,
can uid 101 (nginx), uid 100 (harbor) and uid 70 (postgres) actually read or
write what their containers will mount?

``--self-test`` exercises the permission model against synthetic stat values,
so CI can gate the logic itself without a privileged host.
"""
from __future__ import annotations

import argparse
import os
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SYSCTL_PATH = Path("/proc/sys/net/ipv4/ip_unprivileged_port_start")
BITS = {"r": 0o4, "w": 0o2, "x": 0o1}
ENV_REL_PATH = "deploy/compose/.env"


@dataclass(frozen=True)
class Actor:
    name: str
    uid: int
    gid: int


@dataclass(frozen=True)
class Need:
    scope: str   # "host" = absolute path under --root, "repo" = path under --repo
    rel: str
    actor: Actor
    want: str
    why: str


NGINX = Actor("nginx", 101, 101)
HARBOR = Actor("harbor", 100, 101)
POSTGRES = Actor("postgres", 70, 70)

NEEDS = (
    Need("host", "opt/harbor/certs", NGINX, "x", "edge certificate directory must be traversable"),
    Need("host", "opt/harbor/certs/privkey.pem", NGINX, "r", "TLS private key must be readable"),
    Need("host", "opt/harbor/certs/fullchain.pem", NGINX, "r", "TLS certificate must be readable"),
    Need("host", "opt/harbor/certs/db", POSTGRES, "x", "postgres must enter the DB certificate directory"),
    Need("host", "opt/harbor/certs/db", HARBOR, "x", "api must enter the DB certificate directory"),
    Need("host", "opt/harbor/certs/db/server.crt", POSTGRES, "r", "postgres needs its TLS certificate readable"),
    Need("host", "opt/harbor/certs/db/server.key", POSTGRES, "r", "postgres needs its TLS key readable"),
    Need("host", "opt/harbor/certs/db/ca.crt", POSTGRES, "r", "postgres needs the CA bundle readable"),
    Need("host", "opt/harbor/certs/db/ca.crt", HARBOR, "r", "api needs the CA bundle for verify-full"),
    Need("repo", "deploy/nginx/edge.conf", NGINX, "r", "bind-mounted proxy-edge config must be readable"),
    Need("repo", "deploy/nginx/nginx.conf", NGINX, "r", "bind-mounted nginx.conf must be readable"),
    Need("repo", "deploy/nginx/security-headers.conf", NGINX, "r", "security headers snippet must be readable"),
    Need("repo", "deploy/nginx/http.conf.template", NGINX, "r", "http template must be readable"),
    Need("repo", "deploy/nginx/stream.conf.template", NGINX, "r", "stream template must be readable"),
    Need("repo", "logs/nginx", NGINX, "wx", "nginx writes access.log and error.log here"),
)


def granted_bits(mode: int, actor: Actor, owner: int, group: int) -> int:
    """Return the permission triplet that applies to ``actor``."""
    if actor.uid == owner:
        return (mode >> 6) & 0o7
    if actor.gid == group:
        return (mode >> 3) & 0o7
    return mode & 0o7


def needed_bits(spec: str) -> int:
    total = 0
    for letter in spec:
        total |= BITS[letter]
    return total


def satisfied(mode: int, actor: Actor, owner: int, group: int, spec: str) -> bool:
    """True when ``actor`` holds every permission in ``spec`` on this inode."""
    return granted_bits(mode, actor, owner, group) & needed_bits(spec) == needed_bits(spec)


def env_file_mode_ok(mode: int) -> bool:
    """True when file permissions are strictly <= 0600 (no group/other/exec bits)."""
    return (mode & 0o177) == 0


def traversable(path: Path, actor: Actor) -> bool:
    """Every ancestor directory must be searchable by ``actor``.

    The target itself is intentionally excluded: regular files do not need the
    execute bit, so starting the walk at ``path`` would flag every 0640 key.
    """
    current = path.parent
    while True:
        info = current.stat()
        if not satisfied(info.st_mode, actor, info.st_uid, info.st_gid, "x"):
            return False
        if current.parent == current:
            return True
        current = current.parent


def describe(info) -> str:
    return (f"mode={oct(info.st_mode & 0o777)} "
            f"owner={info.st_uid}:{info.st_gid}")


def audit(need: Need, base: Path, issues: list[str]) -> None:
    target = base / need.rel
    if not target.exists():
        issues.append(f"[MISSING] {need.rel}: {need.why}")
        return
    if not traversable(target, need.actor):
        issues.append(f"[TRAVERSE] {need.rel}: {need.actor.name} cannot search a parent directory")
        return
    info = target.stat()
    if not satisfied(info.st_mode, need.actor, info.st_uid, info.st_gid, need.want):
        issues.append(f"[PERM] {need.rel}: {need.actor.name}(uid={need.actor.uid}) "
                      f"needs '{need.want}' but {describe(info)}")


def audit_env_file(repo: Path, issues: list[str]) -> None:
    env_path = repo / ENV_REL_PATH
    if not env_path.exists():
        return
    info = env_path.stat()
    if not env_file_mode_ok(info.st_mode):
        issues.append(
            f"[PERM] {ENV_REL_PATH}: secret env file must be mode <= 0600 but {describe(info)}"
        )


def port_start(sysctl_file: Path) -> int | None:
    try:
        return int(sysctl_file.read_text(encoding="utf-8").strip())
    except (OSError, ValueError):
        return None


def collect(root: Path, repo: Path, sysctl_file: Path) -> list[str]:
    issues: list[str] = []
    for need in NEEDS:
        audit(need, root if need.scope == "host" else repo, issues)
    audit_env_file(repo, issues)
    value = port_start(sysctl_file)
    if value is None:
        issues.append(f"[SYSCTL] cannot read net.ipv4.ip_unprivileged_port_start from {sysctl_file}")
    elif value > 80:
        issues.append(f"[SYSCTL] net.ipv4.ip_unprivileged_port_start={value} blocks non-root "
                      "nginx from binding 443; set it to 80")
    return issues


def traverse_regressions() -> list[str]:
    """Regression cases for the ancestor-only walk (a 0640 key must be usable)."""
    if os.name != "posix":
        print("[SKIP] traverse regression cases require POSIX permission bits")
        return []

    problems: list[str] = []
    with tempfile.TemporaryDirectory() as tmp:
        holder = Path(tmp) / "certs"
        holder.mkdir()
        key = holder / "server.key"
        key.write_text("x", encoding="utf-8")
        os.chmod(key, 0o640)
        os.chmod(holder, 0o755)

        info = holder.stat()
        me = Actor("self", info.st_uid, info.st_gid)
        if not traversable(key, me):
            problems.append("traversable(): 0640 file under 0755 directory was rejected")

        os.chmod(holder, 0o700)
        if not traversable(key, me):
            problems.append("traversable(): owner lost access to its own 0700 directory")

        outsider = Actor("outsider", info.st_uid + 1, info.st_gid + 1)
        if traversable(key, outsider):
            problems.append("traversable(): unrelated uid passed a 0700 directory")
    return problems


def env_mode_regressions() -> list[str]:
    """Verify .env permission checks and required Wave 1 NEEDS entries."""
    problems: list[str] = []
    need_keys = {(n.scope, n.rel, n.actor.name, n.want) for n in NEEDS}
    required_needs = (
        ("host", "opt/harbor/certs/db/server.crt", "postgres", "r"),
        ("repo", "deploy/nginx/edge.conf", "nginx", "r"),
        ("repo", "deploy/nginx/security-headers.conf", "nginx", "r"),
    )
    for key in required_needs:
        if key not in need_keys:
            problems.append(f"NEEDS missing required Wave 1 prerequisite {key}")

    mode_cases = (
        (0o600, True),
        (0o400, True),
        (0o640, False),
        (0o644, False),
        (0o604, False),
        (0o700, False),
    )
    for mode, want in mode_cases:
        got = env_file_mode_ok(mode)
        if got != want:
            problems.append(f"env_file_mode_ok({oct(mode)}) -> {got}, expected {want}")

    with tempfile.TemporaryDirectory() as tmp:
        repo = Path(tmp)
        issues: list[str] = []
        audit_env_file(repo, issues)
        if issues:
            problems.append(f"audit_env_file() flagged absent .env: {issues}")

        if os.name == "posix":
            env_file = repo / ENV_REL_PATH
            env_file.parent.mkdir(parents=True)
            env_file.write_text("HARBOR_DOMAIN=example.invalid\n", encoding="utf-8")
            os.chmod(env_file, 0o600)
            ok_issues: list[str] = []
            audit_env_file(repo, ok_issues)
            if ok_issues:
                problems.append(f"audit_env_file() rejected 0600 .env: {ok_issues}")

            os.chmod(env_file, 0o644)
            bad_issues: list[str] = []
            audit_env_file(repo, bad_issues)
            if not bad_issues:
                problems.append("audit_env_file() accepted world-readable 0644 .env")
    return problems


def self_test() -> bool:
    cases = (
        # mode, actor, owner, group, spec, expected
        (0o640, NGINX, 0, 101, "r", True),
        (0o640, NGINX, 0, 0, "r", False),
        (0o644, NGINX, 0, 0, "r", True),
        (0o600, NGINX, 0, 0, "r", False),
        (0o700, NGINX, 0, 0, "x", False),
        (0o755, NGINX, 0, 0, "x", True),
        (0o750, HARBOR, 0, 101, "x", True),
        (0o750, NGINX, 0, 0, "x", False),
        (0o640, HARBOR, 100, 101, "r", True),
        (0o770, NGINX, 0, 101, "wx", True),
        (0o775, NGINX, 0, 0, "wx", False),
        (0o640, POSTGRES, 0, 70, "r", True),
        (0o640, POSTGRES, 0, 0, "r", False),
    )
    failures = [
        f"mode={oct(mode)} actor={actor.name} owner={owner}:{group} want={spec} -> {got}, expected {want}"
        for mode, actor, owner, group, spec, want in cases
        for got in (satisfied(mode, actor, owner, group, spec),)
        if got != want
    ]
    failures.extend(traverse_regressions())
    failures.extend(env_mode_regressions())
    for line in failures:
        print(f"[FAIL] {line}", file=sys.stderr)
    if failures:
        return False
    print(f"[PASS] permission model self-test ({len(cases)} cases + traverse + env/Wave1 regressions)")
    return True


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default="/", help="host filesystem root (for drills)")
    parser.add_argument("--repo", default=str(ROOT), help="repository checkout path")
    parser.add_argument("--sysctl-file", default=str(SYSCTL_PATH))
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args(argv)

    if args.self_test:
        return 0 if self_test() else 1

    issues = collect(Path(args.root), Path(args.repo), Path(args.sysctl_file))
    for issue in issues:
        print(issue, file=sys.stderr)
    if issues:
        print(f"[FAIL] {len(issues)} host prerequisite(s) unmet", file=sys.stderr)
        return 1
    print("[PASS] host prerequisites satisfied for nginx(101), harbor(100) and postgres(70)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
