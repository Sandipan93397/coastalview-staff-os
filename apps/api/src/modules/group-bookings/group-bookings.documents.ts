import PDFDocument from "pdfkit";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";
import { mapInvoiceRecordToPrintData } from "../printing/invoice-mapper.js";
import { getHtmlForFormat } from "../printing/printing.router.js";
import { generateInvoicePdfFromData, generatePdfFromHtml } from "../printing/pdf-generator.service.js";
import { PrintFormat, convertPaiseToWords } from "@coastal-view/shared";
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
          <div style="display:flex;justify-content:space-between;margin-bottom:4px;border-top:1px dashed #cbd5e1;padding-top:4px;"><span>Taxable Value</span><strong>${escHtml(fmtRs(pricing.taxableValuePaise || 0))}</strong></div>
          ${
            pricing.isInterState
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
        <div style="font-size:10px;font-weight:700;color:#0f172a;margin-top:2px;">GSTIN: ${escHtml(hotelGstin)}</div>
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
        ${company?.gstin ? `<div style="font-size:10px;font-weight:700;">GSTIN: ${escHtml(company.gstin)}</div>` : ""}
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
  const { group, leadGuest, company, rooms, guests, pricing } = detail;

  try {
    const html = buildLuxuryGroupDocumentHtml(detail, docType, format);
    const pdfOpts =
      format === "80mm"
        ? { width: "80mm", height: "297mm" }
        : format === "a5"
        ? { format: "A5" as const }
        : { format: "A4" as const };
    const buffer = await generatePdfFromHtml(html, pdfOpts);
    return {
      buffer,
      filename: `${group.group_code}_${docType}_${format}.pdf`
    };
  } catch (htmlErr) {
    console.warn("[GroupDocuments] Chromium HTML-to-PDF failed, falling back to PDFKit:", (htmlErr as Error)?.message);
  }

  const hotelName = db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's");
  const hotelAddress = db.getSettingValue("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455");
  const hotelPhones = db.getSettingValue("contact_phone", "78120 27551, +91 96205 36361");
  const hotelGstin = db.getSettingValue("gstin", "19BDJPD6308M1Z9");

  return new Promise((resolve, reject) => {
    const is80mm = format === "80mm";
    const isA5 = format === "a5";
    const pageSize: [number, number] | "A4" | "A5" = is80mm ? [226.77, 680] : isA5 ? "A5" : "A4";
    const margin = is80mm ? 10 : isA5 ? 20 : 32;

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

    const titleMap: Record<string, string> = {
      quotation: "PROFORMA / QUOTATION (NOT A TAX INVOICE)",
      confirmation_voucher: "GROUP BOOKING CONFIRMATION VOUCHER",
      advance_receipt: "ADVANCE PAYMENT RECEIPT",
      grc_sheet: "GROUP GUEST REGISTRATION CARD (GRC)"
    };

    doc.fontSize(is80mm ? 10 : 14).fillColor("#14307a").font("Helvetica-Bold").text(hotelName, { align: "center" });
    doc.fontSize(is80mm ? 7 : 8.5).fillColor("#475569").font("Helvetica").text(hotelAddress, { align: "center" });
    doc.text(`Ph: ${hotelPhones} | GSTIN: ${hotelGstin}`, { align: "center" });
    doc.moveDown(0.5);

    doc.fontSize(is80mm ? 9 : 12).fillColor("#b45309").font("Helvetica-Bold").text(titleMap[docType], { align: "center" });
    if (docType === "quotation") {
      doc.fontSize(8).fillColor("#dc2626").text("NOT A TAX INVOICE — NO INVOICE NUMBER ASSIGNED", { align: "center" });
    }
    doc.moveDown(0.6);

    doc.fontSize(is80mm ? 7.5 : 9.5).fillColor("#0f172a").font("Helvetica");
    doc.text(`Group Code: ${group.group_code}   |   Status: ${String(group.status).toUpperCase()}`);
    doc.text(`Lead Guest: ${leadGuest?.fullName || "Guest"} (${leadGuest?.mobile || ""})`);
    if (company) {
      doc.text(`Bill To Company: ${company.name} | GSTIN: ${company.gstin || "N/A"}`);
    }
    doc.text(`Check-In: ${db.formatDateDMY(group.check_in_at)}   |   Check-Out: ${db.formatDateDMY(group.check_out_at)}`);
    doc.text(`Rooms: ${rooms.filter(r => r.status !== "cancelled").map(r => `${r.room_number} (${r.room_type_name})`).join(", ")}`);
    doc.moveDown(0.5);

    if (docType === "grc_sheet") {
      doc.font("Helvetica-Bold").text("Rooming List & Guest Verification:");
      doc.font("Helvetica");
      for (const g of guests) {
        doc.text(
          `- ${g.full_name} (${g.guest_category}${g.age ? `, ${g.age}y` : ""}) | Room: ${g.room_number || "Unassigned"} | ID: ${g.id_number_masked || "Pending"} [${g.id_verification_status}]`
        );
      }
      doc.moveDown(1);
      doc.text("Lead Guest Signature: _______________________      Receptionist: _______________________");
    } else {
      doc.font("Helvetica-Bold").text("Summary:");
      doc.font("Helvetica");
      doc.text(`Room Revenue: ${fmtRs(pricing.roomRevenuePaise)}`);
      doc.text(`Extras / Meals: ${fmtRs(pricing.extrasRevenuePaise)}`);
      if (pricing.discountPaise > 0) doc.text(`Group Discount: -${fmtRs(pricing.discountPaise)}`);
      doc.text(`Taxable Value: ${fmtRs(pricing.taxableValuePaise)}`);
      if (pricing.isInterState) {
        doc.text(`IGST: ${fmtRs(pricing.igstPaise)}`);
      } else {
        doc.text(`CGST: ${fmtRs(pricing.cgstPaise)} | SGST: ${fmtRs(pricing.sgstPaise)}`);
      }
      doc.font("Helvetica-Bold").text(`Grand Total: ${fmtRs(pricing.grandTotalPaise)}`);
      doc.font("Helvetica").text(`Advance Paid: ${fmtRs(pricing.advancePaidPaise)} | Balance Due: ${fmtRs(pricing.balanceDuePaise)}`);
    }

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
