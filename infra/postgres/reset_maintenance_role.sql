-- Non-Production Maintenance Role for Safe "Reset Test Data" Tool
-- NEVER apply this script in production.
-- The normal application user (coastalview_app) remains strictly append-only on
-- audit_logs, invoices, external_payments, and stock_ledger.
-- Only coastalview_reset_maint is granted temporary DELETE privileges for pre-go-live reset.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'coastalview_reset_maint') THEN
    CREATE ROLE coastalview_reset_maint WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;
  END IF;
END
$$;

\if :{?maint_pw}
  ALTER ROLE coastalview_reset_maint WITH PASSWORD :maint_pw;
\endif

GRANT USAGE ON SCHEMA public TO coastalview_reset_maint;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO coastalview_reset_maint;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO coastalview_reset_maint;

-- Explicitly allow maintenance role to clear append-only tables inside reset transactions
GRANT DELETE ON TABLE audit_logs, invoices, external_payments, stock_ledger TO coastalview_reset_maint;

-- If pg-boss schema exists, allow maintenance role to purge queued jobs & schedules
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'pgboss') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA pgboss TO coastalview_reset_maint';
    EXECUTE 'GRANT SELECT, DELETE ON ALL TABLES IN SCHEMA pgboss TO coastalview_reset_maint';
  END IF;
END
$$;
