# Dashboard Tiles Audit & Implementation Plan

## 1. Executive Summary

This document presents the complete audit of all **13 Dashboard Tiles** in Coastal View OS as requested.
Every operational detail, tax rate, and configuration adheres strictly to our core architectural rules:
1. **Server-Enforced RBAC**: Every tile action and endpoint is permission-checked on the server.
2. **Mobile-Responsive**: Every screen is designed and tested to work smoothly at phone width (down to 375px).
3. **Integer Paise**: Every financial value is stored and calculated in integer paise with zero floating-point drift.
4. **Audit Logging**: Every operational modification, cancellation, and override writes an immutable entry to `audit_logs`.

---

## 2. Comprehensive Tile Audit Table

| # | Tile Name | Current Status | Working Today | Missing Features & Gaps | Effort Estimate |
|---|---|---|---|---|---|
| 1 | **Guest Check-in** | **Working** | Full multi-room check-in flow, guest directory lookup, webcam/document photo capture, advance receipt, rate calculations, room allocation. | None. Fully functional. | 0 hrs (Done) |
| 2 | **Guest Check-Out** | **Working** | Room selection, dynamic folio calculation with CA tax slabs, extra charges, advance deduction, settlement, official tax invoice generation, multi-format preview (A4, A5, 80mm). | None. Fully functional. | 0 hrs (Done) |
| 3 | **Reservations** | **Partly Working** | Simple modal showing reservations list, direct walk-in convert to check-in. | • Tabbed Calendar / Timeline availability matrix<br/>• Multi-parameter search & filters (status, room type, date range)<br/>• Create direct reservation modal/form<br/>• Edit reservation details<br/>• Cancel reservation with reason & cancellation fee<br/>• Extend stay / Modify dates<br/>• Room change / reallocation<br/>• Real-time badge count synchronization | 3.5 hrs |
| 4 | **Online Bookings** | **Working** | Dedicated `/online-bookings` hub, intake requests review (`/online-bookings/review/:id`), accept/decline, room assignment, pre-arrival token generation, ID verification. | Minor polish: dedicated "Ready for Arrival" filter tab and direct arrival handoff. | 1.0 hr |
| 5 | **Housekeeping** | **Partly Working** | `/housekeeping` page exists for staff to view assigned rooms and mark clean/inspect. | • Dashboard tile has **no onClick** link<br/>• Manager-level checkout cleaning priority queue<br/>• Guest service requests queue (linen, cleaning, water)<br/>• Cleaning task history & inspection audit log | 2.0 hrs |
| 6 | **Restaurant** | **Partly Working** | Dashboard opens `POSModal` for quick room food ordering; Cook KDS exists at `/kitchen-kds`, Waiter exists at `/pos`. | • Unified Manager `/restaurant` page<br/>• Table management (dine-in table status, occupancy)<br/>• Menu management (categories, items, prices, tax rate, in-stock switch)<br/>• Kitchen & KOT history log with timestamps<br/>• Daily sales analytics by category & payment mode | 3.5 hrs |
| 7 | **WhatsApp** | **Missing** | Tile has **no onClick** handler. No backend router or frontend screen. | • Backend provider interface (mock in development)<br/>• Template manager (Welcome, Booking Confirmation, Invoice delivery, Checkout Thanks)<br/>• Outbound message log with delivery status<br/>• Manual send composer with parameter previews<br/>• Guest consent status manager (opt-in / opt-out) | 3.0 hrs |
| 8 | **Rooms** | **Missing** | Tile has **no onClick** handler. Rooms are only updated via inline rate popups or seed scripts. | • Dedicated `/rooms` management page<br/>• Room Types manager (add, rename, base tariff, extra bed rate, occupancy, photos)<br/>• Individual Rooms manager (add room, rename, set maintenance block with reason, deactivate)<br/>• Room amenities catalogue & photo management | 3.0 hrs |
| 9 | **Floors** | **Missing** | Tile has **no onClick** handler. Floor data is static. | • Dedicated `/floors` management screen<br/>• Floor configuration (Floor 1: Rooms 101–107, Floor 2: Rooms 201–209)<br/>• Add new floor, rename floor<br/>• Assign / reallocate rooms between floors | 2.0 hrs |
| 10 | **Staff** | **Partly Working** | `/settings/users` has staff accounts list and PIN creation. Dashboard tile has **no onClick**. | • Wire Dashboard tile to `/staff` route<br/>• Live On-Duty switch per staff member (active shift status)<br/>• Attendance log (punch in / punch out timestamps, shift duration)<br/>• Registered device list (view, approve, unbind hardware token) | 2.5 hrs |
| 11 | **Reports** | **Partly Working** | Daily Flash Report (Occupancy, ADR, RevPAR, revenue), GST Compliance Report with CSV export, POS analytics. | • PDF export for GST Compliance Report<br/>• Outstanding Folios report tab (active stays with unbilled charges)<br/>• Voids & Discounts report tab (cancelled orders, discounts, authorizing staff)<br/>• Printable / exportable Daily Closing Report | 2.5 hrs |
| 12 | **Settings** | **Working** | 15 tabs, Owner 2FA with mandatory reason, dynamic GST engine config, dynamic branding everywhere without restart. | None. Fully functional. | 0 hrs (Done) |
| 13 | **Expenses & P&L** | **Missing** | Tile has **no onClick** handler. No database model, router, or frontend. | • Expense categories & vendor management<br/>• Daily expense entry form with receipt photo attachment<br/>• Expense ledger with date & category filters<br/>• Monthly P&L engine: Revenue (from settled invoices by category) minus Expenses = Net Profit/Loss<br/>• Input Tax Credit (ITC) GST summary export | 3.5 hrs |

