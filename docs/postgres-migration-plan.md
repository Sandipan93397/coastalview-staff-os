# Coastal View OS — PostgreSQL Migration Plan (Gate 1 Remediation)

**Status:** Required before any production deployment (Stage A Gate 1 **FAILED**: runtime currently uses `MemoryDbClient` / JSON file store in `apps/api/src/db/client.ts`).

---

## 1. Objective & Production Guard

Replace `MemoryDbClient` (`coastal_view.json`) with PostgreSQL 17 as the sole runtime store for production and staging:
1. `apps/api/src/config/env.ts` & `apps/api/src/server.ts`:
   - In `NODE_ENV=production`, **refuse to start** (`process.exit(1)`) if `DATABASE_DIALECT !== "postgres"`, if `DATA_FILE` is set in the environment, or if `MemoryDbClient` is active.
   - Require `DATABASE_URL` pointing to local PostgreSQL (`127.0.0.1:5432`) with non-default credentials from `/etc/coastalview/*.env`.
2. Reuse & extend existing migrations in `infra/migrations/`:
   - `001_hourly_stay_time_windows.sql` (adds `stay_window TSTZRANGE` + `btree_gist` exclusion constraint)
   - `002_staff_accounts_auth.sql` (roles, users, 3-device sessions, push registry, audit logs)
   - Add `000_core_schema.sql` (base tables ordered before `001` and `002`, or consolidate into numbered forward-only migrations `001..00N` tracked in a `schema_migrations` table with SHA-256 checksums).

---

## 2. Target PostgreSQL Schema (Blueprint-Aligned)

All monetary amounts use `BIGINT` / `INTEGER` **paise** (`1 INR = 100 paise`). All timestamps use `TIMESTAMPTZ` stored in UTC (rendered in `Asia/Kolkata`).

### A. Core Auth, Settings & Compliance
- `roles`, `permissions`, `role_permissions`, `users`, `user_sessions`, `login_attempts`, `devices` (from `002_staff_accounts_auth.sql`)
- `system_settings`, `setting_history`, `tax_rates`, `tax_categories`, `accommodation_slabs`, `services_catalogue`, `room_item_catalogue`
- `audit_logs` (**append-only**)

### B. Property, Stays & Anti-Double-Booking Exclusion Constraints
- `floors`, `room_types`, `rooms`, `room_status_history`, `room_blocks`, `calendar_alerts`
- `guests`, `reservations`, `group_bookings`, `stay_occupants`, `compliance_tasks`, `stay_price_history`, `hourly_extensions`
- `reservation_rooms`:
  ```sql
  CREATE EXTENSION IF NOT EXISTS btree_gist;

  ALTER TABLE reservation_rooms
    ADD COLUMN stay_dates DATERANGE
      GENERATED ALWAYS AS (daterange(check_in_date, check_out_date, '[)')) STORED;

  ALTER TABLE reservation_rooms
    ADD CONSTRAINT reservation_rooms_no_overlap
    EXCLUDE USING gist (room_id WITH =, stay_dates WITH &&)
    WHERE (status IN ('held', 'confirmed', 'checked_in'));
  ```
- `stays` (from `001_hourly_stay_time_windows.sql`):
  ```sql
  ALTER TABLE stays
    ADD CONSTRAINT stays_no_overlapping_room_window
    EXCLUDE USING gist (room_id WITH =, stay_window WITH &&)
    WHERE (status = 'active');
  ```

### C. F&B POS, Guest Portal, Alarms & Smart Routing
- `menu_categories`, `menu_items`, `menu_variants`, `menu_item_options`, `menu_modifiers`, `menu_price_history`, `scheduled_price_changes`, `menu_notices`
- `restaurant_tables`, `orders`, `order_items` (unit price & tax snapshotted at creation), `kots`, `order_status_history`, `folio_charges`
- `guest_portal_tokens`, `portal_service_requests`, `housekeeping_tasks`
- `alarms`, `alarm_events`, `alarm_deliveries`
- `staff_shifts`, `staff_attendance`, `staff_statuses`, `staff_loads`, `work_queue`, `job_offers`, `job_assignments` (backed by `pg-boss` + PostgreSQL transactions)
- `email_logs`, `whatsapp_templates`, `whatsapp_logs`, `whatsapp_consents`, `online_booking_requests`, `booking_status_history`, `booking_guests`, `booking_id_documents`, `pre_arrival_links`, `booking_messages`, `expense_categories`, `expense_vendors`, `expenses`, `idempotency_records`

