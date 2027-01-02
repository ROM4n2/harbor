ALTER TABLE game_states
    ADD COLUMN chapter TEXT NOT NULL DEFAULT 'changan'
        CHECK (chapter IN ('changan', 'harbor', 'chongqing')),
    DROP CONSTRAINT IF EXISTS game_states_owner_light_check,
    DROP CONSTRAINT IF EXISTS game_states_partner_light_check,
    ADD CONSTRAINT game_states_owner_light_check CHECK (
        owner_light = ''
        OR (chapter = 'changan'   AND owner_light IN ('moon', 'fish', 'flower'))
        OR (chapter = 'harbor'    AND owner_light IN ('beacon', 'shell', 'sail'))
        OR (chapter = 'chongqing' AND owner_light IN ('tram', 'camellia', 'bridge'))
    ),
    ADD CONSTRAINT game_states_partner_light_check CHECK (
        partner_light = ''
        OR (chapter = 'changan'   AND partner_light IN ('moon', 'fish', 'flower'))
        OR (chapter = 'harbor'    AND partner_light IN ('beacon', 'shell', 'sail'))
        OR (chapter = 'chongqing' AND partner_light IN ('tram', 'camellia', 'bridge'))
    );

ALTER TABLE game_events
    ADD COLUMN chapter TEXT NOT NULL DEFAULT 'changan'
        CHECK (chapter IN ('changan', 'harbor', 'chongqing')),
    DROP CONSTRAINT IF EXISTS game_events_owner_light_check,
    DROP CONSTRAINT IF EXISTS game_events_partner_light_check,
    ADD CONSTRAINT game_events_owner_light_check CHECK (
        (chapter = 'changan'   AND owner_light IN ('moon', 'fish', 'flower'))
        OR (chapter = 'harbor'    AND owner_light IN ('beacon', 'shell', 'sail'))
        OR (chapter = 'chongqing' AND owner_light IN ('tram', 'camellia', 'bridge'))
    ),
    ADD CONSTRAINT game_events_partner_light_check CHECK (
        (chapter = 'changan'   AND partner_light IN ('moon', 'fish', 'flower'))
        OR (chapter = 'harbor'    AND partner_light IN ('beacon', 'shell', 'sail'))
        OR (chapter = 'chongqing' AND partner_light IN ('tram', 'camellia', 'bridge'))
    );

CREATE INDEX idx_game_events_pair_chapter ON game_events (owner_id, partner_id, chapter);

CREATE TABLE game_keepsakes (
    owner_id UUID NOT NULL,
    partner_id UUID NOT NULL,
    chapter TEXT NOT NULL CHECK (chapter IN ('changan', 'harbor', 'chongqing')),
    keepsake_id TEXT NOT NULL,
    found_by_role TEXT NOT NULL CHECK (found_by_role IN ('owner', 'partner')),
    found_round BIGINT NOT NULL CHECK (found_round > 0),
    found_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (owner_id, partner_id, chapter, keepsake_id),
    FOREIGN KEY (owner_id, partner_id) REFERENCES game_states,
    CONSTRAINT game_keepsakes_id_check CHECK (
        (chapter = 'changan'   AND keepsake_id IN ('jade_hare', 'silk_map', 'ink_bell'))
        OR (chapter = 'harbor'    AND keepsake_id IN ('salt_bottle', 'brass_compass', 'tide_shell'))
        OR (chapter = 'chongqing' AND keepsake_id IN ('tram_ticket', 'camellia_pin', 'rain_charm'))
    )
);

CREATE TABLE game_echoes (
    owner_id UUID NOT NULL,
    partner_id UUID NOT NULL,
    echo_id TEXT NOT NULL,
    from_chapter TEXT NOT NULL CHECK (from_chapter IN ('changan', 'harbor', 'chongqing')),
    to_chapter TEXT NOT NULL CHECK (to_chapter IN ('changan', 'harbor', 'chongqing')),
    sent_by_role TEXT NOT NULL CHECK (sent_by_role IN ('owner', 'partner')),
    sent_at TIMESTAMPTZ NOT NULL,
    acknowledged_at TIMESTAMPTZ,
    PRIMARY KEY (owner_id, partner_id, echo_id),
    FOREIGN KEY (owner_id, partner_id) REFERENCES game_states,
    CHECK (acknowledged_at IS NULL OR acknowledged_at >= sent_at),
    CONSTRAINT game_echoes_route_check CHECK (
        (echo_id = 'changan_to_harbor'   AND from_chapter = 'changan'   AND to_chapter = 'harbor')
        OR (echo_id = 'harbor_to_chongqing' AND from_chapter = 'harbor'    AND to_chapter = 'chongqing')
        OR (echo_id = 'chongqing_to_changan' AND from_chapter = 'chongqing' AND to_chapter = 'changan')
    )
);
