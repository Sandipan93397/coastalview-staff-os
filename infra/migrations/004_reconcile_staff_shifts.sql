-- 004_reconcile_staff_shifts.sql
-- Reconcile columns between 000_core_schema.sql and 002_staff_accounts_auth.sql
-- so staff_shifts and audit_logs support all expected columns cleanly.

ALTER TABLE staff_shifts
  ADD COLUMN IF NOT EXISTS staff_id TEXT,
  ADD COLUMN IF NOT EXISTS staff_name TEXT,
  ADD COLUMN IF NOT EXISTS role TEXT,
  ADD COLUMN IF NOT EXISTS shift_start TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS shift_end TIMESTAMPTZ;

ALTER TABLE staff_shifts
  ALTER COLUMN user_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_shifts_staff_id ON staff_shifts(staff_id);

ALTER TABLE audit_logs
  ADD COLUMN IF NOT EXISTS before_state TEXT,
  ADD COLUMN IF NOT EXISTS after_state TEXT;
