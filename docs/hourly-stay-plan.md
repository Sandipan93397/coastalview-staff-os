# Hourly Stay (Day-Use) Check-In & Check-Out — Implementation Plan

> **Status:** Awaiting `"go"` before any code or database changes are made.
> **Scope:** Add Hourly Stay (`stay_type = "hourly"`) end-to-end by reusing existing check-in, ID scan/OCR, guest/ID vault, room picker, availability calendar, booking/checkin/checkout services, GST engine, invoice/printing (A4, A5, 80mm), reminder/alarm engine, housekeeping tasks, dashboard, reports, and audit log.

---

## 1. Architecture & Reuse Strategy

The codebase currently uses `CoastalViewDB` (`apps/api/src/db/client.ts`) as the active runtime data store, with PostgreSQL (`infra/docker-compose.yml`, `pg`, `pg-boss`) configured alongside it. To guarantee time-window safety in both environments:
1. **Runtime store (`CoastalViewDB`)**: Add `stay_type`, `expected_check_in_at`, `expected_check_out_at` (UTC ISO timestamps), cleaning buffer awareness, and an atomic in-process room time-window conflict guard (single-threaded JS check-and-insert with rollback on error).
2. **PostgreSQL migration (`infra/migrations/` + `db:migrate`)**: Provide a forward-and-rollback SQL migration adding `tstzrange` columns and a `btree_gist` `EXCLUDE USING gist` constraint on `stays` (and `room_blocks`) so direct SQL or concurrent Postgres transactions cannot insert overlapping room windows.

### Navigation & Access Control
- **Sidebar & Dashboard Tile**: Add **"Hourly Stay"** tile in `apps/web/src/pages/DashboardPage.tsx` and sidebar item in `apps/web/src/layout/AppShell.tsx`, routing to `/hourly-checkin` (or `/checkin?mode=hourly` rendering the shared `CheckInPage` with `stayType="hourly"`).
- **Visibility & RBAC**: Visible and accessible only to `owner`, `manager`, and `reception` (enforced on frontend `ProtectedRoute` in `apps/web/src/App.tsx` and on every backend endpoint via `requireAuth` + `requireRole(["owner", "manager", "reception"])` / `PermissionCode.CHECKIN_PERFORM`). `waiter`, `cook`, and `housekeeping` are blocked (`403`).
- **Feature Toggle**: Controlled by `hourly_stay_enabled` in Settings (default `false` until enabled by owner/manager).

---

## 2. Data Model & Shared Contracts

### `packages/shared/src/index.ts`
Extend existing DTOs and add hourly types:
- `StayType = "overnight" | "hourly"`
- `BillingUnit = "night" | "hour"`
- `PriceMode = "rate_plan" | "manual"`
- Extend `CompleteCheckinPayload` / `CheckinRoomAllocation`:
  - `stayType?: StayType` (default `"overnight"`)
  - `hoursBooked?: number`
  - `minutesBooked?: number`
  - `expectedCheckInAt?: string` (UTC ISO)
  - `expectedCheckOutAt?: string` (UTC ISO)
  - `manualAmountPaise?: number`
  - `priceEntryMode?: "total" | "per_hour"`
  - `perHourRatePaise?: number`
  - `discountType?: "none" | "flat" | "percent"`
  - `discountValue?: number`
  - `gstMode?: "inclusive" | "exclusive"`
  - `priceReason?: string`
  - `overrideConflictReason?: string` (manager only)
- Add `StayPriceHistoryDTO`, `HourlyExtensionDTO`, `HourlyStaySettingsDTO`, `HourlyStayReportDTO`.

### `apps/api/src/db/client.ts` (`CoastalViewDB`)
- **`StayRecord`** additions:
  - `stay_type: "overnight" | "hourly"` (default `"overnight"`)
  - `billing_unit: "night" | "hour"` (default `"night"`)
  - `hours_booked?: number | null`
  - `expected_check_in_at: string` (UTC ISO)
  - `expected_check_out_at: string` (UTC ISO)
  - `actual_check_out_at?: string | null`
  - `price_mode: "rate_plan" | "manual"`
  - `price_set_by?: string | null`
  - `price_reason?: string | null`
  - `gst_mode?: "inclusive" | "exclusive"`
- **New collections**:
  - `stayPriceHistory`: `{ id, stay_id, old_amount_paise, new_amount_paise, changed_by, reason, created_at }`
  - `hourlyExtensions`: `{ id, stay_id, extra_hours, extra_minutes, price_paise, gst_mode, previous_check_out_at, new_check_out_at, created_by, reason, created_at }`
- **Reuse `checkoutReminders`**: Add hourly reminder step names (`hourly_15m_before`, `hourly_end`, `hourly_overdue`, `hourly_escalate_manager`, `hourly_guest_15m_before`) keyed by `(stay_id, step, scheduled_for)` for idempotency.

