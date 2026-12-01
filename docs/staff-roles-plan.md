# Coastal View OS — Waiter, Cook & Housekeeping Screens Architecture & Implementation Plan

> **Feature Scope:** Complete role-specific front-end screens, dedicated workflows, alarm engine integrations, shift management, and RBAC privacy guards for **Waiters**, **Cooks**, and **Housekeeping**.  
> **Status:** Drafted for Approval — Awaiting User "GO"  
> **Author:** Antigravity Agent  
> **Target Date:** November 2026  

---

## 1. Executive Summary & Design Invariants

This plan defines the end-to-end architecture and implementation for the three core frontline operational roles in Coastal View OS:
1. **Waiter App** (`/pos`): Mobile-first, high-speed ordering across Tables, Occupied Rooms, and Takeaways, automatic KOT emission, room folio charging, bill requests, and pickup alarms.
2. **Cook Kitchen Display System (KDS)** (`/kitchen-kds`): High-contrast, dark-mode 3-column ticket display, looping sound alarms, atomic KOT claim, out-of-stock item rejections, prep timers, and ready signaling.
3. **Housekeeping App** (`/housekeeping`): Room cleanliness task board (`To Do`, `In Progress`, `Done`), checkout clean triggers with same-day arrival priority alerts, guest service requests, maintenance reporting with photos, atomic task claiming, and dirty-to-available state machine transitions.

### Key Operational Invariants
- **Strict Role Isolation & 403 Enforcement:** Waiters, cooks, and housekeepers can only access their designated screens and endpoints. Any attempt to cross-access returns a server-side `403 Forbidden`.
- **Zero Information Leakage:**
  - Cooks see **no** billing amounts, reports, guest names, or ID data.
  - Housekeepers see **only room numbers and task details**; guest names, IDs, and folios are **never** rendered.
  - Waiters see **only occupied room numbers and first names** for room targeting; they cannot view other rooms' folios, reports, guest ID numbers, or other waiters' personal data.
- **Direct Kitchen Dispatch:** Waiter-placed orders bypass manager approval and route directly to the kitchen KDS. (Guest-portal orders continue to require manager approval).
- **Looping Alarms with Escalation:** Unattended orders or ready pickups escalate automatically (e.g. placing waiter $\rightarrow$ all on-duty waiters after 60s $\rightarrow$ manager after 3 minutes).
- **Shift State Filtering:** Alarms are dispatched exclusively to staff members currently marked **On Duty**.

---

## 2. Architecture & Operational Lifecycles

```mermaid
flowchart TD
    subgraph WaiterFlow["1. Waiter Workflow (/pos)"]
        W_Home[Home: New Order / My Orders / Tables]
        W_Target{Target: Table / Room / Takeaway}
        W_Home --> W_Target
        W_Target -->|Table| W_Table[Table Picker: Free/Busy]
        W_Target -->|Room| W_Room[Occupied Rooms: Room No + First Name]
        W_Target -->|Takeaway| W_Takeaway[Takeaway Details]
        W_Table & W_Room & W_Takeaway --> W_Cart[Menu & Cart: Modifiers + Notes]
        W_Cart -->|Send to Kitchen| W_Send[Direct to Kitchen: Creates KOT]
        W_Room -.->|Simultaneous Transaction| Folio[Charges Room Stay Folio]
    end

    subgraph CookFlow["2. Kitchen Display System (/kitchen-kds)"]
        W_Send --> KDS_New[Column: New Tickets]
        KDS_New -->|Looping Buzzer Ringing| KDS_Claim{Atomic Claim: Accept & Start}
        KDS_Claim -->|Winner Cook| KDS_Prep[Column: Preparing + Elapsed Timer]
        KDS_Claim -->|Other Screens| KDS_Other["Silenced: Accepted by Chef Name"]
        KDS_Prep -->|Out of Stock| KDS_Reject[Reject Item: Alert Waiter + Manager]
        KDS_Prep -->|Ready| KDS_Ready[Column: Ready -> Trigger Pickup Alarm]
    end

    subgraph AlarmFlow["3. Waiter Pickup Alarm & Escalation"]
        KDS_Ready --> W_Alarm[Placing Waiter: Full-Screen Popup + Sound/Vibration]
        W_Alarm -->|Taps Picking Up / Delivered| W_Done[Order Closed / Table: Bill Pending]
        W_Alarm -->|Off Shift or >60s No Action| Esc_Waiters[Escalate: All On-Duty Waiters]
        Esc_Waiters -->|>3m No Action| Esc_Mgr[Escalate: Manager Alerted]
    end

    subgraph HousekeepingFlow["4. Housekeeping Workflow (/housekeeping)"]
        Trigger_Checkout[Guest Checkout / Settle] -->|Arrival Today?| HK_Priority{Priority Check}
        HK_Priority -->|Yes| HK_Task_P[Task: Checkout Clean - PRIORITY Needed by Time]
        HK_Priority -->|No| HK_Task_N[Task: Checkout Clean - Normal]
        Trigger_Req[Staff Request Service] --> HK_Task_Req[Task: Guest Service Request]
        Trigger_Maint[HK Maintenance Report] --> Maint_Mgr[Manager: Room Out of Order]

        HK_Task_P & HK_Task_N & HK_Task_Req --> HK_Board[Task Board: To Do / In Progress / Done]
        HK_Board -->|Atomic Claim| HK_Claim[First Housekeeper Claims]
        HK_Claim --> HK_Progress[In Progress: Checklist]
        HK_Progress -->|Mark Clean & Ready| HK_Finish[Room Available if Dirty + Notify Reception]
    end
```

