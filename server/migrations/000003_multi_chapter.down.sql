-- Destructive rollback: drops game_echoes, game_keepsakes, and chapter columns.
-- Fails if any row in game_states or game_events holds non-'changan' tokens.
DROP TABLE game_echoes;
DROP TABLE game_keepsakes;
DROP INDEX idx_game_events_pair_chapter;

ALTER TABLE game_events
    DROP CONSTRAINT IF EXISTS game_events_owner_light_check,
    DROP CONSTRAINT IF EXISTS game_events_partner_light_check,
    DROP COLUMN chapter,
    ADD CONSTRAINT game_events_owner_light_check CHECK (owner_light IN ('moon', 'fish', 'flower')),
    ADD CONSTRAINT game_events_partner_light_check CHECK (partner_light IN ('moon', 'fish', 'flower'));

ALTER TABLE game_states
    DROP CONSTRAINT IF EXISTS game_states_owner_light_check,
    DROP CONSTRAINT IF EXISTS game_states_partner_light_check,
    DROP COLUMN chapter,
    ADD CONSTRAINT game_states_owner_light_check CHECK (owner_light IN ('', 'moon', 'fish', 'flower')),
    ADD CONSTRAINT game_states_partner_light_check CHECK (partner_light IN ('', 'moon', 'fish', 'flower'));
