import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { PrintFormat } from "@coastal-view/shared";

function fmtRs(paise: number): string {
  return `Rs. ${(Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
}

export interface ImprovedInvoiceOptions {
  format?: PrintFormat;
  mode?: "compact" | "detailed";
  lang?: "en" | "hi";
  isDuplicate?: boolean;
  includeRoomingAnnexure?: boolean;
  includeStatementAnnexure?: boolean;
}

export function getPublicInvoiceVerificationData(invoiceIdOrNumber: string) {
  const inv = (db.findInvoiceById(invoiceIdOrNumber) || db.getInvoiceByNumber(invoiceIdOrNumber)) as any;
  if (!inv) throw new Error("Invoice not found.");
  const hashPayload = `${inv.invoice_number}|${inv.invoice_date}|${inv.total_receipt_paise}`;
  const hash = inv.pdf_hash || crypto.createHash("sha256").update(hashPayload).digest("hex");
  // Strictly NO personal data (no guest name, mobile, email, address, or ID)
  return {
    verified: true,
    invoiceNumber: inv.invoice_number,
    invoiceDate: inv.invoice_date,
    grandTotalPaise: (inv.subtotal_paise || 0) + (inv.cgst_paise || 0) + (inv.sgst_paise || 0) + ((inv as any).igst_paise || 0),
    totalReceiptPaise: inv.total_receipt_paise,
    hash
  };
}

export async function generateImprovedGroupInvoicePdf(
  groupId: string,
  options: ImprovedInvoiceOptions = {}
): Promise<{ buffer: Buffer; filename: string; invoiceNumber: string; sha256Hash: string }> {
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const invoice = db.data.invoices.filter(i => i.group_booking_id === groupId).slice(-1)[0] as any;
  if (!invoice) throw new Error("No GST invoice has been issued for this group yet.");

  const format = options.format || "a4";
  const mode = options.mode || "detailed";
  const isDuplicate = options.isDuplicate ?? ((invoice.reprint_count || 0) > 0);
  const is80mm = format === "80mm";
  const isA5 = format === "a5";

  const upiId = db.getSettingValue("upi_id", "");
  const verifyUrl = `${process.env.PUBLIC_APP_URL || "https://coastalview.local"}/verify-invoice/${encodeURIComponent(invoice.invoice_number)}`;
  const verifyQrPng = await QRCode.toBuffer(verifyUrl, { width: 80, margin: 1 });
  const upiQrPng = upiId && !is80mm
    ? await QRCode.toBuffer(`upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(invoice.hotel_name || "Hotel Coastal View")}&am=${(invoice.total_receipt_paise / 100).toFixed(2)}&cu=INR`, { width: 80, margin: 1 })
    : null;

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const pageSize: [number, number] | "A4" | "A5" = is80mm ? [226.77, 740] : isA5 ? "A5" : "A4";
    const margin = is80mm ? 10 : isA5 ? 18 : 28;
    const doc = new PDFDocument({ size: pageSize, margin, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const navy = "#14307a";
    const slate = "#475569";

    // Header
    if (isDuplicate) {
      doc.fontSize(is80mm ? 8 : 11).fillColor("#dc2626").font("Helvetica-Bold").text("DUPLICATE COPY", { align: "right" });
    }
    doc.fontSize(is80mm ? 10 : 14).fillColor(navy).font("Helvetica-Bold").text(invoice.hotel_name || "Hotel Coastal View Manage by Ani's", { align: "center" });
    doc.fontSize(is80mm ? 6.5 : 8).fillColor(slate).font("Helvetica")
      .text(invoice.hotel_address || "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455", { align: "center" })
      .text(`Ph: ${invoice.hotel_phones || ""} | Email: ${invoice.hotel_email || ""}`, { align: "center" })
      .text(`GSTIN: ${invoice.hotel_gstin || "19BDJPD6308M1Z9"} | State: 19 (West Bengal)`, { align: "center" });
    doc.moveDown(0.4);

    doc.fontSize(is80mm ? 9 : 12).fillColor(navy).font("Helvetica-Bold").text(invoice.document_title || "GST INVOICE", { align: "center" });
    doc.fontSize(is80mm ? 7 : 8.5).fillColor("#0f172a").font("Helvetica")
      .text(`Invoice No: ${invoice.invoice_number}   |   Date: ${invoice.invoice_date}   |   Group: ${gb.group_code}`);
    if (gb.po_number) doc.text(`PO / Ref: ${gb.po_number}`);

    doc.moveDown(0.3);
    doc.text(`Customer: ${invoice.customer_name}${invoice.customer_gstin ? ` | GSTIN: ${invoice.customer_gstin}` : ""}`);
    doc.text(`Place of Supply: ${invoice.place_of_supply || "West Bengal"} | Pax: ${invoice.no_of_pax || "1"} | Rooms: ${invoice.total_rooms || ""}`);
    doc.text(`Check-In: ${invoice.check_in_date} | Check-Out: ${invoice.check_out_date} (${invoice.nights || 1} Night)`);
    if (invoice.masked_id_summary) {
      doc.text(`Lead Guest ID: ${invoice.masked_id_summary}`);
    }
    doc.moveDown(0.5);

    // Group items by section
    const items = invoice.items || [];
    const isFoodDesc = (d: string) => {
      const s = d.toLowerCase();
      return s.includes("group food") || s.includes("meal") || s.includes("order") || s.includes("restaurant");
    };
    const isServiceDesc = (d: string) => {
      const s = d.toLowerCase();
      return s.includes("bonfire") || s.includes("service") || s.includes("pickup") || s.includes("decoration") || s.includes("laundry") || s.includes("cake");
    };
    const sections = [
      { key: "accommodation", title: "1. ACCOMMODATION CHARGES", match: (i: any) => !isFoodDesc(String(i.description || "")) && !isServiceDesc(String(i.description || "")) },
      { key: "food", title: "2. RESTAURANT & GROUP FOOD", match: (i: any) => isFoodDesc(String(i.description || "")) },
      { key: "services", title: "3. SERVICES & EXTRAS", match: (i: any) => isServiceDesc(String(i.description || "")) }
    ];

    for (const sec of sections) {
      const secItems = items.filter(sec.match);
      if (secItems.length === 0) continue;
      const secTotal = secItems.reduce((s: number, i: any) => s + (i.amountPaise || 0), 0);
      doc.fontSize(is80mm ? 7.5 : 9).fillColor(navy).font("Helvetica-Bold").text(sec.title);
      doc.font("Helvetica").fillColor("#0f172a").fontSize(is80mm ? 6.8 : 8.2);
      if (mode === "compact") {
        doc.text(`  Summary (${secItems.length} items) — ${fmtRs(secTotal)}`);
      } else {
        for (const it of secItems) {
          doc.text(`  - ${it.description} [SAC ${it.sacCode || "996311"}] (${it.taxRatePercent ?? 5}% GST): ${fmtRs(it.amountPaise || 0)}`);
        }
        doc.font("Helvetica-Bold").text(`  Section Sub-total: ${fmtRs(secTotal)}`);
      }
      doc.moveDown(0.3);
    }

    // Tax Summary
    doc.fontSize(is80mm ? 7.5 : 9).fillColor(navy).font("Helvetica-Bold").text("TAX & TOTALS SUMMARY");
    doc.font("Helvetica").fillColor("#0f172a").fontSize(is80mm ? 7 : 8.5);
    doc.text(`Taxable Sub-total: ${fmtRs(invoice.subtotal_paise || 0)}`);
    if ((invoice.igst_paise || 0) > 0) {
      doc.text(`IGST: ${fmtRs(invoice.igst_paise)}`);
    } else {
      doc.text(`CGST: ${fmtRs(invoice.cgst_paise || 0)}   |   SGST: ${fmtRs(invoice.sgst_paise || 0)}`);
    }
    if ((invoice.advance_paise || 0) > 0) doc.text(`Less Advance Paid: -${fmtRs(invoice.advance_paise)}`);
    doc.fontSize(is80mm ? 8.5 : 10.5).font("Helvetica-Bold").fillColor(navy).text(`TOTAL RECEIPT (Incl. GST): ${fmtRs(invoice.total_receipt_paise || 0)}`);
    doc.fontSize(is80mm ? 6.8 : 8).fillColor("#0f172a").font("Helvetica").text(`In Words: ${invoice.total_in_words || ""}`);
    doc.text(`Status: ${invoice.payment_status === "UNPAID" ? `UNPAID (CREDIT — Due ${invoice.credit_due_date || ""})` : "PAID & SETTLED"}`);
    doc.moveDown(0.4);

    // E-Invoice Reserved Placeholders & Verification QR
    doc.fontSize(7).fillColor(slate).text("E-Invoice IRN: [Reserved — TODO: CONFIRM WITH CA: e-invoicing applicability]");
    if (!is80mm) {
      const qrY = doc.y + 4;
      doc.image(verifyQrPng, margin, qrY, { width: 52 });
      doc.text("Verify Invoice QR", margin, qrY + 54);
      if (upiQrPng) {
        doc.image(upiQrPng, margin + 90, qrY, { width: 52 });
        doc.text("Scan UPI to Pay", margin + 90, qrY + 54);
      }
      doc.y = qrY + 70;
    } else if (upiId) {
      doc.text(`UPI Pay ID: ${upiId}`);
    }

    // Optional Annexures (off by default, chosen at print time — NEVER ID Copy Sheet!)
    if (options.includeRoomingAnnexure && !is80mm) {
      doc.addPage();
      doc.fontSize(11).fillColor(navy).font("Helvetica-Bold").text("ANNEXURE A: GROUP ROOMING LIST (NO ID NUMBERS)");
      doc.moveDown(0.4);
      const members = (db.data.groupMembers || []).filter((m: any) => m.group_booking_id === groupId);
      doc.fontSize(8.5).fillColor("#0f172a").font("Helvetica");
      for (const m of members) {
        doc.text(`- ${m.full_name} (${m.guest_category}${m.age ? `, ${m.age}y` : ""}) — Room ${m.room_number || "Unassigned"}`);
      }
    }

    if (options.includeStatementAnnexure && !is80mm) {
      doc.addPage();
      doc.fontSize(11).fillColor(navy).font("Helvetica-Bold").text("ANNEXURE B: DAY-BY-DAY MEALS & SERVICES STATEMENT");
      doc.moveDown(0.4);
      doc.fontSize(8.5).fillColor("#0f172a").font("Helvetica");
      for (const m of (db.data.groupMeals || []).filter((x: any) => x.group_booking_id === groupId && x.status !== "cancelled")) {
        doc.text(`- [Meal] ${m.meal_date} ${m.meal_time} (${m.place}): ${m.adults_count + m.children_count} Pax — ${fmtRs(m.total_paise)}`);
      }
      for (const s of (db.data.groupServices || []).filter((x: any) => x.group_booking_id === groupId && x.status !== "cancelled")) {
        doc.text(`- [Service] ${s.service_date} ${s.name} (×${s.quantity}) — ${fmtRs(s.total_paise)}`);
      }
    }

    // Page x of y footer + Signature row on A4/A5
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      if (!is80mm) {
        const footerY = doc.page.height - margin - 18;
        doc.fontSize(7.5).fillColor(slate).text(
          `Page ${i + 1} of ${range.count}  |  Check-out: ${invoice.checkout_time || "9:30 A.M."}  |  Customer's Sign   Manager   Bill Section`,
          margin,
          footerY,
          { align: "center", width: doc.page.width - margin * 2 }
        );
      }
    }

    doc.end();
  });

  const sha256Hash = invoice.pdf_hash || crypto.createHash("sha256").update(buffer).digest("hex");
  if (!invoice.pdf_hash) {
    db.updateInvoice(invoice.id, { pdf_hash: sha256Hash });
  }
  if (isDuplicate) {
    db.updateInvoice(invoice.id, { reprint_count: (invoice.reprint_count || 0) + 1 });
  }

  return {
    buffer,
    filename: `${invoice.invoice_number.replace(/[^a-zA-Z0-9-_]/g, "_")}_${format}.pdf`,
    invoiceNumber: invoice.invoice_number,
    sha256Hash
  };
}
