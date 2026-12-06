-- Harbor M5: Physical Read-Only Role (harbor_ro) & Redacted User View
--
-- Idempotently provisions the least-privilege PostgreSQL role used by the
-- zero-resident stdio ops MCP server (harbor-mcp).
--
-- Usage on VPS1 (inject password via psql variable; never hardcode real secrets):
--   docker exec -i harbor-postgres psql -U "$HARBOR_POSTGRES_USER" -d "$HARBOR_POSTGRES_DB" \
--     -v ON_ERROR_STOP=1 \
--     -v harbor_ro_password="$HARBOR_RO_PASSWORD" \
--     < deploy/postgres/init-harbor-ro.sql

BEGIN;

SELECT set_config('harbor.ro_password', :'harbor_ro_password', true);

DO $$
DECLARE
    ro_pass text := current_setting('harbor.ro_password', true);
BEGIN
    IF ro_pass IS NULL OR btrim(ro_pass) = '' THEN
        RAISE EXCEPTION 'harbor_ro_password must be supplied via -v harbor_ro_password=...';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'harbor_ro') THEN
        EXECUTE format(
            'CREATE ROLE harbor_ro LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
            ro_pass
        );
    ELSE
        EXECUTE format(
            'ALTER ROLE harbor_ro WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT',
            ro_pass
        );
    END IF;
END
$$;

-- Enforce physical read-only transactions and strict query timeouts at role level.
ALTER ROLE harbor_ro SET default_transaction_read_only = on;
ALTER ROLE harbor_ro SET statement_timeout = '3s';
ALTER ROLE harbor_ro SET lock_timeout = '2s';
ALTER ROLE harbor_ro SET idle_in_transaction_session_timeout = '5s';

-- Redacted user view: intentionally omits password_hash.
CREATE OR REPLACE VIEW public.harbor_ro_users AS
SELECT
    id,
    username,
    role,
    is_active,
    created_at
FROM public.users;

-- Strip all implicit/previous privileges before granting exact minimal SELECT scope.
REVOKE ALL ON SCHEMA public FROM harbor_ro;
REVOKE CREATE ON SCHEMA public FROM harbor_ro;
REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM harbor_ro;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM harbor_ro;
REVOKE ALL ON TABLE public.users FROM harbor_ro;

GRANT USAGE ON SCHEMA public TO harbor_ro;
GRANT SELECT ON TABLE public.artworks TO harbor_ro;
GRANT SELECT ON TABLE public.media_assets TO harbor_ro;
GRANT SELECT ON TABLE public.audit_logs TO harbor_ro;
GRANT SELECT ON TABLE public.harbor_ro_users TO harbor_ro;

COMMIT;
