# Stage 3: Restaurant Menu, POS, KOT, Kitchen Display and Waiter Screen — Plan

Per the build guide:
> *"STAGE 3: Restaurant menu, POS, KOT, kitchen display and waiter screen. Plan first, then wait for 'go'."*

---

## 1. Overview & Workflows

Stage 3 builds the comprehensive Food & Beverage (F&B) operations engine:
1. **Restaurant & Room Service POS Modal (`Room Service & Dining POS`):**
   - Category filter tabs: `All`, `Beverages`, `Breakfast`, `Snacks`, `Main Course`, `Dessert`.
   - Food item cards with image/icon, category tag, item title, price, and quick-add button.
   - Target Room / Guest selector:
     - Dropdown listing only currently **occupied rooms** with active guest names (e.g. `Room 101 – Rahul Sen`), plus a `— none (takeaway) —` option.
   - Interactive Order Cart:
     - Plus/minus quantity adjusters, item subtotal, 5% Food GST calculation (from statutory tax table), total payable.
     - Special kitchen instructions input.
   - POS Dispatch Buttons:
     - **Charge to Room Bill (Add to Folio):** Posts immediately to the active room's stay folio in the same transaction. Allowed strictly for checked-in rooms.
     - **Print Kitchen KOT Slip:** Generates printable 80mm thermal Kitchen Order Ticket (KOT) with item breakdown and room/guest details.
     - **Direct Cash / UPI (Takeaway):** Settle order immediately for non-room guests.
2. **Kitchen Order Ticket (KOT) Numbering:**
   - Sequential, date-coded ticket numbering: `KOT-YYYYMMDD-001`.
   - Point-in-time price snapshotting (item prices and tax rates are frozen at order time so subsequent menu price edits never alter historical bills).
3. **Kitchen Display System (KDS) for Cook:**
   - High-contrast dark theme display (`#10161a`).
   - Kanban-style operational columns:
     - **NEW (Red `#ff5a5f`):** Incoming tickets with audio chime and preparation timer. Action: *Accept & Start*.
     - **PREPARING (Amber `#ffb02e`):** In-progress food tickets. Action: *Mark Ready*.
     - **READY (Green `#3ddc97`):** Ready for pickup by waiter.
   - Automatic refresh interval for live orders.
4. **Waiter Terminal Screen:**
   - Dedicated quick-access screen with prominent **🍽️ New Order (POS)** button.
   - Active ticket list showing room numbers, ordered items, preparation status, and a **Mark Served / Delivered** button once items are marked ready by the kitchen.
5. **Manager Menu Management:**
   - Sold-out item toggle to immediately prevent waiters and guests from ordering unavailable items.

---

## 2. Database Entities & Models (Stage 3)

1. **`menu_categories`**:
   - `id`: PK (`cat_beverages`, `cat_breakfast`, `cat_snacks`, `cat_main`, `cat_dessert`)
   - `name`: string
   - `display_order`: integer

2. **`menu_items`**:
   - `id`: PK (`menu_chai`, `menu_paratha`, etc.)
   - `category_id`: FK `menu_categories.id`
   - `name`: string
   - `price_paise`: integer
   - `tax_percent`: integer (default 5% Food GST — *CONFIRM WITH CA*)
   - `is_veg`: boolean
   - `is_sold_out`: boolean (default false)
   - `prep_time_minutes`: integer

3. **`orders`**:
   - `id`: PK
   - `order_number`: varchar(50) UNIQUE (`KOT-YYYYMMDD-XXX`)
   - `source`: `waiter` | `reception` | `guest_portal`
   - `room_id`: FK `rooms.id` nullable
   - `stay_id`: FK `stays.id` nullable
   - `target_type`: `room` | `takeaway`
   - `status`: `placed` | `preparing` | `ready` | `delivered` | `cancelled`
   - `subtotal_paise`: integer
   - `tax_paise`: integer
   - `total_paise`: integer
   - `payment_status`: `charged_to_room` | `paid_cash` | `paid_upi` | `pending`
   - `created_by`: FK `users.id`
   - `created_at`, `updated_at`: timestamptz

4. **`order_items`**:
   - `id`: PK
   - `order_id`: FK `orders.id`
   - `menu_item_id`: FK `menu_items.id`
   - `item_name`: varchar(100) (snapshot)
   - `unit_price_paise`: integer (snapshot)
   - `tax_percent`: integer (snapshot)
   - `quantity`: integer
   - `total_paise`: integer (snapshot)

5. **`folio_charges`**:
   - `id`: PK
   - `stay_id`: FK `stays.id`
   - `order_id`: FK `orders.id` nullable
   - `description`: varchar(150)
   - `category`: `Food` | `Beverage` | `Service`
   - `quantity`: integer
   - `unit_rate_paise`: integer
   - `tax_percent`: integer
   - `total_paise`: integer
   - `created_at`: timestamptz

---

## 3. Server-Enforced Rules & Guards
1. **Checked-in Validation:** Charging food to a room is permitted only if the room has an active stay in `stays` (`status = 'active'`). Reject non-checked-in rooms with `400 Bad Request`.
2. **Snapshot Invariance:** Price updates in the menu never alter existing order items or folio lines.
3. **Concurrent Order Posting:** Two waiters posting to the same room simultaneously run in transactions with correct total aggregation.
4. **Role Isolation:** Cook users cannot reach billing, room status changes, or managerial financial reports.

---

## 4. API Endpoints (`apps/api`)

- `GET /api/v1/menu` — List menu items grouped by categories with sold-out flags.
- `PATCH /api/v1/menu/:id/toggle-sold-out` — Manager toggle for sold-out status.
- `POST /api/v1/orders` — Create F&B order:
  - If target is room: validates active stay, creates order, snapshots prices, creates KOT, and adds charge to stay folio in the same transaction.
  - If takeaway: registers order with cash/UPI settlement.
- `GET /api/v1/orders/kitchen-tickets` — Cook KDS endpoint returning live tickets (`placed`, `preparing`, `ready`).
- `PATCH /api/v1/orders/:id/status` — State transition (`placed` -> `preparing` -> `ready` -> `delivered`).
- `GET /api/v1/orders/waiter-tickets` — Waiter view of active table and room delivery tickets.

---

## 5. Testing Suite (Vitest)
1. **Concurrent Room Charge Test:** Two simultaneous orders added to the same room bill yield accurate consolidated totals on the stay folio.
2. **Snapshot Invariance Test:** Modifying an item's price after placing an order does not change the total on previous orders.
3. **Invalid Room Charge Rejection:** Attempting to charge food to an unoccupied or non-existent room fails with `400 Bad Request`.
4. **Cook Role RBAC Guard:** Verification that Cook cannot access billing or user administration endpoints.

---

*Awaiting your review and **`go`** to begin building Stage 3.*
