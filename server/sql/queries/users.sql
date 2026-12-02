-- name: GetUserByUsername :one
SELECT id, username, role, password_hash, is_active, created_at
FROM users
WHERE username = $1
LIMIT 1;

-- name: GetUserByID :one
SELECT id, username, role, password_hash, is_active, created_at
FROM users
WHERE id = $1
LIMIT 1;

-- name: UpsertWhitelistUser :one
INSERT INTO users (id, username, role, password_hash, is_active)
VALUES ($1, $2, $3, $4, $5)
ON CONFLICT (username) DO UPDATE SET
    role = EXCLUDED.role,
    password_hash = EXCLUDED.password_hash,
    is_active = EXCLUDED.is_active
RETURNING id, username, role, password_hash, is_active, created_at;
