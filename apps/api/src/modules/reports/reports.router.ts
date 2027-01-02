import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { requireAuth, requirePermission, requireRole } from "../../middleware/auth.js";
import { PermissionCode } from "@coastal-view/shared";
import { createEncryptedBackup, listBackups, restoreEncryptedBackup } from "../../services/backup.service.js";
import { logAudit } from "../audit/audit.service.js";
import { generatePdfFromHtml } from "../printing/pdf-generator.service.js";
import { buildAccountantTaxTreatmentReport } from "../printing/tax-treatment-bill.service.js";
import {
  buildMonthlyPnlCsv,
  buildMonthlyPnlPdfBuffer,
  resolvePnlMonth
} from "./pnl-export.service.js";
import { formatIstDateIso } from "../../utils/ist.js";
import { mapReportExclusionToDto } from "./report-exclusions.router.js";
import {
  getReportsLockSettings,
  getReportsLockStatus,
  lockReportsForSession,
  requestReportsUnlockOtp,
  requireReportsUnlocked,
  updateReportsLockSettings,
  verifyOwnerAuthForLockSettings,
  verifyReportsUnlockOtp
} from "./reports-lock.service.js";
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

// 0. Reports OTP Lock Status, Unlock, Lock & Owner Settings
reportsRouter.get("/lock-status", (req: Request, res: Response) => {
  res.json({ success: true, ...getReportsLockStatus(req, db, Date.now()) });
});

reportsRouter.post("/unlock/request-otp", async (req: Request, res: Response) => {
  const result = await requestReportsUnlockOtp(req);
  res.status(result.statusCode).json(result.body);
});

reportsRouter.post("/unlock/verify-otp", async (req: Request, res: Response) => {
  const result = await verifyReportsUnlockOtp(req, req.body?.otp);
  res.status(result.statusCode).json(result.body);
});

reportsRouter.post("/lock", async (req: Request, res: Response) => {
  await lockReportsForSession(req, db);
  res.json({ success: true, ...getReportsLockStatus(req, db, Date.now()) });
});

reportsRouter.get("/lock-settings", requireRole(["owner"]), (_req: Request, res: Response) => {
  res.json({ success: true, settings: getReportsLockSettings(db) });
});

reportsRouter.put("/lock-settings", requireRole(["owner"]), async (req: Request, res: Response) => {
  const { currentPassword, totpCode, enabled, ownerEmail, unlockDurationMinutes, requireOtpForOwnerToo } = req.body || {};
  const authCheck = await verifyOwnerAuthForLockSettings(req.user!.id, { currentPassword, totpCode }, db);
  if (!authCheck.ok) {
    return res.status(401).json({ error: authCheck.error });
  }
  const updated = updateReportsLockSettings(
    { enabled, ownerEmail, unlockDurationMinutes, requireOtpForOwnerToo },
    req.user!.id,
    db
  );
  if (!updated.success) {
    return res.status(400).json({ error: updated.error });
  }
  db.save();
  await flushPostgresWrites(db, { timeoutMs: 2_000 }).catch(() => {});
  res.json({ success: true, settings: updated.settings });
});

// Enforce Owner OTP unlock before ANY report data, CSV, PDF, vault image, or backup endpoint
reportsRouter.use(requireReportsUnlocked);

