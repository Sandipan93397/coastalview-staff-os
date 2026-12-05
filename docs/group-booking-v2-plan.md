# Group Booking Section v2 — Extension Plan (Food, Services, All-Member Check-In & Improved Invoice)

> **Status:** Draft for review. No application code will be written until the user replies **`go`**.  
> **Git Baseline:** `5ee3301` (`master`) — Group Bookings v1 committed & pushed.  
> **Non-Negotiable Rules:**
> - Reuse everything already built for Group Bookings (`apps/api/src/modules/group-bookings/`), Menu & Variants, POS & KOTs, Kitchen Display (`apps/api/src/modules/kitchen/`), Routing & Alarms (with anti-noise rules), Inventory & Recipes (`apps/api/src/modules/inventory/`), Tables, Camera ID Scan / Auto-Crop / OCR (`apps/api/src/modules/ocr/`, `apps/web/src/components/ui/CameraScanner.tsx`), ID Vault, Under-18 & Form C rules, Folios & Split Billing, Invoices (`A4`, `A5`, `80mm`, gap-free `<=16`-char numbering, amount in words), GST Engine, Payments Ledger, Extend & Room Move, Reminders, Email & WhatsApp Providers, Expenses (`apps/api/src/modules/expenses/`), Settings, Staff Monitor, Audit Log, and RBAC. **Do not rebuild them.**
> - **Never identify a guest by IP address.**
> - **Aadhaar capture stays DISABLED** (`TODO: pending legal advice`) — Aadhaar scans/uploads are refused with a clear message.

---

## Part A: Group Restaurant (Food & Dining)

**UI Surface:** New `"Food and Dining"` tab on `GroupBookingDetailPage` + Meal Plan / Pre-order step inside `GroupBookingsPage` wizard.

1. **Meal Plan:**
   - Options: `None`, `Breakfast Included`, `Half Board`, `Full Board`, or `Custom`.
   - Per-person, per-day rates from Settings (separate `adult` and `child` rates).
   - Automatically generates scheduled meal slots for every day of the stay.
   - Posts to the configured folio per person per day.
2. **Group Meal Orders (Pre-Orders):**
   - Add a meal for a specific `date`, `time`, and `place` (`restaurant` with reserved/merged tables, `terrace`, `in_room`, or `packed`) with `adults` and `children` headcounts.
   - Two selection modes:
     - **(a) Set Menu / Package:** Per-head price with bundled dishes defined in Settings (`set_menus` + `set_menu_items`).
     - **(b) A La Carte:** Real `menuItems`, `menuVariants`, and `menuItemOptions` with quantities (e.g., `6 Chilli Chicken`, `4 Veg Thali`, `11 Tea`). Staff with permission can override price (group rate or discount) with a required reason.
3. **Diet & Allergy Tracking:**
   - Counts for `Veg`, `Egg`, `Non-Veg`, `Jain / No Onion-Garlic`, plus allergy notes & optional guest names.
   - Rendered in **large, high-contrast text** on the Kitchen Ticket.
4. **Inventory & Recipe Stock Check:**
   - Reuses `apps/api/src/modules/inventory/inventory.engine.ts` (`recipes`, `recipe_lines`, `stock_batches`, `stock_reservations`, `inventory_alerts`).
   - On save/confirm, checks required ingredient quantities for that date (e.g., `11 plates × 250g = 2.75 kg chicken` vs `1.5 kg available`).
   - On shortage, offers 3 explicit paths:
     1. Change menu items
     2. Mark **`Will Purchase`** (adds item + required date to Inventory `Needs Ordering` list)
     3. **Manager Override** with mandatory written reason (audit-logged).
   - Stock reservation timing controlled by Settings (`at_confirmation` or `N hours before`), and automatically released if the meal is cancelled.
