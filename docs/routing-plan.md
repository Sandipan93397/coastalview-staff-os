# Smart Job Routing (Busy / Free) — Architecture & Implementation Plan

> **Status:** Awaiting approval (`"go"`) before implementation.  
> **Scope:** Replaces the broadcast rule *"ring every person on duty and the first to accept wins"* with targeted, capacity-aware, one-person-at-a-time job routing across Waiters, Cooks, Housekeepers, Manager, and Owner—while reusing the existing alarm/SSE/FCM engine, atomic claim, Android alarm app, staff screens, guest order flow, checkout/calendar reminders, Settings, user management, and audit log.

---

## 1. Existing System Integration Map

| Existing Component | Current Location | How Smart Routing Reuses / Extends It |
|---|---|---|
| Alarm Engine & SSE | `apps/api/src/modules/alarms/alarms.router.ts` | Reuse `alarms` records, `/claim`, `/resolve`, and `/stream` SSE; filter SSE & `/active` so only the currently offered user (plus manager/owner visibility) receives ringing offers. |
| Atomic Claim | `db.claimAlarm()`, `db.acceptKot()`, `db.acceptHousekeepingTask()` | Keep atomic claim semantics inside `job_offers` + `alarms`; late accept returns `409 Conflict` (`"Already taken"`). |
| Android Alarm App | `apps/staff-android/.../CoastalFirebaseMessagingService.kt`, `HeartbeatWorker.kt` | Reuse `kind: "alarm"` and `kind: "cancel"` FCM data payloads; `devices.service.ts` targets only the offered user's registered devices (up to 3 devices/user all ring; cancel silences all). |
| Staff Screens | `WaiterPage.tsx`, `CookKDSPage.tsx`, `HousekeepingPage.tsx`, `StaffMobilePage.tsx` | Add the large Shift (`Start Shift` / `End Shift`) + Status (`Available` / `Busy` / `Break`) controls, reject-with-reason modal, and "Take over" on KDS. |
| Guest Order Flow | `guest.router.ts`, `orders.router.ts`, `GuestPortalPage.tsx` | Route guest order approval to Manager → Owner; once confirmed, route to Waiter → KOT → Cook → Pickup Waiter; show polite `"Waiting for a free waiter"` state when queued. |
| Reminders & Calendar | `checkout-reminders.service.ts`, `calendar/` | Keep existing schedules/triggers; route resulting staff alerts through Manager → Owner backup. |
| Settings & Users | `settings.router.ts`, `SettingsPage.tsx`, `users.router.ts`, `scripts/setup-owner.js` | Add `Settings > Routing` tab (Owner/Manager) and `"Manager has reception permissions"` toggle; add `scripts/setup-team.js` interactive CLI with no default passwords. |
| Audit Log | `audit.service.ts` | Log every offer, accept, reject, timeout, reassignment, status change, and escalation with `ipAddress: null` (never identify anyone by IP). |

---

## 2. Routing Diagram

```mermaid
flowchart TD
    J[New Job Event<br/>Order / KOT / Pickup / HK / Approval / Alert] --> L[Acquire Per-Role Lock]
    L --> F{Filter Role Staff:<br/>ON DUTY + AVAILABLE + REACHABLE<br/>heartbeat < 20m & Android ready}
    F -->|>= 1 candidate with spare capacity| S[Pick Lowest Load<br/>Tie: Longest Idle -> Round-Robin]
    S --> O[Create job_offer + alarm_delivery<br/>Ring ONLY this user's devices<br/>Start timeout timer: 20s / 30s / 60s]
    O --> R{Response?}
    R -->|ACCEPT atomic| A[Create job_assignment<br/>Update staff_load / Auto-Busy<br/>Send cancel push to all other devices]
    R -->|REJECT with reason / TIMEOUT /<br/>Went BUSY or UNREACHABLE| F2{Next eligible<br/>candidate?}
    F2 -->|Yes| S
    F2 -->|No| Q
    F -->|0 candidates| Q[Enqueue in work_queue<br/>Order: Priority DESC, Created ASC]
    Q --> W[Show 'Waiting for free role' to Manager<br/>Polite wait state to Guest]
    W --> T1{Wait >= 60s<br/>configurable?}
    T1 -->|Yes| M1[Alert Manager]
    T1 -->|Wait >= 3 min| M2[Escalate Louder + Add Owner]
    Q --> EV[Event: Job Finished / Shift Started / Available]
    EV --> O
```

