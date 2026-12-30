/**
 * A4 Invoice Template Generator
 * Recreates the exact layout, colors, typography and structure of docs/reference/gst-invoice-a4.pdf
 */

import { PrintInvoiceData, PRINT_TRANSLATIONS, hasSplitPaymentAmounts, formatPaymentModeDisplay } from "./invoice-types.js";
import { convertPaiseToWords } from "./amount-to-words.js";
import { renderGroupedExtrasNotice, renderGroupedRowsTable } from "./grouped-sections.js";
import { isWithoutGstInvoice } from "../tax/gst-rules.js";

// Helper to format paise as separated Rupees and 2-digit Paise
export function formatPaiseParts(paise?: number | null): { rs: string; p: string } {
  if (paise === undefined || paise === null || isNaN(paise) || paise === 0) {
    return { rs: "—", p: "—" };
  }
  const isNeg = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const paiseRem = abs % 100;
  const rsStr = (isNeg ? "-" : "") + rupees.toLocaleString("en-IN");
  const pStr = String(paiseRem).padStart(2, "0");
  return { rs: rsStr, p: pStr };
}

// Helper to format integers with Indian comma separation
export function formatRateInt(paise: number): string {
  if (paise === 0) return "0";
  const rupees = Math.floor(Math.abs(paise) / 100);
  return rupees.toLocaleString("en-IN");
}

