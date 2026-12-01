# Guest Order Flow & Service Fulfillment Plan

> **Status:** Drafted for User Review & Explicit Approval  
> **Directive:** Do not implement code until user responds with **“go”**.  
> **Scope:** Complete replacement of guest portal access rules and order dispatch state machine.  
> **Key Principle:** Reuse existing menu, orders, alarm engine, notifications, waiter screen, cook KDS, housekeeping board, Android app, and Settings. **Do not rebuild what exists.**

---

## Executive Summary & What Replaces What

| Feature | Earlier Rule (To Be Replaced) | New Rule (This Plan) |
|---|---|---|
| **Guest Entry Flow** | Portal opens with Room Number + Name prompt before menu is visible. | **Browse First, Verify at Checkout:** Portal opens directly on the menu. Room number, name, and optional mobile last-4 asked **only upon tapping “Place order”** via a modal popup. Cart remains visible behind popup. |
| **Catalog Scope** | Food & Beverage menu only. Non-food requests stripped. | **Two Tabs:** **Food and Drinks** (existing menu) + **Room Items** (towels, soap, shampoo, water, extra pillow, blanket, dental kit, slippers, iron, hairdryer). Catalogue managed in Settings. |
| **Staff Order Action** | Manager only had binary Approve (dispatched straight to cook) or Decline. | **Three Primary Actions:** **CONFIRM**, **HOLD**, **CANCEL**. Plus **Edit**, **Call Room**, and **Confirmed by Phone**. First action wins across Manager and Reception. |
| **Food Kitchen Dispatch** | Manager approval sent order directly to Cook KDS. | **Waiter-First Flow:** `CONFIRM` alerts **Waiters on duty** (`order_for_waiter`). First waiter to accept becomes owner -> creates KOT & alerts **Cooks** (`order_for_kitchen`) -> Cook marks `READY` -> alerts **Owning Waiter** (`ready_for_pickup`) -> Waiter delivers -> Room-bill posted to folio **only at delivery**. |
| **Room Items Dispatch** | N/A (previously removed). | `CONFIRM` alerts **Housekeeping on duty** (`housekeeping_request`). First housekeeper to accept claims and delivers. Charged items post to folio at delivery. Cook & waiter not involved. |
| **Data Visibility** | Some staff endpoints returned guest names or payment info broadly. | **Server-Enforced Redaction:** Waiters see room + items + notes (no guest name, no payment). Cooks see room/table + items + notes. Housekeeping sees room + items. Only Owner, Manager, and Reception see guest names, verification badges, and payment choices. |

---

## 1. End-to-End State Machine Diagram

```mermaid
stateDiagram-v2
    [*] --> BrowseMenu: Guest visits /order
    BrowseMenu --> CartUpdated: Add Food or Room Items (saved in LocalStorage)
    CartUpdated --> VerificationPopup: Tap "Place order"
    
    state "Checkout Verification" as Checkout {
        VerificationPopup --> SessionCreated: Enter Room + Name (+ Mobile last-4 if req)
        SessionCreated --> NewOrderPlaced: Submit (Identical response on wrong details)
    }

    state "Staff Review (Manager / Reception)" as StaffReview {
        NewOrderPlaced --> New: Order created (status: "new")
        New --> OnHold: HOLD (reason + reminder timer)
        OnHold --> New: Reminder timer fires / Staff re-evaluates
        OnHold --> Cancelled: CANCEL (reason + tell guest text)
        New --> Cancelled: CANCEL (reason + tell guest text)
        New --> Confirmed: CONFIRM (verified, or mismatch/high-value confirmed by phone)
        OnHold --> Confirmed: CONFIRM (after calling room or resolving delay)
    }

    state "Food & Drinks Flow" as FoodFlow {
        Confirmed --> WaiterAlarm: Emit order_for_waiter to all on-duty waiters
        WaiterAlarm --> WaiterAssigned: 1st Waiter ACCEPTS (claims order owner)
        WaiterAssigned --> CookAlarm: Auto-create KOT + emit order_for_kitchen
        CookAlarm --> Preparing: 1st Cook ACCEPTS AND START
        Preparing --> Ready: Cook marks READY
        Ready --> PickupAlarm: Emit ready_for_pickup to Owning Waiter (popup)
        PickupAlarm --> OnTheWay: Waiter taps "Picking up"
        OnTheWay --> DeliveredFood: Waiter delivers & taps "Delivered"
        DeliveredFood --> FolioPosted: Atomic room-bill charge posted to folio (once)
    }

    state "Room Items Flow" as HousekeepingFlow {
        Confirmed --> HousekeepingAlarm: Emit housekeeping_request to on-duty HK
        HousekeepingAlarm --> HKAssigned: 1st Housekeeper ACCEPTS
        HKAssigned --> DeliveredHK: Housekeeper delivers & taps "Delivered"
        DeliveredHK --> HKFolioPosted: Charged room items posted to folio (once)
    }

    DeliveredFood --> Done: Guest taps "Received" & rates
    DeliveredHK --> Done: Completed
    Done --> [*]
    Cancelled --> [*]
```