### Specialised Flows
- **Ready for Pickup (`ready_for_pickup`):**
  1. Offer FIRST to owning waiter (unless already carrying / Busy / Off-duty / Unreachable) with `20s` timeout.
  2. If busy/carrying/timeout/reject → offer to lowest-load free waiter; on Accept, transfer order ownership & notify original waiter.
  3. If all waiters busy → enqueue with `priority = high`; alert Manager at `60s` (food going cold).
- **Manager & Owner Alarms (`order_approval`, `name_mismatch`, `overdue_checkout`, `calendar`, `emergency`):**
  1. Non-emergency: Offer to **Manager** (`60s`). If Busy / Off-duty / Unreachable / Timeout → offer to **Owner** (respecting Owner quiet hours `23:00–07:00` for non-urgent types; urgent/emergency always ring).
  2. If neither responds in `3 minutes` → trigger voice-call fallback (Manager first, then Owner).
  3. **Emergency**: Ring Manager and Owner simultaneously, bypassing quiet hours.
  4. Owner setting `"Always notify me too"` sends a parallel non-blocking notification/offer copy to Owner.

---

## 3. Data Model (New Tables & Extensions)

> **Persistence Note:** The codebase currently runs `LocalJsonDb` (`apps/api/src/db/client.ts`) with `pg` and `pg-boss` already installed in `apps/api/package.json`. We will implement the new tables in `LocalJsonDb` (for zero-dependency local dev, Vitest, and Playwright) **and** provide matching PostgreSQL DDL + `pg-boss` queue integration when `DATABASE_URL` is active, behind a unified repository + `RoutingDispatcher` interface.

1. **`staff_status`**
   - `user_id` (PK, FK → `users.id`)
   - `on_duty` (boolean)
   - `status` (`"OFF_DUTY" | "AVAILABLE" | "BUSY" | "ON_BREAK"`)
   - `manual_flag` (boolean — `true` when manually set to Busy or Break)
   - `since` (ISO timestamp)
   - `set_by` (`user_id` or `"system"` — e.g. `"system:auto_busy"`, `"usr_manager"`, or self)
   - `break_expires_at` (ISO timestamp | null — for auto-releasing manual Break)
   - `last_heartbeat_at` (ISO timestamp | null)
   - `android_ready` (boolean — from latest readiness/heartbeat check)
   - `readiness_issues` (string[] — e.g. `["alarm_volume_zero", "fcm_missing"]`)
   - `last_job_finished_at` (ISO timestamp | null — for longest-idle tie-break)
   - `last_assigned_at` (ISO timestamp | null — for round-robin fairness)

2. **`staff_load`** (computed from active `job_assignments` + cached for fast read/board display)
   - `user_id` (PK)
   - `role` (`waiter | cook | housekeeping | manager | owner`)
   - `current_load` (number, decimal e.g. `0.3`, `1.0`, `2.3`)
   - `capacity` (number, from `routing_settings`)
   - `is_carrying_order` (boolean — waiter currently carrying food to room/table)
   - `active_job_count` (number)
   - `updated_at` (ISO timestamp)

