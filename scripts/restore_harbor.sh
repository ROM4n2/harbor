#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${HARBOR_COMPOSE_FILE:-deploy/compose/docker-compose.yml}"
ENV_FILE="${HARBOR_ENV_FILE:-deploy/compose/.env}"

usage() {
  cat <<'EOF'
Usage: restore_harbor.sh --backup-dir <dir> --target-db <db_name> --target-media-dir <dir>
Safe drill-first restore: verifies SHA256SUMS, guards against overwriting production DB/media,
restores PostgreSQL dump into an isolated target-db, and extracts media into an empty target-media-dir.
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

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "[FAIL] Missing env file: ${ENV_FILE}" >&2
  exit 1
fi

if [[ ! -f "${BACKUP_DIR}/SHA256SUMS" ]]; then
  echo "[FAIL] Missing SHA256SUMS in ${BACKUP_DIR}" >&2
  exit 1
fi

if [[ ! "${TARGET_DB}" =~ ^[a-zA-Z0-9_]+$ ]]; then
  echo "[FAIL] Invalid --target-db '${TARGET_DB}': only [a-zA-Z0-9_] allowed" >&2
  exit 2
fi

set -a
# shellcheck disable=SC1090
source "${ENV_FILE}"
set +a

if [[ "${TARGET_DB}" == "${HARBOR_POSTGRES_DB:-harbor}" || "${TARGET_DB}" == "postgres" || "${TARGET_DB}" == "template0" || "${TARGET_DB}" == "template1" ]]; then
  echo "[FAIL] Refusing to overwrite live/system database '${TARGET_DB}'; pass an isolated drill database name" >&2
  exit 2
fi

REAL_MEDIA_DIR="$(realpath -m "${TARGET_MEDIA_DIR}")"
if [[ "${REAL_MEDIA_DIR}" == "/" || "${REAL_MEDIA_DIR}" == "/var/lib/harbor/media"* ]]; then
  echo "[FAIL] Refusing to extract into production or root path '${REAL_MEDIA_DIR}'" >&2
  exit 2
fi
if [[ -d "${REAL_MEDIA_DIR}" && -n "$(ls -A "${REAL_MEDIA_DIR}")" ]]; then
  echo "[FAIL] Target media directory '${REAL_MEDIA_DIR}' must be empty for safe drill restore" >&2
  exit 2
fi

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

echo "[INFO] Prechecking media archive entries for symlinks, hardlinks, and path traversal..."
if ! archive_verbose="$(tar -tvzf "${BACKUP_DIR}/media.tar.gz")"; then
  echo "[FAIL] Cannot list media archive metadata" >&2
  exit 2
fi
if awk '/^[lh]/ { found = 1 } END { exit found ? 0 : 1 }' <<< "${archive_verbose}"; then
  echo "[FAIL] Refusing media archive containing symlinks or hardlinks" >&2
  exit 2
fi
if ! archive_entries="$(tar -tzf "${BACKUP_DIR}/media.tar.gz")"; then
  echo "[FAIL] Cannot list media archive entries" >&2
  exit 2
fi
if awk '/^\// || /(^|\/)\.\.(\/|$)/ { found = 1 } END { exit found ? 0 : 1 }' <<< "${archive_entries}"; then
  echo "[FAIL] Refusing media archive with absolute or parent-traversing entries" >&2
  exit 2
fi

echo "[INFO] Extracting media archive into ${REAL_MEDIA_DIR}..."
mkdir -p "${REAL_MEDIA_DIR}"
tar -xzf "${BACKUP_DIR}/media.tar.gz" -C "${REAL_MEDIA_DIR}" --no-same-owner --no-same-permissions

echo "[INFO] Verifying restored row counts in ${TARGET_DB}..."
docker compose -f "${COMPOSE_FILE}" --env-file "${ENV_FILE}" exec -T harbor-postgres \
  psql -U "${HARBOR_POSTGRES_USER}" -d "${TARGET_DB}" \
  -c "SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM artworks) AS artworks, (SELECT COUNT(*) FROM media_assets) AS media_assets;"

echo "[PASS] Restore drill completed into DB=${TARGET_DB} MEDIA=${REAL_MEDIA_DIR}"
