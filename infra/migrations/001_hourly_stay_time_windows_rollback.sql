-- 001_hourly_stay_time_windows_rollback.sql
-- Safe rollback for 001_hourly_stay_time_windows.sql

BEGIN;

DROP TABLE IF EXISTS hourly_extensions;
DROP TABLE IF EXISTS stay_price_history;

ALTER TABLE stays DROP CONSTRAINT IF EXISTS stays_no_overlapping_room_window;
ALTER TABLE stays DROP COLUMN IF EXISTS stay_window;

ALTER TABLE stays
  DROP COLUMN IF EXISTS stay_type,
  DROP COLUMN IF EXISTS billing_unit,
  DROP COLUMN IF EXISTS hours_booked,
  DROP COLUMN IF EXISTS expected_check_in_at,
  DROP COLUMN IF EXISTS expected_check_out_at,
  DROP COLUMN IF EXISTS actual_check_out_at,
  DROP COLUMN IF EXISTS price_mode,
  DROP COLUMN IF EXISTS price_set_by,
  DROP COLUMN IF EXISTS price_reason;

COMMIT;
