# Safe "Reset Test Data" Tool — Architecture & Implementation Plan

> **Status:** Draft for approval. **Awaiting user `"go"` before writing implementation code.**
> **Scope:** Pre-go-live utility to clear test activity while keeping hotel setup, 8 real staff accounts, settings, menu, recipes, and device registrations. Never runs against production and is excluded from production builds/images.

---

## 1. Design Principles & Non-Negotiable Safety Rules

1. **Dry-Run by Default:** Running the CLI without `--apply` performs zero writes. It prints per-table/collection keep/delete counts, storage file count & byte size, counters to reset, and current `dataEpoch`.
2. **Hard Production Refusal (Multi-Layer):**
   - Refuses to run if `APP_ENV=production` or `NODE_ENV=production`.
   - Refuses to run if `SITE_LAUNCHED=true`.
   - Refuses to run if `ALLOW_DATA_RESET` is not explicitly `"true"`.
   - Refuses to run if the target database host, database name, or URL matches any production allow-list/block-list entry (e.g. `coastalview_prod`, `prod`, `hotelcoastalview.online`, or `RESET_PROD_ALLOWLIST` patterns).
   - **Absent from production builds:** `scripts/build-prod.mjs` and `deploy/Dockerfile.api` exclude the reset CLI/module (`apps/api/src/tools/reset-test-data*` and `scripts/reset-test-data*`) from compiled production artifacts and Docker runner images.
3. **Pre-Reset Verified Backup:**
   - Before any mutation in `--apply` mode, creates a timestamped backup directory under `backups/pre-reset-<YYYYMMDD-HHmmss>/`:
     - JSON store: calls the existing `scripts/backup.js` AES-256-GCM archive logic + verifies decryption & JSON schema parse before proceeding.
     - PostgreSQL: runs `pg_dump --format=custom` (or `JSON + SQL` snapshot) and verifies readability with `pg_restore --list`.
     - Storage / Vault files (`apps/api/vault/` or configured `StorageProvider` root): archives/copies ID documents, stay photos, and invoice PDFs to `backups/pre-reset-<timestamp>/vault/` and verifies file count & checksums.
   - If any backup or verification step fails, the tool aborts immediately with exit code `1` before touching any data.
4. **Interactive Multi-Factor Confirmation (`--apply`):**
   - Prints a final summary:
     `This deletes N rows in M tables and K files (X MB). This cannot be undone except from the backup at <backup-path>.`
   - Requires the operator to interactively type **all three**:
     1. Exact target database name / JSON filename (e.g. `coastal_view.dev.json` or `coastal_view_db`)
     2. Exact preset name (`keep-setup`, `keep-setup-and-guests`, `full-factory`, or `custom`)
     3. Current IST date (`YYYY-MM-DD`)
   - `full-factory` requires an additional explicit confirmation phrase (`RESET FACTORY DEFAULTS`).
5. **Never Print Secrets:** Passwords, `DATABASE_URL` credentials, `BACKUP_ENCRYPTION_KEY`, `SESSION_SECRET`, 2FA secrets, and FCM tokens are masked/omitted from all logs, dry-run output, and audit entries.

---

## 2. Single Source of Truth Registry (`apps/api/src/db/reset-registry.ts`)

Every JSON `DatabaseState` collection AND every PostgreSQL table in `infra/migrations/*.sql` (excluding `schema_migrations` and `pgboss.*` internal tables handled separately) MUST be classified in one registry file: `apps/api/src/db/reset-registry.ts`.

### Build/Test Guard
A Vitest test (`apps/api/test/reset-registry.test.ts`) introspects:
1. All keys in a fresh `DatabaseState` (from `apps/api/src/db/client.ts`), and
2. All `CREATE TABLE` names in `infra/migrations/*.sql`.
If any table/collection is missing from `RESET_REGISTRY`, **the test fails the build**, preventing silent omissions or accidental wipes.

### Table-by-Table Classification

#### A. `KEEP` in `keep-setup` (Default Preset)

