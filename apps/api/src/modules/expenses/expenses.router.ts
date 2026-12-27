import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { requireReportsUnlocked } from "../reports/reports-lock.service.js";
import {
  buildExpensesOnlySummary,
  buildMonthlyPnlCsv,
  buildMonthlyPnlPdfBuffer,
  resolvePnlMonth
} from "../reports/pnl-export.service.js";

export const expensesRouter = Router();

expensesRouter.use(requireAuth);
expensesRouter.use(requireRole(["owner", "manager"]));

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

// 3. Expenses-Only Summary (sales, net profit, and GST intentionally omitted/masked)
expensesRouter.get("/summary", (req: Request, res: Response) => {
  const summary = buildExpensesOnlySummary(req.query.month);
  res.json({ success: true, summary });
});

// 4. Legacy Monthly P&L & GST Summary routes (moved to Reports; kept behind OTP gate for protection)
expensesRouter.get("/pnl", requireReportsUnlocked, (req: Request, res: Response) => {
  const month = resolvePnlMonth(req.query.month);
  const pnl = db.getMonthlyPnl(month);
  res.json({ success: true, pnl });
});

// 5. GST Summary CSV Export (protected by Reports OTP gate)
expensesRouter.get("/gst-summary/export-csv", requireReportsUnlocked, (req: Request, res: Response) => {
  const { filename, csv } = buildMonthlyPnlCsv(req.query.month);
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.status(200).send(csv);
});

// 6. GST Summary & Monthly P&L PDF Export (protected by Reports OTP gate)
expensesRouter.get("/gst-summary/export-pdf", requireReportsUnlocked, async (req: Request, res: Response) => {
  try {
    const { filename, buffer } = await buildMonthlyPnlPdfBuffer(req.query.month);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.status(200).send(buffer);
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
