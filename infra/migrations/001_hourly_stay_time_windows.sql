-- 001_hourly_stay_time_windows.sql
-- Adds time-range (tstzrange) + btree_gist exclusion constraint for hourly and overnight stays.

BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE stays
  ADD COLUMN IF NOT EXISTS stay_type TEXT NOT NULL DEFAULT 'overnight' CHECK (stay_type IN ('overnight', 'hourly')),
  ADD COLUMN IF NOT EXISTS billing_unit TEXT NOT NULL DEFAULT 'night' CHECK (billing_unit IN ('night', 'hour')),
  ADD COLUMN IF NOT EXISTS hours_booked NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS expected_check_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expected_check_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS actual_check_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS price_mode TEXT NOT NULL DEFAULT 'rate_plan' CHECK (price_mode IN ('rate_plan', 'manual')),
  ADD COLUMN IF NOT EXISTS price_set_by TEXT,
  ADD COLUMN IF NOT EXISTS price_reason TEXT;

-- Backfill existing overnight stays using standard IST check-in (12:00) and check-out (09:30) times
UPDATE stays
SET
  expected_check_in_at = COALESCE(
    expected_check_in_at,
    ((check_in_date::date + COALESCE(NULLIF(current_setting('app.standard_checkin_time', true), '')::time, TIME '12:00')) AT TIME ZONE 'Asia/Kolkata')
  ),
  expected_check_out_at = COALESCE(
    expected_check_out_at,
    ((check_out_date::date + COALESCE(NULLIF(current_setting('app.standard_checkout_time', true), '')::time, TIME '09:30')) AT TIME ZONE 'Asia/Kolkata')
  )
WHERE expected_check_in_at IS NULL OR expected_check_out_at IS NULL;

ALTER TABLE stays
  ALTER COLUMN expected_check_in_at SET NOT NULL,
  ALTER COLUMN expected_check_out_at SET NOT NULL,
  ADD COLUMN IF NOT EXISTS stay_window TSTZRANGE
    GENERATED ALWAYS AS (tstzrange(expected_check_in_at, expected_check_out_at, '[)')) STORED;

ALTER TABLE stays
  DROP CONSTRAINT IF EXISTS stays_no_overlapping_room_window;

ALTER TABLE stays
  ADD CONSTRAINT stays_no_overlapping_room_window
  EXCLUDE USING gist (
    room_id WITH =,
    stay_window WITH &&
  )
  WHERE (status = 'active');

CREATE TABLE IF NOT EXISTS stay_price_history (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
  old_amount_paise INTEGER NOT NULL,
  new_amount_paise INTEGER NOT NULL,
  changed_by TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hourly_extensions (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
  extra_hours NUMERIC(5,2) NOT NULL,
  extra_minutes INTEGER NOT NULL DEFAULT 0,
  price_paise INTEGER NOT NULL,
  gst_mode TEXT NOT NULL DEFAULT 'exclusive',
  previous_check_out_at TIMESTAMPTZ NOT NULL,
  new_check_out_at TIMESTAMPTZ NOT NULL,
  created_by TEXT NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