3. **`work_queue`**
   - `id` (PK, `wq_<uuid>`)
   - `job_type` (`"guest_order_waiter" | "kitchen_ticket" | "ready_for_pickup" | "housekeeping_clean" | "housekeeping_delivery" | "housekeeping_service" | "manager_approval" | "manager_alert" | "emergency"`)
   - `target_role` (`waiter | cook | housekeeping | manager | owner`)
   - `subject_type` (`"order" | "kot" | "housekeeping_task" | "alarm" | "stay"`)
   - `subject_id` (string)
   - `weight` (number)
   - `priority` (`"emergency" | "priority" | "high" | "normal"`)
   - `priority_rank` (integer: `4=emergency, 3=priority, 2=high, 1=normal`)
   - `preferred_user_id` (string | null — e.g. owning waiter for `ready_for_pickup`)
   - `status` (`"queued" | "offered" | "assigned" | "completed" | "cancelled"`)
   - `escalation_level` (`0 | 1 | 2 | 3` — `1=manager_60s, 2=owner_180s, 3=voice_fallback`)
   - `current_step` (integer — monotonic step counter for idempotency)
   - `metadata` (JSON — room/table number, items summary, urgency, etc.)
   - `created_at`, `updated_at` (ISO timestamps)

4. **`job_offers`**
   - `id` (PK, `off_<uuid>`)
   - `job_id` (FK → `work_queue.id`)
   - `step` (integer)
   - `user_id` (FK → `users.id`)
   - `alarm_id` (FK → `alarms.id`)
   - `status` (`"offered" | "accepted" | "rejected" | "expired" | "cancelled"`)
   - `reason` (string | null — required on reject: `"out_of_stock" | "with_another_guest" | "other"`)
   - `offered_at` (ISO timestamp)
   - `expires_at` (ISO timestamp)
   - `responded_at` (ISO timestamp | null)

5. **`job_assignments`**
   - `id` (PK, `asgn_<uuid>`)
   - `job_id` (FK → `work_queue.id`)
   - `job_type` (string)
   - `subject_type` (string)
   - `subject_id` (string)
   - `user_id` (FK → `users.id`)
   - `weight` (number)
   - `status` (`"active" | "finished" | "reassigned" | "released"`)
   - `accepted_at` (ISO timestamp)
   - `finished_at` (ISO timestamp | null)
   - `reassigned_reason` (string | null)

6. **`routing_settings`** (stored in `systemSettings` / dedicated structured config)
   - `manager_has_reception_permissions`: `true`
   - `capacities`: `{ waiter: 3, cook: 4, housekeeping: 1 }`
   - `weights`: `{ waiter_in_kitchen: 0.3, waiter_carrying: 1.0, cook_ticket: 1.0, hk_cleaning: 1.0, hk_delivery: 0.3 }`
   - `offer_timeouts_sec`: `{ waiter: 30, cook: 20, housekeeping: 30, manager: 60, pickup_owner: 20 }`
   - `queue_alert_manager_sec`: `60`
   - `queue_escalate_owner_sec`: `180`
   - `voice_call_fallback_sec`: `180`
   - `heartbeat_stale_minutes`: `20`
   - `break_auto_release_minutes`: `15`
   - `hk_priority_arrival_minutes`: `60`
   - `ring_all_if_all_busy_enabled`: `false`
   - `ring_all_after_sec`: `60`
   - `owner_quiet_hours`: `{ enabled: true, start: "23:00", end: "07:00" }`
   - `owner_always_notify`: `false`

7. **`alarm_deliveries`** (reuses `alarms`)
   - `id`, `alarm_id`, `offer_id`, `user_id`, `device_id`, `channel` (`"fcm" | "sse"`), `delivered_at`, `cancelled_at`.

---

## 4. Dispatcher, Concurrency & Recovery (`pg-boss`)

