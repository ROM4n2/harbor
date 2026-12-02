#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${HARBOR_COMPOSE_FILE:-deploy/compose/docker-compose.yml}"
ENV_FILE="${HARBOR_ENV_FILE:-deploy/compose/.env}"

usage() {
  cat <<'EOF'
Usage: restore_harbor.sh --backup-dir <dir> --target-db <db_name> --target-media-dir <dir>
Safe drill-first restore: verifies SHA256SUMS, restores PostgreSQL dump into target-db,
and extracts media archive into target-media-dir without overwriting live production.
EOF
}

BACKUP_DIR=""
TARGET_DB=""
TARGET_MEDIA_DIR=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --backup-dir)
      BACKUP_DIR="${2:-}"
      shift 2
      ;;
    --target-db)
      TARGET_DB="${2:-}"
      shift 2
      ;;
    --target-media-dir)
      TARGET_MEDIA_DIR="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "[FAIL] Unknown argument: $1" >&2
      usage
      exit 2
      ;;
  esac
done

if [[ -z "${BACKUP_DIR}" || -z "${TARGET_DB}" || -z "${TARGET_MEDIA_DIR}" ]]; then
  echo "[FAIL] --backup-dir, --target-db, and --target-media-dir are all required" >&2
  usage
  exit 2
fi

if [[ ! -f "${BACKUP_DIR}/SHA256SUMS" ]]; then
  echo "[FAIL] Missing SHA256SUMS in ${BACKUP_DIR}" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

echo "[INFO] Verifying backup checksums..."
(
  cd "${BACKUP_DIR}"
  sha256sum -c SHA256SUMS
)

echo "[INFO] Ensuring target database ${TARGET_DB} exists..."
docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" exec -T harbor-postgres \
  psql -U "${HARBOR_POSTGRES_USER}" -d postgres -tc "SELECT 1 FROM pg_database WHERE datname = '${TARGET_DB}'" \
  | grep -q 1 || \
  docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" exec -T harbor-postgres \
    createdb -U "${HARBOR_POSTGRES_USER}" "${TARGET_DB}"

echo "[INFO] Restoring PostgreSQL dump into ${TARGET_DB}..."
docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" exec -T harbor-postgres \
  pg_restore -U "${HARBOR_POSTGRES_USER}" -d "${TARGET_DB}" --clean --if-exists --no-owner \
  < "${BACKUP_DIR}/harbor.pgdump"

echo "[INFO] Extracting media archive into ${TARGET_MEDIA_DIR}..."
mkdir -p "${TARGET_MEDIA_DIR}"
tar -xzf "${BACKUP_DIR}/media.tar.gz" -C "${TARGET_MEDIA_DIR}"

echo "[INFO] Verifying restored row counts in ${TARGET_DB}..."
docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" exec -T harbor-postgres \
  psql -U "${HARBOR_POSTGRES_USER}" -d "${TARGET_DB}" \
  -c "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM artworks) AS artworks, (SELECT COUNT(*) FROM media_assets) AS media_assets;"

echo "[PASS] Restore drill completed into DB=${TARGET_DB} MEDIA=${TARGET_MEDIA_DIR}"
