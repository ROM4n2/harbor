-- name: CreateMediaAsset :one
INSERT INTO media_assets (
    id, artwork_id, object_key, thumb_key, mime_type, size_bytes, width, height, sha256, visibility
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
RETURNING id, artwork_id, object_key, thumb_key, mime_type, size_bytes, width, height, sha256, visibility, created_at;

-- name: GetMediaAssetByID :one
SELECT id, artwork_id, object_key, thumb_key, mime_type, size_bytes, width, height, sha256, visibility, created_at
FROM media_assets
WHERE id = $1
LIMIT 1;

-- name: GetMediaAssetByArtworkID :one
SELECT id, artwork_id, object_key, thumb_key, mime_type, size_bytes, width, height, sha256, visibility, created_at
FROM media_assets
WHERE artwork_id = $1
ORDER BY created_at DESC
LIMIT 1;

-- name: ListMediaAssetsByArtworkIDs :many
SELECT id, artwork_id, object_key, thumb_key, mime_type, size_bytes, width, height, sha256, visibility, created_at
FROM media_assets
WHERE artwork_id = ANY($1::uuid[])
ORDER BY created_at DESC;

-- name: UpdateMediaAssetVisibility :one
UPDATE media_assets
SET
    visibility = $2,
    object_key = $3,
    thumb_key = $4
WHERE id = $1
RETURNING id, artwork_id, object_key, thumb_key, mime_type, size_bytes, width, height, sha256, visibility, created_at;
