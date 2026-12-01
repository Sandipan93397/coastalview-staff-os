# Implementation Plan: Settings Module & GST Engine

**Date:** 2026-11-28  
**Scope:** Settings Module (Full 15-tab Suite), Universal GST Tax Engine, and End-to-End Dynamic Integration across Coastal View OS.

---

## 1. Executive Summary & Goals

The Settings module is the central nervous system of Coastal View OS. No hotel detail (name, address, phones, email, GSTIN, checkout time) or tax configuration (rates, slabs, SAC codes, registration type) will be hard-coded.

### Core Objectives:
1. **Interactive Settings Tile & Page:** Wire up the Settings tile on the Dashboard (`/settings`) with a modern, responsive, 15-tab interface, instant field search, dirty-state warning, field validation, and "last changed by" audit headers.
2. **Universal GST Engine:** A centralized tax computation engine (`@coastal-view/shared`) shared by rooms, POS dining, room service, extra amenities, folios, checkouts, invoices, and CA reports.
3. **Sample Invoice Reproduction:** Replicate the authentic invoice from `docs/reference/gst-invoice-a4.pdf`:
   - 5 Sea View Rooms @ ₹2,500 + 1 Driver Room @ ₹700 = ₹13,200 subtotal.
   - CGST @ 2.5% = ₹330.00, SGST @ 2.5% = ₹330.00.
   - Total Receipt (Incl. 5% GST) = ₹13,860.00.
   - Total in words: "Rupees Thirteen Thousand Eight Hundred Sixty Only".
4. **Effective Dating & Historical Immutability:** Slabs and rates have `effective_from` and `effective_to`. Modifying rates never mutates existing invoices or settled folios because each invoice line stores an immutable tax snapshot.
5. **Strict RBAC & 2FA Gate:**
   - **Owner Only:** Can modify Tax, GSTIN, and Invoice Series (requires 2FA TOTP re-entry + mandatory written reason).
   - **Manager:** Can modify all other operational settings (profile, rooms, menu, extras, policies, portal, compliance, alarms).
   - **Reception:** View-only access to hotel profile; all other settings blocked.
   - **Staff (Cook, Waiter, Housekeeping):** Blocked completely (403 Forbidden).
6. **Everywhere Dynamic:** Header brand, invoices, receipts, GRC, POS KOT, guest portal, and reports update immediately on setting change without restarting the server. Zero secrets leaked via API or JSON export.

---

## 2. Architecture & Data Model

### A. Settings Data Schema (`SystemSettingRecord`)
Settings are stored in the database with key-value structure, metadata, and audit records:
```typescript
export interface SystemSettingRecord {
  key: string;
  value: string; // JSON serialized
  category: SettingsCategory;
  description?: string | null;
  updated_by?: string | null;
  updated_by_name?: string | null;
  updated_at: string;
}

export type SettingsCategory =
  | "hotel_profile"
  | "tax_gst"
  | "invoice_print"
  | "rooms_rates"
  | "restaurant"
  | "services_extras"
  | "payments"
  | "bookings_policies"
  | "guest_portal"
  | "compliance"
  | "notifications"
  | "integrations";
```

### B. Settings Change History & Revert (`SettingHistoryRecord`)
```typescript
export interface SettingHistoryRecord {
  id: string;
  key: string;
  old_value: string;
  new_value: string;
  category: SettingsCategory;
  changed_by: string;
  changed_by_name: string;
  reason?: string | null;
  is_revertible: boolean; // false for tax/GSTIN/financial series
  created_at: string;
}
```

