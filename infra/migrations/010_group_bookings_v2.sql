-- 010_group_bookings_v2.sql
-- Group Food & Dining (Set Menus, Group Meals), Service Catalogue & Group Services,
-- Group Tasks, All-Member Check-In, Private Member Documents & Upload Links, Invoice Sections.

BEGIN;

CREATE TABLE IF NOT EXISTS set_menus (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  price_per_adult_paise BIGINT NOT NULL DEFAULT 0,
  price_per_child_paise BIGINT NOT NULL DEFAULT 0,
  meal_type TEXT NOT NULL DEFAULT 'lunch_dinner',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS set_menu_items (
  id TEXT PRIMARY KEY,
  set_menu_id TEXT NOT NULL REFERENCES set_menus(id) ON DELETE CASCADE,
  menu_item_id TEXT NOT NULL,
  menu_item_name TEXT NOT NULL,
  variant_name TEXT,
  quantity_per_head DOUBLE PRECISION NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS service_catalogue (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('per_person', 'per_group', 'per_hour', 'per_day', 'per_item')),
  default_price_paise BIGINT NOT NULL DEFAULT 0,
  tax_category TEXT NOT NULL DEFAULT 'extra_services',
  sac_code TEXT NOT NULL DEFAULT '998599',
  tax_rate_percent DOUBLE PRECISION NOT NULL DEFAULT 18,
  vendor_id TEXT,
  vendor_name TEXT,
  cost_price_paise BIGINT NOT NULL DEFAULT 0,
  lead_time_minutes INTEGER NOT NULL DEFAULT 60,
  creates_task BOOLEAN NOT NULL DEFAULT TRUE,
  target_role TEXT NOT NULL DEFAULT 'manager',
  post_timing TEXT NOT NULL DEFAULT 'on_done' CHECK (post_timing IN ('on_done', 'on_confirm')),
  available_dates_json JSONB,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_meals (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  meal_date TEXT NOT NULL,
  meal_time TEXT NOT NULL,
  place TEXT NOT NULL CHECK (place IN ('restaurant', 'terrace', 'in_room', 'packed')),
  table_ids_json JSONB DEFAULT '[]'::jsonb,
  adults_count INTEGER NOT NULL DEFAULT 0,
  children_count INTEGER NOT NULL DEFAULT 0,
  selection_mode TEXT NOT NULL DEFAULT 'a_la_carte' CHECK (selection_mode IN ('meal_plan', 'set_menu', 'a_la_carte')),
  set_menu_id TEXT REFERENCES set_menus(id),
  diet_veg INTEGER NOT NULL DEFAULT 0,
  diet_egg INTEGER NOT NULL DEFAULT 0,
  diet_non_veg INTEGER NOT NULL DEFAULT 0,
  diet_jain INTEGER NOT NULL DEFAULT 0,
  allergy_note TEXT,
  allergy_names TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('pending_approval', 'scheduled', 'ticket_created', 'in_progress', 'served', 'cancelled')),
  requires_manager_approval BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by TEXT,
  prep_lead_minutes INTEGER NOT NULL DEFAULT 90,
  prep_start_at TIMESTAMPTZ,
  kitchen_ticket_id TEXT,
  stock_status TEXT NOT NULL DEFAULT 'ok',
  stock_override_reason TEXT,
  folio_posted_at TIMESTAMPTZ,
  total_paise BIGINT NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  discount_paise BIGINT NOT NULL DEFAULT 0,
  discount_reason TEXT,
  deposit_paise BIGINT NOT NULL DEFAULT 0,
  waiter_note TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_group_meals_booking_id ON group_meals(group_booking_id);
CREATE INDEX IF NOT EXISTS idx_group_meals_prep_start ON group_meals(status, prep_start_at);

CREATE TABLE IF NOT EXISTS group_meal_items (
  id TEXT PRIMARY KEY,
  group_meal_id TEXT NOT NULL REFERENCES group_meals(id) ON DELETE CASCADE,
  menu_item_id TEXT NOT NULL,
  menu_item_name TEXT NOT NULL,
  variant_name TEXT,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price_paise BIGINT NOT NULL DEFAULT 0,
  override_price_paise BIGINT,
  override_reason TEXT,
  course TEXT DEFAULT 'main'
);

CREATE TABLE IF NOT EXISTS group_services (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  catalogue_id TEXT REFERENCES service_catalogue(id),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  unit TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL DEFAULT 1,
  service_date TEXT NOT NULL,
  service_time TEXT,
  place TEXT,
  note TEXT,
  unit_price_paise BIGINT NOT NULL DEFAULT 0,
  override_reason TEXT,
  total_paise BIGINT NOT NULL DEFAULT 0,
  tax_category TEXT NOT NULL DEFAULT 'extra_services',
  sac_code TEXT NOT NULL DEFAULT '998599',
  tax_rate_percent DOUBLE PRECISION NOT NULL DEFAULT 18,
  vendor_name TEXT,
  cost_price_paise BIGINT NOT NULL DEFAULT 0,
  expense_id TEXT,
  status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'in_progress', 'done', 'cancelled')),
  post_timing TEXT NOT NULL DEFAULT 'on_done',
  folio_posted_at TIMESTAMPTZ,
  task_id TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_group_services_booking_id ON group_services(group_booking_id);

CREATE TABLE IF NOT EXISTS group_tasks (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('service', 'meal', 'checkin')),
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  target_role TEXT NOT NULL,
  due_at TIMESTAMPTZ,
  is_urgent BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'done', 'cancelled')),
  assigned_to TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS group_members (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  group_room_id TEXT,
  guest_id TEXT,
  full_name TEXT NOT NULL,
  mobile TEXT,
  email TEXT,
  dob TEXT,
  age INTEGER,
  gender TEXT,
  nationality TEXT DEFAULT 'Indian',
  guest_category TEXT NOT NULL DEFAULT 'adult' CHECK (guest_category IN ('adult', 'child', 'infant')),
  relation TEXT,
  is_lead BOOLEAN NOT NULL DEFAULT FALSE,
  linked_adult_member_id TEXT,
  arrival_status TEXT NOT NULL DEFAULT 'not_arrived' CHECK (arrival_status IN ('not_arrived', 'arrived', 'checked_in')),
  id_status TEXT NOT NULL DEFAULT 'missing' CHECK (id_status IN ('missing', 'uploaded', 'needs_review', 'verified', 'rejected')),
  id_type TEXT,
  id_number_masked TEXT,
  id_number_encrypted TEXT,
  passport_encrypted TEXT,
  visa_encrypted TEXT,
  address TEXT,
  is_foreign_national BOOLEAN NOT NULL DEFAULT FALSE,
  form_c_task_id TEXT,
  duplicate_warning TEXT,
  skip_id_reason TEXT,
  skip_id_deadline_at TIMESTAMPTZ,
  consent_captured_at TIMESTAMPTZ,
  checked_in_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_group_members_booking_id ON group_members(group_booking_id);

CREATE TABLE IF NOT EXISTS member_documents (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL,
  page_order INTEGER NOT NULL DEFAULT 1,
  storage_key TEXT NOT NULL,
  original_filename TEXT,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256_hash TEXT NOT NULL,
  av_status TEXT NOT NULL DEFAULT 'clean' CHECK (av_status IN ('pending', 'clean', 'infected')),
  scan_result_json JSONB,
  verified_by TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_member_documents_member_id ON member_documents(member_id);

CREATE TABLE IF NOT EXISTS member_upload_links (
  id TEXT PRIMARY KEY,
  group_booking_id TEXT NOT NULL REFERENCES group_bookings(id) ON DELETE CASCADE,
  member_id TEXT REFERENCES group_members(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoice_sections (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL,
  section_key TEXT NOT NULL CHECK (section_key IN ('accommodation', 'restaurant_food', 'services_extras', 'other_charges', 'discounts')),
  section_title TEXT NOT NULL,
  subtotal_paise BIGINT NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE OR REPLACE VIEW group_itinerary AS
SELECT
  m.group_booking_id,
  m.meal_date AS item_date,
  m.meal_time AS item_time,
  'meal' AS item_type,
  ('Meal (' || m.place || '): ' || (m.adults_count + m.children_count) || ' Pax') AS title,
  m.status
FROM group_meals m
WHERE m.status <> 'cancelled'
UNION ALL
SELECT
  s.group_booking_id,
  s.service_date AS item_date,
  COALESCE(s.service_time, '09:00') AS item_time,
  'service' AS item_type,
  s.name AS title,
  s.status
FROM group_services s
WHERE s.status <> 'cancelled';

COMMIT;
