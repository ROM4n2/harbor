#!/usr/bin/env bash
set -euo pipefail
umask 077

ENV_FILE="${HARBOR_ENV_FILE:-deploy/compose/.env}"
BACKUP_WEBHOOK_URL="${HARBOR_BACKUP_WEBHOOK_URL:-}"
DEST_DIR=""

BACKUP_SUCCEEDED=false
on_exit() {
  local rc=$?
  if [[ "${BACKUP_SUCCEEDED}" == "true" && "${rc}" -eq 0 ]]; then
    return 0
  fi
  if [[ -n "${DEST_DIR}" && -d "${DEST_DIR}" ]]; then
    rm -rf "${DEST_DIR}"
  fi
  echo "[FAIL] Backup failed (exit ${rc})" >&2
  if [[ -n "${BACKUP_WEBHOOK_URL}" ]] && command -v curl >/dev/null 2>&1; then
    curl -fsS -m 5 -X POST -H "Content-Type: application/json" \
      -d "{\"service\":\"harbor-backup\",\"status\":\"failed\",\"exit_code\":${rc}}" \
      "${BACKUP_WEBHOOK_URL}" || echo "[WARN] Failure webhook delivery failed" >&2
  fi
}
trap on_exit EXIT

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "[FAIL] Missing env file: ${ENV_FILE}" >&2
  exit 2
fi

_ORIG_COMPOSE_FILE="${HARBOR_COMPOSE_FILE-}"
_ORIG_BACKUP_ROOT="${HARBOR_BACKUP_ROOT-}"
_ORIG_RETAIN_DAYS="${HARBOR_BACKUP_RETAIN_DAYS-}"
_ORIG_MEDIA_VOLUME="${HARBOR_MEDIA_VOLUME-}"
_ORIG_RCLONE_REMOTE="${HARBOR_RCLONE_REMOTE-}"
_ORIG_WEBHOOK_URL="${HARBOR_BACKUP_WEBHOOK_URL-}"

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

COMPOSE_FILE="${_ORIG_COMPOSE_FILE:-${HARBOR_COMPOSE_FILE:-deploy/compose/docker-compose.yml}}"
BACKUP_ROOT="${_ORIG_BACKUP_ROOT:-${HARBOR_BACKUP_ROOT:-/var/backups/harbor}}"
RETAIN_DAYS="${_ORIG_RETAIN_DAYS:-${HARBOR_BACKUP_RETAIN_DAYS:-14}}"
MEDIA_VOLUME="${_ORIG_MEDIA_VOLUME:-${HARBOR_MEDIA_VOLUME:-compose_harbor-media}}"
RCLONE_REMOTE="${_ORIG_RCLONE_REMOTE:-${HARBOR_RCLONE_REMOTE:-}}"
BACKUP_WEBHOOK_URL="${_ORIG_WEBHOOK_URL:-${HARBOR_BACKUP_WEBHOOK_URL:-}}"

if [[ -n "${RCLONE_REMOTE}" ]] && ! command -v rclone >/dev/null 2>&1; then
  echo "[FAIL] HARBOR_RCLONE_REMOTE is set (${RCLONE_REMOTE}) but rclone binary is not installed" >&2
  exit 2
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST_DIR="${BACKUP_ROOT}/${STAMP}"
mkdir -p "${DEST_DIR}"
chmod 700 "${DEST_DIR}"

echo "[INFO] Dumping PostgreSQL database ${HARBOR_POSTGRES_DB}..."
docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" exec -T harbor-postgres \
  pg_dump -U "${HARBOR_POSTGRES_USER}" -d "${HARBOR_POSTGRES_DB}" --format=custom \
  > "${DEST_DIR}/harbor.pgdump"
chmod 600 "${DEST_DIR}/harbor.pgdump"

echo "[INFO] Archiving media volume ${MEDIA_VOLUME}..."
docker run --rm -v "${MEDIA_VOLUME}:/media:ro" -v "${DEST_DIR}:/backup" \
  alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab \
  tar -czf /backup/media.tar.gz -C /media .
chmod 600 "${DEST_DIR}/media.tar.gz"

(
  cd "${DEST_DIR}"
  sha256sum harbor.pgdump media.tar.gz > SHA256SUMS
  chmod 600 SHA256SUMS
  sha256sum -c SHA256SUMS >/dev/null
)

OFFSITE_SYNCED=false
if [[ -n "${RCLONE_REMOTE}" ]]; then
  echo "[INFO] Syncing ${DEST_DIR} to ${RCLONE_REMOTE}/${STAMP}..."
  rclone copy "${DEST_DIR}" "${RCLONE_REMOTE}/${STAMP}"
  OFFSITE_SYNCED=true
fi

find "${BACKUP_ROOT}" -mindepth 1 -maxdepth 1 -type d -mtime +"${RETAIN_DAYS}" -exec rm -rf {} +

COMPLETED_UTC="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
STATUS_TMP="$(mktemp "${BACKUP_ROOT}/.latest-status.json.XXXXXX")"
chmod 600 "${STATUS_TMP}"
cat > "${STATUS_TMP}" <<EOF
{
  "last_verified_backup_utc": "${COMPLETED_UTC}",
  "snapshot_dir": "${DEST_DIR}",
  "offsite_synced": ${OFFSITE_SYNCED},
  "sha256_verified": true
}
EOF
mv -f "${STATUS_TMP}" "${BACKUP_ROOT}/latest-status.json"

BACKUP_SUCCEEDED=true
echo "[PASS] Backup completed at ${DEST_DIR}"