---

## 2. Guest Portal: Browse First, Verify at Checkout

### 2.1 Public Access & Catalogue Browsing (Zero Friction)
- **Direct Entry:** Navigating to `/order` directly displays the hotel dining & service catalogue. No room number, guest name, token, or mobile prompt appears on landing.
- **Header & Navigation:**
  - Property logo & name (from `system_settings`).
  - Reception contact button: `Need help? Call reception` with dynamic `tel:` link (`reception_phone`, fallback `contact_phone`).
  - Bilingual switcher: English / Hindi (`EN` / `हिन्दी`) toggling all category titles, badges, badges, prompts, and modal messages.
  - Active View Tabs:
    1. **Food and Drinks:** Rich menu with category pills, live search bar, veg / non-veg / egg badges, spice level indicator, allergens list, prep time, modifier selectors, sold-out flags, and time-based availability (e.g., breakfast vs dinner menu).
    2. **Room Items:** Service catalog for in-room essentials: towels, bathing soap, shampoo, packaged water bottles, extra pillows, blanket, dental kit, bedroom slippers, iron & ironing board, hairdryer, etc.
- **Sticky Cart Bar:**
  - Positioned at the bottom of the viewport (mobile-first, 390px responsive).
  - Displays: Total item count, summary preview, and total price (`₹0` if all room items are complimentary).
  - **LocalStorage Persistence:** Cart state is mirrored in `localStorage` under `coastal_guest_cart` with item IDs, quantities, modifiers, and notes. Survives full page reload. Contains **zero personal data / PII**.

### 2.2 Checkout Verification Popup
When the guest taps **“Place order”**:
1. The sticky cart remains open/visible in the background overlay.
2. A modal dialog pops up requiring:
   - **Room Number** (e.g., `101`, normalized and trimmed).
   - **Guest Name** (entered name; ignored honorifics/titles).
   - **Lead Guest Mobile Last 4 Digits:** Visible and required **only** when `system_settings.guest_portal_require_mobile_last4 === true`.
   - **Payment Choice (for Food & Drinks):**
     - `Add to room bill` (posts to room folio upon physical delivery).
     - `Pay now` (Razorpay UPI/Card/Netbanking — visible **only** if `ONLINE_PAYMENTS_ENABLED === true`).
   - Short privacy disclosure: *"Your room number, typed name, and order items are shared only with hotel staff to fulfill this request. [CONFIRM WITH LAWYER: DPDP Act 2023]"*

### 2.3 Verification Logic, Zero-Leak Privacy & Rate Limiting
- **Fuzzy Match Engine (`name-matcher.ts`):** Matches entered name against **all guests of the active stay** in the room (lead guest first, then registered stay occupants).
  - Case-insensitive, whitespace & punctuation stripped.
  - Strips honorifics (`mr`, `mrs`, `ms`, `dr`, `smt`, `shri`, etc.).
  - Accepts any token order (`"Sen Rahul"` == `"Rahul Sen"`).
  - Initials tolerant (`"R Sen"` == `"Rahul Sen"`).
  - Typo tolerant (bounded Levenshtein distance: `<= 1` for 3-5 chars, `<= 2` for 6+ chars).
- **Strict Information Barrier (Zero Leak):**
  - The API response is **byte-for-byte identical, status-code identical (`200 OK`), and timing-padded (`>= 60ms`)** across:
    1. Non-existent room (e.g. Room `999`).
    2. Room exists but is unoccupied / clean / dirty / maintenance.
    3. Room is occupied, but name or mobile last-4 does not match.
  - The response **never** leaks who is staying, whether the room is occupied, check-in dates, or folio status.
