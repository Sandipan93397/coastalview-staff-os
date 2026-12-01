-- 000_core_schema.sql
-- Complete PostgreSQL 17 core schema for Coastal View OS (idempotent base tables).
-- Note: 001_hourly_stay_time_windows.sql and 002_staff_accounts_auth.sql extend stays & auth tables.

BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  checksum_sha256 TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id TEXT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  email TEXT NOT NULL,
  mobile TEXT,
  full_name TEXT NOT NULL,
  role_id TEXT NOT NULL REFERENCES roles(id),
  lead_cook BOOLEAN NOT NULL DEFAULT FALSE,
  password_hash TEXT NOT NULL,
  password_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  pin_hash TEXT,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  temp_password_expires_at TIMESTAMPTZ,
  require_2fa_setup BOOLEAN NOT NULL DEFAULT FALSE,
  totp_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  totp_secret TEXT,
  pending_totp_secret TEXT,
  totp_recovery_codes JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  failed_pin_count INTEGER NOT NULL DEFAULT 0,
  pin_locked_until TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  device_id TEXT,
  device_key TEXT,
  login_type TEXT NOT NULL DEFAULT 'password',
  user_agent TEXT,
  ip_address TEXT,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  idle_expires_at TIMESTAMPTZ,
  absolute_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_fingerprint TEXT NOT NULL,
  device_name TEXT,
  device_pin_hash TEXT,
  is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_push_devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  role TEXT NOT NULL,
  platform TEXT NOT NULL,
  fcm_token TEXT NOT NULL,
  app_version TEXT,
  app_version_code INTEGER,
  device_name TEXT,
  device_credential TEXT,
  device_key TEXT,
  approved BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'active',
  battery_level INTEGER,
  is_charging BOOLEAN,
  alarm_volume INTEGER,
  last_heartbeat_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS login_attempts (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  ip_address TEXT,
  success BOOLEAN NOT NULL,
  failure_reason TEXT,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  old_value JSONB,
  new_value JSONB,
  reason TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  category TEXT,
  description TEXT,
  updated_by TEXT,
  updated_by_name TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS setting_history (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT NOT NULL,
  category TEXT,
  changed_by TEXT,
  changed_by_name TEXT,
  reason TEXT,
  is_revertible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tax_rates (
  id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  slab_min_paise INTEGER NOT NULL,
  slab_max_paise INTEGER NOT NULL,
  rate_percent NUMERIC(5,2) NOT NULL,
  cgst_percent NUMERIC(5,2) NOT NULL,
  sgst_percent NUMERIC(5,2) NOT NULL,
  igst_percent NUMERIC(5,2) NOT NULL,
  effective_from TIMESTAMPTZ NOT NULL,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS tax_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sac_code TEXT NOT NULL,
  default_rate_percent NUMERIC(5,2) NOT NULL,
  cgst_percent NUMERIC(5,2) NOT NULL,
  sgst_percent NUMERIC(5,2) NOT NULL,
  igst_percent NUMERIC(5,2) NOT NULL,
  itc_eligible BOOLEAN NOT NULL DEFAULT TRUE,
  is_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  effective_from TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS accommodation_slabs (
  id TEXT PRIMARY KEY,
  from_amount_paise INTEGER NOT NULL,
  to_amount_paise INTEGER NOT NULL,
  rate_percent NUMERIC(5,2) NOT NULL,
  is_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  effective_from TIMESTAMPTZ NOT NULL,
  effective_to TIMESTAMPTZ,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS services_catalogue (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sac_code TEXT NOT NULL,
  category TEXT NOT NULL,
  rate_paise INTEGER NOT NULL,
  gst_percent NUMERIC(5,2) NOT NULL,
  description TEXT
);

CREATE TABLE IF NOT EXISTS room_item_catalogue (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  replacement_cost_paise INTEGER NOT NULL,
  tax_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS floors (
  id TEXT PRIMARY KEY,
  floor_number INTEGER NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_types (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  base_rate_paise INTEGER NOT NULL,
  base_occupancy INTEGER NOT NULL DEFAULT 2,
  max_occupancy INTEGER NOT NULL DEFAULT 3,
  extra_bed_rate_paise INTEGER NOT NULL DEFAULT 50000
);

CREATE TABLE IF NOT EXISTS rooms (
  id TEXT PRIMARY KEY,
  room_number TEXT NOT NULL UNIQUE,
  floor INTEGER NOT NULL,
  room_type_id TEXT NOT NULL REFERENCES room_types(id),
  status TEXT NOT NULL DEFAULT 'available',
  base_rate_paise INTEGER,
  notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_status_history (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  changed_by TEXT,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_blocks (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  created_by TEXT NOT NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS guests (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  email TEXT,
  nationality TEXT DEFAULT 'India',
  id_type TEXT,
  id_number TEXT,
  address TEXT,
  visits_count INTEGER NOT NULL DEFAULT 1,
  do_not_message BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_bookings (
  id TEXT PRIMARY KEY,
  lead_guest_id TEXT REFERENCES guests(id),
  group_name TEXT,
  total_advance_paise INTEGER NOT NULL DEFAULT 0,
  payment_mode TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  guest_id TEXT NOT NULL REFERENCES guests(id),
  status TEXT NOT NULL,
  booked_by TEXT,
  source TEXT,
  external_reference TEXT,
  booking_reference TEXT UNIQUE,
  special_requests TEXT,
  idempotency_key TEXT UNIQUE,
  cancel_reason TEXT,
  cancellation_fee_paise INTEGER NOT NULL DEFAULT 0,
  is_test BOOLEAN NOT NULL DEFAULT FALSE,
  room_change_log JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reservation_rooms (
  id TEXT PRIMARY KEY,
  reservation_id TEXT NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  room_id TEXT NOT NULL REFERENCES rooms(id),
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  rate_per_night_paise INTEGER NOT NULL,
  gst_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 12,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stays (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT REFERENCES group_bookings(id),
  reservation_id TEXT REFERENCES reservations(id),
  room_id TEXT NOT NULL REFERENCES rooms(id),
  room_number TEXT NOT NULL,
  lead_guest_id TEXT REFERENCES guests(id),
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  rate_per_night_paise INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  stay_type TEXT NOT NULL DEFAULT 'overnight',
  billing_unit TEXT NOT NULL DEFAULT 'night',
  hours_booked NUMERIC(5,2),
  expected_check_in_at TIMESTAMPTZ,
  expected_check_out_at TIMESTAMPTZ,
  actual_check_out_at TIMESTAMPTZ,
  price_mode TEXT NOT NULL DEFAULT 'rate_plan',
  price_set_by TEXT,
  price_reason TEXT,
  do_not_message BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stay_occupants (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
  guest_id TEXT NOT NULL REFERENCES guests(id),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  id_document_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS compliance_tasks (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
  guest_id TEXT NOT NULL REFERENCES guests(id),
  task_type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  notes TEXT,
  completed_by TEXT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS menu_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES menu_categories(id),
  name TEXT NOT NULL,
  price_paise INTEGER NOT NULL,
  tax_percent NUMERIC(5,2) NOT NULL DEFAULT 5,
  is_veg BOOLEAN NOT NULL DEFAULT TRUE,
  is_sold_out BOOLEAN NOT NULL DEFAULT FALSE,
  prep_time_minutes INTEGER NOT NULL DEFAULT 15,
  metadata JSONB DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS restaurant_tables (
  id TEXT PRIMARY KEY,
  table_number TEXT NOT NULL UNIQUE,
  capacity INTEGER NOT NULL DEFAULT 4,
  section TEXT DEFAULT 'Main',
  status TEXT NOT NULL DEFAULT 'available',
  active_order_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  order_number TEXT NOT NULL UNIQUE,
  source TEXT NOT NULL,
  target_type TEXT NOT NULL,
  room_id TEXT,
  stay_id TEXT,
  room_number TEXT,
  table_id TEXT,
  table_number TEXT,
  guest_name TEXT,
  status TEXT NOT NULL,
  approval_status TEXT,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  subtotal_paise INTEGER NOT NULL,
  tax_paise INTEGER NOT NULL,
  total_paise INTEGER NOT NULL,
  payment_status TEXT NOT NULL,
  razorpay_order_id TEXT,
  razorpay_payment_id TEXT,
  public_ip TEXT,
  fraud_flags JSONB DEFAULT '[]'::jsonb,
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id TEXT NOT NULL,
  item_name TEXT NOT NULL,
  unit_price_paise INTEGER NOT NULL,
  tax_percent NUMERIC(5,2) NOT NULL,
  quantity INTEGER NOT NULL,
  total_paise INTEGER NOT NULL,
  modifiers JSONB,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS kots (
  id TEXT PRIMARY KEY,
  kot_number TEXT NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,
  room_number TEXT,
  table_number TEXT,
  status TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  accepted_by TEXT,
  accepted_by_name TEXT,
  estimated_prep_minutes INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS folio_charges (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
  order_id TEXT,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_rate_paise INTEGER NOT NULL,
  tax_percent NUMERIC(5,2) NOT NULL,
  total_paise INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS alarms (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  urgency TEXT NOT NULL,
  target_roles JSONB NOT NULL DEFAULT '[]'::jsonb,
  room_number TEXT,
  table_number TEXT,
  target_type TEXT,
  placed_by TEXT,
  order_id TEXT,
  kot_id TEXT,
  items_summary TEXT,
  alarm_type TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  claimed_by TEXT,
  claimed_by_name TEXT,
  claimed_at TIMESTAMPTZ,
  resolved_by TEXT,
  resolved_at TIMESTAMPTZ,
  escalation_level INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS alarm_events (
  id TEXT PRIMARY KEY,
  alarm_id TEXT NOT NULL REFERENCES alarms(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  actor_id TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS guest_portal_tokens (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
  room_number TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  guest_name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portal_service_requests (
  id TEXT PRIMARY KEY,
  stay_id TEXT NOT NULL REFERENCES stays(id) ON DELETE CASCADE,
  room_number TEXT NOT NULL,
  request_type TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS housekeeping_tasks (
  id TEXT PRIMARY KEY,
  room_id TEXT,
  room_number TEXT NOT NULL,
  task_type TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'pending',
  assigned_to TEXT,
  assigned_to_name TEXT,
  checklist JSONB DEFAULT '[]'::jsonb,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS invoice_sequences (
  financial_year TEXT PRIMARY KEY,
  last_sequence INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  financial_year TEXT NOT NULL,
  sequence_number INTEGER NOT NULL,
  stay_id TEXT NOT NULL,
  group_booking_id TEXT,
  customer_name TEXT NOT NULL,
  customer_mobile TEXT NOT NULL,
  customer_gstin TEXT,
  no_of_pax TEXT,
  total_rooms TEXT,
  invoice_date TEXT NOT NULL,
  check_in_date TEXT NOT NULL,
  check_out_date TEXT NOT NULL,
  nights INTEGER NOT NULL,
  items JSONB NOT NULL,
  subtotal_paise BIGINT NOT NULL,
  cgst_paise BIGINT NOT NULL,
  sgst_paise BIGINT NOT NULL,
  igst_paise BIGINT NOT NULL,
  advance_paise BIGINT NOT NULL DEFAULT 0,
  guest_charges_paise BIGINT NOT NULL DEFAULT 0,
  cancellation_charges_paise BIGINT NOT NULL DEFAULT 0,
  total_receipt_paise BIGINT NOT NULL,
  total_in_words TEXT NOT NULL,
  payment_mode TEXT NOT NULL,
  payment_reference TEXT,
  settled_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS external_payments (
  id TEXT PRIMARY KEY,
  reservation_id TEXT,
  gateway_reference TEXT NOT NULL,
  amount_paise BIGINT NOT NULL,
  payment_mode TEXT NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS idempotency_records (
  key TEXT PRIMARY KEY,
  response_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS online_booking_requests (
  id TEXT PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  external_reference TEXT,
  source TEXT NOT NULL,
  status TEXT NOT NULL,
  guest_name TEXT NOT NULL,
  guest_mobile TEXT NOT NULL,
  guest_email TEXT,
  room_type_id TEXT NOT NULL,
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  rooms_count INTEGER NOT NULL DEFAULT 1,
  adults INTEGER NOT NULL DEFAULT 2,
  children INTEGER NOT NULL DEFAULT 0,
  total_amount_paise BIGINT NOT NULL DEFAULT 0,
  advance_paid_paise BIGINT NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL,
  special_requests TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_logs (
  id TEXT PRIMARY KEY,
  related_id TEXT,
  type TEXT NOT NULL,
  recipient_email TEXT,
  recipient_name TEXT,
  subject TEXT,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ,
  error TEXT,
  provider_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_shifts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  on_duty BOOLEAN NOT NULL DEFAULT TRUE,
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_attendance (
  id TEXT PRIMARY KEY,
  staff_id TEXT NOT NULL,
  staff_name TEXT NOT NULL,
  role TEXT NOT NULL,
  date DATE NOT NULL,
  punch_in_at TIMESTAMPTZ NOT NULL,
  punch_out_at TIMESTAMPTZ,
  duration_minutes INTEGER,
  source TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS work_queue (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL,
  status TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expense_vendors (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  mobile TEXT,
  gstin TEXT,
  category TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  date DATE NOT NULL,
  category_id TEXT NOT NULL,
  category_name TEXT NOT NULL,
  vendor_id TEXT,
  vendor_name TEXT NOT NULL,
  amount_paise BIGINT NOT NULL,
  gst_paise BIGINT NOT NULL DEFAULT 0,
  payment_mode TEXT NOT NULL,
  receipt_photo TEXT,
  description TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMIT;
