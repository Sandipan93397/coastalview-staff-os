# Bug-Fix & Check-in Redesign Plan

## 1. Problem 1: Root Cause Analysis with Concrete Evidence

### 1.1 Symptoms Observed
- The Dashboard Room Status floor view shows `"1st Floor (101–107)"` and `"2nd Floor (201–209)"` headers, but renders **zero room buttons**.
- Every filter chip displays `(0)`: `All (0)`, `Available (0)`, `Occupied (0)`, `Dirty (0)`, `Maintenance (0)`, `Blocked (0)`.
- Yet, the **Operational Overview** card simultaneously displayed **Occupancy: 12%**, **Pending In: 2**, and **Departures: 2**.
- The top global search box had `"101"` typed into it.

---

### 1.2 Root Cause Evidence

#### Evidence A: Silent HTTP 401 Session Desynchronization
- **File:** `apps/web/src/context/AuthContext.tsx` (lines 21–29)
- `AuthContext` initializes in-memory React state with a mock user object (`usr_manager`, `Pooja Sharma`) without performing a real HTTP login call to `POST /api/v1/auth/login`.
- When a user opens `http://127.0.0.1:5173/` in a fresh browser session, no `coastal_session` HTTP-only cookie exists.
- `apps/api/src/middleware/auth.ts` requires `req.cookies?.coastal_session`. Without it, `GET /api/v1/rooms` returns:
  ```json
  HTTP 401 Unauthorized: { "error": "Authentication required" }
  ```

#### Evidence B: Error Swallowing & Hardcoded State Decoupling
- **File:** `apps/web/src/pages/DashboardPage.tsx` (lines 44–51 & 91–110)
  ```tsx
  // Hardcoded default summary state
  const [summary, setSummary] = useState({
    totalRooms: 16,
    occupiedCount: 2,
    occupancyPercent: 12,
    pendingCheckins: 2,
    pendingDepartures: 2,
    revenueTodayPaise: 500000
  });
  const [rooms, setRooms] = useState<RoomDTO[]>([]); // Initialized as empty array []
  ```
- In `loadData()`:
  ```tsx
  if (roomsRes.ok) {
    const data = await roomsRes.json();
    setRooms(data.rooms);
  }
  // If roomsRes is 401, error is silently ignored!
  ```
- Because `roomsRes.ok` was false, `rooms` remained `[]`. The chip counts:
  ```tsx
  all: rooms.length, // 0
  available: rooms.filter(r => r.status === "available").length, // 0
  ```
  all evaluated to `0`, and neither floor had rooms to map over.
- Simultaneously, `summary.occupancyPercent` showed the hardcoded `12%`, completely decoupled from `rooms`.

#### Evidence C: Global Search Input Disconnect & Filtering Rule
- **File:** `apps/web/src/layout/AppShell.tsx` (lines 58–65)
- The global search input was an unmanaged input with no state binding.
- Requirement verification: Global search must **never filter out room buttons or decrement filter chip counts**. Global search should only highlight matching rooms (e.g. golden outline / pulse) or scroll into view.

#### Evidence D: API Verification (Seed & Database Integrity)
- Running direct authenticated query to `http://localhost:4000/api/v1/rooms`:
  - Exactly 16 rooms returned:
    - Floor 1: `101, 102, 103, 104, 105, 106, 107` (7 rooms)
    - Floor 2: `201, 202, 203, 204, 205, 206, 207, 208, 209` (9 rooms)
  - Statuses are exact enum matches (`occupied`, `dirty`, `available`, `maintenance`).
  - The API and database are intact; the issue was frontend authentication recovery, error swallowing, and uncoupled summary state.

---

## 2. Problem 1 Fix: Dashboard Architecture

1. **Unified Source of Truth:**
   - Both the interactive floor plan, filter chips, and operational summary metrics will derive from the exact same `rooms` array.
   - `occupancyPercent` will be dynamically computed:
     $$\text{occupancyPercent} = \text{rooms.length} > 0 \;?\; \text{round}\left(\frac{\text{occupiedCount}}{\text{rooms.length}} \times 100\right) : 0$$
2. **Explicit UX States:**
   - **Loading Skeleton:** Show pulsing room skeleton tiles while data is loading.
   - **Error Banner:** If `/api/v1/rooms` fails (e.g., 401 session expired), display a prominent top banner: *"Session expired or unable to load rooms. [Click to Log In / Reconnect]"*.
   - **Empty State & Seed Action:** If `rooms.length === 0` after a successful 200 response, render a dedicated empty state box: *"No physical rooms found in property inventory. [Seed 16 Property Rooms]"* (invokes `POST /api/v1/rooms/seed` with manager permissions).
