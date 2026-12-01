# Invoice Formats Architecture Plan (A4, A5, 80mm Thermal)

## 1. Executive Summary & Objective

This module delivers the complete multi-format document generation and printing engine for **Coastal View OS**, strictly reproducing the authentic look, typography, color palette, and layout of the real property reference invoice ([docs/reference/gst-invoice-a4.pdf](file:///c:/Hotelstaffmanagment/docs/reference/gst-invoice-a4.pdf)).

Every single business detail, tax rate, SAC code, currency symbol, brand color, and checkout note is dynamically driven by the **Settings Module** and **GST Engine** built in the previous stage. Invoices store an **immutable tax snapshot** upon issuance, ensuring past invoices remain unchanged even when future rates or hotel details are altered.

---

## 2. Reference Visual Analysis & Golden A4 Specification

From detailed visual inspection and OCR of [docs/reference/gst-invoice-a4.pdf](file:///c:/Hotelstaffmanagment/docs/reference/gst-invoice-a4.pdf):

```
+----------------------------------------------------------------------------------------------------+
| GST INVOICE                                                                        [ ROUND LOGO ]  |
| ── orange bar ──                                                                                   |
| Hotel Coastal View Manage by Ani's                                                                 |
| PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455                                                |
| Ph. No.: 78120 27551, +91 96205 36361 | E-mail: coastalviewbyanis@gmail.com                        |
| ══════════════════════════════════════════════════════════════════════════════════════════════════ |
| Customer Name   | RK SATYAYU ENTERPRISE          | Invoice Date   | 19.12.2026                     |
| Customer Mobile |                                | Check-In Date  | 19.12.2026                     |
| No. of Pax      | 11 Persons                     | Check-Out Date | 20.12.2026 (1 Night)           |
| Total Rooms     | 06 Rooms (05 Sea View + 01 Dr) | GSTIN          | 19BDJPD6308M1Z9                |
| (Cust GSTIN)    | [Optional Customer GSTIN]      |                |                                |
+-----------------+--------------------------------+----------------+--------------------------------+
| DESCRIPTION                          | RATE (Rs.) | QTY |               AMOUNT Rs. |            P. |
| ------------------------------------+------------+-----+--------------------------+---------------|
| Accommodation Charges — Sea View Rms |      2,500 |  05 |                   12,500 |            00 |
|  05 Sea View Rooms (with 01 Extra Bed|            |     |                          |               |
|  ) x 1 Night (19.12.2026 to 20.12.26)|            |     |                          |               |
| Accommodation Charges — Driver Room  |        700 |  01 |                      700 |            00 |
|  01 Extra Driver Room x 1 Night      |            |     |                          |               |
|  (19.12.2026 to 20.12.2026)          |            |     |                          |               |
| [SPARE BLANK ROW]                    |            |     |                          |               |
+--------------------------------------+------------+-----+--------------------------+---------------+
| SUB-TOTAL (ACCOMMODATION CHARGES)                       |                   13,200 |            00 |
| GSTIN: 19BDJPD6308M1Z9                                  |                        — |             — |
| CGST @ 2.5%                                             |                      330 |            00 |
| SGST @ 2.5%                                             |                      330 |            00 |
| GUEST CHARGES (if applicable)                           |                        — |             — |
| Less: Cancellation Charges                              |                        — |             — |
| Less: Advance                                           |                        — |             — |
| Round off                                               |                        — |             — |
+---------------------------------------------------------+--------------------------+---------------+
| TOTAL RECEIPT (Incl. 5% GST)                            |                   13,860 |            00 |
+---------------------------------------------------------+--------------------------+---------------+
| | Total Receipt Rupees (in words): Rupees Thirteen Thousand Eight Hundred Sixty Only               |
+----------------------------------------------------------------------------------------------------+
| CUSTOMER'S SIGN                        MANAGER                                 BILL SECTION        |
| - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -  |
|                                    CHECK OUT TIME 9:30 A.M.                                        |
| ────────────────────────────────────────────────────────────────────────────────────────────────── |
| Hotel Coastal View Manage by Ani's — GST Invoice                                       Page 1 of 1 |
+----------------------------------------------------------------------------------------------------+
```

### Exact Stylistic Elements:
1. **Header**:
   - Small spaced top badge: `GST INVOICE` in navy blue (`#0e4a7b`, `font-size: 13px`, `letter-spacing: 0.18em`, `font-weight: 700`).
   - Underline: Short orange accent line (`width: 44px`, `height: 2.5px`, `background: #ea580c`).
   - Property Name: `Hotel Coastal View Manage by Ani's` in serif typography (Georgia / Times New Roman, bold, `#0c3a68`, `font-size: 26px`).
   - Property contact details: Address line, Phone numbers, and Email address (`font-size: 11px`, `#334155`).
   - Property circular badge/logo on the top right (`width: 96px`, `height: 96px`, circular container with border).
   - Thick navy blue rule dividing header from data (`border-bottom: 2.5px solid #0c3a68`).
2. **Four-Column Customer & Stay Grid**:
   - 4-column bordered table with fine cell borders (`#94a3b8`).
   - Labels in light blue tinted background (`background: #f0f6fa`), dark navy text (`#0c3a68`, `font-size: 11px`, `font-weight: 700`).
   - Values in white background (`font-size: 11.5px`, `font-weight: 600`, `#0f172a`).
   - Fields: Customer Name (or Company Name when present), Invoice Date (`dd.mm.yyyy`), Customer Mobile, Check-In Date, No. of Pax, Check-Out Date (`dd.mm.yyyy (X Nights)`), Total Rooms breakdown (e.g. `06 Rooms (05 Sea View + 01 Driver)`), Hotel GSTIN, and Customer GSTIN (when provided).
3. **Itemized Table**:
   - Header: Dark teal-blue background (`#004767` / brand setting), white bold uppercase text (`font-size: 11px`, `letter-spacing: 0.05em`).
   - Columns: `DESCRIPTION` (left, ~48%), `RATE (Rs.)` (right, ~14%), `QTY` (center, ~10%), `AMOUNT Rs.` (right, ~18%), `P.` (paise in dedicated column, center/right, ~10%).
   - Room rows:
     - Title in bold dark blue (`font-size: 12px`, `font-weight: 700`).
     - Subtitle in lighter italic/regular gray (`font-size: 10.5px`, `#475569`): breakdown with extra bed, nights, and exact date span `(dd.mm.yyyy to dd.mm.yyyy)`.
   - Dedicated row for each room category (e.g. Sea View, Deluxe, Driver Room).
   - Dedicated grouped rows for Restaurant/F&B charges and Services/Extras when present.
   - Spare blank spacer row (height: 28px) matching the authentic layout.
4. **Summary & Tax Breakdown**:
   - `SUB-TOTAL (ACCOMMODATION CHARGES)`: Bold with amount and `00` paise.
   - `GSTIN: 19BDJPD6308M1Z9`: Displays hotel GSTIN reference row with dashes.
   - Tax lines: `CGST @ X%` and `SGST @ X%`. When multiple tax rates exist (e.g., 5% accommodation + 18% restaurant), **each tax band prints its own separate CGST & SGST lines**; they are never lumped together.
   - Deductions & Additions: `GUEST CHARGES (if applicable)`, `Less : Cancellation Charges`, `Less : Advance`, and `Round off` (with sign and paise).
   - Total band: Highlighted light blue background (`#d9ecf8`), dark navy border (`#004767`), text `TOTAL RECEIPT (Incl. 5% GST)` (or `TOTAL RECEIPT (Incl. GST)` if mixed rates) in bold `font-size: 13px`.
5. **Amount in Words**:
   - Dedicated block with 4px solid dark-blue left border (`border-left: 4px solid #004767`), subtle gray background (`#f8fafc`).
   - Text: `Total Receipt Rupees (in words): Rupees Thirteen Thousand Eight Hundred Sixty Only` (computed via Indian numbering system with Lakhs, Crores, and Paise).
6. **Signatures & Checkout Notice**:
   - 3 signature columns: `CUSTOMER'S SIGN` (left), `MANAGER` (center), `BILL SECTION` (right).
   - Dashed horizontal rule (`border-top: 1px dashed #94a3b8`).
   - Prominent centered checkout alert: `CHECK OUT TIME 9:30 A.M.` (bold navy `#004767`, dynamically sourced from Settings).
7. **Footer & Pagination**:
   - Light rule with left aligned `${hotelName} — GST Invoice` and right aligned `Page 1 of 1`.
   - Multi-page CSS `@page` rules with repeating header (`thead { display: table-header-group; }`) and page breaks avoiding row splitting.

---

## 3. A5 Compact Layout Specification

- **Target Paper Size**: ISO A5 Portrait (`148mm × 210mm`), margins `6mm`.
- **Adapted Layout**:
  - Compact header with scaled logo (`64px`), font sizes scaled proportionally (~75% of A4).
  - 2-column info grid (Customer Name & Mobile stacked in left column, Dates & GSTIN stacked in right column) to preserve comfortable readability on 148mm width.
  - Same item table columns (`DESCRIPTION`, `RATE`, `QTY`, `AMOUNT Rs.`, `P.`), using compact padding (`padding: 4px 6px`).
  - Identical mathematical summary, tax breakdown, amount in words, signatures, and checkout time.

---

## 4. 80mm Thermal POS Receipt & ESC/POS Adapter

- **Target Size**: Standard 80mm POS receipt printers (printable area 72mm / 576 dots), auto-height.
- **CSS Layout**:
  - Clean high-contrast black on white.
  - Clean monospace / modern condensed sans-serif (`font-family: 'Courier New', monospace, -apple-system`).
  - Centered header: Hotel Name (bold, double-height if supported), Address, Phone, GSTIN, and Invoice Number.
  - Two-line item format:
    ```
    Deluxe Room (19.12 - 20.12)
    1 x 2,500.00                       2,500.00
    Extra Bed / Mattress
    1 x 500.00                           500.00
    ```
  - Clear subtotal, CGST line, SGST line, Round off, and Large Bold Grand Total.
  - Advance paid, Balance due, and Payment Mode (`CASH`, `UPI`, `CARD`).
  - High-contrast UPI QR code image (rendered from UPI ID + Amount for instant scan-to-pay at POS).
  - Friendly footer: *"Thank you for staying at Coastal View!"* with cut line delimiter.
- **ESC/POS Command Generator (`packages/shared/src/printing/escpos.ts`)**:
  - Provides direct byte-stream generation for networked thermal printers (Epson, Citizen, TVS, Star) supporting hardware text sizing, alignment, bolding, paper cut (`GS V 66 0`), and cash drawer kick (`ESC p 0 25 250`).

---

## 5. Supported Document Types

| Document Type | Header Title | Tax Lines | Invoice Series | Watermark / Disclaimer |
| :--- | :--- | :--- | :--- | :--- |
| **Tax Invoice** | `GST INVOICE` / `TAX INVOICE` | Yes (CGST + SGST per rate) | Sequential (`CV/26-27/000001`) | None (or `DUPLICATE COPY` on reprint) |
| **Bill of Supply** | `BILL OF SUPPLY` | None (0 tax lines) | Sequential (`CV/26-27/000001`) | *"Composition taxable person, not eligible to collect tax on supplies"* |
| **Advance Receipt** | `ADVANCE RECEIPT` | Optional advance GST snapshot | Receipt series (`AR/26-27/000001`) | *"Advance payment against booking"* |
| **Restaurant Bill** | `RESTAURANT TAX INVOICE` | Yes (Food 5%, Beverage 18%) | POS series (`POS/26-27/000001`) | Table No / Room No displayed |
| **Credit Note** | `CREDIT NOTE` | Reversal tax lines | Credit note series (`CN/26-27/000001`) | Refers to original invoice number |
| **Proforma / Quote**| `PROFORMA INVOICE` | Illustrative tax lines | None (`PROFORMA-QUOTE`) | Prominent watermark: `NOT A TAX INVOICE` (Never consumes series sequence) |

---

## 6. Server-Side PDF Generation & Immutable Hash Storage

1. **Unified HTML Renderer (`packages/shared/src/printing/templates/`)**:
   - Single source of truth: A shared template engine renders exact HTML for both the frontend browser preview and the backend PDF generator.
2. **Headless Playwright PDF Engine (`apps/api/src/modules/printing/pdf-generator.service.ts`)**:
   - Uses local Playwright Chromium binary (`C:\Users\Suman chatterjee\AppData\Local\ms-playwright\chromium-1255\chrome-win64\chrome.exe`).
   - Renders HTML at exact print dimensions (`format: 'A4'`, `printBackground: true`, `margin: { top: '0', bottom: '0', left: '0', right: '0' }`).
   - Embedded Google Noto Sans / Devanagari font ensures flawless Hindi character rendering (no missing glyphs or boxes).
3. **Vault Storage & SHA-256 Hashing**:
   - Generated PDFs are stored immutably on disk in `apps/api/vault/invoices/{invoiceId}.pdf`.
   - Compute `sha256` hash of the binary file and record in database (`invoice.pdf_hash`).
   - Any reprint request verifies the hash; subsequent prints generate or stamp the PDF with `DUPLICATE COPY` watermark without altering the original settled invoice snapshot.

---

## 7. Amount in Words Engine (`convertPaiseToWords`)

Fully handles Indian financial terminology with exact grammatical correctness:
- Suffixes: `Crore`, `Lakh`, `Thousand`, `Hundred`.
- Suffix format: `Rupees [Words] Only` (when paise is 0) or `Rupees [Words] and [Paise Words] Paise Only`.
- Handles zero amount, single rupees, fractional paise, and lakhs/crores.
- Golden example verified: `1386000` paise -> `"Rupees Thirteen Thousand Eight Hundred Sixty Only"`.

---

## 8. Frontend Preview Component (`InvoicePreviewModal.tsx`)

- **Interactive Tab Bar**:
  - `[ 80mm POS ]`, `[ A5 Half Page ]`, `[ A4 Full Page ]`.
  - Language Selector: `[ English ]`, `[ Hindi (हिंदी) ]`, `[ Bilingual (Both) ]`.
- **Action Toolbar**:
  - `[ Print ]`: Invokes native browser print dialog with active layout CSS.
  - `[ Download PDF ]`: Triggers server-side Playwright PDF download.
  - `[ WhatsApp Share ]`: Generates customized WhatsApp text with invoice details and secure payment/PDF link.
  - `[ Email ]`: Sends invoice PDF as email attachment to guest's recorded email.
- **Dynamic Device Default**: Automatically defaults to user/device preferred format saved in Settings (`settings.default_print_format`).

---

## 9. Comprehensive Testing Plan

We will create `apps/api/test/invoice-formats.test.ts` covering:
1. **Golden Reproduction Test**:
   - 5 Sea View rooms @ ₹2,500 + 1 Driver room @ ₹700 = ₹13,200 base, CGST ₹330 (2.5%), SGST ₹330 (2.5%), Total ₹13,860.
   - Exact text match for Amount in Words: `"Rupees Thirteen Thousand Eight Hundred Sixty Only"`.
2. **Amount-in-Words Validation**:
   - Zero paise, paise remainder (e.g. ₹1,250.50), Lakhs (e.g. ₹2,50,000), Crores, and round off.
3. **Multi-Tax Rate Separation**:
   - Accommodation @ 5% + F&B/Liquor @ 18% on single invoice prints distinct CGST/SGST lines for each rate (2.5% and 9%).
4. **Visual & Layout Parity with Headless Chromium**:
   - Generates A4, A5, and 80mm PDFs and captures screenshots.
   - Tests multi-page long invoices with repeated table header (`thead`).
5. **Customer GSTIN & B2B Rules**:
   - Verifies customer company name and valid customer GSTIN are printed when provided; fallback to lead guest when personal.
   - Minors excluded from bill customer.
6. **Reprint & Hash Immutability**:
   - Settle invoice, record SHA-256 hash.
   - Changing property address or tax rates in Settings does NOT change the historical invoice PDF or recalculated totals.
   - Reprint endpoint returns `DUPLICATE COPY`.
7. **Proforma Non-Consumption**:
   - Generating 10 proformas leaves the sequential invoice series counter intact.
8. **Bilingual / Hindi Rendering**:
   - Generates document with Hindi labels and verifies Devanagari Unicode strings render cleanly without error.

---

## 10. Implementation Steps (Awaiting "Go")

1. **Shared Invoice Templates & Formatters** in `packages/shared/src/printing/`:
   - `amount-to-words.ts` (Indian numbering system).
   - `invoice-template-a4.ts`, `invoice-template-a5.ts`, `invoice-template-80mm.ts`.
   - `escpos.ts` (ESC/POS binary adapter).
2. **Server-Side PDF Generation Service** in `apps/api/src/modules/printing/`:
   - Headless Playwright Chromium integration with hash storage in `apps/api/vault/invoices/`.
   - API endpoints: `GET /api/v1/invoices/:id/preview`, `GET /api/v1/invoices/:id/pdf`, `POST /api/v1/invoices/:id/duplicate`.
3. **Frontend Multi-Format Preview Modal** in `apps/web/src/components/ui/InvoicePreviewModal.tsx`:
   - Interactive preview with 80mm, A5, and A4 tabs, language toggle, and action buttons.
4. **Integration across Web**:
   - Connect Checkout Modal, Dashboard, Folio, and Reservation screens to the new universal `InvoicePreviewModal`.
5. **Automated Vitest Test Suite** in `apps/api/test/invoice-formats.test.ts`:
   - Execute all 8 golden and regression tests, verifying 100% pass rate.
6. **Side-by-Side Comparison Report**:
   - Compare the generated A4 output against [docs/reference/gst-invoice-a4.pdf](file:///c:/Hotelstaffmanagment/docs/reference/gst-invoice-a4.pdf) and document every detail.
