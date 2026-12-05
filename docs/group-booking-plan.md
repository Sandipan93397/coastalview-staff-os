# Group Booking Section — Implementation Plan

> **Status:** Draft for review. No application code will be written until the user replies **`go`**.  
> **Reference Invoice:** `docs/reference/gst-invoice-a4.pdf` (*Hotel Coastal View Manage by Ani's* — `RK SATYAYU ENTERPRISE`, 11 Persons, 05 Sea View Rooms + 01 Extra Bed @ ₹2,500 + 01 Extra Driver Room @ ₹700, CGST 2.5% + SGST 2.5%, Total Receipt in words).  
> **Core Principle:** Reuse the existing booking/reservation engine, PostgreSQL exclusion constraint (`reservation_rooms_no_overlap`), GST engine & Settings, folio/invoice pipeline (`A4`, `A5`, `80mm`), payments ledger, camera ID scan/OCR & under-18 rules, housekeeping, reminders, email/WhatsApp providers, audit log, and RBAC. **Never rebuild them.** **Never identify a guest by IP address.**

---

## 1. Navigation & Access Control

- **Dashboard Tile & Sidebar Item:** Add `"Group Bookings"` tile on the Owner/Manager/Reception dashboard and `"Group Bookings"` entry in the navigation sidebar.
- **Role-Based Access Control (Server-Enforced + UI):**
  - **Allowed:** `owner`, `manager` (with reception permissions), `reception`.
  - **Denied (403 Forbidden on all `/api/group-bookings*` endpoints + hidden in UI):** `waiter`, `cook`, `housekeeping`.
  - **Owner/Manager-only sub-actions:** Company credit sales (`UNPAID` invoice with due date), credit aging reports, manager override for minor-only room or skipped ID verification, viewing unmasked ID numbers (permission-gated & audit-logged), and price/discount overrides beyond reception limits (if configured in Settings).
- **Responsive Design:** Full support from **360px mobile** (stepped wizard with collapsible sticky price drawer, card-based group list, mobile-friendly tabs) up to **desktop** (persistent side live-price summary, multi-column rooming list & folio tables).

---

## 2. Group Booking Domain Model & Atomic Overlap Protection

A **Group Booking** (`GRP-YYYYMMDD-0001`, sequential per IST day) represents a single coordinated stay (family, tour, wedding party, or corporate event) with:
- One **Lead Guest** (primary contact and default billed party unless billed to a **Company**).
- One **Master Folio** (default) plus optional **Split Folios** by room, guest, or charge type.
- One or many **Group Rooms** (`group_rooms`), each linked to the existing `reservations` / `reservation_rooms` engine so the PostgreSQL `EXCLUDE USING gist` constraint (`reservation_rooms_no_overlap` in `infra/migrations/003_append_only_and_constraints.sql`, covering `status IN ('held', 'confirmed', 'checked_in')`) guarantees **zero double-booking** across individual stays, online bookings, and groups.
- **Same or Different Dates per Room:** Default `"Same dates for all rooms"` toggle is ON; turning it OFF lets individual rooms have custom check-in/check-out dates/times within or around the group window.
- **Hourly Stays Excluded:** Group bookings only support night-based stays (never hourly stays).

---

## 3. Data Model & Database Migration (`009_group_bookings.sql`)

### 3.1 Existing Tables & Registry Reused
- `group_bookings` already exists in `infra/migrations/000_core_schema.sql` (`id, lead_guest_id, group_name, total_advance_paise, payment_mode, created_by, created_at`) and is registered in `apps/api/src/db/reset-registry.ts` (`groupBookings`).
- `reservations` and `reservation_rooms` already enforce room-level date/time overlap protection via `reservation_rooms_no_overlap`.

### 3.2 Schema Extensions & New Tables (Migration `009_group_bookings.sql`)
1. **`companies`** (corporate billing accounts, reusable across multiple group bookings):
   - `id`, `name`, `gstin` (validated 15-char format + state code + PAN + check digit), `billing_address`, `place_of_supply_state_code`, `place_of_supply_state_name`, `contact_person`, `phone`, `email`, `default_credit_terms_days`, `created_at`, `updated_at`.
2. **Extend `group_bookings`**:
   - `group_code` (`UNIQUE`, e.g. `GRP-20261205-0001`), `status` (`quotation`, `tentative`, `confirmed`, `partly_checked_in`, `checked_in`, `checked_out`, `cancelled`), `purpose` (`family`, `tour`, `wedding`, `corporate`, `other`), `source` (`phone`, `walk_in`, `website`, `agent`), `agent_name`, `agent_commission_type`, `agent_commission_value`.
   - `bill_to_type` (`lead_guest` | `company`), `company_id` (nullable FK -> `companies`), `po_number`, `credit_terms_days`, `is_credit_sale`.
   - `same_dates_for_all` (boolean), `check_in_at`, `check_out_at`, `hold_until_at`, `cancellation_policy_snapshot_json`.
   - `group_discount_type` (`none` | `percent` | `amount` | `flat_total`), `group_discount_value`, `group_discount_scope` (`group` | `room_type` | `room`), `group_discount_reason`, `security_deposit_paise`.
   - `rooming_list_token_hash` (SHA-256 of long random token, never IP-based), `rooming_list_token_expires_at` (check-out time), `master_folio_id`, `reservation_id`.
3. **`group_rooms`**:
   - `id`, `group_booking_id`, `reservation_room_id` (nullable until `tentative`/`confirmed`), `room_id`, `room_type_id`, `is_driver_room` (boolean), `check_in_at`, `check_out_at`, `adults_count`, `children_count`, `extra_bed` (boolean), `extra_bed_charge_paise`, `meal_plan` (`none` | `breakfast` | `half_board` | `full_board`), `meal_plan_charge_paise`, `standard_rate_paise`, `applied_rate_paise`, `discount_paise`, `tax_category`, `room_note`, `status` (`pending` | `held` | `confirmed` | `checked_in` | `checked_out` | `cancelled`).
4. **`group_guests`** (rooming list + check-in verification linkage):
   - `id`, `group_booking_id`, `group_room_id`, `guest_id` (FK to `guests` once created/matched), `full_name`, `age`, `dob`, `guest_category` (`adult` | `child` | `infant`), `relation`, `is_lead`, `linked_adult_group_guest_id` (required for children/infants), `is_foreign_national`, `passport_encrypted`, `visa_encrypted`, `form_c_task_id`, `id_verification_status` (`pending` | `verified` | `skipped_override`), `id_skip_reason`, `id_skip_deadline_at`, `consent_captured_at`.
5. **`group_payment_schedule`**:
   - `id`, `group_booking_id`, `label` (e.g. `"Booking Advance 30%"`), `due_type` (`percent` | `amount`), `due_percent`, `due_amount_paise`, `due_date`, `paid_amount_paise`, `status` (`pending` | `partial` | `paid` | `overdue`), `reminder_sent_at`.
6. **`group_folio_rules`**:
   - `id`, `group_booking_id`, `rule_mode` (`master_all` | `split_rooms_master_extras_room` | `custom`), `charge_routing_json` (mapping charge categories `room`, `extra_bed`, `meal_plan`, `restaurant`, `room_service`, `laundry`, `other` -> `master` | `room_folio` | `guest_folio`).
7. **`group_status_history`** (append-only):
   - `id`, `group_booking_id`, `from_status`, `to_status`, `changed_by`, `reason`, `metadata_json`, `created_at`.
8. **`group_documents`**:
   - `id`, `group_booking_id`, `doc_type` (`quotation` | `confirmation_voucher` | `advance_receipt` | `gst_invoice` | `credit_note` | `charge_statement` | `grc_sheet` | `id_copy_sheet`), `document_number`, `folio_id`, `invoice_id`, `vault_path`, `snapshot_json`, `is_duplicate_reprint`, `created_by`, `created_at`.
9. **Reset Registry (`apps/api/src/db/reset-registry.ts`)**:
   - Register all new tables (`companies`, `group_rooms`, `group_guests`, `group_payment_schedule`, `group_folio_rules`, `group_status_history`, `group_documents`) in `RESET_REGISTRY` with proper `deleteOrder` so `reset-test-data.test.ts` stays green.

---

## 4. Six-Step Group Booking Wizard (UI + Live Sticky Price Summary)

A stepped form with progress bar and an always-visible live summary (right rail on desktop, collapsible bottom sheet/drawer on 360px mobile) showing: **Rooms, Nights, Room Revenue, Extras, Discount, Taxable Value, CGST & SGST (or IGST) per rate, Round Off, Total, Advance, Balance, and Per-Room Average**.

### Step 1 — Lead Guest & Billing
- **Lead Guest:** Full name, mobile, email, address, optional camera ID scan now or at check-in (reusing existing auto-crop + OCR modal). Lead guest is the contact for WhatsApp/email reminders and cannot be a minor (< 18).
- **Bill To:** Toggle **Individual (Lead Guest)** vs **Company**.
  - Company selector (search existing `companies` or create new) with: Company Name, **GSTIN** (strict 15-char regex + state code + PAN structure + Luhn-mod-36 check digit validation), Billing Address, Place of Supply (Indian State dropdown), Contact Person, PO / Reference Number, Optional Credit Terms (days).
- **Metadata:** Group Name / Purpose (`Family`, `Tour`, `Wedding`, `Corporate`), Booking Source (`Phone`, `Walk-in`, `Website`, `Agent`), Optional Agent & Commission.

### Step 2 — Dates & Rooms
- **Dates:** Check-in date/time and Check-out date/time (defaults from Settings) with calculated nights. `"Same dates for all rooms"` switch (ON by default; OFF reveals per-room date pickers).
- **Room Selection (Visual Room Picker — No Free-Text Room Numbers):**
  - Reuse the existing availability calendar & visual room picker for the exact dates.
  - **Quick Auto-Pick:** `"I need [N] rooms of [Room Type]"` button that selects N free, clean/cleanable rooms, prioritizing **side-by-side / adjacent rooms on the same floor** when available.
  - Unavailable rooms (booked, blocked, maintenance) are greyed out with the exact reason tooltip/badge.
  - **Shortage Handling:** If fewer than N rooms are free, clearly show what is available, suggest **alternative room types** or **nearby dates**, and allow holding the available subset.
- **Per-Room Line Configuration:** Room number & type, Adults & Children counts, Extra Bed (`Yes/No` + editable charge), Meal Plan (`None`, `Breakfast`, `Half Board`, `Full Board` using Settings prices), and Room Note.
- **Driver / Staff Room:** Dedicated `"Driver / Staff Room"` option with its low tariff (e.g. ₹700/night as in `docs/reference/gst-invoice-a4.pdf`) and CA-configurable tax rule (marked `CONFIRM WITH CA` in Settings — never hard-coded).

### Step 3 — Prices & GST Breakdown
- **Editable Rates:** Standard rate from Rate Calendar shown beside editable Manual / Package rate with variance (`+₹ / -₹`). Every price field is editable by authorized staff; system suggests, never forces.
- **Group Discounts & Flat Package Total:**
  - Discount by `%` or `₹` on whole group, per room type, or per room (with **required reason**).
  - **Flat Total / Group Rate** (e.g. `"All 5 rooms for ₹14,000 per night"`): system distributes the flat rate proportionally across rooms/nights for accurate per-room-per-night GST slab calculation.
- **Extras & Fees:** Extra bed, extra person, meal plan, driver room, early check-in, late check-out, other extras (qty × unit price).
- **GST Engine (Per Room, Per Night):**
  - Uses existing GST engine & effective-date rules per room tariff slab (so ₹2,500 Sea View rooms and ₹700 Driver room or luxury suites can fall into different slabs).
  - Extras and food use their own Settings tax categories.
  - Driver room tax category/rate comes from Settings (`CONFIRM WITH CA`).
  - **"How tax was calculated" expandable panel** showing per-room, per-night taxable value, applicable slab, CGST/SGST (or IGST) split, and rounding.

### Step 4 — Guests & Rooming List
- Total headcount (`Adults`, `Children`, `Infants`) and interactive **Rooming List** table (`Room | Guest Name | Age / DOB | Category | Relation | ID Status`).
- **Pre-Arrival Self-Service Link & QR:** Generates a long cryptographically random token (`32+ bytes`) tied strictly to `group_booking_id`, rate-limited, **never using IP address**, and automatically expiring at check-out. Lead guest can enter guest names, ages, relations, and upload ID photos before arrival.
- **CSV Import:** Upload CSV rooming list with column preview & validation.
- **Check-In Parity Rules:**
  - Adult ID scan (camera, auto-crop, OCR auto-fill, encrypted & masked ID numbers, consent capture).
  - Under-18 alert; a minor can never be Lead Guest; a room with only minors is blocked without a manager override + guardian contact.
  - Children under Settings age require DOB and a linked adult, no ID photo required.
  - Foreign nationals require passport & visa details and auto-create Form C tasks.
  - Guests can be added, removed, or moved between rooms before or during the stay (audit-logged).

### Step 5 — Payment Schedule & Policies
- **Advance & Instalments:** Advance `%` or `₹` plus multi-instalment schedule (e.g. `30% now`, `40% 7 days before`, `Balance at check-out`), each with due date and automated reminder trigger.
- **Payments Ledger Integration:** Record payments (`Cash`, `UPI`, `Card`, `Bank Transfer`, `Cheque`, `Company Credit`) directly into the existing payments ledger and issue **Advance Receipts** (`A4`, `A5`, `80mm`). Optional Security Deposit tracking.
- **Policies & Status:**
  - Group Cancellation Policy from Settings (free until N days before, then `%` fee) & `"Hold until <date>"` release date.
  - Status lifecycle: `Quotation` (holds nothing) → `Tentative` (holds rooms until release date, auto-releases & alerts) → `Confirmed` → `Partly Checked In` → `Checked In` → `Checked Out` / `Cancelled`. Every transition recorded in `group_status_history` (`who`, `when`, `why`).

### Step 6 — Review & Save
- Final summary review with 3 actions:
  1. **Save as Quotation** (generates `Proforma / Quotation` PDF clearly watermarked **`NOT A TAX INVOICE`**, no invoice number, holds no rooms).
  2. **Hold Rooms Until `<date>`** (reserves rooms atomically as `Tentative`, sets auto-release job).
  3. **Confirm Booking** (reserves **all rooms in ONE database transaction** — all or none; triggers `reservation_rooms_no_overlap` check; generates A4 Confirmation Voucher PDF; sends email & WhatsApp to Lead Guest if contact exists; creates payment/arrival reminders; renders as a single coloured linked bar on Availability Calendar with `GRP-...` code).

---

## 5. Group List & Detail Screen

- **Group List (`/group-bookings`):**
  - Columns: Group Code, Lead Name / Company, Check-in–Check-out Dates, Rooms Count, Guests Count, Total, Paid, Balance, Status.
  - Search (group code, lead guest, phone, company, GSTIN), Filters (status, date range, billing type, balance due), CSV export.
- **Group Detail Page (`/group-bookings/:id`):**
  - **Tabs:** `Overview` | `Rooms` | `Guests & Rooming List` | `Charges & Folio` | `Payments & Schedule` | `Documents` | `History & Notes`.
  - **Actions:** `Confirm`, `Edit`, `Extend`, `Add Room`, `Cancel Room`, `Cancel Group`, `Check-in Group`, `Check-out Group`, `Print / Send`.
  - **Dynamic Recalculation:** Adding/removing a room, changing dates, or extending re-runs availability + exclusion constraint check, recalculates room rates/GST/payment schedule/reminders, and notifies the lead guest. Removing a room after confirmation applies the group cancellation policy fee to that room.

---

## 6. Group Check-In, Stay Operations & Billing

- **Group Check-In:**
  - `"Check in group"` opens the existing check-in flow pre-filled with all group rooms, guests, and rates.
  - Supports **full arrival** (all rooms at once) or **partial arrival** (selected rooms only; group moves to `Partly Checked In` until the last room arrives).
  - Unverified rooms (skipped with manager reason + deadline) display an **amber unverified badge**.
  - Prints **per-room GRC** and a **combined Group GRC Sheet**; notifies Housekeeping of rooms to prepare & priority order.
  - Extend and Room Move work per room or for the whole group (hourly stays disabled for groups).
- **Billing Options (Master vs Split Folio):**
  - **Master Folio (Default):** One consolidated bill in Lead Guest or Company name.
  - **Split Billing:** Rule engine per group (e.g. `"Rooms & taxes to Company Master Folio; Restaurant/Room Service/Extras to each Room Folio"`) + manual line transfer between folios prior to check-out. Each split folio gets its own independent GST invoice number and customer.
  - **Waiter / POS Isolation:** Restaurant & room service orders post to the configured folio automatically; the waiter app shows **only the room number**, never group billing details, company GSTIN, or rates.
  - **Credit Sale (Owner/Manager only):** Allows check-out with invoice marked **`UNPAID`** and a due date; subsequent payments settle against that invoice and feed the Credit Aging Report.

---

## 7. Group GST Invoice, Documents & ID Copy Sheet

### 7.1 Group GST Invoice (`A4`, `A5`, `80mm`)
Matches `docs/reference/gst-invoice-a4.pdf` layout and content rules, driven strictly by **immutable invoice snapshots** (never live Settings):
- **Header:** Property name, address, phones, email, logo, Property GSTIN, Invoice Number (**gap-free, ≤ 16 chars**, e.g. `CV/26-27/000123`), Invoice Date.
- **Customer & Stay Grid:** Customer/Company Name, Customer GSTIN & Place of Supply (if B2B), Mobile, Check-In & Check-Out dates + Nights, No. of Pax, Total Rooms summary (e.g. `06 Rooms (05 Sea View + 01 Driver)`), Masked ID number + verification date (NO ID photo on invoice).
- **Line Items & Tax:**
  - Grouped/itemized accommodation lines (with HSN/SAC), extra bed, driver room, meal plan, and guest charges.
  - Separate **CGST + SGST** (intra-state) or **IGST** (inter-state B2B, toggleable per CA rule `CONFIRM WITH CA`) broken down **per tax rate** (e.g. 5%, 12%, 18%).
  - `Less: Cancellation Charges`, `Less: Advance`, Round Off, `TOTAL RECEIPT (Incl. GST)`, and **Total Receipt in Words** (`Rupees ... Only`).
  - **A5 & 80mm:** Include UPI payment QR code when balance > 0; multi-page A4 repeats table header and shows `Page X of Y`; reprints watermark **`DUPLICATE COPY`**.
- **Other Documents:**
  - `Proforma / Quotation` PDF (`NOT A TAX INVOICE`), `Confirmation Voucher` (A4), `Advance Receipt` (`A4`/`A5`/`80mm`), `Credit Note` (replaces cancelled/adjusted invoices, never deletes/edits issued invoices), `Group Charge Statement`.
  - **Email Safety:** Outbound guest emails **never** attach the ID Copy Sheet.

### 7.2 ID Copy Sheet (Internal Compliance Document)
- Separate internal PDF/view using private vault images:
  - Masked ID numbers by default; **unmasked view/print requires explicit permission + mandatory reason** and writes an audit log entry.
  - Footer: **`Confidential – guest register copy`**.
  - Accessible via **short-lived expiring file link**; **no email/WhatsApp/share button**.
  - Optional off-by-default Settings toggle to append as GRC annexure, labelled: `TODO: CONFIRM WITH LAWYER (DPDP, ID retention and copying rules)`.

---

## 8. Reminders, Calendar & Reports

- **Reminders & Alerts (IST):** Instalment due, rooming-list submission deadline, tentative hold expiry (plus auto-release), arrival/check-out reminders, unpaid credit due alerts, high-priority housekeeping prep, and `"hotel nearly full"` capacity alert.
- **Availability Calendar:** Renders the entire group as a single coloured linked bar labelled with `GRP-...` code and lead/company name, expanding to show member rooms.
- **Reports (CSV + PDF, reconciled 100% with invoices & payments ledger):**
  1. Group Bookings by Date & Status
  2. Revenue by Group & Company
  3. Outstanding Balances & Company Credit Aging
  4. GST Summary by Rate (CGST/SGST/IGST)
  5. Rooming-List Completeness & ID Verification Status
  6. Cancellations & No-Shows
  7. Group ADR vs Standard Rate Variance

---

## 9. Planned API Endpoints (Server-Enforced RBAC)

- `GET /api/group-bookings` (list, search, filter, export CSV)
- `POST /api/group-bookings` (create quotation / tentative / confirmed in 1 transaction)
- `GET /api/group-bookings/:id` (full detail, rooms, guests, folios, schedule, docs, history)
- `PATCH /api/group-bookings/:id` (update metadata, rates, discounts, dates, billing)
- `POST /api/group-bookings/:id/confirm` | `POST /api/group-bookings/:id/cancel`
- `POST /api/group-bookings/:id/rooms` | `PATCH /api/group-bookings/:id/rooms/:roomLineId` | `DELETE /api/group-bookings/:id/rooms/:roomLineId`
- `POST /api/group-bookings/:id/auto-pick-rooms` (adjacent/cleanable room selector)
- `POST /api/group-bookings/:id/price-preview` (server-authoritative rate + GST slab breakdown)
- `POST /api/group-bookings/:id/guests` | `POST /api/group-bookings/:id/guests/import-csv` | `PATCH /api/group-bookings/:id/guests/:guestLineId`
- `POST /api/group-bookings/:id/rooming-link` (generate/revoke token) + Public rate-limited endpoints `GET /api/public/rooming-list/:token` & `POST /api/public/rooming-list/:token` (no IP tracking)
- `POST /api/group-bookings/:id/check-in` (full or partial room list)
- `POST /api/group-bookings/:id/check-out` (master or split folio invoices + optional credit sale)
- `POST /api/group-bookings/:id/payments` | `POST /api/group-bookings/:id/folio-rules` | `POST /api/group-bookings/:id/folio-transfer`
- `GET /api/group-bookings/:id/documents/:docType` (PDF generation / reprint with `DUPLICATE COPY` & audit log for `id_copy_sheet`)
- `GET/POST/PATCH /api/companies` (corporate accounts & GSTIN validation)
- `GET /api/reports/groups/*` (7 group reports + CSV/PDF)

---

## 10. Verification & Test Plan

All date/time tests will use **fake timers in IST (`Asia/Kolkata`)**:
1. **Unit & GST Engine Tests:** GSTIN validation (valid/invalid state, PAN, check digit), flat group total proportional spread across rooms/nights, mixed-slab calculation (e.g. ₹2,500 Sea View + ₹700 Driver Room), CGST+SGST vs IGST, round-off, amount in words, `<= 16`-char gap-free invoice numbering.
2. **Concurrency & Exclusion Constraint Tests:** Atomic confirmation rollback if any 1 of N rooms conflicts; **50 parallel check-out / invoice-numbering requests** producing zero duplicate or gapped invoice numbers.
3. **RBAC & Security Tests:** `waiter`, `cook`, `housekeeping` receive `403` on all group endpoints; waiter POS response omits group billing/GSTIN; public rooming-list token expires at check-out, is rate-limited, and never logs/identifies guests by IP; ID Copy Sheet unmasked access requires permission + reason + creates audit entry.
4. **Reset Registry Test:** Existing `reset-test-data.test.ts` passes with all new tables registered.
5. **Playwright E2E Tests (Desktop + 360px Mobile):** Complete 6-step wizard creation → auto-pick rooms → CSV/QR rooming list → advance payment + receipt → partial & full check-in → split billing + restaurant charge → group check-out → A4/A5/80mm GST invoice matching `docs/reference/gst-invoice-a4.pdf` totals.

---

## 11. Decisions Needed From You Before Implementation (`CONFIRM WITH CA` / Preferences)

Before or alongside your **`go`**, please confirm these 4 items (we can also ship safe defaults marked `CONFIRM WITH CA` in Settings):

1. **Driver / Staff Room Tax Rule (`CONFIRM WITH CA`):** At ₹700/night (like in `docs/reference/gst-invoice-a4.pdf`), should the default Settings rule treat Driver Room under the **same accommodation GST slab** (currently 5% on your sample invoice: CGST 2.5% + SGST 2.5%) or **exempt (0%)** if below the ₹1,000 accommodation threshold?
2. **Out-of-State Company IGST (`CONFIRM WITH CA`):** When billing a company whose GSTIN state code is outside West Bengal (`19`), is Place of Supply always the hotel's state (`19` → CGST + SGST for hotel accommodation under GST Section 12(3)), or do you want an IGST toggle available for special cases?
3. **Company Credit Terms Default:** Should new Company accounts default to **Credit Sales disabled** (require explicit Manager/Owner enablement + credit limit/days per company)?
4. **ID Copy Sheet Annexure:** Confirm keeping the `"Attach ID Copy Sheet as GRC annexure"` Settings toggle **OFF by default** (`TODO: CONFIRM WITH LAWYER`).
