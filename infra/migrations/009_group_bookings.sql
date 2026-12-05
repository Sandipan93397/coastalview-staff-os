-- 009_group_bookings.sql
-- Group Bookings, Companies (B2B billing), Group Rooms, Rooming List Guests,
-- Payment Schedules, Folio Split Rules, Status History, and Group Documents.

BEGIN;

CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  gstin TEXT,
  billing_address TEXT,
  place_of_supply_state_code TEXT NOT NULL DEFAULT '19',
  place_of_supply_state_name TEXT NOT NULL DEFAULT 'West Bengal',
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  credit_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  default_credit_terms_days INTEGER NOT NULL DEFAULT 0,
  credit_limit_paise BIGINT NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE group_bookings
  ADD COLUMN IF NOT EXISTS group_code TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'confirmed',
  ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'family',
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'phone',
  ADD COLUMN IF NOT EXISTS agent_name TEXT,
  ADD COLUMN IF NOT EXISTS agent_commission_type TEXT,
  ADD COLUMN IF NOT EXISTS agent_commission_value DOUBLE PRECISION DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bill_to_type TEXT NOT NULL DEFAULT 'lead_guest',
  ADD COLUMN IF NOT EXISTS company_id TEXT REFERENCES companies(id),
  ADD COLUMN IF NOT EXISTS po_number TEXT,
  ADD COLUMN IF NOT EXISTS credit_terms_days INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_credit_sale BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS same_dates_for_all BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS check_in_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS check_out_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS hold_until_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancellation_policy_snapshot_json JSONB,
  ADD COLUMN IF NOT EXISTS group_discount_type TEXT NOT NULL DEFAULT 'none',
  ADD COLUMN IF NOT EXISTS group_discount_value BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS group_discount_scope TEXT NOT NULL DEFAULT 'group',
  ADD COLUMN IF NOT EXISTS group_discount_reason TEXT,
  ADD COLUMN IF NOT EXISTS security_deposit_paise BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rooming_list_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS rooming_list_token_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS master_folio_id TEXT,
  ADD COLUMN IF NOT EXISTS reservation_id TEXT,
  ADD COLUMN IF NOT EXISTS notes TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE UNIQUE INDEX IF NOT EXISTS idx_group_bookings_group_code ON group_bookings(group_code) WHERE group_code IS NOT NULL;

CREATE TABLE IF NOT EXISTS group_rooms (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  reservation_room_id TEXT,
  stay_id TEXT,
  room_id TEXT NOT NULL,
  room_type_id TEXT NOT NULL,
  is_driver_room BOOLEAN NOT NULL DEFAULT FALSE,
  check_in_at TIMESTAMPTZ NOT NULL,
  check_out_at TIMESTAMPTZ NOT NULL,
  adults_count INTEGER NOT NULL DEFAULT 2,
  children_count INTEGER NOT NULL DEFAULT 0,
  extra_bed BOOLEAN NOT NULL DEFAULT FALSE,
  extra_bed_charge_paise BIGINT NOT NULL DEFAULT 0,
  meal_plan TEXT NOT NULL DEFAULT 'none',
  meal_plan_charge_paise BIGINT NOT NULL DEFAULT 0,
  standard_rate_paise BIGINT NOT NULL DEFAULT 0,
  applied_rate_paise BIGINT NOT NULL DEFAULT 0,
  discount_paise BIGINT NOT NULL DEFAULT 0,
  tax_category TEXT NOT NULL DEFAULT 'accommodation',
  room_note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_group_rooms_booking_id ON group_rooms(group_booking_id);
CREATE INDEX IF NOT EXISTS idx_group_rooms_room_id ON group_rooms(room_id);

CREATE TABLE IF NOT EXISTS group_guests (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  group_room_id TEXT REFERENCES group_rooms(id) ON DELETE SET NULL,
  guest_id TEXT,
  full_name TEXT NOT NULL,
  mobile TEXT,
  email TEXT,
  age INTEGER,
  dob TEXT,
  guest_category TEXT NOT NULL DEFAULT 'adult' CHECK (guest_category IN ('adult', 'child', 'infant')),
  relation TEXT,
  is_lead BOOLEAN NOT NULL DEFAULT FALSE,
  linked_adult_group_guest_id TEXT,
  is_foreign_national BOOLEAN NOT NULL DEFAULT FALSE,
  passport_encrypted TEXT,
  visa_encrypted TEXT,
  id_type TEXT,
  id_number_masked TEXT,
  id_number_encrypted TEXT,
  id_image_path TEXT,
  form_c_task_id TEXT,
  id_verification_status TEXT NOT NULL DEFAULT 'pending' CHECK (id_verification_status IN ('pending', 'verified', 'skipped_override')),
  id_skip_reason TEXT,
  id_skip_deadline_at TIMESTAMPTZ,
  consent_captured_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_group_guests_booking_id ON group_guests(group_booking_id);

CREATE TABLE IF NOT EXISTS group_payment_schedule (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  due_type TEXT NOT NULL DEFAULT 'amount' CHECK (due_type IN ('percent', 'amount')),
  due_percent DOUBLE PRECISION DEFAULT 0,
  due_amount_paise BIGINT NOT NULL DEFAULT 0,
  due_date TEXT NOT NULL,
  paid_amount_paise BIGINT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid', 'overdue')),
  reminder_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_group_payment_schedule_booking_id ON group_payment_schedule(group_booking_id);

CREATE TABLE IF NOT EXISTS group_folio_rules (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL UNIQUE REFERENCES group_bookings(id) ON DELETE CASCADE,
  rule_mode TEXT NOT NULL DEFAULT 'master_all' CHECK (rule_mode IN ('master_all', 'split_rooms_master_extras_room', 'custom')),
  charge_routing_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_status_history (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by TEXT,
  reason TEXT,
  metadata_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_group_status_history_booking_id ON group_status_history(group_booking_id);

CREATE TABLE IF NOT EXISTS group_documents (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL CHECK (doc_type IN (
    'quotation', 'confirmation_voucher', 'advance_receipt',
    'gst_invoice', 'credit_note', 'charge_statement',
    'grc_sheet', 'id_copy_sheet'
  )),
  document_number TEXT,
  folio_id TEXT,
  invoice_id TEXT,
  vault_path TEXT,
  snapshot_json JSONB,
  is_duplicate_reprint BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_group_documents_booking_id ON group_documents(group_booking_id);

COMMIT;