5. **Kitchen Handling (Zero Alarm Storms):**
   - **No alarm when booked.** Meal appears in Kitchen's `"Upcoming Group Orders"` queue.
   - At `prep_start_at = meal_time - lead_time` (Settings lead time, e.g., `90 minutes` for `>= 10` plates), a background scheduler creates **ONE** kitchen ticket and rings all on-duty cooks together under existing `kitchen.service.ts` anti-noise rules, displaying headcount, items, diet counts, serve time in large type, and group name.
   - Edits after ticket creation emit a clearly marked **Change Notice**; cancellation removes/cancels the ticket and releases reserved stock.
   - Large orders exceeding Settings threshold (`group_meal_approval_plates`, e.g., `>= 15` plates) require Manager approval before acceptance.
6. **Table Reservation & Merging:**
   - Reserve & merge `restaurant_tables` for the meal window.
   - Waiter app displays `GROUP: <group_code>` + headcount only (**never billing details, company GSTIN, or group balance**).
   - One-tap `"Add late guest to meal"` increments headcount and updates the meal/ticket.
7. **Service Flow:**
   - Existing waiter accept/serve/deliver flow works per course; `"Running Late"` and `"Guests Arrived"` buttons notify Kitchen without alarm storms.
8. **Walk-Up Orders During Stay:**
   - Normal guest portal (post-verification) or waiter table/room orders for group rooms/tables are automatically tagged to `group_booking_id` and routed per `group_folio_rules` (`master`, `room_folio`, or `"Pay by guest now"` at the table, which never touches the group bill).
   - Waiters see only `"Room 104, Group"` and never group prices/balances.
9. **Billing & Deposits:**
   - Group meals post to the target folio **only when SERVED** (not when booked), capturing the food GST snapshot (+ service charge only if Settings enable it).
   - Unconsumed pre-orders follow Settings cancellation rule (e.g., charged if cancelled after prep lead time; Manager can waive with reason).
   - Optional meal deposit recorded in `group_payment_schedule` and payments ledger.

---

## Part B: Other Services & Extras

**UI Surface:** New `"Services"` tab on `GroupBookingDetailPage` + Service Catalogue management in `SettingsPage`.

- **Service Catalogue (`service_catalogue`):** Airport/station pickup & drop, local transport (vehicle, driver, hours/km), driver room, extra bed/mattress, bonfire/barbecue, decoration/event setup, music/DJ, photography, guide/sightseeing, bike/cycle rental, laundry, early check-in, late check-out, cake, conference/party hall, and custom items.
  - Fields: `name`, `category`, `unit` (`per_person` | `per_group` | `per_hour` | `per_day` | `per_item`), `default_price_paise`, `tax_category` & `sac_code` (placeholders marked `CONFIRM WITH CA`), optional `vendor_id` & `cost_price_paise`, `lead_time_minutes`, `creates_task` (boolean), `available_dates_json`.
- **Group Service Lines (`group_services`):**
  - Quantity, date/time, place, note, editable price (override requires reason).
  - Statuses: `requested` → `confirmed` → `in_progress` → `done` / `cancelled`.
  - Confirming a service with `creates_task = true` creates **exactly ONE task** (`group_tasks`) with due time for the right role (`manager` for transport/events, `housekeeping` for beds/linen, `kitchen` for cakes) using normal notification rules — no looping alarms unless marked urgent.
  - **Folio Posting:** Posts when marked `done` (or at confirmation for fixed fees, per Settings toggle on the service).
  - **Expenses & P&L:** Vendor cost posts once to `expenses` linked to `group_service_id` (preventing double counting).
- **Group Timeline / Itinerary & Service Statement:**
  - Day-by-day schedule of arrivals, departures, meals, and services — printable as a **Guest Itinerary** (lead guest) and **Staff Task Sheet**.
  - Per-service statement showing ordered, completed, charged, and staff attribution.

---

## Part C: All-Member Check-In with ID Scan & Document Upload

**UI Surface:** `"Members and Check-in"` tab on `GroupBookingDetailPage` (upgrading the v1 rooming list) + enhanced `PublicRoomingListPage` (`/group-rooming/:token`).