---

## 3. Detailed Component & Role Specifications

### 3.1 Authentication & Landing Architecture (§0)
- **Separate Accounts & Passwords:** Waiters, cooks, and housekeepers each have individual database user records (`waiter`, `cook`, `housekeeping`).
- **Portal URL Separation:**
  - Waiter and Housekeeping sign in at `/staff`.
  - Cook signs in at `/kitchen`.
  - Manager and Reception sign in at `/manager` or `/login`.
- **Role Forwarding & 403 Guards:**
  - `waiter` $\rightarrow$ redirects to `/pos`. Blocked from `/`, `/kitchen-kds`, `/housekeeping`, `/reports`, `/settings`, `/online-bookings`, `/checkin` (403 on API and AccessDeniedPage on Web).
  - `cook` $\rightarrow$ redirects to `/kitchen-kds`. Blocked from `/pos`, `/housekeeping`, `/reports`, `/checkin`, etc. (403).
  - `housekeeping` $\rightarrow$ redirects to `/housekeeping`. Blocked from `/pos`, `/kitchen-kds`, `/reports`, `/checkin`, etc. (403).
- **Shared Device PIN Login:**
  - Shared tablets or phones register once to create a `coastal_device_token`.
  - Staff log in using `identifier` (username/mobile) + their personal 4-digit `pin` via `POST /api/v1/auth/pin-login`.
  - Mobile sessions running the Android app authenticate using the same user credentials, ensuring alarms and audit entries attach to the specific staff member.
- **Audit Logging:** Every login attempt (password or PIN, success or failure) is recorded in `audit_logs` with actor ID, IP, user agent, and device ID.

---

### 3.2 Waiter Mobile App (`/pos`) (§1)
- **Phone-First Design:**
  - Min 48px touch targets, bottom-anchored sticky action bars, high-contrast typography, fully responsive for phones, tablets, and desktop terminals.
- **Header & Navigation:**
  - Shift Toggle switch (`On Duty` / `Off Duty`).
  - Notification Bell with unread alarm count and history dropdown.
  - Sound Enablement indicator (Green tick when unlocked, Red alert banner if audio context blocked).
- **Home View:**
  - Prominent **"New Order"** button.
  - **Tables Overview Grid:** 12 tables displaying status chips: `Free` (emerald), `Busy` (amber), `Bill Requested` (blue/purple).
  - **My Open Orders:** Cards of active orders placed by the logged-in waiter with current status (`placed`, `preparing`, `ready`).
  - **Pickup Waiting:** High-visibility banner when orders are marked ready for pickup with elapsed timers.