### C. GST Engine Data Models (`packages/shared/src/tax/gst-types.ts`)
```typescript
export type GstRegistrationType = "regular" | "composition" | "unregistered";

export interface GstTaxCategory {
  id: string;
  name: string;
  sac_code: string; // e.g. "996311" [CONFIRM WITH CA]
  description?: string;
  default_rate_percent: number;
  cgst_percent: number;
  sgst_percent: number;
  igst_percent: number;
  cess_percent?: number;
  itc_eligible: boolean;
  is_exempt: boolean;
  updated_at: string;
}

export interface AccommodationSlabRule {
  id: string;
  from_amount_paise: number; // e.g. 0
  to_amount_paise: number | null; // e.g. 750000 or null for above
  rate_percent: number; // e.g. 5% or 12%
  is_exempt: boolean;
  effective_from: string; // ISO Date
  effective_to: string | null; // null if active
  notes?: string;
}

export interface TaxCalculationLineInput {
  itemId?: string;
  description: string;
  categoryId: string; // e.g. "accommodation", "restaurant_food", "laundry"
  unitPricePaise: number;
  quantity: number;
  isInclusive?: boolean;
  itemTaxOverridePercent?: number | null;
  // For accommodation: declared tariff per room per night for slab resolution
  declaredTariffPerRoomPerNightPaise?: number;
}

export interface TaxCalculationResultLine {
  description: string;
  sacCode: string;
  unitPricePaise: number;
  quantity: number;
  isInclusive: boolean;
  taxableAmountPaise: number;
  ratePercent: number;
  cgstPercent: number;
  sgstPercent: number;
  igstPercent: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  cessPaise: number;
  totalTaxPaise: number;
  totalAmountPaise: number;
}

export interface TaxCalculationSummary {
  registrationType: GstRegistrationType;
  documentTitle: "TAX INVOICE" | "BILL OF SUPPLY";
  isInterState: boolean;
  subtotalTaxablePaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  igstTotalPaise: number;
  cessTotalPaise: number;
  totalTaxPaise: number;
  roundOffPaise: number; // to nearest rupee
  grandTotalPaise: number;
  lines: TaxCalculationResultLine[];
  compositionDisclaimer?: string;
}
```

---

## 3. GST Engine Specifications & Rules

### A. GSTIN Validation
- **Regex Format:** `^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$`
- **State Code Check:** 2-digit integer between `01` and `37` (or `38`, `97`, `99`). West Bengal is `19`.
- **PAN Extraction:** Characters 3 to 12 must validate as a valid Indian PAN (`[A-Z]{5}[0-9]{4}[A-Z]{1}`).
- **Modulo 36 Checksum Validation:** Standard Indian GSTIN check digit algorithm.
- **Seeded Property GSTIN:** `19BDJPD6308M1Z9` (State: 19 West Bengal, PAN: BDJPD6308M, Check: 9). Fully editable via Settings UI. Optional separate GSTIN for Restaurant BU.

### B. Accommodation Slabs Evaluation
- Evaluated **per room per night on declared tariff** (never on the group total).
- Example: 5 Sea View rooms @ ₹2,500/night + 1 Driver room @ ₹700/night:
  - Driver room @ ₹700: Evaluated against slab for ₹700.
  - Sea View rooms @ ₹2,500: Evaluated against slab for ₹2,500.
  - Each resolved rate calculates its CGST and SGST accordingly.
- Seeded Placeholder Slabs:
  - Slab 1: ₹0 to ₹1,000 [CONFIRM WITH CA] -> 0% Exempt
  - Slab 2: ₹1,001 to ₹7,500 [CONFIRM WITH CA] -> 5% (2.5% CGST + 2.5% SGST)
  - Slab 3: ₹7,501 and above [CONFIRM WITH CA] -> 18% (9% CGST + 9% SGST)

### C. Overrides & Precedence Hierarchy
1. **Highest:** Explicit Item Tax Override (e.g., custom package or item rate).
2. **Intermediate:** Category Tax Rate (e.g., Beverages vs Food).
3. **Base/Default:** Accommodation Slab Table or System Fallback Rate.

### D. Place of Supply & Tax Allocation
- Place of supply for immovable property & hotel lodging is property state (`19` West Bengal).
- Intra-state (Property State == Supply State): 50% CGST + 50% SGST.
- Inter-state option (IGST toggle, default off, marked `[CONFIRM WITH CA]`).

### E. Pricing Mode & Rounding
- **Inclusive / Exclusive:** Supports item-level or property-default mode.
  - Exclusive: `Tax = Amount * Rate`, `Total = Amount + Tax`.
  - Inclusive: `Taxable = Total / (1 + Rate)`, `Tax = Total - Taxable`.
- **Rounding:** Line-level or Invoice-level rounding policy.
- **Round-off Line:** Emits explicit `roundOffPaise` ensuring the grand total is rounded to the nearest integer rupee.

### F. Invoice Numbering & 16-Character GST Rule
- Format: `{PREFIX}/{FY}/{SEQUENCE}` (Default: `CV/26-27/000123`).
- FY calculated as `26-27` (short 2-digit format).
- Sequence: 6 digits (`000001` to `999999`).
- **Maximum 16 characters strictly enforced:**
  - Prefix `CV/` (3) + `26-27/` (6) + `000123` (6) = 15 characters (legal).
  - Validation: API rejects any prefix configuration where `prefix.length + 6 + 7 > 16`.