### D. Append-Only Financial & Audit Enforcement
Enforced at **both** PostgreSQL privilege level (least-privilege app role: `REVOKE UPDATE, DELETE`) and trigger level (`BEFORE UPDATE OR DELETE` raising an exception):
- `invoices` + `invoice_sequences (financial_year TEXT PRIMARY KEY, last_seq INTEGER NOT NULL)` updated with `SELECT ... FOR UPDATE` for gap-free `CV/YYYY-YY/NNNNNN` numbering.
- `external_payments` / `payments` / `refunds` (adjustments must insert reversal/credit-note rows; updates/deletes rejected).
- `audit_logs` (`INSERT` + `SELECT` only).

```sql
CREATE OR REPLACE FUNCTION prevent_mutation() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only; % is prohibited', TG_TABLE_NAME, TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

CREATE TRIGGER trg_invoices_immutable
  BEFORE UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

CREATE TRIGGER trg_payments_immutable
  BEFORE UPDATE OR DELETE ON external_payments
  FOR EACH ROW EXECUTE FUNCTION prevent_mutation();
```

---

## 3. Data Migration Script (`scripts/migrate-json-to-pg.ts`)

### Modes
- `--dry-run`: Connects to PostgreSQL inside a rolled-back transaction (`BEGIN ... ROLLBACK`), validates all JSON records (foreign keys, non-negative paise integers, valid timestamps, no overlapping active stays/reservations), and prints expected row counts and financial checksums without modifying PostgreSQL.
- `--apply`: Runs inside a single transaction (`BEGIN ... COMMIT`) in topological dependency order:
  1. `roles`, `permissions`, `role_permissions`, `system_settings`, `tax_rates`, `tax_categories`, `accommodation_slabs`, `services_catalogue`
  2. `users`, `devices`, `staff_shifts`, `staff_statuses`
  3. `floors`, `room_types`, `rooms`, `room_blocks`
  4. `guests`, `group_bookings`, `reservations`, `reservation_rooms`, `stays`, `stay_occupants`, `compliance_tasks`
  5. `menu_*`, `restaurant_tables`, `orders`, `order_items`, `kots`, `folio_charges`
  6. `invoices`, `external_payments`, `expenses`, `alarms`, `alarm_events`, `work_queue`, `audit_logs`

### Verification (Row Counts & Checksums)
After `--apply` (and during `--dry-run`), the script compares source JSON vs target PostgreSQL:
- **Row Counts:** Exact count match per table (`sourceCount === targetCount`).
- **Financial Checksums:**
  - `SUM(invoices.total_receipt_paise)`
  - `SUM(external_payments.amount_paise)`
  - `SUM(folio_charges.total_paise)`
  - `SUM(orders.total_paise)`
  - `SUM(expenses.amount_paise)`
- **Record-Level SHA-256 Digest:** Deterministic sorted `(id, created_at)` digest per critical table (`users`, `invoices`, `external_payments`, `stays`, `audit_logs`). Any mismatch aborts and rolls back.

---

## 4. Cutover & Rollback Strategy

### Cutover
1. Stop API/worker processes (`systemctl stop coastalview-api coastalview-worker`).
2. Take a full pre-migration `pg_dump` and copy the source JSON file to `/var/backups/coastalview/`.
3. Run forward-only schema migrations, then `migrate-json-to-pg --dry-run`.
4. Run `migrate-json-to-pg --apply` and verify zero count/checksum diffs.
5. Start `coastalview-api` and `coastalview-worker` with `DATABASE_DIALECT=postgres` and verify `/ready`.

### Rollback
1. Stop `coastalview-api` and `coastalview-worker`.
2. Restore pre-migration `pg_dump` (or apply down migration `infra/migrations/*_rollback.sql` on staging/test DBs before cutover).
3. Revert the release symlink (`/opt/coastalview/current`) via `scripts/rollback.sh` if app code changed.
4. Keep the untouched pre-cutover JSON snapshot archived in `/var/backups/coastalview/` until 2-week hypercare completes.