- **Order Placement Flow:**
  1. **Target Selection (Mandatory):**
     - **Table:** Visual table picker. Tapping an already busy table displays the existing items and allows **appending** items into a new KOT (`KOT-xxx-2`).
     - **Room:** Filtered dropdown/grid showing **only occupied rooms**, showing room number and lead guest's first name (e.g. `Room 101 · Siddharth`).
     - **Takeaway:** Quick customer name/phone prompt.
  2. **Menu Catalog:**
     - Horizontal scrolling category chips (`All`, `Beverages`, `Snacks`, `Main Course`, `Dessert`, `Breads`).
     - Instant search bar.
     - Badges: Veg (green square dot), Non-Veg (red square dot), Egg (yellow square dot).
     - Sold-out items greyed out, disabled, and labeled "Sold Out".
     - Time-based menu filtering (Breakfast, Lunch, Dinner, All-Day).
     - Modifiers modal per item: Spice Level (Less Spicy, Medium, Spicy), Preparation (No Onion, No Garlic, Extra Crispy), and custom item note.
     - Quantity stepper buttons (+ / -).
  3. **Cart & Dispatch:**
     - Sticky bottom bar showing item count, total price (`formatPaiseToINR`), and "Review & Send to Kitchen" button.
     - **Direct Cook Dispatch:** Staff-placed orders skip manager approval and immediately trigger the kitchen KDS alarm.
     - **Room Charges:** If target is a Room, the total is charged directly to the active stay's folio in the same database transaction.
     - **Table / Takeaway "Request Bill":** Notifies reception to generate the final receipt.
     - **Item Cancellation:** Cancelling an already sent item requires a mandatory reason. If item value exceeds ₹500, requires manager PIN authorization.
- **Privacy Enforcement:**
  - Waiters cannot see other rooms' billing folios, reports, guest IDs, or other waiters' personal order history.
  - Waiters cannot grant unauthorized discounts or void confirmed items without manager authorization.

---

### 3.3 Cook Kitchen Display System (`/kitchen-kds`) (§2)
- **High-Contrast Dark KDS UI:**
  - Slate/Zinc-950 dark background, large sans-serif typography readable from 2-3 meters.
- **3-Column Ticket Board:**
  - **Column 1: New** (Newly arrived, unclaimed KOTs).
  - **Column 2: Preparing** (Claimed, actively being cooked).
  - **Column 3: Ready** (Cooked, waiting for waiter pickup).
- **Ticket Card Layout:**
  - KOT Number (e.g. `KOT-104-1`).
  - Target Badge: Massive `ROOM 102` or `TABLE 4` or `TAKEAWAY`.
  - Placing Waiter Name & Order Source (`Waiter: Amit` or `Guest Portal`).
  - Elapsed Running Timer: White (0-10 min) $\rightarrow$ Amber (10-20 min) $\rightarrow$ Pulsing Red (>20 min).
  - Estimated Prep Time display (default 15m).
  - Item List: Large quantity badge (e.g. `2x`), item name, modifiers in highlighted pill tags (`[Less Spicy]`, `[No Onion]`), and kitchen notes.
- **Cook Actions:**
  - **Looping Alarm:** New incoming orders sound a continuous dual-tone audio buzzer until any cook taps **"Accept & Start"**.
  - **Atomic Claim:** First cook to tap claims the ticket. Other kitchen screens instantly stop ringing and display `"Accepted by Chef Suresh"`.
  - **"Running Late" Button:** Allows cooks to add +5m or +10m with one tap, notifying the placing waiter.
  - **"Mark Ready" Button:** Moves ticket to Ready column, marks `ready_at`, and fires the `ready_for_pickup` alarm to the waiter.
  - **"Reject Item (Out of Stock)":** Cook can reject an item with a mandatory reason. This immediately marks the menu item sold out (`is_sold_out: true`), dispatches an alert to the waiter and manager, and allows the waiter to adjust the order.
- **Privacy Enforcement:**
  - Zero access to billing totals, guest names, guest IDs, or revenue reports.

---

### 3.4 Waiter Pick-Up Alarm & Escalation System (§3)
- **Alarm Trigger:**
  - Emitted when cook taps "Mark Ready" on KDS.
  - Alarm Type: `ready_for_pickup`.