---

## 3. PostgreSQL Time-Range Migration Plan & Rollback (Show Before Executing)

### Forward Migration (`001_hourly_stay_time_windows.sql`)
1. Enable `btree_gist` extension:
   ```sql
   CREATE EXTENSION IF NOT EXISTS btree_gist;
   ```
2. Add columns to `stays`:
   ```sql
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
   ```
3. Backfill existing `overnight` stays using Settings `standard_checkin_time` (default `12:00` IST) and `standard_checkout_time` (default `09:30` IST), converted to UTC (`AT TIME ZONE 'Asia/Kolkata'`):
   ```sql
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
   ```
4. Enforce `NOT NULL` and add generated/stored `tstzrange` + `EXCLUDE USING gist` on active stays (including cleaning buffer minutes stored in `stay_window` or computed at write time):
   ```sql
   ALTER TABLE stays
     ALTER COLUMN expected_check_in_at SET NOT NULL,
     ALTER COLUMN expected_check_out_at SET NOT NULL,
     ADD COLUMN IF NOT EXISTS stay_window TSTZRANGE
       GENERATED ALWAYS AS (tstzrange(expected_check_in_at, expected_check_out_at, '[)')) STORED;

   ALTER TABLE stays
     ADD CONSTRAINT stays_no_overlapping_room_window
     EXCLUDE USING gist (
       room_id WITH =,
       stay_window WITH &&
     )
     WHERE (status = 'active');
   ```
   *(Note: Cleaning buffer is added into the effective conflict check window `[expected_check_in_at, expected_check_out_at + cleaning_buffer_minutes)` in the booking/check-in service and optionally stored in an `effective_window` column if buffer-inclusive DB enforcement is desired.)*
5. Create `stay_price_history` and `hourly_extensions` tables with foreign keys to `stays(id)`.

### Rollback Migration (`001_hourly_stay_time_windows_rollback.sql`)
```sql
DROP TABLE IF EXISTS hourly_extensions;
DROP TABLE IF EXISTS stay_price_history;
ALTER TABLE stays DROP CONSTRAINT IF EXISTS stays_no_overlapping_room_window;
ALTER TABLE stays DROP COLUMN IF EXISTS stay_window;
ALTER TABLE stays
  DROP COLUMN IF EXISTS stay_type,
  DROP COLUMN IF EXISTS billing_unit,
  DROP COLUMN IF EXISTS hours_booked,
  DROP COLUMN IF EXISTS expected_check_in_at,
  DROP COLUMN IF EXISTS expected_check_out_at,
  DROP COLUMN IF EXISTS actual_check_out_at,
  DROP COLUMN IF EXISTS price_mode,
  DROP COLUMN IF EXISTS price_set_by,
  DROP COLUMN IF EXISTS price_reason;
```
*(In `CoastalViewDB`, a deterministic backfill helper `migrateStaysToTimeWindows()` will populate `stay_type`, `billing_unit`, `expected_check_in_at`, `expected_check_out_at` on load without breaking existing overnight data or tests.)*

---

## 4. Check-In Form & Shared Components (`apps/web/src/pages/CheckInPage.tsx`)

Reuse `CheckInPage.tsx` with prop/mode `stayType: "overnight" | "hourly"`:
- **Unchanged (shared 100%)**:
  - 4-step checklist (`1. Scan ID`, `2. Verify details`, `3. Advance entered`, `4. Complete`).
  - `CameraScanner` (PC & phone auto-open, auto-crop, OCR, name/DOB/ID extraction), returning-guest detection, `Under18Modal` (under-18 alert, minors never lead guest), foreign guest passport/visa + Form C compliance task, consent capture, encrypted masked ID numbers, ID vault, and guest register entry.
  - Guests table with per-guest scan button, lead guest name/mobile/email (bill customer).
  - Advance payment (Cash, UPI, Card, Full button) -> payment ledger.
  - Final buttons: **"Save Check-in"** (`save_later`) and **"Check-in & Bill Now"** (`bill_now`).
