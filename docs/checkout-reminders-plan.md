# Comprehensive Implementation Plan: Check-Out Date on Check-In & Check-Out Reminders System

> **System Scope:** Front Desk Check-In Stay Dates, Stay Extension & Date Modification, Check-Out Reminder Engine (Guest & Staff), pg-boss Job Scheduling, Overdue Alarms & Escalation, Settings Configuration, and Bilingual Invoicing  
> **Target System:** Hotel Coastal View Manage by Ani's (Mandarmani, West Bengal)  
> **Status:** Plan Completed — Awaiting User "GO" to Begin Execution  
> **Author:** DeepMind Antigravity Agent  
> **Date:** November 2026  

---

## 1. Problem Investigation & Root Cause Analysis

### 1.1 The Symptom
On the **Guest Check-in** screen ([`CheckInPage.tsx`](file:///c:/Hotelstaffmanagment/apps/web/src/pages/CheckInPage.tsx)), reception staff have no way to choose both the check-in and check-out dates or adjust stay length (nights). The stay length defaults rigidly to 1 night (today until tomorrow), causing incorrect stay durations, incorrect room billing, and preventing staff from setting multi-night reservations or walk-ins.

### 1.2 Root Cause Analysis & Code Evidence

After a thorough inspection of the frontend pages, shared contracts, and backend routes, three root causes were identified:

1. **Hardcoded Fallbacks and Missing Date Pickers in `CheckInPage.tsx`**  
   *File:* [`apps/web/src/pages/CheckInPage.tsx`](file:///c:/Hotelstaffmanagment/apps/web/src/pages/CheckInPage.tsx#L100-L156)  
   *Evidence:* In `addRoomToAllocation`:
   ```typescript
   // apps/web/src/pages/CheckInPage.tsx line 100 & lines 127-128
   const today = new Date().toISOString().split("T")[0];
   const tomorrow = new Date(Date.now() + 86400000).toISOString().split("T")[0];
   ...
   const newAlloc: CheckinRoomAllocation = {
     roomId: room.id,
     roomNumber: room.roomNumber,
     ...
     checkInDate: leadGuestData?.inDate || today,
     checkOutDate: leadGuestData?.outDate || tomorrow,
     ...
   };
   ```
   In the CheckInPage UI (lines 837–1350), only the **Lead Guest & Rate Plan Setup** card and the **Guests & Identity Verification Table** (`allocations.flatMap(alloc => alloc.guests.map(...))`) are rendered. There is **no UI section, table row, or setup modal** providing date inputs for Check-In Date, Check-In Time, Check-Out Date, Check-Out Time, or Nights. Staff cannot view or alter the stay dates on the check-in screen.

2. **Incomplete Pre-fill Contract on Walk-ins vs. Online Bookings**  
   *File:* [`apps/web/src/pages/CheckInPage.tsx`](file:///c:/Hotelstaffmanagment/apps/web/src/pages/CheckInPage.tsx#L186-L187)  
   While online bookings and reservations pre-load `inDate` and `outDate`, walk-in guests default silently to `today` and `tomorrow`. Because no date picker exists, staff cannot extend or correct dates before finalizing check-in.

3. **Absence of Dedicated Reminder and Stay-Change Tracking Architecture**  
   *File:* [`apps/api/src/db/client.ts`](file:///c:/Hotelstaffmanagment/apps/api/src/db/client.ts#L285-L310)  
   `StayRecord` only contains basic fields (`check_in_date`, `check_out_date`, `rate_paise`, `status`). It lacks fields for exact check-in/check-out timestamps (`check_in_at`, `expected_check_out_at`, `actual_check_out_at`), late check-out fees, manager overrides, or guest communication opt-outs. Furthermore, no reminder table (`checkout_reminders`), stay change log (`stay_changes`), or extension request table (`extension_requests`) exists.

---

## 2. Architecture & Design Principles

```
+---------------------------------------------------------------------------------------------------+
|                                      FRONT DESK / CHECK-IN                                        |
|  [Check-in Date/Time (IST)] <---> [Nights (+1, +2, +7d)] <---> [Check-out Date & Settings Time]   |
|          |                                                               |                        |
|          v                                                               v                        |
|  [Availability Engine]                                          [GST & Rate Calculator]           |
|  - Tape chart overlap check                                     - Dynamic accommodation slabs     |
|  - PostgreSQL exclusion constraint                              - CGST/SGST tax breakdown         |
+---------------------------------------------------------------------------------------------------+
                                                  |
                                                  v
+---------------------------------------------------------------------------------------------------+
|                                          STAY CREATED                                             |
|  - Stay saved to DB with check_in_at & expected_check_out_at                                      |
|  - pg-boss idempotent jobs registered per step:                                                   |
|    * Step 1: Eve Before 18:00 (WhatsApp -> Email)                                                 |
|    * Step 2: Morning 07:30 / 2h before                                                            |
|    * Step 3: 30m before (optional)                                                                |
|    * Step 4: Overdue +15m -> Reception Alert & Guest Message                                      |
|    * Staff Alerts: Eve 17:00, Morning 06:30, HK Heads-up -2h                                      |
+---------------------------------------------------------------------------------------------------+
                                                  |
              +-----------------------------------+-----------------------------------+
              |                                                                       |
              v                                                                       v
+-------------------------------+                                   +-------------------------------+
|     GUEST REMINDER FLOW       |                                   |      STAFF ALARMS FLOW        |
| - Priority: WhatsApp -> Email |                                   | - SSE Realtime Broadcast      |
| - Quiet Hours Enforcement     |                                   | - Atomic Claim by Staff       |
| - Secure Extension Link       |                                   | - Escalation: Reception -> Mgr|
| - Food Portal Banner          |                                   | - "Going to Vacate" Dashboard |
+-------------------------------+                                   +-------------------------------+
```

### Reused Systems (No Rebuilding):
1. **Existing Check-in Screen:** We enhance [`CheckInPage.tsx`](file:///c:/Hotelstaffmanagment/apps/web/src/pages/CheckInPage.tsx) by adding the Allocated Rooms Stay Dates strip and Room Setup dialog.
2. **Availability Calendar & Booking Service:** Reuses `isRoomAvailableForStay` in [`client.ts`](file:///c:/Hotelstaffmanagment/apps/api/src/db/client.ts#L1352) and PostgreSQL GiST exclusion constraint (`EXCLUDE USING gist (room_id WITH =, daterange(...) WITH &&)`).
3. **Settings Framework:** Reuses `systemSettings` collection and `settings.router.ts`, adding the "Check-out & Reminders" tab.
4. **GST & Price Engine:** Reuses `calculateGST` and accommodation slab rules in [`packages/shared/src/tax/gst-engine.ts`](file:///c:/Hotelstaffmanagment/packages/shared/src/tax/gst-engine.ts).
5. **Alarm Engine & Notification Pipeline:** Reuses `createAlarm`, `claimAlarm`, SSE broadcast `broadcastAlarmEvent`, and mobile push in [`alarms.router.ts`](file:///c:/Hotelstaffmanagment/apps/api/src/modules/alarms/alarms.router.ts).
6. **Housekeeping Module:** Reuses existing `daily_clean` and `checkout_clean` task dispatch in [`housekeeping.router.ts`](file:///c:/Hotelstaffmanagment/apps/api/src/modules/housekeeping/housekeeping.router.ts).
7. **Email & WhatsApp Interfaces:** Reuses `MailProvider` interface and creates a matching `WhatsAppProvider` interface.
8. **Audit Log:** Reuses `logAudit` in [`audit.service.ts`](file:///c:/Hotelstaffmanagment/apps/api/src/modules/audit/audit.service.ts).

---

## 3. Step-by-Step Implementation Plan

### Part 1: Check-Out Date on the Check-In Page

#### 1.1 UI Controls on Every Allocated Room Row & Setup Dialog
- **Stay Dates Card & Table:** Add a dedicated **Allocated Rooms & Stay Dates** card directly above the Guests table in [`CheckInPage.tsx`](file:///c:/Hotelstaffmanagment/apps/web/src/pages/CheckInPage.tsx).
- **Controls per room row:**
  - **Check-In Date & Time:** Native date input + time input. Defaults to current time in Indian Standard Time (IST, UTC+5:30).
  - **Nights:** Integer input (minimum 1).
  - **Quick Buttons:** `+1 Night`, `+2 Nights`, `+1 Week (+7d)`.
  - **Check-Out Date:** Native date picker (required).
  - **Check-Out Time:** Read-only indicator showing hotel standard checkout time from Settings (default: `09:30 AM`).
  - **Late Check-Out Action:** Button allowing manager/reception to specify custom check-out time (e.g., `14:00`), requiring a reason and calculating optional late fees.
- **Bidirectional Date-Nights Sync:**
  - Changing Check-In Date moves Check-Out Date preserving the current nights count (`checkOutDate = checkInDate + nights`).
  - Changing Nights moves Check-Out Date (`checkOutDate = checkInDate + nights`).
  - Changing Check-Out Date recalculates Nights (`nights = Math.max(1, Math.round((checkOut - checkIn) / 86400000))`).
- **Group Check-In Synchronization:**
  - Add a toggle switch: `"Same dates for all rooms"` (ON by default).
  - When ON: changing check-in date, check-out date, or nights on the lead room updates all allocated rooms simultaneously.
  - When OFF: each room row has independent date pickers, nights, and calculations. The group bill aggregates each room's own stay length and tariff.

#### 1.2 Form Validation with Inline Field Messages
- Inline validation messages rendered below the date inputs in real-time:
  - Check-out date must be strictly after check-in date (`Check-out must be after check-in`).
  - No past check-in dates for walk-ins (`Check-in cannot be in the past`).
  - Maximum stay limit enforcement from Settings (`Maximum stay allowed is 30 nights`).
  - Nights must be at least 1 (`Nights must be at least 1`), unless `day_use_enabled` is explicitly turned ON in Settings.
  - Walk-in requires mandatory check-out date (blocking submission if missing).
  - Open stay (unknown departure): only available if enabled in Manager Settings (off by default); if selected, prompts for an "expected check-out date" to maintain system alerts.

#### 1.3 Real-Time Availability Check & Concurrency Control
- **Debounced Availability Verification:** When dates change, call `GET /api/v1/rooms/check-availability?roomId=:id&checkIn=:in&checkOut=:out`.
- **Conflict Handling Dialog:** If the room is already reserved or blocked on any day of the requested span (e.g., reservation arriving in 2 days):
  - Display warning: *"Room 102 is reserved from 02.12.2026 for Reservation #RES-901."*
  - Present three clear action buttons:
    1. **"Shorten the stay":** Automatically sets check-out date to the conflict start date (`02.12.2026`).
    2. **"Choose another room":** Opens Room Picker modal filtered to available rooms for the full stay length.
    3. **"Continue and tell the manager":** Requires manager credentials and written reason; raises a priority front desk alarm.
- **Server-Side Transaction Guard:** Inside `db.completeCheckin`, re-execute `isRoomAvailableForStay` within the check-in lock. The PostgreSQL `EXCLUDE USING gist (room_id WITH =, daterange(check_in_date, check_out_date, '[)') WITH &&)` constraint serves as the final atomic guard against race conditions.

#### 1.4 Pricing and GST Recalculation
- When stay dates or nights change:
  - Recalculate room tariff: `baseTariff = alloc.rentPerNightPaise * nights`.
  - Recalculate extra charges (bed charge and extra amenities) based on their `mode` (`daily` vs `fixed`).
  - Apply GST engine (`calculateGST`) per accommodation slab rules (e.g., ₹1,000–₹7,500 @ 12%, >₹7,500 @ 18%), deriving exact CGST and SGST splits.
  - Update summary card showing Nights, Per-Night Rate, Total Room Charges, Total GST, Advance, and Balance Due.
  - Manual rate overrides prompt for manager reason and log an entry to `audit_logs`.

#### 1.5 Pervasive Check-Out Date and Time Display
Ensure expected check-out date and time are displayed consistently across the system:
1. **Dashboard Floor View:** Hover tooltip and room card display: `Room 101 · Depart: 30.11.2026 09:30 AM`.
2. **Dashboard "Going to Vacate" List:** Shows room number, guest name, expected departure time, and time remaining/overdue.
3. **Reservations Table & Modal:** Clear check-out date column and departure badge.
4. **Online Bookings Intake:** Pre-fills check-out date and nights; allows staff to modify during review and check-in.
5. **Check-Out Screen (Folio):** Shows `Check-in: 28.11.2026 12:00` | `Check-out: 30.11.2026 09:30 AM (2 Nights)`.
6. **Invoices (80mm, A5, A4):** Displays `Check-Out Date: 30.11.2026 (2 Nights)` and prominent notice `CHECK OUT TIME 9:30 A.M.`.
7. **Guest Registration Card (GRC) & Advance Receipt:** Includes Check-in Date & Time, Expected Check-out Date & Time, and Nights.

---

### Part 2: Changing Dates During the Stay

#### 2.1 Extend Stay Flow
- Endpoint: `POST /api/v1/checkout/stay/:stayId/extend`
- Staff picks new check-out date.
- Availability check re-runs for the extension interval (`oldCheckOutDate` to `newCheckOutDate`).
- If room is occupied/reserved later: offers option for room move or partial extension up to next booking.
- Recalculates extra tariff and GST, posts folio charge, and updates `expected_check_out_at` and `nights`.
- Reschedules check-out reminder jobs.
- Sends extension confirmation to guest via WhatsApp/Email.
- Logs to `stay_changes` and `audit_logs`.

#### 2.2 Early Check-Out Flow
- Allowed at any point prior to scheduled check-out.
- Billed according to Settings policy (`early_checkout_policy`):
  - *Option A (Default):* "Charge as booked" (full tariff retained).
  - *Option B:* "Refund / Waive unused nights" (folio adjusted, GST recalculated).
  - Manager override with written reason permitted.
- Releases room to `dirty` and triggers Housekeeping checkout cleaning task.
- Cancels all pending reminder jobs for the stay.

#### 2.3 Late Check-Out Flow
- Endpoint: `POST /api/v1/checkout/stay/:stayId/late-checkout`
- Manager/reception selects extended check-out time (e.g., `14:00`).
- System consults Settings fee bands (`late_checkout_fee_bands`):
  - Band 1: Up to 12:00 PM -> Grace / Nominal flat fee (e.g. ₹500).
  - Band 2: 12:00 PM to 15:00 PM -> Half-day tariff (50% of 1 night).
  - Band 3: After 15:00 PM -> Full night tariff (100% of 1 night).
- Manager approval required if fee is waived or exceeds threshold.
- Posts fee to folio under tax category `room_accommodation` (or extra services).
- Updates expected check-out time and reschedules reminder Step 4 (overdue).

#### 2.4 Stay Changes Audit Table (`stay_changes`)
- Every change creates an immutable audit record:
  - `id`: Unique UUID (`stc_...`).
  - `stay_id`: Foreign key to stay.
  - `changed_by`: User ID of staff/manager.
  - `change_type`: `"extension" | "early_checkout" | "late_checkout" | "date_correction"`.
  - `old_check_out_at`, `new_check_out_at`.
  - `nights_delta`: +/- nights.
  - `fee_paise`: Extra fee charged (in paise).
  - `tax_paise`: Tax applied on fee.
  - `reason`: Required explanation text.
  - `manager_override`: Boolean.
  - `created_at`: ISO timestamp.
- Rendered in a **Stay History** timeline modal on the checkout and folio view.

---

### Part 3: Check-Out Reminder Engine

#### 3.1 Guest Reminders Sequence (リードゲスト / Lead Guest Only)
Reminders use the stay's individual check-out date and time (including approved late check-out), in IST:

| Step | Trigger Time | Condition | Default Message Concept |
| :--- | :--- | :--- | :--- |
| **Step 1** | Evening before at **18:00 IST** | Multi-night stays (not sent if 1-night stay arrived today) | "Dear {guest_name}, your check-out from Room {room} at {hotel_name} is scheduled for tomorrow at {check_out_time}." |
| **Step 2** | Morning of check-out at **07:30 IST** (or 2h before checkout, whichever is later) | All active stays | "Good morning {guest_name}! Reminder: Check-out is at {check_out_time}. Breakfast is served until 10:00 AM. Please settle your bill at reception." |
| **Step 3** | **30 minutes before** check-out | Optional (default: OFF in Settings) | "Friendly reminder: 30 minutes remaining until check-out at {check_out_time}." |
| **Step 4** | **15 minutes after** check-out time | Stay still active / not checked out | "Dear {guest_name}, your check-out was scheduled for {check_out_time}. If you need late check-out, please contact reception at {reception_phone}." |

#### 3.2 Channels, Deliverability & Compliance
- **Channel Priority:** WhatsApp (official provider interface) -> Email (SMTP via `MailProvider`) -> None.
- **Missing Contact Grace:** If guest has neither WhatsApp nor Email, skip quietly and flag stay as `"No contact for reminders"`.
- **Quiet Hours:** Default 06:30 to 21:30 IST. If a reminder falls during quiet hours, it is held until quiet hours end (except Step 4 overdue alert).
- **Guest Preference:** Respect per-guest `do_not_message` flag.
- **DPDP Act / Privacy Compliance:**
  - *No Marketing Content:* Strict transactional reminders only. Comment: `// TODO: CONFIRM WITH LAWYER (DPDP / consent)`.
  - *Minimal PII:* Includes only lead guest's first/last name, hotel name, room number (in direct guest message only), check-out date/time, reception phone, and secure link.
  - *Never Disclosed:* No Aadhaar/ID numbers, no companion guest details, no other stays' financial data, no internal notes.
- **Bilingual Message Templates (English & Hindi):**
  - Stored in Settings with placeholders: `{guest_name}`, `{hotel_name}`, `{check_out_date}`, `{check_out_time}`, `{room}`, `{reception_phone}`, `{late_policy}`, `{request_link}`.
  - English: *"Dear {guest_name}, check-out from Room {room} is tomorrow at {check_out_time}..."*
  - Hindi: *"नमस्ते {guest_name}, कमरा {room} से चेक-आउट कल सुबह {check_out_time} बजे निर्धारित है..."*

#### 3.3 Secure Extension & Late Check-Out Request Portal
- **Secure Token Link:** `{request_link}` maps to `/request-extension/:token`.
- **Security Specifications:**
  - Token generated via `crypto.randomBytes(32).toString('hex')`.
  - Tied to a single stay; expires automatically at check-out time (+15m grace).
  - Rate-limited: Maximum 5 submissions per 15 minutes per token.
  - Never uses IP address for authentication or identification.
- **Guest Experience:**
  - Clean mobile-responsive web form.
  - Guest chooses requested check-out date or requested late check-out time + optional note.
  - **Does NOT modify the stay directly:** Submitting creates a pending `ExtensionRequestRecord` and triggers an urgent staff Alarm (`extension_request`, normal priority) with action buttons: `Confirm`, `Hold`, `Decline`.
  - Guest sees live request status on the page ("Request Sent", "Under Review", "Approved").
  - On decision: Guest receives WhatsApp/Email confirmation with updated time and fee (if any).
- **Food Ordering Portal Integration:**
  - If guest is verified in the room food portal ([`GuestPortalPage.tsx`](file:///c:/Hotelstaffmanagment/apps/web/src/pages/GuestPortalPage.tsx)), display an informational banner:
    `"Check-out tomorrow at 9:30 AM · [Request Extension or Late Check-Out]"`
  - The rest of the food portal remains strictly food and dining.

#### 3.4 Staff Alarms & Notifications
- **Evening Before (17:00 IST):** "Tomorrow's Departures" summary alarm to Reception and Housekeeping. Same-day room turnovers (arrival scheduled for the same room tomorrow) highlighted as `PRIORITY TURNOVER`. Manager receives total count.
- **Morning of Check-Out (06:30 IST):** "Today's Check-Outs" roster dispatched to Reception and Housekeeping.
- **Check-Out Time + 15 Minutes:** "Overdue Check-Out, Room X" alarm raised for Reception.
  - Actions on Alarm: `Call Room`, `Extend Stay`, `Charge Late Fee`, `Mark Checked Out`, `Snooze 15m`.
  - After 60 minutes still overdue: Automatically escalate urgency to `critical` and target `manager` role.
  - Same-day arrival pending for that room: Immediately elevate alarm to `critical` with visual warning.
- **Housekeeping Advance Notice:** Advance turnover list sent 2 hours before check-out so staff can stage linens. Standard `checkout_clean` task and alarm dispatched upon actual checkout.
- **Dashboard Enhancements:**
  - "Going to Vacate Rooms" card updated with dynamic color badges:
    - **Green:** Departure > 2 hours away.
    - **Amber:** Departure within 2 hours.
    - **Red:** Overdue (minutes overdue displayed with alert icon).
  - Chronological sort by departure time.
  - Quick action buttons: `Check-out` and `Extend`.
  - Overview KPI counters: `Departures Today` and `Overdue Departures`.
- **Calendar Overdue Alerts:** Tape chart shows red indicator on rooms occupied past checkout blocking same-day or next-day reservations.

#### 3.5 Reliable Job Scheduling & Idempotency (pg-boss + Recovery)
- **pg-boss Integration:**
  - On stay creation or stay date update, schedule jobs in pg-boss with key `checkout-reminder-${stayId}-${step}-${dueTimestamp}`.
  - On stay date change or cancellation: Cancel existing jobs for the stay and reschedule in a single atomic database operation.
- **Recovery Sweeper (Cron / Background Runner):**
  - Runs every 5 minutes.
  - Scans `checkout_reminders` for any reminder whose `due_at <= now` and status is `queued` or missed due to server downtime.
  - Checks if stay is still active (`status === 'active'`).
  - Sends reminder, preventing duplicate dispatches by checking `sent_at`.
- **Audit Table (`checkout_reminders`):**
  - Stores: `id`, `stay_id`, `step`, `channel`, `due_at`, `sent_at`, `status` (`queued | sent | skipped | failed`), `error_summary`, `message_id`, `created_at`.
  - Displayed in Stay Folio / Reminder History tab.
  - Transient errors retry with exponential backoff (1m, 5m, 15m); permanent errors raise a Reception alarm.

---

### Part 4: Settings (Settings > Check-out and Reminders)

Add a new dedicated tab **"Check-out & Reminders"** to [`SettingsPage.tsx`](file:///c:/Hotelstaffmanagment/apps/web/src/pages/SettingsPage.tsx):

1. **Stay Policy Configuration:**
   - Standard Check-In Time (default `12:00 PM`) and Check-Out Time (default `09:30 AM`).
   - Minimum stay (default `1 night`) and Maximum stay (default `30 nights`).
   - Day-use toggle (default: OFF).
   - Open-stay walk-in toggle (default: OFF; requires expected date when enabled).
   - Early check-out policy: "Charge full booked tariff" vs. "Refund unused nights per policy".
2. **Late Check-Out Fee Bands:**
   - Band 1 (e.g. up to 12:00 PM): Free / Flat Fee (e.g. ₹500).
   - Band 2 (e.g. 12:00 PM to 15:00 PM): Half-day charge (50% of night).
   - Band 3 (e.g. after 15:00 PM): Full-day charge (100% of night).
   - Manager approval threshold amount.
3. **Guest Reminder Steps:**
   - Steps 1, 2, 3, 4 toggle switches (Enable/Disable).
   - Trigger times and offsets (e.g. 18:00 eve before, 07:30 morning, -30m, +15m overdue).
   - Channel priority selection (WhatsApp first, Email fallback).
   - Quiet hours start (`21:30`) and end (`06:30`).
   - Overdue grace period (default `15 minutes`).
   - Guest request link toggle (Enable/Disable guest extension web portal).
4. **Staff Alert & Escalation Times:**
   - Evening departure roster dispatch time (`17:00`).
   - Morning departure roster dispatch time (`06:30`).
   - Housekeeping advance heads-up offset (`2 hours before`).
   - Overdue manager escalation delay (`60 minutes`).
5. **Bilingual Message Template Editor & Live Preview:**
   - Tabs for English and Hindi templates for each step.
   - Placeholder reference pills: `{guest_name}`, `{hotel_name}`, `{check_out_date}`, `{check_out_time}`, `{room}`, `{reception_phone}`, `{late_policy}`, `{request_link}`.
   - Interactive Live Preview box displaying realistic rendered text with sample data.
6. **Role Guard & Audit:**
   - Accessible only by `owner` and `manager`.
   - Editing settings displays warning: *"Changes will apply to future reminders. 4 active stays currently have scheduled reminders."*
   - Saves record to `setting_history` and `audit_logs`.

---

### Part 5: Data Models and Security Architecture

#### 5.1 Database Entity Extensions in `MemoryDbClient` & Postgres Schema
```typescript
// Extended StayRecord
export interface StayRecord {
  id: string;
  group_booking_id: string;
  room_id: string;
  room_number: string;
  rent_per_night_paise: number;
  discount_value: number;
  discount_type: "flat" | "%" | "manager_courtesy";
  gst_inclusive: boolean;
  gst_percent: number;
  check_in_date: string;
  check_out_date: string;
  check_in_at: string;             // ISO datetime in IST (e.g. 2026-11-29T12:00:00+05:30)
  expected_check_out_at: string;   // ISO datetime in IST (e.g. 2026-11-30T09:30:00+05:30)
  actual_check_out_at?: string;    // ISO datetime when actually checked out
  nights: number;                  // Integer stay length
  late_checkout_time?: string;     // Overridden checkout time if applicable
  late_checkout_fee_paise?: number;
  late_checkout_approved_by?: string;
  late_checkout_reason?: string;
  do_not_message?: boolean;        // Guest communication opt-out flag
  status: "active" | "checked_out";
  created_at: string;
  updated_at: string;
}

// Stay Changes Record
export interface StayChangeRecord {
  id: string;
  stay_id: string;
  changed_by: string;
  change_type: "extension" | "early_checkout" | "late_checkout" | "date_correction";
  old_check_out_at: string;
  new_check_out_at: string;
  nights_delta: number;
  fee_paise: number;
  tax_paise: number;
  reason: string;
  manager_override: boolean;
  created_at: string;
}

// Check-Out Reminder Record
export interface CheckoutReminderRecord {
  id: string;
  stay_id: string;
  step: 1 | 2 | 3 | 4;
  channel: "whatsapp" | "email";
  due_at: string;
  sent_at?: string;
  status: "queued" | "sent" | "skipped" | "failed";
  skip_reason?: "quiet_hours" | "do_not_message" | "no_contact" | "already_checked_out";
  error_summary?: string;
  message_id?: string;
  created_at: string;
}

// Extension Request Record
export interface ExtensionRequestRecord {
  id: string;
  stay_id: string;
  token: string;
  requested_check_out_date?: string;
  requested_check_out_time?: string;
  guest_notes?: string;
  status: "pending" | "approved" | "declined" | "expired";
  decided_by?: string;
  decision_reason?: string;
  created_at: string;
  expires_at: string;
}
```

#### 5.2 Security & DPDP Compliance Controls
- **Endpoint Authorization:** All modification endpoints enforce `requireAuth` and `requirePermission`. Waiter, cook, and housekeeping roles receive HTTP 403 Forbidden on stay modifications and settings updates.
- **Cryptographic Token Security:** Extension tokens use 256-bit cryptographically secure entropy, expire strictly at departure time, and reject reuse after resolution.
- **Rate-Limiting:** Public token submission endpoints enforce rate-limiting (5 requests / 15 minutes per token) to prevent spamming reception alarms.
- **Zero IP Sniffing:** Extension request verification relies entirely on token validation, never client IP addresses.
- **PII Containment:** Reminder messages are scrubbed of identity documents, companion guest names, and cross-stay details.

---

## 4. Verification & Testing Strategy

### 4.1 Vitest Unit & Integration Test Suite (`apps/api/test/checkout-reminders.test.ts`)
Write comprehensive tests validating every core requirement:
1. **Check-In Dates & Nights Math:**
   - Default dates: today and tomorrow in IST. Check-out time set to 09:30 AM from Settings.
   - Bidirectional recalculation: changing nights shifts check-out date; changing check-out date recalculates nights.
   - Quick buttons: `+1 night`, `+2 nights`, `+1 week (+7d)` accurately compute dates.
2. **Date Validation Guards:**
   - Check-out equal to or before check-in -> 400 Bad Request with inline error.
   - Past check-in date -> rejected.
   - Exceeding maximum stay (30 nights) -> rejected.
   - Missing check-out date on walk-in -> rejected.
   - Day-use validation (0 nights allowed only when setting enabled).
3. **Availability & Concurrency Checks:**
   - Attempting check-in into a date range overlapping a confirmed reservation triggers conflict warning.
   - Shorten stay adjusts to available boundary.
   - Manager override with reason succeeds and raises priority front desk alert.
   - Concurrency: two simultaneous requests for overlapping dates on the same room result in exactly one succeeding and one receiving HTTP 409 Conflict.
4. **Group Check-In Multi-Date Scenarios:**
   - Group booking with 3 rooms where Room 1 is 1 night, Room 2 is 3 nights, and Room 3 is 7 nights.
   - Individual tariffs, GST slabs, and group totals calculated accurately.
   - Final invoice reflects room-specific stay dates.
5. **Stay Modifications (Extension, Early, Late):**
   - Extend stay re-checks calendar availability, recalculates price, posts folio charge, and reschedules reminder jobs.
   - Early check-out settles bill per policy (charge as booked vs refund) and cancels remaining reminders.
   - Late check-out applies fee based on fee band and requires manager approval above threshold.
6. **Reminder Timing & Logic (IST Simulated Timers):**
   - Multi-night stay schedules Step 1 (eve before 18:00), Step 2 (morning 07:30), Step 4 (overdue +15m).
   - One-night stay checking in today skips Step 1 evening reminder.
   - Checked-out stay receives zero subsequent reminders.
7. **Idempotency & Sweeper Recovery:**
   - Repeated runs of reminder scheduler do not generate duplicate messages.
   - Sweeper recovers missed due reminders after simulated server downtime without re-sending sent reminders.
8. **Contact & Policy Edge Cases:**
   - Guest with no mobile and no email: skips sending quietly, records status as `skipped`, and flags stay as "No contact for reminders".
   - Quiet hours: messages during quiet hours are held until 06:30.
   - `do_not_message` flag: completely suppresses guest reminders.
9. **Template Rendering & Injection Sanitization:**
   - Templates render placeholders correctly in English and Hindi.
   - Malicious guest names (e.g. `<script>`, SQL injection strings) are sanitized.
10. **Secure Extension Request Portal:**
    - Valid token allows viewing stay details and submitting request.
    - Expired token rejected.
    - Token rate limit enforced.
    - Submitting creates pending request and normal priority alarm; does not alter stay until reception acts.
11. **Staff Alarms & Escalation:**
    - Overdue room alarm created at checkout + 15m.
    - Atomic claim succeeds for first staff; duplicate claim rejected with HTTP 409.
    - After 60 minutes overdue, alarm escalates to manager.
    - Same-day arrival in overdue room triggers immediate critical alert.
12. **RBAC Permission Verification:**
    - Waiter, Cook, Housekeeping forbidden from editing stay dates or reminder settings.

### 4.2 Playwright E2E Tests (`tests/checkout-reminders.spec.ts`)
- Automated browser testing at:
  - **Desktop Viewport:** 1280 x 800
  - **Mobile Viewport:** 375 x 667 (iPhone SE profile)
- Scenario:
  1. Login as reception staff.
  2. Perform walk-in check-in selecting check-in date/time, checkout date (2 nights), using quick button `+1 night`.
  3. Verify availability check passes and summary shows correct tariff and GST.
  4. View Dashboard floor view and verify tooltip displays expected check-out date and time.
  5. Check "Going to Vacate Rooms" card and verify color badge and countdown.
  6. Navigate to Folio and extend stay by 1 night; verify reminder schedule updates.
  7. Simulate overdue check-out and verify overdue alert, atomic claim, and action options.
  8. Login as manager and inspect Settings > Check-out and Reminders tab.

---

## 5. Artifacts and Final Report Deliverables

Upon completion of execution, the following deliverables will be provided:
1. **Root Cause Analysis Summary:** Explaining the missing date picker on the check-in screen.
2. **Screenshots:**
   - Check-In screen with check-out date picker, quick buttons, and group date sync (Desktop & Mobile).
   - Availability conflict warning dialog with the 3 resolution choices.
   - Settings > Check-out & Reminders tab with template editors and live preview (Desktop & Mobile).
   - Dashboard "Going to Vacate Rooms" list with color badges and overdue alert.
3. **Sample Stay Reminder Timeline:** Full simulated schedule for a 3-night stay illustrating exact timestamps, channels, and message payloads.
4. **Test Results:** Complete passing output from Vitest and Playwright suites.

---

> [!IMPORTANT]
> **Awaiting User Approval:** We are ready to proceed with implementation immediately upon receiving your **"GO"**.
