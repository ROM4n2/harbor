-- name: GameSeats :many
SELECT id, role FROM users WHERE is_active ORDER BY role, id LIMIT 3 FOR SHARE;

-- name: StartGame :exec
INSERT INTO game_states (owner_id, partner_id) VALUES ($1,$2)
ON CONFLICT (owner_id, partner_id) DO NOTHING;

-- name: LockGame :one
SELECT * FROM game_states WHERE owner_id=$1 AND partner_id=$2 FOR UPDATE;

-- name: UpdateGame :exec
UPDATE game_states SET round_no=$3, owner_light=$4, partner_light=$5,
departed_at=$6, returns_at=$7, stars=$8 WHERE owner_id=$1 AND partner_id=$2;

-- name: SavePostcard :exec
INSERT INTO game_events (owner_id,partner_id,round_no,owner_light,partner_light,departed_at,returns_at,collected_at,stars)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9);

-- name: Album :many
SELECT least(owner_light,partner_light)::text AS first_light,
       greatest(owner_light,partner_light)::text AS second_light,
       count(*) AS copies, max(stars)::smallint AS best, max(collected_at)::timestamptz AS collected_at
FROM game_events WHERE owner_id=$1 AND partner_id=$2
GROUP BY 1,2 ORDER BY collected_at DESC;