- **Hourly-mode differences**:
  - **Visual Room Picker (`RoomPickerModal.tsx`)**: Filter rooms using time-window availability (`GET /api/v1/checkin/check-availability?stayType=hourly&startAt=...&endAt=...`). Only rooms that are `clean` + free for the entire `[start, end + cleaningBuffer)` window are selectable. Occupied, dirty, maintenance, blocked, or pending-checkout overnight rooms are disabled with clear status badges.
  - **Duration & Time Controls**:
    - Quick duration buttons from Settings (default `3, 6, 9, 12` hours) + custom hours (and optional minutes if enabled in Settings), clamped to `[minHours, maxHours]` (default `1` to `12` hours).
    - Check-in time defaults to `now` (IST) and can be set to a later time today; changing hours updates expected check-out clock time (e.g., `14:00 to 17:00`) and vice-versa.
  - **Manual Pricing**:
    - Never auto-populated from rate plan, rate calendar, or room tariff; changing room does not alter the typed price.
    - Toggle between **Total package price** and **Per-hour rate** (showing both).
    - Optional discount (`%` or `₹`), GST mode (`inclusive` / `exclusive`), applicable tax rate badge next to the amount, and live final total.
    - Suggested price hint from Settings under the field (e.g., `"Suggested for 3 hours: ₹800"`).
    - Threshold warnings: below Settings minimum or above Settings maximum requires a `priceReason`; `₹0` / free stay requires `manager` or `owner` role + reason.
    - Reception & managers can edit price before check-in; post-check-in price edits require `manager`/`owner` + reason and write to `stayPriceHistory` + `auditLog`.

---

## 5. Time-Window Availability, Conflicts & Calendar

- **Window Conflict Engine (`db.checkRoomTimeWindowAvailability`)**:
  - Evaluates `[startUtc, endUtc + cleaningBufferMinutes)` against:
    1. Active `stays` (both `hourly` and `overnight` converted to UTC windows).
    2. Confirmed/held `reservations` & `onlineBookingRequests` (including next confirmed overnight arrival due today).
    3. `roomBlocks` (maintenance/blocked).
    4. Room status (`dirty`, `occupied`, `maintenance` blocked for hourly check-in).
  - If an hourly stay + cleaning buffer overlaps a later confirmed booking, returns exact clash details and `latestPossibleCheckOutAt`. Only `manager`/`owner` can override with `overrideConflictReason`, creating an alert and audit entry.
  - Concurrency: `completeCheckin` performs an atomic check-and-commit so two receptionists picking the same room simultaneously produce exactly one winner and one `409 Conflict`.
- **Availability Calendar (`calendar.router.ts` & `CalendarPage.tsx`)**:
  - Tape chart renders hourly stays as short horizontal bars on the day with clock icon, clock times (e.g., `14:00–17:00`), and guest/hourly label.
  - Month view counts hourly stays in daily occupancy metrics.

---

## 6. During the Stay (Floor View, Extend, Convert, POS)

- **Floor View (`DashboardPage.tsx` / `FloorsPage.tsx`)**:
  - Occupied hourly rooms display a clock badge + time remaining text:
    - **Green**: > 15 min remaining
    - **Amber**: ≤ 15 min remaining
    - **Red**: Overdue
  - Clicking an occupied hourly room opens the room panel with **Extend Hours**, **Convert to Overnight**, and **Check-out**.
- **Extend Hours (`POST /api/v1/checkout/stay/:stayId/extend-hourly`)**:
  - Staff chooses extra hours and types the extra price manually (Settings hint shown).
  - Re-checks time window + cleaning buffer against later bookings; if clashed, offers stopping at `latestPossibleCheckOutAt` or changing room.
  - Updates `expected_check_out_at`, records `hourlyExtensions`, adds charge to folio, reschedules reminders, and audit-logs.
- **Convert to Overnight (`POST /api/v1/checkout/stay/:stayId/convert-to-overnight`)**:
  - Converts `stay_type` to `"overnight"`, sets `check_out_date`, preserves guests/IDs/consent, prompts for overnight price (manual or rate plan), credits all prior payments, reschedules reminders to overnight schedule, and audit-logs.
- **POS / Room Service**: Existing `POSModal` and `orders.router.ts` attach orders to `stay_id` unchanged.

---

## 7. Reminders, Alarms & Housekeeping

- **Reuse `CheckoutReminderEngine` (`apps/api/src/modules/reminders/checkout-reminders.service.ts`)**:
  - **Staff alerts** (times configurable in Settings):
    1. `hourly_15m_before`: 15 min before end -> Reception (normal priority).
    2. `hourly_end`: At expected check-out time -> Reception.
    3. `hourly_overdue`: After grace period (default 10 min) -> Reception with actions (`Call room`, `Extend`, `Check out`, `Snooze 15m`).
    4. `hourly_escalate_manager`: After 30 min overdue -> Escalate to Manager/Owner; higher priority if another guest is due for the room.
  - **Guest message (optional, default OFF)**:
    - `hourly_guest_15m_before`: 15 min before end via WhatsApp or Email (if contact exists) using editable English & Hindi templates and the existing secure `"Request more time"` link (`RequestExtensionPage.tsx`) for reception confirmation.
  - **Idempotency & Recovery**: Keyed by `(stay_id, step, scheduled_for)`; rescheduled on extension/conversion; cancelled on check-out/cancellation; startup recovery sends missed alerts without duplicates.
- **Housekeeping**: Check-out creates the standard cleaning task + alarm, marked `PRIORITY` when another booking is due soon.

---

