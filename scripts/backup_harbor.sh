#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${HARBOR_COMPOSE_FILE:-deploy/compose/docker-compose.yml}"
ENV_FILE="${HARBOR_ENV_FILE:-deploy/compose/.env}"
BACKUP_ROOT="${HARBOR_BACKUP_ROOT:-/var/backups/harbor}"
RETAIN_DAYS="${HARBOR_BACKUP_RETAIN_DAYS:-14}"
MEDIA_VOLUME="${HARBOR_MEDIA_VOLUME:-compose_harbor-media}"
RCLONE_REMOTE="${HARBOR_RCLONE_REMOTE:-}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "[FAIL] Missing env file: ${ENV_FILE}" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST_DIR="${BACKUP_ROOT}/${STAMP}"
mkdir -p "${DEST_DIR}"

echo "[INFO] Dumping PostgreSQL database ${HARBOR_POSTGRES_DB}..."
docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" exec -T harbor-postgres \
  pg_dump -U "${HARBOR_POSTGRES_USER}" -d "${HARBOR_POSTGRES_DB}" --format=custom \
  > "${DEST_DIR}/harbor.pgdump"

echo "[INFO] Archiving media volume ${MEDIA_VOLUME}..."
docker run --rm -v "${MEDIA_VOLUME}:/media:ro" -v "${DEST_DIR}:/backup" alpine:3.21 \
  tar -czf /backup/media.tar.gz -C /media .

(
  cd "${DEST_DIR}"
  sha256sum harbor.pgdump media.tar.gz > SHA256SUMS
)

if [[ -n "${RCLONE_REMOTE}" ]] && command -v rclone >/dev/null 2>&1; then
  echo "[INFO] Syncing ${DEST_DIR} to ${RCLONE_REMOTE}/${STAMP}..."
  rclone copy "${DEST_DIR}" "${RCLONE_REMOTE}/${STAMP}"
fi

find "${BACKUP_ROOT}" -mindepth 1 -maxdepth 1 -type d -mtime +"${RETAIN_DAYS}" -exec rm -rf {} +
echo "[PASS] Backup completed at ${DEST_DIR}"
