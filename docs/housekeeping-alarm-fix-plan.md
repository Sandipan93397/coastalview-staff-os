# Housekeeping Alarms & Multi-Housekeeper Concurrency Fix Plan

**Baseline Git Commit:** `d2edd1b` (`origin/master`)  
**Scope:** Problem 1 (Room becomes dirty → housekeeping task, routing job, offer, alarm & push) + Problem 2 (Allow both housekeepers—and multiple waiters/cooks—online and on duty simultaneously), reusing existing `housekeeping_tasks`, room status machine, `routing.service.ts`, `alarms.router.ts`, `devices.service.ts`, Android push/WebAlarmAudio, Settings, and tests.

---

## PROBLEM 1: NO ALARM WHEN A ROOM BECOMES DIRTY

### Step 1: Read-Only Diagnosis (`/dev/job-diagnostics`)
Extend `apps/api/src/modules/kitchen/kitchen.diagnostics.ts` (or add `apps/api/src/modules/dev/job-diagnostics.router.ts` mounted at `/api/v1/dev/job-diagnostics`, dev-only, `requireAuth`, `requireRole(["owner", "manager"])`) to trace, for any room & dirty path:
1. **Room dirty transition paths tested against current data:**
   - (a) Check-out completes (normal & group)
   - (b) Manual status change to `dirty` (`PATCH /api/v1/rooms/:id/status` modal & quick changer)
   - (c) Stay cancelled or ended early
   - (d) Hourly stay ending or being converted
   - (e) Guest cleaning request
   - (f) Room item delivery
   - (g) No-show or room move
2. **Trace output per path:**
   - Whether a `housekeeping_task`, `work_queue` job, `job_offer`, `alarm`, and FCM push were created
   - Routing decision: eligible housekeepers vs skipped ones + reason (`off_duty`, `busy`, `break`, `unreachable`, `at_capacity`)
   - Alarm rule check & idempotency key (`job`, `step`, `recipient`) suppression check
   - Delivery attempts per channel (`SSE`, `push`, `Android`) and their results
3. **Concurrent same-role diagnosis (Problem 2):**
   - Inspect `auth.router.ts` (session creation/revocation), `staff.router.ts` & `routing.service.ts` (shifts/status/load/pool selection), `devices.service.ts` (3-device limit, `deviceKey` vs `userId` overwrite), and `alarms.router.ts` (SSE client map keying).
4. **Report proven causes with diagnostics output BEFORE modifying production logic.**

### Step 2: Fixes (Central Room Status Rule + Routing + Delivery Visibility)
1. **Single Central Rule in Room Status Service (`apps/api/src/db/client.ts` & `rooms.router.ts`):**
   - Route ALL transitions to `dirty` (`updateRoomStatus`, `unblockRoom`, checkout, stay cancel/early-end, hourly end/convert, room move) through a single atomic helper `transitionRoomToDirty(roomId, { changedBy, reason, source, priorityHint })`.
   - In the **same transaction**, check for an existing open cleaning task (`status` in `to_do`, `pending`, `accepted`, `in_progress`) for that room: create **exactly one** open housekeeping task (never two open cleaning tasks for the same room) and dispatch it via `enqueueAndDispatchJob`.
   - Manual move to `dirty` (`PATCH /api/v1/rooms/:id/status` and UI) requires a `reason`.
   - A task closes **only** when a housekeeper marks it clean (`POST /tasks/:id/complete`) or a manager closes it with a reason.
2. **Per-Event Idempotency Key:**
   - Include the **task / job instance ID** (a fresh ID for every new dirty event) in the alarm/push idempotency key so a second legitimate dirty event on the same room later the same day rings again, while duplicates of the *same* event remain suppressed.
3. **Never-Silent Queue & Priority:**
   - If no housekeeper can take a job (all off duty, busy, or unreachable), keep it in `workQueue`, alert the manager after the configured escalation delay, surface it on the Manager Dashboard as **"Waiting for housekeeping"** with the exact reason (`"Nobody on duty"`, `"Both housekeepers busy"`, etc.), and auto-offer the instant a housekeeper becomes available or finishes.
   - Dirty rooms with an arrival due soon are tagged `priority` and dispatched first.
4. **Alarm Mapping, Task-List Truth & Delivery Status:**
   - Ensure `housekeeping` alarm category maps to the `housekeeping` role, rings on Android + Web via existing alarm rules, and **always appears in the housekeeper's task list** even if the ring was suppressed.
   - Track delivery status (`offered`, `delivered`, `rang`, `accepted`, `failed`) on `alarmDeliveries` / manager job screen and notify the manager if a housekeeping alarm fails delivery.

---

## PROBLEM 2: BOTH HOUSEKEEPERS ONLINE AT THE SAME TIME

1. **Independent Per-User State (Never Keyed by Role):**
   - Verify and fix any role-keyed or single-active-per-role logic in sessions (`auth.router.ts`), shifts/status/load (`routing.service.ts` & `client.ts`), SSE alarm streams (`alarms.router.ts`), and push/device lists (`devices.service.ts`).
   - Support any number of staff of the same role (`soumodip` and `souvik`, 2 waiters, 2 cooks) logged in, on duty, and active concurrently without invalidating each other's sessions.
2. **Device Ownership & 3-Device Limit:**
   - Limit is **3 devices per user** (never counted across users).
   - A device (`deviceKey` / `fcmToken`) belongs to **one user at a time**: if User B signs in on a device currently registered to User A, prompt for confirmation (`confirmDeviceTakeover`), sign User A out of **that device only** (leaving User A's other devices & sessions intact), record it in the audit log, and register the device to User B.
3. **Housekeeping Dispatch Setting (`Settings` UI + `routing.settings.ts`):**
   - Add Settings option **"Housekeeping dispatch"**:
     - `"one_at_a_time"` (default): lowest load first with fairness alternation, escalating to the other after offer timeout.
     - `"ring_both"`: rings both eligible housekeepers together; first accept wins and cancels the other offer within ~2 seconds.
   - Show current mode and explanation in Settings.

---

## TESTS & REPORT

- **Vitest (`apps/api/test/housekeeping-alarms-concurrency.test.ts`):**
  - All 7 dirty-room paths create 1 task, 1 job, 1 alarm; manual dirty requires reason; two separate dirty events on one room both ring; duplicate same-event suppressed.
  - Both housekeepers on duty: `"one_at_a_time"` (lowest load + fairness alternation + fallback when busy) and `"ring_both"` (both ring, first accept cancels the other).
  - Nobody available: job waits in queue, manager alerted after timeout, dashboard shows reason, auto-offers when housekeeper becomes available.
  - 2 housekeepers, 2 waiters, 2 cooks logged in concurrently on separate phones; independent shifts/statuses; targeted push isolation; same user on 2 devices rings both; device takeover confirmation signs out previous user on *that device only*.
  - Suppressed ring still shows task in list; failed delivery visible to manager; full RBAC matrix unchanged.
- **Playwright (`360px`):** Two housekeepers online simultaneously; check out guest → both see task state → one accepts & cleans → room becomes available & reception notified.
- **Report:** Proven root causes with `/dev/job-diagnostics` output, paths that were missing a task, list of changes, test results, Android manual-test checklist, and any decisions needed.

---

**Ready for your `"go"` to run Step 1 (`/dev/job-diagnostics`) and prove the causes first.**