## 8. Check-Out, GST, Invoices (A4, A5, 80mm) & Email

- **Check-Out (`CheckOutModal.tsx` & `checkout.router.ts`)**:
  - Displays hours booked, check-in/check-out clock times, extensions, restaurant/service items, advance paid, and balance.
  - **Early check-out**: Follows Settings policy (default: no refund of unused hours; manager may adjust with reason).
  - **Overtime beyond grace**: Manual overtime charge at check-out (with Settings per-hour hint), or auto-add next hour block if Settings enable auto-convert.
- **GST Engine (`packages/shared/src/tax/gst-engine.ts`)**:
  - Add tax category `hourly_stay` (`"Hourly stay / day use"`, placeholder SAC `"996311"` — marked `CONFIRM WITH CA`).
  - Slab rate evaluated on the **amount charged** for that stay as an explicit configurable rule (marked `TODO: CONFIRM WITH CA: slab basis for hourly stays`).
  - Invoice snapshot persists exact rate, SAC, and GSTIN used.
- **Invoice & Printing (`invoice-mapper.ts`, `template-a4.ts`, `template-a5.ts`, `template-80mm.ts`)**:
  - Line description: `"Hourly Stay – Room 104 – 3 hours (14:00 to 17:00, 30.11.2026)"`.
  - Shows check-in and check-out **times** on A4, A5, and 80mm, gap-free FY invoice series, amount in words, and bill customer.
  - Auto-emailed on checkout when guest email exists via existing email service.

---

## 9. Settings (`Settings > Hourly Stay`)

Add `"Hourly Stay"` tab in `SettingsPage.tsx` (Owner & Manager edit; Reception view-only):
- Enable/disable hourly stays (default `false`)
- Quick duration buttons (default `[3, 6, 9, 12]`), min/max hours (default `1`–`12`), allow minutes toggle
- Suggested price per duration (guidance) + live preview table
- Min/max price thresholds for warnings, free-stay rule (manager + reason)
- Cleaning buffer minutes (default `30`), overtime grace minutes (default `10`), overtime per-hour hint
- Early check-out policy, overtime auto-convert toggle
- Staff reminder timings & guest reminder toggle + EN/HI templates
- Tax category & SAC mapping + compliance note (`TODO: CONFIRM WITH LAWYER / local police rules for hourly or day-use stays`)

---

## 10. Reports & Dashboard Metrics

- **Dashboard Overview**: Add **"Hourly stays now"** and **"Hourly revenue today"** cards.
- **Hourly Stay Report (`reports.router.ts` & `ReportsPage.tsx`)**:
  - Metrics: total hourly stays, hours sold, revenue by day & by room, average price/hour, extensions count, overdue count, conversions to overnight.
  - **CSV and PDF export**.
  - Update ordinary occupancy report to state how hourly stays are counted (both **rooms** and **room-hours**), reconciling with invoices and payments.

---

## 11. Verification & Test Plan (Write as You Go)

1. **Shared Check-In & Compliance**: Parameterize existing check-in tests with `stayType: "hourly"` (ID scan/OCR, under-18 block, foreign guest Form C).
2. **Manual Pricing & Permissions**: Verify price is never pulled from rate plan, room change preserves price, min/max warnings require reason, `₹0` requires manager, and `waiter`/`cook`/`housekeeping` are rejected (`403`) on all hourly endpoints.
3. **Duration & Time Windows**: Quick buttons & custom hours bidirectional sync, min/max bounds, later start time today.
4. **Conflict & Concurrency**: Overlapping hourly stays, hourly over overnight, hourly into upcoming booking + cleaning buffer, manager override, parallel check-in race (exactly 1 winner), and SQL exclusion constraint test + rollback test.
5. **Extensions & Conversions**: Availability re-check, manual price, folio & reminder updates, overnight conversion crediting prior payment.
6. **Reminders (Fake Timers, IST)**: 15m before, end, overdue, manager escalation, no firing after check-out, extension rescheduling, restart recovery without duplicates.
7. **Invoices & Reports**: A4/A5/80mm content with clock times, GST slabs, gap-free numbering, email delivery, dashboard badges/colours, calendar bars, and report-to-invoice reconciliation.
8. **Playwright E2E (Desktop & Phone)**: Scan ID -> type price -> check in 3h -> receive end reminder -> extend 1h with new price -> check out -> inspect invoice & capture screenshots.

---

## 12. Items to Confirm (`CONFIRM` List)

1. **CONFIRM WITH CA**: SAC code for `"Hourly stay / day use"` (placeholder `996311`).
2. **CONFIRM WITH CA**: GST accommodation slab basis for hourly stays (evaluating slab on amount charged vs. declared room tariff).
3. **CONFIRM WITH LAWYER**: Local police / Sarai Act / state register rules for hourly or day-use stays (same guest ID, consent, and Form C rules applied by default).
