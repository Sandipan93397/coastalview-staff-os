# Ring-All-Together Alarm Dispatch Plan (`docs/ring-together-plan.md`)

**Baseline commit:** `8de5d24`

## Goal
Replace the single-recipient *"one at a time"* dispatch rule with **Ring Everyone Together** (new default for `housekeeping`, `waiter`, and `cook` jobs), where **first accept wins atomically**, everyone else's ring stops within ~2 seconds, and the others receive a silent **"Taken by \<name\>"** notice—while reusing the existing routing engine, atomic claim, alarm anti-noise rules, Android alarm app, web alarm station, Staff Monitor, audit log, and tests.

---

## 1. Settings & Shared Types (`packages/shared/src/index.ts`, `apps/api/src/modules/routing/routing.settings.ts`)
Extend `RoutingSettingsDTO` and `DEFAULT_ROUTING_SETTINGS`:
- `dispatchModeByRole`:
  - `housekeeping: "ring_together" | "one_at_a_time"` (default `"ring_together"`)
  - `waiter: "ring_together" | "one_at_a_time"` (default `"ring_together"`)
  - `cook: "ring_together" | "one_at_a_time"` (default `"ring_together"`)
  - *(Keep backward compatibility with `housekeepingDispatchMode`.)*
- `dispatchModeByJobType` (optional per-job-type override for `housekeeping_clean`, `housekeeping_delivery`, `housekeeping_service`, `guest_order_waiter`, `ready_for_pickup`, `kitchen_ticket`).
- `busyStaffBehavior`: `"silent_notification" | "ring" | "nothing"` (default `"silent_notification"`).
- `pickupDispatchRule`: `"everyone_at_once" | "owner_first"` (default `"everyone_at_once"`; when `"owner_first"`, uses `offerTimeoutsSec.pickupOwner`).
- `staggerFewerJobsSec`: `number` (default `0` = off; when enabled in Settings, `5` seconds head-start for the colleague with fewer accepted jobs today).
- Manager/owner approval & emergency flows keep their existing escalation rules.

---

## 2. Routing Dispatch Engine (`apps/api/src/modules/routing/routing.service.ts`)
1. **Ring-Together Dispatch (`dispatchJobLocked`):**
   - For `housekeeping`, `waiter`, and `cook` jobs when configured mode is `"ring_together"`:
     - **Eligible to RING:** `is_active !== false`, `on_duty === true`, `status === "AVAILABLE"`, `!isStaffUnreachable(...)`, not `ON_BREAK`, `current_load < capacity`, and not in `excluded` (`rejected` / `expired` / `accepted` for this `job.id`).
     - **BUSY or at-capacity on-duty staff:** handled by `busyStaffBehavior`:
       - `"silent_notification"` (default): create a silent offer/notification record (`deliveryMode: "silent"`) so it appears in their list without ringing their phone.
       - `"ring"`: include in ringing recipients.
       - `"nothing"`: skip offering.
     - **Off-duty, on break, or unreachable:** not offered; nothing rings.
     - **Single eligible person:** rings only that person.
     - **Zero eligible people:** remains `queued` with `waitReason` and alerts Manager/Owner on existing schedule (`queueAlertManagerSec` / `queueEscalateOwnerSec`).
     - **Idempotency:** per-recipient key `${job.id}:${job.current_step}:${userId}` guarantees at most one alarm per person per job step; same person on 2 devices rings both.
     - **Also Alerted metadata:** store `alsoAlertedNames` on the offer/alarm payload so the full-screen alarm shows `"Also alerted: Souvik"`.
     - **Stagger option (`staggerFewerJobsSec > 0`):** if enabled, delay the higher-today-count colleague's offer/ring by 5s (using existing `tickDispatcher` / scheduled re-check) while still ringing immediately for the lower-count colleague.
     - **Pickup (`ready_for_pickup`):** if `pickupDispatchRule === "everyone_at_once"`, ring owning waiter + other eligible waiters together, marking the owner's offer/card `"Your order"`; if `"owner_first"`, offer to owner for `pickupOwner` sec first, then ring everyone.
     - **Legacy `"one_at_a_time"` mode:** preserved intact (including `preferLeadCookOnEqualLoad`) when switched in Settings.

2. **First Accept Wins (Atomic Claim in `acceptOffer`):**
   - Inside `withRoleLock(job.target_role, ...)`:
     - First caller transitions `offer.status = "accepted"`, `job.status = "assigned"`, creates `JobAssignmentRecord`, increments load **only at acceptance**, and records `timeToAcceptMs` (`nowMs - offered_at`).
     - All sibling `"offered"` offers on `job.id` transition to `status: "cancelled"` with `cancelReason: "taken_by_other"`, `takenByUserId`, `takenByName`.
     - Immediately emits `alarm_silenced` + `sendCancelAlarmPush(other.alarm_id, userName, [other.user_id])` to stop ringing on every other device within ~2 seconds and remove their lock-screen alarm notification.
     - Late `acceptOffer` returns `{ success: false, error: "Already taken by <name>" }` without mutating state or load.
     - For `ready_for_pickup`, if another waiter wins, transfer order ownership (`assigned_waiter_id`) and send the original owner a silent `"<Name> is carrying <Order>"` notice.

