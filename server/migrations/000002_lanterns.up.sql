CREATE TABLE game_states (
    owner_id UUID NOT NULL REFERENCES users(id),
    partner_id UUID NOT NULL REFERENCES users(id),
    round_no BIGINT NOT NULL DEFAULT 1 CHECK (round_no > 0),
    owner_light TEXT NOT NULL DEFAULT '' CHECK (owner_light IN ('', 'moon','fish','flower')),
    partner_light TEXT NOT NULL DEFAULT '' CHECK (partner_light IN ('', 'moon','fish','flower')),
    departed_at TIMESTAMPTZ,
    returns_at TIMESTAMPTZ,
    stars SMALLINT NOT NULL DEFAULT 0 CHECK (stars BETWEEN 0 AND 3 AND (stars=0 OR returns_at IS NOT NULL)),
    PRIMARY KEY (owner_id, partner_id),
    CHECK (owner_id <> partner_id),
    CHECK ((departed_at IS NOT NULL) = (owner_light <> '' AND partner_light <> '')),
    CHECK ((departed_at IS NULL) = (returns_at IS NULL)),
    CHECK (returns_at > departed_at)
);

CREATE TABLE game_events (
    owner_id UUID NOT NULL,
    partner_id UUID NOT NULL,
    round_no BIGINT NOT NULL CHECK (round_no > 0),
    owner_light TEXT NOT NULL CHECK (owner_light IN ('moon','fish','flower')),
    partner_light TEXT NOT NULL CHECK (partner_light IN ('moon','fish','flower')),
    departed_at TIMESTAMPTZ NOT NULL,
    returns_at TIMESTAMPTZ NOT NULL,
    collected_at TIMESTAMPTZ NOT NULL,
    stars SMALLINT NOT NULL CHECK (stars BETWEEN 0 AND 3),
    PRIMARY KEY (owner_id, partner_id, round_no),
    FOREIGN KEY (owner_id, partner_id) REFERENCES game_states,
    CHECK (departed_at < returns_at AND returns_at <= collected_at)
);
