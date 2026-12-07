import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { PermissionCode } from "@coastal-view/shared";
import { createEncryptedBackup, listBackups, restoreEncryptedBackup } from "../../services/backup.service.js";
import { logAudit } from "../audit/audit.service.js";
import { generatePdfFromHtml } from "../printing/pdf-generator.service.js";
import path from "path";
import fs from "fs";
import crypto from "crypto";

const CSV_BOM = "\uFEFF";

function csvCell(val: unknown): string {
  const s = String(val ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decryptIdNumber(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (stored.startsWith("enc_")) return stored.slice(4);
  const parts = stored.split(":");
  if (parts.length === 3) {
    try {
      const [ivHex, tagHex, encHex] = parts;
      const key = crypto.createHash("sha256").update(process.env.ID_ENCRYPTION_KEY || "coastal-view-id-key").digest();
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
      decipher.setAuthTag(Buffer.from(tagHex, "hex"));
      return Buffer.concat([decipher.update(Buffer.from(encHex, "hex")), decipher.final()]).toString("utf8");
    } catch {
      return null;
    }
  }
  return null;
}

export const reportsRouter = Router();

// Require authenticated user with REPORTS_VIEW permission
reportsRouter.use(requireAuth);
reportsRouter.use(requirePermission(PermissionCode.REPORTS_VIEW));

// 1. Daily Manager Flash Report
reportsRouter.get("/daily-flash", (req: Request, res: Response) => {
  const date = req.query.date as string | undefined;
  const dateStr = date || new Date().toISOString().split("T")[0];
  const report = db.getDailyFlashReport(dateStr);
  const hourlyReport = db.getHourlyStayReport(dateStr, dateStr);
  const hourlyStaysNow = db.getStays().filter(s => s.status === "active" && s.stay_type === "hourly").length;
  res.json({
    success: true,
    report: {
      ...report,
      hourlyStaysNow,
      hourlyRevenueTodayPaise: hourlyReport.totalRevenuePaise,
      hourlyRoomHoursToday: hourlyReport.totalHoursSold
    }
  });
});

// 2. GST & Tax Compliance Report (JSON)
reportsRouter.get("/gst-compliance", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const report = db.getGstComplianceReport(startDate, endDate);
  res.json({ success: true, report });
});

// 3. GST Compliance GSTR-1 Ready CSV Export
reportsRouter.get("/gst-compliance/export-csv", (req: Request, res: Response) => {
  const startDate = (req.query.startDate as string) || "2026-01-01";
  const endDate = (req.query.endDate as string) || "2026-12-31";
  const report = db.getGstComplianceReport(startDate, endDate);

  const headers = [
    "Invoice Number",
    "Invoice Date",
    "Guest Name",
    "Customer GSTIN",
    "Room No",
    "Accommodation Taxable (INR)",
    "Accommodation CGST (INR)",
    "Accommodation SGST (INR)",
    "Restaurant Food Taxable (INR)",
    "Restaurant Food CGST 2.5% (INR)",
    "Restaurant Food SGST 2.5% (INR)",
    "Total Taxable Value (INR)",
    "Total CGST (INR)",
    "Total SGST (INR)",
    "Grand Total (INR)",
    "Payment Mode"
  ];

  const rows = report.invoices.map(inv => {
    const accTaxable = (inv.accommodationTaxablePaise / 100).toFixed(2);
    const accCgst = ((inv.accommodationGstPaise / 2) / 100).toFixed(2);
    const accSgst = ((inv.accommodationGstPaise / 2) / 100).toFixed(2);
    const foodTaxable = (inv.foodTaxablePaise / 100).toFixed(2);
    const foodCgst = ((inv.foodGstPaise / 2) / 100).toFixed(2);
    const foodSgst = ((inv.foodGstPaise / 2) / 100).toFixed(2);
    const totalTaxable = (inv.totalTaxablePaise / 100).toFixed(2);
    const totalCgst = (inv.cgstPaise / 100).toFixed(2);
    const totalSgst = (inv.sgstPaise / 100).toFixed(2);
    const grandTotal = (inv.totalInvoicePaise / 100).toFixed(2);

    return [
      `"${inv.invoiceNumber}"`,
      `"${inv.invoiceDate}"`,
      `"${inv.guestName.replace(/"/g, '""')}"`,
      `"${inv.customerGstin || "N/A"}"`,
      `"${inv.roomNumber}"`,
      accTaxable,
      accCgst,
      accSgst,
      foodTaxable,
      foodCgst,
      foodSgst,
      totalTaxable,
      totalCgst,
      totalSgst,
      grandTotal,
      `"${inv.settlementMode || "Cash"}"`
    ].join(",");
  });

  // Summary row at the bottom
  const sumRow = [
    '"TOTALS"',
    '""',
    '""',
    '""',
    '""',
    (report.totals.accommodationTaxablePaise / 100).toFixed(2),
    ((report.totals.accommodationGstPaise / 2) / 100).toFixed(2),
    ((report.totals.accommodationGstPaise / 2) / 100).toFixed(2),
    (report.totals.foodTaxablePaise / 100).toFixed(2),
    ((report.totals.foodGstPaise / 2) / 100).toFixed(2),
    ((report.totals.foodGstPaise / 2) / 100).toFixed(2),
    (report.totals.totalTaxablePaise / 100).toFixed(2),
    (report.totals.cgstPaise / 100).toFixed(2),
    (report.totals.sgstPaise / 100).toFixed(2),
    (report.totals.grandTotalPaise / 100).toFixed(2),
    '""'
  ].join(",");

  const csvContent = CSV_BOM + [headers.join(","), ...rows, sumRow].join("\r\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="CoastalView_GST_Report_${startDate}_${endDate}.csv"`);
  res.status(200).send(csvContent);
});

const fmtRs = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// 3b. GST Compliance Accountant PDF Export
reportsRouter.get("/gst-compliance/export-pdf", async (req: Request, res: Response) => {
  const startDate = (req.query.startDate as string) || "2026-01-01";
  const endDate = (req.query.endDate as string) || "2026-12-31";
  const report = db.getGstComplianceReport(startDate, endDate);

  const html = `<!DOCTYPE html>
  <html><head><meta charset="utf-8" /><style>
    body { font-family: Arial, sans-serif; padding: 28px; color: #1e293b; font-size: 11px; }
    h1 { color: #14307a; font-size: 18px; margin: 0 0 4px; }
    .sub { color: #475569; font-size: 11px; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th { background: #14307a; color: #fff; text-align: left; padding: 6px 8px; font-size: 10px; }
    td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; }
    .num { text-align: right; font-family: monospace; }
    .tot { font-weight: bold; background: #f1f5f9; }
    h2 { font-size: 13px; color: #14307a; margin: 18px 0 6px; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; }
  </style></head><body>
    <h1>${escapeHtml(report.legalEntityName)} — GST Summary Report (Accountant Copy)</h1>
    <div class="sub">GSTIN: <b>${escapeHtml(report.hotelGstin)}</b> | Period: <b>${escapeHtml(report.startDate)}</b> to <b>${escapeHtml(report.endDate)}</b> | Invoices: <b>${report.invoicesCount}</b></div>
    <h2>1. GST Summary by Tax Rate</h2>
    <table>
      <thead><tr><th>Category / Slab</th><th class="num">Taxable Value</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">Total GST</th></tr></thead>
      <tbody>
        <tr><td>Accommodation (<= ₹7,000: 5% | > ₹7,000: 18% GST)</td><td class="num">${fmtRs(report.totals.accommodationTaxablePaise)}</td><td class="num">${fmtRs(Math.round(report.totals.accommodationGstPaise / 2))}</td><td class="num">${fmtRs(Math.round(report.totals.accommodationGstPaise / 2))}</td><td class="num">${fmtRs(report.totals.accommodationGstPaise)}</td></tr>
        <tr><td>Restaurant Food (5% GST)</td><td class="num">${fmtRs(report.totals.foodTaxablePaise)}</td><td class="num">${fmtRs(Math.round(report.totals.foodGstPaise / 2))}</td><td class="num">${fmtRs(Math.round(report.totals.foodGstPaise / 2))}</td><td class="num">${fmtRs(report.totals.foodGstPaise)}</td></tr>
        <tr class="tot"><td>TOTALS</td><td class="num">${fmtRs(report.totals.totalTaxablePaise)}</td><td class="num">${fmtRs(report.totals.cgstPaise)}</td><td class="num">${fmtRs(report.totals.sgstPaise)}</td><td class="num">${fmtRs(report.totals.totalGstPaise)}</td></tr>
      </tbody>
    </table>
    <h2>2. Invoice-wise GSTR-1 Register</h2>
    <table>
      <thead><tr><th>Invoice #</th><th>Date</th><th>Guest / Company</th><th>Customer GSTIN</th><th class="num">Taxable</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">Total</th></tr></thead>
      <tbody>
        ${report.invoices.map(i => `<tr>
          <td>${escapeHtml(i.invoiceNumber)}</td><td>${escapeHtml(i.invoiceDate)}</td><td>${escapeHtml(i.guestName)}</td><td>${escapeHtml(i.customerGstin || "—")}</td>
          <td class="num">${fmtRs(i.totalTaxablePaise)}</td><td class="num">${fmtRs(i.cgstPaise)}</td><td class="num">${fmtRs(i.sgstPaise)}</td><td class="num">${fmtRs(i.totalInvoicePaise)}</td>
        </tr>`).join("")}
      </tbody>
    </table>
  </body></html>`;

  try {
    const pdfBuffer = await generatePdfFromHtml(html, { format: "A4" });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="GST_Summary_${startDate}_to_${endDate}.pdf"`);
    res.status(200).send(pdfBuffer);
  } catch (err: any) {
    res.status(500).json({ error: `Failed to generate GST PDF: ${err.message}` });
  }
});

// 3c. Outstanding Folios Report
reportsRouter.get("/outstanding-folios", (_req: Request, res: Response) => {
  const report = db.getOutstandingFoliosReport();
  res.json({ success: true, report });
});

reportsRouter.get("/outstanding-folios/export-csv", (_req: Request, res: Response) => {
  const report = db.getOutstandingFoliosReport();
  const headers = [
    "Room",
    "Guest Name",
    "Mobile",
    "Check-In Date",
    "Check-Out Date",
    "Nights Elapsed",
    "Room Charges (INR)",
    "Restaurant Charges (INR)",
    "Extra Charges (INR)",
    "Advance Paid (INR)",
    "Net Outstanding (INR)",
    "Status"
  ];
  const rows = report.folios.map(f => [
    csvCell(f.roomNumber),
    csvCell(f.guestName),
    csvCell(f.mobile || "N/A"),
    csvCell(f.checkInDate),
    csvCell(f.checkOutDate),
    f.nightsElapsed,
    (f.roomChargesPaise / 100).toFixed(2),
    (f.restaurantChargesPaise / 100).toFixed(2),
    (f.extraChargesPaise / 100).toFixed(2),
    (f.advancePaidPaise / 100).toFixed(2),
    (f.netOutstandingPaise / 100).toFixed(2),
    csvCell(f.status)
  ].join(","));

  const csvContent = CSV_BOM + [headers.join(","), ...rows].join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="CoastalView_Outstanding_Folios_${new Date().toISOString().slice(0, 10)}.csv"`);
  res.status(200).send(csvContent);
});

// 3d. Voids & Discounts Report
reportsRouter.get("/voids-discounts", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const report = db.getVoidsAndDiscountsReport(startDate, endDate);
  res.json({ success: true, report });
});

reportsRouter.get("/voids-discounts/export-csv", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const report = db.getVoidsAndDiscountsReport(startDate, endDate);
  const headers = ["Type", "Reference", "Target / Guest", "Reason", "Authorized By", "Amount (INR)", "Date"];
  const rows = [
    ...report.voids.map(v => [
      csvCell("VOID"),
      csvCell(v.orderNumber),
      csvCell(v.target),
      csvCell(v.reason),
      csvCell(v.authorizedBy),
      (v.amountPaise / 100).toFixed(2),
      csvCell((v.createdAt || "").slice(0, 10))
    ].join(",")),
    ...report.discounts.map(d => [
      csvCell("DISCOUNT"),
      csvCell(d.invoiceNumber),
      csvCell(d.guestName),
      csvCell(d.reason),
      csvCell(d.authorizedBy),
      (d.discountPaise / 100).toFixed(2),
      csvCell((d.createdAt || "").slice(0, 10))
    ].join(","))
  ];
  const csvContent = CSV_BOM + [headers.join(","), ...rows].join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="CoastalView_Voids_Discounts_${report.startDate}_${report.endDate}.csv"`);
  res.status(200).send(csvContent);
});

// 3e. Daily Closing Report (JSON)
reportsRouter.get("/daily-closing", (req: Request, res: Response) => {
  const date = req.query.date as string | undefined;
  const report = db.getDailyClosingReport(date);
  res.json({ success: true, report });
});

// 3f. Daily Closing Report PDF
reportsRouter.get("/daily-closing/export-pdf", async (req: Request, res: Response) => {
  const date = (req.query.date as string) || new Date().toISOString().slice(0, 10);
  const r = db.getDailyClosingReport(date);

  const html = `<!DOCTYPE html>
  <html><head><meta charset="utf-8" /><style>
    body { font-family: Arial, sans-serif; padding: 28px; color: #1e293b; font-size: 11px; }
    h1 { color: #14307a; font-size: 18px; margin: 0 0 4px; }
    .sub { color: #475569; margin-bottom: 14px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px; background: #f8fafc; }
    .lbl { font-size: 9px; text-transform: uppercase; color: #64748b; }
    .val { font-size: 14px; font-weight: bold; color: #14307a; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; margin-bottom: 14px; }
    th { background: #14307a; color: #fff; text-align: left; padding: 6px 8px; font-size: 10px; }
    td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; }
    .num { text-align: right; font-family: monospace; }
    h2 { font-size: 12px; color: #14307a; margin: 12px 0 4px; border-bottom: 1px solid #cbd5e1; padding-bottom: 2px; }
  </style></head><body>
    <h1>${escapeHtml(r.legalEntityName)} — Daily Closing Report</h1>
    <div class="sub">Date: <b>${escapeHtml(r.date)}</b> | GSTIN: <b>${escapeHtml(r.hotelGstin)}</b></div>
    <div class="grid">
      <div class="card"><div class="lbl">Occupancy</div><div class="val">${r.flash.occupancyPercent}% (${r.flash.occupiedRooms}/${r.flash.totalRooms})</div></div>
      <div class="card"><div class="lbl">ADR</div><div class="val">${fmtRs(r.flash.adrPaise)}</div></div>
      <div class="card"><div class="lbl">RevPAR</div><div class="val">${fmtRs(r.flash.revparPaise)}</div></div>
      <div class="card"><div class="lbl">Total Revenue</div><div class="val">${fmtRs(r.flash.revenue.totalRevenuePaise)}</div></div>
    </div>
    <h2>Collections by Payment Mode</h2>
    <table>
      <tbody>
        <tr><td>Cash</td><td class="num">${fmtRs(r.flash.collections.cashPaise)}</td></tr>
        <tr><td>UPI</td><td class="num">${fmtRs(r.flash.collections.upiPaise)}</td></tr>
        <tr><td>Card POS</td><td class="num">${fmtRs(r.flash.collections.cardPaise)}</td></tr>
        <tr><td><b>Total Collections</b></td><td class="num"><b>${fmtRs(r.flash.collections.totalCollectionsPaise)}</b></td></tr>
      </tbody>
    </table>
    <h2>GST Summary by Rate</h2>
    <table>
      <thead><tr><th>Slab</th><th class="num">Taxable</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">Total GST</th></tr></thead>
      <tbody>
        ${r.gstByRate.map(g => `<tr><td>${g.label}</td><td class="num">${fmtRs(g.taxablePaise)}</td><td class="num">${fmtRs(g.cgstPaise)}</td><td class="num">${fmtRs(g.sgstPaise)}</td><td class="num">${fmtRs(g.totalTaxPaise)}</td></tr>`).join("")}
      </tbody>
    </table>
    <h2>Control Summary (Outstanding, Restaurant &amp; Voids)</h2>
    <table>
      <tbody>
        <tr><td>Active Outstanding Folios (${r.outstandingSummary.activeFoliosCount})</td><td class="num">${fmtRs(r.outstandingSummary.totalOutstandingPaise)}</td></tr>
        <tr><td>Restaurant Sales (${r.restaurant.totalOrders} orders)</td><td class="num">${fmtRs(r.restaurant.totalRevenuePaise)}</td></tr>
        <tr><td>Voids (${r.voidsAndDiscounts.voidCount})</td><td class="num">${fmtRs(r.voidsAndDiscounts.totalVoidedPaise)}</td></tr>
        <tr><td>Discounts (${r.voidsAndDiscounts.discountCount})</td><td class="num">${fmtRs(r.voidsAndDiscounts.totalDiscountedPaise)}</td></tr>
      </tbody>
    </table>
  </body></html>`;

  try {
    const pdfBuffer = await generatePdfFromHtml(html, { format: "A4" });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="Daily_Closing_${date}.pdf"`);
    res.status(200).send(pdfBuffer);
  } catch (err: any) {
    res.status(500).json({ error: `Failed to generate Daily Closing PDF: ${err.message}` });
  }
});

// 4. Restaurant & POS Analytics
reportsRouter.get("/pos-analytics", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const analytics = db.getPosAnalytics(startDate, endDate);
  res.json({ success: true, analytics });
});

reportsRouter.get("/pos-analytics/export-csv", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const analytics = db.getPosAnalytics(startDate, endDate);
  const headers = ["Item Name", "Category", "Quantity Sold", "Revenue (INR)"];
  const rows = analytics.topSellingItems.map(item => [
    csvCell(item.name),
    csvCell(item.categoryName),
    item.quantitySold,
    (item.revenuePaise / 100).toFixed(2)
  ].join(","));
  const csvContent = CSV_BOM + [headers.join(","), ...rows].join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="CoastalView_POS_Analytics_${analytics.startDate}_${analytics.endDate}.csv"`);
  res.status(200).send(csvContent);
});

// 5. Automated Database Backup Endpoints (Owner & Manager Only)
reportsRouter.post("/backups/create", (req: Request, res: Response) => {
  try {
    const key = (req.body?.encryptionKey as string) || undefined;
    const backup = createEncryptedBackup(key);
    res.status(201).json({ success: true, backup });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

reportsRouter.get("/backups", (req: Request, res: Response) => {
  try {
    const backups = listBackups();
    res.json({ success: true, backups });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

reportsRouter.post("/backups/restore", (req: Request, res: Response) => {
  const filename = req.body?.filename as string;
  const key = (req.body?.encryptionKey as string) || undefined;

  if (!filename) {
    return res.status(400).json({ success: false, error: "Filename is required to restore." });
  }

  try {
    const result = restoreEncryptedBackup(filename, key);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

function resolveStayGuestDetails(stay: any, includeFullId = false) {
  const guests = db.getGuests();
  const occupants = db.data.stayOccupants || [];
  const stayOccs = occupants.filter(o => o.stay_id === stay.id);

  let guestDetails = stayOccs.map(occ => {
    const g = guests.find(gst => gst.id === occ.guest_id);
    return {
      guestId: occ.guest_id,
      name: g?.full_name || "Unknown",
      mobile: g?.mobile || "N/A",
      dob: occ.dob || g?.dob || null,
      age: g?.age || null,
      gender: g?.gender || "Not Specified",
      nationality: g?.nationality || "Indian",
      idType: g?.id_type || "N/A",
      idNumberMasked: g?.id_number_masked || (g?.id_number_encrypted ? "••••••••" : "N/A"),
      idNumberFull: includeFullId ? decryptIdNumber(g?.id_number_encrypted) : null,
      idPhotoCroppedUrl: g?.id_photo_cropped_url || null,
      idPhotoOriginalUrl: g?.id_photo_original_url || null,
      role: occ.role || "Guest",
      isUnder18: occ.is_under_18
    };
  });

  // Fallback 1: direct stay.guest_id
  if (guestDetails.length === 0 && stay.guest_id) {
    const g = guests.find(gst => gst.id === stay.guest_id);
    if (g) {
      guestDetails.push({
        guestId: g.id,
        name: g.full_name || "Guest",
        mobile: g.mobile || "N/A",
        dob: g.dob || null,
        age: g.age || null,
        gender: g.gender || "Not Specified",
        nationality: g.nationality || "Indian",
        idType: g.id_type || "N/A",
        idNumberMasked: g.id_number_masked || (g.id_number_encrypted ? "••••••••" : "N/A"),
        idNumberFull: includeFullId ? decryptIdNumber(g.id_number_encrypted) : null,
        idPhotoCroppedUrl: g.id_photo_cropped_url || null,
        idPhotoOriginalUrl: g.id_photo_original_url || null,
        role: "Lead",
        isUnder18: g.age !== null && g.age !== undefined ? Number(g.age) < 18 : false
      });
    }
  }

  // Fallback 2: Group Booking stays (groupMembers + memberDocuments, groupGuests, or lead guest)
  if (guestDetails.length === 0) {
    const groupRoom = (db.data.groupRooms || []).find((r: any) => r.stay_id === stay.id);
    const groupId = stay.group_booking_id || groupRoom?.group_booking_id;
    if (groupId) {
      const gb = (db.data.groupBookings || []).find((g: any) => g.id === groupId) as any;
      const roomMembers = (db.data.groupMembers || []).filter(
        (m: any) =>
          m.group_booking_id === groupId &&
          (m.room_id === stay.room_id || String(m.room_number) === String(stay.room_number))
      );

      if (roomMembers.length > 0) {
        const memberDocs = db.data.memberDocuments || [];
        guestDetails = roomMembers.map((m: any, idx: number) => {
          const docs = memberDocs.filter((d: any) => d.member_id === m.id);
          const frontDoc = docs.find((d: any) => String(d.doc_type || "").includes("front")) || docs[0];
          const backDoc = docs.find((d: any) => d.id !== frontDoc?.id);
          const toVaultKey = (doc: any) =>
            doc?.storage_key ? `group-members/${String(doc.storage_key).replace(/\\/g, "/")}` : null;
          return {
            guestId: m.guest_id || m.id,
            name: m.full_name || "Guest",
            mobile: m.mobile || "N/A",
            dob: m.dob || null,
            age: m.age || null,
            gender: m.gender || "Not Specified",
            nationality: m.nationality || "Indian",
            idType: m.id_type || "N/A",
            idNumberMasked: m.id_number_masked || "N/A",
            idNumberFull: includeFullId ? decryptIdNumber(m.id_number_encrypted) : null,
            idPhotoCroppedUrl: toVaultKey(frontDoc),
            idPhotoOriginalUrl: toVaultKey(backDoc) || toVaultKey(frontDoc),
            role: idx === 0 ? "Lead" : "Guest",
            isUnder18: Boolean(m.is_under_18 || m.guest_category === "child")
          };
        });
      } else {
        const roomGuests = (db.data.groupGuests || []).filter(
          (gg: any) =>
            gg.group_booking_id === groupId &&
            ((groupRoom && gg.group_room_id === groupRoom.id) || gg.is_lead)
        );
        if (roomGuests.length > 0) {
          guestDetails = roomGuests.map((gg: any) => {
            const g = gg.guest_id ? guests.find(gst => gst.id === gg.guest_id) : null;
            return {
              guestId: gg.guest_id || gg.id,
              name: g?.full_name || gg.full_name || "Guest",
              mobile: g?.mobile || gg.mobile || "N/A",
              dob: g?.dob || null,
              age: gg.age || g?.age || null,
              gender: g?.gender || "Not Specified",
              nationality: gg.nationality || g?.nationality || "Indian",
              idType: gg.id_type || g?.id_type || "N/A",
              idNumberMasked: gg.id_number_masked || g?.id_number_masked || "N/A",
              idNumberFull: includeFullId ? decryptIdNumber(gg.id_number_encrypted || g?.id_number_encrypted) : null,
              idPhotoCroppedUrl: g?.id_photo_cropped_url || null,
              idPhotoOriginalUrl: g?.id_photo_original_url || null,
              role: gg.is_lead ? "Lead" : "Guest",
              isUnder18: Boolean(gg.guest_category === "child")
            };
          });
        } else if (gb?.lead_guest_id) {
          const g = guests.find(gst => gst.id === gb.lead_guest_id);
          if (g) {
            guestDetails.push({
              guestId: g.id,
              name: g.full_name || "Guest",
              mobile: g.mobile || "N/A",
              dob: g.dob || null,
              age: g.age || null,
              gender: g.gender || "Not Specified",
              nationality: g.nationality || "Indian",
              idType: g.id_type || "N/A",
              idNumberMasked: g.id_number_masked || (g.id_number_encrypted ? "••••••••" : "N/A"),
              idNumberFull: includeFullId ? decryptIdNumber(g.id_number_encrypted) : null,
              idPhotoCroppedUrl: g.id_photo_cropped_url || null,
              idPhotoOriginalUrl: g.id_photo_original_url || null,
              role: "Lead",
              isUnder18: g.age !== null && g.age !== undefined ? Number(g.age) < 18 : false
            });
          }
        }
      }
    }
  }

  return guestDetails;
}

// 6. Guest Register & ID Vault Historical Archive (Police Register)
reportsRouter.get("/guest-register", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const search = (req.query.search as string || "").trim().toLowerCase();

  const stays = db.getStays();
  const includeFullId = ["owner", "manager"].includes(String(req.user?.role || "").toLowerCase());

  let register = stays.map(stay => {
    const guestDetails = resolveStayGuestDetails(stay, includeFullId);
    const lead = guestDetails.find(g => g.role === "Lead") || guestDetails[0];

    return {
      stayId: stay.id,
      roomNumber: stay.room_number,
      checkInDate: stay.check_in_date,
      checkOutDate: stay.check_out_date,
      status: stay.status,
      rentPerNightPaise: stay.rent_per_night_paise,
      createdAt: stay.created_at,
      leadGuestName: lead?.name || "Guest",
      leadGuestMobile: lead?.mobile || "N/A",
      occupantsCount: guestDetails.length,
      occupants: guestDetails
    };
  });

  if (startDate) {
    register = register.filter(r => r.checkInDate >= startDate);
  }
  if (endDate) {
    register = register.filter(r => r.checkInDate <= endDate);
  }

  if (search) {
    register = register.filter(r =>
      r.roomNumber.toLowerCase().includes(search) ||
      r.leadGuestName.toLowerCase().includes(search) ||
      r.leadGuestMobile.includes(search) ||
      r.occupants.some(o =>
        o.name.toLowerCase().includes(search) ||
        o.mobile.includes(search) ||
        (o.idNumberMasked && o.idNumberMasked.toLowerCase().includes(search)) ||
        (o.idNumberFull && o.idNumberFull.toLowerCase().includes(search))
      )
    );
  }

  register.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  res.json({
    success: true,
    totalCount: register.length,
    register
  });
});

// 7. Export Police Guest Register CSV
reportsRouter.get("/guest-register/export-csv", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const search = (req.query.search as string || "").trim().toLowerCase();

  const stays = db.getStays();
  const includeFullId = ["owner", "manager"].includes(String(req.user?.role || "").toLowerCase());

  let register = stays.map(stay => {
    const guestDetails = resolveStayGuestDetails(stay, includeFullId).map(occ => ({
      ...occ,
      dob: occ.dob || "N/A",
      age: occ.age !== null && occ.age !== undefined ? String(occ.age) : "N/A"
    }));
    const lead = guestDetails.find(g => g.role === "Lead") || guestDetails[0];
    return {
      stayId: stay.id,
      roomNumber: stay.room_number,
      checkInDate: stay.check_in_date,
      checkOutDate: stay.check_out_date,
      status: stay.status,
      leadGuestName: lead?.name || "Guest",
      leadGuestMobile: lead?.mobile || "N/A",
      occupants: guestDetails
    };
  });

  if (startDate) register = register.filter(r => r.checkInDate >= startDate);
  if (endDate) register = register.filter(r => r.checkInDate <= endDate);
  if (search) {
    register = register.filter(r =>
      r.roomNumber.toLowerCase().includes(search) ||
      r.leadGuestName.toLowerCase().includes(search) ||
      r.leadGuestMobile.includes(search) ||
      r.occupants.some(o =>
        o.name.toLowerCase().includes(search) ||
        o.mobile.includes(search) ||
        (o.idNumberMasked && o.idNumberMasked.toLowerCase().includes(search)) ||
        (o.idNumberFull && o.idNumberFull.toLowerCase().includes(search))
      )
    );
  }

  const headers = [
    "Stay ID",
    "Room No",
    "Check-In Date",
    "Check-Out Date",
    "Stay Status",
    "Guest Name",
    "Role",
    "Age/DOB",
    "Gender",
    "Nationality",
    "Mobile",
    "ID Document Type",
    "ID Number"
  ];

  const rows: string[] = [];
  register.forEach(r => {
    r.occupants.forEach(occ => {
      rows.push([
        csvCell(r.stayId),
        csvCell(r.roomNumber),
        csvCell(r.checkInDate),
        csvCell(r.checkOutDate),
        csvCell(r.status),
        csvCell(occ.name),
        csvCell(occ.role),
        csvCell(occ.dob || occ.age),
        csvCell(occ.gender),
        csvCell(occ.nationality),
        csvCell(occ.mobile),
        csvCell(occ.idType),
        csvCell(occ.idNumberFull || occ.idNumberMasked)
      ].join(","));
    });
  });

  const csvContent = CSV_BOM + [headers.join(","), ...rows].join("\r\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="CoastalView_Police_Guest_Register_${startDate || "all"}_${endDate || "all"}.csv"`);
  res.status(200).send(csvContent);
});

// 8. Stream Private ID Vault Image (Owner & Manager Only with Sandbox & Audit Logging)
reportsRouter.get("/vault-image", (req: Request, res: Response) => {
  const fileKey = req.query.fileKey as string;
  if (!fileKey) {
    return res.status(400).json({ success: false, error: "fileKey parameter is required." });
  }

  const rootVaultDir = path.resolve(process.cwd(), "vault");
  let relativePath = fileKey.replace(/^(ID-Vault\/|vault\/)/, "");
  const targetPath = path.resolve(rootVaultDir, relativePath);

  if (!targetPath.startsWith(rootVaultDir)) {
    return res.status(403).json({ success: false, error: "Access denied. Path outside vault sandbox." });
  }

  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    return res.status(404).json({ success: false, error: "Image file not found in vault." });
  }

  logAudit({
    userId: req.user?.id,
    action: "vault:image_viewed",
    entityType: "vault_document",
    entityId: relativePath,
    reason: `Owner/Manager viewed ID vault image: ${relativePath}`,
    ipAddress: req.ip
  });

  const ext = path.extname(targetPath).toLowerCase();
  const normRel = relativePath.replace(/\\/g, "/");
  const matchedMemberDoc = ext === ".bin"
    ? (db.data.memberDocuments || []).find((d: any) =>
        normRel.endsWith(String(d.storage_key || "").replace(/\\/g, "/"))
      )
    : null;
  const mimeType =
    matchedMemberDoc?.mime_type ||
    (ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg");

  res.setHeader("Content-Type", mimeType);
  res.setHeader("Cache-Control", "private, no-cache, no-store, must-revalidate");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const readStream = fs.createReadStream(targetPath);
  readStream.pipe(res);
});

reportsRouter.get("/hourly-stays", (req: Request, res: Response) => {
  const role = String((req as any).user?.role || "").toLowerCase();
  if (!["owner", "manager", "reception"].includes(role)) {
    return res.status(403).json({ error: "Access denied" });
  }
  const today = new Date().toISOString().split("T")[0];
  const fromDate = (req.query.fromDate as string) || today;
  const toDate = (req.query.toDate as string) || today;
  const report = db.getHourlyStayReport(fromDate, toDate);
  res.json(report);
});

reportsRouter.get("/hourly-stays/export-csv", (req: Request, res: Response) => {
  const role = String((req as any).user?.role || "").toLowerCase();
  if (!["owner", "manager", "reception"].includes(role)) {
    return res.status(403).json({ error: "Access denied" });
  }
  const today = new Date().toISOString().split("T")[0];
  const fromDate = (req.query.fromDate as string) || today;
  const toDate = (req.query.toDate as string) || today;
  const report = db.getHourlyStayReport(fromDate, toDate);

  const lines = [
    "Section,Key,Stays,HoursSold,RevenueINR",
    `Summary,Total,${report.totalHourlyStays},${report.totalHoursSold},${(report.totalRevenuePaise / 100).toFixed(2)}`,
    ...report.byDay.map(d => `ByDay,${d.date},${d.stays},${d.hoursSold},${(d.revenuePaise / 100).toFixed(2)}`),
    ...report.byRoom.map(r => `ByRoom,${r.roomNumber},${r.stays},${r.hoursSold},${(r.revenuePaise / 100).toFixed(2)}`)
  ];

  const csvContent = CSV_BOM + lines.join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="hourly-stays-${fromDate}-to-${toDate}.csv"`);
  res.send(csvContent);
});

reportsRouter.get("/hourly-stays/export-pdf", async (req: Request, res: Response) => {
  const role = String((req as any).user?.role || "").toLowerCase();
  if (!["owner", "manager", "reception"].includes(role)) {
    return res.status(403).json({ error: "Access denied" });
  }
  const today = new Date().toISOString().split("T")[0];
  const fromDate = (req.query.fromDate as string) || today;
  const toDate = (req.query.toDate as string) || today;
  const report = db.getHourlyStayReport(fromDate, toDate);

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>Hourly Stay Report (${escapeHtml(fromDate)} to ${escapeHtml(toDate)})</title>
<style>
  body{font-family:Arial,sans-serif;padding:28px;color:#1e293b;font-size:11px}
  h1{color:#14307a;font-size:18px;margin:0 0 4px}
  .sub{color:#475569;margin-bottom:14px}
  table{width:100%;border-collapse:collapse;margin-top:10px;margin-bottom:14px}
  th{background:#14307a;color:#fff;text-align:left;padding:6px 8px;font-size:10px}
  td{border-bottom:1px solid #e2e8f0;padding:6px 8px}
  .num{text-align:right;font-family:monospace}
  h2{font-size:12px;color:#14307a;margin:14px 0 4px;border-bottom:1px solid #cbd5e1;padding-bottom:2px}
</style>
</head><body>
<h1>Hourly Stay (Day-Use) Report</h1>
<div class="sub">Period: <b>${escapeHtml(fromDate)}</b> to <b>${escapeHtml(toDate)}</b></div>
<p>Total Hourly Stays: <strong>${report.totalHourlyStays}</strong> | Hours Sold: <strong>${report.totalHoursSold}</strong> | Total Revenue: <strong>${fmtRs(report.totalRevenuePaise)}</strong> | Avg/Hour: <strong>${fmtRs(report.averagePricePerHourPaise)}</strong></p>
<p>Extensions: ${report.extensionsCount} | Overdue: ${report.overdueCount} | Conversions to Overnight: ${report.conversionsToOvernightCount}</p>
<p>Reconciled Invoices: ${fmtRs(report.reconciledInvoiceTotalPaise)} | Reconciled Payments: ${fmtRs(report.reconciledPaymentTotalPaise)}</p>
<h2>By Day</h2>
<table><thead><tr><th>Date</th><th class="num">Stays</th><th class="num">Hours Sold</th><th class="num">Revenue</th></tr></thead><tbody>${report.byDay.map(d => `<tr><td>${escapeHtml(d.date)}</td><td class="num">${d.stays}</td><td class="num">${d.hoursSold}</td><td class="num">${fmtRs(d.revenuePaise)}</td></tr>`).join("")}</tbody></table>
<h2>By Room</h2>
<table><thead><tr><th>Room</th><th class="num">Stays</th><th class="num">Hours Sold</th><th class="num">Revenue</th></tr></thead><tbody>${report.byRoom.map(r => `<tr><td>${escapeHtml(r.roomNumber)}</td><td class="num">${r.stays}</td><td class="num">${r.hoursSold}</td><td class="num">${fmtRs(r.revenuePaise)}</td></tr>`).join("")}</tbody></table>
</body></html>`;

  try {
    const pdfBuffer = await generatePdfFromHtml(html, { format: "A4" });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="Hourly_Stays_${fromDate}_to_${toDate}.pdf"`);
    res.status(200).send(pdfBuffer);
  } catch (err: any) {
    res.status(500).json({ error: `Failed to generate Hourly Stays PDF: ${err.message}` });
  }
});