1. **Member Board (`group_members`):**
   - Row per member: Room, Name, Age (calculated from DOB on check-in date in IST), Relation, Nationality, Arrival Status (`not_arrived` | `arrived` | `checked_in`), ID Status (`missing` | `uploaded` | `needs_review` | `verified` | `rejected`), Documents Count, Issues (`Under 18`, `Foreign Guest`, `Duplicate ID`).
   - Progress bar: `"X of Y checked in, Z of Y verified"`, plus search & filters.
   - Add, edit, remove, or move members between rooms (audit-logged, re-checking room capacity).
2. **Fast `"Scan Next Member"` Flow:**
   - Reuses `CameraScanner.tsx` + `apps/api/src/modules/ocr/` (rear camera, camera switch, torch, framing guide, steady-capture auto shutter + manual shutter, 4-corner auto-crop & straighten, Passport MRZ + back-side address OCR).
   - Auto-fills member fields with `"from ID"` badges & confidence score; highlights low-confidence fields; advances automatically to the next pending member.
   - **Aadhaar Refusal:** Aadhaar remains **DISABLED** (`TODO: pending legal advice`) — any Aadhaar selection or OCR detection is refused with a clear message.
3. **Document Upload & Bulk Upload (`member_documents`):**
   - Upload JPG, PNG, PDF, HEIC (converted) subject to Settings size/count limits: ID front/back, Passport & Visa, Address Proof, Vaccination/Other, Signed Consent/Authorisation, Company Letter.
   - Multi-document per member with type label, page order, thumbnails, rotate/crop, client compression, progress bar, retry on bad network, and drag-and-drop.
   - **Bulk Upload:** Drop multiple files at once; auto-suggest member assignment by filename or OCR-detected name; review screen before saving.
4. **Self-Service Pre-Arrival Link (Default ON, Toggleable in Settings):**
   - Cryptographically random token (`32+ bytes`, hashed, tied to `group_booking_id` + optional `member_id`, expires at check-out, rate-limited, **never IP-based**).
   - Shows **only that member's own data** (plus DPDP privacy notice `TODO: CONFIRM WITH LAWYER` in English & Hindi).
   - Guest uploads/scans documents & ticks consent; status becomes `needs_review` (guests can **never** self-verify).
   - Staff send links via WhatsApp/Email, track upload status, and send reminders.
5. **Validation, Antivirus & Vault Security:**
   - Magic-byte content sniffing, file size/type limits, malware/antivirus scan hook before file becomes accessible, random object keys in private vault, short-lived signed download URLs, every view/download audit-logged with reason, ID numbers encrypted at rest & masked in lists.
   - **Duplicate ID Check:** Warns if the same ID number appears twice in the group or is already checked in at another room.
   - **Under-18 & Foreign Guest Rules:** Minor never Lead Guest; linked adult required; minor-only room blocked without Manager override + guardian contact; children under Settings age require DOB only; foreign guests require Passport + Visa and auto-create `FORM_C` task. Missing-ID check-in requires Manager exception + written reason + deadline (shows amber badge).
6. **Check-In Actions & Downstream Sync:**
   - `"Check in this member"` and `"Check in all arrived members"` (partial arrival supported; room becomes `occupied` on first adult check-in; group stays `partly_checked_in` until last member).
   - Print per-member, per-room, or full-group Guest Registration Card (GRC); notify Housekeeping & Kitchen with updated arrival headcount for the next meal; write one guest-register entry per member.
   - **ID Copy Sheet:** Internal-only PDF/view, permission-gated, audit-logged, never emailed.

---

## Part D: Improved Group GST Invoice (`A4`, `A5`, `80mm`, English & Hindi)

Preserves gap-free `<= 16`-char numbering, immutable snapshot, SHA-256 PDF hash, `DUPLICATE COPY` reprints, Credit Notes, and **no ID photo on invoice/email**.

