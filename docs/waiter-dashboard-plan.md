# Waiter Dashboard Redesign & Feature Expansion Plan

**Baseline Git Commit:** `4903269` (`origin/master`)  
**Target Route:** `/waiter` (`WaiterPage.tsx`), reusing existing POS/menu, orders/KOTs, routing/job offers, alarm engine, Android push/WebAlarmAudio, tables, folio/billing, Settings, staff status/shifts, audit log, and RBAC permissions.

---

## 0. Server-Enforced Waiter Privacy & Scope Rules

All data minimization and role isolation will be enforced on the **server** (never relying on client filtering alone):
- **Allowed for `waiter`:** own assigned/created orders and job offers, restaurant tables & sections, F&B menu & live sold-out state, room/table numbers, order items, notes, allergy/course/rush flags, KOT status for their own orders, and their own shift stats/tips/notifications.
- **Strictly Blocked / Stripped (`403` or omitted):**
  - **No guest names** anywhere in waiter responses (including occupied rooms list — return `{ roomNumber, floor }` only, removing `leadGuestFirstName`).
  - **No ID/KYC data**, no payment details of other orders, no hotel/financial reports, no other waiters' private metrics/tips, no billing totals of rooms/tables not served by this waiter.
  - **403 enforcement** verified across kitchen, billing/reports, settings, and user management endpoints.
  - Never identify a guest by IP address.

---

## 1. Data & Persistence Layer (`client.ts` + PostgreSQL schema in `pg-store.ts`)

Reuse `orders`, `order_items`, `kots`, `order_status_history`, `restaurant_tables`, `job_offers`, `alarms`, and `staff_statuses`. Add in both JSON store (`apps/api/src/db/client.ts`) and PostgreSQL DDL (`apps/api/src/db/pg-store.ts`):
- `table_assignments`: shift/section & waiter ownership (`id`, `table_number`, `waiter_id`, `section`, `assigned_by`, `assigned_at`)
- `table_reservations`: table holds (`id`, `table_number`, `guest_label`, `reserved_for_time`, `party_size`, `notes`, `status`, `created_by`, `created_at`)
- `order_edits`: audit trail for pre/post-acceptance edits (`id`, `order_id`, `edited_by`, `stage`, `diff_summary`, `reason`, `requires_manager_approval`, `approved_by`, `created_at`)
- `order_issues`: missing/wrong/cold/remake reports (`id`, `order_id`, `reported_by`, `issue_type`, `reason`, `resolution_status`, `resolved_by`, `created_at`)
- `quick_messages`: template-only messages to kitchen/housekeeping (`id`, `sender_id`, `target_role`, `order_id`, `table_or_room`, `template_key`, `message_text`, `created_at`)
- `shift_handover_notes`: end-of-shift notes (`id`, `author_id`, `author_name`, `shift_date`, `tables_on_hold`, `vip_notes`, `pending_issues`, `created_at`)
- `tips`: per-bill waiter tips stored separately from sales (`id`, `order_id`, `table_or_room`, `waiter_id`, `amount_paise`, `created_at`)
- `waiter_favourite_items`: per-waiter favourite & recent menu item tracking
- `order_draft_keys`: idempotency keys (`idempotency_key`, `waiter_id`, `order_id`, `created_at`) so offline retries never duplicate an order
- `waiter_cash_collections`: optional cash-up ledger when `waiter_can_take_payments` is enabled in Settings

---

## 2. Backend API Additions (Reusing Existing Routers)

1. **`/api/v1/waiter` (new dedicated scoped router or extensions on `orders` / `tables` / `routing`):**
   - `GET /api/v1/waiter/home`: returns waiter status/load, `readyOrders` (with pickup wait timer + amber/red thresholds), active `jobOffers` (with expiry countdown), `myActiveOrders` grouped by status + KOT status + ETA, `todaySummary` (no peer rankings), `notifications` (unread count + history), `handoverNotes`, and waiter-scoped Settings flags.
   - `GET /api/v1/waiter/insights`: personal shift summary, orders/hour, avg pickup & delivery times vs team target, rejected/missed jobs with reasons, tips today, and plain-language improvement hints.
   - `GET /api/v1/waiter/occupied-rooms`: returns occupied room numbers & floors **without guest names**.
   - `POST /api/v1/waiter/orders` (or enhanced `POST /api/v1/orders` with `idempotencyKey`, `guestCount`, `seatLabels`, `courseTag`, `isRush`, `allergyConfirmed`, `variantId`, `optionId`): rejects sold-out items (`409 ITEM_SOLD_OUT`), enforces idempotency key deduplication, creates/links KOT with red allergy/rush/course markers.
   - `PATCH /api/v1/waiter/orders/:id/edit`: pre-acceptance (`new`/`pending_approval`) allows free add/remove/edit; post-acceptance creates a supplementary KOT for additions and requires a reason + manager approval above the Settings void/edit threshold for removals.
   - `POST /api/v1/waiter/orders/:id/pickup` & `POST /api/v1/waiter/orders/:id/deliver` (with delivery checklist state for rooms + quiet folio confirmation).
   - `PATCH /api/v1/waiter/orders/:id/items/:itemId/served`: item-by-item served tick for table service.
   - `POST /api/v1/waiter/orders/:id/issue`: "Food missing or wrong" / "Return & remake" (`cold`, `wrong_item`, `delay`), creating alarm + manager notification + `order_issues` record.
   - `POST /api/v1/waiter/orders/:id/request-discount-void`: sends discount/void request with reason to manager (waiter never applies directly).
   - `POST /api/v1/waiter/quick-message`: sends Settings-allowed template message to kitchen or housekeeping, or `CALL MANAGER` / `EMERGENCY` alarm.
   - `POST /api/v1/waiter/handover`: saves shift handover note visible to next waiter & manager.
