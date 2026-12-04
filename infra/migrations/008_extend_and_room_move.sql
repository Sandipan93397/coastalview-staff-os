-- 008_extend_and_room_move.sql
-- Stay Extensions, Scheduled Room Moves, and Room Status / Move History support.

BEGIN;

CREATE TABLE IF NOT EXISTS stay_extensions (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL,
  previous_check_out_at TIMESTAMPTZ NOT NULL,
  new_check_out_at TIMESTAMPTZ NOT NULL,
  extension_type TEXT NOT NULL CHECK (extension_type IN ('date', 'time', 'hours')),
  nights_added INTEGER NOT NULL DEFAULT 0,
  hours_added DOUBLE PRECISION NOT NULL DEFAULT 0,
  fee_paise BIGINT NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  overdue_fee_paise BIGINT NOT NULL DEFAULT 0,
  reason TEXT NOT NULL,
  notes TEXT,
  is_override BOOLEAN NOT NULL DEFAULT FALSE,
  override_reason TEXT,
  is_complimentary BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS scheduled_room_moves (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL,
  from_room_id TEXT NOT NULL,
  to_room_id TEXT NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'executed', 'cancelled')),
  payload_json JSONB NOT NULL,
  executed_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stay_extensions_stay_id ON stay_extensions(stay_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_room_moves_pending ON scheduled_room_moves(status, scheduled_at);

COMMIT;