1. **Page 1 Summary:** Clean brand header (logo, hotel name, address, phones, email, website, GSTIN, PAN, state code), `GST INVOICE` / `BILL OF SUPPLY`, `<=16`-char invoice number, date, `group_code`, PO reference; 2-column customer/stay block (Lead Guest or Company, mobile, email, address, customer GSTIN & place of supply, Adults/Children pax, Room breakdown e.g. `06 Rooms: 05 Sea View + 01 Driver`, check-in/out + nights, Lead Guest ID type + masked number + `Verified`).
2. **Charges by Section + Compact / Detailed Switch:**
   - Coloured section headers with sub-totals, SAC codes, and per-row tax rate:
     1. **Accommodation** (room type/room, rate × rooms × nights, extra beds, driver room, early/late fees)
     2. **Restaurant & Food** (meal plan, group meals by date/meal, walk-up orders)
     3. **Services & Extras** (transport, bonfire, events, laundry, etc.)
     4. **Other Charges**
     5. **Discounts** (own line)
   - `Compact` mode = 1 summary row per section; `Detailed` mode = every item line.
3. **Per-Rate Tax Summary Table:** Taxable value, CGST, SGST (or IGST), and Cess separated per tax rate; Sub-total, Guest charges, Less Cancellation Charges, Less Advance, Round Off, highlighted **`TOTAL RECEIPT (Incl. GST)`**, and Indian-system **Amount in Words** (including paise).
4. **Payments Received Table:** Date, mode, reference, amount, balance, plus `PAID & SETTLED`, `PART PAID`, or `UNPAID (CREDIT)` stamp with credit due date.
5. **Payment QR, Verification QR & E-Invoice Placeholders:**
   - Bank details + UPI QR (`A4` & `A5`; simple UPI text line on `80mm`) when configured in Settings.
   - **Invoice Verification QR:** Links to a public, rate-limited verification endpoint (`/verify-invoice/:token`) displaying **only** invoice number, date, grand total, and SHA-256 hash (**zero personal data**).
   - **E-Invoice (IRN & QR):** Reserved empty fields labelled `TODO: CONFIRM WITH CA: e-invoicing applicability`.
6. **Optional Annexures (Off by Default, Chosen at Print Time):**
   - `Rooming List` (room, member names, ages — **no ID numbers**)
   - `Day-by-Day Statement` (meals & services)
   - `Per-Room Statements`
   - **ID Copy Sheet is NEVER an invoice annexure and NEVER emailed.**
7. **Split Bills:** Each split folio generates its own numbered GST invoice for its customer, linked to `group_code`, with a Split Summary Sheet reconciling to the group total.
8. **Layout & Delivery:** Repeated table headers across multi-page A4, `Page X of Y`, Signature row (`Customer's Sign | Manager | Bill Section`) + Stamp area, Terms & Conditions, Check-out time, `80mm` compact receipt parity, print/PDF download, WhatsApp/Email delivery (expiring link + PDF attachment without ID sheet, thank-you template).

---

## Data Additions (JSON Store + PostgreSQL Migration `010_group_bookings_v2.sql` + `RESET_REGISTRY`)

- **`set_menus`** & **`set_menu_items`** (Settings, `KEEP` in `keep-setup`)
- **`service_catalogue`** (Settings, `KEEP` in `keep-setup`)
- **`group_meals`** & **`group_meal_items`** (`CLEAR`)
- **`group_services`** (`CLEAR`)
- **`group_tasks`** (`CLEAR`)
- **`group_members`** (extends `group_guests` with arrival/verification/nationality status, `CLEAR`)
- **`member_documents`** (type, page order, vault key, scan result, antivirus status, verified by/at, `CLEAR`)
- **`member_upload_links`** (hashed token, expires at check-out, `CLEAR`)
- **`group_itinerary`** (SQL view / service projection)
- **`invoice_sections`** & **`invoice_snapshots`** extensions (annexure flags, payment history snapshot, verification hash, e-invoice placeholders)
- All new tables/collections registered in `apps/api/src/db/reset-registry.ts` so `reset-test-data.test.ts` remains 100% green.

---

## Settings (Owner & Manager)

