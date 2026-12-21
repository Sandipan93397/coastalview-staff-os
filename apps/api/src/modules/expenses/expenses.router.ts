import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { formatIstDateIso } from "../../utils/ist.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { generatePdfFromHtml } from "../printing/pdf-generator.service.js";

export const expensesRouter = Router();

expensesRouter.use(requireAuth);
expensesRouter.use(requireRole(["owner", "manager"]));

const fmtRs = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// 1. Categories
expensesRouter.get("/categories", (_req: Request, res: Response) => {
  res.json({ success: true, categories: db.getExpenseCategories() });
});

expensesRouter.post("/categories", (req: Request, res: Response) => {
  const { name, description } = req.body;
  if (!name || typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ error: "Category name is required." });
  }
  try {
    const category = db.createExpenseCategory(name, description);
    logAudit({
      userId: req.user?.id,
      action: "expense_category:created",
      entityType: "expense_category",
      entityId: category.id,
      afterState: category,
      ipAddress: req.ip
    });
    res.status(201).json({ success: true, category });
  } catch (err: any) {
    res.status(409).json({ error: err.message });
  }
});

// 2. Vendors
expensesRouter.get("/vendors", (_req: Request, res: Response) => {
  res.json({ success: true, vendors: db.getExpenseVendors() });
});

expensesRouter.post("/vendors", (req: Request, res: Response) => {
  const { name, mobile, gstin, category } = req.body;
  if (!name || typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ error: "Vendor name is required." });
  }
  const vendor = db.createExpenseVendor({ name, mobile, gstin, category });
  logAudit({
    userId: req.user?.id,
    action: "expense_vendor:created",
    entityType: "expense_vendor",
    entityId: vendor.id,
    afterState: vendor,
    ipAddress: req.ip
  });
  res.status(201).json({ success: true, vendor });
});

// 3. Monthly P&L & GST Summary
expensesRouter.get("/pnl", (req: Request, res: Response) => {
  const month = typeof req.query.month === "string" && req.query.month ? req.query.month : undefined;
  const pnl = db.getMonthlyPnl(month);
  res.json({ success: true, pnl });
});

