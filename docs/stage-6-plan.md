# Stage 6 Plan: Housekeeping, Check-out, Folio & Billing

## 1. Goal
Implement the end-to-end hotel checkout, multi-room group folio consolidation, extra services management, and gap-free Indian Financial Year Tax Invoicing engine (`CV/2026-27/000123`). When guests depart, the system consolidates room tariff, F&B charges, and extra services, applies effective GST slabs with CGST/SGST splits and SAC codes (`996311`, `996331`), deducts advance payments, records final settlement, releases the room to `dirty` for housekeeping, and generates bilingual printable invoices (80mm POS, A5, A4) and WhatsApp sharing.

---

## 2. Architecture & Design Principles

### A. Strict Indian Tax Invoicing & SAC Codes
- **Financial Year Gap-Free Numbering:** Indian GST law requires sequential invoice numbers without gaps or jumps per financial year (April 1 to March 31):
  - Format: `CV/YYYY-YY/XXXXXX` (e.g. `CV/2026-27/000001`).
  - Concurrency safe sequence generator preventing duplicate numbers.
- **SAC Codes & GST Splits:**
  - Hotel Accommodation: SAC `996311` (12% if tariff ≤ ₹7,500/night; 18% if > ₹7,500/night). Split into CGST (6%/9%) + SGST (6%/9%) for intra-state (West Bengal, Code 19), or IGST (12%/18%) for inter-state.
  - Restaurant & In-Room Dining: SAC `996331` (5% GST: 2.5% CGST + 2.5% SGST, no ITC).
  - Extra Services: Laundry (SAC `999799`), Extra Bed (SAC `996311`).
- **B2B Guest GSTIN Capture:** Optional guest company GSTIN for Input Tax Credit (ITC).

### B. Multi-Room Group Folio Consolidation
- When a group booking holds multiple rooms (e.g. Room 107 and Room 108 booked under Lead Guest):
  - **Single Combined Tax Invoice:** Merges all room tariffs, F&B charges, and extra charges into a single master invoice.
  - **Individual Room Invoices:** Settle room-by-room if guests split expenses.
- Deducts advance paid at check-in with clear itemization on the final bill.

### C. Post-Checkout Room Turnover Lifecycle
- Upon check-out settlement:
  1. Room stay status transitions to `checked_out`.
  2. Room status automatically transitions to `dirty` (cleaning required).
  3. Housekeeping cleaning task dispatched to staff stations.
  4. Occupancy lock is released.
  5. Once cleaned, housekeeper marks "Clean & Ready", returning room to `available`.

---

## 3. Database & Data Model

### `invoices`
- `id`: `inv_...`
- `invoice_number`: string (unique, e.g. `CV/2026-27/000001`)
- `financial_year`: string (e.g. `2026-27`)
- `sequence_number`: integer (gap-free)
- `stay_id`: string
- `group_booking_id`: string | null
- `guest_id`: string
- `guest_name`: string
- `guest_phone`: string
- `guest_gstin`: string | null
- `billing_address`: string | null
- `room_numbers`: string[] (e.g. `["107", "108"]`)
- `nights`: integer
- `subtotal_paise`: integer
- `cgst_paise`: integer
- `sgst_paise`: integer
- `igst_paise`: integer
- `total_tax_paise`: integer
- `grand_total_paise`: integer
- `advance_deducted_paise`: integer
- `balance_paid_paise`: integer
- `payment_mode`: `"cash" | "upi" | "card" | "multi"`
- `payment_reference`: string | null
- `created_by`: string (staff user_id)
- `created_at`: ISO timestamp

### `extra_service_charges`
- `id`: `esc_...`
- `stay_id`: string
- `service_type`: `"extra_bed" | "laundry" | "late_checkout" | "damage" | "other"`
- `description`: string
- `quantity`: integer
- `rate_paise`: integer
- `gst_percent`: number
- `total_paise`: integer
- `created_at`: ISO timestamp

---

## 4. API Endpoints

1. `GET /api/v1/checkout/folio/:roomNumber`: Fetch consolidated room folio including room rent, F&B orders, extra charges, advance paid, and calculated balance due.
2. `GET /api/v1/checkout/group-folio/:groupBookingId`: Fetch consolidated group folio for multi-room bookings.
3. `POST /api/v1/checkout/add-charge`: Add custom extra service charge (extra bed, laundry, etc.).
4. `POST /api/v1/checkout/settle`: Settle bill, atomically generate sequential tax invoice `CV/2026-27/XXXXXX`, transition stay to `checked_out`, and mark room(s) `dirty`.
5. `GET /api/v1/checkout/invoice/:id`: Retrieve full invoice data for printing (80mm POS, A5, A4) and WhatsApp sharing.
6. `PATCH /api/v1/housekeeping/mark-clean/:roomId`: Housekeeping cleans room and resets status to `available`.

---

## 5. Web Frontend Deliverables

1. **Checkout & Final Billing Modal (`CheckOutModal.tsx`):**
   - Opened directly from room click or top "Guest Check-Out" tile (`🚪`).
   - Group Booking Network Map showing linked rooms (e.g. Room 107 + 108).
   - Itemized charges list: Room rent, Food orders, Extra charges with editable quantities.
   - Advance paid credit banner.
   - Payment mode selector (Cash / UPI / Card).
   - "Complete Check-out & Settle Bill" button.
2. **Final Tax Invoice Modal (`FinalInvoiceModal.tsx`):**
   - Authentic Indian Tax Invoice matching GST statutory requirements.
   - Hotel GSTIN `19AAACC1265B1ZB`, SAC codes `996311` and `996331`, CGST/SGST breakdown.
   - Format selector tabs: **3-inch POS (80mm)**, **A5 (Half Page)**, **A4 (Full Page)**.
   - Action buttons: "Print Final Tax Invoice", "Send WhatsApp Invoice".
3. **Housekeeping Dispatch Queue on Dashboard:**
   - Interactive list of rooms needing turnover cleaning with 1-click "Mark Clean & Ready".

---

## 6. Verification & Automated Tests

1. **Gap-Free Sequential Invoicing Test:** Concurrent checkouts generate strictly sequential numbers `CV/2026-27/000001`, `CV/2026-27/000002` with zero duplicates and zero gaps.
2. **Tax & Advance Calculation Test:** Verifies exact paise arithmetic: Room rent + F&B + Extra services - Advance = Balance due; CGST and SGST correctly calculated at half the slab rate.
3. **State Transition Test:** Settle bill transitions stay to `checked_out` and room to `dirty`; rejects direct manual status changes until housekeeping marks clean.
4. **Group Consolidation Test:** 2-room group checkout generates 1 combined invoice with both room numbers and charges consolidated.

---

## 7. User Action Required
Please review this Stage 6 plan and reply with **"go"** to proceed with execution.
