#!/usr/bin/env python3
"""Verify absolute UTC backup freshness and SHA256SUMS integrity from latest-status.json.

Exit codes:
  0  Healthy backup within max_age_hours and SHA256SUMS present
  1  Stale, missing, malformed, or unverified backup state
  2  Permanent configuration / invocation error (e.g. invalid max_age_hours)
"""
from __future__ import annotations

import argparse
from datetime import datetime, timedelta, timezone
import json
import math
import os
from pathlib import Path
import sys
import tempfile

DEFAULT_MAX_AGE_HOURS = 26.0
DEFAULT_STATUS_FILE = "/var/backups/harbor/latest-status.json"
REQUIRED_KEYS = (
    "last_verified_backup_utc",
    "snapshot_dir",
    "offsite_synced",
    "sha256_verified",
)


def _parse_utc_iso(raw: object) -> datetime | None:
    if not isinstance(raw, str) or not raw.strip():
        return None
    normalized = raw.strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return None
    return dt.astimezone(timezone.utc)


def _validate_status_payload(
    payload: object,
    *,
    now: datetime,
    max_age_hours: float,
    require_offsite: bool,
) -> tuple[int, str]:
    if not isinstance(payload, dict):
        return 1, "[FAIL] Status file must contain a JSON object"

    for key in REQUIRED_KEYS:
        if key not in payload:
            return 1, f"[FAIL] Missing required status key: {key}"

    if payload.get("sha256_verified") is not True:
        return 1, "[FAIL] Backup status reports sha256_verified != true"

    if require_offsite and payload.get("offsite_synced") is not True:
        return 1, "[FAIL] Backup status reports offsite_synced != true (--require-offsite)"

    backup_dt = _parse_utc_iso(payload.get("last_verified_backup_utc"))
    if backup_dt is None:
        return 1, "[FAIL] Invalid UTC ISO-8601 timestamp in last_verified_backup_utc"

    age_seconds = (now - backup_dt).total_seconds()
    if age_seconds < -300:
        return 1, "[FAIL] Backup timestamp is unexpectedly in the future"

    age_hours = age_seconds / 3600.0
    if age_hours > max_age_hours:
        return 1, f"[FAIL] Backup is stale: age {age_hours:.2f}h exceeds {max_age_hours:.2f}h"

    snap_raw = payload.get("snapshot_dir")
    if not isinstance(snap_raw, str) or not snap_raw.strip():
        return 1, "[FAIL] Missing snapshot_dir in status file"

    sums_path = Path(snap_raw) / "SHA256SUMS"
    if not sums_path.is_file() or sums_path.stat().st_size == 0:
        return 1, f"[FAIL] Missing or empty SHA256SUMS in snapshot_dir: {sums_path}"

    return 0, f"[PASS] Backup fresh (age={age_hours:.2f}h <= {max_age_hours:.2f}h, SHA256SUMS verified)"