| Category | JSON Collection (`DatabaseState`) | PostgreSQL Table | Notes / Post-Reset State |
| :--- | :--- | :--- | :--- |
| **RBAC & Real Staff** | `roles`, `permissions`, `rolePermissions` | `roles`, `permissions`, `role_permissions` | Preserved unchanged |
| **Staff Accounts** | `users` | `users` | Keep the **8 real staff accounts** (`is_active`, roles, `lead_cook`, passwords, 2FA enrolment & recovery codes); **delete** demo/test users (`demo_*`, `@demo.local`, etc.) |
| **Shifts & Devices** | `staffShifts`, `devices`, `staffPushDevices` | `staff_shifts`, `devices`, `staff_push_devices` | Preserved by default so phones stay registered; optional `--clear-devices` flag to revoke |
| **Property & Rooms** | `floors`, `roomTypes`, `rooms` | `floors`, `room_types`, `rooms` | `rooms` kept, **all room statuses reset** to `available` & clean (`housekeeping_status = 'clean'`) |
| **Rates & Policies** | `taxRates`, `taxCategories`, `accommodationSlabs` | `tax_rates`, `tax_categories`, `accommodation_slabs` | Preserved unchanged (rate plans, GST slabs, cancellation policies in `systemSettings`) |
| **Settings & Templates** | `systemSettings`, `whatsappTemplates`, `inventorySettings` | `system_settings`, `inventory_settings` (+ `app_state_collections`) | Preserved unchanged; **`data_epoch` incremented** by `+1` |
| **Menu & Catalogue** | `menuCategories`, `menuItems`, `menuVariants`, `menuItemOptions`, `menuModifiers`, `menuNotices`, `servicesCatalogue`, `roomItemCatalogue`, `restaurantTables` | `menu_categories`, `menu_items`, `services_catalogue`, `room_item_catalogue`, `restaurant_tables` | `restaurantTables` kept, **reset** to `status = 'free'`, `current_order_id = null` |
| **Inventory Definitions** | `inventoryCategories`, `inventoryItems`, `unitConversions`, `recipes`, `recipeVersions`, `recipeLines`, `suppliers` | `inventory_categories`, `inventory_items`, `unit_conversions`, `recipes`, `recipe_versions`, `recipe_lines`, `suppliers` | Definitions kept; `inventoryItems` cost/on-hand caches reset to `0` |
| **Expense Setup** | `expenseCategories`, `expenseVendors` | `expense_categories`, `expense_vendors` | Preserved unchanged |
| **Staff Live State** | `staffStatuses`, `staffLoads` | `staff_statuses` | Reset every kept staff member to `on_duty = false`, `status = 'OFF_DUTY'`, `current_load = 0` |
| **Waiter Prefs** | `waiterFavouriteItems`, `quickMessages` | `waiter_favourite_items`, `quick_messages` | Preserved unchanged |

#### B. `CLEAR` in `keep-setup` (Default Preset)

| Category | JSON Collection (`DatabaseState`) | PostgreSQL Table | FK / Deletion Order & Notes |
| :--- | :--- | :--- | :--- |
| **Sessions & Auth** | `userSessions`, `loginAttempts` | `user_sessions`, `login_attempts` | Ends all sessions (including owner; 2FA remains enrolled) |
| **Guests & IDs** | `guests`, `bookingGuests`, `bookingIdDocuments` | `guests` | Cleared in `keep-setup`; **KEPT** in `keep-setup-and-guests` |
| **Reservations & Stays** | `onlineBookingRequests`, `bookingStatusHistory`, `preArrivalLinks`, `bookingMessages`, `groupBookings`, `reservations`, `reservationRooms`, `stays`, `stayOccupants`, `stayPriceHistory`, `hourlyExtensions`, `stayExtensions`, `scheduledRoomMoves`, `roomBlocks`, `roomStatusHistory`, `complianceTasks`, `calendarAlerts` | `online_booking_requests`, `group_bookings`, `reservations`, `reservation_rooms`, `stays`, `stay_occupants`, `stay_price_history`, `hourly_extensions`, `stay_extensions`, `scheduled_room_moves`, `room_blocks`, `room_status_history`, `compliance_tasks` | Ordered children-first before `stays`, `reservations`, `guests` |
| **Billing & Finance** | `folioCharges`, `invoices`, `externalPayments`, `idempotencyRecords` | `folio_charges`, `invoices`, `external_payments`, `idempotency_records`, `invoice_sequences` | Uses **dedicated maintenance role** for `invoices`, `external_payments`; resets `invoice_sequences` to `0` |
| **Restaurant & Orders** | `orderItems`, `kots`, `orderStatusHistory`, `orderEdits`, `orderIssues`, `orders`, `tableAssignments`, `tableReservations`, `tips`, `orderDraftKeys`, `waiterCashCollections` | `order_items`, `kots`, `orders`, `table_assignments`, `table_reservations`, `order_edits`, `order_issues`, `tips`, `order_draft_keys`, `waiter_cash_collections` | Ordered children-first; clears all active/past table orders |
| **Guest Portal** | `guestPortalTokens`, `portalServiceRequests` | `guest_portal_tokens`, `portal_service_requests` | Rejects pre-reset portal links cleanly |
| **Housekeeping & Maintenance** | `housekeepingTasks`, `lostAndFoundItems`, `linenRequests` | `housekeeping_tasks` | Cleared |
| **Alarms & Routing** | `alarmDeliveries`, `alarmEvents`, `alarms`, `jobAssignments`, `jobOffers`, `workQueue` | `alarm_events`, `alarms`, `work_queue` | Also drains `pg-boss` queues & schedules |
| **Staff Activity & Logs** | `staffAttendance`, `shiftHandoverNotes`, `emailLogs`, `whatsappLogs`, `whatsappConsents`, `settingHistory` | `staff_attendance`, `shift_handover_notes`, `email_logs` | Cleared |
| **Inventory Activity** | `stockReservations`, `stockCountLines`, `stockCounts`, `purchaseLines`, `supplierPayments`, `purchaseReceipts`, `stockBatches`, `stockLedger`, `wastageRecords`, `inventoryAlerts`, `ingredientPriceHistory` | `stock_reservations`, `stock_count_lines`, `stock_counts`, `purchase_lines`, `supplier_payments`, `purchase_receipts`, `stock_batches`, `stock_ledger`, `wastage_records`, `inventory_alerts` | Uses **dedicated maintenance role** for `stock_ledger`; on-hand stock becomes `0` |
| **Expenses & Prices** | `expenses`, `menuPriceHistory`, `scheduledPriceChanges` | `expenses` | Cleared |
| **Audit Log** | `auditLogs` | `audit_logs` | Uses **dedicated maintenance role**; clears old entries, then writes **one** fresh summary entry (`"Test data reset: ..."`) |

