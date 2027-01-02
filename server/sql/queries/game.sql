-- name: GameSeats :many
SELECT id, role FROM users WHERE is_active ORDER BY role, id LIMIT 3 FOR SHARE;

-- name: StartGame :exec
INSERT INTO game_states (owner_id, partner_id) VALUES ($1,$2)
ON CONFLICT (owner_id, partner_id) DO NOTHING;

-- name: LockGame :one
SELECT owner_id, partner_id, chapter, round_no, owner_light, partner_light, departed_at, returns_at, stars
FROM game_states WHERE owner_id=$1 AND partner_id=$2 FOR UPDATE;

-- name: UpdateGame :exec
UPDATE game_states SET chapter=$3, round_no=$4, owner_light=$5, partner_light=$6,
departed_at=$7, returns_at=$8, stars=$9 WHERE owner_id=$1 AND partner_id=$2;

-- name: SavePostcard :exec
INSERT INTO game_events (owner_id,partner_id,chapter,round_no,owner_light,partner_light,departed_at,returns_at,collected_at,stars)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10);

-- name: AlbumByChapter :many
SELECT least(owner_light,partner_light)::text AS first_light,
       greatest(owner_light,partner_light)::text AS second_light,
       count(*) AS copies, max(stars)::smallint AS best, max(collected_at)::timestamptz AS collected_at
FROM game_events WHERE owner_id=$1 AND partner_id=$2 AND chapter=$3
GROUP BY 1,2 ORDER BY collected_at DESC;

-- name: AlbumAll :many
SELECT chapter,
       least(owner_light,partner_light)::text AS first_light,
       greatest(owner_light,partner_light)::text AS second_light,
       count(*) AS copies, max(stars)::smallint AS best, max(collected_at)::timestamptz AS collected_at
FROM game_events WHERE owner_id=$1 AND partner_id=$2
GROUP BY 1,2,3 ORDER BY collected_at DESC;

-- name: ListKeepsakes :many
SELECT owner_id, partner_id, chapter, keepsake_id, found_by_role, found_round, found_at
FROM game_keepsakes WHERE owner_id=$1 AND partner_id=$2
ORDER BY found_at ASC, chapter ASC, keepsake_id ASC;

-- name: InsertKeepsake :execrows
INSERT INTO game_keepsakes (owner_id, partner_id, chapter, keepsake_id, found_by_role, found_round, found_at)
VALUES ($1,$2,$3,$4,$5,$6,$7)
ON CONFLICT (owner_id, partner_id, chapter, keepsake_id) DO NOTHING;

-- name: ListEchoes :many
SELECT owner_id, partner_id, echo_id, from_chapter, to_chapter, sent_by_role, sent_at, acknowledged_at
FROM game_echoes WHERE owner_id=$1 AND partner_id=$2
ORDER BY sent_at ASC, echo_id ASC;

-- name: InsertEcho :execrows
INSERT INTO game_echoes (owner_id, partner_id, echo_id, from_chapter, to_chapter, sent_by_role, sent_at)
VALUES ($1,$2,$3,$4,$5,$6,$7)
ON CONFLICT (owner_id, partner_id, echo_id) DO NOTHING;

-- name: AcknowledgeEcho :execrows
UPDATE game_echoes SET acknowledged_at=$4
WHERE owner_id=$1 AND partner_id=$2 AND echo_id=$3 AND acknowledged_at IS NULL;
