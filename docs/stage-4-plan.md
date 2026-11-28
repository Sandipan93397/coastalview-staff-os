# Stage 4 Plan: Notifications & Web Alarm Engine

## 1. Goal
Implement Coastal View OS's real-time alarm and notification engine. Unlike standard notifications that get buried or dismissed, hotel operational events (guest room service orders, housekeeping calls, checkout requests, urgent maintenance) trigger an persistent audio-visual alarm that loops continuously across all active staff stations until **one staff member atomically claims ownership**. Once claimed, all other devices are instantly silenced and informed of who owns the task. Unclaimed alarms escalate to managers after configurable timeout thresholds.

---

## 2. Architecture & Design Principles

### A. The Atomic Claim Contract
- **Race Condition Prevention:** When 5 staff members hear the alarm and tap "Claim" at the same second, the database enforces an atomic check (`UPDATE alarms SET status = 'claimed', claimed_by = $userId, claimed_at = $now WHERE id = $alarmId AND status = 'active'`).
- Exactly **one winner** claims the ticket; all other 4 users receive a message: *"Already claimed by [Staff Name]"*.
- A real-time silence broadcast is sent immediately to all connected devices over Server-Sent Events (SSE) / WebSocket.

### B. Persistent Audio Looping & Station Mode
- Web Audio API synthesizer / audio chime that loops continuously without requiring external audio assets.
- Integrated with the **Screen Wake Lock API** (`navigator.wakeLock`) so reception, kitchen, and waiter wall/counter tablets remain awake and ringing without sleeping or dimming.
- Visual alarm banner: High-urgency pulsing banner on top of the PMS shell across all active tabs.

### C. 3-Tier Escalation Matrix
- **Tier 1 (0 to 180 seconds):** Rings target operational role (e.g., Waiters for dining, Housekeeping for room requests).
- **Tier 2 (180 to 300 seconds):** If unclaimed after 3 minutes, escalates to Reception Desk with amber flashing warning.
- **Tier 3 (> 300 seconds):** If unclaimed after 5 minutes, escalates to General Manager & Owner with critical red siren banner and automated mock voice-call / SMS dispatch.

---

## 3. Database & Data Model

### `alarms`
- `id`: `alm_...`
- `title`: string (e.g., "Room 108 Food Service", "Room 202 Call Bell")
- `description`: string
- `category`: `"order" | "housekeeping" | "front_desk" | "emergency"`
- `urgency`: `"low" | "medium" | "high" | "critical"`
- `target_roles`: string array (e.g. `["waiter", "receptionist"]`)
- `room_number`: string | null
- `status`: `"active" | "claimed" | "resolved" | "cancelled"`
- `claimed_by`: user_id | null
- `claimed_by_name`: string | null
- `claimed_at`: ISO timestamp | null
- `resolved_by`: user_id | null
- `resolved_at`: ISO timestamp | null
- `escalation_level`: integer (`1`, `2`, `3`)
- `created_at`: ISO timestamp

### `alarm_events` (Append-Only Event Stream)
- `id`: `aev_...`
- `alarm_id`: string
- `event_type`: `"triggered" | "claimed" | "escalated" | "resolved" | "silenced"`
- `actor_id`: string | null
- `payload`: JSON
- `created_at`: ISO timestamp

---

## 4. API Endpoints

1. `GET /api/v1/alarms/active`: List current active and ringing alarms for the user's role.
2. `GET /api/v1/alarms/stream`: Server-Sent Events (SSE) stream broadcasting real-time alarm triggers, claims, and silences.
3. `POST /api/v1/alarms`: Create a new alarm (used by POS, Guest Portal, Housekeeping, Reception).
4. `POST /api/v1/alarms/:id/claim`: Atomically claim an alarm. Returns `200 { success: true, claimedBy }` or `409 { error: "Already claimed by [Name]" }`.
5. `POST /api/v1/alarms/:id/resolve`: Mark alarm task completed.
6. `POST /api/v1/alarms/test-trigger`: Development & staff training endpoint to simulate guest call bell or order alarm.

---

## 5. Web Frontend Deliverables

1. **`AlarmBanner` Component:**
   - Fixed top banner on all PMS pages when an active alarm matches the logged-in role.
   - Shows flashing status, room number, minutes elapsed, and large **"CLAIM NOW"** button.
2. **Audio Engine (`WebAlarmAudio.ts`):**
   - Web Audio API dual-tone pulse generator (`800Hz / 1000Hz` cadence).
   - Starts on user gesture / interaction, loops until stopped by claim broadcast.
   - Station Mode button to request `navigator.wakeLock` with visual indicator.
3. **Station Mode Panel / Modal:**
   - Dedicated full-screen "Station Mode" view for dedicated reception/kitchen tablets.
   - Shows active ringing queue, recently claimed tasks, and Wake Lock status.

---

## 6. Verification & Automated Tests

1. **Atomic Claim Concurrency Test:** 10 simultaneous claim requests sent for the same active alarm. Verify exactly 1 returns 200 OK and 9 return 409 Conflict.
2. **Role Filtering Test:** Waiter receives waiter alarms; Housekeeper does not receive kitchen alarms unless escalated.
3. **Escalation Progression Test:** Unclaimed alarm reaches Tier 2 at 180s and Tier 3 at 300s, adding Manager/Owner to target recipients.
4. **Silence Broadcast Test:** Claim event broadcasts `alarm:silenced` payload to the SSE stream.

---

## 7. User Action Required
Please review this Stage 4 plan and respond with **"go"** to proceed with execution.
