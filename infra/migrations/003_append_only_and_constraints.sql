-- 003_append_only_and_constraints.sql
-- Enforces double-booking exclusion on reservation_rooms and append-only immutability
-- on audit_logs, invoices, and external_payments.

BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE reservation_rooms
  ADD COLUMN IF NOT EXISTS stay_dates DATERANGE
    GENERATED ALWAYS AS (daterange(check_in_date, check_out_date, '[)')) STORED;

ALTER TABLE reservation_rooms
  DROP CONSTRAINT IF EXISTS reservation_rooms_no_overlap;

ALTER TABLE reservation_rooms
  ADD CONSTRAINT reservation_rooms_no_overlap
  EXCLUDE USING gist (
    room_id WITH =,
    stay_dates WITH &&
  )
  WHERE (status IN ('held', 'confirmed', 'checked_in'));

CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; % is prohibited', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_invoices_immutable ON invoices;
CREATE TRIGGER trg_invoices_immutable
  BEFORE UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_external_payments_immutable ON external_payments;
CREATE TRIGGER trg_external_payments_immutable
  BEFORE UPDATE OR DELETE ON external_payments
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

COMMIT;
