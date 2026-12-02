import React, { useState, useEffect, useMemo } from "react";
import {
  MenuItemDTO,
  MenuCategoryDTO,
  MenuPriceHistoryDTO,
  ScheduledPriceChangeDTO,
  MenuNoticeDTO,
  BulkPricePreviewItemDTO,
  DietTag,
  MenuStation
} from "@coastal-view/shared";
import {
  Search,
  Plus,
  Edit2,
  CheckCircle,
  AlertTriangle,
  History,
  Clock,
  Printer,
  FileSpreadsheet,
  Layers,
  Save,
  X,
  TrendingUp,
  AlertCircle,
  Image as ImageIcon,
  Sparkles,
  Award
} from "lucide-react";

async function resizeImageToWebP(file: File, maxDim = 480, quality = 0.8): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = reject;
    el.src = dataUrl;
  });
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL("image/webp", quality);
}

interface Props {
  userRole?: string;
}

export const RestaurantMenuSettings: React.FC<Props> = ({ userRole }) => {
  const isReception = userRole === "reception";
  const canEdit = userRole === "owner" || userRole === "manager";

  // State
  const [categories, setCategories] = useState<MenuCategoryDTO[]>([]);
  const [items, setItems] = useState<MenuItemDTO[]>([]);
  const [notices, setNotices] = useState<MenuNoticeDTO[]>([]);
  const [scheduledChanges, setScheduledChanges] = useState<ScheduledPriceChangeDTO[]>([]);
  const [priceHistory, setPriceHistory] = useState<MenuPriceHistoryDTO[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [successMsg, setSuccessMsg] = useState<string>("");
  const [pendingPhotoDataUrl, setPendingPhotoDataUrl] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [dietFilter, setDietFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all"); // all, sold_out, active, hidden, confirm

  // Inline price edits: { [itemId: string]: number (rupees) }
  const [inlinePrices, setInlinePrices] = useState<{ [itemId: string]: number }>({});
  const [savingPrices, setSavingPrices] = useState<{ [itemId: string]: boolean }>({});

  // Modals
  const [activeModal, setActiveModal] = useState<
    "none" | "item_edit" | "categories" | "bulk_price" | "scheduled" | "history" | "notices" | "csv"
  >("none");
  const [editingItem, setEditingItem] = useState<Partial<MenuItemDTO> | null>(null);

  // Bulk Price Form State
  const [bulkAdjustmentType, setBulkAdjustmentType] = useState<"percent" | "fixed_rupees">("percent");
  const [bulkAdjustmentValue, setBulkAdjustmentValue] = useState<number>(5);
  const [bulkScope, setBulkScope] = useState<"all" | "category" | "selected">("all");
  const [bulkTargetCategoryId, setBulkTargetCategoryId] = useState<string>("");
  const [bulkRounding, setBulkRounding] = useState<"none" | "nearest_1" | "nearest_5" | "nearest_10">("none");
  const [bulkReason, setBulkReason] = useState<string>("");
  const [bulkEffectiveMode, setBulkEffectiveMode] = useState<"now" | "scheduled">("now");
  const [bulkScheduledAt, setBulkScheduledAt] = useState<string>("");
  const [bulkPreviewList, setBulkPreviewList] = useState<BulkPricePreviewItemDTO[]>([]);
  const [bulkLoading, setBulkLoading] = useState<boolean>(false);

  // CSV Import State
  const [csvContent, setCsvContent] = useState<string>("");
  const [csvDryRunResult, setCsvDryRunResult] = useState<{
    valid: boolean;
    totalRows: number;
    validCount: number;
    invalidCount: number;
    errors: Array<{ row: number; column?: string; message: string }>;
  } | null>(null);
  const [csvForcePrices, setCsvForcePrices] = useState<boolean>(false);
  const [csvProcessing, setCsvProcessing] = useState<boolean>(false);

  // Category Management Form State
  const [newCategoryName, setNewCategoryName] = useState<string>("");
  const [newCategoryStation, setNewCategoryStation] = useState<MenuStation>("kitchen");

  // Fetch initial data
  const fetchData = async () => {
    setLoading(true);
    try {
      const [catRes, itemRes, noticeRes, schedRes] = await Promise.all([
        fetch("/api/v1/settings/menu/categories"),
        fetch("/api/v1/settings/menu/items"),
        fetch("/api/v1/settings/menu/notices"),
        fetch("/api/v1/settings/menu/prices/scheduled")
      ]);

      if (catRes.ok) {
        const catData = await catRes.json();
        setCategories(catData.categories || []);
      }
      if (itemRes.ok) {
        const itemData = await itemRes.json();
        setItems(itemData.items || []);
      }
      if (noticeRes.ok) {
        const noticeData = await noticeRes.json();
        setNotices(noticeData.notices || []);
      }
      if (schedRes.ok) {
        const schedData = await schedRes.json();
        setScheduledChanges(schedData.scheduled || []);
      }
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to load menu data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const showSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(""), 4000);
  };

  const showError = (msg: string) => {
    setErrorMsg(msg);
    setTimeout(() => setErrorMsg(""), 6000);
  };

  // Quick Sold-out toggle
  const handleToggleSoldOut = async (item: MenuItemDTO) => {
    if (!canEdit) return;
    try {
      const res = await fetch(`/api/v1/settings/menu/items/${item.id}/sold-out`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isSoldOut: !item.isSoldOut })
      });
      if (res.ok) {
        setItems(prev =>
          prev.map(it => (it.id === item.id ? { ...it, isSoldOut: !it.isSoldOut } : it))
        );
        showSuccess(`${item.name} marked ${!item.isSoldOut ? "Sold Out" : "In Stock"}`);
      } else {
        const data = await res.json();
        showError(data.error || "Failed to update status");
      }
    } catch (err: any) {
      showError(err.message);
    }
  };

  // Clear CONFIRM flag
  const handleClearConfirm = async (item: MenuItemDTO) => {
    if (!canEdit) return;
    try {
      const res = await fetch(`/api/v1/settings/menu/items/${item.id}/clear-confirm`, {
        method: "PATCH"
      });
      if (res.ok) {
        setItems(prev =>
          prev.map(it => (it.id === item.id ? { ...it, needsConfirm: false } : it))
        );
        showSuccess(`Confirmed ${item.name}`);
      }
    } catch (err: any) {
      showError(err.message);
    }
  };

  // Save single inline price
  const handleSaveInlinePrice = async (item: MenuItemDTO) => {
    if (!canEdit) return;
    const newRupees = inlinePrices[item.id];
    if (newRupees === undefined || newRupees < 0) return;

    setSavingPrices(prev => ({ ...prev, [item.id]: true }));
    try {
      const newPricePaise = Math.round(newRupees * 100);
      const res = await fetch("/api/v1/settings/menu/prices/single", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          menuItemId: item.id,
          newPricePaise,
          reason: "Inline price edit in Settings"
        })
      });
      if (res.ok) {
        setItems(prev =>
          prev.map(it => (it.id === item.id ? { ...it, pricePaise: newPricePaise } : it))
        );
        setInlinePrices(prev => {
          const c = { ...prev };
          delete c[item.id];
          return c;
        });
        showSuccess(`Price for ${item.name} updated to ₹${newRupees.toFixed(2)}`);
      } else {
        const data = await res.json();
        showError(data.error || "Could not save price");
      }
    } catch (err: any) {
      showError(err.message);
    } finally {
      setSavingPrices(prev => ({ ...prev, [item.id]: false }));
    }
  };

  // Cancel inline price edit
  const handleCancelInlinePrice = (itemId: string) => {
    setInlinePrices(prev => {
      const c = { ...prev };
      delete c[itemId];
      return c;
    });
  };

  // Bulk Price Preview
  const handlePreviewBulkPrice = async () => {
    if (!bulkReason.trim()) {
      showError("A reason is required for bulk price adjustments");
      return;
    }
    setBulkLoading(true);
    try {
      const res = await fetch("/api/v1/settings/menu/prices/bulk-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          adjustmentType: bulkAdjustmentType,
          adjustmentValue: bulkAdjustmentValue,
          scope: bulkScope,
          categoryId: bulkScope === "category" ? bulkTargetCategoryId : undefined,
          rounding: bulkRounding
        })
      });
      if (res.ok) {
        const data = await res.json();
        setBulkPreviewList(data.preview || []);
      } else {
        const data = await res.json();
        showError(data.error || "Preview failed");
      }
    } catch (err: any) {
      showError(err.message);
    } finally {
      setBulkLoading(false);
    }
  };

  // Bulk Price Apply
  const handleApplyBulkPrice = async () => {
    if (!bulkReason.trim()) {
      showError("A reason is required for bulk price adjustments");
      return;
    }
    setBulkLoading(true);
    try {
      const res = await fetch("/api/v1/settings/menu/prices/bulk-apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          adjustmentType: bulkAdjustmentType,
          adjustmentValue: bulkAdjustmentValue,
          scope: bulkScope,
          categoryId: bulkScope === "category" ? bulkTargetCategoryId : undefined,
          rounding: bulkRounding,
          reason: bulkReason,
          effectiveMode: bulkEffectiveMode,
          effectiveAt: bulkEffectiveMode === "scheduled" ? bulkScheduledAt : undefined
        })
      });
      if (res.ok) {
        const data = await res.json();
        showSuccess(data.message || "Bulk prices applied successfully");
        setActiveModal("none");
        setBulkPreviewList([]);
        fetchData();
      } else {
        const data = await res.json();
        showError(data.error || "Bulk update failed");
      }
    } catch (err: any) {
      showError(err.message);
    } finally {
      setBulkLoading(false);
    }
  };

  // Fetch Price History
  const handleOpenHistory = async () => {
    setActiveModal("history");
    try {
      const res = await fetch("/api/v1/settings/menu/prices/history");
      if (res.ok) {
        const data = await res.json();
        setPriceHistory(data.history || []);
      }
    } catch (err: any) {
      showError(err.message);
    }
  };

  // Undo Batch Price Change
  const handleUndoBatch = async (batchId: string) => {
    if (!confirm(`Are you sure you want to undo batch ${batchId}?`)) return;
    try {
      const res = await fetch(`/api/v1/settings/menu/prices/undo/${batchId}`, {
        method: "POST"
      });
      const data = await res.json();
      if (res.ok) {
        showSuccess(data.message || "Batch reverted");
        handleOpenHistory();
        fetchData();
      } else {
        showError(data.error || "Could not undo batch");
      }
    } catch (err: any) {
      showError(err.message);
    }
  };

  // Cancel Scheduled Change
  const handleCancelScheduledChange = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/settings/menu/prices/scheduled/${id}`, {
        method: "DELETE"
      });
      if (res.ok) {
        setScheduledChanges(prev => prev.filter(s => s.id !== id));
        showSuccess("Scheduled price change cancelled");
      }
    } catch (err: any) {
      showError(err.message);
    }
  };

  // CSV Dry Run Validation
  const handleValidateCsv = async () => {
    if (!csvContent.trim()) {
      showError("Please paste or upload CSV content");
      return;
    }
    setCsvProcessing(true);
    try {
      const res = await fetch("/api/v1/settings/menu/import/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvContent })
      });
      const data = await res.json();
      setCsvDryRunResult(data.report || null);
    } catch (err: any) {
      showError(err.message);
    } finally {
      setCsvProcessing(false);
    }
  };

  // Apply CSV Import
  const handleApplyCsv = async () => {
    if (!csvDryRunResult || !csvDryRunResult.valid) {
      showError("Cannot apply CSV with errors. Please fix all validation issues first.");
      return;
    }
    setCsvProcessing(true);
    try {
      const res = await fetch("/api/v1/settings/menu/import/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csvContent, forcePrices: csvForcePrices })
      });
      const data = await res.json();
      if (res.ok) {
        showSuccess(
          `Import complete: ${data.summary?.itemsCreated || 0} items created, ${data.summary?.itemsUpdated || 0} updated.`
        );
        setActiveModal("none");
        setCsvContent("");
        setCsvDryRunResult(null);
        fetchData();
      } else {
        showError(data.error || "Import failed");
      }
    } catch (err: any) {
      showError(err.message);
    } finally {
      setCsvProcessing(false);
    }
  };

  // Notice Toggle / Edit
  const handleToggleNotice = async (notice: MenuNoticeDTO) => {
    if (!canEdit) return;
    try {
      const res = await fetch(`/api/v1/settings/menu/notices/${notice.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isEnabled: !notice.enabled })
      });
      if (res.ok) {
        setNotices(prev =>
          prev.map(n => (n.id === notice.id ? { ...n, enabled: !n.enabled } : n))
        );
        showSuccess(`Notice '${notice.title}' ${!notice.enabled ? "enabled" : "disabled"}`);
      }
    } catch (err: any) {
      showError(err.message);
    }
  };

  // Filtered menu items
  const filteredItems = useMemo(() => {
    return items.filter(item => {
      // Category filter
      if (categoryFilter !== "all" && item.categoryId !== categoryFilter) return false;
      // Diet tag filter
      if (dietFilter !== "all" && item.diet !== dietFilter) return false;
      // Status filter
      if (statusFilter === "sold_out" && !item.isSoldOut) return false;
      if (statusFilter === "active" && !item.isActive) return false;
      if (statusFilter === "hidden" && item.isActive) return false;
      if (statusFilter === "confirm" && !item.needsConfirm) return false;
      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = item.name.toLowerCase().includes(q);
        const matchHi = item.nameHi?.toLowerCase().includes(q);
        const matchCode = item.code.toLowerCase().includes(q);
        const matchCat = item.categoryName?.toLowerCase().includes(q);
        if (!matchName && !matchHi && !matchCode && !matchCat) return false;
      }
      return true;
    });
  }, [items, categoryFilter, dietFilter, statusFilter, searchQuery]);

  // Diet Tag Badge Helper
  const renderDietBadge = (diet: DietTag) => {
    if (diet === "V") {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
          <span className="w-2 h-2 rounded-full bg-emerald-600"></span> V
        </span>
      );
    }
    if (diet === "E") {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
          <span className="w-2 h-2 rounded-full bg-amber-600"></span> E
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
        <span className="w-2 h-2 rounded-full bg-rose-600"></span> N
      </span>
    );
  };

  // Helper for final price with GST
  const calculateFinalPriceWithGst = (pricePaise: number, gstRatePercent: number = 5) => {
    const taxPaise = Math.round(pricePaise * (gstRatePercent / 100));
    return (pricePaise + taxPaise) / 100;
  };

  return (
    <div className="space-y-6">
      {/* Role Banner if Reception */}
      {isReception && (
        <div className="bg-amber-50 border border-amber-200 p-3 rounded-lg flex items-center justify-between text-xs text-amber-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-600" />
            <span>
              <strong>Reception View-Only:</strong> You can view all menu items, prices, and GST rates. Price edits and structural changes require Manager or Owner credentials.
            </span>
          </div>
        </div>
      )}

      {/* Action Messages */}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-lg flex items-center gap-2 text-xs text-emerald-800">
          <CheckCircle className="w-4 h-4 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 p-3 rounded-lg flex items-center gap-2 text-xs text-rose-800">
          <AlertTriangle className="w-4 h-4 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Top Header & Action Toolbar */}
      <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] shadow-sm space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#14307a]">Coastal View Food Menu</h2>
            <p className="text-xs text-gray-500">
              Single source of truth for POS, Guest Portal, Kitchen, Bills and Printable Menu.
            </p>
          </div>

          {/* Action Buttons Toolbar */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Printable PDF */}
            <a
              href="/api/v1/settings/menu/printable"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#f3ece0] text-[#14307a] hover:bg-[#e6dccb] transition-all"
            >
              <Printer className="w-3.5 h-3.5" /> Printable A4
            </a>

            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveModal("bulk_price")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#14307a] text-white hover:bg-[#14307a]/90 transition-all cursor-pointer"
                >
                  <TrendingUp className="w-3.5 h-3.5" /> Bulk Price Editor
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal("scheduled")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 transition-all cursor-pointer relative"
                >
                  <Clock className="w-3.5 h-3.5" /> Scheduled
                  {scheduledChanges.length > 0 && (
                    <span className="w-4 h-4 bg-amber-500 text-white rounded-full text-[10px] flex items-center justify-center font-bold">
                      {scheduledChanges.length}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleOpenHistory}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 transition-all cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" /> Price History
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal("categories")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 transition-all cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5" /> Categories
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal("notices")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 transition-all cursor-pointer"
                >
                  Notices & Footers
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal("csv")}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 transition-all cursor-pointer"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" /> CSV Sync
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditingItem({
                      categoryId: categories[0]?.id || "",
                      diet: "V",
                      station: "kitchen",
                      isActive: true,
                      isSoldOut: false,
                      showInPos: true,
                      showInPortal: true,
                      byWeight: false,
                      variants: [],
                      options: [],
                      modifiers: []
                    });
                    setActiveModal("item_edit");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#1f7a4d] text-white hover:bg-[#1a6640] transition-all cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Item
                </button>
              </>
            )}
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-2 border-t border-gray-100">
          {/* Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-gray-400" />
            <input
              type="text"
              placeholder="Search name, Hindi or code..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full text-xs pl-8 pr-3 py-1.5 border border-gray-300 rounded-lg focus:outline-none focus:border-[#14307a]"
            />
          </div>

          {/* Category Filter */}
          <div>
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              className="w-full text-xs px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
            >
              <option value="all">All Categories ({categories.length})</option>
              {categories.map(c => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Diet Filter */}
          <div>
            <select
              value={dietFilter}
              onChange={e => setDietFilter(e.target.value)}
              className="w-full text-xs px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
            >
              <option value="all">All Diets (V / E / N)</option>
              <option value="V">Vegetarian (V)</option>
              <option value="E">Egg (E)</option>
              <option value="N">Non-Vegetarian (N)</option>
            </select>
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="w-full text-xs px-2.5 py-1.5 border border-gray-300 rounded-lg bg-white"
            >
              <option value="all">All Statuses</option>
              <option value="sold_out">Sold Out Only</option>
              <option value="active">Active Only</option>
              <option value="hidden">Hidden / Inactive</option>
              <option value="confirm">Needs Confirm (Amber)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Items Display: Table on Desktop, Cards on Mobile (< 768px / 360px) */}
      <div className="bg-white rounded-xl border border-[#e1d8c6] shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-gray-500">Loading food menu items...</div>
        ) : filteredItems.length === 0 ? (
          <div className="p-8 text-center text-xs text-gray-500">
            No menu items found matching the current search and filters.
          </div>
        ) : (
          <>
            {/* Desktop Table View (md and up) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[#f3ece0]/60 border-b border-[#e1d8c6] text-gray-700">
                    <th className="py-2.5 px-3 font-semibold w-16">Diet</th>
                    <th className="py-2.5 px-3 font-semibold">Item & Details</th>
                    <th className="py-2.5 px-3 font-semibold">Category</th>
                    <th className="py-2.5 px-3 font-semibold w-24">GST %</th>
                    <th className="py-2.5 px-3 font-semibold w-36">Base Price (₹)</th>
                    <th className="py-2.5 px-3 font-semibold w-32">Final with GST</th>
                    <th className="py-2.5 px-3 font-semibold w-28 text-center">Sold Out</th>
                    <th className="py-2.5 px-3 font-semibold w-24 text-center">Active</th>
                    <th className="py-2.5 px-3 font-semibold w-28 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredItems.map(item => {
                    const isInlineEdited = inlinePrices[item.id] !== undefined;
                    const displayRupees = isInlineEdited
                      ? inlinePrices[item.id]
                      : item.pricePaise / 100;
                    const gstRate = item.taxPercent || 5;
                    const finalWithGst = calculateFinalPriceWithGst(
                      isInlineEdited ? Math.round(displayRupees * 100) : item.pricePaise,
                      gstRate
                    );
                    const hasVariants = item.variants && item.variants.length > 0;

                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-amber-50/30 transition-colors ${
                          item.isSoldOut ? "bg-gray-50/80 opacity-75" : ""
                        }`}
                      >
                        {/* Diet */}
                        <td className="py-2 px-3 align-top">
                          <div className="flex flex-col items-start gap-1">
                            {renderDietBadge(item.diet)}
                            {item.needsConfirm && (
                              <span
                                title="Requires owner confirmation"
                                className="px-1 py-0.2 rounded text-[10px] bg-amber-500 text-white font-bold inline-block"
                              >
                                CONFIRM
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Name & Details */}
                        <td className="py-2 px-3 align-top">
                          <div className="font-semibold text-gray-900">{item.name}</div>
                          {item.nameHi && (
                            <div className="text-[11px] text-gray-500">{item.nameHi}</div>
                          )}
                          {item.note && (
                            <div className="text-[11px] text-gray-600 italic">
                              {item.note}
                            </div>
                          )}
                          {/* Options or variants pill summary */}
                          {item.options && item.options.length > 0 && (
                            <div className="text-[10px] text-indigo-700 mt-0.5">
                              Free options: {item.options.map(o => o.name).join(", ")}
                            </div>
                          )}
                          {hasVariants && (
                            <div className="text-[10px] text-emerald-800 font-medium mt-0.5">
                              Variants:{" "}
                              {item.variants!
                                .map(v => `${v.name} (₹${(v.pricePaise / 100).toFixed(0)})`)
                                .join(" | ")}
                            </div>
                          )}
                        </td>

                        {/* Category */}
                        <td className="py-2 px-3 align-top">
                          <span className="text-gray-700 font-medium">{item.categoryName}</span>
                          <div className="text-[10px] text-gray-400 capitalize">
                            Station: {item.station}
                          </div>
                        </td>

                        {/* GST % */}
                        <td className="py-2 px-3 align-top">
                          <span className="font-mono text-gray-600 font-semibold">{gstRate}%</span>
                          <div className="text-[10px] text-gray-400">GST</div>
                        </td>

                        {/* Base Price (Inline Editor) */}
                        <td className="py-2 px-3 align-top">
                          {hasVariants ? (
                            <span className="text-gray-500 italic text-[11px]">See variants</span>
                          ) : (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1">
                                <span className="text-gray-500 font-mono">₹</span>
                                <input
                                  type="number"
                                  step="1"
                                  disabled={!canEdit || savingPrices[item.id]}
                                  value={displayRupees}
                                  onChange={e => {
                                    const val = parseFloat(e.target.value);
                                    setInlinePrices(prev => ({
                                      ...prev,
                                      [item.id]: isNaN(val) ? 0 : val
                                    }));
                                  }}
                                  className={`w-20 text-xs px-1.5 py-1 font-mono font-semibold rounded border ${
                                    isInlineEdited
                                      ? "border-amber-500 bg-amber-50 text-amber-900"
                                      : "border-gray-300 bg-white text-gray-800"
                                  }`}
                                />
                              </div>

                              {isInlineEdited && (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={savingPrices[item.id]}
                                    onClick={() => handleSaveInlinePrice(item)}
                                    className="p-1 text-[10px] bg-emerald-600 text-white rounded hover:bg-emerald-700 cursor-pointer flex items-center gap-0.5"
                                  >
                                    <Save className="w-3 h-3" /> Save
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingPrices[item.id]}
                                    onClick={() => handleCancelInlinePrice(item.id)}
                                    className="p-1 text-[10px] bg-gray-200 text-gray-700 rounded hover:bg-gray-300 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Final Price with GST */}
                        <td className="py-2 px-3 align-top">
                          {hasVariants ? (
                            <span className="text-gray-500 italic text-[11px]">Variant rates</span>
                          ) : (
                            <div>
                              <div className="font-mono font-bold text-gray-900">
                                ₹{finalWithGst.toFixed(2)}
                              </div>
                              <div className="text-[10px] text-gray-400">incl. {gstRate}% GST</div>
                            </div>
                          )}
                        </td>

                        {/* Sold Out Quick Toggle */}
                        <td className="py-2 px-3 align-top text-center">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => handleToggleSoldOut(item)}
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-all ${
                              item.isSoldOut
                                ? "bg-rose-100 text-rose-800 border border-rose-300"
                                : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            } ${canEdit ? "cursor-pointer hover:opacity-80" : "cursor-default"}`}
                          >
                            {item.isSoldOut ? "Sold Out" : "In Stock"}
                          </button>
                        </td>

                        {/* Active Toggle */}
                        <td className="py-2 px-3 align-top text-center">
                          <span
                            className={`inline-block w-2.5 h-2.5 rounded-full ${
                              item.isActive ? "bg-emerald-500" : "bg-gray-300"
                            }`}
                            title={item.isActive ? "Active on menus" : "Hidden"}
                          />
                        </td>

                        {/* Actions */}
                        <td className="py-2 px-3 align-top text-right">
                          <div className="flex items-center justify-end gap-1">
                            {item.needsConfirm && canEdit && (
                              <button
                                type="button"
                                onClick={() => handleClearConfirm(item)}
                                title="Confirm item and clear amber flag"
                                className="px-1.5 py-0.5 text-[10px] bg-amber-100 text-amber-800 rounded border border-amber-300 hover:bg-amber-200 cursor-pointer"
                              >
                                Confirm
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingItem({ ...item });
                                  setActiveModal("item_edit");
                                }}
                                title="Edit item details"
                                className="p-1 text-gray-500 hover:text-[#14307a] rounded hover:bg-gray-100 cursor-pointer"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Responsive Card View (under 768px and 360px) */}
            <div className="md:hidden divide-y divide-gray-200">
              {filteredItems.map(item => {
                const isInlineEdited = inlinePrices[item.id] !== undefined;
                const displayRupees = isInlineEdited
                  ? inlinePrices[item.id]
                  : item.pricePaise / 100;
                const gstRate = item.taxPercent || 5;
                const finalWithGst = calculateFinalPriceWithGst(
                  isInlineEdited ? Math.round(displayRupees * 100) : item.pricePaise,
                  gstRate
                );
                const hasVariants = item.variants && item.variants.length > 0;

                return (
                  <div key={item.id} className="p-3 space-y-2 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {renderDietBadge(item.diet)}
                        <span className="font-semibold text-xs text-gray-900">{item.name}</span>
                        {item.needsConfirm && (
                          <span className="px-1 py-0.2 rounded text-[9px] bg-amber-500 text-white font-bold">
                            CONFIRM
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded">
                        {item.categoryName}
                      </span>
                    </div>

                    {item.nameHi && (
                      <div className="text-[11px] text-gray-500">{item.nameHi}</div>
                    )}
                    {item.note && (
                      <div className="text-[11px] text-gray-600 italic">{item.note}</div>
                    )}

                    {/* Price and GST breakdown */}
                    <div className="flex items-center justify-between bg-[#f3ece0]/40 p-2 rounded-lg">
                      <div>
                        <div className="text-[10px] text-gray-500">Base Price (excl. GST)</div>
                        {hasVariants ? (
                          <span className="text-xs font-semibold text-gray-800">Has variants</span>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-mono font-bold text-gray-900">
                              ₹{displayRupees.toFixed(2)}
                            </span>
                            <span className="text-[10px] text-gray-400 font-mono">(+{gstRate}% GST)</span>
                          </div>
                        )}
                      </div>

                      <div className="text-right">
                        <div className="text-[10px] text-gray-500">Final with GST</div>
                        <div className="text-xs font-mono font-bold text-[#1f7a4d]">
                          {hasVariants ? "See options" : `₹${finalWithGst.toFixed(2)}`}
                        </div>
                      </div>
                    </div>

                    {/* Actions Row */}
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => handleToggleSoldOut(item)}
                        className={`px-2 py-1 rounded text-xs font-semibold ${
                          item.isSoldOut
                            ? "bg-rose-100 text-rose-800 border border-rose-300"
                            : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        }`}
                      >
                        {item.isSoldOut ? "Sold Out" : "In Stock"}
                      </button>

                      <div className="flex items-center gap-1">
                        {item.needsConfirm && canEdit && (
                          <button
                            type="button"
                            onClick={() => handleClearConfirm(item)}
                            className="px-2 py-1 text-xs bg-amber-100 text-amber-800 rounded font-semibold"
                          >
                            Confirm
                          </button>
                        )}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingItem({ ...item });
                              setActiveModal("item_edit");
                            }}
                            className="px-2 py-1 text-xs bg-gray-100 text-gray-700 rounded font-semibold flex items-center gap-1"
                          >
                            <Edit2 className="w-3 h-3" /> Edit
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* MODAL 1: Bulk Price Editor */}
      {activeModal === "bulk_price" && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#14307a] flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-[#14307a]" /> Bulk Menu Price Adjustment
                </h3>
                <p className="text-xs text-gray-500">
                  Preview and apply percentage or rupee adjustments across categories or the entire menu.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveModal("none");
                  setBulkPreviewList([]);
                }}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scope Selection */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Target Scope</label>
                <select
                  value={bulkScope}
                  onChange={e => setBulkScope(e.target.value as any)}
                  className="w-full p-2 border rounded-md bg-white"
                >
                  <option value="all">All Menu Items (Full Menu)</option>
                  <option value="category">Specific Category</option>
                </select>
              </div>

              {bulkScope === "category" && (
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Select Category</label>
                  <select
                    value={bulkTargetCategoryId}
                    onChange={e => setBulkTargetCategoryId(e.target.value)}
                    className="w-full p-2 border rounded-md bg-white"
                  >
                    <option value="">-- Choose Category --</option>
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Adjustment Type & Value */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">Adjustment Type</label>
                <select
                  value={bulkAdjustmentType}
                  onChange={e => setBulkAdjustmentType(e.target.value as any)}
                  className="w-full p-2 border rounded-md bg-white"
                >
                  <option value="percent">Percentage (+/- %)</option>
                  <option value="fixed_rupees">Fixed Amount (+/- ₹)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  {bulkAdjustmentType === "percent" ? "Percentage (+/- %)" : "Amount in ₹ (+/-)"}
                </label>
                <input
                  type="number"
                  step={bulkAdjustmentType === "percent" ? "1" : "5"}
                  value={bulkAdjustmentValue}
                  onChange={e => setBulkAdjustmentValue(parseFloat(e.target.value) || 0)}
                  className="w-full p-2 border rounded-md font-mono"
                  placeholder={bulkAdjustmentType === "percent" ? "e.g. 10 or -5" : "e.g. 20 or -10"}
                />
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">Rounding Rule</label>
                <select
                  value={bulkRounding}
                  onChange={e => setBulkRounding(e.target.value as any)}
                  className="w-full p-2 border rounded-md bg-white"
                >
                  <option value="none">Exact (No Rounding)</option>
                  <option value="nearest_1">Nearest ₹1</option>
                  <option value="nearest_5">Nearest ₹5</option>
                  <option value="nearest_10">Nearest ₹10</option>
                </select>
              </div>
            </div>

            {/* Effective Mode & Reason */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-gray-700 mb-1">
                  Audit Reason <span className="text-rose-500">*Required</span>
                </label>
                <input
                  type="text"
                  required
                  value={bulkReason}
                  onChange={e => setBulkReason(e.target.value)}
                  placeholder="e.g. Raw material price inflation"
                  className="w-full p-2 border rounded-md"
                />
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">Effective Timing</label>
                <div className="flex items-center gap-2">
                  <select
                    value={bulkEffectiveMode}
                    onChange={e => setBulkEffectiveMode(e.target.value as any)}
                    className="p-2 border rounded-md bg-white flex-1"
                  >
                    <option value="now">Apply Immediately</option>
                    <option value="scheduled">Schedule for Future</option>
                  </select>
                  {bulkEffectiveMode === "scheduled" && (
                    <input
                      type="datetime-local"
                      value={bulkScheduledAt}
                      onChange={e => setBulkScheduledAt(e.target.value)}
                      className="p-1.5 border rounded-md flex-1 font-mono text-[11px]"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Preview Button */}
            <div className="flex justify-end gap-2 pt-2 border-t">
              <button
                type="button"
                disabled={bulkLoading || !bulkReason.trim()}
                onClick={handlePreviewBulkPrice}
                className="px-4 py-2 text-xs font-semibold bg-[#14307a] text-white rounded-lg hover:bg-[#14307a]/90 disabled:opacity-50 cursor-pointer"
              >
                {bulkLoading ? "Calculating Preview..." : "Calculate Preview Table"}
              </button>
            </div>

            {/* Preview Table Result */}
            {bulkPreviewList.length > 0 && (
              <div className="space-y-3 pt-3 border-t">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-gray-800">
                    Price Change Preview ({bulkPreviewList.length} items affected)
                  </h4>
                  <span className="text-[11px] text-gray-500">
                    Review old vs new prices before applying.
                  </span>
                </div>

                <div className="max-h-60 overflow-y-auto border rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-gray-100 text-gray-700 sticky top-0">
                      <tr>
                        <th className="p-2">Item Name</th>
                        <th className="p-2">Variant</th>
                        <th className="p-2 text-right">Old Price</th>
                        <th className="p-2 text-right">New Price</th>
                        <th className="p-2 text-right">Change</th>
                        <th className="p-2 text-right">Final with GST</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {bulkPreviewList.map((p, idx) => (
                        <tr key={idx} className="hover:bg-amber-50/20">
                          <td className="p-2 font-medium">{p.itemName}</td>
                          <td className="p-2 text-gray-500">{p.variantName || "—"}</td>
                          <td className="p-2 text-right font-mono">₹{(p.currentPricePaise / 100).toFixed(2)}</td>
                          <td className="p-2 text-right font-mono font-bold text-emerald-800">
                            ₹{(p.newPricePaise / 100).toFixed(2)}
                          </td>
                          <td
                            className={`p-2 text-right font-mono font-semibold ${
                              p.diffPaise >= 0 ? "text-emerald-700" : "text-rose-700"
                            }`}
                          >
                            {p.diffPaise >= 0 ? "+" : ""}
                            {(p.diffPaise / 100).toFixed(2)}
                          </td>
                          <td className="p-2 text-right font-mono font-bold text-[#14307a]">
                            ₹{(p.newFinalPaise / 100).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={bulkLoading}
                    onClick={handleApplyBulkPrice}
                    className="px-5 py-2 text-xs font-bold bg-[#1f7a4d] text-white rounded-lg hover:bg-[#1a6640] disabled:opacity-50 cursor-pointer shadow-sm"
                  >
                    {bulkEffectiveMode === "scheduled"
                      ? "Confirm & Schedule Changes"
                      : "Confirm & Apply Immediately"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 2: Scheduled Price Changes */}
      {activeModal === "scheduled" && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full max-h-[80vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-bold text-[#14307a] flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#14307a]" /> Pending Scheduled Price Changes
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal("none")}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {scheduledChanges.length === 0 ? (
              <p className="text-xs text-gray-500 py-4 text-center">
                There are no pending scheduled price changes.
              </p>
            ) : (
              <div className="divide-y divide-gray-100 text-xs">
                {scheduledChanges.map(sc => (
                  <div key={sc.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-gray-800">{sc.itemName}</div>
                      <div className="text-[11px] text-gray-500">
                        Scheduled for: {new Date(sc.effectiveAt).toLocaleString()}
                      </div>
                      <div className="text-[11px] text-gray-400 italic">Reason: {sc.reason}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right font-mono font-bold text-emerald-800">
                        ₹{(sc.newPricePaise / 100).toFixed(2)}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCancelScheduledChange(sc.id)}
                        className="px-2 py-1 text-[11px] bg-rose-50 text-rose-700 border border-rose-200 rounded hover:bg-rose-100 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 3: Price History & Undo */}
      {activeModal === "history" && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-3xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-bold text-[#14307a] flex items-center gap-1.5">
                <History className="w-4 h-4 text-[#14307a]" /> Menu Price Change Audit Log & Undo
              </h3>
              <button
                type="button"
                onClick={() => setActiveModal("none")}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {priceHistory.length === 0 ? (
              <p className="text-xs text-gray-500 py-4 text-center">No price changes recorded yet.</p>
            ) : (
              <div className="overflow-x-auto border rounded-lg">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-gray-100 text-gray-700">
                    <tr>
                      <th className="p-2">Date & Time</th>
                      <th className="p-2">Item</th>
                      <th className="p-2">Old ₹</th>
                      <th className="p-2">New ₹</th>
                      <th className="p-2">Reason</th>
                      <th className="p-2">Changed By</th>
                      <th className="p-2 text-right">Batch Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {priceHistory.map(h => (
                      <tr key={h.id} className="hover:bg-amber-50/20">
                        <td className="p-2 text-gray-500 font-mono text-[11px]">
                          {new Date(h.createdAt).toLocaleString()}
                        </td>
                        <td className="p-2 font-medium">
                          {h.itemName}
                          {h.variantName && ` (${h.variantName})`}
                        </td>
                        <td className="p-2 font-mono text-gray-600">
                          ₹{(h.oldPricePaise / 100).toFixed(2)}
                        </td>
                        <td className="p-2 font-mono font-bold text-emerald-800">
                          ₹{(h.newPricePaise / 100).toFixed(2)}
                        </td>
                        <td className="p-2 text-gray-600 italic">{h.reason}</td>
                        <td className="p-2 text-gray-500 capitalize">{h.changedByName}</td>
                        <td className="p-2 text-right">
                          {h.batchId && (
                            <button
                              type="button"
                              onClick={() => handleUndoBatch(h.batchId!)}
                              className="px-2 py-0.5 text-[10px] bg-amber-100 text-amber-800 rounded border border-amber-300 hover:bg-amber-200 cursor-pointer"
                            >
                              Undo Batch
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 4: CSV Sync & Dry-run */}
      {activeModal === "csv" && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-bold text-[#14307a] flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 text-[#14307a]" /> Menu CSV Import & Export
              </h3>
              <button
                type="button"
                onClick={() => {
                  setActiveModal("none");
                  setCsvDryRunResult(null);
                  setCsvContent("");
                }}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Export Section */}
            <div className="bg-gray-50 p-3 rounded-lg flex items-center justify-between">
              <div>
                <h4 className="text-xs font-semibold text-gray-800">Export Current Menu</h4>
                <p className="text-[11px] text-gray-500">
                  Download all categories, items, variants, and options in standard CSV format.
                </p>
              </div>
              <a
                href="/api/v1/settings/menu/export.csv"
                download="coastal_view_menu.csv"
                className="px-3 py-1.5 text-xs font-semibold bg-[#14307a] text-white rounded-lg hover:bg-[#14307a]/90"
              >
                Download CSV
              </a>
            </div>

            {/* Import Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold text-gray-800">Import / Upload Menu CSV</h4>
                <label className="flex items-center gap-1.5 text-xs text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={csvForcePrices}
                    onChange={e => setCsvForcePrices(e.target.checked)}
                  />
                  <span>Force Overwrite Existing Prices</span>
                </label>
              </div>

              <textarea
                rows={6}
                value={csvContent}
                onChange={e => {
                  setCsvContent(e.target.value);
                  setCsvDryRunResult(null);
                }}
                placeholder="Paste CSV rows here or upload a .csv file...&#10;category,item_name,price_inr,diet,variants,options,notes"
                className="w-full text-xs font-mono p-2.5 border rounded-lg"
              />

              {/* Dry-run Result Box */}
              {csvDryRunResult && (
                <div
                  className={`p-3 rounded-lg border text-xs space-y-1 ${
                    csvDryRunResult.valid
                      ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                      : "bg-rose-50 border-rose-300 text-rose-800"
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    {csvDryRunResult.valid ? (
                      <CheckCircle className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-rose-600" />
                    )}
                    <span>
                      Validation Result: {csvDryRunResult.valid ? "PASSED (Clean)" : "FAILED (Errors Found)"}
                    </span>
                  </div>
                  <div className="text-[11px]">
                    Total Rows: {csvDryRunResult.totalRows} | Valid: {csvDryRunResult.validCount} | Invalid: {csvDryRunResult.invalidCount}
                  </div>

                  {csvDryRunResult.errors.length > 0 && (
                    <div className="mt-2 max-h-36 overflow-y-auto bg-white/70 p-2 rounded border border-rose-200">
                      <div className="font-semibold text-rose-900 mb-1">Errors to fix:</div>
                      {csvDryRunResult.errors.map((err, i) => (
                        <div key={i} className="text-[11px] text-rose-700">
                          Row {err.row}: {err.column ? `[${err.column}] ` : ""}{err.message}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  disabled={csvProcessing || !csvContent.trim()}
                  onClick={handleValidateCsv}
                  className="px-3 py-1.5 text-xs font-semibold bg-gray-100 text-gray-800 border rounded-lg hover:bg-gray-200 cursor-pointer"
                >
                  {csvProcessing ? "Validating..." : "1. Dry-Run Validate CSV"}
                </button>

                <button
                  type="button"
                  disabled={csvProcessing || !csvDryRunResult || !csvDryRunResult.valid}
                  onClick={handleApplyCsv}
                  className="px-4 py-1.5 text-xs font-bold bg-[#1f7a4d] text-white rounded-lg hover:bg-[#1a6640] disabled:opacity-40 cursor-pointer"
                >
                  2. Apply Clean CSV to Database
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 5: Notices & Footers */}
      {activeModal === "notices" && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-bold text-[#14307a]">Menu Notices, Disclaimers & Footers</h3>
              <button
                type="button"
                onClick={() => setActiveModal("none")}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              {notices.map(notice => {
                const isHookah = notice.id === "notice-hookah";
                return (
                  <div
                    key={notice.id}
                    className={`p-3 rounded-lg border text-xs space-y-1.5 ${
                      isHookah ? "bg-amber-50/50 border-amber-200" : "bg-gray-50 border-gray-200"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-gray-800">{notice.title}</span>
                      <button
                        type="button"
                        onClick={() => handleToggleNotice(notice)}
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                          notice.enabled
                            ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                            : "bg-gray-200 text-gray-600"
                        }`}
                      >
                        {notice.enabled ? "Enabled" : "Disabled"}
                      </button>
                    </div>

                    <p className="text-[11px] text-gray-600 italic font-mono bg-white p-1.5 rounded border border-gray-100">
                      "{notice.text}"
                    </p>

                    {isHookah && (
                      <div className="text-[10px] text-amber-800 bg-amber-100/70 p-1.5 rounded font-medium">
                        ⚠️ <strong>TODO: CONFIRM WITH LAWYER:</strong> hookah and tobacco rules. This line is excluded from the Guest Portal and Printable Menu by default until enabled.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: Category Management */}
      {activeModal === "categories" && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full max-h-[85vh] overflow-y-auto p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-bold text-[#14307a]">Manage Menu Categories</h3>
              <button
                type="button"
                onClick={() => setActiveModal("none")}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Categories list */}
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {categories.map((c, idx) => (
                <div
                  key={c.id}
                  className="p-2.5 rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-between text-xs"
                >
                  <div>
                    <span className="font-semibold text-gray-800">
                      {idx + 1}. {c.name}
                    </span>
                    <div className="text-[10px] text-gray-500">
                      Station: {c.station} | Tax: {c.defaultTaxCategoryId || "restaurant_food"}
                    </div>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      c.isActive ? "bg-emerald-100 text-emerald-800" : "bg-gray-200 text-gray-600"
                    }`}
                  >
                    {c.isActive ? "Active" : "Hidden"}
                  </span>
                </div>
              ))}
            </div>

            {/* Add category form */}
            <div className="pt-3 border-t space-y-2 text-xs">
              <div className="font-bold text-gray-800">Add New Category</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Category Name"
                  value={newCategoryName}
                  onChange={e => setNewCategoryName(e.target.value)}
                  className="p-2 border rounded-md"
                />
                <select
                  value={newCategoryStation}
                  onChange={e => setNewCategoryStation(e.target.value as any)}
                  className="p-2 border rounded-md bg-white"
                >
                  <option value="kitchen">Kitchen Station</option>
                  <option value="bar">Bar Station</option>
                </select>
              </div>
              <button
                type="button"
                disabled={!newCategoryName.trim()}
                onClick={async () => {
                  try {
                    const res = await fetch("/api/v1/settings/menu/categories", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        name: newCategoryName,
                        station: newCategoryStation,
                        defaultTaxCategoryId: "restaurant_food",
                        sortOrder: categories.length + 1
                      })
                    });
                    if (res.ok) {
                      setNewCategoryName("");
                      showSuccess("Category added");
                      fetchData();
                    }
                  } catch (err: any) {
                    showError(err.message);
                  }
                }}
                className="w-full py-1.5 text-xs font-semibold bg-[#14307a] text-white rounded-lg hover:bg-[#14307a]/90 disabled:opacity-50 cursor-pointer"
              >
                Create Category
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 7: Item Add/Edit */}
      {activeModal === "item_edit" && editingItem && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-xl text-xs">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-sm font-bold text-[#14307a]">
                {editingItem.id ? `Edit Item: ${editingItem.name}` : "Add New Menu Item"}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setActiveModal("none");
                  setEditingItem(null);
                }}
                className="text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Item Name *</label>
                  <input
                    type="text"
                    required
                    value={editingItem.name || ""}
                    onChange={e => setEditingItem({ ...editingItem, name: e.target.value })}
                    className="w-full p-2 border rounded-md"
                    placeholder="e.g. Pomfret Fry"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Hindi Name (Optional)</label>
                  <input
                    type="text"
                    value={editingItem.nameHi || ""}
                    onChange={e => setEditingItem({ ...editingItem, nameHi: e.target.value })}
                    className="w-full p-2 border rounded-md"
                    placeholder="e.g. पॉम्फ्रेट फ्राई"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Category</label>
                  <select
                    value={editingItem.categoryId || ""}
                    onChange={e => setEditingItem({ ...editingItem, categoryId: e.target.value })}
                    className="w-full p-2 border rounded-md bg-white"
                  >
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Diet Tag</label>
                  <select
                    value={editingItem.diet || "V"}
                    onChange={e => setEditingItem({ ...editingItem, diet: e.target.value as any })}
                    className="w-full p-2 border rounded-md bg-white font-bold"
                  >
                    <option value="V">Vegetarian (V)</option>
                    <option value="E">Egg (E)</option>
                    <option value="N">Non-Veg (N)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Base Price (₹)</label>
                  <input
                    type="number"
                    step="1"
                    value={((editingItem.pricePaise || 0) / 100).toFixed(0)}
                    onChange={e =>
                      setEditingItem({
                        ...editingItem,
                        pricePaise: Math.round((parseFloat(e.target.value) || 0) * 100)
                      })
                    }
                    className="w-full p-2 border rounded-md font-mono font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-gray-700 mb-1">Description / Note</label>
                <input
                  type="text"
                  value={editingItem.note || ""}
                  onChange={e => setEditingItem({ ...editingItem, note: e.target.value })}
                  placeholder="e.g. 2 pc. Chicken, Aloo, Egg, Raita"
                  className="w-full p-2 border rounded-md"
                />
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingItem.isActive ?? true}
                    onChange={e => setEditingItem({ ...editingItem, isActive: e.target.checked })}
                  />
                  <span>Active</span>
                </label>

                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingItem.isSoldOut ?? false}
                    onChange={e => setEditingItem({ ...editingItem, isSoldOut: e.target.checked })}
                  />
                  <span className="text-rose-700 font-semibold">Sold Out</span>
                </label>

                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingItem.showInPos ?? true}
                    onChange={e => setEditingItem({ ...editingItem, showInPos: e.target.checked })}
                  />
                  <span>Show in POS</span>
                </label>

                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editingItem.showInPortal ?? true}
                    onChange={e =>
                      setEditingItem({ ...editingItem, showInPortal: e.target.checked })
                    }
                  />
                  <span>Guest Portal</span>
                </label>
              </div>

              <div className="pt-2 flex flex-wrap gap-4">
                <label className="flex items-center gap-1.5 cursor-pointer text-gray-700">
                  <input
                    type="checkbox"
                    checked={editingItem.byWeight ?? false}
                    onChange={e =>
                      setEditingItem({ ...editingItem, byWeight: e.target.checked })
                    }
                  />
                  <span>Priced by weight (per kg)</span>
                </label>

                <label className="flex items-center gap-1.5 cursor-pointer text-amber-700 font-semibold">
                  <input
                    type="checkbox"
                    checked={editingItem.isPopular ?? false}
                    onChange={e =>
                      setEditingItem({ ...editingItem, isPopular: e.target.checked })
                    }
                  />
                  <Sparkles size={13} />
                  <span>Popular</span>
                </label>

                <label className="flex items-center gap-1.5 cursor-pointer text-[#14307a] font-semibold">
                  <input
                    type="checkbox"
                    checked={editingItem.isChefsPick ?? false}
                    onChange={e =>
                      setEditingItem({ ...editingItem, isChefsPick: e.target.checked })
                    }
                  />
                  <Award size={13} />
                  <span>Chef&rsquo;s pick</span>
                </label>
              </div>

              {/* Dish Photo (WebP Upload & Resize) */}
              <div className="pt-2 border-t space-y-2">
                <label className="block font-semibold text-gray-700">Dish Photo (auto-resized to WebP)</label>
                <div className="flex items-center gap-3">
                  {(pendingPhotoDataUrl || editingItem.photoUrl) ? (
                    <img
                      src={pendingPhotoDataUrl || editingItem.photoUrl}
                      alt={editingItem.name || "Dish preview"}
                      className="w-16 h-16 rounded-lg object-cover border"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-lg bg-gray-100 border flex items-center justify-center text-gray-400">
                      <ImageIcon size={20} />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="file"
                      accept="image/*"
                      onChange={async e => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const webp = await resizeImageToWebP(file, 480, 0.8);
                          setPendingPhotoDataUrl(webp);
                        } catch {
                          showError("Could not process image file.");
                        }
                      }}
                      className="text-xs"
                    />
                    {(pendingPhotoDataUrl || editingItem.photoUrl) && (
                      <button
                        type="button"
                        onClick={() => {
                          setPendingPhotoDataUrl(null);
                          setEditingItem({ ...editingItem, photoUrl: "" });
                        }}
                        className="text-xs text-rose-600 underline"
                      >
                        Remove photo
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => {
                    setActiveModal("none");
                    setEditingItem(null);
                    setPendingPhotoDataUrl(null);
                  }}
                  className="px-3 py-1.5 text-xs text-gray-600 hover:text-gray-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (!editingItem.name) {
                      showError("Name is required");
                      return;
                    }
                    try {
                      const url = editingItem.id
                        ? `/api/v1/settings/menu/items/${editingItem.id}`
                        : "/api/v1/settings/menu/items";
                      const method = editingItem.id ? "PUT" : "POST";
                      const res = await fetch(url, {
                        method,
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(editingItem)
                      });
                      if (res.ok) {
                        const saved = await res.json();
                        const targetId = saved.item?.id || editingItem.id;
                        if (pendingPhotoDataUrl && targetId) {
                          await fetch(`/api/v1/settings/menu/items/${targetId}/photo`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ dataUrl: pendingPhotoDataUrl })
                          });
                        }
                        showSuccess("Item saved successfully");
                        setActiveModal("none");
                        setEditingItem(null);
                        setPendingPhotoDataUrl(null);
                        fetchData();
                      } else {
                        const d = await res.json();
                        showError(d.error || "Save failed");
                      }
                    } catch (err: any) {
                      showError(err.message);
                    }
                  }}
                  className="px-4 py-1.5 text-xs font-bold bg-[#14307a] text-white rounded-lg hover:bg-[#14307a]/90"
                >
                  Save Item
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