export function renderInvoiceA4Html(data: PrintInvoiceData): string {
  const lang = data.language || "en";
  const t = (key: string) => {
    const item = PRINT_TRANSLATIONS[key];
    if (!item) return key;
    if (lang === "hi") return item.hi;
    if (lang === "both") return `${item.en} (${item.hi})`;
    return item.en;
  };

  const brandColor = data.hotel.brandColor || "#004767";
  const navyHeading = "#0c3a68";
  const orangeAccent = "#ea580c";
  const lightBlueGridBg = "#f0f6fa";
  const lightBlueTotalBg = "#d9ecf8";
  const gridBorder = "#8ba8c0";

  const hideGstDetails = isWithoutGstInvoice(data);

  // Document Title
  let docTitle = hideGstDetails ? t("invoice") : t("gst_invoice");
  if (data.documentType === "bill_of_supply") docTitle = t("bill_of_supply");
  else if (data.documentType === "advance_receipt") docTitle = t("advance_receipt");
  else if (data.documentType === "restaurant_bill") docTitle = t("restaurant_bill");
  else if (data.documentType === "credit_note") docTitle = t("credit_note");
  else if (data.documentType === "proforma") docTitle = t("proforma");
  else if (data.documentTitle && (!hideGstDetails || !/gst\s*invoice|tax\s*invoice/i.test(data.documentTitle))) {
    docTitle = data.documentTitle;
  }

  // Determine Bill Customer: Company Name > Lead Guest
  const billCustomerName = (data.customer.companyName && data.customer.companyName.trim().length > 0)
    ? data.customer.companyName.trim()
    : data.customer.name;

  const totalInWords = data.totalInWords || convertPaiseToWords(data.totalReceiptPaise);
  const subtotalParts = formatPaiseParts(data.subtotalPaise);
  const totalParts = formatPaiseParts(data.totalReceiptPaise);
  const checkoutTime = data.hotel.checkoutTime || "9:30 A.M.";

  // Tax breakdown lines
  const hasMultipleRates = data.taxBreakdown && data.taxBreakdown.length > 1;
  const singleRatePercent = (data.taxBreakdown && data.taxBreakdown.length === 1) ? data.taxBreakdown[0].ratePercent : null;
  const totalReceiptLabel = hideGstDetails
    ? t("total_receipt")
    : singleRatePercent !== null
    ? `${t("total_receipt")} (Incl. ${singleRatePercent}% GST)`
    : `${t("total_receipt")} (Incl. GST)`;

  // Generate Room / Service Rows (grouped by tax treatment when groupedSections is provided)
  const itemRowsHtml =
    data.groupedSections && data.groupedSections.length > 0
      ? renderGroupedRowsTable(data.groupedSections, gridBorder, lightBlueGridBg, Boolean(data.compactMode), false, hideGstDetails)
      : data.items.map((item, idx) => {
    const rateFormatted = formatRateInt(item.ratePaise);
    const qtyFormatted = String(item.quantity).padStart(2, "0");
    const amountParts = formatPaiseParts(item.amountPaise);
    return `
      <tr>
        <td style="padding: 7px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; vertical-align: top;">
          <div style="font-weight: 700; color: #0f172a; font-size: 11.5px; line-height: 1.35;">${item.description}</div>
          ${item.subtitle ? `<div style="color: #475569; font-size: 10px; line-height: 1.35; margin-top: 2px;">${item.subtitle}</div>` : ""}
        </td>
        <td style="padding: 7px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; vertical-align: middle; font-size: 11.5px; font-weight: 600; white-space: nowrap;">
          ${rateFormatted}
        </td>
        <td style="padding: 7px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: center; vertical-align: middle; font-size: 11.5px; font-weight: 600;">
          ${qtyFormatted}
        </td>
        <td style="padding: 7px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; vertical-align: middle; font-size: 11.5px; font-weight: 600; white-space: nowrap;">
          ${amountParts.rs}
        </td>
        <td style="padding: 7px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; vertical-align: middle; font-size: 11.5px; font-weight: 600;">
          ${amountParts.p}
        </td>
      </tr>
    `;
  }).join("");

  // Tax rows
  const isCompositionOrUnregistered = data.documentType === "bill_of_supply";
  const taxRowsHtml = isCompositionOrUnregistered || hideGstDetails
    ? ""
    : (data.taxBreakdown || []).map(tb => {
        const cgstParts = formatPaiseParts(tb.cgstPaise);
        const sgstParts = formatPaiseParts(tb.sgstPaise);
        return `
          <tr>
            <td colspan="3" style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 11px; font-weight: 600; color: #1e293b;">
              CGST @ ${tb.cgstPercent}%
            </td>
            <td style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 11px; font-weight: 600;">
              ${cgstParts.rs}
            </td>
            <td style="padding: 5px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 11px; font-weight: 600;">
              ${cgstParts.p}
            </td>
          </tr>
          <tr>
            <td colspan="3" style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 11px; font-weight: 600; color: #1e293b;">
              SGST @ ${tb.sgstPercent}%
            </td>
            <td style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 11px; font-weight: 600;">
              ${sgstParts.rs}
            </td>
            <td style="padding: 5px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 11px; font-weight: 600;">
              ${sgstParts.p}
            </td>
          </tr>
        `;
      }).join("");

  const guestChargesParts = formatPaiseParts(data.guestChargesPaise);
  const cancellationParts = formatPaiseParts(data.cancellationChargesPaise);
  const advanceParts = formatPaiseParts(data.advancePaise);
  const roundOffParts = formatPaiseParts(data.roundOffPaise);

  return `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="utf-8"/>
  <title>${data.invoiceNumber} - ${docTitle}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm 14mm 12mm 14mm;
    }
    @media print {
      body {
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .no-print { display: none !important; }
      .page-break { page-break-before: always; }
    }
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 11px;
      line-height: 1.35;
      position: relative;
    }
    .serif-title {
      font-family: "Georgia", "Times New Roman", Times, serif;
    }
    .watermark {
      position: absolute;
      top: 38%;
      left: 15%;
      width: 70%;
      text-align: center;
      transform: rotate(-30deg);
      font-size: 56px;
      font-weight: 800;
      letter-spacing: 0.15em;
      color: rgba(220, 38, 38, 0.14);
      border: 5px dashed rgba(220, 38, 38, 0.22);
      padding: 18px 24px;
      pointer-events: none;
      z-index: 10;
      text-transform: uppercase;
    }
    table {
      border-collapse: collapse;
      width: 100%;
    }
  </style>
</head>
<body>
  ${data.isDuplicate ? `<div class="watermark">${t("duplicate_copy")}</div>` : ""}
  ${data.documentType === "proforma" ? `<div class="watermark" style="color: rgba(37,99,235,0.15); border-color: rgba(37,99,235,0.22);">${t("not_a_tax_invoice")}</div>` : ""}

  <div style="width: 100%; max-width: 780px; margin: 0 auto; background: #ffffff;">
    
    <!-- 1. HEADER SECTION -->
    <div style="display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 10px;">
      <div style="flex: 1; padding-right: 15px;">
        <!-- Top Small Label -->
        <div style="color: #0e4a7b; font-size: 13px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase;">
          ${docTitle}
        </div>
        <!-- Short Orange Underline -->
        <div style="width: 46px; height: 2.5px; background: ${orangeAccent}; margin-top: 3px; margin-bottom: 8px;"></div>
        
        <!-- Large Bold Serif Hotel Name -->
        <h1 class="serif-title" style="color: ${navyHeading}; font-size: 24px; font-weight: 700; line-height: 1.15; margin-bottom: 6px;">
          ${data.hotel.name}
        </h1>
        
        <!-- Address & Contact -->
        <div style="color: #334155; font-size: 11px; line-height: 1.4;">
          ${data.hotel.address ? `<div>${data.hotel.address}</div>` : ""}
          ${data.hotel.phones ? `<div>Ph. No.: ${data.hotel.phones}</div>` : ""}
          ${data.hotel.email ? `<div>E-mail: ${data.hotel.email}${data.hotel.website ? ` | ${data.hotel.website}` : ""}</div>` : ""}
        </div>
      </div>
      
      <!-- Logo Container -->
      <div style="width: 90px; height: 90px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
        <img 
          src="${data.hotel.logoUrl || '/coastal-view-logo.png'}" 
          alt="${data.hotel.name}" 
          style="width: 86px; height: 86px; object-fit: contain; border-radius: 50%;"
          onerror="this.style.display='none'"
        />
      </div>
    </div>

    <!-- Thick Blue Divider Rule -->
    <div style="width: 100%; height: 2.5px; background: ${navyHeading}; margin-bottom: 12px;"></div>

    <!-- 2. FOUR-COLUMN CUSTOMER & STAY GRID -->
    <table style="border: 1px solid ${gridBorder}; margin-bottom: 14px; font-size: 11px;">
      <tbody>
        <!-- Row 1: Customer Name & Invoice Date -->
        <tr>
          <td style="width: 17%; background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 5px 8px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">
            ${t("customer_name")}
          </td>
          <td style="width: 33%; font-weight: 700; padding: 5px 8px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; color: #0f172a; text-transform: uppercase;">
            ${billCustomerName || "—"}
          </td>
          <td style="width: 20%; background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 5px 8px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">
            ${t("invoice_date")}
          </td>
          <td style="width: 30%; font-weight: 600; padding: 5px 8px; border-bottom: 1px solid ${gridBorder}; color: #0f172a;">
            ${data.invoiceDate}
          </td>
        </tr>

        <!-- Row 2: Customer Mobile & Check-In Date -->
        <tr>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 5px 8px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">
            ${t("customer_mobile")}
          </td>
          <td style="font-weight: 600; padding: 5px 8px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; color: #0f172a;">
            ${data.customer.mobile || "—"}
          </td>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 5px 8px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">
            ${t("check_in_date")}
          </td>
          <td style="font-weight: 600; padding: 5px 8px; border-bottom: 1px solid ${gridBorder}; color: #0f172a;">
            ${data.stay?.stayType === "hourly" && data.stay?.checkInTime
              ? `${data.stay.checkInDate} (${data.stay.checkInTime})`
              : data.stay?.checkInDate || data.invoiceDate}
          </td>
        </tr>

        <!-- Row 3: No. of Pax & Check-Out Date -->
        <tr>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 5px 8px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">
            ${t("no_of_pax")}
          </td>
          <td style="font-weight: 600; padding: 5px 8px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; color: #0f172a;">
            ${data.stay?.paxCount ? `${data.stay.paxCount} Persons` : "—"}
          </td>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 5px 8px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">
            ${t("check_out_date")}
          </td>
          <td style="font-weight: 600; padding: 5px 8px; border-bottom: 1px solid ${gridBorder}; color: #0f172a;">
            ${data.stay
              ? data.stay.stayType === "hourly" && data.stay.checkOutTime
                ? `${data.stay.checkOutDate} (${data.stay.checkOutTime}${data.stay.hoursBooked ? ` • ${data.stay.hoursBooked}h` : ""})`
                : `${data.stay.checkOutDate} (${data.stay.nights} Night${data.stay.nights > 1 ? "s" : ""})`
              : "—"}
          </td>
        </tr>

        <!-- Row 4: Total Rooms -->
        <tr>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 5px 8px; border-right: 1px solid ${gridBorder}; ${!hideGstDetails && data.customer.gstin ? `border-bottom: 1px solid ${gridBorder};` : ""}">
            ${t("total_rooms")}
          </td>
          ${!hideGstDetails && data.hotel.gstin ? `
          <td style="font-weight: 600; padding: 5px 8px; border-right: 1px solid ${gridBorder}; ${data.customer.gstin ? `border-bottom: 1px solid ${gridBorder};` : ""} color: #0f172a;">
            ${data.stay?.roomsBreakdown || (data.stay?.roomsCount ? `${String(data.stay.roomsCount).padStart(2, "0")} Rooms` : "—")}
          </td>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 5px 8px; border-right: 1px solid ${gridBorder}; ${data.customer.gstin ? `border-bottom: 1px solid ${gridBorder};` : ""}">
            ${t("gstin")}
          </td>
          <td style="font-weight: 700; padding: 5px 8px; ${data.customer.gstin ? `border-bottom: 1px solid ${gridBorder};` : ""} color: #0f172a; letter-spacing: 0.04em;">
            ${data.hotel.gstin}
          </td>
          ` : `
          <td colspan="3" style="font-weight: 600; padding: 5px 8px; color: #0f172a;">
            ${data.stay?.roomsBreakdown || (data.stay?.roomsCount ? `${String(data.stay.roomsCount).padStart(2, "0")} Rooms` : "—")}
          </td>
          `}
        </tr>

        ${!hideGstDetails && data.customer.gstin ? `
        <tr>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 5px 8px; border-right: 1px solid ${gridBorder};">
            ${t("customer_gstin")}
          </td>
          <td colspan="3" style="font-weight: 700; padding: 5px 8px; color: #0f172a; letter-spacing: 0.04em;">
            ${data.customer.gstin}
          </td>
        </tr>
        ` : ""}
      </tbody>
    </table>

    <!-- 3. MAIN ITEMS & CHARGES TABLE -->
    <table style="border: 1px solid ${brandColor}; margin-bottom: 0;">
      <thead>
        <tr style="background: ${brandColor}; color: #ffffff;">
          <th style="padding: 7px 10px; border-right: 1px solid #ffffff; text-align: left; font-size: 11px; font-weight: 700; width: 50%; letter-spacing: 0.05em;">
            ${t("description")}
          </th>
          <th style="padding: 7px 10px; border-right: 1px solid #ffffff; text-align: right; font-size: 11px; font-weight: 700; width: 14%; letter-spacing: 0.05em; white-space: nowrap;">
            ${t("rate_rs")}
          </th>
          <th style="padding: 7px 8px; border-right: 1px solid #ffffff; text-align: center; font-size: 11px; font-weight: 700; width: 9%; letter-spacing: 0.05em;">
            ${t("qty")}
          </th>
          <th style="padding: 7px 10px; border-right: 1px solid #ffffff; text-align: right; font-size: 11px; font-weight: 700; width: 18%; letter-spacing: 0.05em; white-space: nowrap;">
            ${t("amount_rs")}
          </th>
          <th style="padding: 7px 6px; text-align: center; font-size: 11px; font-weight: 700; width: 9%; letter-spacing: 0.05em;">
            ${t("paise")}
          </th>
        </tr>
      </thead>
      <tbody>
        <!-- Item rows -->
        ${itemRowsHtml}

        <!-- Spare blank row matching authentic invoice -->
        <tr style="height: 26px;">
          <td style="border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">&nbsp;</td>
          <td style="border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">&nbsp;</td>
          <td style="border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">&nbsp;</td>
          <td style="border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">&nbsp;</td>
          <td style="border-bottom: 1px solid ${gridBorder};">&nbsp;</td>
        </tr>

        <!-- SUB-TOTAL -->
        <tr>
          <td colspan="3" style="padding: 6px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 11.5px; font-weight: 700; color: #0f172a;">
            ${t("sub_total")}
          </td>
          <td style="padding: 6px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 11.5px; font-weight: 700; white-space: nowrap;">
            ${subtotalParts.rs}
          </td>
          <td style="padding: 6px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 11.5px; font-weight: 700;">
            ${subtotalParts.p}
          </td>
        </tr>

        ${!hideGstDetails && data.hotel.gstin ? `
        <tr>
          <td colspan="3" style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 11px; font-weight: 700; color: #1e293b;">
            GSTIN: ${data.hotel.gstin}
          </td>
          <td style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 11px; color: #475569;">
            —
          </td>
          <td style="padding: 5px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 11px; color: #475569;">
            —
          </td>
        </tr>
        ` : ""}

        ${taxRowsHtml}

        ${data.groupedSections && data.groupedSections.length > 0 ? `
        <tr>
          <td colspan="5" style="padding: 4px 10px; border-bottom: 1px solid ${gridBorder};">
            ${renderGroupedExtrasNotice(data)}
          </td>
        </tr>
        ` : ""}

        <!-- Composition Note when applicable -->
        ${isCompositionOrUnregistered ? `
        <tr>
          <td colspan="5" style="padding: 7px 10px; border-bottom: 1px solid ${gridBorder}; font-style: italic; color: #475569; font-size: 10.5px;">
            ${data.compositionDisclaimer || "Composition taxable person, not eligible to collect tax on supplies."}
          </td>
        </tr>
        ` : ""}

        <!-- GUEST CHARGES -->
        <tr>
          <td colspan="3" style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 11px; font-weight: 700; color: #1e293b;">
            ${t("guest_charges")}
          </td>
          <td style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 11px; font-weight: 600;">
            ${guestChargesParts.rs}
          </td>
          <td style="padding: 5px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 11px; font-weight: 600;">
            ${guestChargesParts.p}
          </td>
        </tr>

        <!-- Less : Cancellation Charges -->
        <tr>
          <td colspan="3" style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 11px; font-weight: 700; color: #1e293b;">
            ${t("less_cancellation")}
          </td>
          <td style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 11px; font-weight: 600;">
            ${cancellationParts.rs}
          </td>
          <td style="padding: 5px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 11px; font-weight: 600;">
            ${cancellationParts.p}
          </td>
        </tr>

        <!-- Less : Advance -->
        <tr>
          <td colspan="3" style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 11px; font-weight: 700; color: #1e293b;">
            ${t("less_advance")}
          </td>
          <td style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 11px; font-weight: 600;">
            ${advanceParts.rs}
          </td>
          <td style="padding: 5px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 11px; font-weight: 600;">
            ${advanceParts.p}
          </td>
        </tr>

        ${data.roundOffPaise ? `
        <!-- Round off row if present -->
        <tr>
          <td colspan="3" style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 11px; font-weight: 700; color: #1e293b;">
            ${t("round_off")}
          </td>
          <td style="padding: 5px 10px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 11px; font-weight: 600;">
            ${roundOffParts.rs}
          </td>
          <td style="padding: 5px 8px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 11px; font-weight: 600;">
            ${roundOffParts.p}
          </td>
        </tr>
        ` : ""}

        <!-- TOTAL RECEIPT HIGHLIGHTED BAND -->
        <tr style="background: ${lightBlueTotalBg}; color: ${navyHeading}; font-weight: 700;">
          <td colspan="3" style="padding: 8px 10px; border-right: 1px solid ${brandColor}; text-align: right; font-size: 12px; letter-spacing: 0.04em;">
            ${totalReceiptLabel}
          </td>
          <td style="padding: 8px 10px; border-right: 1px solid ${brandColor}; text-align: right; font-size: 12px; white-space: nowrap;">
            ${totalParts.rs}
          </td>
          <td style="padding: 8px 8px; text-align: center; font-size: 12px;">
            ${totalParts.p}
          </td>
        </tr>
      </tbody>
    </table>

    <!-- 4. TOTAL IN WORDS BOX (WITH LEFT COLORED BORDER) -->
    <div style="border: 1px solid ${gridBorder}; border-left: 4px solid ${brandColor}; margin-top: 12px; margin-bottom: ${hasSplitPaymentAmounts(data.splitPayment) ? "10px" : "24px"}; padding: 7px 12px; background: #f8fafc;">
      <span style="font-weight: 700; color: ${navyHeading}; font-size: 11px;">
        ${t("words_prefix")}
      </span>
      <span style="font-weight: 600; color: #0f172a; font-size: 11px; margin-left: 4px;">
        ${totalInWords}
      </span>
    </div>

    ${hasSplitPaymentAmounts(data.splitPayment) ? `
    <div style="border: 1px solid ${gridBorder}; border-left: 4px solid #047857; margin-bottom: 18px; padding: 6px 12px; background: #ecfdf5; font-size: 11px; color: #064e3b;">
      <span style="font-weight: 700;">Payment Mode:</span>
      <span style="font-weight: 700; margin-left: 4px;">${formatPaymentModeDisplay(data.paymentMode, data.splitPayment)}</span>
    </div>
    ` : ""}

    <!-- 5. THREE SIGNATURE COLUMNS -->
    <div style="display: flex; justify-content: space-between; align-items: flex-start; padding-top: 24px; margin-bottom: 12px;">
      <div style="text-align: center; width: 28%;">
        <div style="border-top: 1.5px solid #0f172a; padding-top: 5px; font-weight: 700; font-size: 11px; color: #0f172a; letter-spacing: 0.05em;">
          ${data.signatureLabels?.customer || t("customer_sign")}
        </div>
      </div>
      <div style="text-align: center; width: 28%;">
        <div style="border-top: 1.5px solid #0f172a; padding-top: 5px; font-weight: 700; font-size: 11px; color: #0f172a; letter-spacing: 0.05em;">
          ${data.signatureLabels?.manager || t("manager_sign")}
        </div>
      </div>
      <div style="text-align: center; width: 28%;">
        <div style="border-top: 1.5px solid #0f172a; padding-top: 5px; font-weight: 700; font-size: 11px; color: #0f172a; letter-spacing: 0.05em;">
          ${data.signatureLabels?.billSection || t("bill_section")}
        </div>
      </div>
    </div>

    <!-- 6. CHECKOUT TIME NOTICE WITH DASHED BORDER -->
    <div style="border-top: 1px dashed #94a3b8; padding-top: 10px; margin-bottom: 24px; text-align: center;">
      <span style="font-weight: 800; color: #004767; font-size: 12.5px; letter-spacing: 0.06em;">
        ${t("checkout_time_prefix")} ${checkoutTime}
      </span>
    </div>

    <!-- 7. GREY FOOTER WITH PAGINATION -->
    <div style="border-top: 1px solid #cbd5e1; padding-top: 8px; display: flex; justify-content: space-between; font-size: 10px; color: #64748b;">
      <div>${data.hotel.name} — ${docTitle}</div>
      <div>Page 1 of 1</div>
    </div>

  </div>
</body>
</html>
  `;
}
