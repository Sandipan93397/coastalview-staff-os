import PDFDocument from "pdfkit";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";
import { mapInvoiceRecordToPrintData } from "../printing/invoice-mapper.js";
import { getHtmlForFormat } from "../printing/printing.router.js";
import { generateInvoicePdfFromData } from "../printing/pdf-generator.service.js";
import { PrintFormat } from "@coastal-view/shared";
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

export async function generateGroupQuotationOrVoucherPdf(
  groupId: string,
  docType: "quotation" | "confirmation_voucher" | "advance_receipt" | "grc_sheet",
  format: PrintFormat = "a4"
): Promise<{ buffer: Buffer; filename: string }> {
  const detail = getGroupBookingDetail(groupId);
  const { group, leadGuest, company, rooms, guests, pricing } = detail;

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
