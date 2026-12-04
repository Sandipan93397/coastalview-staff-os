# Extend Stay & Room Move Plan (with Step 1 Diagnosis)

> **Status:** Plan ready — awaiting your **"go"** before implementation.  
> **Checkpoint:** Current repository state is clean on `master` at `9be768a`.

---

## Step 1: Proven Diagnosis (Read-Only Evidence)

### 1. Why the `Extend` button on "Going to Vacate Rooms" does nothing / fails
- **Proof A — Wired to the wrong modal ([DashboardPage.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/pages/DashboardPage.tsx#L1403-L1416)):**  
  Both the `Extend` button (`lines 1403–1409`) and the `Check-out` button (`lines 1410–1416`) call the exact same `onClick={() => handleRoomClick(r)}`. `handleRoomClick` (`lines 316–331`) opens the generic `Room Click Action Modal` (`selectedRoom`), which only has `Check Out Guest & Settle Bill`, `Order Food`, `Request Housekeeping`, and `Preview Guest Food Portal`—**no Extend Stay or Room Move UI exists**.
- **Proof B — Silent failure on hourly `⏱️ Extend` ([DashboardPage.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/pages/DashboardPage.tsx#L1361-L1362)):**  
  `const stayId = (r.currentStay as any)?.stayId || (r.currentStay as any)?.id; if (!stayId) return;` silently returns without showing any error because `GET /api/v1/rooms` ([rooms.router.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/rooms/rooms.router.ts#L38-L43)) omits `stayId`, `id`, `stayType`, and `lateCheckOutTime` from `currentStay`.

### 2. Why the guest name is missing (`"Guest · C/Out: 2026-12-04 09:30 IST"`)
- **Proof ([rooms.router.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/rooms/rooms.router.ts#L26-L46)):**  
  `GET /api/v1/rooms` only looks up `reservationRooms.find(rr => rr.room_id === r.id && ["confirmed", "checked_in"].includes(rr.status))` and then `reservations` → `guests`. It **never** falls back to `db.findActiveStayByRoomId(r.id)` (the `stays` collection).  
  For walk-in check-ins or stays where `reservationRooms` is unlinked, `currentStay` is `undefined`, causing `DashboardPage.tsx` (`line 1348`) to render `"Guest"` and default `outDate`/`outTime` to `todayStr` / `"09:30"`.

### Step 1 Fix
- Update `GET /api/v1/rooms` to resolve `db.findActiveStayByRoomId(r.id)` as the primary source for `occupied` rooms, populating `stayId`, `guestName` (from `stay.lead_guest_name` or `guest.full_name`—staff-only), `mobile`, `checkInDate`, `checkOutDate`, `checkOutTime`, `stayType`, `roomTypeName`, and `folioBalancePaise`.
- Ensure **no button ever fails silently**: wrap every action in loading + explicit error banner/toast state.

---

## Step 2: Unified Extend & Move Popup (`ExtendOrMoveModal.tsx`)

- **Presentation:** Bottom sheet on 360px phones, centered dialog on desktop.
- **Entry Points:**
  1. Dashboard **Going to Vacate Rooms** (`Extend` opens Tab 1; `⋯ → Move room` opens Tab 2).
  2. Dashboard **Room Modal** (`Extend / Move Room` action).
  3. **Check-out Modal** (`CheckOutModal.tsx` — `"Extend / Move"` button).
  4. **Reservations** (`ReservationsPage.tsx`) & **Availability Calendar** (`CalendarPage.tsx`).
- **Header:** Room number, Lead guest name (staff only), Current check-in & check-out, Nights stayed, `"Overdue Xm"` chip when late, Room type, Current folio balance, plus a small `"Check out now"` link that switches to `CheckOutModal`.

---

## Tab 1: Extend Stay

### Input Modes
1. **Extend by Date:** New check-out date picker + quick chips (`+1 night`, `+2 nights`, `+1 week`) + editable check-out time (defaults to Settings `default_checkout_time`, e.g. `09:30`).
2. **Extend by Time (Late Check-out, Same Day):** Quick chips (`+1 hour`, `+2 hours`, `12:00`, `14:00`, `18:00`) or custom time.
3. **Hourly Stays:** Extend by hours with manual price typed by staff (reusing `extend-hourly` logic).

### Live Preview (`POST /api/v1/stays/:stayId/extend/preview`)
- **Availability & Cleaning Buffer Check:** Checks `reservation_rooms`, `stays`, and `room_blocks` across `[currentCheckOut, newCheckOut + buffer]`:
  - Free → Green `"Room is free until <date time>"`.
  - Conflict → Red `"Conflict: booked from <date time> (Booking BK-…)"`, shows latest possible time, and offers: **Shorten extension**, **Move to another room** (carries dates into Tab 2), or **Manager override** (Manager/Owner only, written reason, raises alert).
- **Itemised Extra Charges:**
  - **Nights added:** Pulls per-night rate from Rate Calendar (or room type base rate), continuing extras (extra bed/person), and computes GST per night via `computeGstTaxes` (reflecting slab changes if rate changes).
  - **Late check-out & Overdue fee:** Applies Settings fee bands (flat or % of 1 night per time band) + optional automatic charge for overdue minutes already passed (`Settings: charge_overdue_time = true | false`). Manager/Owner can waive or override with a mandatory reason.
- **Price Control & Logging:** Staff with permission can override rate/total with a mandatory reason; complimentary (`₹0`) requires Manager/Owner + reason. Every price change writes to `stay_price_history`.
- **Payment Choice:** `"Add to room bill (pay at check-out)"` or `"Take payment now"` (`Cash`, `UPI`, `Card`) → records in `payments` ledger and prints updated Advance Receipt (`80mm / A5 / A4`).

### Confirm (`POST /api/v1/stays/:stayId/extend/confirm`) — Single Atomic Transaction
1. Re-verify availability (PostgreSQL exclusion constraint as final guard; lock in JSON store).
2. Update `stay` (`expected_check_out_date`, `expected_check_out_time`, `nights`) and `reservation_rooms`.
3. Insert `stay_extensions`, `stay_changes`, `stay_price_history`, `folio_items` (with GST tax snapshots), and optional `payments`.
4. **Stop Overdue Alarms:** Resolve open overdue alarms & escalations for this stay immediately.
5. **Reschedule Reminders (Idempotent):** Cancel old pending reminder jobs for this stay and schedule new checkout/hourly reminders for the new check-out time.
6. **Notify:** Optional guest notification (Email/WhatsApp only with contact & consent), housekeeping schedule update, and manager alert if override/complimentary.

---

## Tab 2: Move to Another Room (Room Shift)

### Options & Room Picker
- **Move Type:** `"Move for the rest of the stay"` (default) or `"Move from a later date / scheduled time"`.
- **Visual Floor-Grouped Room Picker:** Only rooms that are `available` and **clean** for the entire remaining window + cleaning buffer are selectable; dirty/blocked/maintenance/occupied rooms are disabled with reason. Filters by room type & floor + `"Auto-suggest best room"` button.
- **Combined "Move AND Extend":** When entered from a Tab 1 conflict, combines both previews and confirms in one atomic transaction.
- **Price Difference:** Compares old vs new room type/rate for remaining nights (upgrade extra, downgrade reduction), with options: `"Charge the difference"`, `"Complimentary upgrade"` (Manager, reason), `"Keep the old rate"` (Manager, reason). **Never** alters tax history of nights already stayed.
- **Reason (Required):** `guest_request | room_needed_for_booking | maintenance | ac_or_fault | noise | upgrade | other` + note (fault moves can be marked `"no charge"` by Manager).
- **Move Limit:** Configurable max moves per stay (`default: 3`) without Manager approval.

### Confirm (`POST /api/v1/stays/:stayId/move-room`) — Single Atomic Transaction (with Rollback)
1. Re-verify target room availability & cleanliness (PostgreSQL exclusion constraint).
2. Close old room window & open new room window on the **same** `stay`, `folio`, `group_booking`, `guests`, ID vault records, and advance payments; record in `room_moves` and `stay_changes`.
3. Mark old room `dirty` + `room_status_history` + create **one** housekeeping task & alarm via routing rules; mark new room `occupied` (or schedule jobs if future move).
4. Transfer open restaurant orders & room service charges to the new room number; update active Guest Portal session (`guestPortalSessions`) so the guest's session follows them to the new room.
5. Update reminders, calendar, register, and notify guest (optional), housekeeping, reception, and manager.
6. Show summary (`"Moved Room 103 to Room 205. Difference ₹X added."`) + `"Print new key card note / registration card"`.

---

## Going to Vacate List Updates
- Display lead guest name (staff only), Room, planned Check-out, and coloured time-left / `"Overdue Xm"` chip with icon, sorted by urgency.
- Buttons: **Extend** (opens Tab 1), **Check-out** (opens `CheckOutModal`), and **`⋯` menu** (**Move room** → opens Tab 2, **Call room**).
- Loading spinners on every button and explicit error display (never silent).

---

## Data Model & PostgreSQL Migration
- New migration [008_extend_and_room_move.sql](file:///c:/Hotelstaffmanagment/infra/migrations/008_extend_and_room_move.sql) + `DatabaseState` collections:
  - `stay_extensions` (`id`, `stay_id`, `previous_check_out_at`, `new_check_out_at`, `extension_type`: `date | time | hours`, `fee_paise`, `tax_paise`, `reason`, `notes`, `is_override`, `created_by`, `created_at`)
  - `scheduled_room_moves` (`id`, `stay_id`, `from_room_id`, `to_room_id`, `scheduled_at`, `status`, `payload_json`, `created_by`, `created_at`)
  - Reuse `room_moves`, `stay_changes`, `stay_price_history`, `room_status_history`, `folios`, `folio_items`, `payments`.
  - Settings keys: `charge_overdue_time` (default `true`), `late_checkout_fee_bands` (configurable bands), `max_room_moves_without_approval` (default `3`).

---

## Decisions for Your Confirmation (Defaults Proposed)
1. **Late Check-out Fee Bands:**
   - Up to 2 hours late: `₹300` (or `25%` of 1 night)
   - 2 to 5 hours late (up to 14:30): `₹600` (or `50%` of 1 night)
   - After 14:30 (or > 5 hours): `100%` of 1 night rate
2. **Charge Overdue Time Automatically:** Default **`Yes` (`true`)**, using the fee bands above (with Manager able to waive/edit with a reason).
3. **Max Room Moves Without Manager Approval:** Default **`3`** moves per stay.