- **Targeting & Full-Screen UI:**
  - Targets the specific placing waiter (`placed_by`).
  - Full-screen flashing modal with massive text: `READY FOR PICKUP · ROOM 101` or `TABLE 3`.
  - Lists items and quantities.
  - Audio buzzer and device vibration loop continuously until acknowledged.
  - Voice announcement using Web Speech API: *"Order ready, Table 3"* or *"Order ready, Room 101"*.
- **Actions:**
  - **"Picking Up":** Acknowledges receipt, stops ringing, updates status to `picked_up`.
  - **"Delivered":** Closes the delivery step (`delivered_at`). For Room orders, folio charge is already complete; for Table orders, table status transitions to `bill_pending`.
- **Escalation Engine:**
  - **Stage 1 (0 to 60s):** Placing waiter rings. If placing waiter is off-duty or does not act within 60 seconds $\rightarrow$ escalate to **all on-duty waiters**.
  - **Stage 2 (60s to 3m):** All on-duty waiters ring.
  - **Stage 3 (>3m):** If no waiter has delivered the order after 3 minutes $\rightarrow$ escalate to **manager** with high-urgency alert.
- **Shift Management Switch:**
  - Waiters, cooks, and housekeepers have an on/off duty switch (`staff_shifts`).
  - Off-duty staff receive zero ringing alarms or popups.

---

### 3.5 Housekeeping App (`/housekeeping`) (§4)
- **Trigger Sources & Task Creation:**
  1. `checkout_clean`: Triggered automatically whenever reception settles a folio and checks out a room.
     - **Priority Rule:** If another reservation/guest is arriving today in that same room, the task is marked **PRIORITY** with badge `"Needed by <arrival time> (e.g. 12:00 PM)"`.
  2. `guest_request`: Staff member (reception, manager, or waiter) taps "Request Service" on an occupied room and selects:
     - Categories: `Cleaning`, `Towels`, `Water`, `Extra bed`, `Amenities`, `Laundry pickup`, `Other` (with note).
     - Priority: Normal rings once and repeats every 5 minutes until claimed.
     - Emergency: Looping continuous buzzer until claimed.
  3. `maintenance_issue`: Housekeeper reports a physical defect (e.g. AC leaking, broken tap) with description and optional photo. Alerts manager, allowing manager to set room status to `maintenance` / Out of Order.
- **Screen & Task Board:**
  - 3 Kanban Columns / Tabs: `To Do`, `In Progress`, `Done`.
  - Priority tasks sorted to the top.
  - **Strict Privacy Invariant:** Guest names are **never** rendered on housekeeping cards (Room Number only!).
  - Card fields: Room Number, Task Type, Priority, Request Text, Needed-by Time.
- **Workflow & Actions:**
  - **"Accept":** Atomic claim — first housekeeper to tap claims the task; other housekeepers see `"Claimed by Rina"`.
  - **"Start Cleaning":** Marks task in progress (`started_at`).
  - **Cleaning Checklist (Optional):**
    - [ ] Bed made & fresh linen
    - [ ] Bathroom sanitized
    - [ ] Floor swept & mopped
    - [ ] Toiletries & amenities replenished
    - [ ] Minibar checked
  - **"Mark Clean & Ready":**
    - If room was `dirty`, sets room status to `available`, notifies reception/manager, archives task (`finished_at`).
    - If task was a guest request in an occupied room, marks task completed without altering room occupancy status.
- **Privacy Enforcement:**
  - Housekeepers see only their tasks and room numbers. Zero access to billing, guest details, or financial reports.

---

### 3.6 Sound Unlock, Notification Bell & Audit Rules (§5)
- **Mandatory Sound Unlock Tap:**
  - Browsers restrict audio autoplay until explicit user interaction.
  - On PC/tablets, staff are prompted with a mandatory banner: `"Start Shift / Enable Alerts"`.
  - Tapping unlocks the Web Audio API context and speech synthesis.
  - If audio is blocked or fails, a persistent red banner warns: `"Sound is blocked! Tap here to unmute."`