- **Gap-Free Generation:** Atomic sequential counter locked per Financial Year.

---

## 4. Settings Page: The 15 Tabs

| Tab | Sub-section | Configurable Fields | Access Control |
|---|---|---|---|
| **1. Hotel Profile** | Hotel Branding & Legal | Legal Name, Display Name, Tagline, Logo (Upload/Base64/URL), Address lines 1 & 2, City, State, PIN, Phone numbers (primary & reception), Email, Website, PAN, Property State Code, Check-in Time, Check-out Time ("9:30 A.M."), Invoice Footer Note, Terms & Conditions | Manager & Owner edit; Reception view-only |
| **2. Tax & GST** | GST Master Setup | Registration Type (Regular / Composition / Unregistered), Property GSTIN, Restaurant BU GSTIN, Tax Categories (Accommodation, Food, Beverages, Laundry, Extra Bed, Driver Room, Other), Accommodation Slabs Table, IGST Enablement, Default Pricing Mode (Excl/Incl), Rounding Policy | **Owner Only** (2FA + Reason) |
| **3. Invoice & Printing** | Bill & Receipt Customizer | Default Format (80mm POS, A5 Half Page, A4 Full Page), Brand Accent Color, Visible Columns (Show Paise, Show Guest GSTIN, Show Pax, Show Bill Section), Signatures (Customer, Manager, Bill Section), Language (English, Hindi, Dual), Duplicate Copy Label, Footer Text | Manager & Owner |
| **4. Rooms & Rates** | Room Types & Tariffs | Room Types Catalogue (Sea View, Deluxe, Driver Room), Base Tariffs, Extra Bed Charge, Extra Person Charge, Default Tax Category Link | Manager & Owner |
| **5. Restaurant** | F&B Setup | Menu Categories, Tax Category Mapping, Service Charge Toggle & Percentage, Tips Handling Mode | Manager & Owner |
| **6. Services & Extras** | Amenity Catalogue | Services Catalogue (Laundry, Extra Bed, Mineral Water, Deep Cleaning, Custom), Price per unit, Tax Category Link | Manager & Owner |
| **7. Payments** | Bank & UPI | Enabled Payment Modes (Cash, UPI, Card, NetBanking), UPI VPA ID, Bank Name, Account Number, IFSC Code, Branch, Print UPI QR Code on Receipts, `ONLINE_PAYMENTS_ENABLED` flag | Manager & Owner |
| **8. Bookings & Policies** | Reservation Rules | Cancellation Policy Tiers, Advance Payment Percentage Requirement, Booking Hold Time (minutes), Expiry Time, Online Bookings Auto-Accept Toggle | Manager & Owner |
| **9. Guest Portal** | Room QR & Digital Menu | Portal On/Off Toggle, Ordering Hours (Start & End), High-Value Order Limit (paise), Require Last-4 Mobile Digits Toggle, Rate Limits | Manager & Owner |
| **10. Compliance** | ID & Legal Rules | Mandatory ID Proof Rule, Minimum Age for Booking (18), Minor Identification Rules, Form C Reminder Toggle, Data Retention Periods (Days) — **[CONFIRM WITH LAWYER]** | Manager & Owner |
| **11. Notifications** | Alarms & Escalations | Alarm Escalation Thresholds (mins), Audio Sound Tones, Quiet Hours (Start & End) | Manager & Owner |
| **12. Staff & Roles** | User Management Link | Direct link and shortcut to `/settings/users` | Manager & Owner |
| **13. Integrations** | External Services Status | WhatsApp Service, SMTP Email, OCR Service, Razorpay Gateway — Read-Only status indicators (Configured / Missing) loaded from server `.env`; **no secrets returned or stored in DB** | Manager & Owner (View Only) |
| **14. Data & Backup** | Backups & Retention | Last Backup Timestamp, Retention Window, "Export Settings as JSON" (sanitized, zero secrets) | Manager & Owner |
| **15. Change History** | Audit Log & Revert | Paginated log: Key, Category, Old Value, New Value, Changed By, Reason, Timestamp, 1-Click "Revert" button for non-financial settings | Manager & Owner |

---

## 5. Security & RBAC Enforcement

1. **Role-Based Permissions:**
   - `settings:view`: Owner, Manager, Reception (Reception can only access `GET /api/v1/settings/hotel-profile`).
   - `settings:manage`: Owner, Manager.
   - `settings:tax:manage`: **Owner Only**.