- **Mismatch & Unoccupied Handling:**
  - **Occupied Room + Name Mismatch:** The order is **not blocked**. It is submitted and flagged for staff: `NAME MISMATCH. Call the room to confirm`. It **cannot** be posted to the room bill until staff record `Confirmed by phone`.
  - **Unoccupied or Nonexistent Room:** The order is routed to a quiet `Unverified requests` list on the reception dashboard. **No alarms are sounded.** The records are automatically purged after the retention window (default 24 hours).
  - **High-Value Orders:** Orders exceeding `guest_portal_high_value_threshold_paise` (default ₹3,000 / `300000` paise) require phone confirmation before being confirmed to the room bill.
- **Sessions & Anti-Abuse:**
  - Cookie `coastal_guest_session`: `HttpOnly`, `Secure` (in prod), `SameSite=Lax`, with fallback token in IndexedDB (`X-Guest-Session` header).
  - **Never use IP address** to identify or rate-limit a guest (all rooms share the property's WiFi gateway IP).
  - Rate limits applied per session and per room number (`max_orders_per_room_per_hour = 5`).
  - Honeypot input (`companyFax`) and Cloudflare Turnstile required after `>= 3` repeated verification failures.
  - Very high per-IP safety-net DDoS ceiling (3,000 req / 15 min) strictly for infrastructure flood protection.
  - Sessions automatically revoke upon check-out (`db.settleFolio`).

### 2.4 Live Guest Order Tracker
The guest tracker view (`/order` tracker modal or "My Orders" tab) displays real-time progress:
- **Status Stepper:**
  - `Received`: Order submitted, awaiting staff review.
  - `On hold`: Staff paused order (shows polite guest reason, e.g., *"Calling room to confirm details"*, *"Kitchen preparing rush"*).
  - `Confirmed`: Staff approved request.
  - `Waiter assigned`: Waiter has claimed the food order.
  - `Preparing`: Kitchen chef is preparing dishes / Housekeeping packing items.
  - `Ready`: Kitchen finished cooking; awaiting pickup.
  - `On the way`: Waiter / Housekeeper en route to Room `<roomNumber>`.
  - `Delivered`: Arrived at room.
  - `Cancelled`: Staff cancelled with polite explanation.
- **Estimated Arrival Time (ETA):** Live countdown based on ticket prep time.
- **Post-Delivery Feedback:** Once `Delivered`, the guest can tap **“Received”** and submit a 1 to 5 star rating with optional remarks.

---

## 3. Staff: Guest Orders Section (Manager & Reception Dashboards)

### 3.1 Board Layout & Navigation
- **Sidebar & Dashboard Tile:** New prominent **“Guest Orders”** item and tile on Manager and Reception dashboards.
  - Live pulse badge showing count of active unhandled orders: `(New: X, Held: Y)`.
  - Role-protected: Accessible strictly to `owner`, `manager`, and `reception`.
- **5-Column Kanban Board:**
  1. **New:** Incoming orders requiring staff action.
  2. **On hold:** Held requests awaiting timer expiration, room phone call, or guest callback.
  3. **In progress:** Confirmed orders currently with waiter, kitchen, or housekeeping.
  4. **Done:** Successfully delivered and billed orders.
  5. **Cancelled:** Rejected or cancelled requests with audit trail.

### 3.2 Guest Order Card Details
Each card in `New` and `On hold` presents:
- **Room Number** (large high-contrast badge).
- **Guest Name Comparison (Staff ONLY):**
  - `Typed by guest:` `<enteredName>`
  - `Lead guest on stay:` `<realLeadGuestName>`
  - Badge: `VERIFIED` (green) or `NAME MISMATCH` (bold red banner: `NAME MISMATCH. Call the room to confirm`).
- **Order Category & Items:**
  - Badge: `Food & Drinks` or `Room Items`.
  - Item list with quantities, item-level modifiers, and cooking/delivery notes.
- **Financial Details:**
  - Total amount in INR.
  - Payment method: `Add to room bill` or `Paid via Razorpay (Online)`.
- **Urgency Indicator:** Waiting timer ticking live:
  - Green / Normal: `< 60 seconds`.
  - Amber warning: `60 - 120 seconds`.
  - Red flashing: `> 120 seconds`.
- **High-Value Notice:** Banner for orders `> ₹3,000` (`HIGH-VALUE ORDER — Call confirmation required`).

### 3.3 Staff Actions & Atomic Claiming
1. **CONFIRM:**
   - Validates business constraints: If `NAME MISMATCH` or `High-Value`, the staff **must** record `Confirmed by phone` before confirming to the room bill, or manually switch payment choice to `Pay now / Cash on delivery`.
   - Transitions order status to `confirmed`.
   - Automatically triggers the post-confirmation dispatch pipeline (Section 4).
2. **HOLD:**
   - Prompts modal with mandatory **Hold Reason**:
     - Pre-defined: `"Calling the room"`, `"Kitchen busy / delay"`, `"Item temporarily out of stock"`, `"Kitchen closed / opening soon"`, `"Other"`.
     - Checkbox: *"Show this reason to the guest"* (polite guest wording).
     - **Reminder Timer:** Dropdown defaulting to **10 minutes** (options: 5m, 10m, 15m, 30m).
   - Silences current alarm across all devices.
   - When timer expires: Triggers a normal-priority reminder alarm (`order_held_reminder`) to Reception and Manager. If unhandled after 5 minutes, escalates to Manager red banner.
   - Order remains in `On hold` column; staff can tap `Confirm` or `Cancel` at any time.
3. **CANCEL:**
   - Mandatory internal cancellation reason + public *"Message for the guest"*.
   - If payment was made online (`razorpay`), flags order for payment refund approval in reports.
   - No charge is posted to the folio. Order transitions to `cancelled`.
4. **Secondary Utilities:**
   - **Edit:** Staff can modify quantities, remove out-of-stock items, or update notes before confirming.
   - **Call Room:** Displays room phone extension / lead guest mobile.
   - **Confirmed by Phone:** Records `call_confirmed_by` and `call_confirmed_at` with one click.
5. **First Action Wins (Atomic Claiming):**
   - Implemented via atomic SQL / memory CAS:
     ```sql
     UPDATE orders
     SET status = $newStatus, handled_by = $staffId, handled_at = NOW()
     WHERE id = $orderId AND status IN ('new', 'on_hold')
     RETURNING *;
     ```
   - Instantly cancels alarm across all devices via WebSockets / SSE / Firebase Data Push.
   - Non-winning staff member receives instant toast: `“Order handled by <Staff Name>”`.

---

## 4. Post-Confirm State Machine & Alarm Ladder

### 4.1 Food and Beverage Orders (Waiter -> Cook -> Waiter -> Room)

```text
[Manager/Reception CONFIRM]
          │
          ▼
   Alarm: order_for_waiter (broadcast to all on-duty waiters)
   Escalation: 60s -> loud repeat + Reception/Manager alert; 3m -> Manager RED
          │
          ▼
   1st Waiter ACCEPTS (claims ownership, assigned_waiter_id = waiter.id)
   Other waiters see: "Accepted by <Waiter Name>"
          │
          ▼
   Creates Kitchen Order Ticket (KOT)
   Alarm: order_for_kitchen (broadcast to Cook KDS)
   Escalation: 3m unaccepted -> Manager alert
          │
          ▼
   1st Cook ACCEPTS AND START (ticket status -> "preparing")
          │
          ▼
   Cook marks READY (ticket status -> "ready")
          │
          ▼
   Alarm: ready_for_pickup sent to OWNING WAITER
   Full-screen modal popup on waiter screen / Android app:
   [ROOM 101] · Items Summary · Buttons: ["Picking up"] ["Delivered"]
   Fallback: If owning waiter off-shift or silent for 60s -> alert all waiters -> 3m Manager
          │
          ▼
   Waiter delivers to room & taps DELIVERED
   (Optional: Guest confirms "Received" on tracker)
          │
          ▼
   FOLIO POSTING:
   If paymentChoice === "room_bill", atomically posts to room folio exactly ONCE.
   If pay_now, payment was already recorded; marks order completed.
```

- **Cook Rejection Flow (Out of Stock):**
  - If cook flags an item sold out during preparation:
    - Item is automatically flagged `is_sold_out: true` in `menu_items` (preventing further orders).
    - Emits alert to the **owning waiter** and **manager**.
    - Staff opens order card, edits or substitutes item with guest consent, or cancels order.

### 4.2 Room Items Orders (Housekeeping Only)

```text
[Manager/Reception CONFIRM]
          │
          ▼
   Alarm: housekeeping_request (broadcast to on-duty Housekeeping)
   Waiters and Cooks are NOT alerted; KOT is NOT created.
          │
          ▼
   1st Housekeeper ACCEPTS (claims task, status -> "in_progress")
          │
          ▼
   Housekeeper gathers items, delivers to Room, and taps DELIVERED
          │
          ▼
   FOLIO POSTING:
   If any catalogue items are charged (non-zero rate_paise),
   atomically posts service charge + 18% GST to folio exactly ONCE.
   Free items complete with zero folio charge.
```

### 4.3 Alarm Engine & Android App Lock-Screen Privacy
- **Alarm Types Reused:**
  1. `new_guest_order`: Targets Manager and Reception.
  2. `order_held_reminder`: Targets Manager and Reception after hold timer.
  3. `order_for_waiter`: Targets on-duty Waiters (escalates to Manager).
  4. `order_for_kitchen`: Targets on-duty Cooks (escalates to Manager).
  5. `ready_for_pickup`: Targets Owning Waiter (escalates to all waiters, then Manager).
  6. `housekeeping_request`: Targets on-duty Housekeeping.
- **Lock-Screen Privacy Compliance:**
  - Android FCM push payload and lock-screen notification display **ONLY**:
    - **Room Number** (e.g. `Room 101`)
    - **Alarm Type** (e.g. `Order for Waiter`, `Kitchen Order Ready`, `Housekeeping Request`)
  - **Zero PII on Lock-Screen:** Guest names, mobile numbers, item details, and payment options are strictly omitted from lock-screen notifications.

---

## 5. Who Sees What (Server-Enforced Data Projection)

To ensure privacy, RBAC, and data security, endpoints project strictly sanitized DTOs:

| Field | Waiter | Cook | Housekeeping | Owner / Manager / Reception | Guest Portal |
|---|:---:|:---:|:---:|:---:|:---:|
| **Room Number** | ✅ Yes | ✅ Yes (or Table) | ✅ Yes | ✅ Yes | ✅ Yes (Entered) |
| **Items, Modifiers & Notes** | ✅ Yes | ✅ Yes | ✅ Yes (Room items) | ✅ Yes | ✅ Yes (Own order) |
| **Guest Typed Name** | ❌ NO | ❌ NO | ❌ NO | ✅ Yes | ✅ Yes (Entered) |
| **Stay Guest Real Name** | ❌ NO | ❌ NO | ❌ NO | ✅ Yes | ❌ NO |
| **Verification Badge** | ❌ NO | ❌ NO | ❌ NO | ✅ Yes | ❌ NO |
| **Payment Method / Totals** | ❌ NO | ❌ NO | ❌ NO | ✅ Yes | ✅ Yes (Own total) |
| **Folio Billing Access** | ❌ NO | ❌ NO | ❌ NO | ✅ Yes | ❌ NO |

- **Network / Router Boundary:**
  - `/api/v1/guest/*` routes do not accept staff JWTs and reject any requests without valid guest session or public whitelist.
  - Staff routes (`/api/v1/orders/*`, `/api/v1/kitchen/*`, `/api/v1/housekeeping/*`) strictly require staff JWT authentication and permission checks (`requirePermission(PermissionCode.ORDER_APPROVE)`).

---

## 6. Database & Model Schema Updates

### 6.1 `orders` Table Extensions
```typescript
export interface OrderRecord {
  id: string;
  order_number: string;
  source: "waiter" | "reception" | "guest_portal";
  type: "food" | "room_items";                                 // NEW: order type
  target_type: "room" | "takeaway" | "table";
  room_id?: string | null;
  stay_id?: string | null;
  room_number?: string | null;
  table_id?: string | null;
  table_number?: string | null;
  guest_name?: string | null;                                  // Typed guest name
  guest_session_id?: string | null;                            // Linked session
  tracking_id: string;                                         // Public opaque tracking UUID
  
  // State machine status
  status: 
    | "new" 
    | "on_hold" 
    | "confirmed" 
    | "waiter_assigned" 
    | "preparing" 
    | "ready" 
    | "on_the_way" 
    | "delivered" 
    | "cancelled" 
    | "rejected";

  // Hold & Cancellation metadata
  hold_reason?: string | null;
  hold_until?: string | null;                                  // ISO timestamp for reminder
  hold_reminded?: boolean;
  cancel_reason?: string | null;
  cancel_tell_guest?: string | null;

  // Approval & Assignment audit
  confirmed_by?: string | null;
  confirmed_at?: string | null;
  assigned_waiter_id?: string | null;
  assigned_waiter_name?: string | null;
  waiter_assigned_at?: string | null;
  picked_up_at?: string | null;
  delivered_at?: string | null;

  // Verification & Phone Confirmation
  verification_status?: "verified" | "mismatch" | "unoccupied";
  call_confirmed_by?: string | null;
  call_confirmed_at?: string | null;
  high_value_flag?: boolean;

  // Billing & Payment
  subtotal_paise: number;
  tax_paise: number;
  total_paise: number;
  payment_choice: "room_bill" | "pay_now";
  payment_status: "charged_to_room" | "paid_online" | "pending";
  razorpay_order_id?: string | null;
  razorpay_payment_id?: string | null;
  folio_charge_id?: string | null;                             // Exact-once folio link

  // Feedback
  guest_rating?: number | null;
  guest_feedback?: string | null;

  notes?: string | null;
  created_at: string;
  updated_at: string;
}
```

### 6.2 `order_status_history` Table
```typescript
export interface OrderStatusHistoryRecord {
  id: string;
  order_id: string;
  from_status: string;
  to_status: string;
  changed_by: string;                                          // User ID or "guest" or "system"
  changed_by_name: string;
  role: string;
  reason?: string | null;
  notes?: string | null;
  created_at: string;
}
```

### 6.3 `room_item_catalogue` Table
```typescript
export interface RoomItemCatalogueRecord {
  id: string;
  name: string;
  name_hi?: string;
  photo_url?: string;
  limit_per_request: number;                                   // Max qty guest can request at once
  is_free: boolean;                                            // true = complimentary, false = charged
  rate_paise: number;                                          // 0 if free, e.g. 5000 = ₹50
  tax_category_id: string;                                     // links to gst tax category (e.g. 18% services)
  sac_code: string;                                            // e.g. 999799
  gst_percent: number;                                         // e.g. 18
  active: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}
```

---

## 7. Step-by-Step Implementation Plan

### Step 1: Database & Model Layer (`apps/api/src/db/client.ts`)
- Update `OrderRecord` with `type`, `status` enum, hold fields, assignment fields, `tracking_id`, and `guest_session_id`.
- Add `orderStatusHistory` collection and `RoomItemCatalogueRecord` collection.
- Seed default Room Items: Bath Towel, Hand Towel, Dental Kit, Bathing Soap, Herbal Shampoo, Bottled Mineral Water, Extra Pillow, Woolen Blanket, Bedroom Slippers, Iron & Ironing Board, Hairdryer.
- Implement atomic transaction methods:
  - `claimGuestOrderAction(orderId, action, staffId, staffName, payload)`
  - `assignOrderWaiter(orderId, waiterId, waiterName)`
  - `markOrderDeliveredAndPostFolio(orderId, staffId)` (idempotent, posts exactly once)

### Step 2: Guest Portal Backend Router (`apps/api/src/modules/guest/guest.router.ts`)
- Make `GET /api/v1/guest/menu` and `GET /api/v1/guest/room-items` **publicly accessible without prior session**.
- Update `POST /api/v1/guest/orders`:
  - Accepts checkout payload with `{ roomNumber, guestName, mobileLast4, paymentChoice, items, type }`.
  - Runs fuzzy name matching and creates session + order in one unified transaction.
  - Enforces identical responses for invalid room / mismatch / unoccupied rooms.
- Add `POST /api/v1/guest/orders/:trackingId/received` for post-delivery rating.

### Step 3: Staff Orders Backend Router (`apps/api/src/modules/orders/orders.router.ts`)
- `GET /api/v1/orders/guest-orders`: Returns grouped board columns (`new`, `on_hold`, `in_progress`, `done`, `cancelled`).
- `POST /api/v1/orders/:id/confirm`: Enforces phone confirmation check for mismatch/high-value -> transitions to `confirmed` -> fires `order_for_waiter` or `housekeeping_request`.
- `POST /api/v1/orders/:id/hold`: Records reason, sets `hold_until` timestamp, silences alarm, schedules reminder.
- `POST /api/v1/orders/:id/cancel`: Records reason and public message, flags online refund if needed.
- `POST /api/v1/orders/:id/waiter-accept`: Atomic waiter claim -> assigns `assigned_waiter_id` -> generates KOT & emits `order_for_kitchen`.
- `POST /api/v1/orders/:id/waiter-pickup`: Transitions status to `on_the_way`.
- `POST /api/v1/orders/:id/waiter-delivered`: Marks `delivered` -> posts room charge to folio.

### Step 4: Housekeeping & Kitchen Handlers
- Update `kitchen.router.ts`:
  - On cook marking ready -> emits `ready_for_pickup` explicitly to `assigned_waiter_id`.
  - Cook out-of-stock reject -> marks item sold out, alerts owning waiter and manager.
- Update `housekeeping.router.ts`:
  - Handles `housekeeping_request` for room items.
  - On deliver -> triggers folio posting if charged items.

### Step 5: Frontend Guest Portal (`apps/web/src/pages/GuestPortalPage.tsx`)
- Refactor landing view to immediately display menu and room items tabs.
- Implement LocalStorage sticky cart bar.
- Build Place Order Verification Modal (Room, Name, Mobile last-4, Payment choice).
- Implement Live Stepper Tracker with On-hold & Cancelled polite staff reasons, plus delivery rating.

### Step 6: Frontend Staff Boards (`DashboardPage.tsx`, `WaiterPage.tsx`, `CookKDSPage.tsx`, `HousekeepingPage.tsx`)
- Add **“Guest Orders”** Kanban board view & dashboard tile with live badges.
- Add Confirm / Hold / Cancel modal workflows with atomic error handling.
- Update `WaiterPage.tsx`: Listen for `order_for_waiter` -> show Accept button -> on cook ready show full-screen modal with Room Number, Picking up, and Delivered.
- Update `SettingsPage.tsx`: Add Room Items Catalogue management (add/edit items, limits, charge, tax category).

---

## 8. Verification & Test Plan

### 8.1 Unit & Integration Tests (`apps/api/test/guest-order-flow.test.ts`)
1. **Public Browse:** `/api/v1/guest/menu` and `/api/v1/guest/room-items` return 200 without cookies or room prompt.
2. **Checkout Verification:** Mismatch, non-existent, and unoccupied rooms produce identical responses and timing.
3. **Staff Confirm/Hold/Cancel:**
   - Confirm verified order alerts waiters. Mismatch order blocked from room-bill confirm until phone verified.
   - Hold silences alarms and schedules reminder; does not post to folio or notify kitchen/waiter.
   - Cancel sets reason, does not post to folio.
4. **Atomic Claiming:** Two staff confirming/claiming simultaneously -> exactly one succeeds, second gets 409 with handler name.
5. **State Progression (Waiter -> Cook -> Waiter -> Delivery):**
   - Waiter acceptance creates KOT and alerts kitchen.
   - Cook ready alerts owning waiter.
   - Delivery posts folio charge exactly once.
6. **Data Isolation (Who Sees What):** Waiter, Cook, and Housekeeping responses do not contain guest names or payment info.

### 8.2 End-to-End Playwright Tests (`tests/e2e-guest-order-journey.spec.ts`)
- Mobile viewport (`390x844`):
  1. **Full Happy Path:** Guest browses menu -> adds items -> taps Place Order -> modal prompts details -> Manager confirms -> Waiter accepts -> Cook starts and completes -> Waiter picks up and delivers -> Guest confirms received -> Folio checked.
  2. **Hold Journey:** Order placed -> Manager puts On Hold with reason -> Guest sees hold notice -> Hold reminder fires -> Manager confirms -> Waiter flow completes.
  3. **Cancellation Journey:** Order placed -> Staff cancels with reason -> Guest tracker shows polite cancellation message -> No folio charge posted.

---

## 9. Legal & Regulatory Disclosures

- **[CONFIRM WITH LAWYER: DPDP Act 2023]**
  - Guest personal data (typed name, room number, mobile digits) is collected strictly under the reasonable purpose of fulfillment of dining and hospitality services during the guest's stay.
  - Zero PII is displayed on lock screens or pushed over unencrypted channels.
  - Data is retained strictly during the active stay and purged/anonymized at checkout.
- **[CONFIRM WITH CA: GST Act 2017]**
  - Restaurant Food & Beverages: 5% Food GST without ITC under SAC 996331/996332.
  - Charged Room Services / Amenities: 18% GST with ITC eligibility under SAC 999799 / 998721.
  - In-room complimentary items: Zero GST invoiced.

---

> **Awaiting User Confirmation:** Reply with **“go”** to proceed with implementation.
