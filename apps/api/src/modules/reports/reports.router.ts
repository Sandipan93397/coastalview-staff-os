import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { PermissionCode } from "@coastal-view/shared";
import { createEncryptedBackup, listBackups, restoreEncryptedBackup } from "../../services/backup.service.js";

export const reportsRouter = Router();

// Require authenticated user with REPORTS_VIEW permission
reportsRouter.use(requireAuth);
reportsRouter.use(requirePermission(PermissionCode.REPORTS_VIEW));

// 1. Daily Manager Flash Report
reportsRouter.get("/daily-flash", (req: Request, res: Response) => {
  const date = req.query.date as string | undefined;
  const report = db.getDailyFlashReport(date);
  res.json({ success: true, report });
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
    "Accommodation CGST 6% (INR)",
    "Accommodation SGST 6% (INR)",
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

  const csvContent = [headers.join(","), ...rows, sumRow].join("\r\n");

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="CoastalView_GST_Report_${startDate}_${endDate}.csv"`);
  res.status(200).send(csvContent);
});

// 4. Restaurant & POS Analytics
reportsRouter.get("/pos-analytics", (req: Request, res: Response) => {
  const startDate = req.query.startDate as string | undefined;
  const endDate = req.query.endDate as string | undefined;
  const analytics = db.getPosAnalytics(startDate, endDate);
  res.json({ success: true, analytics });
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
