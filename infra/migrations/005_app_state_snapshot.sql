-- 005_app_state_snapshot.sql
-- Stores full-fidelity application state collections in PostgreSQL JSONB alongside
-- relational core tables (users, roles, sessions, reservations, stays, orders, invoices, payments, audit_logs).

CREATE TABLE IF NOT EXISTS app_state_collections (
  collection_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