- **Idempotent Job Keying:** Every dispatcher step is keyed by `dispatch:${jobId}:step:${step}` (and timeout checks by `timeout:${offerId}`). If the server restarts mid-offer, the recovery sweep inspects `work_queue` (`status IN ('queued', 'offered')`) and `job_offers` (`status = 'offered'`) and resumes or expires without double-offering.
- **Per-Role Concurrency Lock:** All load calculations, candidate selection, and `job_offers` / `job_assignments` writes acquire a per-role lock (`pg_advisory_xact_lock(roleHash)` in Postgres, paired with an in-process async mutex per role for `LocalJsonDb`). 20 simultaneous jobs for a role are serialized cleanly through the lock so no person ever exceeds capacity or gets double-assigned.
- **Event Triggers:** Dispatcher runs immediately on:
  `job:created`, `offer:accepted`, `offer:rejected`, `offer:expired`, `job:finished`, `staff:status_changed`, `staff:shift_changed`, `staff:heartbeat_stale`, `assignment:reassigned`, `assignment:released` — plus a short periodic sweeper (every `5s` in runtime, controllable via fake timers in tests).

---

## 5. UI Changes: Settings, Staff Home, Team Board

### A. `Settings > Routing` (Owner & Manager)
- **Reception Mode:** Toggle `"Manager has reception permissions"` (default ON).
- **Role Capacities & Job Weights:** Numeric inputs for Waiter (`3`, `0.3` kitchen, `1.0` carrying), Cook (`4`), Housekeeper (`1`, `1.0` clean, `0.3` quick delivery).
- **Offer Timeouts:** Waiter (`30s`), Cook (`20s`), Housekeeping (`30s`), Manager (`60s`), Pickup Owner (`20s`).
- **Queue & Escalation:** Manager alert (`60s`), Owner escalation (`180s`), Voice-call fallback (`180s`), `"If everyone is busy, ring all on-duty people together after X seconds"` (toggle + seconds).
- **Status & Readiness:** Heartbeat stale threshold (`20 min`), Break auto-release (`15 min`), Housekeeping priority arrival window (`60 min`).
- **Owner Preferences:** Quiet hours (`23:00` – `07:00`, non-urgent only) + `"Always notify me too"` toggle.

### B. Dashboard `"Team"` Tile & Staff Board (`/team`, Manager & Owner Only)
- **Summary Strip:** On-duty count, Available vs Busy vs On Break vs Unreachable counts, Queued jobs count.
- **Staff Cards (one per person):**
  - Name, Role badge, Status chip (**icon + text**, never colour alone: e.g. `● Available`, `⛔ Busy (Manual by Pooja since 11:05)`, `☕ Break (12m left)`, `⚠ Unreachable`).
  - Load bar (`1.3 / 3.0`) + `"Carrying"` indicator if applicable.
  - Active jobs list with live elapsed timer (`02:14`).
  - Today's metrics: `Jobs done today`, `Avg accept time`, `Rejects today` (highlights repeated rejects to manager), `Last heartbeat`, and `"Not alarm-ready"` warning badge if readiness check failed.
  - Controls: `Set Busy` / `Set Available`, `Reassign` (modal with target staff + required reason), `Release to Queue`.
- **Work Queue Panel:** Ordered list of waiting jobs with priority badge, age timer, `"Waiting for a free <role>"` banner, and escalation state.

### C. Staff Home Screens (`WaiterPage`, `CookKDSPage`, `HousekeepingPage`, `StaffMobilePage`)
- Top prominent **Shift Switch** (`Start Shift` / `End Shift`) + 3-state **Status Selector** (`Available` / `Busy` / `Break`).
- Reject modal requiring reason (`Out of stock`, `With another guest`, `Other`).
- Cook KDS: displays assigned cook name on every ticket + `"Take over"` button for the other cook (audit-logged) + `"Mark Out of Stock"` button (alerts owning waiter & manager).

---

## 6. Role-Based Data Privacy (Server-Enforced)

| Role | Allowed Data | Blocked Data (403 / Stripped) |
|---|---|---|
| **Waiter** | Own & queued waiter jobs, room/table number, order items, notes | Other waiters' personal stats, Team board, guest ID/KYC, billing/payments |
| **Cook** | KDS tickets (room/table, items, modifiers, notes, assigned cook) | Guest names, phone, KYC, billing/payments, Team board |
| **Housekeeper** | Room numbers, task type, priority, checklist, notes | **Guest names** (stripped server-side), KYC, billing/payments, Team board |
| **Manager / Owner** | Full Team board, guest names, verification status, payments, audit logs | Owner-only settings (e.g. GSTIN/tax) remain Owner-only |