// 4. GST Summary CSV Export (Output GST vs Input ITC)
expensesRouter.get("/gst-summary/export-csv", (req: Request, res: Response) => {
  const month = (typeof req.query.month === "string" && req.query.month) || formatIstDateIso().slice(0, 7);
  const pnl = db.getMonthlyPnl(month);
  const expenses = db.getExpenses({ startDate: `${month}-01`, endDate: `${month}-31` });

  const lines = [
    ["Coastal View — Monthly GST & P&L Summary", `Month: ${month}`].join(","),
    "",
    ["Section", "Amount (INR)"].join(","),
    ["Accommodation Revenue (Taxable)", (pnl.revenue.accommodationPaise / 100).toFixed(2)].join(","),
    ["Restaurant Revenue (Taxable)", (pnl.revenue.restaurantPaise / 100).toFixed(2)].join(","),
    ["Total Revenue (Excl. GST)", (pnl.revenue.totalRevenuePaise / 100).toFixed(2)].join(","),
    ["Total Operating Expenses", (pnl.expenses.totalExpensesPaise / 100).toFixed(2)].join(","),
    ["Net Profit / Loss", (pnl.netProfitPaise / 100).toFixed(2)].join(","),
    "",
    ["GST Output (Collected on Invoices)", (pnl.gstSummary.outputGstPaise / 100).toFixed(2)].join(","),
    ["GST Input Tax Credit (Paid on Expenses)", (pnl.gstSummary.inputGstPaise / 100).toFixed(2)].join(","),
    ["Net GST Payable", (pnl.gstSummary.netGstPayablePaise / 100).toFixed(2)].join(","),
    "",
    ["Date", "Category", "Vendor", "Amount (INR)", "Input GST (INR)", "Payment Mode", "Description"].join(","),
    ...expenses.map(e =>
      [
        `"${e.date}"`,
        `"${e.category_name.replace(/"/g, '""')}"`,
        `"${e.vendor_name.replace(/"/g, '""')}"`,
        (e.amount_paise / 100).toFixed(2),
        ((e.gst_paise || 0) / 100).toFixed(2),
        `"${e.payment_mode}"`,
        `"${(e.description || "").replace(/"/g, '""')}"`
      ].join(",")
    )
  ];

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="PnL_GST_Summary_${month}.csv"`);
  res.status(200).send(lines.join("\r\n"));
});

// 5. GST Summary & Monthly P&L PDF Export
expensesRouter.get("/gst-summary/export-pdf", async (req: Request, res: Response) => {
  const month = (typeof req.query.month === "string" && req.query.month) || formatIstDateIso().slice(0, 7);
  const pnl = db.getMonthlyPnl(month);

  const html = `<!DOCTYPE html>
  <html><head><meta charset="utf-8" /><style>
    body { font-family: Arial, sans-serif; padding: 28px; color: #1e293b; font-size: 11px; }
    h1 { color: #14307a; font-size: 18px; margin: 0 0 4px; }
    .sub { color: #475569; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0 18px; }
    th { background: #14307a; color: #fff; text-align: left; padding: 6px 8px; font-size: 10px; }
    td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; }
    .num { text-align: right; font-family: monospace; }
    .tot { font-weight: bold; background: #f1f5f9; }
    h2 { font-size: 13px; color: #14307a; margin: 16px 0 6px; border-bottom: 1px solid #cbd5e1; padding-bottom: 2px; }
  </style></head><body>
    <h1>Monthly Profit &amp; Loss and GST Summary</h1>
    <div class="sub">Period: <b>${pnl.month}</b> | Invoices Issued: <b>${pnl.revenue.invoicesCount}</b> | Expenses Logged: <b>${pnl.expenses.count}</b></div>
    <h2>1. Revenue &amp; Profit Summary</h2>
    <table>
      <tbody>
        <tr><td>Accommodation Revenue (Taxable)</td><td class="num">${fmtRs(pnl.revenue.accommodationPaise)}</td></tr>
        <tr><td>Restaurant / F&amp;B Revenue (Taxable)</td><td class="num">${fmtRs(pnl.revenue.restaurantPaise)}</td></tr>
        <tr><td>Other / Extra Charges</td><td className="num" class="num">${fmtRs(pnl.revenue.extrasPaise)}</td></tr>
        <tr class="tot"><td>Total Revenue</td><td class="num">${fmtRs(pnl.revenue.totalRevenuePaise)}</td></tr>
        <tr><td>Less: Total Operating Expenses</td><td class="num">-${fmtRs(pnl.expenses.totalExpensesPaise)}</td></tr>
        <tr class="tot"><td>Net Profit / (Loss)</td><td class="num">${fmtRs(pnl.netProfitPaise)}</td></tr>
      </tbody>
    </table>
    <h2>2. Expenses by Category</h2>
    <table>
      <thead><tr><th>Category</th><th class="num">Entries</th><th class="num">Input GST</th><th class="num">Amount</th></tr></thead>
      <tbody>
        ${pnl.expenses.byCategory.map(c => `<tr><td>${c.categoryName}</td><td class="num">${c.count}</td><td class="num">${fmtRs(c.gstPaise)}</td><td class="num">${fmtRs(c.amountPaise)}</td></tr>`).join("")}
        ${pnl.expenses.byCategory.length === 0 ? `<tr><td colspan="4">No expenses logged for this month.</td></tr>` : ""}
      </tbody>
    </table>
    <h2>3. GST Summary (Output vs Input Tax Credit)</h2>
    <table>
      <tbody>
        <tr><td>Output GST (Collected on Invoices)</td><td class="num">${fmtRs(pnl.gstSummary.outputGstPaise)}</td></tr>
        <tr><td>Less: Input Tax Credit (GST on Expenses)</td><td class="num">-${fmtRs(pnl.gstSummary.inputGstPaise)}</td></tr>
        <tr class="tot"><td>Net GST Payable</td><td class="num">${fmtRs(pnl.gstSummary.netGstPayablePaise)}</td></tr>
      </tbody>
    </table>
  </body></html>`;

  try {
    const pdfBuffer = await generatePdfFromHtml(html, { format: "A4" });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="PnL_GST_Summary_${month}.pdf"`);
    res.status(200).send(pdfBuffer);
  } catch (err: any) {
    res.status(500).json({ error: `Failed to generate P&L PDF: ${err.message}` });
  }
});

// 6. List Expenses
expensesRouter.get("/", (req: Request, res: Response) => {
  const startDate = typeof req.query.startDate === "string" && req.query.startDate ? req.query.startDate : undefined;
  const endDate = typeof req.query.endDate === "string" && req.query.endDate ? req.query.endDate : undefined;
  const categoryId = typeof req.query.categoryId === "string" && req.query.categoryId ? req.query.categoryId : undefined;

  const expenses = db.getExpenses({ startDate, endDate, categoryId });
  res.json({ success: true, expenses });
});

// 7. Create Expense Entry (Integer Paise + Receipt Photo)
expensesRouter.post("/", (req: Request, res: Response) => {
  const {
    date,
    categoryId,
    vendorId,
    vendorName,
    amountPaise,
    gstPaise,
    itcEligible,
    paymentMode,
    receiptPhoto,
    description
  } = req.body;

  if (!date || !categoryId) {
    return res.status(400).json({ error: "date and categoryId are required." });
  }
  const amt = Number(amountPaise);
  if (!Number.isFinite(amt) || amt <= 0) {
    return res.status(400).json({ error: "amountPaise must be a positive integer." });
  }
  const gst = gstPaise !== undefined ? Number(gstPaise) : 0;
  if (!Number.isFinite(gst) || gst < 0) {
    return res.status(400).json({ error: "gstPaise must be non-negative." });
  }

  try {
    const expense = db.createExpense({
      date: String(date),
      categoryId: String(categoryId),
      vendorId: vendorId ? String(vendorId) : undefined,
      vendorName: vendorName ? String(vendorName) : undefined,
      amountPaise: Math.round(amt),
      gstPaise: Math.round(gst),
      paymentMode: ["cash", "upi", "card", "bank_transfer"].includes(paymentMode) ? paymentMode : "cash",
      receiptPhoto: receiptPhoto ? String(receiptPhoto) : null,
      description: description ? String(description) : "",
      createdBy: req.user?.id
    });
    if (itcEligible !== undefined) {
      (expense as any).itc_eligible = Boolean(itcEligible);
      db.save();
    }

    logAudit({
      userId: req.user?.id,
      action: "expense:created",
      entityType: "expense",
      entityId: expense.id,
      afterState: {
        date: expense.date,
        category: expense.category_name,
        vendor: expense.vendor_name,
        amountPaise: expense.amount_paise,
        gstPaise: expense.gst_paise
      },
      ipAddress: req.ip
    });

    res.status(201).json({ success: true, expense });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 8. Delete Expense Entry
expensesRouter.delete("/:id", (req: Request, res: Response) => {
  const id = String(req.params.id);
  const removed = db.deleteExpense(id);
  if (!removed) {
    return res.status(404).json({ error: "Expense entry not found." });
  }

  logAudit({
    userId: req.user?.id,
    action: "expense:deleted",
    entityType: "expense",
    entityId: id,
    beforeState: removed,
    ipAddress: req.ip
  });

  res.json({ success: true });
});