2. **Owner 2FA Re-Authentication:**
   - Any `PUT /api/v1/settings/tax` or update to `gstin` or `invoice_series` requires:
     - `totpCode` (6-digit TOTP verified against owner's `totp_secret`).
     - `reason` (minimum 5 characters explaining the modification).
   - Fails with `401 Unauthorized` or `400 Bad Request` if 2FA or reason is missing.
3. **Zero Secrets Leakage:**
   - System settings never store `.env` secrets (`SESSION_SECRET`, `SMTP_PASS`, `RAZORPAY_KEY_SECRET`).
   - The Integrations tab displays a clean boolean status: `{ whatsappConfigured: true, razorpayConfigured: false }`.
   - Settings JSON export filters out any internal credentials.

---

## 6. Everywhere Dynamic Integration

To ensure changes take effect immediately across all screens without a server restart:
1. **Frontend `SettingsContext`:**
   - Stores current property profile, tax settings, and print templates in React Context.
   - Refreshes automatically on mount and whenever a setting is updated.
2. **Dashboard & AppShell:**
   - Dynamic hotel display name and logo in top header and document titles.
3. **Invoices, Folios & Receipts:**
   - `FinalInvoiceModal.tsx` and `BillPreviewModal.tsx` consume dynamic header, address, phones, GSTIN, bank details, checkout time (`CHECK OUT TIME 9:30 A.M.`), and signature labels.
4. **Checkout & Settle Folio API:**
   - `settleFolio` in `apps/api/src/db/client.ts` replaces hard-coded 2.5% tax calculation with the dynamic GST Engine, applying accommodation slabs and item tax categories.
5. **Staff Price Previews:**
   - Room setup, menu management, POS, and extras display the active GST rate % beside the price tag.

---

## 7. Verification & Test Plan

We will create a comprehensive Vitest test suite (`apps/api/test/settings-gst-engine.test.ts`) verifying:

1. **Authentic Invoice Reproduction (`gst-invoice-a4.pdf`):**
   - 5 Sea View Rooms @ ₹2,500 + 1 Driver Room @ ₹700 = ₹13,200.
   - CGST @ 2.5% (₹330) + SGST @ 2.5% (₹330) = Total ₹13,860.
   - Words: "Rupees Thirteen Thousand Eight Hundred Sixty Only".
2. **Dynamic Slab Modification:**
   - Altering accommodation slabs adjusts newly calculated checkouts while leaving settled invoices untouched.
3. **GSTIN Validation:**
   - Accepts valid GSTIN `19BDJPD6308M1Z9`.
   - Rejects invalid state code, wrong length, bad PAN, and invalid check digit.
4. **Precedence Hierarchy:**
   - Item override > Category override > Default slab.
5. **Effective Dating:**
   - Rates with future `effective_from` dates do not apply to current checkouts.
6. **Invoice Sequence & GST 16-Character Limit:**
   - Strictly gap-free, resets each Financial Year.
   - Max 16 characters enforced (`CV/26-27/000001`). Rejects prefixes exceeding the limit.
7. **Composition & Unregistered Registration:**
   - Produces "BILL OF SUPPLY" with zero tax lines and mandatory composition disclaimer.
8. **Owner 2FA & Audit Log:**
   - Rejects tax setting updates without owner 2FA code and written reason.
   - Logs change in `audit_logs` and `setting_history`.
9. **Zero Secrets Leakage:**
   - Public and settings endpoints never expose backend secrets.
10. **Rounding & Pricing Modes:**
    - Inclusive vs Exclusive calculations match exact paise mathematics.

---

## 8. Implementation Steps

1. **Step 1:** Create Shared GST Engine (`packages/shared/src/tax/`) with GSTIN validation, slab evaluator, and calculations.
2. **Step 2:** Expand Database Store & Seed in `apps/api/src/db/` for all 15 settings categories and audit history.
3. **Step 3:** Implement Settings Router (`apps/api/src/modules/settings/settings.router.ts`) with RBAC and 2FA gate.
4. **Step 4:** Integrate GST Engine into `settleFolio`, `getFolioSummary`, and order billing.
5. **Step 5:** Build `SettingsPage.tsx` and 15 configuration tabs in `apps/web/src/pages/SettingsPage.tsx`.
6. **Step 6:** Connect `SettingsContext.tsx` to `AppShell.tsx`, `FinalInvoiceModal.tsx`, `BillPreviewModal.tsx`, and Dashboard tile.
7. **Step 7:** Run full automated test suite to verify 100% compliance.