---

## 7. Team Seeding & One-Time Setup CLI

- **Dev Seed (`apps/api/src/db/seed.ts`):** Only when `NODE_ENV === "test"` or explicit dev seed flag: seeds 2 waiters, 2 cooks, 2 housekeepers, 1 manager, 1 owner. Routing logic never hard-codes counts and dynamically queries all active users per role.
- **Production Setup (`scripts/setup-team.js`):** Interactive CLI (`npm run setup:team`) that creates the team accounts by prompting for each account's name, username/email, and password (with strong-password validation). Zero default passwords shipped.

---

## 8. Test Plan (Vitest + Fake Timers + Playwright)

1. **Vitest Unit & Integration Tests (`apps/api/test/smart-routing.test.ts` with `vi.useFakeTimers()`):**
   - Waiter load-splitting (3 orders across A & B), Busy skip, queue & FIFO/priority drain on finish.
   - Reject (with reason) & timeout → immediate offer to next person (`<1s`); late accept returns `409 "Already taken"`.
   - Cook routing: lowest-load first, reject/timeout fallback, `"Take over"` logged, both at capacity → queue + manager alert.
   - Ready-for-pickup: owning waiter first (`20s`) → transfer to other waiter → notify first waiter; both busy → high-priority queue + `60s` manager alert.
   - Housekeeping: priority jump, busy housekeeper skipped for cleaning (`1.0`), quick delivery (`0.3`) respects weight, priority ETA offer when all busy.
   - Manager → Owner fallback (`60s`), `3m` voice-call fallback, Emergency simultaneous ring, Owner quiet hours (`23:00–07:00`) for non-urgent only.
   - Manual Busy/Break blocks offers; Off-duty/Unreachable skipped; shift end / heartbeat stale with open jobs triggers immediate re-dispatch + manager alert.
   - **Concurrency:** 20 simultaneous jobs never exceed capacity or double-assign.
   - **Recovery:** Simulated dispatcher restart sends zero duplicate offers.
   - **RBAC & Privacy:** Every new endpoint tested against every role; housekeepers never receive guest names; staff cannot view Team board or others' jobs.
2. **Playwright Phone-Viewport E2E (`tests/smart-routing-e2e.spec.ts` at `390x844`):**
   - 2 waiters, 2 cooks, 2 housekeepers: guest order confirmed → Waiter A busy → Waiter B offered & accepts → Cook assigned & prepares → Ready for pickup routed → Delivered → Checkout cleaning routed to free Housekeeper.

---

## 9. Decisions Needed Before `"go"`

1. **Waiter "Carrying" vs `0.3` Capacity:** When a waiter is carrying an order to a room/table, should that immediately mark them `BUSY` (blocking any new offers until Delivered, even if their numeric load is e.g. `1.0 / 3.0`), or simply add weight `1.0`? *(Plan currently assumes immediate BUSY while carrying, per "carrying an order to a room or table makes the waiter busy until Delivered".)*
2. **Persistence Mode:** Should `pg-boss` + PostgreSQL tables run when `DATABASE_URL` is configured with `LocalJsonDb` + in-process dispatcher fallback for local JSON/Vitest mode, or are you ready to migrate the full app to PostgreSQL now?
3. **Default Capacities, Timeouts & Quiet Hours:** Confirm defaults — Waiter `3` (`30s`), Cook `4` (`20s`), Housekeeper `1` (`30s`), Manager (`60s`), Pickup owner (`20s`), Queue manager alert (`60s`), Owner escalate & voice fallback (`180s`), Owner quiet hours (`23:00–07:00`).