3. **Global Search Behavior:**
   - Bind search query to a global layout context (`searchQuery`).
   - The floor plan and chip counts remain **unfiltered**.
   - If `searchQuery` matches room number `"101"`, room 101 receives an animated golden ring (`ring-4 ring-amber-400 scale-105 transition-all`) and smoothly scrolls into view.

---

## 3. Problem 2: Check-in Redesign & Unified Visual Room Picker

### 3.1 Design Principles
- **Zero Free-Text Inputs:** Nowhere in the application will staff type a room number to allocate a room. All room selections occur through the unified visual room picker.
- **Strict Clean & Available Enforcement:** Only rooms with status `available` (clean and vacant) can be selected for check-in. Occupied, dirty, maintenance, and blocked rooms are disabled with clear status badges.

---

### 3.2 The Unified `RoomPickerModal` Component

```
┌────────────────────────────────────────────────────────────────────────┐
│  Choose Rooms to Allocate                                       [✕]    │
│  Selected: Room 103 (Deluxe), Room 104 (Deluxe) — Total: 2 Rooms       │
├────────────────────────────────────────────────────────────────────────┤
│  Filters: [ All Types ▼ ] [ All Floors ▼ ]   Search: [ 10... ]         │
│  [ ✨ Auto-Suggest Free Room ] (Picks best available clean room)       │
├────────────────────────────────────────────────────────────────────────┤
│  1st Floor (101–107)                                                   │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐   │
│  │ Room 101     │ │ Room 102     │ │ Room 103  ✔  │ │ Room 104  ✔  │   │
│  │ Deluxe       │ │ Deluxe       │ │ Deluxe       │ │ Deluxe       │   │
│  │ OCCUPIED     │ │ OCCUPIED     │ │ ₹2,500/night │ │ ₹2,500/night │   │
│  │ (Locked)     │ │ (Locked)     │ │ [AVAILABLE]  │ │ [AVAILABLE]  │   │
│  └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘   │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐                    │
│  │ Room 105     │ │ Room 106     │ │ Room 107     │                    │
│  │ Deluxe       │ │ Deluxe       │ │ Deluxe       │                    │
│  │ DIRTY        │ │ ₹2,500/night │ │ ₹2,500/night │                    │
│  │ (Need Clean) │ │ [AVAILABLE]  │ │ [AVAILABLE]  │                    │
│  └──────────────┘ └──────────────┘ └──────────────┘                    │
│                                                                        │
│  2nd Floor (201–209)                                                   │
│  ... (201-209 Executive Suites @ ₹3,000/night)                         │
├────────────────────────────────────────────────────────────────────────┤
│  [ Cancel ]                                   [ Confirm 2 Rooms ✔ ]    │
└────────────────────────────────────────────────────────────────────────┘
```

- **Room Card Details:** Displays Room Number, Room Type, Tonight's Tariff, and Status badge.
- **Multi-Select Support:** Receptionists can toggle multiple rooms for group bookings.
- **Auto-Suggest Algorithm:** Automatically selects the lowest-numbered clean available room matching the requested room type.

---

### 3.3 Three Entry Points (Using Same Check-in Core)

#### Entry Point 1: Direct from Interactive Floor View
1. Receptionist clicks an **`available`** room tile (e.g. Room 103) on the dashboard floor plan.
2. Clicking opens the room modal with a prominent **"Start Check-in (Room 103)"** primary action.
3. Clicking "Start Check-in" navigates to `/checkin`, automatically pre-populating Room 103 in the allocation table.
4. Occupied rooms open the check-out / POS / cleaning menu; dirty rooms offer "Mark Clean"; maintenance/blocked rooms remain non-selectable.

#### Entry Point 2: From "Guest Check-in" Dashboard Tile
1. Receptionist clicks the green **"Guest Check-in"** tile on the dashboard.
2. Navigates to `/checkin`.
3. If no rooms are allocated yet, the unified `RoomPickerModal` opens automatically (or upon clicking "Choose / Add Rooms").
4. Receptionist can filter by floor, filter by room type, click "Auto-Suggest Free Room", or multi-select rooms.

