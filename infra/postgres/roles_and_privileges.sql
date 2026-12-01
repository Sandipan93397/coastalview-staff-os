-- PostgreSQL 17 Least-Privilege Roles & Append-Only Permissions for Coastal View OS
-- Run as postgres superuser on the target database (coastalview_prod or coastalview_staging).
-- Replace placeholder passwords via psql -v or edit in memory on the server; NEVER commit real passwords.
--
-- Example invocation on VPS:
--   sudo -u postgres psql -d coastalview_prod \
--     -v app_pw="'REPLACE_WITH_STRONG_APP_PASSWORD'" \
--     -v ro_pw="'REPLACE_WITH_STRONG_READONLY_PASSWORD'" \
--     -f infra/postgres/roles_and_privileges.sql

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'coastalview_app') THEN
    CREATE ROLE coastalview_app WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'coastalview_readonly') THEN
    CREATE ROLE coastalview_readonly WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;
  END IF;
END
$$;

-- Set passwords from psql variables if provided
\if :{?app_pw}
  ALTER ROLE coastalview_app WITH PASSWORD :app_pw;
\endif
\if :{?ro_pw}
  ALTER ROLE coastalview_readonly WITH PASSWORD :ro_pw;
\endif

-- Restrict public schema creation
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO coastalview_app, coastalview_readonly;

-- Default privileges for coastalview_app on normal operational tables
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO coastalview_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO coastalview_app;

-- Enforce append-only on immutable financial & audit tables
-- (Triggers in 003_append_only_and_constraints.sql also block UPDATE/DELETE at row level)
REVOKE UPDATE, DELETE, TRUNCATE ON TABLE audit_logs FROM coastalview_app;
GRANT SELECT, INSERT ON TABLE audit_logs TO coastalview_app;

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE invoices FROM coastalview_app;
GRANT SELECT, INSERT ON TABLE invoices TO coastalview_app;

REVOKE UPDATE, DELETE, TRUNCATE ON TABLE external_payments FROM coastalview_app;
GRANT SELECT, INSERT ON TABLE external_payments TO coastalview_app;

-- Note: if a dedicated refunds table is added in future migrations, revoke UPDATE/DELETE/TRUNCATE on it as well.

-- Read-only reporting role
GRANT SELECT ON ALL TABLES IN SCHEMA public TO coastalview_readonly;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO coastalview_readonly;

-- Ensure future tables created by migrations are usable by app & readonly
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO coastalview_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO coastalview_app;
