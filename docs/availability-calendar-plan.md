# Availability Calendar, Website Booking Decisions & Date Alerts Plan

> **System Scope:** Booking State Machine, Website Decisions (Confirm/Cancel), 16-Room Tape Chart & Month Calendar, Date Alerts Engine, and Test Data Audited Sanitization  
> **Target System:** Hotel Coastal View Manage by Ani's (Mandarmani, West Bengal)  
> **Status:** Pending Review — Awaiting User "GO"  
> **Author:** DeepMind Antigravity Agent  
> **Date:** November 2026  

---

## 1. Problem Investigation & Evidence: Auto-Confirmed Website Bookings

### 1.1 The Symptom
In the **Reservations & Website Bookings** modal (`DashboardPage.tsx`) and the **Reservations** table (`ReservationsPage.tsx`), website bookings (such as reference `BK-20261128-E1C2`) were observed arriving already marked as **"Confirmed"** with an allocated room (e.g. **Room 203**). Furthermore, staff were able to check in guests directly without explicit manager or reception confirmation.

### 1.2 Root Cause Analysis & Code Evidence

After a thorough audit of the backend routes, database client, and test runners, five distinct root causes were identified:

1. **Premature Room Allocation and Hard Exclusion Hold in `createWebsiteReservation`**  
   *File:* [`apps/api/src/db/client.ts`](file:///c:/Hotelstaffmanagment/apps/api/src/db/client.ts#L3946-L4040)  
   *Evidence:* In the website intake handler:
   ```typescript
   // apps/api/src/db/client.ts lines 3949-3972
   const availableRooms = roomsOfType.filter(room => this.isRoomAvailableForStay(room.id, payload.checkInDate, payload.checkOutDate));
   if (availableRooms.length === 0) { ... }
   const allocatedRoom = availableRooms[0]; // <-- Auto-selects room without human decision!

   // apps/api/src/db/client.ts lines 4026-4036
   const reservationRoom: ReservationRoomRecord = {
     id: rrId,
     reservation_id: resId,
     room_id: allocatedRoom.id,
     check_in_date: payload.checkInDate,
     check_out_date: payload.checkOutDate,
     rate_per_night_paise: baseRatePaise,
     gst_rate_percent: gstRate,
     status: "confirmed", // <-- Hard-coded as 'confirmed'!
     created_at: now
   };
   this.data.reservationRooms.push(reservationRoom);
   ```
   Even though `reservation.status` was labeled `pending_confirmation`, the associated `reservationRooms` row was set to `confirmed` with an assigned `room_id`. Because `isRoomAvailableForStay` checks `["held", "confirmed", "checked_in"].includes(rr.status)`, this room was immediately blocked in the calendar and exclusion constraint.

2. **Route Ingestion Bifurcation in `website.router.ts`**  
   *File:* [`apps/api/src/modules/integrations/website.router.ts`](file:///c:/Hotelstaffmanagment/apps/api/src/modules/integrations/website.router.ts#L116-L165)  
   *Evidence:* The public webhook `POST /api/v1/integrations/website/bookings` branched based on request headers:
   ```typescript
   if (req.headers["x-workflow"] === "review" || req.headers["x-online-booking"] === "true" || payload.status === "new" || req.query.workflow === "review") {
     const booking = db.createOnlineBookingRequest(...);
   } else {
     const booking = db.createWebsiteReservation(...); // <-- Bypasses pending review queue
   }
   ```
   Direct calls from website clients lacking the review header bypassed the `online_booking_requests` pending workflow entirely and directly generated an auto-allocated reservation.

3. **E2E Playwright Automation Residual State (`BK-20261128-E1C2`)**  
   *File:* [`scripts/e2e-online-bookings.ts`](file:///c:/Hotelstaffmanagment/scripts/e2e-online-bookings.ts#L91-L162) and [`apps/api/coastal_view.json`](file:///c:/Hotelstaffmanagment/apps/api/coastal_view.json#L2813-L2824)  
   *Evidence:* In `scripts/e2e-online-bookings.ts`, the automated Playwright test posted an intake request for guest Ananya Mukherjee (`PW-DESK-1795857655551`), logged in as reception, immediately invoked the auto-assign action, and submitted `/accept`:
   ```json
   // Audit entry aud_f6755e1b-ee27-4867-a2d5-c625f302e489
   {
     "user_id": "usr_reception",
     "action": "online_booking:accepted",
     "entity_id": "BK-20261128-E1C2",
     "after_state": "{\"assignedRoomId\":\"rm_203\",\"reservationId\":\"res_7a9a0176-0c67-41e1-88c1-6980fc80cc0c\"}",
     "reason": "Booking request accepted by Siddharth Roy. Room 203 allocated."
   }
   ```
   This script generated `res_7a9a0176-0c67-41e1-88c1-6980fc80cc0c` with `status: "confirmed"` and room 203 directly into the persisted database `coastal_view.json`.

4. **Premature "Check-in Guest" Button in Frontend UI**  
   *File:* [`apps/web/src/pages/DashboardPage.tsx`](file:///c:/Hotelstaffmanagment/apps/web/src/pages/DashboardPage.tsx#L1571-L1596)  
   *Evidence:* In the "📅 Reservations & Website Bookings" modal, the "Check-in Guest" button was rendered without checking whether `res.status === "confirmed"`:
   ```tsx
   <Button
     size="sm"
     variant="primary"
     className="text-xs bg-[#17583a] hover:bg-emerald-800 text-white font-bold"
     onClick={() => {
       setReservationsModalOpen(false);
       navigate("/checkin", { state: { reservation: { id: res.id, assignedRoomNumber: res.rooms?.[0]?.roomNumber ... } } });
     }}
   >
     Check-in Guest
   </Button>
   ```
   This allowed reception staff to initiate check-in for pending or unconfirmed reservations directly from the dashboard.

5. **Lack of Status Guard in Check-In Completion Endpoint**  
   *File:* [`apps/api/src/modules/checkin/checkin.router.ts`](file:///c:/Hotelstaffmanagment/apps/api/src/modules/checkin/checkin.router.ts#L275-L350) and [`apps/api/src/db/client.ts`](file:///c:/Hotelstaffmanagment/apps/api/src/db/client.ts#L1630-L1640)  
   *Evidence:* `db.completeCheckin` verified that the room was clean and free of conflicts, but never validated that the linked `reservation.status` was strictly `"confirmed"`. An unconfirmed reservation could be submitted to `/api/v1/checkin/complete` and converted into an active stay.

### 1.3 Invariant Architecture Corrections
- **All Website Bookings Arrive as `pending`**: Every website booking creates a record in `pending` state with NO room allocation in `reservation_rooms`.
- **Suggested Room is ONLY a Suggestion**: The suggested room (e.g. Deluxe Room 203) is displayed as an advisory suggestion in the intake panel. It holds **zero** lock on the room and does **not** engage the PostgreSQL exclusion constraint.
- **Check-in Prohibition**: Staff cannot check in any booking whose status is not strictly `confirmed`. All UI buttons ("Check-in") are disabled/hidden for non-confirmed bookings, and the server rejects check-in attempts on unconfirmed reservations with HTTP 400 Bad Request.

---

## 2. Test Data Audit & Safe Deletion Strategy

### 2.1 Audit Findings in `coastal_view.json`
An audit of `coastal_view.json` discovered 6 confirmed reservations and 11 online booking requests originating from development runs and test scripts:
- **Test References:** Prefix `PW-DESK-*` (Playwright Desktop tests), `PW-MOBI-*` (Playwright Mobile tests), `WEB-DEMO-2026`
- **Guest Profiles:** Ananya Mukherjee (`9830099901`, `ananya.m@example.com`), Vikramaditya Roy (`9830077702`, `vikram.roy@example.com`), Priya Sharma (`9876543210`, `priya.sharma@example.com`)
- **Affecting Rooms:** 101, 102, 103, 105, 106, 203
- **Future Test Dates:** Stays recorded for 2026-12-25 to 2026-12-27 and far-future dates 2028-05-10 to 2028-05-12.

### 2.2 Test Data Flagging (`is_test: true`)
A database migration will mark all records containing:
- `external_reference LIKE 'PW-%'` or `external_reference LIKE 'WEB-DEMO%'`
- `guest_email LIKE '%@example.com'`
- `booking_reference` created during test suites
with a flag `is_test: true`.

### 2.3 Frontend "Hide Test Data" Filter
- Add a persistent toggle switch **"Hide test data"** (enabled by default) to:
  - Reservations List (`ReservationsPage.tsx`)
  - Online Bookings Inbox (`OnlineBookingsPage.tsx`)
  - Dashboard "Reservations & Website Bookings" window (`DashboardPage.tsx`)
  - Availability Calendar (Tape Chart & Month View)
- Staff can toggle this off to inspect test fixtures during QA, but in production operation it remains cleanly hidden.

### 2.4 Safe, Audited Pre-Launch Cleanup Script (`scripts/cleanup-test-data.ts`)
A dedicated, audited CLI script will be added:
- **Safety Features:**
  - Dry-run mode (`--dry-run`) reports matching records without deleting.
  - Automated timestamped backup of `coastal_view.json` (or PostgreSQL dump) created before any deletions.
  - Explicit confirmation prompt (`--confirm-delete`) required to execute.
  - Deletes only records where `is_test === true` or reference matches test patterns.
  - Cleans cascading artifacts: `reservation_rooms`, `online_booking_requests`, `booking_status_history`, `pre_arrival_links`, `booking_messages`, `alarms`, and test `guests`.
  - Generates an immutable audit log entry in `audit_logs` specifying who executed the cleanup and how many records were purged.

---

## 3. Server-Enforced Booking State Machine

### 3.1 State Diagram

```mermaid
stateDiagram-v2
    [*] --> pending: Website / Manual Intake
    pending --> confirmed: Staff Confirm (Room Assigned & Exclusion Locked)
    pending --> rejected: Staff Reject (Reason Required)
    pending --> expired: SLA Breach / 24h Window
    pending --> cancelled: Cancelled by Guest / Staff
    confirmed --> checked_in: Reception Check-In (Today Only, Clean Room)
    confirmed --> cancelled: Staff / Manager Cancel (Policy + Refund Flag)
    confirmed --> no_show: 24h Past Arrival Date Without Check-in
    checked_in --> checked_out: Folio Settled & Keys Returned
    checked_out --> [*]
    rejected --> [*]
    expired --> [*]
    cancelled --> [*]
    no_show --> [*]
```

### 3.2 State Rules & Invariants
| State | Holds Room? | Checked In Allowed? | Transitions Allowed | Audit Requirement |
|---|---|---|---|---|
| `pending` | **NO** (Unless Hold setting is ON) | **NO** | `confirmed`, `rejected`, `expired`, `cancelled` | Logged on arrival & intake |
| `confirmed` | **YES** (Exclusion constraint active) | **YES** (Only if date == today and room available) | `checked_in`, `cancelled`, `no_show` | Requires user, room, rate, and timestamp |
| `checked_in` | **YES** (In-house guest stay) | N/A (Already in house) | `checked_out` | Front-desk staff user & time |
| `checked_out` | **NO** (Room set to dirty for housekeeping)| N/A | Terminal | Billed invoice reference logged |
| `cancelled` | **NO** (Dates freed immediately) | **NO** | Terminal | Reason mandatory; manager required if confirmed |
| `rejected` | **NO** | **NO** | Terminal | Reason mandatory |
| `expired` | **NO** | **NO** | Terminal | System timer reason logged |
| `no_show` | **NO** | **NO** | Terminal | Manager authorization logged |

Every state change writes an append-only row to `booking_status_history`:
- `id`, `booking_reference`, `reservation_id`, `from_status`, `to_status`, `changed_by_user_id`, `changed_by_user_name`, `changed_at`, `reason`, `metadata`.

---

## 4. Website Booking Decision Panels (Confirm & Cancel)

Confirm and Cancel actions will be accessible directly on:
1. Every pending website booking card in the **Online Bookings** section (`/online-bookings`).
2. The **Reservations & Website Bookings** dashboard modal (`DashboardPage.tsx`).
3. The **Reservations Page** table (`ReservationsPage.tsx`).
4. The **Availability Calendar** booking click popover.

### 4.1 The CONFIRM Panel
Clicking **Confirm** opens a dedicated modal panel:
- **Header:** Guest Full Name, Phone (with WhatsApp link), Email, Booking Reference, Source (`Website`).
- **Stay Parameters:** Exact Check-in Date, Check-out Date, Nights Count, Pax (Adults, Children).
- **Price Breakdown (CA GST Engine):**
  - Room base rate per night
  - Subtotal room rent
  - CGST + SGST (12% for base rate < ₹7,500; 18% if >= ₹7,500)
  - Grand total
  - Advance payment status (Verified UPI/Gateway reference or Pay at Hotel)
- **Date-Specific Interactive Room Picker (16 Rooms):**
  - Query: Live database exclusion check for the requested stay daterange `[checkInDate, checkOutDate)`.
  - Selectable rooms: Only rooms free for the **entire stay** (e.g. 101, 102, 203).
  - Greyed-out rooms: Displays exact reason badge (`Booked 25-27 Dec`, `Blocked by Manager`, `Under Maintenance`). Free-text room entry is strictly disabled.
  - Room Type Match Indicator: Highlights rooms matching the guest's requested type (`Deluxe Room`).
- **Action Buttons:**
  - `Auto-pick Best Room`: Automatically selects the lowest-floor, cleanest available room matching requested type.
  - Manual Room Selection: Click any free room tile.
  - Room Type Switch (Upgrade/Downgrade): If selecting a room of a different type, an upgrade/downgrade reason dropdown and text note are mandatory, and pricing automatically recalculates.
- **Single Atomic Transaction Execution:**
  - Performs atomic exclusion constraint check on `reservation_rooms` + `room_blocks`.
  - Creates or confirms `reservations` and `reservation_rooms` row.
  - Updates `booking_status_history`.
  - Sends email & WhatsApp confirmation vouchers with PDF link.
  - Generates pre-arrival ID verification token.
  - Notifies reception and housekeeping of arrival day.
- **Race Condition / Concurrency Guard:**
  - If two staff attempt to confirm the same booking or allocate the last room concurrently: the first transaction commits; the second fails gracefully with `409 Conflict`: *"Already handled by <Staff Name>"* or *"Room was just taken by another guest"*, and reloads the room picker.

### 4.2 The CANCEL Panel
Clicking **Cancel** opens a confirmation panel:
- **Reason Code (Required):**
  - Dropdown options: `Guest Request (Phone/Email)`, `Invalid Contact / Suspected Fraud`, `Duplicate Booking`, `Customer Payment Failed`, `Hotel Maintenance / Capacity Issue`, `Other`.
  - Mandatory text note explaining the cancellation.
- **Refund Approval Flagging:**
  - If advance payment was captured, the booking is flagged for `Refund Pending` in the billing module in accordance with the cancellation policy snapshot.
- **Execution:**
  - Releases room dates immediately.
  - Updates status to `cancelled`.
  - Sends guest cancellation notification (SMS/WhatsApp/Email).
  - Keeps booking visible in "Cancelled" filters for accounting auditability.
  - Cancelling an already `confirmed` booking requires Manager or Owner role (`requirePermission(PermissionCode.RESERVATIONS_MANAGE)`).

### 4.3 "Hold Dates for Pending Requests" Setting
- New system setting: `hold_pending_requests` (Boolean, default: `false`).
- Configurable hold duration: `pending_hold_hours` (Number, default: `2` hours).
- When `false`: Pending website requests do not block rooms. Multiple guests can request the same dates until staff confirms.
- When `true`: A pending request places a soft temporary hold for `N` hours.
- Visual display: The calendar Tape Chart clearly visualizes whether the hold is active via striped orange bars and a legend toggle.

### 4.4 Waiting Timer & SLA Alarm Engine Escalation
- Real-time client timer badge on all pending requests (e.g. `⏳ 8m waiting`).
- At 15 minutes without decision:
  - System raises a normal-priority alarm in the front-desk bell and dashboard banner.
- At 30 minutes without decision:
  - Alarm escalates to critical, triggering audio chime on Station tablets and sending push notifications to managers.

---

## 5. Availability Calendar Architecture

The Availability Calendar is a major new module designed for high-density, real-time inventory management. It is restricted to **Owner, Manager, and Reception** roles only.

### 5.1 Access Points
1. **Sidebar Navigation:** New primary nav item **"📅 Availability Calendar"** with real-time occupancy badge.
2. **Dashboard Tile:** New interactive summary tile showing today's occupancy (e.g. `14/16 Rooms · 88%`) and click-to-open calendar.
3. **Route:** `/calendar` (protected by server-side RBAC).

### 5.2 View A: Tape Chart (Timeline Room Grid)
The Tape Chart provides a timeline grid of all 16 rooms:

```
+--------------------------------------------------------------------------------------------------------+
| 📅 AVAILABILITY CALENDAR · MANDARMANI                           [Today] [< Nov 2026 >] [14d|30d|60d]   |
+--------------------------------------------------------------------------------------------------------+
| Filters: [All Floors v] [All Types v] [All Sources v] [Search guest/room...]  [_] Show Pending Requests |
+--------------------------------------------------------------------------------------------------------+
| ROOM          | 25 Fri (TODAY) | 26 Sat        | 27 Sun        | 28 Mon        | 29 Tue        | ...   |
+---------------+----------------+---------------+---------------+---------------+---------------+-------+
| GROUND FLOOR  |                |               |               |               |               |       |
| 101 · Deluxe  | [=== In-House: R. Sen (Checked-in) ===]        | [ Available ] | [ Available ] |       |
| 102 · Deluxe  | [ Available ]  | [=== BK-19AE: A. Roy (Confirmed) ===]         | [ Available ] |       |
| 103 · Deluxe  | [=== BK-B32E: Confirmed ===============================]        | [ Available ] |       |
| 104 · Deluxe  | [ Available ]  | [ Available ] | [ Available ] | [ Available ] | [ Available ] |       |
| 105 · Deluxe  | [ Maintenance: AC Repair ]====================] | [ Available ] | [ Available ] |       |
| 106 · Deluxe  | [ Available ]  | [ Available ] | [ Available ] | [ Available ] | [ Available ] |       |
| 107 · Deluxe  | [=== Manager Block: Owner Use ===============] | [ Available ] | [ Available ] |       |
+---------------+----------------+---------------+---------------+---------------+---------------+-------+
| FIRST FLOOR   |                |               |               |               |               |       |
| 201 · Super D | [ Available ]  | [ Available ] | [ Available ] | [ Available ] | [ Available ] |       |
| 202 · Super D | [ Available ]  | [ Available ] | [ Available ] | [ Available ] | [ Available ] |       |
| 203 · Super D | [// Pending: Ananya M (Web) //]                | [ Available ] | [ Available ] |       |
| 204 · Super D | [ Available ]  | [ Available ] | [ Available ] | [ Available ] | [ Available ] |       |
| 205 · Super D | [ Available ]  | [ Available ] | [ Available ] | [ Available ] | [ Available ] |       |
| 206 · Suite   | [=== In-House: D. Miller (Checked-in) =======] | [ Available ] | [ Available ] |       |
| 207 · Suite   | [ Available ]  | [ Available ] | [ Available ] | [ Available ] | [ Available ] |       |
| 208 · Suite   | [ Available ]  | [ Available ] | [ Available ] | [ Available ] | [ Available ] |       |
| 209 · Suite   | [ Available ]  | [ Available ] | [ Available ] | [ Available ] | [ Available ] |       |
+---------------+----------------+---------------+---------------+---------------+---------------+-------+
| LEGEND: [■ Available] [■ Confirmed] [▨ Pending] [■ In-House] [■ Blocked] [■ Maintenance] [■ Conflict]  |
+--------------------------------------------------------------------------------------------------------+
```

#### Visual Encoding & Color Invariants:
| Status | Background Color | Visual Pattern | Text Label & Icon |
|---|---|---|---|
| **Available** | Soft Emerald Green (`#ecfdf5`) | Clean cell | `Free` · Checkmark icon |
| **Confirmed** | Deep Royal Blue (`#1d4ed8`) | Solid bar | Guest Name, Ref, `✓ Confirmed` |
| **Pending Request** | Warm Amber Orange (`#f59e0b`)| Diagonal stripes (`stripe-amber`) | Guest Name, `⏳ Pending`, Source badge |
| **In-House Guest** | Regal Purple (`#7e22ce`) | Solid bar with avatar | Guest Name, Room, `🔑 In-House` |
| **Manager Block** | Slate Grey (`#475569`) | Matte texture | Reason label (e.g. `Owner Use`), Lock icon |
| **Maintenance** | Dark Burnt Orange (`#c2410c`) | Hatch pattern | Issue label (e.g. `AC Repair`), Wrench icon |
| **Conflict / Alert** | Crimson Red Border (`#dc2626`) | 2px pulsing border | Alert icon `⚠️`, Conflict description |

- **Multi-signal accessibility:** Color is never the sole indicator. Every cell features text labels, status icons, and source channel badges (`[Web]`, `[Desk]`, `[Phone]`, `[Corp]`).
- **Date Highlights:** Today's column is highlighted with an accent border; Saturday and Sunday columns have subtle background shading.

### 5.3 View B: Month View
- Calendar grid displaying every day of the selected month.
- Each date card contains:
  - Occupancy metric: e.g. `14/16 Rooms Booked` (88%).
  - Horizontal fill bar (Color: Green <60%, Amber 60-80%, Red >80%).
  - Arrival & departure counters: `3 In · 2 Out`.
  - Alert badges: E.g., `⚡ Nearly Full`, `⚠️ Conflict`.
- **Day-Click Popover / Side Drawer:**
  - Clicking any date reveals the day's full roster:
    - **Arrivals:** Guest names, room numbers, ETA, ID status, and check-in button.
    - **Departures:** Guest names, room numbers, balance due, checkout button.
    - **Stay-Overs:** Current in-house guests continuing their stay.
    - **Available Rooms:** Break-down of free rooms by type (e.g. 2 Deluxe, 1 Super Deluxe, 1 Suite).

### 5.4 Mobile & Tablet Responsive Layout (<768px)
- **Day-by-Day Feed:** Vertically scrollable agenda card for each day highlighting arrivals, departures, and free room counts.
- **Horizontal Scroll Tape Chart:** Sticky left room-number column with touch-optimized horizontal panning across dates.
- **Compact Month Grid:** Mini-calendar with occupancy color dots.

### 5.5 Interactive Calendar Actions (All Powered by Central Booking Service)
1. **Click Empty Cell or Drag Across Free Nights:**
   - Opens the **Create Reservation or Block** modal pre-filled with the selected room and date range.
   - Radio toggle: `Guest Reservation` vs `Manager Block`.
   - Block reasons: `Owner Use`, `Routine Maintenance`, `Renovation`, `Special Event`, `Emergency Reserve`.
2. **Click Any Booking Bar:**
   - Opens the quick action popover:
     - View booking summary & balance
     - Confirm / Cancel (for pending requests)
     - Move Room (reassign room with instant exclusion check)
     - Extend / Shorten Stay dates
     - Direct Check-in (enabled ONLY if status is confirmed AND date is today)
     - Print Official Voucher
3. **Drag-and-Drop Move / Date Rescheduling:**
   - Dragging a booking to a different room or new dates displays an interactive preview modal showing:
     - Old dates & room vs New dates & room
     - Price difference (upgrade fee or credit)
     - Any triggered alerts
     - Requires explicit confirmation button. Logs move in `room_change_log` and dispatches guest notification.

---

## 6. Date Alerts Engine

The Date Alerts Engine continuously monitors booking dates, occupancy thresholds, maintenance schedules, and guest records.

### 6.1 The 8 Core Date Alerts
1. **Conflict (Hard Blocker):**
   - Trigger: Attempting to reserve, block, or drag a stay that overlaps an already confirmed booking or in-house guest.
   - Action: **Strictly blocks the action** with an error modal detailing the colliding guest, stay ID, and room number.
2. **Maintenance or Block Over Booked Dates:**
   - Trigger: Manager initiates a maintenance or block period over dates already booked by confirmed guests.
   - Action: Blocks the creation until the conflicting bookings are re-assigned to other rooms with guest consent.
3. **Date Nearly Full / Fully Booked:**
   - Trigger: Occupancy reaches or exceeds configurable threshold (default `80%`), or reaches `100%` (Fully Booked) overall or for a specific room type.
   - Action: Badges on calendar cells, notification to reception to restrict discount rates.
4. **Pending Requests SLA & Inventory Contention:**
   - Trigger: Pending request waiting > 15 minutes, expiring within 2 hours, or **two pending requests competing for the last available room** on the same dates.
   - Action: Surfaces high-priority alert showing both competing requests side-by-side with priority timestamps.
5. **Duplicate Guest / Overlapping Bookings:**
   - Trigger: Same guest phone, email, or name found in multiple bookings on overlapping dates.
   - Action: Flags possible test data or accidental double-booking.
6. **Arrival Readiness & Compliance Alerts:**
   - Trigger:
     - Guest arriving today, but assigned room status is `dirty` or `maintenance`.
     - Guest arriving tomorrow, but room is occupied by a guest with checkout today who has not checked out yet.
     - Confirmed booking arriving within 24 hours with incomplete ID verification.
   - Action: Housekeeping prioritization alert & reception pre-arrival notification.
7. **Unusual Dates Warning:**
   - Trigger:
     - Stay booked > 12 months in advance (e.g. Year 2028 detected in test data).
     - Stay length > 14 nights.
     - Booking created with past check-in dates.
   - Action: Amber flag for manager audit review.
8. **Overbooking Risk on Room Out-of-Service:**
   - Trigger: A room is placed into maintenance, reducing inventory below total confirmed reservations for that room type.
   - Action: Critical alarm to manager to arrange complimentary upgrade or alternative allocation.

### 6.2 Alert Display Surfaces
- **Calendar Surface:** Red outline on affected room-date cells and alert pill in Month View.
- **Side Panel "Date Alerts":** Collapsible right drawer listing all active alerts grouped by date and severity (`Critical`, `Warning`, `Info`).
- **Header Notification Bell:** Unresolved date alerts increment the bell badge counter.
- **Post-Action Summary Dialog:**
  - After any manual confirm, reservation creation, room block, move, or cancellation:
  - System presents a **Summary Dialog** (e.g. *"Room 203 reserved 25 Dec to 27 Dec, 2 nights"*).
  - Displays every alert triggered by the action.
  - The manager must acknowledge or resolve the alerts before closing the dialog.
- **Alert Lifecycle:** Each alert supports `Acknowledge`, `Snooze (1h, 4h, Tomorrow)`, and `Resolve`, with every action recorded in `audit_logs`.

---

## 7. Data Models & PostgreSQL Exclusion Constraint

### 7.1 PostgreSQL Exclusion Constraint
The central guarantee of zero double-bookings is enforced by a PostgreSQL GiST exclusion constraint on the stay date range:

```sql
-- Daterange exclusion constraint ensuring no two confirmed stays or blocks overlap for the same room
ALTER TABLE reservation_rooms
ADD CONSTRAINT exclude_overlapping_room_stays
EXCLUDE USING gist (
  room_id WITH =,
  daterange(check_in_date, check_out_date, '[)') WITH &&
)
WHERE (status IN ('confirmed', 'checked_in', 'held'));

-- Room blocks table sharing the exact same exclusion logic
CREATE TABLE room_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id VARCHAR(50) NOT NULL REFERENCES rooms(id),
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  reason VARCHAR(100) NOT NULL, -- 'owner_use', 'maintenance', 'renovation', 'event', 'other'
  note TEXT,
  created_by VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT check_dates CHECK (check_out_date > check_in_date),
  CONSTRAINT exclude_overlapping_room_blocks
  EXCLUDE USING gist (
    room_id WITH =,
    daterange(check_in_date, check_out_date, '[)') WITH &&
  )
);
```

In the current Node memory/JSON datastore (`client.ts`), the in-memory equivalent `isRoomAvailableForStay` will be enhanced to check `reservationRooms` (`confirmed`, `checked_in`, and conditionally `held`), in-house `stays`, and `room_blocks` in a single pass.

### 7.2 Calendar Alerts Schema (`calendar_alerts`)
```typescript
export interface CalendarAlertRecord {
  id: string;
  alert_type:
    | "conflict"
    | "maintenance_overlap"
    | "nearly_full"
    | "fully_booked"
    | "sla_breach"
    | "competing_requests"
    | "duplicate_guest"
    | "arrival_room_dirty"
    | "arrival_id_pending"
    | "unusual_dates"
    | "overbooking_risk";
  severity: "critical" | "warning" | "info";
  start_date: string;
  end_date: string;
  room_id?: string | null;
  room_number?: string | null;
  booking_reference?: string | null;
  reservation_id?: string | null;
  online_booking_id?: string | null;
  title: string;
  message: string;
  status: "open" | "acknowledged" | "snoozed" | "resolved";
  snoozed_until?: string | null;
  acknowledged_by?: string | null;
  resolved_by?: string | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
}
```

### 7.3 System Settings Additions
- `hold_pending_requests`: boolean (default `false`)
- `pending_hold_hours`: number (default `2`)
- `pending_sla_minutes`: number (default `15`)
- `occupancy_warning_threshold`: number (default `80`)
- `max_advance_booking_months`: number (default `12`)
- `max_stay_nights`: number (default `14`)

---

## 8. Security & Role Permissions

1. **Role-Based Access Control (RBAC):**
   - Calendar endpoints (`/api/v1/calendar/*`) and alerts endpoints (`/api/v1/calendar/alerts/*`):
     - Allowed: `owner`, `manager`, `reception`.
     - Blocked: `waiter`, `cook`, `housekeeping`, `guest` (HTTP 403 Forbidden).
   - Manager blocks and confirmed reservation cancellations:
     - Restricted to: `owner`, `manager`.
2. **Server-to-Server Website Integration:**
   - Website booking intake continues using HMAC-SHA256 signature verification (`X-Signature`), anti-replay timestamp drift guard (`X-Timestamp`), and API Key (`X-Api-Key`).
3. **Audit Logging:**
   - Every Confirm, Cancel, Manual Reservation, Manager Block, Room Move, Date Extension, and Alert Acknowledgement is logged with staff `userId`, timestamp, reason, and IP address.
4. **Guest Privacy & Compliance:**
   - Guests are **never** tracked or identified by IP address. Guest identity is linked strictly via verified mobile phone number, OTP/session token, and regulatory government ID documents stored in the private vault.

---

## 9. Comprehensive Testing Strategy

### 9.1 Unit & Integration Test Suite (`apps/api/test/calendar-booking-decisions.test.ts`)
- **Website Ingestion:** Website booking arrives strictly in `pending` status, assigns no room in `reservation_rooms`, and holds zero dates.
- **Check-in Prohibition:** Calling check-in completion with an unconfirmed booking returns HTTP 400.
- **Confirm Transaction:**
  - Selecting available room sets status to `confirmed` and creates exactly one reservation room record.
  - Generates confirmation voucher and dispatches email/WhatsApp.
- **Concurrency & Race Condition:**
  - Two parallel requests confirming the same pending booking: first succeeds, second fails with clear `Already handled by <name>` message.
  - Simultaneous reception walk-in and online booking confirm for the last room: exactly one succeeds; the second receives a conflict guard error.
- **Cancellation Flow:**
  - Cancelling requires a reason, frees room dates, notifies guest, and marks advance payment for refund approval.
  - Cancelling a confirmed booking requires manager permission and is audit-logged.
- **Exclusion Constraint Rules:**
  - Touching dates (check-out 27th, check-in 27th) allowed.
  - Overlapping dates (check-in 26th when 25-27th booked) rejected.
  - Room blocks over confirmed bookings rejected.
- **Date Alerts Firing & Resolution:**
  - Firing at 80% occupancy threshold.
  - Firing on 15-minute pending SLA breach.
  - Firing on unusual dates (>12 months, e.g. 2028).
  - Resolving alerts clears them from active views.
- **Test Data Filter & Safe Script:**
  - "Hide test data" filter toggles test records.
  - Pre-launch script deletes only `is_test: true` rows and preserves real reservations.
- **RBAC Matrix:**
  - All calendar routes return 403 for `waiter` and `cook`.

### 9.2 End-to-End Playwright Automation (`scripts/e2e-availability-calendar.ts`)
- Website booking submitted via intake API.
- Dashboard indicates pending booking badge with waiting timer.
- Staff opens Confirm modal, views date-specific room picker with live free/busy states.
- Staff confirms with Room 203.
- Availability Calendar tape chart displays Royal Blue confirmed bar spanning requested nights.
- Attempting to create an overlapping manual booking in Room 203 is blocked by the UI and API with a Conflict Alert.

---

## 10. Execution Roadmap & Next Steps

```mermaid
flowchart LR
    P[Plan Approved 'GO'] --> S1[1. State Machine & Ingestion Fix]
    S1 --> S2[2. Test Data Filter & Cleanup Script]
    S2 --> S3[3. Confirm & Cancel Decision Panels]
    S3 --> S4[4. Availability Calendar Engine Tape & Month]
    S4 --> S5[5. Date Alerts Engine & Summary Dialog]
    S5 --> S6[6. Verification & Playwright E2E Tests]
```

Upon receiving your **"GO"**, implementation will proceed following this exact plan.