---

## 3. Systematic Implementation Roadmap (Tile-by-Tile)

As instructed, we will build **only the missing parts**, one tile at a time, and pause after each tile for your approval before proceeding to the next:

```
[Tile 1: Reservations] ➔ [APPROVAL]
       ▼
[Tile 2: Online Bookings Polish] ➔ [APPROVAL]
       ▼
[Tile 3: Housekeeping] ➔ [APPROVAL]
       ▼
[Tile 4: Restaurant] ➔ [APPROVAL]
       ▼
[Tile 5: WhatsApp] ➔ [APPROVAL]
       ▼
[Tile 6: Rooms] ➔ [APPROVAL]
       ▼
[Tile 7: Floors] ➔ [APPROVAL]
       ▼
[Tile 8: Staff] ➔ [APPROVAL]
       ▼
[Tile 9: Reports Enhancements] ➔ [APPROVAL]
       ▼
[Tile 10: Expenses & P&L] ➔ [APPROVAL]
```

### Detailed Tile Scope Specifications:

#### Tile 1: Reservations
- **Backend (`apps/api/src/modules/reservations/reservations.router.ts`)**:
  - `POST /api/v1/reservations`: Create direct reservation with guest details, date range, room type, assigned room, and advance payment.
  - `PATCH /api/v1/reservations/:id`: Edit reservation details.
  - `POST /api/v1/reservations/:id/cancel`: Cancel reservation with mandatory reason and cancellation charge calculation.
  - `POST /api/v1/reservations/:id/extend`: Extend stay dates with conflict detection.
  - `POST /api/v1/reservations/:id/change-room`: Reallocate to another available room.
  - `GET /api/v1/reservations/calendar`: Retrieve room-by-day availability grid for 30-day view.
- **Frontend (`apps/web/src/pages/ReservationsPage.tsx` or enhanced modal)**:
  - Calendar View (room timeline grid: 101–107, 201–209 across dates).
  - List View with filters (Status: Confirmed, Checked-in, Cancelled; Date range; Room type).
  - Search bar (by guest name, mobile, booking reference).
  - Action modals: Create Reservation, Edit, Cancel, Extend, Change Room.
  - Real-time badge count on Dashboard tile reflecting actual pending check-ins.

#### Tile 2: Online Bookings
- Add "Ready for Arrival" filter tab.
- Quick 1-click handoff from Online Booking directly into Check-In with pre-filled ID documents and guest details.

#### Tile 3: Housekeeping
- Wire Dashboard tile `onClick={() => navigate("/housekeeping")}`.
- Add Manager Supervision view:
  - Priority checkout cleaning queue (rooms marked dirty upon checkout).
  - Service requests queue (towels, water, cleaning from guests/staff).
  - Cleaning history and timestamped audit log.

#### Tile 4: Restaurant
- Create unified Manager Restaurant Hub (`/restaurant`):
  - Tab 1: **POS & Tables** (quick order launch, dine-in table occupancy).
  - Tab 2: **Menu Management** (categories, items, price in paise, GST tax category, in-stock toggle).
  - Tab 3: **Kitchen & KOT History** (all active and completed KOT tickets, prep time tracking).
  - Tab 4: **Daily Sales** (F&B revenue summary, top-selling items, cash vs UPI).

#### Tile 5: WhatsApp
- Implement provider interface with mock development engine.
- Outbound template triggers:
  1. *Welcome Greeting* (upon check-in).
  2. *Booking Confirmation* (with stay dates & room info).
  3. *Invoice Delivery* (with total amount & download link).
  4. *Checkout Thanks* (feedback request).
- Frontend UI (`/whatsapp`): Templates editor, Outbound message log with status badges (Sent, Delivered, Read), Manual message composer, and Guest consent opt-in/opt-out status manager.

#### Tile 6: Rooms
- Create `/rooms` management page:
  - **Room Types**: Sea View, Deluxe, Driver Room; edit base rates, extra bed tariffs, max occupancy, amenities list.
  - **Individual Rooms**: 16 rooms across 2 floors; rename, mark maintenance block with reason, deactivate, photos.

#### Tile 7: Floors
- Create `/floors` management screen:
  - Floor 1 (First Floor): Rooms 101 to 107.
  - Floor 2 (Second Floor): Rooms 201 to 209.
  - Add new floor, rename floor, reassign rooms between floors.

#### Tile 8: Staff
- Wire Dashboard tile to `/staff` (mapped to Staff Management):
  - On-duty live switch (toggle active shift status for staff members).
  - Attendance log with punch in/out timestamps and total hours.
  - Device list (authorized hardware tokens, unbind device).

#### Tile 9: Reports Enhancements
- Add **PDF export** for GST Compliance Report.
- Add **Outstanding Folios** tab (active stays with unbilled room charges and restaurant balance).
- Add **Voids & Discounts** tab (cancelled KOTs, discount overrides with authorizing manager).
- Add **Daily Closing Report** with instant print/export.

#### Tile 10: Expenses & P&L
- Create backend database tables & router (`/api/v1/expenses`):
  - Expense categories & vendors database.
  - Expense entry: date, vendor, category, amount in integer paise, payment mode, receipt image attachment, description.
  - Monthly P&L calculation: Total settled invoice revenue minus total expenses.
  - GST Input Tax Credit (ITC) summary export.
- Create `/expenses` frontend page with receipt upload, expense ledger, and P&L financial dashboard.

---

## 4. Next Step

I will wait for your **“go”**. Upon receiving your "go", I will begin with **Tile 1 (Reservations)**, implement all its missing capabilities (calendar view, filters, search, create, edit, cancel, extend, room change, badge sync), run tests, and stop for your approval.