def check_freshness(
    status_file: Path,
    *,
    max_age_hours: float = DEFAULT_MAX_AGE_HOURS,
    require_offsite: bool = False,
    now_utc: datetime | None = None,
) -> tuple[int, str]:
    if not math.isfinite(max_age_hours) or max_age_hours <= 0:
        return 2, f"[ERROR] max_age_hours must be finite and > 0, got {max_age_hours}"
    if not status_file.is_file():
        return 1, f"[FAIL] Backup status file not found: {status_file}"

    try:
        payload = json.loads(status_file.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return 1, f"[FAIL] Unreadable or malformed status JSON ({status_file}): {exc}"

    now = now_utc.astimezone(timezone.utc) if now_utc else datetime.now(timezone.utc)
    return _validate_status_payload(
        payload,
        now=now,
        max_age_hours=max_age_hours,
        require_offsite=require_offsite,
    )


def _write_snapshot(root: Path, payload: object, *, with_sums: bool = True) -> Path:
    snap_dir = root / "20261203T010000Z"
    snap_dir.mkdir(parents=True, exist_ok=True)
    if with_sums:
        (snap_dir / "SHA256SUMS").write_text("deadbeef  harbor.pgdump\n", encoding="utf-8")
    status_path = root / "latest-status.json"
    if isinstance(payload, str):
        status_path.write_text(payload, encoding="utf-8")
    else:
        status_path.write_text(json.dumps(payload), encoding="utf-8")
    return status_path


def run_self_test() -> int:
    now = datetime(2026, 12, 3, 2, 0, 0, tzinfo=timezone.utc)
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        snap = root / "20261203T010000Z"

        cases = [
            ("healthy_fresh", {"last_verified_backup_utc": (now - timedelta(hours=2)).isoformat(), "snapshot_dir": str(snap), "offsite_synced": True, "sha256_verified": True}, True, False, 26.0, 0),
            ("stale_over_26h", {"last_verified_backup_utc": (now - timedelta(hours=26, minutes=1)).isoformat(), "snapshot_dir": str(snap), "offsite_synced": True, "sha256_verified": True}, True, False, 26.0, 1),
            ("missing_sha256sums", {"last_verified_backup_utc": (now - timedelta(hours=1)).isoformat(), "snapshot_dir": str(snap), "offsite_synced": True, "sha256_verified": True}, False, False, 26.0, 1),
            ("sha256_unverified", {"last_verified_backup_utc": (now - timedelta(hours=1)).isoformat(), "snapshot_dir": str(snap), "offsite_synced": True, "sha256_verified": False}, True, False, 26.0, 1),
            ("require_offsite_false", {"last_verified_backup_utc": (now - timedelta(hours=1)).isoformat(), "snapshot_dir": str(snap), "offsite_synced": False, "sha256_verified": True}, True, True, 26.0, 1),
            ("malformed_json", "{not-json", True, False, 26.0, 1),
            ("invalid_max_age_config", {"last_verified_backup_utc": now.isoformat(), "snapshot_dir": str(snap), "offsite_synced": True, "sha256_verified": True}, True, False, 0.0, 2),
            ("nan_max_age_config", {"last_verified_backup_utc": now.isoformat(), "snapshot_dir": str(snap), "offsite_synced": True, "sha256_verified": True}, True, False, float("nan"), 2),
            ("inf_max_age_config", {"last_verified_backup_utc": now.isoformat(), "snapshot_dir": str(snap), "offsite_synced": True, "sha256_verified": True}, True, False, float("inf"), 2),
        ]

        for name, payload, with_sums, req_offsite, max_age, expected_rc in cases:
            sums_file = snap / "SHA256SUMS"
            if sums_file.exists():
                sums_file.unlink()
            status_path = _write_snapshot(root, payload, with_sums=with_sums)
            rc, msg = check_freshness(
                status_path,
                max_age_hours=max_age,
                require_offsite=req_offsite,
                now_utc=now,
            )
            if rc != expected_rc:
                print(f"[FAIL] self-test case '{name}' expected exit {expected_rc}, got {rc}: {msg}", file=sys.stderr)
                return 1

        missing_rc, _ = check_freshness(root / "does-not-exist.json", now_utc=now)
        if missing_rc != 1:
            print(f"[FAIL] self-test case 'missing_file' expected exit 1, got {missing_rc}", file=sys.stderr)
            return 1

    print(f"[PASS] verify_backup_freshness.py self-test passed ({len(cases) + 1} cases).")
    return 0


def main(argv: list[str] | None = None) -> int:
    default_root = os.environ.get("HARBOR_BACKUP_ROOT", "/var/backups/harbor")
    default_status = f"{default_root.rstrip('/')}/latest-status.json" if default_root else DEFAULT_STATUS_FILE

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--status-file", type=Path, default=Path(default_status), help="Path to latest-status.json")
    parser.add_argument("--max-age-hours", type=float, default=DEFAULT_MAX_AGE_HOURS, help="Max allowed backup age in hours")
    parser.add_argument("--require-offsite", action="store_true", help="Fail if offsite_synced is not true")
    parser.add_argument("--now-utc", type=str, default=None, help="Optional ISO-8601 UTC timestamp override")
    parser.add_argument("--self-test", action="store_true", help="Run built-in contract self-tests")
    args = parser.parse_args(argv)

    if args.self_test:
        return run_self_test()

    parsed_now: datetime | None = None
    if args.now_utc is not None:
        parsed_now = _parse_utc_iso(args.now_utc)
        if parsed_now is None:
            print(f"[ERROR] Invalid --now-utc timestamp: {args.now_utc}", file=sys.stderr)
            return 2

    rc, msg = check_freshness(
        args.status_file,
        max_age_hours=args.max_age_hours,
        require_offsite=args.require_offsite,
        now_utc=parsed_now,
    )
    stream = sys.stdout if rc == 0 else sys.stderr
    print(msg, file=stream)
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
