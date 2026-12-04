# Request Bill Popup & Room Attachment Plan

> **Status:** Plan ready — awaiting your **"go"** before implementation.

---

## 1. Current Behaviour vs New Flow

- **Current:** Clicking **Request Bill** on a `BUSY` table in [RestaurantPage.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/pages/RestaurantPage.tsx) only calls `PATCH /api/v1/tables/:tableNumber/status` to set `status = "bill_requested"`.
- **New Flow:** Clicking **Request Bill** (or **Settle & Free** on a `BILL REQUESTED` table) opens a **Table KOT Bill Popup** (`TableBillModal.tsx`) showing the full consolidated KOT bill for that table, with options to **Print**, **Attach to Room**, **Settle Payment**, and extra POS controls.

---

## 2. What the Popup Shows (KOT Bill Preview)

- **Header:** Hotel name, GSTIN, Table number, Order / KOT number(s), Waiter name, and timestamps.
- **Line Items:** All active (non-cancelled) items across the table's open order(s), quantity, unit rate, line total, and GST breakdown (reusing `@coastal-view/shared` GST engine).
- **Totals:** Subtotal, CGST/SGST (or IGST), optional Discount (with reason), and Grand Total in `₹`.
- **Format Switcher:** `80mm Thermal` (default for restaurant counter) | `A5` | `A4`.

---

## 3. Core Actions in the Popup

### A. Print / Share KOT Bill
1. **Mark Bill Requested + Print:** Sets table status to `bill_requested` (if not already) and opens the formatted 80mm/A5/A4 print view (`window.print()` or PDF download via [pdf-generator.service.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/printing/pdf-generator.service.ts)).
2. **ESC/POS Thermal Output:** Reuses `escpos.ts` for direct thermal printer payload if configured.
3. **Copy / WhatsApp Summary:** One-tap copy of the itemized bill text to send to the guest via WhatsApp.

### B. Attach Bill to Occupied Room (Charge to Room Folio)
1. **Room Selector:** Lists currently **occupied** rooms (`Room 101 — Guest Name`, etc.).
2. **Server Action (`POST /api/v1/orders/:id/attach-room`):**
   - Validates that the selected room is `occupied` with an active `stay_id`.
   - Updates the order: `target_type = "room"`, `room_id`, `room_number`, `stay_id`, `payment_status = "charged_to_room"`, `table_number` preserved in `notes`/metadata for auditability.
   - Frees the restaurant table (`status = "free"`, `current_order_id = null`).
   - Logs `order:attached_to_room` in `audit_logs`.
   - **Result:** The restaurant bill automatically appears on the room's **Check-Out / Final Invoice** folio without double counting in daily revenue.

### C. Settle & Free Table (Direct Payment)
1. **Payment Mode:** `Cash` | `UPI` | `Card` | `Split (Cash + UPI)`.
2. **Server Action (`POST /api/v1/orders/:id/settle`):**
   - Updates `payment_status` (`paid_cash`, `paid_upi`, `paid`), records `payment_mode`, optional `discount_paise` + `discount_reason` (Manager/Owner only above ₹500 or via Manager PIN).
   - Frees the restaurant table (`status = "free"`).
   - Logs `order:settled` in `audit_logs`.

---

## 4. Extra Features Included in the Popup

- **Add More Items:** Quick button to open [POSModal.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/components/ui/POSModal.tsx) for the same table to append items before printing/settling.
- **Split Bill Calculator:** Toggle to split the grand total equally by `N` guests (`₹X per person`) for group tables.
- **Apply Discount:** Flat `₹` or `%` discount with mandatory reason (enforced on server: Waiter/Reception cannot apply large discounts without Manager/Owner PIN).
- **Cancel / Void Item Shortcut:** Quick void of an unserved item with reason (reusing `POST /api/v1/orders/:id/cancel-item` and inventory reservation release).
- **360px Mobile & Desktop Responsive:** Full-screen sheet on 360px phones, centered modal on desktop.

---

## 5. Backend Endpoints & RBAC

| Endpoint | Roles Allowed | Purpose |
|---|---|---|
| `GET /api/v1/tables/:tableNumber/bill-preview` | `waiter`, `reception`, `manager`, `owner` | Returns active order(s), KOT items, GST totals, and occupied rooms list |
| `POST /api/v1/orders/:id/attach-room` | `waiter`, `reception`, `manager`, `owner` | Attaches table order to an occupied room's active stay and frees the table |
| `POST /api/v1/orders/:id/settle` | `reception`, `manager`, `owner` (+ `waiter` if Settings allow) | Marks order paid with mode/discount and frees the table |
| `GET /api/v1/orders/:id/bill-pdf` | `waiter`, `reception`, `manager`, `owner` | Generates downloadable 80mm/A5/A4 PDF KOT bill |

---

## 6. Verification Plan

- **Vitest (`apps/api/test/table-bill-popup.test.ts`):**
  - Bill preview calculation & GST accuracy.
  - Attach to occupied room → verify order appears on room checkout folio & table becomes `free`; reject attaching to vacant/dirty room (`400`).
  - Settle with Cash/UPI/Split & discount RBAC checks → table becomes `free` & audit-logged.
- **Playwright:**
  - Click **Request Bill** on a busy table → popup opens with KOT items → test Print preview, Split calculator, and **Attach to Room** flow at both desktop and 360px.
