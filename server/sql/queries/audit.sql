-- name: InsertAuditLog :one
INSERT INTO audit_logs (
    actor_id, action, target_type, target_id, ip_hash, result, detail_json
)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING id, actor_id, action, target_type, target_id, ip_hash, result, detail_json, created_at;

-- name: ListAuditLogs :many
SELECT
    a.id,
    a.actor_id,
    COALESCE(u.username, '')::text AS actor_username,
    a.action,
    a.target_type,
    a.target_id,
    a.ip_hash,
    a.result,
    a.detail_json,
    a.created_at
FROM audit_logs a
LEFT JOIN users u ON u.id = a.actor_id
ORDER BY a.created_at DESC, a.id DESC
LIMIT $1 OFFSET $2;

-- name: CountAuditLogs :one
SELECT COUNT(*)::bigint
FROM audit_logs;