### Presets
1. `keep-setup` *(default)*: Keeps Setup + 8 real staff + devices; clears all test activity above; resets counters, rooms, staff duty state, and inventory on-hand to 0.
2. `keep-setup-and-guests`: Same as `keep-setup`, except `guests`, `bookingGuests`, `bookingIdDocuments`, and guest ID storage files under `vault/stays/` / `vault/guests/` are **kept** (stays, folios, invoices, reservations are still cleared).
3. `full-factory`: Also clears `floors`, `roomTypes`, `rooms`, `taxRates`, `taxCategories`, `accommodationSlabs`, `menu*`, `recipes*`, `inventory*`, `suppliers`, `expenseCategories`, `expenseVendors`, `restaurantTables`, `systemSettings` (except `data_epoch`), `staffShifts`, `devices`, `staffPushDevices`, and non-owner `users` back to installation defaults (retaining only the Owner account and the final reset audit log entry).
4. `custom` (`--config path/to/reset-config.json`): Allows overriding per-table `KEEP`/`CLEAR` decisions (validated against `RESET_REGISTRY` so unknown tables are rejected).

---

## 3. PostgreSQL Append-Only Handling & Maintenance Role

In `infra/migrations/003_append_only_and_constraints.sql` and `infra/postgres/roles_and_privileges.sql`, `coastalview_app` has `REVOKE UPDATE, DELETE, TRUNCATE` on `audit_logs`, `invoices`, `external_payments` (plus triggers blocking row-level modification).

- **Do NOT weaken `coastalview_app`:** `coastalview_app` permissions stay strictly append-only.
- **Dedicated Maintenance Role (`coastalview_reset_maint`):**
  - Created via a separate non-production SQL script (`infra/postgres/reset_maintenance_role.sql`) that is **never** applied in production.
  - Granted `DELETE` on cleared tables + temporary session-level bypass (or owner/maintenance role privilege inside the single transaction) for `invoices`, `external_payments`, `refunds` (if present), `audit_logs`, and `stock_ledger`.
  - Runs the entire PostgreSQL reset inside **one explicit transaction** (`BEGIN; ... COMMIT;`), ordered by foreign-key dependencies, re-checking constraints, resetting `invoice_sequences` and PostgreSQL `SERIAL` sequences (`SETVAL(..., 1, false)`), purging `pgboss.job` / `pgboss.schedule` queues, and inserting the single post-reset `audit_logs` entry before `COMMIT`. Any error executes `ROLLBACK`.

---

## 4. Storage, Counters, Queues & Device/Browser Epoch

1. **StorageProvider Cleanup:**
   - Clears `vault/invoices/` (all test invoice PDFs), `vault/temp/`, `vault/exports/`, and in `keep-setup` / `full-factory` clears `vault/stays/` & `vault/id-documents/` (kept in `keep-setup-and-guests`).
   - All file deletions route through a shared `StorageProvider` abstraction (`local` vault directory now, S3-compatible if configured later).
2. **Counters & Sequences:**
   - Resets `orderSequence = 0` (`KOT-YYYYMMDD-001`), `invoiceSequence = 0` (`CV/YYYY-YY/000001`), booking reference sequence (`BK-YYYYMMDD-0001`), and `invoice_sequences` table rows.
3. **pg-boss & In-Memory State:**
   - Cancels scheduled jobs and clears `pgboss` queues (`routing-*`, `reminders-*`, etc.) when PostgreSQL + `pg-boss` are enabled; clears in-memory `idempotencyRecords` and dispatcher locks.
