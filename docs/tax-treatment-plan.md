# Separate Bills by Tax Treatment — Architecture & Implementation Plan

> **Status:** Plan ready for review. **No application code has been changed.** Waiting for your **`go`** before implementing.  
> **Git Baseline:** `d1369f3` (`master` — clean working tree; only untracked runtime `vault/` PDFs/images exist locally).  
> **Core Principle:** **Reuse** the existing GST engine, Settings, menu/variants, room items, POS/waiter/guest portal, folios, A4/A5/80mm templates, group invoices, inventory, reports, Expenses & P&L, audit log, permissions, and tests. **Do not rebuild them.**

---

## 1. Existing Modules Reused (Zero Rebuild Map)

| Area | Existing File(s) Reused | Role in This Plan |
|---|---|---|
| **GST Engine & Slabs** | [gst-engine.ts](file:///c:/Hotelstaffmanagment/packages/shared/src/tax/gst-engine.ts), [gst-rules.ts](file:///c:/Hotelstaffmanagment/packages/shared/src/tax/gst-rules.ts) | Extend `GstTaxCategory` & `TaxLineInput`/`TaxLineResult` with `taxTreatment`, `mrpPaise`, `exemptReason`, `effectiveFrom`/`effectiveTo`; keep effective-dated slab/category resolution |
| **Settings & 2FA** | [settings.router.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/settings/settings.router.ts), [SettingsPage.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/pages/SettingsPage.tsx) | Reuse `verifyOwnerSettingsTotp`, `/tax`, `/tax-categories`, `/room-items`, `/services`, `/history` (reason + 2FA + audit log) |
| **Menu & Variants** | [menu-settings.router.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/menu/menu-settings.router.ts), [MenuSettingsPage.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/pages/MenuSettingsPage.tsx) | Add `tax_treatment`, `tax_category_id`, `mrp_paise`, `exempt_reason` on items, variants & options; reuse bulk preview/apply pattern |
| **POS, Waiter & Guest Portal** | [orders.router.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/orders/orders.router.ts), [WaiterPage.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/pages/WaiterPage.tsx), [GuestPortalPage.tsx](file:///c:/Hotelstaffmanagment/apps/web/src/pages/GuestPortalPage.tsx) | Keep guest-facing price display (inclusive/exclusive per Settings); block unclassified items on tax invoices; compute grouped order snapshots |
| **Folios, Split & Group Billing** | [checkout.router.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/checkout/checkout.router.ts), [group-invoice-v2.service.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/group-bookings/group-invoice-v2.service.ts) | Store per-line `taxTreatment`, `hsnSacCode`, `ratePercent`, `cgstPaise`, `sgstPaise`, `igstPaise`, `mrpPaise` on folio charges and invoices |
| **Printing (A4, A5, 80mm)** | [invoice-types.ts](file:///c:/Hotelstaffmanagment/packages/shared/src/printing/invoice-types.ts), [template-a4.ts](file:///c:/Hotelstaffmanagment/packages/shared/src/printing/template-a4.ts), [template-a5.ts](file:///c:/Hotelstaffmanagment/packages/shared/src/printing/template-a5.ts), [template-80mm.ts](file:///c:/Hotelstaffmanagment/packages/shared/src/printing/template-80mm.ts), [escpos.ts](file:///c:/Hotelstaffmanagment/packages/shared/src/printing/escpos.ts), [invoice-mapper.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/printing/invoice-mapper.ts) | Group lines by tax treatment under section headings; render per-rate CGST/SGST lines and exempt/non-GST row; keep existing numbering, snapshots & DUPLICATE watermarks |
| **Inventory & Expenses/P&L** | [inventory](file:///c:/Hotelstaffmanagment/apps/api/src/modules/inventory), [expenses.router.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/expenses/expenses.router.ts) | Link packaged goods to inventory unit/stock/purchase tax; record `itc_eligible` flag on purchase expenses (flag only, no ITC credit calculation) |
| **Reports & Audit** | [reports.router.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/reports/reports.router.ts), [audit.service.ts](file:///c:/Hotelstaffmanagment/apps/api/src/modules/audit/audit.service.ts) | Extend `/gst-compliance` CSV/PDF + add Sales by Treatment, Tax Settings Change Log, and per-bill "How tax was calculated" |

---

## 2. Part 1: Tax Treatment Per Item (`Settings > Menu & Tax`)

### 2.1 Four Supported Tax Treatments
Every **Menu Item**, **Variant**, **Option**, **Room Item**, and **Service** carries a `tax_treatment` field:

| Treatment Code | Label | Pricing & Tax Behaviour |
|---|---|---|
| `restaurant_service` | **Restaurant Service** | Taxed as part of restaurant service at the effective-dated `GstTaxCategory` rate from Settings (5% or 18% depending on hotel registration & room tariff, set by accountant). |
| `goods_mrp` | **Goods at Printed Price (MRP)** | Sealed packaged goods sold at retail with own HSN code & effective-dated GST rate. Price entered **tax-inclusive** (`taxable = round(gross * 100 / (100 + rate))`). Has `mrp_paise` field; if `selling_price_paise > mrp_paise`, displays a **Legal Metrology warning** *(marked `TODO: CONFIRM WITH CA: selling above the printed price, legal metrology rules`)*. |
| `exempt_nil` | **Exempt / Nil-Rated** | `0%` GST (e.g., plain loose unpackaged water). Requires `exempt_reason` (stored & audited). |
| `non_gst_pass_through` | **Non-GST Pass-Through** | Amounts that are not a supply by the hotel (off by default in Settings; enabled only if accountant approves). |

### 2.2 Effective-Dated Tax Categories (No Hard-Coded Rates)
- All rates, HSN/SAC codes, CGST/SGST splits, `effective_from` / `effective_to`, and `itc_eligible` flags live in Settings (`db.data.gstTaxCategories`).
- Changing any rate closes the previous effective-dated row (`effective_to = now`) and inserts a **new effective-dated row** — **old orders, folios, and invoices retain their immutable snapshots and never change**.
- **Placeholder Seed Values (All marked `CONFIRM WITH CA` — zero assumed real rates):**
  - `cat_restaurant_service`: SAC `996331 [CONFIRM WITH CA]`, Rate `[CONFIRM WITH CA — placeholder 5% or 18% per Settings scheme]`, `itc_eligible: false [CONFIRM WITH CA]`
  - `cat_goods_mrp_beverage`: HSN `2201 / 2202 [CONFIRM WITH CA]`, Rate `[CONFIRM WITH CA — placeholder 0% until CA sets]`, `itc_eligible: true [CONFIRM WITH CA]`
  - `cat_exempt_nil`: HSN/SAC `[CONFIRM WITH CA]`, Rate `0%`, `is_exempt: true`, `itc_eligible: false`
  - `cat_non_gst`: Rate `0%`, `is_exempt: true`, `itc_eligible: false`

### 2.3 Suggested Classification for Current Menu (`db/seeds/menu.csv`)
All items below are **suggestions only (`CONFIRM WITH CA`)**:

| Category (`db/seeds/menu.csv`) | Items (Count) | Suggested Treatment | Notes |
|---|---|---|---|
| `breakfast` | Tea, Black Tea, Coffee, Black Coffee, Green Tea, Puri Sabji, Extra Puri, Toast, Aloo Paratha, Sandwich (Veg/Egg/Chicken), Eggs, Maggie (Veg/Egg/Chicken) | `restaurant_service` | **CONFIRM WITH CA** |
| `vegetable-dal` | Aloo Bhaja, Dal, Dal Fry, Begun Fry, Aloo Posto, Aloo Dom, Aloo Matar Paneer, Mix Veg, Aloo Choka, Aloo Gobi, Vindi Masala, Paneer, Chana Masala | `restaurant_service` | **CONFIRM WITH CA** |
| `rice-roti-chowmin` | Plain Rice, Jeera Rice, Fried Rice (Veg/Egg/Chicken/Mix), Roti, Butter Roti, Chowmin (Veg/Egg/Chicken), Mix Chowmin, Chicken Biriyani | `restaurant_service` | **CONFIRM WITH CA** |
| `non-veg` | Pomfret, Parshe, Hilsa, Prawn, Crab Masala, Katla, Dahi Katla, Dub Chingri, Bhetki, Chicken (Curry/Masala/Kadai), Mutton Curry, Chicken Chilly, Chicken Bharta | `restaurant_service` | **CONFIRM WITH CA** |
| `snacks` | Pakoras, French Fry, Chilly Manchurian, Peanut Salad, Crispy Chicken, Amudi/Vola Fish Fry, Pomfret Masala, Salted Kaju, Chicken Tandoori, Baby Corn/Mashroom Chilly | `restaurant_service` | **CONFIRM WITH CA** *(Note: confirm Salted Kaju if sold sealed/packaged vs plated)* |
| `mocktail` | Fresh Lime Soda, Masala Cold Drinks, Blue Lagoon, Green Apple Freshness, Orange Pool, Mengo Masti, Pineapple Swag | `restaurant_service` | **CONFIRM WITH CA** *(prepared in-house as mocktail/beverage service; if any canned/bottled cold drink is added, classify as `goods_mrp`)* |
| `salad-raita-papad` | Green Salad, Mixed Salad, Plain Raita, Papad (Fry/Roasted/Masala), Chutney, Sweet | `restaurant_service` | **CONFIRM WITH CA** |
| `thali` | Veg, Ruhi, Katla, Chicken, Prawn/Pomfret/Vola, Parshey/Vetki, Elish/Mutton Thali | `restaurant_service` | **CONFIRM WITH CA** |
| *(Future packaged items)* | Packaged Drinking Water (1L/500ml), Canned/Bottled Cold Drinks | `goods_mrp` | **CONFIRM WITH CA** *(enter `mrp_paise` + HSN)* |
| *(Future loose water)* | Plain Loose Unpackaged Water | `exempt_nil` | **CONFIRM WITH CA** *(reason required)* |

### 2.4 Unclassified Items List & Quick Wizard (`Settings > Menu & Tax`)
- **Unclassified Queue:** Lists every menu item, variant, option, room item, and service with `tax_treatment === null/undefined`.
- **Enforcement:** Any item with no `tax_treatment` **cannot be billed on a Tax Invoice** until classified (returns clear `400 UNCLASSIFIED_TAX_ITEM` with an inline **Classify Now** quick-action for Owner/Manager).
- **Bulk Classification Wizard:** Select category (or checked items) → choose `tax_treatment`, `tax_category_id`, optional `mrp_paise` / `exempt_reason` → **Preview impacted items** → **Apply with Reason** (audit-logged).

---

## 3. Part 2: Bill Grouping, Folio & Separate Bill Series

### 3.1 Restaurant Bill (Table, Takeaway, Room Service — A4, A5, 80mm)
- Lines grouped under 3 section headings:
  1. **Food and Drinks (restaurant service)**
  2. **Packaged Items (goods)**
  3. **Exempt / Non-GST Items**
- Each section prints: line items (with HSN/SAC), **Section Subtotal**, and **per-rate CGST + SGST lines** (never mixing rates across sections).
- Footer prints: **Grand Total**, **Round Off**, **Amount in Words**, **Payment Mode**, **Table / Room Number**.
- **Compact vs Detailed Switch:** Toggle in UI/print options; **80mm thermal** (`template-80mm.ts` & `escpos.ts`) renders the same 3 groups in compact receipt layout.

### 3.2 Room Folio (`checkout.router.ts` & `client.ts`)
- Every posted folio line (`folio_charges`, `order_items`, `room_items`, `services`) stores an immutable snapshot at post time:
  `tax_treatment`, `tax_category_id`, `hsn_sac_code`, `tax_rate_percent`, `taxable_paise`, `cgst_paise`, `sgst_paise`, `igst_paise`, `mrp_paise`, `is_inclusive`.
- Check-out folio view groups charges by treatment cleanly and passes those exact snapshots to the Hotel GST Invoice.

### 3.3 Hotel GST Invoice (Single, Group, Split — A4, A5, 80mm)
- Sections rendered in order (omitting empty sections):
  1. **Accommodation**
  2. **Restaurant and Food (restaurant service)**
  3. **Packaged Items (goods)**
  4. **Services and Extras**
  5. **Exempt / Non-GST Items**
- Each section shows its **Subtotal** and **HSN/SAC**.
- **Tax Summary Table:** One row per GST rate (`Taxable Value`, `CGST`, `SGST` or `IGST`, `Total Tax`), **plus a separate row for Exempt / Nil-Rated / Non-GST value**, ending in **one Grand TOTAL**.
- Preserves existing FY invoice numbering, immutable snapshots, `DUPLICATE` reprint watermark, guest ID privacy rules, and layouts.

### 3.4 Optional Separate Bill Switch (Default: `OFF`)
- Setting per treatment: **`Issue packaged goods on a separate bill`** (`separate_bill_treatments: ["goods_mrp"]`, default empty/off).
- Separate FY gap-free document series configurable in Settings (e.g. `CVG26-0001`, **max 16 characters**, atomic counter per FY, restarts April 1).
- When **ON**, a mixed restaurant order generates **two linked documents** (`linked_document_ids` / `parent_order_id` cross-reference printed on both).

### 3.5 Discounts, Service Charge, Tips & Guest-Facing Display
- **Allowed Treatments Matrix (in Settings):** `discount_allowed_treatments`, `service_charge_allowed_treatments`.
  - Discounts spread proportionally across eligible lines (preserving inclusive/exclusive math per line) and recalculate tax per rate/group.
  - Service charge applies only to allowed treatments (default: `restaurant_service` only, never `goods_mrp` or `exempt_nil` unless configured).
  - **Tips:** Never taxed (`0%`, excluded from taxable value).
- **POS, Waiter App & Guest Portal:** Display guest-facing price (inclusive or exclusive per Settings); hide internal tax-treatment/HSN/CGST-SGST breakdown from guests and non-permitted staff.

---

## 4. Part 3: Accountant Reports & Reconciliation

1. **GST Summary Report (`ReportsPage.tsx` & `reports.router.ts`):**
   - Breakdown **by Rate AND by Tax Treatment** (`Taxable Value`, `CGST`, `SGST`, `IGST`, `Total Tax`).
   - Separate columns/rows for **Nil-Rated**, **Exempt**, and **Non-GST** values.
   - Period filters: **Day**, **Week**, **Month** (and custom date range).
   - **CSV & PDF Exports** reconciling 1:1 with issued Invoices, Restaurant Bills, and Payments.
2. **"How Tax Was Calculated" Inspector:** Click any bill/invoice to view exact line-by-line formula (`Gross -> Taxable -> CGST/SGST -> Round Off`), effective-dated rule ID, and HSN/SAC used.
3. **Sales by Treatment Report** & **Tax Settings Change Log** (showing who changed what, when, old → new, and written reason).

---

## 5. Part 4: Inventory, Room Items, Expenses & P&L

- **Inventory Link:** Packaged goods (`goods_mrp`) link to an `inventory_item_id` (1 bottle = 1 stock unit, `purchase_price_paise`, `input_tax_rate_percent`, live stock deduction on sale).
- **Room Items:** Room items (e.g., bottled water in room) carry `complimentary` vs `charged` mode + `tax_treatment` (`goods_mrp` / `exempt_nil` / `restaurant_service`).
- **Expenses & P&L:** Stock/packaged purchases record `input_tax_paise` and `itc_eligible` flag from the item/category (flag recorded only; **no ITC offset calculation in this task**).

---

## 6. Part 5: Safety, RBAC & Audit

- **Permissions:** Only **`owner`** and **`manager`** can edit item `tax_treatment`, `mrp_paise`, or `gstTaxCategories`.
- **2FA Re-entry + Reason:** Changing tax rates, HSN/SAC, or tax-treatment Settings requires a valid **TOTP 2FA code** (`verifyOwnerSettingsTotp`) and a written **`reason`**.
- **Audit Log:** Every treatment change, bulk wizard run, rate edit, and separate-bill issuance is recorded via `logAudit`.
- **Zero Hard-Coding:** All rates, HSN/SAC codes, and scheme flags read dynamically from Settings.

---

## 7. Part 6: Test & Verification Plan

1. **Unit & Integration Tests (`apps/api/test/tax-treatment.test.ts`):**
   - Mixed bill calculation (food + mocktail + sealed MRP water bottle + loose exempt water) verifying section grouping, inclusive tax extraction on `goods_mrp`, per-rate CGST/SGST, and exact match to your supplied hand calculation.
   - Cross-document parity: same order on Restaurant Bill, Room Folio, and Hotel GST Invoice (single + group) produces identical grouping & totals.
   - Effective-dated rate/treatment changes affect **only new bills**; historical invoices stay immutable.
   - Optional separate bill creates 2 linked documents with gap-free FY numbers (`<= 16` chars) under parallel `Promise.all` orders.
   - Service charge, proportional discounts, tips (never taxed), and invoice rounding.
   - Selling price > `mrp_paise` triggers Legal Metrology warning; unclassified item is blocked from tax invoice until classified by Manager/Owner.
   - Reports reconcile with all invoices, restaurant bills & payments, separating nil-rated, exempt, and non-GST.
   - RBAC matrix: every new endpoint tested against `owner`, `manager`, `reception`, `waiter`, `cook`, `housekeeping`.
2. **Playwright E2E (`360px` mobile & desktop):**
   - Order food + mocktail + bottled water for a room → check out → verify grouped Restaurant Bill and Hotel GST Invoice in **A4, A5, and 80mm** formats, plus screenshots of the Settings Wizard.

---

### Reply **`go`** when you are ready for me to implement this plan (and feel free to share your hand-calculated mixed-bill numbers anytime!).