- **Speech Synthesis:**
  - Uses browser `window.speechSynthesis` for spoken alerts:
    - *"Order ready, Table 4"*
    - *"New order for kitchen, Room 102"*
    - *"Priority checkout cleaning, Room 201"*
- **Notification Bell & Unread History:**
  - Bell in top navigation shows live unread count per user.
  - Dropdown reveals chronological alarm history with timestamps and status.
- **Audit Trail:**
  - Every event (`alarm_raised`, `alarm_rung`, `alarm_claimed`, `item_rejected`, `alarm_escalated`, `order_delivered`, `room_cleaned`) is written to `audit_logs` with actor ID, IP, and timestamp.

---

## 4. Data Models & Database Schema (§6)

The database schema (`apps/api/src/db/client.ts` and `packages/shared/src/index.ts`) will be updated with the following structures:

```typescript
// 1. Restaurant Table Record
export interface RestaurantTableRecord {
  id: string; // "tbl_1", "tbl_2", ...
  table_number: string; // "1", "2", ... "12"
  capacity: number;
  status: "free" | "busy" | "bill_requested";
  current_order_id?: string | null;
  updated_at: string;
}

// 2. KOT Record (Kitchen Order Ticket)
export interface KotRecord {
  id: string; // "kot_xxxx"
  order_id: string;
  kot_number: string; // "KOT-101-1"
  sequence: number; // 1, 2, 3 (for appended items)
  items: {
    menu_item_id: string;
    item_name: string;
    quantity: number;
    modifiers?: string[];
    notes?: string;
  }[];
  status: "new" | "preparing" | "ready" | "cancelled";
  accepted_by?: string | null;
  accepted_by_name?: string | null;
  accepted_at?: string | null;
  ready_at?: string | null;
  created_at: string;
}

// 3. Extended Order Record
export interface OrderRecord {
  // Existing fields...
  id: string;
  order_number: string;
  source: "waiter" | "reception" | "guest_portal";
  target_type: "room" | "table" | "takeaway"; // Added "table"
  room_id?: string | null;
  room_number?: string | null;
  table_id?: string | null; // Added
  table_number?: string | null; // Added
  placed_by?: string | null; // User ID of waiter / staff
  placed_by_name?: string | null; // Waiter's name
  ready_at?: string | null; // Added
  picked_up_at?: string | null; // Added
  delivered_at?: string | null; // Added
  // Existing fields continue...
}

// 4. Housekeeping Task Record
export interface HousekeepingTaskRecord {
  id: string; // "hkt_xxxx"
  room_number: string;
  type: "checkout_clean" | "guest_request" | "maintenance_issue";
  priority: "normal" | "priority" | "emergency";
  needed_by?: string | null; // e.g. "12:00 PM"
  note?: string | null;
  photo_url?: string | null;
  checklist?: Record<string, boolean>;
  status: "to_do" | "in_progress" | "done";
  accepted_by?: string | null;
  accepted_by_name?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  source: "checkout" | "staff" | "housekeeper";
  created_at: string;
  updated_at: string;
}

// 5. Staff Service Request Record
export interface StaffServiceRequestRecord {
  id: string; // "req_xxxx"
  room_number: string;
  requested_by: string; // staff user id
  requested_by_name: string;
  type: "cleaning" | "towels" | "water" | "extra_bed" | "amenities" | "laundry" | "other" | "emergency";
  note?: string | null;
  status: "pending" | "claimed" | "completed";
  created_at: string;
}

// 6. Staff Shift Record
export interface StaffShiftRecord {
  user_id: string;
  on_duty: boolean;
  last_toggled_at: string;
}
```

---

## 5. API Endpoints Specification

### 5.1 Waiter & POS API (`/api/v1/orders`, `/api/v1/tables`)
- `GET /api/v1/tables` — Returns all 12 restaurant tables with free/busy/bill_requested status.
- `POST /api/v1/orders` — Places an order. Directly dispatches to cook KDS without manager approval if placed by waiter/reception. Appends to existing table order if table already open.
- `POST /api/v1/orders/:id/request-bill` — Waiter requests bill for table/takeaway; notifies reception.
- `POST /api/v1/orders/:id/delivered` — Waiter marks order delivered.
- `POST /api/v1/orders/:id/cancel-item` — Waiter cancels sent item (requires reason; requires manager PIN if > ₹500).