4. **Devices & Browsers (`dataEpoch`):**
   - Stores an integer `data_epoch` in `systemSettings` (default `1`), incremented on every reset (`+1`).
   - Exposed publicly via `GET /api/v1/app/version` (and `/api/v1/settings/public`) as `dataEpoch`.
   - **Web App & Guest Portal:** On app boot and API `401`/resume, clients compare `localStorage.getItem("coastal_data_epoch")` against `server.dataEpoch`. When it differs, the client clears `localStorage` (drafts, carts, muted alarms, filter prefs), `sessionStorage`, and Cache Storage (`caches.keys()`), stores the new `dataEpoch`, and reloads once.
   - **Android WebView (`ShellActivity.kt`):** Checks `dataEpoch` alongside `versionCode` on startup/resume; if `dataEpoch` changed, runs `webView.clearCache(true)` + clears WebView storage while preserving the native `SharedPreferences` FCM device registration (`PREFS_NAME`) so staff phones stay registered.
   - **Guest Portal Sessions:** Pre-reset `guestPortalTokens` are deleted, and `/api/v1/guest/portal/*` returns a clean `401` with `"Your stay session has ended or been reset. Please request a fresh QR/link from Reception."`

---

## 5. Neon & PostgreSQL Options

When hosting on Neon (or any managed Postgres):
- **Option A — Run this tool in-place on a non-production Neon branch:** Run `npm run db:reset-test-data -- --apply` pointing to your staging/dev branch `DATABASE_URL` with `APP_ENV=staging` and `ALLOW_DATA_RESET=true`.
- **Option B — Create a fresh Neon branch + setup-only export/import *(Recommended before Go-Live)*:**
  1. Export `KEEP` tables only (`scripts/export-setup.ts`, driven by the exact same `RESET_REGISTRY`).
  2. Create a clean Neon branch (or new database), run forward-only migrations (`node scripts/run-migrations.mjs`), and import the setup snapshot (`scripts/import-setup.ts`).
  - **Why Option B is safer:** Production starts on a brand-new, untouched database with zero deleted-row bloat and zero risk of touching a live table.
  - **Mistake recovery:** Neon provides instant Point-in-Time Restore (PITR) within your plan's restore window (`neon branches restore`), in addition to our pre-reset `pg_dump` / encrypted JSON backup + `scripts/restore.js`.

---

## 6. Post-Reset Verification & Test Suite

### Automated Post-Reset Self-Check (runs automatically after `--apply`)
1. Asserts every `CLEAR` table/collection has `0` rows (except `auditLogs` which has exactly `1` reset summary entry).
2. Compares SHA-256 checksums of `KEEP` tables/collections taken before vs. after reset (verifying setup/accounts/menu/settings are untouched).
3. Verifies zero active demo users (`demo_*`), all rooms `available`, all staff `OFF_DUTY` + `AVAILABLE`, inventory on-hand `0`, and next invoice sequence = `1`.
4. Reports a **Post-Reset Checklist** (change any shared test passwords, verify SMTP/WhatsApp provider settings, enter opening inventory stock, confirm first invoice starts at `000001`).

### Test Plan (`apps/api/test/reset-test-data.test.ts` on throwaway copies)
1. **Registry completeness test:** Fails if any `DatabaseState` key or `infra/migrations/*.sql` table is missing from `RESET_REGISTRY`.
2. **Dry-run test:** Seeds rich test data on a throwaway DB + vault dir; runs dry-run; asserts zero rows or files changed.
3. **Preset tests (`keep-setup`, `keep-setup-and-guests`, `full-factory`, `custom`):** Verifies exact `CLEAR` tables are empty, `KEEP` checksums match, counters/rooms/staff/inventory reset, storage files removed, queues cleared, and a **second run is idempotent**.
4. **Safety refusal tests:** Fails closed on `APP_ENV=production`, `NODE_ENV=production`, production-matching DB name/host, missing `ALLOW_DATA_RESET=true`, missing `--apply`, wrong confirmation text, or simulated backup failure; simulated mid-transaction failure rolls back cleanly.
5. **Privilege separation test:** Verifies normal `coastalview_app` role still cannot `DELETE`/`UPDATE` `invoices`, `external_payments`, `audit_logs`, or `stock_ledger`; only `coastalview_reset_maint` can.
6. **End-to-end smoke & auth test:** Verifies all 8 real staff accounts can log in with 2FA, no demo users remain active, rooms are available, menu loads, a test order can be placed and cleared on a second throwaway reset, invoice starts at `000001`, `dataEpoch` increments, and production build (`build-prod.mjs`) excludes the reset command.

---

> **Ready for your `"go"`** to commit current untracked vault test artifacts (if needed), implement the registry + tool + `dataEpoch` client sync + tests, run dry-run on a throwaway copy, and report the exact command for you to run.