#### Entry Point 3: From Reservations List / Pending Check-in
1. Receptionist opens **Reservations** modal or Pending Check-ins list.
2. Clicks **"Check-in Guest"** on a reservation (e.g. Mandarmani website booking or advance reception reservation).
3. Check-in screen loads with:
   - Guest details (Name, Mobile, Dates, Advance Paid) pre-filled.
   - If a room was already pre-assigned, it is selected.
   - If not yet assigned, the `RoomPickerModal` opens, **filtered strictly to clean available rooms of the booked room type**, with a 1-click **"Auto-Assign Room"** button.
   - **Upgrade / Downgrade Guard:** If staff selects a room of a different type (e.g. booked Deluxe, wants Executive Suite):
     - Displays an *"Upgrade/Downgrade Warning"*.
     - Prompts for a Reason (e.g., *"Complimentary honeymoon upgrade"*, *"Deluxe under repair"*).
     - Checkbox: *"Manager Authorized"*.
     - Recalculates nightly tariff and GST accordingly.

---

### 3.4 Server-Side Transaction & Collision Guard

1. **Atomic Validation in `completeCheckin`:**
   - Verify every requested `roomId`:
     ```ts
     const room = this.findRoomById(alloc.roomId);
     if (!room) throw new Error(`Room ID ${alloc.roomId} does not exist.`);
     if (room.status !== "available") {
       throw new Error(`Room ${room.room_number} is not available for check-in (current status: ${room.status}). Only clean, available rooms can be checked in.`);
     }
     if (!this.isRoomAvailableForStay(room.id, alloc.checkInDate, alloc.checkOutDate)) {
       throw new Error(`Room ${room.room_number} has an overlapping reservation for selected dates.`);
     }
     ```
2. **Race Condition Handling:**
   - If two receptionists attempt to check in Room 103 at the same second:
     - The first transaction commits, transitioning Room 103 to `occupied` and logging to `room_status_history`.
     - The second transaction fails with HTTP 409 Conflict:
       ```json
       { "error": "Room 103 was just checked in by another staff member. Please select another available room." }
       ```
     - The frontend catches this, displays a clear notification banner, and reloads the `RoomPickerModal` with live inventory.
3. **Audit & History:**
   - Every allocation logs: `actorId`, `stayId`, `roomId`, `from_status: available -> to_status: occupied`, timestamp in IST and UTC.
4. **Preserved Features:**
   - Retains 4-step checklist (Scan ID -> Verify details -> Advance entered -> Complete check-in).
   - Retains Camera OCR document scanner, encrypted ID vault, advance payment capture, and group booking on one folio.

---

## 4. Test Suite Specification

### 4.1 Playwright E2E Tests (`apps/web/test/dashboard-checkin.spec.ts`)
1. **Floor View & Chip Consistency Test:**
   - Log in as Manager.
   - Expect 16 room buttons visible across Floor 1 (`101–107`) and Floor 2 (`201–209`).
   - Expect sum of filter chip counts (`available + occupied + dirty + maintenance + blocked`) to equal `16` and equal `All (16)`.
2. **Search Non-Filtering Test:**
   - Type `"101"` in the global search bar.
   - Verify that all 16 room buttons remain visible on the floor view (none removed).
   - Verify Room 101 receives active highlight.
3. **Visual Room Picker & Flow Test:**
   - Click available room `103` on floor view -> click "Start Check-in" -> verify Room 103 is pre-selected.
   - Attempt to pick occupied room `101` or dirty room `105` -> verify they cannot be selected.
   - Verify there is **no free-text room number input field** on the check-in screen.
4. **Reservation Check-in Workflow:**
   - From reservations modal, click "Check-in" on a Deluxe booking -> verify picker shows only free Deluxe rooms.

### 4.2 API Unit & Integration Tests (`apps/api/test/stage2-checkin.test.ts` & `stage1-rooms.test.ts`)
1. **API Rooms Integrity:** `GET /api/v1/rooms` returns exactly 16 rooms with correct floors (7 on Floor 1, 9 on Floor 2).
2. **Check-in Atomic Guard:** Attempting to check in a room with status `dirty`, `maintenance`, or `occupied` returns HTTP 400 with a descriptive error.
3. **Simultaneous Concurrency Test:** Two concurrent check-in requests for the last available room -> exactly 1 succeeds (200), 1 fails (409 Conflict).

---

## 5. Execution Steps Once Approved ("go")
1. Implement single-source dashboard rooms state, skeleton loader, error banner, and manager Seed action in `DashboardPage.tsx`.
2. Implement global search highlighting without room filtering.
3. Build the unified `RoomPickerModal.tsx` component with type/floor filters, rate display, and auto-suggest.
4. Integrate `RoomPickerModal` into the 3 entry points (`DashboardPage`, `CheckInPage`, and Reservations view).
5. Harden server-side `completeCheckin` with status checks and conflict handling in `apps/api/src/db/client.ts`.
6. Write Playwright & Vitest automated tests covering all scenarios.
7. Run lint, type-check, and full test suite to guarantee 100% green verification.