### 5.2 Cook & KDS API (`/api/v1/kitchen`)
- `GET /api/v1/kitchen/kots` — Returns active KOTs categorized into New, Preparing, and Ready.
- `POST /api/v1/kitchen/kots/:id/accept` — Atomic accept: first cook claims ticket; others silenced.
- `POST /api/v1/kitchen/kots/:id/ready` — Marks KOT ready; triggers `ready_for_pickup` alarm to waiter.
- `POST /api/v1/kitchen/kots/:id/running-late` — Adds estimated prep time (+5m/+10m) and notifies waiter.
- `POST /api/v1/kitchen/kots/:id/reject-item` — Rejects an item as out of stock, marks item sold out globally, and alerts waiter/manager.

### 5.3 Housekeeping API (`/api/v1/housekeeping`)
- `GET /api/v1/housekeeping/tasks` — Returns housekeeping task list grouped into To Do, In Progress, Done.
- `POST /api/v1/housekeeping/tasks/:id/accept` — First housekeeper claims task atomically.
- `POST /api/v1/housekeeping/tasks/:id/start` — Housekeeper marks task started.
- `POST /api/v1/housekeeping/tasks/:id/complete` — Housekeeper finishes task; sets room `available` if dirty; notifies reception.
- `POST /api/v1/housekeeping/service-request` — Staff requests service for an occupied room.
- `POST /api/v1/housekeeping/maintenance` — Housekeeper reports room maintenance defect with note & photo.

### 5.4 Shifts & Alarms API (`/api/v1/staff`)
- `GET /api/v1/staff/shift` & `POST /api/v1/staff/shift/toggle` — Retrieves and toggles on-duty shift status.
- `GET /api/v1/alarms/active` & `POST /api/v1/alarms/:id/claim` — Filtered by role and on-duty status.

---

## 6. Implementation Steps

1. **Step 1: Data Model & Seed Setup**
   - Add `restaurant_tables`, `kots`, `housekeeping_tasks`, `staff_shifts`, and extended order fields to `client.ts` and `@coastal-view/shared`.
   - Seed 12 restaurant tables, initial staff shifts, and verify user credentials (`waiter`, `cook`, `housekeeping`).

2. **Step 2: API Endpoints & RBAC Security**
   - Implement tables router, KDS endpoints, housekeeping endpoints, and shift toggle endpoint.
   - Enforce strict `requireRole` and `requirePermission` guards. Ensure 403 on cross-access.
   - Wire audit logs on all transitions.

3. **Step 3: Waiter UI (`/pos` & `WaiterPage.tsx`)**
   - Build responsive mobile-first UI with Table picker, Room picker (occupied only with guest first name), and Takeaway picker.
   - Implement category chips, veg/non-veg badges, time-based filters, modifiers, item notes, and sticky cart bar.
   - Support appending items to existing open tables, direct-to-cook dispatch, and bill requests.

4. **Step 4: Cook KDS UI (`/kitchen-kds` & `CookKDSPage.tsx`)**
   - Build high-contrast 3-column dark board (`New`, `Preparing`, `Ready`).
   - Implement looping alarm, atomic Accept & Start claim, Mark Ready, Running Late, and Out-of-Stock rejection.

5. **Step 5: Waiter Pickup Alarm & Escalation Engine**
   - Implement full-screen popup for `ready_for_pickup` with big Room/Table text, audio loop, vibration, and speech.
   - Wire 60-second escalation to all on-duty waiters, and 3-minute escalation to manager.
   - Wire "Picking up" and "Delivered" actions.

6. **Step 6: Housekeeping UI (`/housekeeping` & `HousekeepingPage.tsx`)**
   - Build task cards (`To Do`, `In Progress`, `Done`) with priority sorting and guest name suppression (room number only).
   - Hook checkout trigger (with same-day arrival priority alert), staff service requests (normal & emergency), and maintenance issue reporting.
   - Implement checklist, atomic claim, and room status update on completion.