// 1. Daily Manager Flash Report
reportsRouter.get("/daily-flash", (req: Request, res: Response) => {
  const date = req.query.date as string | undefined;
  const dateStr = date || formatIstDateIso(Date.now());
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

// 3c. Checkout Invoices Archive Report (Automatically Saved on Guest Checkout)
reportsRouter.get("/exclusions", (_req: Request, res: Response) => {
  const active = db.getActiveReportExclusions();
  res.json({
    success: true,
    activeCount: active.length,
    totalExcludedPaise: active.reduce((s, e) => s + Number(e.excluded_amount_paise || 0), 0),
    exclusions: db.getReportExclusions().slice().reverse().map(mapReportExclusionToDto)
  });
});

reportsRouter.get("/checkout-invoices", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const search = req.query.search as string | undefined;
  const includeExcluded = String(req.query.includeExcluded || "").toLowerCase() === "true";
  const report = db.getCheckoutInvoicesReport(startDate, endDate, search);
  const exportInvoices = includeExcluded
    ? report.invoices
    : report.invoices.filter((inv: any) => !inv.excludedFromReport);
  res.json({ success: true, report });
});

// Owner-only: delete mistaken checkout invoice and adjust sales/collections/booking cleanly
reportsRouter.delete("/checkout-invoices/:invoiceId", requireRole(["owner"]), async (req: Request, res: Response) => {
  const invoiceId = Array.isArray(req.params.invoiceId) ? req.params.invoiceId[0] : String(req.params.invoiceId);
  const { mode = "delete_booking", reason } = req.body || {};

  try {
    const result = db.deleteCheckoutInvoice(invoiceId, {
      mode: mode === "revert_booking" ? "revert_booking" : "delete_booking",
      reason: typeof reason === "string" ? reason : undefined
    });

    logAudit({
      userId: req.user?.id,
      action: "invoice:mistaken_checkout_deleted",
      entityType: "invoice",
      entityId: result.deletedInvoiceId,
      reason: `${typeof reason === "string" && reason.trim() ? reason.trim() : "Mistaken checkout removed"} — ${result.invoiceNumber} (Mode: ${result.mode}, Receipt removed: ₹${(result.removedReceiptPaise / 100).toFixed(2)})`
    });

    await flushPostgresWrites(db, { timeoutMs: 2500 });

    res.json({
      ...result,
      message: `Deleted mistaken checkout ${result.invoiceNumber} and adjusted sales reports.`
    });
  } catch (err: any) {
    const msg = err?.message || "Failed to delete checkout invoice.";
    res.status(msg.toLowerCase().includes("not found") ? 404 : 400).json({ error: msg });
  }
});

reportsRouter.get("/checkout-invoices/export-csv", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const search = req.query.search as string | undefined;
  const includeExcluded = String(req.query.includeExcluded || "").toLowerCase() === "true";
  const report = db.getCheckoutInvoicesReport(startDate, endDate, search);
  const exportInvoices = includeExcluded
    ? report.invoices
    : report.invoices.filter((inv: any) => !inv.excludedFromReport);

  const headers = [
    "Invoice Number",
    "Invoice Date",
    "Checkout Type",
    "Stay Type",
    "Guest / Company",
    "Mobile",
    "Customer GSTIN",
    "Room(s)",
    "Check-In Date",
    "Check-Out Date",
    "Nights",
    "Subtotal (INR)",
    "CGST (INR)",
    "SGST (INR)",
    "Total GST (INR)",
    "Invoice Total (INR)",
    "Advance Paid (INR)",
    "Checkout Receipt (INR)",
    "Payment Mode",
    "Payment Status",
    "Settled By"
  ];

  const rows = exportInvoices.map(inv => [
    csvCell(inv.invoiceNumber),
    csvCell(inv.invoiceDate),
    csvCell(inv.checkoutType),
    csvCell(inv.stayType),
    csvCell(inv.guestName),
    csvCell(inv.customerMobile || "N/A"),
    csvCell(inv.customerGstin || "N/A"),
    csvCell(inv.roomNumber || inv.totalRooms),
    csvCell(inv.checkInDate),
    csvCell(inv.checkOutDate),
    inv.nights,
    (inv.subtotalPaise / 100).toFixed(2),
    (inv.cgstPaise / 100).toFixed(2),
    (inv.sgstPaise / 100).toFixed(2),
    (inv.totalTaxPaise / 100).toFixed(2),
    ((inv.grossTotalPaise ?? (inv.subtotalPaise + inv.totalTaxPaise)) / 100).toFixed(2),
    (inv.advancePaise / 100).toFixed(2),
    (inv.totalReceiptPaise / 100).toFixed(2),
    csvCell(inv.paymentMode),
    csvCell(inv.paymentStatus),
    csvCell(inv.settledByName || "Staff")
  ].join(","));

  const csvContent = CSV_BOM + [headers.join(","), ...rows].join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="CoastalView_Checkout_Invoices_${report.startDate}_${report.endDate}.csv"`);
  res.status(200).send(csvContent);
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

// 4b. Combined Total Sales Report (Hotel Invoices + Direct Dine-In/Takeaway POS + Open Room Service)
function buildTotalSalesSummary(startDate?: string, endDate?: string) {
  const sDate = startDate || "2026-01-01";
  const eDate = endDate || "2026-12-31";
  const gst = db.getGstComplianceReport(sDate, eDate);
  const pos = db.getPosAnalytics(sDate, eDate);

  const validInvoices = db.getInvoices().filter(i => i.status !== "cancelled" && i.status !== "voided");
  const invoicedStayIds = new Set(
    validInvoices
      .map(i => i.stay_id)
      .filter((sid): sid is string => Boolean(sid))
  );
  const invoicedGroupIds = new Set(
    validInvoices.map((i: any) => i.group_booking_id).filter((gid: any): gid is string => Boolean(gid))
  );
  for (const st of db.data.stays || []) {
    if ((st as any).group_booking_id && invoicedGroupIds.has((st as any).group_booking_id)) {
      invoicedStayIds.add(st.id);
    }
  }

  const normalizeDate = (rawDate: string): string => {
    if (!rawDate) return "";
    if (rawDate.includes(".")) {
      const parts = rawDate.split(".");
      if (parts.length === 3) {
        return `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
      }
    }
    if (rawDate.includes("T")) {
      const ms = new Date(rawDate).getTime();
      return Number.isNaN(ms) ? rawDate.split("T")[0] : formatIstDateIso(ms);
    }
    return rawDate.slice(0, 10);
  };

  const ordersInRange = db.getOrders().filter(o => {
    if (["cancelled", "rejected"].includes(String(o.status || "").toLowerCase())) return false;
    if ((o as any).is_merged || (o as any).is_unoccupied_room_request) return false;
    if (String(o.payment_status || "").toLowerCase() === "waived") return false;
    if (db.isOrderExcludedFromReports(o)) return false;
    const ms = new Date(o.created_at).getTime();
    const d = Number.isNaN(ms) ? o.created_at.split("T")[0] : formatIstDateIso(ms);
    return d >= sDate && d <= eDate;
  });

  const directPosOrders = ordersInRange.filter(o => {
    if (o.target_type === "room") return false;
    const st = String(o.status || "").toLowerCase();
    const ps = String(o.payment_status || "").toLowerCase();
    return st === "settled" || ps.startsWith("paid");
  });
  const directPosTaxablePaise = directPosOrders.reduce((s, o) => s + Number(o.subtotal_paise || 0), 0);
  const directPosGstPaise = directPosOrders.reduce((s, o) => s + Number(o.tax_paise || 0), 0);

  const openRoomOrders = ordersInRange.filter(
    o => o.target_type === "room" && (!o.stay_id || !invoicedStayIds.has(o.stay_id))
  );
  const openRoomServiceCount = openRoomOrders.length;
  const openRoomServicePaise = openRoomOrders.reduce((s, o) => s + Number(o.total_paise || 0), 0);
  const openRoomServiceTaxablePaise = openRoomOrders.reduce((s, o) => s + Number(o.subtotal_paise || 0), 0);
  const openRoomServiceGstPaise = openRoomOrders.reduce((s, o) => s + Number(o.tax_paise || 0), 0);

  const hotelInvoicesGrandTotalPaise = gst.totals.grandTotalPaise || 0;
  const directPosRevenuePaise = pos.directDineInRevenuePaise || 0;
  const combinedTotalSalesPaise =
    hotelInvoicesGrandTotalPaise + directPosRevenuePaise + openRoomServicePaise;
  const totalGstCollectedPaise =
    (gst.totals.totalGstPaise || 0) + directPosGstPaise + openRoomServiceGstPaise;
  const totalTaxableRevenuePaise =
    (gst.totals.totalTaxablePaise || 0) + directPosTaxablePaise + openRoomServiceTaxablePaise;

  const dayMap = new Map<
    string,
    {
      date: string;
      hotelInvoicesCount: number;
      hotelInvoicesPaise: number;
      directPosCount: number;
      directPosPaise: number;
      openRoomServicePaise: number;
      totalSalesPaise: number;
    }
  >();
  const ensureDay = (date: string) => {
    let row = dayMap.get(date);
    if (!row) {
      row = {
        date,
        hotelInvoicesCount: 0,
        hotelInvoicesPaise: 0,
        directPosCount: 0,
        directPosPaise: 0,
        openRoomServicePaise: 0,
        totalSalesPaise: 0
      };
      dayMap.set(date, row);
    }
    return row;
  };

  for (const inv of gst.invoices) {
    const d = normalizeDate(inv.invoiceDate) || sDate;
    const row = ensureDay(d);
    row.hotelInvoicesCount += 1;
    row.hotelInvoicesPaise += inv.totalInvoicePaise || 0;
    row.totalSalesPaise += inv.totalInvoicePaise || 0;
  }

  for (const ord of directPosOrders) {
    const ms = new Date(ord.created_at).getTime();
    const d = Number.isNaN(ms) ? ord.created_at.split("T")[0] : formatIstDateIso(ms);
    const row = ensureDay(d);
    row.directPosCount += 1;
    row.directPosPaise += Number(ord.total_paise || 0);
    row.totalSalesPaise += Number(ord.total_paise || 0);
  }
  for (const ord of openRoomOrders) {
    const ms = new Date(ord.created_at).getTime();
    const d = Number.isNaN(ms) ? ord.created_at.split("T")[0] : formatIstDateIso(ms);
    const row = ensureDay(d);
    row.openRoomServicePaise += Number(ord.total_paise || 0);
    row.totalSalesPaise += Number(ord.total_paise || 0);
  }

  const dailyBreakdown = Array.from(dayMap.values()).sort((a, b) => b.date.localeCompare(a.date));

  const excludedInRange = validInvoices.filter(inv => {
    if (!db.isInvoiceExcludedFromReports(inv)) return false;
    const d = normalizeDate(inv.invoice_date || inv.created_at || "");
    return !sDate || !eDate || (d >= sDate && d <= eDate);
  });
  const excludedTotalPaise = excludedInRange.reduce(
    (sum, inv) => {
      const tax =
        (inv as any).total_tax_paise !== undefined && (inv as any).total_tax_paise !== null
          ? Number((inv as any).total_tax_paise || 0)
          : Number(inv.cgst_paise || 0) + Number(inv.sgst_paise || 0) + Number((inv as any).igst_paise || 0);
      return (
        sum +
        Math.max(
          Number(inv.subtotal_paise || 0) + tax + Number((inv as any).round_off_paise || 0),
          Number((inv as any).total_receipt_paise ?? inv.total_paise ?? 0)
        )
      );
    },
    0
  );

  return {
    startDate: sDate,
    endDate: eDate,
    excludedSummary: {
      count: excludedInRange.length,
      totalPaise: excludedTotalPaise
    },
    hotelInvoices: {
      count: gst.invoices.length,
      accommodationTaxablePaise: gst.totals.accommodationTaxablePaise || 0,
      billedFoodTaxablePaise: gst.totals.foodTaxablePaise || 0,
      totalGstPaise: gst.totals.totalGstPaise || 0,
      grandTotalPaise: hotelInvoicesGrandTotalPaise
    },
    directPos: {
      count: pos.directDineInCount || 0,
      taxablePaise: directPosTaxablePaise,
      gstPaise: directPosGstPaise,
      revenuePaise: directPosRevenuePaise
    },
    roomService: {
      totalCount: pos.roomServiceCount || 0,
      totalRevenuePaise: pos.roomServiceRevenuePaise || 0,
      openUnbilledCount: openRoomServiceCount,
      openUnbilledPaise: openRoomServicePaise
    },
    combined: {
      realizedSalesPaise: hotelInvoicesGrandTotalPaise + directPosRevenuePaise,
      grandTotalSalesPaise: combinedTotalSalesPaise,
      totalTaxableRevenuePaise,
      totalFoodAndBeveragePaise: pos.totalRevenuePaise || 0,
      totalAccommodationPaise: gst.totals.accommodationTaxablePaise || 0,
      totalGstCollectedPaise
    },
    dailyBreakdown
  };
}

