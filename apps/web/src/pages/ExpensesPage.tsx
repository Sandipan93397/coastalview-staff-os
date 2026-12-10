import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  DollarSign,
  Plus,
  TrendingUp,
  Receipt,
  FolderKanban,
  Building,
  Download,
  FileText,
  Trash2,
  Image as ImageIcon,
  RefreshCw,
  X
} from "lucide-react";

interface ExpenseCategory {
  id: string;
  name: string;
  description?: string;
}

interface ExpenseVendor {
  id: string;
  name: string;
  mobile?: string;
  gstin?: string;
  category?: string;
}

interface ExpenseItem {
  id: string;
  date: string;
  category_id: string;
  category_name: string;
  vendor_id?: string | null;
  vendor_name: string;
  amount_paise: number;
  gst_paise: number;
  payment_mode: "cash" | "upi" | "card" | "bank_transfer";
  receipt_photo?: string | null;
  description?: string;
}

interface MonthlyPnl {
  month: string;
  revenue: {
    accommodationPaise: number;
    restaurantPaise: number;
    extrasPaise: number;
    totalRevenuePaise: number;
    invoicesCount: number;
    directPosOrdersCount?: number;
  };
  expenses: {
    totalExpensesPaise: number;
    count: number;
    byCategory: { categoryId: string; categoryName: string; amountPaise: number; gstPaise: number; count: number }[];
  };
  netProfitPaise: number;
  gstSummary: {
    outputGstPaise: number;
    inputGstPaise: number;
    netGstPayablePaise: number;
  };
}