7. **Step 7: Testing & Verification**
   - Vitest unit & integration tests covering all 10 prompt scenarios.
   - Playwright end-to-end tests at phone viewport (390x844) for the 3 user journeys.
   - Run linter, type-checker, and full test suite.

---

## 7. Verification & Test Plan (§7)

### 7.1 Automated Vitest Test Suite (`apps/api/test/staff-roles.test.ts`)
1. **Direct Cook Dispatch vs Guest Portal:**
   - Waiter places Table order $\rightarrow$ directly reaches Cook KDS (`placed`) without manager approval.
   - Waiter places Room order $\rightarrow$ directly reaches Cook KDS and charges room folio in same transaction.
   - Waiter places Takeaway order $\rightarrow$ directly reaches Cook KDS.
   - Guest portal order $\rightarrow$ still requires manager approval (`pending_approval`).
2. **Occupied Room Validation:**
   - Waiter places room order for an available/unoccupied room $\rightarrow$ rejected with `400 Bad Request`.
3. **Cook Atomic Claim Concurrency:**
   - Two cooks simultaneously call Accept on the same KOT $\rightarrow$ exactly one claims successfully; the other receives `409 Conflict` and UI displays `"Accepted by <name>"`.
4. **Waiter Pickup Alarm & Escalation Timers:**
   - Cook marks ready $\rightarrow$ placing waiter receives `ready_for_pickup` alarm with ROOM/TABLE.
   - If placing waiter is off-shift or inactive for 60s $\rightarrow$ alarm escalates to all on-duty waiters (`escalationLevel: 1`).
   - If inactive after 3 minutes $\rightarrow$ alarm escalates to manager (`escalationLevel: 2`).
5. **Checkout Housekeeping Trigger & Priority:**
   - Guest checkout creates `checkout_clean` task and alarm with room number.
   - If an arrival is scheduled today for that room $\rightarrow$ marked `PRIORITY` with `"needed by <arrival time>"`.
6. **Service Requests & Emergency Alarm:**
   - Staff creates service request $\rightarrow$ creates task & alarm.
   - Emergency service request rings continuously until claimed.
7. **Housekeeping Atomic Claim & Clean Transition:**
   - Two housekeepers accept task simultaneously $\rightarrow$ first claims; second is rejected.
   - Marking clean transitions room to `available` if it was dirty and notifies reception.
   - Completing a service request in an occupied room does not change room occupancy status.
8. **Out-of-Stock Item Rejection:**
   - Cook rejects item with reason $\rightarrow$ item marked sold out globally (`is_sold_out: true`), alerts waiter and manager.
9. **Strict RBAC & Privacy Protection:**
   - Waiter, Cook, and Housekeeper each receive `403 Forbidden` on every other role's restricted endpoints.
   - Response payloads verified: Cook sees no billing, guest names, or ID data. Housekeeper sees no billing or guest names. Waiter sees no other rooms' billing totals or guest IDs.

### 7.2 Playwright Mobile E2E Tests (Phone Viewport: 390x844)
1. **Journey 1 (Waiter to Cook to Waiter Pickup):**
   - Waiter logs in at `/staff` on mobile viewport, navigates to `/pos`, selects Table 3, adds 2 items, sends to kitchen.
   - Cook logs in at `/kitchen`, sees ticket in `New` with buzzer, taps "Accept & Start", then taps "Mark Ready".
   - Waiter screen receives full-screen pickup alarm, taps "Delivered" $\rightarrow$ table transitions to bill pending.
2. **Journey 2 (Checkout to Housekeeping):**
   - Reception settles folio for Room 101 with an arrival due today $\rightarrow$ checkout clean triggered with PRIORITY tag.
   - Housekeeper logs in at `/staff`, opens `/housekeeping`, sees priority card with "Needed by 12:00 PM", taps "Accept", completes checklist, taps "Mark Clean & Ready" $\rightarrow$ Room 101 becomes `available`.
3. **Journey 3 (Service Request to Housekeeping):**
   - Waiter/Reception taps "Request Service" on occupied Room 102 (Emergency Towels).
   - Housekeeper screen receives emergency alarm, taps "Accept", and marks completed.
