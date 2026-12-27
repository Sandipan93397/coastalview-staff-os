import { db } from "../../db/client.js";
import { formatIstDateIso } from "../../utils/ist.js";
import { generatePdfFromHtml } from "../printing/pdf-generator.service.js";

const fmtRs = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const escapeHtml = (value: string) =>
  String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export function resolvePnlMonth(rawMonth: unknown): string {
  if (typeof rawMonth === "string" && /^\d{4}-\d{2}$/.test(rawMonth.trim())) {
    return rawMonth.trim();
  }
  return formatIstDateIso().slice(0, 7);
}

/**
 * Expense-only summary for the /expenses page.
 * Deliberately excludes revenue, profit/loss, output GST, and net GST payable.
 */
export function buildExpensesOnlySummary(rawMonth: unknown) {
  const month = resolvePnlMonth(rawMonth);
  const startDate = `${month}-01`;
  const endDate = `${month}-31`;
  const monthExpenses = db.getExpenses({ startDate, endDate });

  const catTotals = new Map<
    string,
    { categoryId: string; categoryName: string; amountPaise: number; count: number }
  >();
  let totalExpensesPaise = 0;

  for (const exp of monthExpenses) {
    totalExpensesPaise += exp.amount_paise;
    const prev = catTotals.get(exp.category_id) || {
      categoryId: exp.category_id,
      categoryName: exp.category_name,
      amountPaise: 0,
      count: 0
    };
    prev.amountPaise += exp.amount_paise;
    prev.count += 1;
    catTotals.set(exp.category_id, prev);
  }

  return {
    month,
    totalExpensesPaise,
    count: monthExpenses.length,
    byCategory: Array.from(catTotals.values()).sort((a, b) => b.amountPaise - a.amountPaise),
    masked: {
      monthlyRevenue: "XXXXX",
      netProfitLoss: "XXXXX",
      netGstPayable: "XXXXX"
    }
  };
}

export function buildMonthlyPnlCsv(rawMonth: unknown): { filename: string; csv: string } {
  const month = resolvePnlMonth(rawMonth);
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

  return {
    filename: `PnL_GST_Summary_${month}.csv`,
    csv: lines.join("\r\n")
  };
}

export async function buildMonthlyPnlPdfBuffer(
  rawMonth: unknown
): Promise<{ filename: string; buffer: Buffer }> {
  const month = resolvePnlMonth(rawMonth);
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
    <div class="sub">Period: <b>${escapeHtml(pnl.month)}</b> | Invoices Issued: <b>${pnl.revenue.invoicesCount}</b> | Expenses Logged: <b>${pnl.expenses.count}</b></div>
    <h2>1. Revenue &amp; Profit Summary</h2>
    <table>
      <tbody>
        <tr><td>Accommodation Revenue (Taxable)</td><td class="num">${fmtRs(pnl.revenue.accommodationPaise)}</td></tr>
        <tr><td>Restaurant / F&amp;B Revenue (Taxable)</td><td class="num">${fmtRs(pnl.revenue.restaurantPaise)}</td></tr>
        <tr><td>Other / Extra Charges</td><td class="num">${fmtRs(pnl.revenue.extrasPaise)}</td></tr>
        <tr class="tot"><td>Total Revenue</td><td class="num">${fmtRs(pnl.revenue.totalRevenuePaise)}</td></tr>
        <tr><td>Less: Total Operating Expenses</td><td class="num">-${fmtRs(pnl.expenses.totalExpensesPaise)}</td></tr>
        <tr class="tot"><td>Net Profit / (Loss)</td><td class="num">${fmtRs(pnl.netProfitPaise)}</td></tr>
      </tbody>
    </table>
    <h2>2. Expenses by Category</h2>
    <table>
      <thead><tr><th>Category</th><th class="num">Entries</th><th class="num">Input GST</th><th class="num">Amount</th></tr></thead>
      <tbody>
        ${pnl.expenses.byCategory.map(c => `<tr><td>${escapeHtml(c.categoryName)}</td><td class="num">${c.count}</td><td class="num">${fmtRs(c.gstPaise)}</td><td class="num">${fmtRs(c.amountPaise)}</td></tr>`).join("")}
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

  const buffer = await generatePdfFromHtml(html, { format: "A4" });
  return {
    filename: `PnL_GST_Summary_${month}.pdf`,
    buffer
  };
}
