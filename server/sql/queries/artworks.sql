-- name: CreateArtwork :one
INSERT INTO artworks (
    id, author_id, title, description, category, year, visibility, tags, cover_object_key, sort_order
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
RETURNING id, author_id, title, description, category, year, visibility, tags, cover_object_key, sort_order, created_at, updated_at;

-- name: GetArtworkByID :one
SELECT id, author_id, title, description, category, year, visibility, tags, cover_object_key, sort_order, created_at, updated_at
FROM artworks
WHERE id = $1
LIMIT 1;

-- name: ListPublicArtworks :many
SELECT id, author_id, title, description, category, year, visibility, tags, cover_object_key, sort_order, created_at, updated_at
FROM artworks
WHERE visibility = 'public'
ORDER BY sort_order DESC, created_at DESC;

-- name: CountPublicArtworks :one
SELECT COUNT(*)::bigint
FROM artworks
WHERE visibility = 'public';

-- name: ListAllArtworks :many
SELECT id, author_id, title, description, category, year, visibility, tags, cover_object_key, sort_order, created_at, updated_at
FROM artworks
WHERE ($1::text = '' OR visibility = $1)
ORDER BY sort_order DESC, created_at DESC;

-- name: CountArtworksByVisibility :one
SELECT
    COUNT(*) FILTER (WHERE visibility = 'public')::bigint AS public_count,
    COUNT(*) FILTER (WHERE visibility = 'private')::bigint AS private_count,
    COUNT(*)::bigint AS total_count
FROM artworks;

-- name: UpdateArtwork :one
UPDATE artworks
SET
    title = $2,
    description = $3,
    category = $4,
    year = $5,
    visibility = $6,
    tags = $7,
    cover_object_key = $8,
    sort_order = $9,
    updated_at = NOW()
WHERE id = $1 AND author_id = $10
RETURNING id, author_id, title, description, category, year, visibility, tags, cover_object_key, sort_order, created_at, updated_at;

-- name: DeleteArtwork :one
DELETE FROM artworks
WHERE id = $1 AND author_id = $2
RETURNING id, author_id, title, description, category, year, visibility, tags, cover_object_key, sort_order, created_at, updated_at;
