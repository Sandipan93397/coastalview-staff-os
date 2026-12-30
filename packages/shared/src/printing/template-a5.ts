/**
 * A5 Compact Invoice Template Generator
 * Scaled layout for ISO A5 portrait paper (148mm x 210mm)
 */

import { PrintInvoiceData, PRINT_TRANSLATIONS, hasSplitPaymentAmounts, formatPaymentModeDisplay } from "./invoice-types.js";
import { convertPaiseToWords } from "./amount-to-words.js";
import { formatPaiseParts, formatRateInt } from "./template-a4.js";
import { renderGroupedExtrasNotice, renderGroupedRowsTable } from "./grouped-sections.js";
import { isWithoutGstInvoice } from "../tax/gst-rules.js";

export function renderInvoiceA5Html(data: PrintInvoiceData): string {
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

  const totalInWords = data.totalInWords || convertPaiseToWords(data.totalReceiptPaise);
  const subtotalParts = formatPaiseParts(data.subtotalPaise);
  const totalParts = formatPaiseParts(data.totalReceiptPaise);
  const checkoutTime = data.hotel.checkoutTime || "9:30 A.M.";

  const singleRatePercent = (data.taxBreakdown && data.taxBreakdown.length === 1) ? data.taxBreakdown[0].ratePercent : null;
  const totalReceiptLabel = hideGstDetails
    ? t("total_receipt")
    : singleRatePercent !== null
    ? `${t("total_receipt")} (Incl. ${singleRatePercent}% GST)`
    : `${t("total_receipt")} (Incl. GST)`;

  const itemRowsHtml =
    data.groupedSections && data.groupedSections.length > 0
      ? renderGroupedRowsTable(data.groupedSections, gridBorder, lightBlueGridBg, Boolean(data.compactMode), true, hideGstDetails)
      : data.items.map((item) => {
    const rateFormatted = formatRateInt(item.ratePaise);
    const qtyFormatted = String(item.quantity).padStart(2, "0");
    const amountParts = formatPaiseParts(item.amountPaise);
    return `
      <tr>
        <td style="padding: 4px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; vertical-align: top;">
          <div style="font-weight: 700; color: #0f172a; font-size: 9.5px; line-height: 1.25;">${item.description}</div>
          ${item.subtitle ? `<div style="color: #475569; font-size: 8px; line-height: 1.2; margin-top: 1px;">${item.subtitle}</div>` : ""}
        </td>
        <td style="padding: 4px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; vertical-align: middle; font-size: 9.5px; font-weight: 600; white-space: nowrap;">
          ${rateFormatted}
        </td>
        <td style="padding: 4px 5px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: center; vertical-align: middle; font-size: 9.5px; font-weight: 600;">
          ${qtyFormatted}
        </td>
        <td style="padding: 4px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; vertical-align: middle; font-size: 9.5px; font-weight: 600; white-space: nowrap;">
          ${amountParts.rs}
        </td>
        <td style="padding: 4px 5px; border-bottom: 1px solid ${gridBorder}; text-align: center; vertical-align: middle; font-size: 9.5px; font-weight: 600;">
          ${amountParts.p}
        </td>
      </tr>
    `;
  }).join("");

  const isCompositionOrUnregistered = data.documentType === "bill_of_supply";
  const taxRowsHtml = isCompositionOrUnregistered || hideGstDetails
    ? ""
    : (data.taxBreakdown || []).map(tb => {
        const cgstParts = formatPaiseParts(tb.cgstPaise);
        const sgstParts = formatPaiseParts(tb.sgstPaise);
        return `
          <tr>
            <td colspan="3" style="padding: 3px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 9px; font-weight: 600;">
              CGST @ ${tb.cgstPercent}%
            </td>
            <td style="padding: 3px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 9px; font-weight: 600;">
              ${cgstParts.rs}
            </td>
            <td style="padding: 3px 5px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 9px; font-weight: 600;">
              ${cgstParts.p}
            </td>
          </tr>
          <tr>
            <td colspan="3" style="padding: 3px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 9px; font-weight: 600;">
              SGST @ ${tb.sgstPercent}%
            </td>
            <td style="padding: 3px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 9px; font-weight: 600;">
              ${sgstParts.rs}
            </td>
            <td style="padding: 3px 5px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 9px; font-weight: 600;">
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
  <title>${data.invoiceNumber} - ${docTitle} (A5)</title>
  <style>
    @page {
      size: A5 portrait;
      margin: 6mm 8mm 6mm 8mm;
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
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      font-size: 9px;
      line-height: 1.3;
      position: relative;
    }
    .serif-title {
      font-family: "Georgia", "Times New Roman", Times, serif;
    }
    .watermark {
      position: absolute;
      top: 35%;
      left: 10%;
      width: 80%;
      text-align: center;
      transform: rotate(-30deg);
      font-size: 40px;
      font-weight: 800;
      letter-spacing: 0.12em;
      color: rgba(220, 38, 38, 0.14);
      border: 4px dashed rgba(220, 38, 38, 0.22);
      padding: 12px 18px;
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

  <div style="width: 100%; max-width: 520px; margin: 0 auto; background: #ffffff;">
    
    <!-- HEADER -->
    <div style="display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 6px;">
      <div style="flex: 1; padding-right: 10px;">
        <div style="color: #0e4a7b; font-size: 11px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase;">
          ${docTitle}
        </div>
        <div style="width: 36px; height: 2px; background: ${orangeAccent}; margin-top: 2px; margin-bottom: 4px;"></div>
        <h1 class="serif-title" style="color: ${navyHeading}; font-size: 18px; font-weight: 700; line-height: 1.15; margin-bottom: 4px;">
          ${data.hotel.name}
        </h1>
        <div style="color: #334155; font-size: 8.5px; line-height: 1.3;">
          ${data.hotel.address ? `<div>${data.hotel.address}</div>` : ""}
          ${data.hotel.phones ? `<div>Ph. No.: ${data.hotel.phones}</div>` : ""}
          ${data.hotel.email ? `<div>E-mail: ${data.hotel.email}</div>` : ""}
        </div>
      </div>
      <div style="width: 60px; height: 60px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
        <img 
          src="${data.hotel.logoUrl || '/coastal-view-logo.png'}" 
          alt="${data.hotel.name}" 
          style="width: 56px; height: 56px; object-fit: contain; border-radius: 50%;"
          onerror="this.style.display='none'"
        />
      </div>
    </div>

    <div style="width: 100%; height: 2px; background: ${navyHeading}; margin-bottom: 8px;"></div>

    <!-- 2-COLUMN INFO GRID (A5 COMPACT) -->
    <table style="border: 1px solid ${gridBorder}; margin-bottom: 8px; font-size: 8.5px;">
      <tbody>
        <tr>
          <td style="width: 25%; background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 3px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">
            ${t("customer_name")}
          </td>
          <td style="width: 75%; font-weight: 700; padding: 3px 6px; border-bottom: 1px solid ${gridBorder}; text-transform: uppercase;">
            ${billCustomerName || "—"}
          </td>
        </tr>
        <tr>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 3px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">
            ${t("invoice_date")} / Mobile
          </td>
          <td style="font-weight: 600; padding: 3px 6px; border-bottom: 1px solid ${gridBorder};">
            ${data.invoiceDate} ${data.customer.mobile ? `| Mob: ${data.customer.mobile}` : ""}
          </td>
        </tr>
        <tr>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 3px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder};">
            Stay Dates
          </td>
          <td style="font-weight: 600; padding: 3px 6px; border-bottom: 1px solid ${gridBorder};">
            ${data.stay
              ? data.stay.stayType === "hourly" && data.stay.checkInTime && data.stay.checkOutTime
                ? `${data.stay.checkInDate} (${data.stay.checkInTime} to ${data.stay.checkOutTime}${data.stay.hoursBooked ? `, ${data.stay.hoursBooked}h` : ""}, ${data.stay.paxCount} Pax)`
                : `${data.stay.checkInDate} to ${data.stay.checkOutDate} (${data.stay.nights}N, ${data.stay.paxCount} Pax)`
              : "—"}
          </td>
        </tr>
        <tr>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 3px 6px; border-right: 1px solid ${gridBorder}; ${!hideGstDetails && data.customer.gstin ? `border-bottom: 1px solid ${gridBorder};` : ""}">
            ${!hideGstDetails && data.hotel.gstin ? `${t("total_rooms")} / GSTIN` : t("total_rooms")}
          </td>
          <td style="font-weight: 600; padding: 3px 6px; ${!hideGstDetails && data.customer.gstin ? `border-bottom: 1px solid ${gridBorder};` : ""}">
            ${data.stay?.roomsBreakdown || "—"}${!hideGstDetails && data.hotel.gstin ? ` | GSTIN: <strong>${data.hotel.gstin}</strong>` : ""}
          </td>
        </tr>
        ${!hideGstDetails && data.customer.gstin ? `
        <tr>
          <td style="background: ${lightBlueGridBg}; color: ${navyHeading}; font-weight: 700; padding: 3px 6px; border-right: 1px solid ${gridBorder};">
            ${t("customer_gstin")}
          </td>
          <td style="font-weight: 700; padding: 3px 6px;">
            ${data.customer.gstin}
          </td>
        </tr>
        ` : ""}
      </tbody>
    </table>

    <!-- TABLE -->
    <table style="border: 1px solid ${brandColor}; margin-bottom: 0;">
      <thead>
        <tr style="background: ${brandColor}; color: #ffffff;">
          <th style="padding: 5px 6px; border-right: 1px solid #ffffff; text-align: left; font-size: 8.5px; font-weight: 700; width: 50%;">
            ${t("description")}
          </th>
          <th style="padding: 5px 6px; border-right: 1px solid #ffffff; text-align: right; font-size: 8.5px; font-weight: 700; width: 14%;">
            ${t("rate_rs")}
          </th>
          <th style="padding: 5px 4px; border-right: 1px solid #ffffff; text-align: center; font-size: 8.5px; font-weight: 700; width: 9%;">
            ${t("qty")}
          </th>
          <th style="padding: 5px 6px; border-right: 1px solid #ffffff; text-align: right; font-size: 8.5px; font-weight: 700; width: 18%;">
            ${t("amount_rs")}
          </th>
          <th style="padding: 5px 4px; text-align: center; font-size: 8.5px; font-weight: 700; width: 9%;">
            ${t("paise")}
          </th>
        </tr>
      </thead>
      <tbody>
        ${itemRowsHtml}

        <!-- SUB-TOTAL -->
        <tr>
          <td colspan="3" style="padding: 4px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: left; font-size: 9px; font-weight: 700;">
            ${t("sub_total")}
          </td>
          <td style="padding: 4px 6px; border-right: 1px solid ${gridBorder}; border-bottom: 1px solid ${gridBorder}; text-align: right; font-size: 9px; font-weight: 700;">
            ${subtotalParts.rs}
          </td>
          <td style="padding: 4px 5px; border-bottom: 1px solid ${gridBorder}; text-align: center; font-size: 9px; font-weight: 700;">
            ${subtotalParts.p}
          </td>
        </tr>

        ${taxRowsHtml}

        ${data.groupedSections && data.groupedSections.length > 0 ? `
        <tr>
          <td colspan="5" style="padding: 3px 6px; border-bottom: 1px solid ${gridBorder};">
            ${renderGroupedExtrasNotice(data)}
          </td>
        </tr>
        ` : ""}

        <!-- TOTAL RECEIPT -->
        <tr style="background: ${lightBlueTotalBg}; color: ${navyHeading}; font-weight: 700;">
          <td colspan="3" style="padding: 6px 6px; border-right: 1px solid ${brandColor}; text-align: right; font-size: 9.5px;">
            ${totalReceiptLabel}
          </td>
          <td style="padding: 6px 6px; border-right: 1px solid ${brandColor}; text-align: right; font-size: 9.5px; white-space: nowrap;">
            ${totalParts.rs}
          </td>
          <td style="padding: 6px 5px; text-align: center; font-size: 9.5px;">
            ${totalParts.p}
          </td>
        </tr>
      </tbody>
    </table>

    <!-- IN WORDS -->
    <div style="border: 1px solid ${gridBorder}; border-left: 3px solid ${brandColor}; margin-top: 8px; margin-bottom: ${hasSplitPaymentAmounts(data.splitPayment) ? "6px" : "14px"}; padding: 5px 8px; background: #f8fafc; font-size: 8.5px;">
      <span style="font-weight: 700; color: ${navyHeading};">${t("words_prefix")}</span>
      <span style="font-weight: 600; margin-left: 3px;">${totalInWords}</span>
    </div>

    ${hasSplitPaymentAmounts(data.splitPayment) ? `
    <div style="border: 1px solid ${gridBorder}; border-left: 3px solid #047857; margin-bottom: 10px; padding: 4px 8px; background: #ecfdf5; font-size: 8.5px; color: #064e3b;">
      <span style="font-weight: 700;">Payment Mode:</span>
      <span style="font-weight: 700; margin-left: 3px;">${formatPaymentModeDisplay(data.paymentMode, data.splitPayment)}</span>
    </div>
    ` : ""}

    <!-- SIGNATURES -->
    <div style="display: flex; justify-content: space-between; align-items: flex-start; padding-top: 14px; margin-bottom: 8px;">
      <div style="text-align: center; width: 30%;">
        <div style="border-top: 1px solid #0f172a; padding-top: 3px; font-weight: 700; font-size: 8.5px;">
          ${data.signatureLabels?.customer || t("customer_sign")}
        </div>
      </div>
      <div style="text-align: center; width: 30%;">
        <div style="border-top: 1px solid #0f172a; padding-top: 3px; font-weight: 700; font-size: 8.5px;">
          ${data.signatureLabels?.manager || t("manager_sign")}
        </div>
      </div>
      <div style="text-align: center; width: 30%;">
        <div style="border-top: 1px solid #0f172a; padding-top: 3px; font-weight: 700; font-size: 8.5px;">
          ${data.signatureLabels?.billSection || t("bill_section")}
        </div>
      </div>
    </div>

    <!-- CHECKOUT TIME -->
    <div style="border-top: 1px dashed #94a3b8; padding-top: 6px; margin-bottom: 12px; text-align: center;">
      <span style="font-weight: 800; color: #004767; font-size: 10px;">
        ${t("checkout_time_prefix")} ${checkoutTime}
      </span>
    </div>

    <!-- FOOTER -->
    <div style="border-top: 1px solid #cbd5e1; padding-top: 4px; display: flex; justify-content: space-between; font-size: 8px; color: #64748b;">
      <div>${data.hotel.name} — ${docTitle}</div>
      <div>Page 1 of 1</div>
    </div>

  </div>
</body>
</html>
  `;
}
