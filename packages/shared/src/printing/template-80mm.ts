/**
 * 80mm Thermal Receipt Template Generator
 * Printable width: ~72mm, CSS page size: 80mm auto, high contrast black on white
 */

import { PrintInvoiceData, PRINT_TRANSLATIONS, formatPaymentModeDisplay } from "./invoice-types.js";
import { convertPaiseToWords } from "./amount-to-words.js";
import { formatPaiseParts, formatRateInt } from "./template-a4.js";
import { renderGroupedRows80mm } from "./grouped-sections.js";
import { isWithoutGstInvoice } from "../tax/gst-rules.js";

export function renderInvoice80mmHtml(data: PrintInvoiceData): string {
  const lang = data.language || "en";
  const t = (key: string) => {
    const item = PRINT_TRANSLATIONS[key];
    if (!item) return key;
    if (lang === "hi") return item.hi;
    if (lang === "both") return `${item.en} (${item.hi})`;
    return item.en;
  };

  const hideGstDetails = isWithoutGstInvoice(data);

  let docTitle = hideGstDetails ? t("invoice") : t("gst_invoice");
  if (data.documentType === "bill_of_supply") docTitle = t("bill_of_supply");
  else if (data.documentType === "advance_receipt") docTitle = t("advance_receipt");
  else if (data.documentType === "restaurant_bill") docTitle = t("restaurant_bill");
  else if (data.documentType === "credit_note") docTitle = t("credit_note");
  else if (data.documentType === "proforma") docTitle = t("proforma");
  else if (data.documentTitle && (!hideGstDetails || !/gst\s*invoice|tax\s*invoice/i.test(data.documentTitle))) {
    docTitle = data.documentTitle;
  }

  const billCustomerName = (data.customer.companyName && data.customer.companyName.trim().length > 0)
    ? data.customer.companyName.trim()
    : data.customer.name;

  const subtotalParts = formatPaiseParts(data.subtotalPaise);
  const totalParts = formatPaiseParts(data.totalReceiptPaise);
  const advanceParts = formatPaiseParts(data.advancePaise);
  const roundOffParts = formatPaiseParts(data.roundOffPaise);
  const balanceDuePaise = Math.max(0, data.totalReceiptPaise - (data.advancePaise || 0));
  const balanceDueParts = formatPaiseParts(balanceDuePaise);

  const checkoutTime = data.hotel.checkoutTime || "9:30 A.M.";

  const itemLinesHtml =
    data.groupedSections && data.groupedSections.length > 0
      ? renderGroupedRows80mm(data.groupedSections, Boolean(data.compactMode), data.linkedDocumentNumbers, hideGstDetails)
      : data.items.map(item => {
    const rateRs = (item.ratePaise / 100).toFixed(2);
    const amountRs = (item.amountPaise / 100).toFixed(2);
    return `
      <div style="margin-bottom: 5px; border-bottom: 1px dotted #ccc; padding-bottom: 3px;">
        <div style="font-weight: bold; font-size: 11px;">${item.description}</div>
        ${item.subtitle ? `<div style="font-size: 9.5px; color: #555;">${item.subtitle}</div>` : ""}
        <div style="display: flex; justify-content: space-between; font-size: 10.5px; margin-top: 1px;">
          <span>${item.quantity} x ₹${rateRs}</span>
          <span style="font-weight: bold;">₹${amountRs}</span>
        </div>
      </div>
    `;
  }).join("");

  const isCompositionOrUnregistered = data.documentType === "bill_of_supply";
  const taxLinesHtml = hideGstDetails
    ? ""
    : isCompositionOrUnregistered
    ? `<div style="font-size: 9.5px; font-style: italic; margin: 4px 0;">${data.compositionDisclaimer || "Composition taxable person, not eligible to collect tax."}</div>`
    : (data.taxBreakdown || []).map(tb => {
        const cgstRs = (tb.cgstPaise / 100).toFixed(2);
        const sgstRs = (tb.sgstPaise / 100).toFixed(2);
        return `
          <div style="display: flex; justify-content: space-between; font-size: 10px;">
            <span>CGST @ ${tb.cgstPercent}%</span>
            <span>₹${cgstRs}</span>
          </div>
          <div style="display: flex; justify-content: space-between; font-size: 10px;">
            <span>SGST @ ${tb.sgstPercent}%</span>
            <span>₹${sgstRs}</span>
          </div>
        `;
      }).join("");

  // UPI QR Code Generator URL (Google Chart API / QuickChart fallback)
  const upiId = data.upiId || data.hotel.email ? "coastalview@upi" : "";
  const upiPayUri = upiId
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(data.hotel.name)}&am=${(data.totalReceiptPaise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent(data.invoiceNumber)}`
    : "";
  const qrCodeUrl = upiPayUri
    ? `https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(upiPayUri)}`
    : "";

  return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8"/>
  <title>${data.invoiceNumber} - Receipt (80mm)</title>
  <style>
    @page {
      size: 80mm auto;
      margin: 3mm 4mm 3mm 4mm;
    }
    @media print {
      body {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .no-print { display: none !important; }
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: 'Courier New', Courier, monospace, monospace;
      color: #000000;
      background: #ffffff;
      font-size: 11px;
      line-height: 1.3;
      width: 72mm;
      margin: 0 auto;
    }
    .text-center { text-align: center; }
    .text-right { text-align: right; }
    .font-bold { font-weight: bold; }
    .divider {
      border-top: 1px dashed #000000;
      margin: 5px 0;
    }
    .double-divider {
      border-top: 2px solid #000000;
      margin: 5px 0;
    }
  </style>
</head>
<body>
  <div style="padding: 2px;">
    
    <!-- HEADER -->
    <div class="text-center">
      <div style="font-size: 11px; font-weight: bold; letter-spacing: 0.1em;">${docTitle}</div>
      ${data.isDuplicate ? `<div style="font-size: 11px; font-weight: bold; margin: 2px 0;">*** ${t("duplicate_copy")} ***</div>` : ""}
      ${data.documentType === "proforma" ? `<div style="font-size: 11px; font-weight: bold; margin: 2px 0;">*** ${t("not_a_tax_invoice")} ***</div>` : ""}
      <div style="font-size: 14px; font-weight: bold; margin: 3px 0 2px 0;">${data.hotel.name}</div>
      ${data.hotel.address ? `<div style="font-size: 9.5px;">${data.hotel.address}</div>` : ""}
      ${data.hotel.phones ? `<div style="font-size: 9.5px;">Ph: ${data.hotel.phones}</div>` : ""}
      ${!hideGstDetails && data.hotel.gstin ? `<div style="font-size: 9.5px; font-weight: bold;">GSTIN: ${data.hotel.gstin}</div>` : ""}
    </div>

    <div class="divider"></div>

    <!-- INVOICE & CUSTOMER INFO -->
    <div style="font-size: 10px;">
      <div style="display: flex; justify-content: space-between;">
        <span>Inv: <span class="font-bold">${data.invoiceNumber}</span></span>
        <span>${data.invoiceDate}</span>
      </div>
      <div>Guest: <span class="font-bold">${billCustomerName}</span></div>
      ${data.customer.mobile ? `<div>Mob: ${data.customer.mobile}</div>` : ""}
      ${!hideGstDetails && data.customer.gstin ? `<div>Cust GSTIN: <span class="font-bold">${data.customer.gstin}</span></div>` : ""}
      ${data.tableNumber ? `<div>Table: <span class="font-bold">${data.tableNumber}</span></div>` : ""}
      ${data.kotNumbers && data.kotNumbers.length > 0 ? `<div>KOT: <span class="font-bold">${data.kotNumbers.join(", ")}</span></div>` : ""}
      ${data.stay?.roomsBreakdown ? `<div>Rooms: ${data.stay.roomsBreakdown}</div>` : ""}
      ${data.stay
        ? data.stay.stayType === "hourly" && data.stay.checkInTime && data.stay.checkOutTime
          ? `<div>Hourly Stay: ${data.stay.checkInDate} (${data.stay.checkInTime} to ${data.stay.checkOutTime}${data.stay.hoursBooked ? ` • ${data.stay.hoursBooked}h` : ""})</div>`
          : `<div>Stay: ${data.stay.checkInDate} to ${data.stay.checkOutDate} (${data.stay.nights}N)</div>`
        : ""}
    </div>

    <div class="divider"></div>

    <!-- ITEMS -->
    <div>
      <div style="display: flex; justify-content: space-between; font-weight: bold; font-size: 10px; margin-bottom: 4px;">
        <span>ITEM / QTY</span>
        <span>AMOUNT</span>
      </div>
      ${itemLinesHtml}
    </div>

    <!-- TOTALS -->
    <div class="divider"></div>
    <div style="font-size: 10.5px;">
      <div style="display: flex; justify-content: space-between;">
        <span>Sub-Total:</span>
        <span>₹${subtotalParts.rs}.${subtotalParts.p}</span>
      </div>

      ${taxLinesHtml}

      ${data.roundOffPaise ? `
      <div style="display: flex; justify-content: space-between; font-size: 10px;">
        <span>Round Off:</span>
        <span>₹${roundOffParts.rs}.${roundOffParts.p}</span>
      </div>
      ` : ""}

      ${data.discountPaise && data.discountPaise > 0 ? `
      <div style="display: flex; justify-content: space-between; font-size: 10px; color: #047857;">
        <span>Discount:</span>
        <span>-₹${(data.discountPaise / 100).toFixed(2)}</span>
      </div>
      ` : ""}

      <div class="double-divider"></div>

      <div style="display: flex; justify-content: space-between; font-size: 13px; font-weight: bold;">
        <span>TOTAL:</span>
        <span>₹${totalParts.rs}.${totalParts.p}</span>
      </div>

      ${data.splitCount && data.splitCount > 1 ? `
      <div style="display: flex; justify-content: space-between; font-size: 10px; margin-top: 2px;">
        <span>Split (${data.splitCount} guests):</span>
        <span class="font-bold">₹${(Math.ceil(data.totalReceiptPaise / data.splitCount) / 100).toFixed(2)} / person</span>
      </div>
      ` : ""}

      ${data.advancePaise ? `
      <div style="display: flex; justify-content: space-between; font-size: 10px; margin-top: 2px;">
        <span>Advance Paid:</span>
        <span>₹${advanceParts.rs}.${advanceParts.p}</span>
      </div>
      <div style="display: flex; justify-content: space-between; font-size: 11px; font-weight: bold; margin-top: 1px;">
        <span>Balance Due:</span>
        <span>₹${balanceDueParts.rs}.${balanceDueParts.p}</span>
      </div>
      ` : ""}

      ${data.paymentMode ? `
      <div style="margin-top: 3px; font-size: 10px;">
        Mode: <span class="font-bold">${formatPaymentModeDisplay(data.paymentMode, data.splitPayment, { uppercaseSingle: true })}</span>
      </div>
      ` : ""}
    </div>

    <!-- QR CODE -->
    ${qrCodeUrl ? `
    <div class="text-center" style="margin: 8px 0;">
      <img src="${qrCodeUrl}" alt="UPI QR" style="width: 100px; height: 100px;" />
      <div style="font-size: 9px; margin-top: 2px;">Scan to Pay via UPI</div>
    </div>
    ` : ""}

    <!-- FOOTER -->
    <div class="divider"></div>
    <div class="text-center" style="font-size: 9.5px; margin-top: 4px;">
      <div class="font-bold">Check-Out: ${checkoutTime}</div>
      <div style="margin-top: 3px;">Thank You! Visit Again.</div>
      <div style="margin-top: 6px; font-size: 8px; color: #888;">--- CUT HERE ---</div>
    </div>

  </div>
</body>
</html>
  `;
}