reportsRouter.get("/total-sales", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const report = buildTotalSalesSummary(startDate, endDate);
  res.json({ success: true, report });
});

reportsRouter.get("/total-sales/export-csv", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const r = buildTotalSalesSummary(startDate, endDate);
  const headers = [
    "Date",
    "Hotel Invoices (#)",
    "Hotel Invoices Total (INR)",
    "Direct POS Orders (#)",
    "Direct POS Sales (INR)",
    "Open Room Service (INR)",
    "Total Sales (INR)"
  ];
  const rows = r.dailyBreakdown.map(d => [
    csvCell(d.date),
    d.hotelInvoicesCount,
    (d.hotelInvoicesPaise / 100).toFixed(2),
    d.directPosCount,
    (d.directPosPaise / 100).toFixed(2),
    (d.openRoomServicePaise / 100).toFixed(2),
    (d.totalSalesPaise / 100).toFixed(2)
  ].join(","));
  const totalRow = [
    csvCell("TOTAL"),
    r.hotelInvoices.count,
    (r.hotelInvoices.grandTotalPaise / 100).toFixed(2),
    r.directPos.count,
    (r.directPos.revenuePaise / 100).toFixed(2),
    (r.roomService.openUnbilledPaise / 100).toFixed(2),
    (r.combined.grandTotalSalesPaise / 100).toFixed(2)
  ].join(",");
  const csvContent = CSV_BOM + [headers.join(","), ...rows, totalRow].join("\r\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="CoastalView_Total_Sales_${r.startDate}_${r.endDate}.csv"`);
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

function memberVaultUrls(memberId: string, memberDocs: any[]): { cropped: string | null; original: string | null } {
  const docs = memberDocs.filter((d: any) => d.member_id === memberId);
  if (docs.length === 0) return { cropped: null, original: null };
  const frontDoc = docs.find((d: any) => String(d.doc_type || "").includes("front")) || docs[0];
  const backDoc = docs.find((d: any) => d.id !== frontDoc?.id);
  const toVaultKey = (doc: any) =>
    doc?.storage_key ? `group-members/${String(doc.storage_key).replace(/\\/g, "/")}` : null;
  const cropped = toVaultKey(frontDoc);
  const original = toVaultKey(backDoc) || cropped;
  return { cropped, original };
}

function normGuestName(val: string | null | undefined): string {
  return String(val || "").trim().toLowerCase();
}

function resolveStayGuestDetails(stay: any, includeFullId = false) {
  const guests = db.getGuests();
  const occupants = db.data.stayOccupants || [];
  const stayOccs = occupants.filter(o => o.stay_id === stay.id);

  const groupRoom = (db.data.groupRooms || []).find(
    (r: any) =>
      r.stay_id === stay.id ||
      (stay.group_booking_id &&
        r.group_booking_id === stay.group_booking_id &&
        (r.room_id === stay.room_id || String(r.room_number) === String(stay.room_number)))
  );
  const groupId = stay.group_booking_id || groupRoom?.group_booking_id || null;
  const gb = groupId ? (db.data.groupBookings || []).find((g: any) => g.id === groupId) as any : undefined;

  const allGroupMembers = groupId
    ? (db.data.groupMembers || []).filter((m: any) => m.group_booking_id === groupId)
    : [];
  const roomMembers = allGroupMembers.filter(
    (m: any) =>
      (groupRoom && m.group_room_id === groupRoom.id) ||
      (stay.room_id && m.room_id === stay.room_id) ||
      (stay.room_number && m.room_number && String(m.room_number) === String(stay.room_number))
  );
  const memberDocs = db.data.memberDocuments || [];

  const allGroupGuests = groupId
    ? (db.data.groupGuests || []).filter((gg: any) => gg.group_booking_id === groupId)
    : [];
  const roomGroupGuests = allGroupGuests.filter(
    (gg: any) =>
      (groupRoom && gg.group_room_id === groupRoom.id) ||
      (gg.room_number && stay.room_number && String(gg.room_number) === String(stay.room_number))
  );

  const onlineBooking = stay.reservation_id
    ? (db.data.onlineBookingRequests || []).find((ob: any) => ob.assigned_reservation_id === stay.reservation_id)
    : undefined;
  const obGuests = onlineBooking
    ? (db.data.bookingGuests || []).filter((bg: any) => bg.booking_request_id === onlineBooking.id)
    : [];
  const obDocs = db.data.bookingIdDocuments || [];

  const findMatchingMember = (guestId: string | null | undefined, name: string, mobile?: string | null) => {
    const cleanName = normGuestName(name);
    const cleanMobile = mobile && mobile !== "N/A" ? String(mobile).trim() : "";
    const matchIn = (list: any[]) =>
      list.find(
        m =>
          (guestId && m.guest_id === guestId) ||
          (cleanMobile && m.mobile && String(m.mobile).trim() === cleanMobile && normGuestName(m.full_name) === cleanName) ||
          (cleanName && normGuestName(m.full_name) === cleanName)
      );
    return matchIn(roomMembers) || matchIn(allGroupMembers);
  };

  const findMatchingGroupGuest = (guestId: string | null | undefined, name: string, mobile?: string | null) => {
    const cleanName = normGuestName(name);
    const cleanMobile = mobile && mobile !== "N/A" ? String(mobile).trim() : "";
    const matchIn = (list: any[]) =>
      list.find(
        gg =>
          (guestId && gg.guest_id === guestId) ||
          (cleanMobile && gg.mobile && String(gg.mobile).trim() === cleanMobile && normGuestName(gg.full_name) === cleanName) ||
          (cleanName && normGuestName(gg.full_name) === cleanName)
      );
    return matchIn(roomGroupGuests) || matchIn(allGroupGuests);
  };

  const findMatchingOnlineDoc = (name: string) => {
    if (obGuests.length === 0) return null;
    const cleanName = normGuestName(name);
    const bg = obGuests.find((x: any) => normGuestName(x.name) === cleanName) || (obGuests.length === 1 ? obGuests[0] : null);
    if (!bg) return null;
    const doc = obDocs.find((d: any) => d.booking_guest_id === bg.id);
    return { bg, doc };
  };

  const buildUnifiedEntry = (opts: {
    guest?: any;
    member?: any;
    groupGuest?: any;
    role: string;
    occDob?: string | null;
    occIsUnder18?: boolean;
  }) => {
    const { guest, member, groupGuest, role, occDob, occIsUnder18 } = opts;
    const name = guest?.full_name || member?.full_name || groupGuest?.full_name || "Guest";
    const mobile = guest?.mobile || member?.mobile || groupGuest?.mobile || "N/A";
    const obMatch = findMatchingOnlineDoc(name);
    const bg = obMatch?.bg;
    const obDoc = obMatch?.doc;
    const mVault = member ? memberVaultUrls(member.id, memberDocs) : { cropped: null, original: null };

    const encrypted =
      guest?.id_number_encrypted ||
      member?.id_number_encrypted ||
      groupGuest?.id_number_encrypted ||
      obDoc?.id_number_encrypted ||
      null;
    const maskedRaw =
      guest?.id_number_masked ||
      member?.id_number_masked ||
      groupGuest?.id_number_masked ||
      obDoc?.id_number_masked ||
      null;
    const idNumberFull = includeFullId ? decryptIdNumber(encrypted) : null;
    const idNumberMasked = maskedRaw || (encrypted ? "••••••••" : "N/A");

    const rawIdType =
      (guest?.id_type && guest.id_type !== "N/A" ? guest.id_type : null) ||
      (member?.id_type && member.id_type !== "N/A" ? member.id_type : null) ||
      (groupGuest?.id_type && groupGuest.id_type !== "N/A" ? groupGuest.id_type : null) ||
      (obDoc?.id_type && obDoc.id_type !== "N/A" ? obDoc.id_type : null);
    const idType = rawIdType || (idNumberFull || (idNumberMasked && idNumberMasked !== "N/A") ? "ID Document" : "N/A");

    const dob = occDob || guest?.dob || member?.dob || groupGuest?.dob || bg?.date_of_birth || null;
    const age = guest?.age ?? member?.age ?? groupGuest?.age ?? bg?.age ?? null;
    const gender = guest?.gender || member?.gender || bg?.gender || "Not Specified";
    const nationality = guest?.nationality || member?.nationality || groupGuest?.nationality || bg?.nationality || "Indian";

    const idPhotoCroppedUrl =
      guest?.id_photo_cropped_url ||
      mVault.cropped ||
      obDoc?.vault_cropped_key ||
      groupGuest?.id_image_path ||
      null;
    const idPhotoOriginalUrl =
      guest?.id_photo_original_url ||
      mVault.original ||
      obDoc?.vault_original_key ||
      idPhotoCroppedUrl;

    return {
      guestId: guest?.id || member?.guest_id || member?.id || groupGuest?.guest_id || groupGuest?.id || null,
      name,
      mobile,
      dob,
      age,
      gender,
      nationality,
      idType,
      idNumberMasked,
      idNumberFull,
      idPhotoCroppedUrl,
      idPhotoOriginalUrl,
      role,
      isUnder18:
        occIsUnder18 !== undefined
          ? occIsUnder18
          : member
          ? Boolean(member.is_under_18 || member.guest_category === "child")
          : groupGuest
          ? Boolean(groupGuest.guest_category === "child")
          : age !== null && age !== undefined
          ? Number(age) < 18
          : false
    };
  };

  const guestDetails: any[] = stayOccs.map(occ => {
    const g = guests.find(gst => gst.id === occ.guest_id);
    const name = g?.full_name || "Unknown";
    const mobile = g?.mobile || null;
    return buildUnifiedEntry({
      guest: g,
      member: findMatchingMember(occ.guest_id, name, mobile),
      groupGuest: findMatchingGroupGuest(occ.guest_id, name, mobile),
      role: occ.role || "Guest",
      occDob: occ.dob || null,
      occIsUnder18: occ.is_under_18
    });
  });

  // Fallback 1: direct stay.guest_id
  if (guestDetails.length === 0 && stay.guest_id) {
    const g = guests.find(gst => gst.id === stay.guest_id);
    if (g) {
      guestDetails.push(
        buildUnifiedEntry({
          guest: g,
          member: findMatchingMember(g.id, g.full_name, g.mobile),
          groupGuest: findMatchingGroupGuest(g.id, g.full_name, g.mobile),
          role: "Lead"
        })
      );
    }
  }

  // Merge room-assigned Group Members & Rooming List guests (even if stayOccupants already existed)
  if (groupId) {
    const seenKeys = new Set(
      guestDetails.map(d => (d.guestId ? `id:${d.guestId}` : `name:${normGuestName(d.name)}`))
    );
    const seenNames = new Set(guestDetails.map(d => normGuestName(d.name)));

    for (const m of roomMembers) {
      const mKey = m.guest_id ? `id:${m.guest_id}` : `name:${normGuestName(m.full_name)}`;
      const mName = normGuestName(m.full_name);
      if (seenKeys.has(mKey) || (mName && seenNames.has(mName))) continue;
      const g = m.guest_id ? guests.find(gst => gst.id === m.guest_id) : undefined;
      guestDetails.push(
        buildUnifiedEntry({
          guest: g,
          member: m,
          groupGuest: findMatchingGroupGuest(m.guest_id, m.full_name, m.mobile),
          role: m.is_lead || guestDetails.length === 0 ? "Lead" : "Guest"
        })
      );
      seenKeys.add(mKey);
      if (mName) seenNames.add(mName);
    }

    for (const gg of roomGroupGuests) {
      const ggKey = gg.guest_id ? `id:${gg.guest_id}` : `name:${normGuestName(gg.full_name)}`;
      const ggName = normGuestName(gg.full_name);
      if (seenKeys.has(ggKey) || (ggName && seenNames.has(ggName))) continue;
      const g = gg.guest_id ? guests.find(gst => gst.id === gg.guest_id) : undefined;
      guestDetails.push(
        buildUnifiedEntry({
          guest: g,
          member: findMatchingMember(gg.guest_id, gg.full_name, gg.mobile),
          groupGuest: gg,
          role: gg.is_lead || guestDetails.length === 0 ? "Lead" : "Guest"
        })
      );
      seenKeys.add(ggKey);
      if (ggName) seenNames.add(ggName);
    }

    // Fallback 2: group lead guest if stay had no stayOccupants and no room members/guests
    if (guestDetails.length === 0) {
      const leadGuests = allGroupGuests.filter((gg: any) => gg.is_lead);
      if (leadGuests.length > 0) {
        for (const gg of leadGuests) {
          const g = gg.guest_id ? guests.find(gst => gst.id === gg.guest_id) : undefined;
          guestDetails.push(
            buildUnifiedEntry({
              guest: g,
              member: findMatchingMember(gg.guest_id, gg.full_name, gg.mobile),
              groupGuest: gg,
              role: "Lead"
            })
          );
        }
      } else if (gb?.lead_guest_id) {
        const g = guests.find(gst => gst.id === gb.lead_guest_id);
        if (g) {
          guestDetails.push(
            buildUnifiedEntry({
              guest: g,
              member: findMatchingMember(g.id, g.full_name, g.mobile),
              groupGuest: findMatchingGroupGuest(g.id, g.full_name, g.mobile),
              role: "Lead"
            })
          );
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

reportsRouter.get("/tax-treatment-summary", (req: Request, res: Response) => {
  const role = String((req as any).user?.role || "").toLowerCase();
  if (!["owner", "manager"].includes(role)) {
    return res.status(403).json({ error: "Access denied" });
  }
  const fromDate = req.query.fromDate as string | undefined;
  const toDate = req.query.toDate as string | undefined;
  const report = buildAccountantTaxTreatmentReport(fromDate, toDate);
  return res.json({ success: true, ...report });
});

reportsRouter.get("/tax-treatment-summary/export-csv", (req: Request, res: Response) => {
  const role = String((req as any).user?.role || "").toLowerCase();
  if (!["owner", "manager"].includes(role)) {
    return res.status(403).json({ error: "Access denied" });
  }
  const fromDate = req.query.fromDate as string | undefined;
  const toDate = req.query.toDate as string | undefined;
  const report = buildAccountantTaxTreatmentReport(fromDate, toDate);
  const rows: string[] = [
    ["Section", "Treatment / Rate", "Taxable (Rs)", "CGST (Rs)", "SGST (Rs)", "IGST (Rs)", "Total Tax (Rs)"].map(csvCell).join(",")
  ];
  for (const t of report.byTreatment) {
    rows.push(
      [
        "By Treatment",
        t.treatment,
        (t.taxablePaise / 100).toFixed(2),
        (t.cgstPaise / 100).toFixed(2),
        (t.sgstPaise / 100).toFixed(2),
        (t.igstPaise / 100).toFixed(2),
        (t.totalTaxPaise / 100).toFixed(2)
      ]
        .map(csvCell)
        .join(",")
    );
  }
  for (const r of report.byRate) {
    rows.push(
      [
        "By Rate",
        `${r.ratePercent}%`,
        (r.taxablePaise / 100).toFixed(2),
        (r.cgstPaise / 100).toFixed(2),
        (r.sgstPaise / 100).toFixed(2),
        (r.igstPaise / 100).toFixed(2),
        (r.totalTaxPaise / 100).toFixed(2)
      ]
        .map(csvCell)
        .join(",")
    );
  }
  rows.push(["Exempt Value", "exempt_nil", (report.exemptValuePaise / 100).toFixed(2), "0.00", "0.00", "0.00", "0.00"].map(csvCell).join(","));
  rows.push(["Nil-Rated Value", "0% taxable", (report.nilRatedValuePaise / 100).toFixed(2), "0.00", "0.00", "0.00", "0.00"].map(csvCell).join(","));
  rows.push(["Non-GST Pass-Through", "non_gst_pass_through", (report.nonGstValuePaise / 100).toFixed(2), "0.00", "0.00", "0.00", "0.00"].map(csvCell).join(","));

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="Tax_Treatment_Summary_${fromDate || "all"}_to_${toDate || "all"}.csv"`);
  res.send(CSV_BOM + rows.join("\n"));
});

// Monthly Profit & Loss Statement & GST ITC Summary (protected by requireReportsUnlocked)
reportsRouter.get("/pnl", requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const month = resolvePnlMonth(req.query.month);
  const pnl = db.getMonthlyPnl(month);
  res.json({ success: true, pnl });
});

reportsRouter.get("/pnl/export-csv", requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const { filename, csv } = buildMonthlyPnlCsv(req.query.month);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.status(200).send(csv);
});

reportsRouter.get("/pnl/export-pdf", requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  try {
    const { filename, buffer } = await buildMonthlyPnlPdfBuffer(req.query.month);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(200).send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: `Failed to generate P&L PDF: ${err.message}` });
  }
});
