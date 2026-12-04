-- 007_inventory_management.sql
-- Recipe-based Inventory Management, Append-Only Stock Ledger, Reservations, Purchases & Alerts.

BEGIN;

CREATE TABLE IF NOT EXISTS inventory_categories (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  items_supplied TEXT,
  payment_terms TEXT,
  balance_owed_paise BIGINT NOT NULL DEFAULT 0,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES inventory_categories(id),
  stock_unit TEXT NOT NULL,
  base_unit TEXT NOT NULL CHECK (base_unit IN ('g', 'ml', 'piece')),
  purchase_unit TEXT,
  purchase_conversion_base BIGINT CHECK (purchase_conversion_base IS NULL OR purchase_conversion_base > 0),
  reorder_level_base BIGINT NOT NULL DEFAULT 0 CHECK (reorder_level_base >= 0),
  safety_stock_base BIGINT NOT NULL DEFAULT 0 CHECK (safety_stock_base >= 0),
  shelf_life_days INTEGER,
  storage_place TEXT,
  default_supplier_id TEXT REFERENCES suppliers(id),
  usable_yield_pct INTEGER NOT NULL DEFAULT 100 CHECK (usable_yield_pct > 0 AND usable_yield_pct <= 100),
  track_per_plate BOOLEAN NOT NULL DEFAULT TRUE,
  requires_expiry BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  linked_room_item_id TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS unit_conversions (
  id TEXT PRIMARY KEY,
  inventory_item_id TEXT REFERENCES inventory_items(id) ON DELETE CASCADE,
  from_unit TEXT NOT NULL,
  to_base_unit TEXT NOT NULL CHECK (to_base_unit IN ('g', 'ml', 'piece')),
  multiplier BIGINT NOT NULL CHECK (multiplier > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recipes (
  id TEXT PRIMARY KEY,
  menu_item_id TEXT NOT NULL,
  variant_id TEXT,
  option_id TEXT,
  name TEXT NOT NULL,
  is_sub_recipe BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  needs_confirm BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (menu_item_id, variant_id, option_id)
);

CREATE TABLE IF NOT EXISTS recipe_versions (
  id TEXT PRIMARY KEY,
  recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (recipe_id, version_number)
);

CREATE TABLE IF NOT EXISTS recipe_lines (
  id TEXT PRIMARY KEY,
  recipe_version_id TEXT NOT NULL REFERENCES recipe_versions(id) ON DELETE CASCADE,
  inventory_item_id TEXT REFERENCES inventory_items(id),
  sub_recipe_id TEXT REFERENCES recipes(id),
  quantity_base BIGINT NOT NULL CHECK (quantity_base > 0),
  unit_label TEXT NOT NULL,
  needs_confirm BOOLEAN NOT NULL DEFAULT FALSE,
  CHECK ((inventory_item_id IS NOT NULL AND sub_recipe_id IS NULL) OR (inventory_item_id IS NULL AND sub_recipe_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS stock_batches (
  id TEXT PRIMARY KEY,
  inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
  location_id TEXT NOT NULL DEFAULT 'main_store',
  batch_code TEXT,
  expiry_date DATE,
  received_base BIGINT NOT NULL CHECK (received_base > 0),
  remaining_base BIGINT NOT NULL CHECK (remaining_base >= 0),
  unit_cost_per_base_paise BIGINT NOT NULL DEFAULT 0 CHECK (unit_cost_per_base_paise >= 0),
  purchase_receipt_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_ledger (
  id TEXT PRIMARY KEY,
  inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
  location_id TEXT NOT NULL DEFAULT 'main_store',
  entry_type TEXT NOT NULL CHECK (entry_type IN (
    'opening','purchase','reservation','release','consumption',
    'wastage','spoilage','return_to_supplier','transfer','adjustment',
    'stock_count','staff_meal','complimentary','sample'
  )),
  quantity_base BIGINT NOT NULL CHECK (quantity_base <> 0),
  cost_per_base_paise BIGINT NOT NULL DEFAULT 0,
  total_cost_paise BIGINT NOT NULL DEFAULT 0,
  reference_type TEXT,
  reference_id TEXT,
  batch_id TEXT REFERENCES stock_batches(id),
  reason TEXT,
  is_override BOOLEAN NOT NULL DEFAULT FALSE,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_stock_ledger_immutable ON stock_ledger;
CREATE TRIGGER trg_stock_ledger_immutable
  BEFORE UPDATE OR DELETE ON stock_ledger
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();

CREATE TABLE IF NOT EXISTS stock_reservations (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  order_item_id TEXT,
  inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
  location_id TEXT NOT NULL DEFAULT 'main_store',
  quantity_base BIGINT NOT NULL CHECK (quantity_base > 0),
  status TEXT NOT NULL CHECK (status IN ('active', 'consumed', 'released')),
  is_override BOOLEAN NOT NULL DEFAULT FALSE,
  override_reason TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_receipts (
  id TEXT PRIMARY KEY,
  receipt_number TEXT NOT NULL UNIQUE,
  supplier_id TEXT REFERENCES suppliers(id),
  receipt_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'posted')),
  bill_number TEXT,
  bill_photo_key TEXT,
  payment_status TEXT NOT NULL CHECK (payment_status IN ('paid', 'unpaid', 'partly')),
  paid_amount_paise BIGINT NOT NULL DEFAULT 0,
  tax_paise BIGINT NOT NULL DEFAULT 0,
  total_paise BIGINT NOT NULL DEFAULT 0,
  expense_id TEXT,
  received_by TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_lines (
  id TEXT PRIMARY KEY,
  purchase_receipt_id TEXT NOT NULL REFERENCES purchase_receipts(id) ON DELETE CASCADE,
  inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
  purchase_qty_display DOUBLE PRECISION NOT NULL,
  purchase_unit TEXT NOT NULL,
  quantity_base BIGINT NOT NULL CHECK (quantity_base > 0),
  unit_price_paise BIGINT NOT NULL CHECK (unit_price_paise >= 0),
  tax_paise BIGINT NOT NULL DEFAULT 0,
  line_total_paise BIGINT NOT NULL CHECK (line_total_paise >= 0),
  batch_code TEXT,
  expiry_date DATE
);

CREATE TABLE IF NOT EXISTS supplier_payments (
  id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL REFERENCES suppliers(id),
  purchase_receipt_id TEXT REFERENCES purchase_receipts(id),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  payment_mode TEXT NOT NULL,
  payment_date DATE NOT NULL,
  expense_id TEXT,
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_counts (
  id TEXT PRIMARY KEY,
  category_id TEXT,
  location_id TEXT NOT NULL DEFAULT 'main_store',
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'pending_approval', 'posted')),
  started_by TEXT,
  approved_by TEXT,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  posted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS stock_count_lines (
  id TEXT PRIMARY KEY,
  stock_count_id TEXT NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
  inventory_item_id TEXT NOT NULL REFERENCES inventory_items(id),
  system_base BIGINT NOT NULL,
  counted_base BIGINT NOT NULL CHECK (counted_base >= 0),
  difference_base BIGINT NOT NULL,
  variance_cost_paise BIGINT NOT NULL DEFAULT 0,
  reason TEXT,
  idempotency_key TEXT UNIQUE,
  counted_by TEXT,
  counted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wastage_records (
  id TEXT PRIMARY KEY,
  inventory_item_id TEXT REFERENCES inventory_items(id),
  menu_item_id TEXT,
  quantity_base BIGINT NOT NULL CHECK (quantity_base > 0),
  reason TEXT NOT NULL CHECK (reason IN ('spoiled', 'dropped', 'burnt', 'returned_by_guest', 'expired', 'other')),
  cost_paise BIGINT NOT NULL DEFAULT 0,
  photo_key TEXT,
  notes TEXT,
  responsible_user_id TEXT,
  recorded_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_alerts (
  id TEXT PRIMARY KEY,
  inventory_item_id TEXT REFERENCES inventory_items(id),
  alert_type TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('ok', 'active', 'snoozed')),
  last_alarm_id TEXT,
  snoozed_until TIMESTAMPTZ,
  last_triggered_at TIMESTAMPTZ,
  last_cleared_at TIMESTAMPTZ,
  UNIQUE (inventory_item_id, alert_type)
);

CREATE TABLE IF NOT EXISTS inventory_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  config_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE order_items
  ADD COLUMN IF NOT EXISTS recipe_version_id TEXT,
  ADD COLUMN IF NOT EXISTS recipe_snapshot JSONB,
  ADD COLUMN IF NOT EXISTS unit_cost_paise BIGINT DEFAULT 0;

ALTER TABLE room_item_catalogue
  ADD COLUMN IF NOT EXISTS inventory_item_id TEXT,
  ADD COLUMN IF NOT EXISTS qty_per_unit_base BIGINT DEFAULT 1;

COMMIT;