const formatINR = (paise: number) =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function ExpensesPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"pnl" | "ledger" | "categories" | "vendors">("pnl");
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [pnl, setPnl] = useState<MonthlyPnl | null>(null);
  const [expenses, setExpenses] = useState<ExpenseItem[]>([]);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [vendors, setVendors] = useState<ExpenseVendor[]>([]);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Add Expense Modal
  const [expModalOpen, setExpModalOpen] = useState(false);
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expCategoryId, setExpCategoryId] = useState("");
  const [expVendorId, setExpVendorId] = useState("");
  const [expCustomVendor, setExpCustomVendor] = useState("");
  const [expAmountRupees, setExpAmountRupees] = useState("");
  const [expGstRupees, setExpGstRupees] = useState("0");
  const [expMode, setExpMode] = useState<"cash" | "upi" | "card" | "bank_transfer">("upi");
  const [expDesc, setExpDesc] = useState("");
  const [expPhoto, setExpPhoto] = useState<string | null>(null);

  // Receipt Preview Modal
  const [receiptModalUrl, setReceiptModalUrl] = useState<string | null>(null);

  // Category & Vendor Forms
  const [newCatName, setNewCatName] = useState("");
  const [newCatDesc, setNewCatDesc] = useState("");
  const [newVendorName, setNewVendorName] = useState("");
  const [newVendorMobile, setNewVendorMobile] = useState("");
  const [newVendorGstin, setNewVendorGstin] = useState("");
  const [newVendorCategory, setNewVendorCategory] = useState("");

  const showBanner = (type: "ok" | "err", text: string) => {
    setBanner({ type, text });
    setTimeout(() => setBanner(null), 5000);
  };

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [pnlRes, expRes, catRes, vndRes] = await Promise.all([
        fetch(`/api/v1/expenses/pnl?month=${month}`),
        fetch(`/api/v1/expenses?startDate=${month}-01&endDate=${month}-31&categoryId=${categoryFilter}`),
        fetch("/api/v1/expenses/categories"),
        fetch("/api/v1/expenses/vendors")
      ]);

      if (pnlRes.ok) {
        const d = await pnlRes.json();
        setPnl(d.pnl);
      }
      if (expRes.ok) {
        const d = await expRes.json();
        setExpenses(d.expenses || []);
      }
      if (catRes.ok) {
        const d = await catRes.json();
        setCategories(d.categories || []);
        if (!expCategoryId && d.categories?.length > 0) {
          setExpCategoryId(d.categories[0].id);
        }
      }
      if (vndRes.ok) {
        const d = await vndRes.json();
        setVendors(d.vendors || []);
      }
    } catch {
      showBanner("err", "Failed to load expenses & P&L data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, [month, categoryFilter]);

  const handleReceiptUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setExpPhoto(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleCreateExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = Math.round(Number(expAmountRupees) * 100);
    const gstPaise = Math.round(Number(expGstRupees || "0") * 100);
    if (!amountPaise || amountPaise <= 0) {
      showBanner("err", "Enter a valid positive amount.");
      return;
    }

    try {
      const res = await fetch("/api/v1/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: expDate,
          categoryId: expCategoryId,
          vendorId: expVendorId || undefined,
          vendorName: expVendorId ? undefined : expCustomVendor,
          amountPaise,
          gstPaise,
          paymentMode: expMode,
          receiptPhoto: expPhoto,
          description: expDesc
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to record expense.");
      } else {
        showBanner("ok", `Recorded expense of ${formatINR(amountPaise)}.`);
        setExpModalOpen(false);
        setExpAmountRupees("");
        setExpGstRupees("0");
        setExpDesc("");
        setExpPhoto(null);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error saving expense.");
    }
  };

  const handleDeleteExpense = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/expenses/${id}`, { method: "DELETE" });
      if (res.ok) {
        showBanner("ok", "Expense deleted.");
        fetchAll();
      } else {
        showBanner("err", "Could not delete expense.");
      }
    } catch {
      showBanner("err", "Network error deleting expense.");
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/v1/expenses/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newCatName, description: newCatDesc })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to add category.");
      } else {
        showBanner("ok", `Category "${newCatName}" added.`);
        setNewCatName("");
        setNewCatDesc("");
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error adding category.");
    }
  };

  const handleAddVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch("/api/v1/expenses/vendors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newVendorName,
          mobile: newVendorMobile,
          gstin: newVendorGstin,
          category: newVendorCategory
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to add vendor.");
      } else {
        showBanner("ok", `Vendor "${newVendorName}" added.`);
        setNewVendorName("");
        setNewVendorMobile("");
        setNewVendorGstin("");
        setNewVendorCategory("");
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error adding vendor.");
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f9fa] pb-12 font-sans text-neutral-800">
      {/* Header */}
      <div className="bg-[#14307a] text-white px-4 py-4 shadow-md">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/dashboard")}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition-all"
              title="Back to Dashboard"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h1 className="text-lg md:text-2xl font-bold flex items-center gap-2">
                <DollarSign size={22} className="text-[#e0607a]" />
                Expenses &amp; Monthly P&amp;L
              </h1>
              <p className="text-xs text-white/75">
                Daily expenses, receipt photos, vendors, Profit &amp; Loss, and GST ITC summary
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="month"
              value={month}
              onChange={e => setMonth(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-white text-neutral-900 text-xs font-bold"
            />
            <button
              onClick={() => setExpModalOpen(true)}
              className="px-3.5 py-2 bg-[#e0607a] hover:bg-[#cc4b66] text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5"
            >
              <Plus size={15} />
              Record Expense
            </button>
            <button
              onClick={fetchAll}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              title="Refresh"
            >
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
      </div>

      {/* Banner */}
      {banner && (
        <div
          className={`px-4 py-2.5 text-xs font-semibold border-b ${
            banner.type === "ok"
              ? "bg-emerald-50 border-emerald-300 text-emerald-800"
              : "bg-rose-50 border-rose-300 text-rose-800"
          }`}
        >
          <div className="max-w-6xl mx-auto flex items-center justify-between">
            <span>{banner.text}</span>
            <button onClick={() => setBanner(null)} className="underline ml-4">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      {pnl && (
        <div className="max-w-6xl mx-auto px-4 mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
            <div className="text-[11px] text-neutral-500 font-semibold uppercase">Monthly Revenue</div>
            <div className="text-lg md:text-xl font-bold font-mono text-[#14307a] mt-0.5">
              {formatINR(pnl.revenue.totalRevenuePaise)}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
            <div className="text-[11px] text-neutral-500 font-semibold uppercase">Total Expenses</div>
            <div className="text-lg md:text-xl font-bold font-mono text-rose-700 mt-0.5">
              {formatINR(pnl.expenses.totalExpensesPaise)}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
            <div className="text-[11px] text-neutral-500 font-semibold uppercase">Net Profit / Loss</div>
            <div
              className={`text-lg md:text-xl font-bold font-mono mt-0.5 ${
                pnl.netProfitPaise >= 0 ? "text-emerald-700" : "text-rose-700"
              }`}
            >
              {formatINR(pnl.netProfitPaise)}
            </div>
          </div>
          <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
            <div className="text-[11px] text-neutral-500 font-semibold uppercase">Net GST Payable</div>
            <div className="text-lg md:text-xl font-bold font-mono text-amber-700 mt-0.5">
              {formatINR(pnl.gstSummary.netGstPayablePaise)}
            </div>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="max-w-6xl mx-auto px-4 mt-4">
        <div className="flex overflow-x-auto border-b border-neutral-200 bg-white rounded-t-xl px-2">
          {[
            { id: "pnl", label: "Monthly P&L & GST", icon: TrendingUp },
            { id: "ledger", label: "Expense Ledger", icon: Receipt },
            { id: "categories", label: "Categories", icon: FolderKanban },
            { id: "vendors", label: "Vendors", icon: Building }
          ].map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-4 py-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 whitespace-nowrap transition-all ${
                  active
                    ? "border-[#14307a] text-[#14307a] bg-blue-50/40"
                    : "border-transparent text-neutral-500 hover:text-neutral-800"
                }`}
              >
                <Icon size={15} />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="bg-white rounded-b-xl border border-t-0 border-neutral-200 p-4 md:p-6 shadow-xs">
          {/* TAB 1: MONTHLY P&L */}
          {activeTab === "pnl" && pnl && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-neutral-900">
                  Profit &amp; Loss Statement ({pnl.month})
                </h2>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => window.open(`/api/v1/expenses/gst-summary/export-csv?month=${month}`, "_blank")}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
                  >
                    <Download size={14} />
                    Export GST CSV
                  </button>
                  <button
                    onClick={() => window.open(`/api/v1/expenses/gst-summary/export-pdf?month=${month}`, "_blank")}
                    className="px-3 py-1.5 bg-[#14307a] hover:bg-[#0f245c] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5"
                  >
                    <FileText size={14} />
                    Export P&amp;L / GST PDF
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {/* Revenue Breakdown */}
                <div className="border border-neutral-200 rounded-xl p-4 space-y-2.5">
                  <b className="text-[#14307a] uppercase tracking-wider block">
                    Revenue by Category ({pnl.revenue.invoicesCount} invoices
                    {pnl.revenue.directPosOrdersCount ? ` + ${pnl.revenue.directPosOrdersCount} POS orders` : ""})
                  </b>
                  <div className="flex justify-between">
                    <span>Accommodation (Taxable):</span>
                    <b className="font-mono">{formatINR(pnl.revenue.accommodationPaise)}</b>
                  </div>
                  <div className="flex justify-between">
                    <span>Restaurant &amp; F&amp;B (Taxable — Invoices + Direct POS):</span>
                    <b className="font-mono">{formatINR(pnl.revenue.restaurantPaise)}</b>
                  </div>
                  <div className="flex justify-between">
                    <span>Other / Extras:</span>
                    <b className="font-mono">{formatINR(pnl.revenue.extrasPaise)}</b>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-neutral-200 font-bold text-sm">
                    <span>Total Revenue (Before GST):</span>
                    <span className="font-mono text-[#14307a]">{formatINR(pnl.revenue.totalRevenuePaise)}</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-neutral-600">
                    <span>+ Output GST (Invoices + POS):</span>
                    <span className="font-mono">{formatINR(pnl.gstSummary.outputGstPaise)}</span>
                  </div>
                  <div className="flex justify-between text-xs font-bold text-emerald-800 bg-emerald-50 px-2 py-1 rounded">
                    <span>Gross Total Collected (With GST):</span>
                    <span className="font-mono">
                      {formatINR(pnl.revenue.totalRevenuePaise + pnl.gstSummary.outputGstPaise)}
                    </span>
                  </div>
                </div>

                {/* GST Input vs Output */}
                <div className="border border-neutral-200 rounded-xl p-4 space-y-2.5">
                  <b className="text-[#14307a] uppercase tracking-wider block">
                    GST Summary (Output vs Input ITC)
                  </b>
                  <div className="flex justify-between">
                    <span>Output GST (Invoices + Direct POS):</span>
                    <b className="font-mono">{formatINR(pnl.gstSummary.outputGstPaise)}</b>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Less: Input Tax Credit (Paid on Expenses):</span>
                    <b className="font-mono">-{formatINR(pnl.gstSummary.inputGstPaise)}</b>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-neutral-200 font-bold text-sm">
                    <span>Net GST Payable:</span>
                    <span className="font-mono text-amber-700">
                      {formatINR(pnl.gstSummary.netGstPayablePaise)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Expenses by Category */}
              <div className="border border-neutral-200 rounded-xl overflow-hidden">
                <div className="bg-neutral-50 px-4 py-2.5 border-b border-neutral-200 text-xs font-bold text-neutral-800">
                  Expenses by Category ({pnl.expenses.count} entries)
                </div>
                <table className="w-full text-xs text-left">
                  <thead className="bg-neutral-50 text-neutral-500 border-b border-neutral-200">
                    <tr>
                      <th className="py-2 px-4">Category</th>
                      <th className="py-2 px-4 text-center">Entries</th>
                      <th className="py-2 px-4 text-right">Input GST</th>
                      <th className="py-2 px-4 text-right">Total Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {pnl.expenses.byCategory.map(c => (
                      <tr key={c.categoryId}>
                        <td className="py-2.5 px-4 font-semibold">{c.categoryName}</td>
                        <td className="py-2.5 px-4 text-center font-mono">{c.count}</td>
                        <td className="py-2.5 px-4 text-right font-mono text-emerald-700">
                          {formatINR(c.gstPaise)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-rose-700">
                          {formatINR(c.amountPaise)}
                        </td>
                      </tr>
                    ))}
                    {pnl.expenses.byCategory.length === 0 && (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-neutral-400">
                          No expenses recorded for {pnl.month}.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 2: EXPENSE LEDGER */}
          {activeTab === "ledger" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  value={categoryFilter}
                  onChange={e => setCategoryFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                >
                  <option value="all">All Categories</option>
                  {categories.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => setExpModalOpen(true)}
                  className="px-3 py-1.5 bg-[#14307a] text-white text-xs font-semibold rounded-lg flex items-center gap-1"
                >
                  <Plus size={14} />
                  Add Expense
                </button>
              </div>

              {expenses.length === 0 ? (
                <div className="py-10 text-center text-xs text-neutral-400">
                  No expenses logged for this period.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {expenses.map(exp => (
                    <div
                      key={exp.id}
                      className="border border-neutral-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-neutral-900">{exp.category_name}</span>
                          <span className="text-[11px] font-mono text-neutral-500">{exp.date}</span>
                          <span className="px-2 py-0.5 rounded bg-neutral-100 text-neutral-600 text-[10px] font-semibold uppercase">
                            {exp.payment_mode}
                          </span>
                        </div>
                        <div className="text-xs text-neutral-600">
                          Vendor: <b>{exp.vendor_name}</b>
                          {exp.description ? ` • ${exp.description}` : ""}
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="text-right">
                          <div className="text-sm font-mono font-bold text-rose-700">
                            {formatINR(exp.amount_paise)}
                          </div>
                          {exp.gst_paise > 0 && (
                            <div className="text-[10px] font-mono text-emerald-700">
                              ITC: {formatINR(exp.gst_paise)}
                            </div>
                          )}
                        </div>
                        {exp.receipt_photo && (
                          <button
                            onClick={() => setReceiptModalUrl(exp.receipt_photo!)}
                            className="p-2 bg-blue-50 hover:bg-blue-100 text-[#14307a] rounded-lg"
                            title="View Receipt Photo"
                          >
                            <ImageIcon size={15} />
                          </button>
                        )}
                        <button
                          onClick={() => handleDeleteExpense(exp.id)}
                          className="p-2 bg-rose-50 hover:bg-rose-100 text-rose-700 rounded-lg"
                          title="Delete Expense"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CATEGORIES */}
          {activeTab === "categories" && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddCategory}
                className="bg-neutral-50 border border-neutral-200 rounded-xl p-3.5 flex flex-wrap items-end gap-3"
              >
                <div className="flex-1 min-w-[160px]">
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    Category Name *
                  </label>
                  <input
                    type="text"
                    value={newCatName}
                    onChange={e => setNewCatName(e.target.value)}
                    placeholder="e.g. Generator Diesel"
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white"
                    required
                  />
                </div>
                <div className="flex-1 min-w-[160px]">
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">
                    Description
                  </label>
                  <input
                    type="text"
                    value={newCatDesc}
                    onChange={e => setNewCatDesc(e.target.value)}
                    placeholder="Optional notes"
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 bg-[#14307a] text-white text-xs font-semibold rounded-lg"
                >
                  Add Category
                </button>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {categories.map(c => (
                  <div key={c.id} className="border border-neutral-200 rounded-xl p-3 bg-white">
                    <div className="text-xs font-bold text-neutral-900">{c.name}</div>
                    {c.description && <div className="text-[11px] text-neutral-500 mt-0.5">{c.description}</div>}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4: VENDORS */}
          {activeTab === "vendors" && (
            <div className="space-y-4">
              <form
                onSubmit={handleAddVendor}
                className="bg-neutral-50 border border-neutral-200 rounded-xl p-3.5 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end"
              >
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Vendor Name *</label>
                  <input
                    type="text"
                    value={newVendorName}
                    onChange={e => setNewVendorName(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white"
                    required
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Mobile</label>
                  <input
                    type="tel"
                    value={newVendorMobile}
                    onChange={e => setNewVendorMobile(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">GSTIN</label>
                  <input
                    type="text"
                    value={newVendorGstin}
                    onChange={e => setNewVendorGstin(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 mb-1">Category</label>
                  <input
                    type="text"
                    value={newVendorCategory}
                    onChange={e => setNewVendorCategory(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-neutral-300 rounded bg-white"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 bg-[#14307a] text-white text-xs font-semibold rounded-lg"
                >
                  Add Vendor
                </button>
              </form>

              <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl overflow-hidden">
                {vendors.map(v => (
                  <div key={v.id} className="p-3 bg-white flex flex-wrap justify-between gap-2 text-xs">
                    <div>
                      <b className="text-neutral-900">{v.name}</b>
                      {v.category && <span className="ml-2 text-[10px] bg-neutral-100 px-1.5 py-0.5 rounded">{v.category}</span>}
                    </div>
                    <div className="text-neutral-500 font-mono text-[11px]">
                      {v.mobile ? `📞 ${v.mobile} ` : ""}
                      {v.gstin ? `• GSTIN: ${v.gstin}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Record Expense Modal */}
      {expModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
              <b className="text-sm">Record Daily Expense</b>
              <button onClick={() => setExpModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateExpense} className="p-4 space-y-3 text-xs max-h-[82vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Date *</label>
                  <input
                    type="date"
                    value={expDate}
                    onChange={e => setExpDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Category *</label>
                  <select
                    value={expCategoryId}
                    onChange={e => setExpCategoryId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  >
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Vendor</label>
                  <select
                    value={expVendorId}
                    onChange={e => setExpVendorId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  >
                    <option value="">-- Other / Walk-in --</option>
                    {vendors.map(v => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </div>
                {!expVendorId && (
                  <div>
                    <label className="block font-semibold mb-1">Vendor Name</label>
                    <input
                      type="text"
                      value={expCustomVendor}
                      onChange={e => setExpCustomVendor(e.target.value)}
                      placeholder="Walk-in supplier"
                      className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Amount (₹) *</label>
                  <input
                    type="number"
                    step="0.01"
                    value={expAmountRupees}
                    onChange={e => setExpAmountRupees(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">GST ITC (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={expGstRupees}
                    onChange={e => setExpGstRupees(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Mode</label>
                  <select
                    value={expMode}
                    onChange={e => setExpMode(e.target.value as any)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  >
                    <option value="upi">UPI</option>
                    <option value="cash">Cash</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Description</label>
                <input
                  type="text"
                  value={expDesc}
                  onChange={e => setExpDesc(e.target.value)}
                  placeholder="Items / bill reference"
                  className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Receipt Photo</label>
                <input type="file" accept="image/*" onChange={handleReceiptUpload} className="text-[11px]" />
                {expPhoto && (
                  <img src={expPhoto} alt="Receipt" className="mt-2 h-24 rounded border object-contain" />
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => setExpModalOpen(false)}
                  className="px-3 py-1.5 border border-neutral-300 rounded font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#14307a] text-white rounded font-semibold"
                >
                  Save Expense
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Preview Modal */}
      {receiptModalUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/60">
          <div className="bg-white rounded-xl p-3 max-w-md w-full space-y-2">
            <div className="flex justify-between items-center text-xs font-bold">
              <span>Expense Receipt Photo</span>
              <button onClick={() => setReceiptModalUrl(null)}>
                <X size={18} />
              </button>
            </div>
            <img src={receiptModalUrl} alt="Receipt" className="w-full max-h-[70vh] object-contain rounded" />
          </div>
        </div>
      )}
    </div>
  );
}
