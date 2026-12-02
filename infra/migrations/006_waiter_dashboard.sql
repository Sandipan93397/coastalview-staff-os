-- 006_waiter_dashboard.sql
-- Waiter Dashboard expansion tables alongside existing orders, kots, job_offers, and restaurant_tables.

CREATE TABLE IF NOT EXISTS table_assignments (
  id TEXT PRIMARY KEY,
  table_number TEXT NOT NULL,
  waiter_id TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT 'Indoor',
  assigned_by TEXT,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS table_reservations (
  id TEXT PRIMARY KEY,
  table_number TEXT NOT NULL,
  guest_label TEXT NOT NULL,
  reserved_for_time TEXT NOT NULL,
  party_size INTEGER NOT NULL DEFAULT 2,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_edits (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  edited_by TEXT NOT NULL,
  stage TEXT NOT NULL,
  diff_summary TEXT NOT NULL,
  reason TEXT,
  requires_manager_approval BOOLEAN NOT NULL DEFAULT FALSE,
  approval_status TEXT NOT NULL DEFAULT 'approved',
  approved_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_issues (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  reported_by TEXT NOT NULL,
  issue_type TEXT NOT NULL,
  reason TEXT NOT NULL,
  resolution_status TEXT NOT NULL DEFAULT 'open',
  resolved_by TEXT,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quick_messages (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  target_role TEXT NOT NULL,
  order_id TEXT,
  table_or_room TEXT,
  template_key TEXT NOT NULL,
  message_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shift_handover_notes (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  shift_date TEXT NOT NULL,
  tables_on_hold TEXT,
  vip_notes TEXT,
  pending_issues TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tips (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  table_or_room TEXT,
  waiter_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS waiter_favourite_items (
  id TEXT PRIMARY KEY,
  waiter_id TEXT NOT NULL,
  menu_item_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (waiter_id, menu_item_id)
);

CREATE TABLE IF NOT EXISTS order_draft_keys (
  idempotency_key TEXT PRIMARY KEY,
  waiter_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS waiter_cash_collections (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  waiter_id TEXT NOT NULL,
  payment_mode TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