- Meal plan adult/child rates & set menus
- Group meal prep lead time (e.g., `90 min` for `>= 10` plates) & large-order approval plate threshold
- Stock reservation timing (`at_confirmation` vs `N hours before`) & unconsumed-meal cancellation charge rule
- Service catalogue (prices, units, SAC/tax categories marked `CONFIRM WITH CA`, folio posting timing)
- Document upload types, max file size & max files per member
- Self-service rooming link toggle (ON by default) & English/Hindi DPDP notice (`CONFIRM WITH LAWYER`)
- Invoice print defaults (`Compact` vs `Detailed`, optional annexures), ID annexure toggle (OFF), e-invoice placeholders (`CONFIRM WITH CA`), and group anti-noise alarm rules

---

## Test Plan (Fake Timers, IST)

1. **Group Meals & Kitchen:** 11-person future meal creates `0` alarms at booking and `1` kitchen ticket at `prep_start_at` ringing all on-duty cooks together; post-ticket edit emits Change Notice; cancellation removes ticket & releases stock; chicken stock shortage (`11 × 250g = 2.75 kg` vs `1.5 kg`) shows exact deficit and supports `Will Purchase` & Manager Override.
2. **Food Billing & Isolation:** Meal posts only when `SERVED`; meal plans post per person/day; tagged table/room walk-up orders follow folio rule; `"Pay by guest now"` never touches group bill; waiter view hides group prices.
3. **Services & Expenses:** Catalogue prices/taxes apply; confirmed service creates `1` task; folio posting rule works; vendor costs post once to Expenses without double counting; itinerary matches meals & services.
4. **All-Member Check-In & Vault:** 11-member group scan/upload; `"Scan next member"` flow; bulk upload; invalid/oversized/infected file rejection; private vault + expiring links + audited views; duplicate ID warning (intra-group & in-house); under-18, foreign guest (Form C), minor-only room guard; Aadhaar refused; self-service link isolated per member, expires at checkout, rate-limited, no IP tracking; partial arrival & GRC prints.
5. **Improved Invoice:** Reference case (`5 × 2,500 + 1 × 700 = 13,200 + 330 CGST + 330 SGST = 13,860`) + words; sections, per-rate tax rows, payments table, UPI & verification QRs, compact/detailed & annexures in `A4`, `A5`, `80mm` & multi-page; `<= 16`-char gap-free numbering under parallel check-outs; split bills sum to group total; ID photo never on invoice/email; `DUPLICATE COPY` preserves hash; verification page rate-limited & PII-free.
6. **RBAC:** `owner`, `manager`, `reception` allowed; `waiter`, `cook`, `housekeeping` get `403` except kitchen/waiter views of their own tickets across every endpoint.
7. **Playwright E2E (`360px` & Desktop):** Build group with food + bonfire, scan/upload all member IDs, receive kitchen ticket at prep time, serve meal, check out, and inspect invoice in `A4`, `A5`, and `80mm` + screenshots.

---

## Decisions Needed From You (`CONFIRM WITH CA` / Preferences)

1. **Meal Prep Lead Time & Large-Order Limit:** Default `90 minutes` lead time for `>= 10` plates and Manager approval required for `>= 15` plates — okay, or prefer different numbers?
2. **Service Catalogue Tax Categories (`CONFIRM WITH CA`):** Bonfire/event setup/DJ (`18%` SAC `9985`), local transport (`5%`/`12%` SAC `9964`), laundry (`18%` SAC `9997`), extra bed (`5%`/`12%` accommodation slab) — confirm defaults or adjust in Settings?
3. **E-Invoicing Applicability (`CONFIRM WITH CA`):** Keep IRN & E-Invoice QR fields reserved/empty until turnover crosses the statutory GST e-invoicing threshold?
4. **Document Retention & DPDP Privacy Notice (`CONFIRM WITH LAWYER`):** Confirm keeping Aadhaar capture **DISABLED**, self-service DPDP notice active in EN/HI, and post-checkout ID purge period configurable in Settings (e.g., `90 days` or `manual`).
