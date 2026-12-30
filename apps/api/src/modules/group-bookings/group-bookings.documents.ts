import PDFDocument from "pdfkit";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";
import { mapInvoiceRecordToPrintData } from "../printing/invoice-mapper.js";
import { getHtmlForFormat } from "../printing/printing.router.js";
import { generateInvoicePdfFromData, generatePdfFromHtml } from "../printing/pdf-generator.service.js";
import { isWithoutGstMode, PrintFormat, convertPaiseToWords } from "@coastal-view/shared";
import { getGroupBookingDetail } from "./group-bookings.service.js";

function fmtRs(paise: number): string {
  return `Rs. ${(Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export async function generateGroupInvoicePdf(
  groupId: string,
  options: { invoiceId?: string; format?: PrintFormat; isDuplicate?: boolean } = {}
): Promise<{ buffer: Buffer; filename: string }> {
  const detail = getGroupBookingDetail(groupId);
  const invoice = options.invoiceId
    ? db.findInvoiceById(options.invoiceId)
    : detail.invoices[detail.invoices.length - 1];
  if (!invoice) {
    throw new Error("No GST invoice has been issued for this group yet.");
  }
  const format = options.format || "a4";
  const isDuplicate = options.isDuplicate ?? ((invoice.reprint_count || 0) > 0);
  const printData = mapInvoiceRecordToPrintData(invoice, { format, language: "en", isDuplicate });
  const html = getHtmlForFormat(printData, format);
  const buffer = await generateInvoicePdfFromData(printData, html, format);
  if (isDuplicate && invoice.id) {
    db.updateInvoice(invoice.id, { reprint_count: (invoice.reprint_count || 0) + 1 });
  }
  const cleanNum = invoice.invoice_number.replace(/[^a-zA-Z0-9-_]/g, "_");
  return { buffer, filename: `${cleanNum}_${format}.pdf` };
}

function escHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildLuxuryGroupDocumentHtml(
  detail: ReturnType<typeof getGroupBookingDetail>,
  docType: "quotation" | "confirmation_voucher" | "advance_receipt" | "grc_sheet",
  format: PrintFormat
): string {
  const { group, leadGuest, company, rooms, guests, pricing, paymentSchedule } = detail as any;
  const hotelName = db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's");
  const tagline = db.getSettingValue("property_tagline", "Coastal Hospitality, Effortless Operations");
  const hotelAddress = db.getSettingValue("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455");
  const hotelPhones = db.getSettingValue("contact_phone", "78120 27551, +91 96205 36361");
  const hotelEmail = db.getSettingValue("contact_email", "coastalviewbyanis@gmail.com");
  const hotelGstin = db.getSettingValue("gstin", "19BDJPD6308M1Z9");
  const checkoutTime = db.getSettingValue("checkout_time", "9:30 A.M.");
  const brandColor = db.getSettingValue("invoice_brand_color", "#14307a");
  const hideGst = isWithoutGstMode(group?.gst_rate_mode, group?.gst_override_percent);

  const activeRooms = (rooms || []).filter((r: any) => r.status !== "cancelled");
  const isA5 = format === "a5";
  const fontSz = isA5 ? "9.5px" : "11px";
  const pad = isA5 ? "14px 16px" : "24px 28px";

  const titleMap: Record<string, string> = {
    quotation: "PROFORMA / QUOTATION",
    confirmation_voucher: "BOOKING CONFIRMATION VOUCHER",
    advance_receipt: "ADVANCE PAYMENT RECEIPT",
    grc_sheet: "GROUP GUEST REGISTRATION CARD (GRC)"
  };
  const badgeColorMap: Record<string, string> = {
    quotation: "#b45309",
    confirmation_voucher: "#047857",
    advance_receipt: "#1d4ed8",
    grc_sheet: "#14307a"
  };

  const roomsRowsHtml = activeRooms
    .map(
      (r: any, idx: number) => `
      <tr style="${idx % 2 === 1 ? "background:#faf8f4;" : ""}">
        <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;font-weight:700;">Room ${escHtml(r.room_number)}</td>
        <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;">${escHtml(r.room_type_name)}</td>
        <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;text-align:center;">${escHtml(db.formatDateDMY(r.check_in_at))} → ${escHtml(db.formatDateDMY(r.check_out_at))}</td>
        <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;text-align:center;">${r.nights || 1}N · ${r.adults_count || 2}A${r.children_count ? `/${r.children_count}C` : ""}</td>
        <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;text-align:right;font-family:monospace;">${escHtml(fmtRs(r.applied_rate_paise || 0))}</td>
        <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;text-align:right;font-weight:700;font-family:monospace;">${escHtml(fmtRs((r.applied_rate_paise || 0) * (r.nights || 1)))}</td>
      </tr>`
    )
    .join("");

  const paidEntries = (paymentSchedule || []).filter((p: any) => p.status === "paid" || p.paid_paise > 0);
  const paymentRowsHtml =
    paidEntries.length > 0
      ? paidEntries
          .map(
            (p: any, idx: number) => `
          <tr style="${idx % 2 === 1 ? "background:#faf8f4;" : ""}">
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;">${escHtml(p.paid_at ? db.formatDateDMY(p.paid_at) : db.formatDateDMY(new Date().toISOString()))}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;font-weight:700;">${escHtml(p.title || "Advance Payment")}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;text-transform:uppercase;">${escHtml(p.payment_mode || "CASH/UPI")}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;font-family:monospace;">${escHtml(p.reference_no || "—")}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;text-align:right;font-weight:700;font-family:monospace;">${escHtml(fmtRs(p.paid_paise || p.amount_paise || 0))}</td>
          </tr>`
          )
          .join("")
      : `<tr><td colspan="5" style="padding:10px;text-align:center;color:#64748b;">Advance recorded on group ledger: <strong>${escHtml(fmtRs(pricing.advancePaidPaise || 0))}</strong></td></tr>`;

  const grcGuestRowsHtml =
    (guests || []).length > 0
      ? (guests || [])
          .map(
            (g: any, idx: number) => `
          <tr style="${idx % 2 === 1 ? "background:#faf8f4;" : ""}">
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;text-align:center;">${idx + 1}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;font-weight:700;">${escHtml(g.full_name)}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;">${escHtml(g.guest_category || "Adult")}${g.age ? ` (${g.age}y)` : ""}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;text-align:center;font-weight:700;">${escHtml(g.room_number || "Unassigned")}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;">${escHtml(g.id_type || "Pending")} · ${escHtml(g.id_number_masked || "—")}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;text-align:center;text-transform:uppercase;font-size:9.5px;font-weight:700;">${escHtml(g.id_verification_status || "pending")}</td>
            <td style="padding:7px 8px;border-bottom:1px solid #e2dccf;min-width:90px;"></td>
          </tr>`
          )
          .join("")
      : `<tr><td colspan="7" style="padding:12px;text-align:center;color:#64748b;">No individual guest members added yet. Lead Guest: <strong>${escHtml(leadGuest?.fullName || "Guest")}</strong> (${escHtml(leadGuest?.mobile || "")})</td></tr>`;

  let bodySectionHtml = "";
  if (docType === "grc_sheet") {
    bodySectionHtml = `
      <div style="margin-bottom:12px;">
        <div style="font-size:11px;font-weight:800;color:${brandColor};text-transform:uppercase;margin-bottom:6px;">Rooming List & Guest Registration</div>
        <table style="width:100%;border-collapse:collapse;font-size:${fontSz};border:1px solid #cbd5e1;">
          <thead>
            <tr style="background:${brandColor};color:#fff;">
              <th style="padding:7px 6px;text-align:center;">#</th>
              <th style="padding:7px 8px;text-align:left;">Guest Name</th>
              <th style="padding:7px 8px;text-align:left;">Category / Age</th>
              <th style="padding:7px 8px;text-align:center;">Room</th>
              <th style="padding:7px 8px;text-align:left;">ID Type & Number</th>
              <th style="padding:7px 8px;text-align:center;">ID Status</th>
              <th style="padding:7px 8px;text-align:center;">Guest Sign</th>
            </tr>
          </thead>
          <tbody>${grcGuestRowsHtml}</tbody>
        </table>
      </div>
      <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px;font-size:10px;color:#334155;">
        <strong>Guest Declaration:</strong> We confirm that the above rooming list and government ID details are accurate and agree to abide by the hotel check-out policy (${escHtml(checkoutTime)}) and house rules.
      </div>
    `;
  } else if (docType === "advance_receipt") {
    bodySectionHtml = `
      <div style="margin-bottom:14px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:12px;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-size:10px;font-weight:800;color:#1e40af;text-transform:uppercase;">Total Advance Received</div>
          <div style="font-size:20px;font-weight:800;color:${brandColor};margin-top:2px;">${escHtml(fmtRs(pricing.advancePaidPaise || 0))}</div>
          <div style="font-size:10px;color:#334155;margin-top:2px;"><strong>In Words:</strong> ${escHtml(convertPaiseToWords(pricing.advancePaidPaise || 0))}</div>
        </div>
        <div style="text-align:right;font-size:10.5px;">
          <div>Estimated Total: <strong>${escHtml(fmtRs(pricing.grandTotalPaise || 0))}</strong></div>
          <div style="margin-top:3px;color:#b45309;font-weight:800;">Balance Due: ${escHtml(fmtRs(pricing.balanceDuePaise || 0))}</div>
        </div>
      </div>
      <div style="font-size:11px;font-weight:800;color:${brandColor};text-transform:uppercase;margin-bottom:6px;">Payment Transactions</div>
      <table style="width:100%;border-collapse:collapse;font-size:${fontSz};border:1px solid #cbd5e1;margin-bottom:14px;">
        <thead>
          <tr style="background:${brandColor};color:#fff;">
            <th style="padding:7px 8px;text-align:left;">Date</th>
            <th style="padding:7px 8px;text-align:left;">Particulars</th>
            <th style="padding:7px 8px;text-align:left;">Mode</th>
            <th style="padding:7px 8px;text-align:left;">Reference</th>
            <th style="padding:7px 8px;text-align:right;">Amount</th>
          </tr>
        </thead>
        <tbody>${paymentRowsHtml}</tbody>
      </table>
    `;
  } else {
    // quotation or confirmation_voucher
    bodySectionHtml = `
      <div style="font-size:11px;font-weight:800;color:${brandColor};text-transform:uppercase;margin-bottom:6px;">Room Block & Rate Breakdown</div>
      <table style="width:100%;border-collapse:collapse;font-size:${fontSz};border:1px solid #cbd5e1;margin-bottom:14px;">
        <thead>
          <tr style="background:${brandColor};color:#fff;">
            <th style="padding:7px 8px;text-align:left;">Room</th>
            <th style="padding:7px 8px;text-align:left;">Category</th>
            <th style="padding:7px 8px;text-align:center;">Stay Dates</th>
            <th style="padding:7px 8px;text-align:center;">Nights / Pax</th>
            <th style="padding:7px 8px;text-align:right;">Rate / Night</th>
            <th style="padding:7px 8px;text-align:right;">Amount</th>
          </tr>
        </thead>
        <tbody>${roomsRowsHtml}</tbody>
      </table>

      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;">
        <div style="flex:1;background:#f8fafc;border:1px solid #cbd5e1;border-radius:8px;padding:10px;font-size:10px;color:#334155;">
          <div style="font-weight:800;color:${brandColor};margin-bottom:4px;">Important Information</div>
          <div>• Standard Check-Out Time: <strong>${escHtml(checkoutTime)}</strong></div>
          <div style="margin-top:2px;">• Valid Government Photo ID required for all adult guests at check-in.</div>
          ${group.notes ? `<div style="margin-top:4px;">• <strong>Notes:</strong> ${escHtml(group.notes)}</div>` : ""}
          <div style="margin-top:6px;font-weight:700;color:#0f172a;">Amount in Words: ${escHtml(convertPaiseToWords(pricing.grandTotalPaise || 0))}</div>
        </div>

        <div style="width:265px;border:1px solid #e2dccf;border-radius:10px;padding:10px 12px;background:#faf7f2;font-size:${fontSz};">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Room Charges</span><strong>${escHtml(fmtRs(pricing.roomRevenuePaise || 0))}</strong></div>
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>Extras & Meals</span><strong>${escHtml(fmtRs(pricing.extrasRevenuePaise || 0))}</strong></div>
          ${pricing.discountPaise > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px;color:#059669;"><span>Group Discount</span><strong>-${escHtml(fmtRs(pricing.discountPaise))}</strong></div>` : ""}
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;border-top:1px dashed #cbd5e1;padding-top:4px;"><span>${hideGst ? "Sub-total" : "Taxable Value"}</span><strong>${escHtml(fmtRs(pricing.taxableValuePaise || 0))}</strong></div>
          ${
            hideGst
              ? ""
              : pricing.isInterState
              ? `<div style="display:flex;justify-content:space-between;margin-bottom:4px;"><span>IGST</span><span>${escHtml(fmtRs(pricing.igstPaise || 0))}</span></div>`
              : `<div style="display:flex;justify-content:space-between;margin-bottom:3px;"><span>CGST</span><span>${escHtml(fmtRs(pricing.cgstPaise || 0))}</span></div>
                 <div style="display:flex;justify-content:space-between;margin-bottom:5px;"><span>SGST</span><span>${escHtml(fmtRs(pricing.sgstPaise || 0))}</span></div>`
          }
          <div style="display:flex;justify-content:space-between;font-size:13px;font-weight:800;color:${brandColor};border-top:2px solid #cbd5e1;padding-top:5px;">
            <span>Grand Total</span>
            <span>${escHtml(fmtRs(pricing.grandTotalPaise || 0))}</span>
          </div>
          <div style="display:flex;justify-content:space-between;color:#059669;margin-top:4px;"><span>Advance Paid</span><strong>${escHtml(fmtRs(pricing.advancePaidPaise || 0))}</strong></div>
          <div style="display:flex;justify-content:space-between;color:#b45309;font-weight:800;margin-top:2px;"><span>Balance Due</span><span>${escHtml(fmtRs(pricing.balanceDuePaise || 0))}</span></div>
        </div>
      </div>
    `;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <title>${escHtml(group.group_code)} - ${escHtml(titleMap[docType])}</title>
  <style>
    @page { size: ${isA5 ? "A5" : "A4"} portrait; margin: ${isA5 ? "8mm" : "12mm"}; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; background: #fff; font-size: ${fontSz}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .wrap { padding: ${pad}; border: 1px solid #e2dccf; border-top: 6px solid ${brandColor}; max-width: 780px; margin: 0 auto; }
  </style>
</head>
<body>
  <div class="wrap">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #e2dccf;padding-bottom:12px;margin-bottom:14px;gap:14px;">
      <div>
        <div style="font-size:${isA5 ? "15px" : "19px"};font-weight:800;color:${brandColor};">${escHtml(hotelName)}</div>
        <div style="font-size:10px;color:#64748b;font-style:italic;margin-top:2px;">${escHtml(tagline)}</div>
        <div style="font-size:10px;color:#475569;margin-top:4px;">${escHtml(hotelAddress)}</div>
        <div style="font-size:10px;color:#475569;">Ph: ${escHtml(hotelPhones)} · Email: ${escHtml(hotelEmail)}</div>
        ${!hideGst && hotelGstin ? `<div style="font-size:10px;font-weight:700;color:#0f172a;margin-top:2px;">GSTIN: ${escHtml(hotelGstin)}</div>` : ""}
      </div>
      <div style="text-align:right;min-width:190px;">
        <div style="display:inline-block;background:${badgeColorMap[docType]};color:#fff;padding:5px 10px;border-radius:6px;font-size:10.5px;font-weight:800;letter-spacing:0.6px;">
          ${escHtml(titleMap[docType])}
        </div>
        ${docType === "quotation" ? `<div style="color:#dc2626;font-size:9px;font-weight:800;margin-top:4px;">NOT A TAX INVOICE</div>` : ""}
        <div style="margin-top:6px;font-size:12px;font-weight:800;">${escHtml(group.group_code)}</div>
        <div style="font-size:10px;color:#475569;">Status: <strong style="text-transform:uppercase;">${escHtml(String(group.status).replace(/_/g, " "))}</strong></div>
        <div style="font-size:10px;color:#475569;">Issued: ${escHtml(db.formatDateDMY(new Date().toISOString()))}</div>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px;">
      <div style="background:#faf7f2;border:1px solid #e2dccf;border-radius:8px;padding:10px;">
        <div style="font-size:9.5px;font-weight:800;text-transform:uppercase;color:${brandColor};margin-bottom:4px;">Lead Guest / Billing</div>
        <div style="font-weight:800;font-size:12px;">${escHtml(company?.name || leadGuest?.fullName || "Guest")}</div>
        ${!hideGst && company?.gstin ? `<div style="font-size:10px;font-weight:700;">GSTIN: ${escHtml(company.gstin)}</div>` : ""}
        ${company ? `<div style="font-size:10.5px;">Lead: ${escHtml(leadGuest?.fullName || "—")}</div>` : ""}
        <div style="font-size:10.5px;color:#475569;">Mobile: ${escHtml(leadGuest?.mobile || "—")}</div>
        ${leadGuest?.email ? `<div style="font-size:10.5px;color:#475569;">Email: ${escHtml(leadGuest.email)}</div>` : ""}
      </div>
      <div style="background:#faf7f2;border:1px solid #e2dccf;border-radius:8px;padding:10px;">
        <div style="font-size:9.5px;font-weight:800;text-transform:uppercase;color:${brandColor};margin-bottom:4px;">Group Stay Summary</div>
        <div style="font-size:10.5px;"><strong>Group Name:</strong> ${escHtml(group.group_name || group.group_code)}</div>
        <div style="font-size:10.5px;margin-top:2px;"><strong>Check-In:</strong> ${escHtml(db.formatDateDMY(group.check_in_at))} &nbsp;→&nbsp; <strong>Check-Out:</strong> ${escHtml(db.formatDateDMY(group.check_out_at))}</div>
        <div style="font-size:10.5px;margin-top:2px;"><strong>Rooms:</strong> ${activeRooms.length} · <strong>Purpose:</strong> ${escHtml(group.purpose || "Group")}</div>
        ${group.po_number ? `<div style="font-size:10.5px;margin-top:2px;"><strong>PO No:</strong> ${escHtml(group.po_number)}</div>` : ""}
      </div>
    </div>

    ${bodySectionHtml}

    <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:24px;padding-top:10px;border-top:1px solid #e2dccf;font-size:10px;color:#475569;">
      <div>Lead Guest Signature: ___________________________</div>
      <div style="text-align:right;">Authorised Signatory (${escHtml(hotelName)})</div>
    </div>
  </div>
</body>
</html>`;
}

export async function generateGroupQuotationOrVoucherPdf(
  groupId: string,
  docType: "quotation" | "confirmation_voucher" | "advance_receipt" | "grc_sheet",
  format: PrintFormat = "a4"
): Promise<{ buffer: Buffer; filename: string }> {
  const detail = getGroupBookingDetail(groupId);
  const { group, leadGuest, company, rooms, guests, pricing, paymentSchedule } = detail as any;

  try {
    const html = buildLuxuryGroupDocumentHtml(detail, docType, format);
    const pdfOpts =
      format === "80mm"
        ? { width: "80mm", height: "297mm", throwOnFallback: true }
        : format === "a5"
        ? { format: "A5" as const, throwOnFallback: true }
        : { format: "A4" as const, throwOnFallback: true };
    const buffer = await generatePdfFromHtml(html, pdfOpts);
    return {
      buffer,
      filename: `${group.group_code}_${docType}_${format}.pdf`
    };
  } catch (htmlErr) {
    console.warn("[GroupDocuments] Chromium HTML-to-PDF failed, using luxury PDFKit layout:", (htmlErr as Error)?.message);
  }

  const hotelName = db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's");
  const tagline = db.getSettingValue("property_tagline", "Coastal Hospitality, Effortless Operations");
  const hotelAddress = db.getSettingValue("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455");
  const hotelPhones = db.getSettingValue("contact_phone", "78120 27551, +91 96205 36361");
  const hotelEmail = db.getSettingValue("contact_email", "coastalviewbyanis@gmail.com");
  const hotelGstin = db.getSettingValue("gstin", "19BDJPD6308M1Z9");
  const checkoutTime = db.getSettingValue("checkout_time", "9:30 A.M.");
  const hideGst = isWithoutGstMode(group?.gst_rate_mode, group?.gst_override_percent);
  const navy = db.getSettingValue("invoice_brand_color", "#14307a");
  const gold = "#d97706";
  const borderClr = "#cbd5e1";
  const lightBg = "#f8fafc";

  return new Promise((resolve, reject) => {
    const is80mm = format === "80mm";
    const isA5 = format === "a5";
    const pageSize: [number, number] | "A4" | "A5" = is80mm ? [226.77, 680] : isA5 ? "A5" : "A4";
    const margin = is80mm ? 10 : isA5 ? 20 : 28;

    const doc = new PDFDocument({ size: pageSize, margin, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () =>
      resolve({
        buffer: Buffer.concat(chunks),
        filename: `${group.group_code}_${docType}_${format}.pdf`
      })
    );
    doc.on("error", reject);

    const pageW = doc.page.width - margin * 2;
    const titleMap: Record<string, string> = {
      quotation: "PROFORMA / QUOTATION",
      confirmation_voucher: "CONFIRMATION VOUCHER",
      advance_receipt: "ADVANCE RECEIPT",
      grc_sheet: "GROUP GRC SHEET"
    };
    const badgeColorMap: Record<string, string> = {
      quotation: "#b45309",
      confirmation_voucher: "#047857",
      advance_receipt: "#1d4ed8",
      grc_sheet: "#0f245c"
    };

    // Subtle outer border
    if (!is80mm) {
      doc.rect(margin - 6, margin - 6, pageW + 12, doc.page.height - (margin - 6) * 2).stroke("#e2e8f0");
    }

    // 1. Luxury Navy Header + Gold Accent Bar
    const headerH = is80mm ? 54 : isA5 ? 64 : 72;
    doc.rect(margin, margin, pageW, headerH).fill(navy);
    doc.rect(margin, margin + headerH, pageW, 2.5).fill(gold);

    const leftHdrW = is80mm ? pageW - 20 : pageW - (isA5 ? 142 : 175);
    doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(is80mm ? 9.5 : isA5 ? 12 : 14);
    doc.text(hotelName.toUpperCase(), margin + 10, margin + 9, { width: leftHdrW });

    doc.font("Helvetica").fontSize(is80mm ? 6.5 : isA5 ? 7 : 8).fillColor("#e2e8f0");
    const contactLine = [hotelAddress, hotelPhones ? `Ph: ${hotelPhones}` : "", hotelEmail || ""].filter(Boolean).join(" · ");
    doc.text(contactLine, margin + 10, margin + (is80mm ? 22 : isA5 ? 26 : 29), { width: leftHdrW });
    doc.fillColor("#fde68a").font("Helvetica-Bold").fontSize(is80mm ? 6.5 : 8).text(
      !hideGst && hotelGstin ? `GSTIN: ${hotelGstin}  ·  ${tagline}` : tagline,
      margin + 10,
      margin + (is80mm ? 40 : isA5 ? 48 : 53),
      { width: leftHdrW }
    );

    if (!is80mm) {
      const badgeW = isA5 ? 130 : 160;
      const badgeX = margin + pageW - badgeW - 8;
      doc.roundedRect(badgeX, margin + 8, badgeW, headerH - 16, 4).fill(badgeColorMap[docType] || "#0f245c");
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(isA5 ? 8.5 : 9.5).text(
        titleMap[docType],
        badgeX + 6,
        margin + 14,
        { width: badgeW - 12, align: "center" }
      );
      doc.font("Helvetica").fontSize(isA5 ? 7.5 : 8.5).fillColor("#e2e8f0").text(
        group.group_code,
        badgeX + 6,
        margin + (isA5 ? 28 : 30),
        { width: badgeW - 12, align: "center" }
      );
      doc.font("Helvetica-Bold").fontSize(7).fillColor("#fde68a").text(
        docType === "quotation" ? "NOT A TAX INVOICE" : `STATUS: ${String(group.status || "CONFIRMED").toUpperCase()}`,
        badgeX + 6,
        margin + (isA5 ? 41 : 44),
        { width: badgeW - 12, align: "center" }
      );
    }

    let y = margin + headerH + 12;

    // 2. Two-Column Guest & Group Stay Box
    const activeRooms = (rooms || []).filter((r: any) => r.status !== "cancelled");
    const infoH = isA5 ? 64 : 74;
    doc.rect(margin, y, pageW, infoH).fillAndStroke(lightBg, borderClr);
    const colMid = margin + pageW / 2;
    doc.moveTo(colMid, y).lineTo(colMid, y + infoH).stroke(borderClr);

    const colW = pageW / 2 - 16;
    doc.fillColor(navy).font("Helvetica-Bold").fontSize(isA5 ? 7 : 7.5);
    doc.text("LEAD GUEST / BILLING", margin + 9, y + 6);
    doc.text("GROUP STAY SUMMARY", colMid + 9, y + 6);

    doc.fillColor("#0f172a").fontSize(isA5 ? 7.5 : 8.5);
    doc.font("Helvetica-Bold").text("Name: ", margin + 9, y + 19, { continued: true }).font("Helvetica").text(leadGuest?.fullName || "Lead Guest", { width: colW });
    doc.font("Helvetica-Bold").text("Mobile: ", margin + 9, y + 32, { continued: true }).font("Helvetica").text(leadGuest?.mobile || "—", { width: colW });
    if (company) {
      doc.font("Helvetica-Bold").text("Company: ", margin + 9, y + 45, { continued: true }).font("Helvetica").text(!hideGst && company.gstin ? `${company.name} (${company.gstin})` : company.name, { width: colW });
    } else {
      doc.font("Helvetica-Bold").text("Issued: ", margin + 9, y + 45, { continued: true }).font("Helvetica").text(db.formatDateDMY(new Date().toISOString()), { width: colW });
    }

    doc.font("Helvetica-Bold").text("Group: ", colMid + 9, y + 19, { continued: true }).font("Helvetica").text(group.group_name || group.group_code, { width: colW });
    doc.font("Helvetica-Bold").text("Check-In: ", colMid + 9, y + 32, { continued: true }).font("Helvetica").text(`${db.formatDateDMY(group.check_in_at)}  →  Out: ${db.formatDateDMY(group.check_out_at)}`, { width: colW });
    doc.font("Helvetica-Bold").text("Rooms: ", colMid + 9, y + 45, { continued: true }).font("Helvetica").text(`${activeRooms.length} Room(s)  ·  Purpose: ${group.purpose || "Stay"}`, { width: colW });

    y += infoH + 12;

    if (docType === "grc_sheet") {
      // Rooming List & Guest Registration Table
      const colWidths = [pageW * 0.06, pageW * 0.26, pageW * 0.13, pageW * 0.11, pageW * 0.20, pageW * 0.11, pageW * 0.13];
      const hdrH = 22;
      doc.rect(margin, y, pageW, hdrH).fill(navy);
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(isA5 ? 7 : 8);
      const headers = ["#", "GUEST NAME", "CATEGORY", "ROOM", "ID TYPE & NO.", "STATUS", "SIGN"];
      let cx = margin;
      headers.forEach((h, i) => {
        doc.text(h, cx + 4, y + 7, { width: colWidths[i] - 8, align: i === 0 || i === 3 || i === 5 ? "center" : "left" });
        cx += colWidths[i];
      });
      y += hdrH;

      const rowList = (guests || []).length > 0 ? guests : [{ full_name: leadGuest?.fullName || "Lead Guest", guest_category: "adult", room_number: activeRooms[0]?.room_number || "—", id_type: "", id_number_masked: "Pending", id_verification_status: "pending" }];
      doc.font("Helvetica").fontSize(isA5 ? 7 : 8);
      rowList.forEach((g: any, idx: number) => {
        const rh = 24;
        if (idx % 2 === 1) doc.rect(margin, y, pageW, rh).fill("#faf8f4");
        doc.rect(margin, y, pageW, rh).stroke("#e2e8f0");
        doc.fillColor("#0f172a");
        let rx = margin;
        const vals = [
          String(idx + 1),
          g.full_name || "Guest",
          `${g.guest_category || "adult"}${g.age ? ` (${g.age}y)` : ""}`,
          g.room_number ? `Room ${g.room_number}` : "—",
          `${g.id_type ? `${g.id_type}: ` : ""}${g.id_number_masked || "Pending"}`,
          String(g.id_verification_status || "pending").toUpperCase(),
          ""
        ];
        vals.forEach((v, i) => {
          doc.font(i === 1 ? "Helvetica-Bold" : "Helvetica").text(v, rx + 4, y + 7, {
            width: colWidths[i] - 8,
            align: i === 0 || i === 3 || i === 5 ? "center" : "left"
          });
          rx += colWidths[i];
        });
        y += rh;
      });

      y += 14;
      doc.rect(margin, y, pageW, 38).fillAndStroke("#faf8f4", borderClr);
      doc.fillColor("#334155").font("Helvetica").fontSize(isA5 ? 7 : 8).text(
        `Guest Declaration: We confirm that the above rooming list and government ID details are accurate and agree to abide by the hotel check-out policy (${checkoutTime}) and house rules.`,
        margin + 10,
        y + 8,
        { width: pageW - 20 }
      );
      y += 50;
    } else if (docType === "advance_receipt") {
      // Advance Payment Highlight Box
      const boxH = 54;
      doc.rect(margin, y, pageW, boxH).fillAndStroke("#eff6ff", "#bfdbfe");
      doc.fillColor("#1e3a8a").font("Helvetica-Bold").fontSize(isA5 ? 8.5 : 9.5).text("TOTAL ADVANCE RECEIVED", margin + 12, y + 10);
      doc.fontSize(isA5 ? 13 : 16).text(fmtRs(pricing.advancePaidPaise || 0), margin + 12, y + 24);
      doc.fillColor("#334155").font("Helvetica").fontSize(isA5 ? 7 : 8).text(
        `Estimated Total: ${fmtRs(pricing.grandTotalPaise || 0)}   |   Balance Due: ${fmtRs(pricing.balanceDuePaise || 0)}`,
        margin + pageW / 2,
        y + 14,
        { width: pageW / 2 - 12, align: "right" }
      );
      doc.text(`In Words: ${convertPaiseToWords(pricing.advancePaidPaise || 0)}`, margin + pageW / 2, y + 28, {
        width: pageW / 2 - 12,
        align: "right"
      });
      y += boxH + 14;

      // Payment Transactions Table
      const colWidths = [pageW * 0.16, pageW * 0.34, pageW * 0.14, pageW * 0.18, pageW * 0.18];
      const hdrH = 22;
      doc.rect(margin, y, pageW, hdrH).fill(navy);
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(isA5 ? 7 : 8);
      ["DATE", "PARTICULARS", "MODE", "REFERENCE", "AMOUNT"].forEach((h, i) => {
        const x = margin + colWidths.slice(0, i).reduce((a, b) => a + b, 0);
        doc.text(h, x + 5, y + 7, { width: colWidths[i] - 10, align: i === 4 ? "right" : "left" });
      });
      y += hdrH;

      const paidEntries = (paymentSchedule || []).filter((p: any) => p.status === "paid" || p.paid_paise > 0);
      doc.font("Helvetica").fontSize(isA5 ? 7.5 : 8.5);
      if (paidEntries.length === 0) {
        doc.rect(margin, y, pageW, 26).stroke("#e2e8f0");
        doc.fillColor("#475569").text(`Advance recorded on group ledger: ${fmtRs(pricing.advancePaidPaise || 0)}`, margin + 10, y + 8, {
          width: pageW - 20,
          align: "center"
        });
        y += 26;
      } else {
        paidEntries.forEach((p: any, idx: number) => {
          const rh = 22;
          if (idx % 2 === 1) doc.rect(margin, y, pageW, rh).fill("#faf8f4");
          doc.rect(margin, y, pageW, rh).stroke("#e2e8f0");
          doc.fillColor("#0f172a");
          const vals = [
            p.paid_at ? db.formatDateDMY(p.paid_at) : db.formatDateDMY(new Date().toISOString()),
            p.title || "Advance Payment",
            String(p.payment_mode || "CASH/UPI").toUpperCase(),
            p.reference_no || "—",
            fmtRs(p.paid_paise || p.amount_paise || 0)
          ];
          vals.forEach((v, i) => {
            const x = margin + colWidths.slice(0, i).reduce((a, b) => a + b, 0);
            doc.font(i === 1 || i === 4 ? "Helvetica-Bold" : "Helvetica").text(v, x + 5, y + 6, {
              width: colWidths[i] - 10,
              align: i === 4 ? "right" : "left"
            });
          });
          y += rh;
        });
      }
      y += 20;
    } else {
      // Quotation or Confirmation Voucher: Room Block Table
      const colWidths = [pageW * 0.14, pageW * 0.24, pageW * 0.24, pageW * 0.12, pageW * 0.13, pageW * 0.13];
      const hdrH = 22;
      doc.rect(margin, y, pageW, hdrH).fill(navy);
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(isA5 ? 7 : 8);
      ["ROOM", "CATEGORY", "STAY DATES", "NIGHTS", "RATE", "AMOUNT"].forEach((h, i) => {
        const x = margin + colWidths.slice(0, i).reduce((a, b) => a + b, 0);
        doc.text(h, x + 4, y + 7, { width: colWidths[i] - 8, align: i >= 4 ? "right" : i === 2 || i === 3 ? "center" : "left" });
      });
      y += hdrH;

      doc.font("Helvetica").fontSize(isA5 ? 7.5 : 8.5);
      activeRooms.forEach((r: any, idx: number) => {
        const rh = 22;
        if (idx % 2 === 1) doc.rect(margin, y, pageW, rh).fill("#faf8f4");
        doc.rect(margin, y, pageW, rh).stroke("#e2e8f0");
        doc.fillColor("#0f172a");
        const vals = [
          `Room ${r.room_number}`,
          r.room_type_name || "Standard",
          `${db.formatDateDMY(r.check_in_at)} → ${db.formatDateDMY(r.check_out_at)}`,
          `${r.nights || 1}N · ${r.adults_count || 2}A`,
          fmtRs(r.applied_rate_paise || 0),
          fmtRs((r.applied_rate_paise || 0) * (r.nights || 1))
        ];
        vals.forEach((v, i) => {
          const x = margin + colWidths.slice(0, i).reduce((a, b) => a + b, 0);
          doc.font(i === 0 || i === 5 ? "Helvetica-Bold" : "Helvetica").text(v, x + 4, y + 6, {
            width: colWidths[i] - 8,
            align: i >= 4 ? "right" : i === 2 || i === 3 ? "center" : "left"
          });
        });
        y += rh;
      });

      y += 14;

      // Bottom Split: Important Info (Left) + Pricing & GST Summary (Right)
      const leftBoxW = pageW * 0.50;
      const rightBoxW = pageW * 0.46;
      const rightBoxX = margin + pageW - rightBoxW;
      const summaryH = 118;

      doc.rect(margin, y, leftBoxW, summaryH).fillAndStroke(lightBg, borderClr);
      doc.fillColor(navy).font("Helvetica-Bold").fontSize(isA5 ? 7.5 : 8.5).text("IMPORTANT INFORMATION", margin + 10, y + 8);
      doc.fillColor("#334155").font("Helvetica").fontSize(isA5 ? 7 : 8);
      doc.text(`• Standard Check-Out Time: ${checkoutTime}`, margin + 10, y + 24, { width: leftBoxW - 20 });
      doc.text("• Valid Government Photo ID required for all adult guests at check-in.", margin + 10, y + 38, { width: leftBoxW - 20 });
      doc.text(`• Amount in Words: ${convertPaiseToWords(pricing.grandTotalPaise || 0)}`, margin + 10, y + 64, { width: leftBoxW - 20 });

      doc.rect(rightBoxX, y, rightBoxW, summaryH).fillAndStroke("#faf8f4", borderClr);
      const rows: Array<[string, string, boolean?]> = [
        ["Room Charges", fmtRs(pricing.roomRevenuePaise || 0)],
        ["Extras & Meals", fmtRs(pricing.extrasRevenuePaise || 0)],
        ...(pricing.discountPaise > 0 ? [["Group Discount", `-${fmtRs(pricing.discountPaise)}`] as [string, string]] : []),
        [hideGst ? "Sub-total" : "Taxable Value", fmtRs(pricing.taxableValuePaise || 0)],
        ...(hideGst
          ? []
          : pricing.isInterState
          ? [["IGST", fmtRs(pricing.igstPaise || 0)] as [string, string]]
          : [
              ["CGST", fmtRs(pricing.cgstPaise || 0)] as [string, string],
              ["SGST", fmtRs(pricing.sgstPaise || 0)] as [string, string]
            ]),
        ["Grand Total", fmtRs(pricing.grandTotalPaise || 0), true],
        ["Advance Paid", fmtRs(pricing.advancePaidPaise || 0)],
        ["Balance Due", fmtRs(pricing.balanceDuePaise || 0), true]
      ];
      let sy = y + 8;
      rows.forEach(([label, val, bold]) => {
        doc.fillColor(bold ? navy : "#334155").font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(isA5 ? 7 : 8);
        doc.text(label, rightBoxX + 10, sy, { width: rightBoxW * 0.55 });
        doc.text(val, rightBoxX + rightBoxW * 0.5, sy, { width: rightBoxW * 0.44, align: "right" });
        sy += 12.5;
      });
      y += summaryH + 18;
    }

    // 4. Signature Footer
    const sigY = Math.max(y, doc.page.height - margin - 42);
    doc.moveTo(margin, sigY).lineTo(margin + 160, sigY).stroke("#94a3b8");
    doc.moveTo(margin + pageW - 180, sigY).lineTo(margin + pageW, sigY).stroke("#94a3b8");
    doc.fillColor("#475569").font("Helvetica").fontSize(isA5 ? 7 : 8);
    doc.text("Lead Guest Signature", margin, sigY + 5, { width: 160, align: "center" });
    doc.text(`Authorised Signatory (${hotelName})`, margin + pageW - 180, sigY + 5, { width: 180, align: "center" });

    doc.end();
  });
}

export async function generateGroupIdCopySheetPdf(
  groupId: string,
  options: { unmask?: boolean; reason?: string },
  staffUserId?: string
): Promise<{ buffer: Buffer; filename: string }> {
  const detail = getGroupBookingDetail(groupId);
  const { group, guests } = detail;

  if (options.unmask && (!options.reason || !options.reason.trim())) {
    throw new Error("A reason is required to view or print unmasked ID numbers.");
  }

  logAudit({
    userId: staffUserId,
    action: options.unmask ? "group_id_copy_sheet:unmasked_print" : "group_id_copy_sheet:masked_print",
    entityType: "group_booking",
    entityId: groupId,
    reason: options.reason || "Printed masked internal ID Copy Sheet"
  });

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 32, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () =>
      resolve({
        buffer: Buffer.concat(chunks),
        filename: `${group.group_code}_id_copy_sheet_${crypto.randomBytes(3).toString("hex")}.pdf`
      })
    );
    doc.on("error", reject);

    doc.fontSize(13).fillColor("#14307a").font("Helvetica-Bold").text("INTERNAL ID COPY SHEET", { align: "center" });
    doc.fontSize(9).fillColor("#475569").font("Helvetica").text(`Group: ${group.group_code} (${group.group_name})`, { align: "center" });
    doc.moveDown(0.8);

    for (const g of guests) {
      doc.fontSize(10).fillColor("#0f172a").font("Helvetica-Bold").text(`${g.full_name} (${g.guest_category})`);
      doc.fontSize(9).font("Helvetica").text(
        `Room: ${g.room_number || "Unassigned"} | ID Type: ${g.id_type || "N/A"} | ID Number: ${g.id_number_masked || "Pending"} | Status: ${g.id_verification_status}`
      );
      doc.moveDown(0.4);
    }

    doc.moveDown(1);
    doc.fontSize(8.5).fillColor("#dc2626").font("Helvetica-Bold").text("Confidential – guest register copy", { align: "center" });
    doc.end();
  });
}