3. **Silent "Taken by \<name\>" Notice (`sendTakenNoticePush` + `alarm_taken` SSE):**
   - When `acceptOffer` cancels sibling offers, send each other alerted recipient **one silent notification** (no ring sound, no full-screen alarm, grouped under existing burst control):
     - e.g. `"Souvik took: Clean Room 103"`, `"Tarun took: Order for Room 102"`, `"Gurupada started: Ticket KOT-…"`, never exposing guest names.
   - Emit `alarm_taken` SSE event for Web UI & Team Board/Activity Feed (`"Ringing for: Soumodip, Souvik → Accepted by Souvik"`).
   - Store `takenByName` / `takenAt` on the sibling offer so the recipient's list displays a grey `"Taken by <name>"` row until the job finishes.

4. **Reject, Seen, Release, Off-Duty & Escalation:**
   - **Reject:** silences **only** that person's ring (reason required) and keeps the job open/ringing for the other recipients. Only if *all* eligible recipients reject does the job queue/escalate to Manager.
   - **Seen:** silences only that person's ring; keeps the job open for others.
   - **Release / Off-Duty / Unreachable after accept:** puts the job back in the queue and re-rings remaining eligible staff.
   - **No-accept escalation:** if nobody accepts within role timeout (`30s` waiter/housekeeping, `20s` cook), repeats louder once (`escalation_level`), then escalates to Manager (`60s`) and Owner (`180s`) while original recipients respect `maxCriticalRingSec`.
   - **Housekeeping helper:** add optional `"I'll help too"` endpoint (`POST /api/v1/housekeeping/tasks/:id/help`) creating a helper record without taking primary ownership.

---

## 3. Android & Push (`apps/api/src/modules/devices/devices.service.ts`, `apps/staff-android`)
- Add `sendTakenNoticePush(userIds, data)` sending a `data.kind = "taken_notice"` FCM message (`priority: "normal"` / silent channel, no `AlarmService` full-screen ring, grouped via collapse key).
- In `CoastalFirebaseMessagingService.kt`: handle `kind == "taken_notice"` by stopping any lingering alarm for that `alarmId` and posting a **silent** status-bar notification on a silent notification channel (no sound/vibration).
- In `AlarmActivity.kt` / `AlarmService.kt`: display `"Also alerted: <names>"` when provided in `EXTRA_ALSO_ALERTED`.

---

## 4. Staff Monitor & Fairness (`apps/api/src/modules/staff/staff.router.ts`, `apps/web/src/pages/StaffPage.tsx`)
Update `GET /api/v1/staff/workload` and **Staff → Work & Activity** to record separately per staff member:
- `ringingCount` (currently offered)
- `acceptedCount` (jobs accepted by them) + `avgAcceptTimeSec` (winner only)
- `takenByOtherCount` (offers cancelled because a colleague accepted first — **never** counted as rejected or missed!)
- `rejectedCount` (explicitly rejected with reason)
- `timedOutCount` (nobody accepted and they did not respond)
- Daily job count per person so Owner/Manager can see fairness/imbalance at a glance.

---

## 5. Web UI (`RoutingSettingsTab.tsx`, `AlarmBanner.tsx`, `TeamBoardPage.tsx`, `WaiterPage.tsx`, `CookKDSPage.tsx`, `HousekeepingPage.tsx`)
- **Settings → Routing (`RoutingSettingsTab.tsx`):** controls + plain-language preview for Dispatch mode per role/job type, Busy-people behavior, Pickup rule, and 5-second stagger toggle (Owner & Manager).
- **Offers List & Full-Screen Alarm (`AlarmBanner.tsx`, role pages):**
  - Show `"Also alerted: <names>"` on active ringing alarm.
  - Turn taken offers into a grey non-actionable `"Taken by <name> · <time>"` card (cleared after job finishes).
  - Show `"Your order"` badge on `ready_for_pickup` for the owning waiter, and `"I'll help too"` button on accepted housekeeping tasks.
- **Team Board & Alarm Log (`TeamBoardPage.tsx`):** display `"Ringing for: A, B → Accepted by B"`.

---

## 6. Verification Plan
- **Vitest (`apps/api/test/ring-together.test.ts` with fake timers & concurrent clients):**
  - Two housekeepers, two waiters (new order + pickup), two cooks: simultaneous ring within 1s, atomic first-accept wins, other stops within ~2s + silent `"Taken by <name>"` notice, late accept returns `"Already taken by <name>"`.
  - Simultaneous `Promise.all` accepts: exactly 1 winner, 1 load increment.
  - Busy-staff setting (`silent_notification` / `ring` / `nothing`), 1 eligible, 0 eligible (queue + manager alert), reject-by-one keeps job for other, release/off-duty re-rings, 2 devices per user, restart/idempotency, burst grouping of taken notices, Staff Monitor separate counts + winner time-to-accept, `"One at a time"` fallback mode, and full RBAC matrix.
- **Re-run existing suites:** `smart-routing.test.ts`, `kitchen-alarm-rules.test.ts`, `housekeeping-alarms-concurrency.test.ts`, `staff-workload.test.ts`.
- **Playwright phone-size (`360x800`) E2E:** 2 housekeepers, 2 waiters, and 2 cooks online concurrently exercising checkout, guest order, kitchen ticket, and pickup, plus screenshots of Offers list, Taken-by notice, and Settings.
- **Manual Android verification checklist** for 2 physical phones per role on locked screens.

---

**Ready for your `"go"` to start implementing.**
