# Kitchen Display & Alarm Fix Plan

> **Status:** Approved ("go") with owner decisions & constraints A–F applied. Baseline committed to git before edits.
> **Scope:** Fix the Cook Kitchen Display (orders not showing / load vs board mismatch) and stop unnecessary alarms. Reuse existing routing (`routing.service.ts`), alarm engine (`alarms.router.ts`, `AlarmContext.tsx`), Android app (`apps/staff-android`), waiter/housekeeping screens, Settings, and audit log (`audit.service.ts`). Keep existing SSE for live updates (do not switch to Socket.IO).

---

## 1. Proven Root Causes (Read-Only Evidence)

Inspection of the codebase and current database (`apps/api/coastal_view.dev.json`, `apps/api/coastal_view.json`, and `coastal_view.json`) proves **multiple compounding causes**—not a single bug:

### Primary Cause — `db.createOrder` never creates a `KotRecord` (`(b)` & `(d)`)
1. In [`apps/api/src/modules/orders/orders.router.ts`](apps/api/src/modules/orders/orders.router.ts#L117-L165), `POST /api/v1/orders` calls:
   ```ts
   const { order, items, kot, isAppended } = db.createOrder(payload, req.user?.id, "waiter") as any;
   ```
   and then dispatches the routing job with:
   ```ts
   subjectType: "kot",
   subjectId: kot?.id || order.id,
   ```
2. However, [`db.createOrder`](apps/api/src/db/client.ts#L2841-L2958) **only** pushes to `this.data.orders` and `this.data.orderItems` and returns `{ order, items }` — it **never creates a `KotRecord` in `this.data.kots`** (only `acceptOrderByWaiter` for guest portal orders creates a `KotRecord`). The `as any` cast hid this TypeScript mismatch.
3. **Live DB Proof (`apps/api/coastal_view.dev.json`):**
   - `db.kots`: **`0` records (`[]`)**.
   - `db.orders`: **`4` placed orders** from `2026-12-01T07:42:24Z` to `07:47:48Z` (`13:12`–`13:17` IST) for Room 102 (`ord_39ff2656...`, `ord_2368d3a5...`, `ord_129b436d...`, `ord_c11c951b...`), with **9 items** in `db.orderItems`.
   - `db.workQueue`: **`4` `kitchen_ticket` jobs** with `subject_type: "kot"` and `subject_id: "ord_..."` (an Order ID, not a KOT ID).
   - `db.jobAssignments`: **`1` active assignment** (`asgn_3381e441-6443-4a1b-b30b-7d1b03296793`) for `usr_cook` (`Chef Suresh Das`), accepted at `07:45:39.555Z` (`13:15:39` IST).
   - `db.staffLoads`: `usr_cook` has `current_load: 1, capacity: 4, active_job_count: 1`.
   - **Result on phone:** `StaffStatusBar` calls `GET /api/v1/routing/my-status` and renders **"Load: 1 / 4 (1 active)"**, while `CookKDSPage` calls `GET /api/v1/kitchen/kots`, which reads `db.getKots()` (`[]`) and renders **"1. NEW INCOMING (0)"** and **"2. PREPARING (0)"**.

### Secondary Causes Found in Code & Data
- **(a) Offered jobs vs accepted tickets:** `GET /api/v1/kitchen/kots` returns all KOTs in `["new", "preparing", "ready"]` without routing/offer context. `CookKDSPage` does not show `INCOMING FOR YOU (offered to me)` in the board; offers only appear in the separate white `StaffStatusBar` above the header, and once accepted in `StaffStatusBar`, the offer disappears from `activeOffers` while the missing KOT never appears in `PREPARING`.
- **(b) Different queries & status lists:** Load counts `db.data.jobAssignments` (`status === "active"`) while the board queries `db.getKots()` (`status in ["new", "preparing", "ready"]`).
- **(c) UTC vs IST date boundary:** [`db.createOrder`](apps/api/src/db/client.ts#L2868) and `acceptOrderByWaiter` generate `KOT-YYYYMMDD-...` using `new Date().toISOString().split("T")[0]` (UTC), which is yesterday's date between `00:00` and `05:30` IST.
- **(e) Live connection & WebView caching:** The app uses **SSE** (`/api/v1/alarms/stream`), not Socket.IO; `CookKDSPage` polls `/api/v1/kitchen/kots` every 3s without connection status, without resync on SSE reconnect / app resume, and without `no-cache` headers on the app shell.
- **(f) Orphan records:** `coastal_view.dev.json` has `3` `queued` `workQueue` jobs (`ord_39ff2656`, `ord_129b436d`, `ord_c11c951b`) and `1` `active` `jobAssignment` (`asgn_3381e441`) with no corresponding `KotRecord`, plus `10` alarm records (`4` `active` alarms in `apps/api/coastal_view.json` from `03:08Z`/`04:50Z`).
- **(h) Unnecessary alarms (multiple causes):**
  1. [`AlarmContext.tsx`](apps/web/src/context/AlarmContext.tsx#L113-L133) broadcasts/accepts `alarm_created` if `["owner", "manager"].includes(userRole) || payload.alarm.targetRoles.includes(userRole)` — ignoring `targetUserIds` / `offeredToUserId`, so **every cook and every manager/owner** rings immediately.
  2. [`CookKDSPage.tsx`](apps/web/src/pages/CookKDSPage.tsx#L71-L78) runs its own `WebAlarmAudio.startAlarm(true)` loop whenever `kots.some(k => k.status === "new") && isOnDuty`, ignoring whether the ticket is offered to this cook or whether the cook is `BUSY` / `ON_BREAK`.
  3. [`alarms.router.ts`](apps/api/src/modules/alarms/alarms.router.ts#L103-L156) `GET /alarms/active` checks `shift.on_duty`, **not** `staffStatus.status` (`BUSY` / `ON_BREAK`), **not** `placed_by === user.id`, and lets `owner`/`manager` see all active alarms unconditionally.
  4. [`CoastalFirebaseMessagingService.kt`](apps/staff-android/app/src/main/java/com/coastalview/staff/CoastalFirebaseMessagingService.kt#L146-L160) starts `AlarmService` immediately on FCM `kind == "alarm"` without checking `GET /api/v1/alarms/active` or TTL/collapse keys, so stale or already-claimed pushes still ring.
  5. [`ShellActivity.kt`](apps/staff-android/app/src/main/java/com/coastalview/staff/ShellActivity.kt#L69) renders `btnTestAlarmFloating` floating over the screen.

---

## 2. Implementation Plan

### Step 1: `/dev/kitchen-diagnostics` (Read-Only Diagnostic Endpoint & Page)
- **Backend:** `GET /api/v1/dev/kitchen-diagnostics?cookId=...` gated by `NODE_ENV !== "production"` (or `ENABLE_DEV_DIAGNOSTICS=true`) and `requireAuth, requireRole(["owner", "manager"])`.
- **Returns side-by-side for the chosen cook:**
  - All `orders` (F&B) and `kots` with status, `accepted_by`, station, `created_at` (UTC & IST `+05:30`), item count.
  - All `workQueue` (`kitchen_ticket`), `jobOffers`, `jobAssignments`, and `alarms` / `alarmDeliveries` linked to each order/KOT.
  - Exact output of the **board query** vs **load query** (`staffLoads` & `jobAssignments`) and computed **mismatch diff** (e.g. active assignments missing a KOT, queued jobs without KOTs, orphan offers).
- **Frontend:** `/dev/kitchen-diagnostics` route in `App.tsx` (owner/manager only, dev-only) with cook selector, side-by-side tables, and JSON export.

### Step 2: One Source of Truth & Reconciliation
1. **Always create a `KotRecord` on order creation:**
   - Update `db.createOrder` in `apps/api/src/db/client.ts` to create and persist a `KotRecord` (with IST-formatted `KOT-YYYYMMDD-NNN` sequence) and return `{ order, items, kot }`.
   - Ensure `orders.router.ts` passes `kot.id` as `subjectId` and `kotId` in `metadata`.
   - Backfill helper for any existing `placed`/`confirmed` F&B orders that lack a `KotRecord`.
2. **Single server function `getCookBoardState(cookId, db)`:**
   - Single source of truth used by `GET /api/v1/kitchen/board` (and `/kots`), `GET /api/v1/routing/my-status` (load & offers), and the alarm decision engine.
   - Derives `load` directly from the cook's active `preparing` tickets / `jobAssignments` backed by real open KOTs. If an active assignment has no matching KOT, surface it explicitly as an **"Unknown job"** in the load breakdown and flag a mismatch.
   - Returns 4 groups (never hiding an open ticket):
     1. `INCOMING FOR YOU` (offered to me): highlighted card, offer expiry countdown, `ROOM`/`TABLE`, waiter name, source, all items (qty, modifiers, notes), wait time, `ACCEPT & START` and `REJECT` (reason required: `out_of_stock` with item picker to mark sold out, `too_busy`, `other`).
     2. `PREPARING (mine)`: accepted by me, live timer, per-item tick boxes, `MARK READY`.
     3. `READY (waiting for pickup)`: ready KOTs with waiter name.
     4. `ALL KITCHEN`: read-only view of other cooks' tickets with `Take over`, plus a `Mine / All` filter switch.
   - **Never-empty-items guard:** If a KOT has `0` items, render an explicit error card ("Order has no items — manager alerted") and raise a manager notification.
3. **Tappable Status Card & Reconciliation:**
   - Status card reads `Load X of Y` and opens a modal/drawer listing the exact tickets making up the load (or `Unknown job` if mismatched).
   - **Auto-reconciliation job** (every 60s + on app start + when cook taps `Available` or starts shift): recomputes `staffLoads` from real active tickets, releases orphan offers/assignments (cancelled, deleted, test, or older than configurable threshold), re-dispatches valid open jobs, and sends a normal notification to manager `"Kitchen load mismatch fixed"` with details.
4. **Live Updates & Cache Control:**
   - Small connection badge (`Live`, `Reconnecting`, `Offline`) with last-updated timestamp, pull-to-refresh, full resync on SSE reconnect, `visibilitychange`/app resume, and 30s safety-net poll.
   - Empty state `"No orders waiting"` shown **only** when the server query is truly empty AND connection is `Live`.
   - Send `Cache-Control: no-store, no-cache, must-revalidate` on `index.html` / API responses and configure Android `WebView` (`LOAD_NO_CACHE` / bundle version query or check) so updates are never stale.

### Step 3: Screen Fixes (360px Mobile-First, Dark Theme)
- **All-Dark Kitchen Screen:** Update `StaffStatusBar` to support a `dark` variant (`bg-gray-900 border-gray-800 text-white`) used on `CookKDSPage`—no white card.
- **Compact Header:** Single-line `"Kitchen"` title with cook's name beneath, duty switch + sound toggle in one non-wrapping row (`flex-nowrap`), zero horizontal overflow at `360px`.
- **Move "Test Alarm" to Settings > Alarms:** Remove `btnTestAlarmFloating` from `ShellActivity.kt` (and its layout XML) so nothing floats over orders. Add a local-only Test Alarm button in `SettingsPage.tsx` > Alarms.
- **Touch Targets & Readability:** Minimum `48px` (`min-h-[48px]`) buttons for `Accept`, `Reject`, `Ready`; large typography for `ROOM`/`TABLE` and item lines; timer colour (`green`, `amber`, `red`) always paired with text label (e.g. `On time`, `Warning`, `Late`); `"Timer turns Red > Xm"` reads dynamically from Settings.

### Step 4: Server-Enforced Alarm Rules & Stops for Unnecessary Alarms
1. **Single Server Decision Function `shouldRingAlarmForUser(alarm, userId, context, db)`** (with unit tests):
   All 7 conditions must be true:
   1. A real open job exists (not deleted, cancelled, finished, or test).
   2. Recipient is the person **currently offered** the job or the **current fallback** target.
   3. Recipient is `on_duty`, `AVAILABLE`, reachable, and not `ON_BREAK` / `BUSY`.
   4. Job is still in a state requiring **their** action.
   5. Alarm was **not** raised by the recipient's own action (`placed_by !== userId`).
   6. Priority is `critical` or `urgent` (non-urgent uses silent/chime per priority map).
   7. No identical alarm (`idempotencyKey = jobId + step + recipientId`) is already ringing or was handled.
2. **Send-Time & Device-Time Verification:**
   - Re-check job state immediately before sending FCM push; attach short `ttl` and `collapseKey` (`job_<jobId>`).
   - On Android (`CoastalFirebaseMessagingService.kt`), before starting `AlarmService`, verify `GET /api/v1/alarms/active` (or `/alarms/:id/verify`) so stale pushes never ring.
3. **Idempotency & Auto-Cancel:**
   - Deduplicate by `jobId + step + recipientId` across retries, restarts, reconnects, and webhooks.
   - Auto-cancel on **every** state change (accepted, cancelled, edited, expired, held, handled by another, recipient goes off-duty/busy, delivered) via SSE + FCM `kind: "cancel"`, stopping sound and dismissing notification within seconds.
4. **Priority Map, Max Ring Duration, "Seen", Burst Control, Quiet Hours & Local Test:**
   - Remove the hardcoded `WebAlarmAudio.startAlarm` loop in `CookKDSPage.tsx`; let `AlarmContext` (driven by server-filtered alarms) be the single audio controller.
   - Priority map from Settings: `CRITICAL` rings until claimed or max duration (default `2 min`, then becomes silent persistent notification + escalates to next level); `URGENT` rings short repeating tone for limited time; `NORMAL` plays one short chime; `INFO` is silent.
   - Add **"Seen"** button: silences ring locally/on server for a configurable snooze/reminder interval while keeping the job open.
   - **Burst control:** multiple alarms within `30s` ring once with count (`"3 new orders"`); per-person ring start cooldown (default `10s`).
   - **Escalation:** routes to the **next** person/level, not everyone at once (unless Settings say otherwise).
   - **Quiet hours:** apply to non-critical alarms; `emergency` always gets through.
   - **Test Alarm:** strictly local to the phone, clearly labelled `TEST`, distinct tone, never writes to server DB, never reaches others, never counted in load or reports.

### Step 5: Alarm Log Screen & Data Clean-Up
- **Alarm Log (Owner & Manager):** New tab/page showing every alarm with rule/reason it rang, recipient, job state at ring time, ring duration, outcome (`accepted`, `rejected`, `seen`, `cancelled`, `timed_out`), daily & per-type counts, and a **"Top Causes"** summary.
- **Unnecessary Alarm Flagging:** Automatically flags alarms cancelled within `5s`, rung with no action by anyone, duplicates, rung for `BUSY`/`OFF_DUTY` staff, test alarms, or alarms whose job no longer existed.
- **Guarded Cleanup Script (`scripts/cleanup-kitchen-alarms.ts`):**
  - `--dry-run` (default): lists stale test jobs, orphan `workQueue` items without KOTs, orphan `jobOffers`/`jobAssignments`, and stale/test alarms in `coastal_view.dev.json` & `coastal_view.json`.
  - `--apply` (with audit log entry & backup): applies cleanup only after your confirmation.

### Step 6: Verification & Testing Plan
- **Unit & Integration Tests (Vitest with fake timers `vi.useFakeTimers()`):** Cover all **18 situations** listed in your requirements (new ticket, accept, reject/timeout/busy fallback, both cooks busy, end shift with open tickets, offline/killed app resync, 2 devices same cook, cancel/edit/hold while ringing, duplicate push/retry/restart, load = board + orphan reconciliation, midnight IST boundary, out-of-stock item alert, local-only test alarm, burst control, locked screen rules, WebView no-cache headers, waiter own-order silence, RBAC isolation).
- **Playwright E2E Test (360px viewport):** Verify `CookKDSPage` at `360px` width — ticket appears with all items, `Accept` works, status card load matches board count, and `document.documentElement.scrollWidth <= 360`.
- **Manual Real-Phone Test Checklist:** For starred items (`#1`, `#6`, `#15`).

---

## 3. Decisions Needed From You (Defaults Proposed)

Please confirm or adjust these configurable defaults when you reply **"go"**:
1. **Max ring duration before silent persistent + escalate:** `120 seconds` (2 minutes).
2. **Urgent alarm ring duration:** `30 seconds` (short repeating tone).
3. **"Seen" reminder interval:** `60 seconds` (re-reminds if still unclaimed).
4. **Burst control window & per-person cooldown:** `30 seconds` burst window / `10 seconds` minimum gap between ring starts.
5. **Quiet hours:** Currently `ownerQuietHours` exists in `routing.settings.ts` — should quiet hours also apply to off-shift/non-critical manager alerts (e.g. `23:00–07:00 IST`), with `emergency` always bypassing?
6. **Orphan offer/assignment auto-release age:** `30 minutes` for stuck offers, `120 minutes` for unclosed test/orphan jobs.
7. **Kitchen red timer threshold:** `20 minutes` (with amber at `10 minutes`), editable in Settings.