2. **Tables & Billing Extensions (`/api/v1/tables` & `/api/v1/orders`):**
   - Section metadata, timers (`seatedAt`, `lastOrderAt`), `needs_attention` amber alert threshold, `needs_cleaning` status, table reservations (`POST /api/v1/tables/:tableNumber/reserve`), `POST /api/v1/tables/:tableNumber/move`, `POST /api/v1/tables/merge`, `POST /api/v1/tables/assign` (manager/owner), `POST /api/v1/tables/:tableNumber/request-bill`, `POST /api/v1/orders/:id/split` (by item, by seat, or equally with accurate GST), `POST /api/v1/orders/:id/tip`, and optional Settings-gated `POST /api/v1/waiter/orders/:id/collect-payment`.
3. **Settings Extensions (`/api/v1/settings`):**
   - Table list & sections, section assignments, delivery checklist items, pickup amber/red warning seconds, table idle alert minutes, allowed quick notes & quick messages, `waiter_can_take_payments` (default `false`), tip handling mode, order edit/void manager-approval threshold, and language (`en` / `hi`).

---

## 3. Frontend Redesign (`WaiterPage.tsx` + Modular Components)

Mobile-first at **360px**, responsive on tablet & desktop, light Coastal View theme by default with a **Dark Mode** toggle and **English / Hindi** language support:
- **Bottom Tab Bar (48px+ targets):** `Home`, `Orders`, `Tables`, `Menu`, `More` (Insights, Handover, Notifications, Settings/Theme/Language).
- **1. Home Screen:**
  - **Status Bar:** Waiter name, `Start shift / End shift` toggle, `Available / Busy / Break` pills, load (`"2 of 3 orders"`), connection badge (`Live` / `Reconnecting` / `Offline` + last sync time), and `Alarm Ready` indicator (red warning + one-tap audio/notification fix).
  - **Ready for Pickup (always first):** Large Room/Table number, items, live wait timer (amber then red + `"Food is getting cold"` warning past Settings limit), large `PICKING UP` and `DELIVERED` buttons.
  - **Offers for You:** Countdown timer, order summary, `ACCEPT` / `REJECT` (reason required), single alarm ring per offer, immediate clear on `"Already taken"`.
  - **My Active Orders:** Grouped by status (`Waiting for kitchen`, `Preparing`, `Ready`, `On the way`), progress bar, KOT status, ETA, quick actions.
  - **Today Summary (collapsible):** Orders taken, delivered, avg ready→pickup & pickup→delivery times, shift hours (no peer ranking).
  - **Quick Actions:** `New Order`, `Tables`, `Call Manager`, `Notes`, `Handover`.
- **2. Tables View + Rooms Tab:**
  - Section-grouped table grid (`Indoor`, `Terrace`, etc.) with icon + text + colour for `Free`, `Occupied`, `Order in progress`, `Ready to serve`, `Bill requested`, `Needs cleaning`, and `My Tables` highlight.
  - Live seated & last-order timers with amber alert when idle past Settings limit.
  - Table Action Sheet: view open order, add items, request bill, split bill (by item / seat / equal), record tip, move table, merge tables, mark cleaned, reserve/hold table.
  - Separate `Rooms` tab listing occupied rooms by **room number only** (no guest names).
- **3. Faster Order Taking:**
  - Category chips, instant search, square `V`/`E`/`N` diet badges, greyed sold-out items (`"Back soon"`) updated live, prep times, variant/option bottom sheet, `Recent` / `Favourites` / `Popular today` / `Repeat last order`, quick-note chips, red **ALLERGY** flag with confirm tap, course (`Serve first` / `Serve later`) & **RUSH** flag, guest count & seat labels, sticky uncovered cart bar with Settings tax review, pre/post-accept edit flows, and **Offline Draft Queue** in `localStorage` with `idempotencyKey` (never duplicates, auto-submits or prompts clearly on reconnect).
- **4. Delivery, Service & Communication:**
  - Room delivery checklist from Settings + quiet room-bill confirmation; table item-by-item served ticks; `Food missing or wrong`, `Guest needs something`, `Return & remake` modal, `Call Manager` / `Emergency`, template quick messages to kitchen/housekeeping, shift handover notes, notification centre, and Personal Insights tab.

---

## 4. Verification Plan (Tests & Report)

1. Capture **before screenshots** of `/waiter` at `360px` and `1280px` before editing.
2. **Backend Vitest suites:** Home/ready/offers/alarms, order taking (variants/notes/allergy/rush/course/sold-out), pre/post-accept edits, offline idempotency, tables (status/timers/move/merge/split/tips/bill request), delivery checklist & issues, and **full RBAC matrix** (every waiter endpoint tested across `waiter`, `cook`, `reception`, `housekeeping`, `manager`, `owner`; waiter gets `403` on kitchen/billing/reports/settings/users and never sees guest names or discounts/voids).
3. **Playwright E2E (`360px` & `1280px`):** Take table order with variant + allergy note → edit → kitchen KOT → ready alarm → pickup → deliver → request & split bill; plus offline draft path, accessibility check (`48px` targets, labels, focus, contrast), and throttled slow-network performance check.
4. Deliver **after screenshots**, feature list, decisions needed, and exact test results.

---

**Ready for your `"go"` to commit any pending baseline and start implementation.**
