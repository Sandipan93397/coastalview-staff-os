import React, { useEffect, useState, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Badge } from "../components/ui/Badge";
import { formatPaiseToINR } from "@coastal-view/shared";

type InventoryTab =
  | "stock"
  | "dishes"
  | "receive"
  | "purchases"
  | "recipes"
  | "count"
  | "wastage"
  | "settings"
  | "reports";

const TABS: Array<{ id: InventoryTab; label: string; managerOnly?: boolean }> = [
  { id: "stock", label: "Stock" },
  { id: "dishes", label: "Dishes" },
  { id: "receive", label: "Receive Stock" },
  { id: "purchases", label: "Purchases & Suppliers" },
  { id: "recipes", label: "Recipes", managerOnly: true },
  { id: "count", label: "Stock Count" },
  { id: "wastage", label: "Wastage" },
  { id: "settings", label: "Alerts & Settings", managerOnly: true },
  { id: "reports", label: "Reports", managerOnly: true }
];

function fmtQty(base: number, stockUnit: string, baseUnit: string): string {
  if (baseUnit === "g" && (stockUnit === "kg" || Math.abs(base) >= 1000)) {
    const v = (base / 1000).toFixed(base % 1000 === 0 ? 0 : 2).replace(/\.?0+$/, "");
    return `${v} kg`;
  }
  if (baseUnit === "ml" && (stockUnit === "litre" || Math.abs(base) >= 1000)) {
    const v = (base / 1000).toFixed(base % 1000 === 0 ? 0 : 2).replace(/\.?0+$/, "");
    return `${v} L`;
  }
  return `${base} ${baseUnit}`;
}

export const InventoryPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const isManagerOrOwner = user?.role === "owner" || user?.role === "manager";

  const paramTab = searchParams.get("tab") as InventoryTab | null;
  const tab: InventoryTab =
    paramTab && TABS.some(t => t.id === paramTab && (!t.managerOnly || isManagerOrOwner))
      ? paramTab
      : "stock";
  const setTab = (next: InventoryTab) => setSearchParams({ tab: next }, { replace: true });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [cards, setCards] = useState<any>({});
  const [alerts, setAlerts] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [dishes, setDishes] = useState<any[]>([]);
  const [missingRecipes, setMissingRecipes] = useState<any[]>([]);
  const [autoSoldOut, setAutoSoldOut] = useState<any[]>([]);
  const [impacts, setImpacts] = useState<any[]>([]);
  const [recipes, setRecipes] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [needsOrdering, setNeedsOrdering] = useState<{ items: any[]; whatsappText: string }>({ items: [], whatsappText: "" });
  const [wastageList, setWastageList] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>(null);
  const [reports, setReports] = useState<any>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [catFilter, setCatFilter] = useState("all");
  const [stockStatusFilter, setStockStatusFilter] = useState<"all" | "low" | "out" | "healthy">("all");
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editReorderBase, setEditReorderBase] = useState("0");
  const [editSafetyBase, setEditSafetyBase] = useState("0");
  const [editStoragePlace, setEditStoragePlace] = useState("");
  const [dishSearch, setDishSearch] = useState("");
  const [dishFilter, setDishFilter] = useState<"all" | "missing" | "mapped" | "soldout">("all");
  const [menuCategories, setMenuCategories] = useState<any[]>([]);

  // Add Menu Dish Form (inside Dishes tab)
  const [showAddDish, setShowAddDish] = useState(false);
  const [newDishName, setNewDishName] = useState("");
  const [newDishPriceRs, setNewDishPriceRs] = useState("280");
  const [newDishCategoryId, setNewDishCategoryId] = useState("");
  const [newDishDiet, setNewDishDiet] = useState<"V" | "E" | "N">("N");

  // Inline Dish Recipe Editor ("With 1 kg Chicken -> 2 plates Butter Chicken")
  const [editingDishKey, setEditingDishKey] = useState<string | null>(null);
  const [editRecipeLines, setEditRecipeLines] = useState<Array<{
    inventoryItemId: string;
    inputMode: "plates_per_unit" | "per_plate";
    stockQty: string;
    stockUnit: string;
    platesCount: string;
    perPlateQty: string;
    perPlateUnit: string;
  }>>([]);

  // Receive Stock Form
  const [rcvItemId, setRcvItemId] = useState("");
  const [rcvQty, setRcvQty] = useState("2");
  const [rcvUnit, setRcvUnit] = useState("kg");
  const [rcvPriceRs, setRcvPriceRs] = useState("240");
  const [rcvSupplierId, setRcvSupplierId] = useState("");
  const [rcvBillNumber, setRcvBillNumber] = useState("");
  const [rcvPurchasedBy, setRcvPurchasedBy] = useState("");
  const [rcvPayStatus, setRcvPayStatus] = useState<"paid" | "unpaid" | "partly">("paid");

  // Add New Inventory Item Form (with initial price & buyer name)
  const [showAddItem, setShowAddItem] = useState(false);
  const [addName, setAddName] = useState("");
  const [addCatId, setAddCatId] = useState("");
  const [addUnit, setAddUnit] = useState("kg");
  const [addInitQty, setAddInitQty] = useState("1");
  const [addPriceRs, setAddPriceRs] = useState("");
  const [addPurchasedBy, setAddPurchasedBy] = useState("");

  // Recipe Form / Wizard
  const [recMenuItemId, setRecMenuItemId] = useState("");
  const [recIngId, setRecIngId] = useState("");
  const [recQty, setRecQty] = useState("250");
  const [recUnit, setRecUnit] = useState("g");
  const [csvText, setCsvText] = useState("");
  const [csvPreview, setCsvPreview] = useState<any>(null);

  // Stock Count (360px number pad)
  const [activeCountId, setActiveCountId] = useState<string | null>(null);
  const [countIndex, setCountIndex] = useState(0);
  const [countInput, setCountInput] = useState("0");

  // Wastage Form
  const [wstItemId, setWstItemId] = useState("");
  const [wstQty, setWstQty] = useState("100");
  const [wstReason, setWstReason] = useState("spoiled");
  const [wstNotes, setWstNotes] = useState("");

  // Supplier Form
  const [supName, setSupName] = useState("");
  const [supPhone, setSupPhone] = useState("");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4000);
  };

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, itemsRes, availRes, purRes, needsRes, wstRes, setRes] = await Promise.all([
        fetch("/api/v1/inventory/dashboard"),
        fetch("/api/v1/inventory/items"),
        fetch("/api/v1/inventory/availability"),
        fetch("/api/v1/inventory/purchases"),
        fetch("/api/v1/inventory/purchases/needs-ordering"),
        fetch("/api/v1/inventory/wastage"),
        fetch("/api/v1/inventory/settings")
      ]);
      if (!dashRes.ok) throw new Error("Failed to load inventory dashboard");
      const dash = await dashRes.json();
      setCards(dash.cards || {});
      setAlerts(dash.alerts || []);

      if (itemsRes.ok) {
        const itData = await itemsRes.json();
        setItems(itData.items || []);
        setCategories(itData.categories || []);
        if (!rcvItemId && itData.items?.length) {
          setRcvItemId(itData.items[0].id);
          setRcvUnit(itData.items[0].stockUnit);
          setWstItemId(itData.items[0].id);
          setRecIngId(itData.items[0].id);
        }
      }
      if (availRes.ok) {
        const avData = await availRes.json();
        setDishes(avData.dishes || []);
        setMissingRecipes(avData.dishesWithNoRecipe || []);
        setAutoSoldOut(avData.autoSoldOutDishes || []);
        setImpacts(avData.ingredientImpacts || []);
        if (!recMenuItemId && avData.dishesWithNoRecipe?.length) {
          setRecMenuItemId(avData.dishesWithNoRecipe[0].menuItemId);
        }
      }
      if (purRes.ok) setReceipts((await purRes.json()).receipts || []);
      if (needsRes.ok) setNeedsOrdering(await needsRes.json());
      if (wstRes.ok) setWastageList((await wstRes.json()).wastage || []);
      if (setRes.ok) setSettings((await setRes.json()).settings || null);

      if (isManagerOrOwner) {
        const [recRes, supRes, repRes, menuRes] = await Promise.all([
          fetch("/api/v1/inventory/recipes"),
          fetch("/api/v1/inventory/suppliers"),
          fetch("/api/v1/inventory/reports"),
          fetch("/api/v1/orders/menu")
        ]);
        if (recRes.ok) setRecipes((await recRes.json()).recipes || []);
        if (supRes.ok) setSuppliers((await supRes.json()).suppliers || []);
        if (repRes.ok) setReports(await repRes.json());
        if (menuRes.ok) {
          const mData = await menuRes.json();
          const cats = mData.categories || [];
          setMenuCategories(cats);
          if (!newDishCategoryId && cats.length > 0) {
            const nonVeg = cats.find((c: any) => c.name.toLowerCase().includes("non veg"));
            setNewDishCategoryId(nonVeg ? nonVeg.id : cats[0].id);
          }
        }
      }
    } catch (e: any) {
      setError(e.message || "Error loading inventory");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const filteredItems = useMemo(() => {
    return items.filter(i => {
      if (catFilter !== "all" && i.categoryId !== catFilter) return false;
      if (stockStatusFilter === "low" && i.status !== "low") return false;
      if (stockStatusFilter === "out" && i.status !== "out" && i.status !== "negative") return false;
      if (stockStatusFilter === "healthy" && (i.status === "low" || i.status === "out" || i.status === "negative")) return false;
      if (search && !i.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [items, catFilter, stockStatusFilter, search]);

  const handleSaveItemEdit = async (itemId: string) => {
    const res = await fetch(`/api/v1/inventory/items/${itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reorderLevelBase: Math.max(0, Math.round(Number(editReorderBase || 0))),
        safetyStockBase: Math.max(0, Math.round(Number(editSafetyBase || 0))),
        storagePlace: editStoragePlace.trim() || null
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.error || "Failed to update item");
    showToast("Item thresholds updated");
    setEditingItemId(null);
    loadAll();
  };

  const handleSnoozeAlert = async (alertId: string, minutes: number) => {
    const res = await fetch(`/api/v1/inventory/alerts/${alertId}/snooze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ minutes })
    });
    if (res.ok) {
      showToast(`Alert snoozed for ${minutes >= 60 ? `${minutes / 60}h` : `${minutes}m`}`);
      loadAll();
    }
  };

  const handleReceiveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/v1/inventory/purchases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        supplierId: rcvSupplierId || null,
        billNumber: rcvBillNumber || null,
        purchasedByName: rcvPurchasedBy.trim() || null,
        paymentStatus: rcvPayStatus,
        postImmediately: true,
        lines: [
          {
            inventoryItemId: rcvItemId,
            quantity: Number(rcvQty),
            unit: rcvUnit,
            unitPricePaise: Math.round(Number(rcvPriceRs) * 100)
          }
        ]
      })
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error || "Failed to receive stock");
    showToast(`Received ${rcvQty} ${rcvUnit} (${data.receipt?.receipt_number})`);
    setRcvPurchasedBy("");
    setRcvBillNumber("");
    loadAll();
  };

  const handleAddInventoryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addName.trim()) return setError("Item name is required");
    const unitToBase: Record<string, { stockUnit: string; baseUnit: string }> = {
      kg: { stockUnit: "kg", baseUnit: "g" },
      g: { stockUnit: "g", baseUnit: "g" },
      litre: { stockUnit: "litre", baseUnit: "ml" },
      ml: { stockUnit: "ml", baseUnit: "ml" },
      pcs: { stockUnit: "pcs", baseUnit: "pcs" }
    };
    const u = unitToBase[addUnit] || { stockUnit: addUnit, baseUnit: addUnit };
    const catId = addCatId || categories[0]?.id || "cat_dry";
    const createRes = await fetch("/api/v1/inventory/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: addName.trim(),
        categoryId: catId,
        stockUnit: u.stockUnit,
        baseUnit: u.baseUnit
      })
    });
    const createData = await createRes.json();
    if (!createRes.ok) return setError(createData.error || "Failed to add item");

    const qtyNum = Number(addInitQty || 0);
    const priceNum = Number(addPriceRs || 0);
    if (qtyNum > 0 && createData.item?.id) {
      await fetch("/api/v1/inventory/purchases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          purchasedByName: addPurchasedBy.trim() || null,
          paymentStatus: "paid",
          postImmediately: true,
          lines: [
            {
              inventoryItemId: createData.item.id,
              quantity: qtyNum,
              unit: u.stockUnit,
              unitPricePaise: Math.round(priceNum * 100)
            }
          ]
        })
      });
    }
    showToast(`Added "${addName.trim()}"${addPurchasedBy.trim() ? ` (Bought by ${addPurchasedBy.trim()})` : ""}`);
    setAddName("");
    setAddPriceRs("");
    setAddPurchasedBy("");
    setAddInitQty("1");
    setShowAddItem(false);
    loadAll();
  };

  const handleSaveRecipe = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/v1/inventory/recipes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        menuItemId: recMenuItemId,
        lines: [{ inventoryItemId: recIngId, quantity: Number(recQty), unit: recUnit }]
      })
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error || "Failed to save recipe");
    showToast("Recipe saved & availability updated");
    loadAll();
  };

  const handleDeleteRecipe = async (recipeId: string, dishLabel: string) => {
    if (!window.confirm(`Remove recipe for "${dishLabel}"?`)) return;
    const res = await fetch(`/api/v1/inventory/recipes/${recipeId}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.error || "Failed to remove recipe");
    setEditingDishKey(null);
    showToast(`Removed recipe for ${dishLabel}`);
    loadAll();
  };

  const handleClearAllRecipes = async () => {
    if (
      !window.confirm(
        `Remove all ${recipes.length} recipe(s)? Dishes will no longer auto sell out until you create recipes manually.`
      )
    ) {
      return;
    }
    const res = await fetch("/api/v1/inventory/recipes", { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.error || "Failed to remove recipes");
    setEditingDishKey(null);
    showToast(`Removed ${data.deletedCount ?? recipes.length} recipe(s)`);
    loadAll();
  };

  const handleStartCount = async () => {
    const res = await fetch("/api/v1/inventory/counts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes: "Mobile stock count" })
    });
    const data = await res.json();
    if (res.ok) {
      setActiveCountId(data.count.id);
      setCountIndex(0);
      setCountInput("0");
    }
  };

  const handleSaveCountLine = async () => {
    if (!activeCountId || !items[countIndex]) return;
    const item = items[countIndex];
    const key = `cnt_${activeCountId}_${item.id}`;
    const res = await fetch(`/api/v1/inventory/counts/${activeCountId}/lines`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        inventoryItemId: item.id,
        countedBase: Number(countInput || 0),
        idempotencyKey: key
      })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      return setError(err.error || "Failed to save count line");
    }
    if (countIndex + 1 < items.length) {
      setCountIndex(countIndex + 1);
      setCountInput(String(Math.max(0, items[countIndex + 1]?.onHandBase ?? 0)));
    } else {
      const postRes = await fetch(`/api/v1/inventory/counts/${activeCountId}/post`, { method: "POST" });
      const postData = await postRes.json().catch(() => ({}));
      if (!postRes.ok) {
        return setError(postData.error || "Failed to post stock count");
      }
      setActiveCountId(null);
      showToast(postData.pendingApproval ? postData.message || "Awaiting Manager/Owner approval" : "Stock count posted!");
      loadAll();
    }
  };

  const handleRecordWastage = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/v1/inventory/wastage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        inventoryItemId: wstItemId,
        quantityBase: Number(wstQty),
        reason: wstReason,
        notes: wstNotes
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.error || "Failed to record wastage");
    showToast("Wastage recorded");
    setWstNotes("");
    loadAll();
  };

  const handleUpdateSettings = async (patch: Record<string, any>) => {
    const res = await fetch("/api/v1/inventory/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch)
    });
    if (res.ok) {
      setSettings((await res.json()).settings);
      showToast("Inventory settings updated");
    }
  };

  const visibleTabs = TABS.filter(t => !t.managerOnly || isManagerOrOwner);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <button
            onClick={() => navigate("/")}
            className="text-xs text-[#14307a] hover:underline cursor-pointer font-bold"
          >
            ← Back to Dashboard
          </button>
          <h1 className="text-xl md:text-2xl font-bold text-[#14307a] mt-0.5">Inventory &amp; Recipes</h1>
          <p className="text-xs text-[#6b7468]">Recipe-based stock control, automatic sold-out &amp; P&amp;L costing</p>
        </div>
        <Button size="sm" variant="secondary" onClick={loadAll} disabled={loading}>
          {loading ? "Refreshing..." : "Refresh"}
        </Button>
      </div>

      {toast && <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-3 py-2 rounded-lg text-xs font-semibold">{toast}</div>}
      {error && <div className="bg-red-50 border border-red-300 text-red-900 px-3 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      {/* Dashboard Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <Card className="p-3">
          <div className="text-[11px] text-[#6b7468] font-semibold">Low Stock</div>
          <div className="text-xl font-bold text-amber-700">{cards.lowStockCount ?? 0}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#6b7468] font-semibold">Out of Stock</div>
          <div className="text-xl font-bold text-red-700">{cards.outOfStockCount ?? 0}</div>
        </Card>
        {isManagerOrOwner && (
          <>
            <Card className="p-3">
              <div className="text-[11px] text-[#6b7468] font-semibold">Stock Value</div>
              <div className="text-xl font-bold text-[#14307a]">{formatPaiseToINR(cards.totalStockValuePaise || 0)}</div>
            </Card>
            <Card className="p-3">
              <div className="text-[11px] text-[#6b7468] font-semibold">Today&apos;s Food Cost</div>
              <div className="text-xl font-bold text-[#1b2a22]">{formatPaiseToINR(cards.todayFoodCostPaise || 0)}</div>
            </Card>
          </>
        )}
        <Card className="p-3">
          <div className="text-[11px] text-[#6b7468] font-semibold">Wastage Today</div>
          <div className="text-xl font-bold text-rose-700">{formatPaiseToINR(cards.todayWastagePaise || 0)}</div>
        </Card>
      </div>

      {/* Horizontal Scrollable Tabs (works cleanly at 360px) */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {visibleTabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap border cursor-pointer ${
              tab === t.id
                ? "bg-[#14307a] text-white border-[#14307a]"
                : "bg-white text-[#14307a] border-[#e1d8c6] hover:bg-[#f3ece0]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: STOCK */}
      {tab === "stock" && (
        <Card className="p-3 md:p-4 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="Search ingredients..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="flex-1 border border-[#e1d8c6] rounded-lg px-3 py-1.5 text-xs"
            />
            <select
              value={catFilter}
              onChange={e => setCatFilter(e.target.value)}
              className="border border-[#e1d8c6] rounded-lg px-2.5 py-1.5 text-xs bg-white"
            >
              <option value="all">All Categories</option>
              {categories.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            {isManagerOrOwner && (
              <Button size="sm" onClick={() => setShowAddItem(s => !s)}>
                {showAddItem ? "Close" : "+ Add Item & Price"}
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", `All (${items.length})`],
                ["low", `Low Stock (${items.filter(i => i.status === "low").length})`],
                ["out", `Out / Negative (${items.filter(i => i.status === "out" || i.status === "negative").length})`],
                ["healthy", "Healthy"]
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStockStatusFilter(val)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                  stockStatusFilter === val
                    ? "bg-[#14307a] text-white border-[#14307a]"
                    : "bg-white text-[#14307a] border-[#e1d8c6] hover:bg-[#f3ece0]"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          {showAddItem && isManagerOrOwner && (
            <form onSubmit={handleAddInventoryItem} className="p-3 rounded-xl bg-[#faf6ee] border border-[#e1d8c6] grid gap-2.5 sm:grid-cols-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Item Name *</label>
                <input type="text" value={addName} onChange={e => setAddName(e.target.value)} placeholder="e.g. Paneer, Cooking Oil" className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5 bg-white" required />
              </div>
              <div>
                <label className="block font-semibold mb-1">Category</label>
                <select value={addCatId || categories[0]?.id || ""} onChange={e => setAddCatId(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5 bg-white">
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Unit &amp; Qty</label>
                <div className="flex gap-1.5">
                  <input type="number" step="0.01" min="0" value={addInitQty} onChange={e => setAddInitQty(e.target.value)} className="flex-1 border border-[#e1d8c6] rounded-lg px-2 py-1.5 bg-white" />
                  <select value={addUnit} onChange={e => setAddUnit(e.target.value)} className="w-20 border border-[#e1d8c6] rounded-lg px-1.5 py-1.5 bg-white">
                    <option value="kg">kg</option>
                    <option value="g">g</option>
                    <option value="litre">litre</option>
                    <option value="ml">ml</option>
                    <option value="pcs">pcs</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Item Price (₹ / {addUnit}) *</label>
                <input type="number" step="0.01" min="0" value={addPriceRs} onChange={e => setAddPriceRs(e.target.value)} placeholder="e.g. 320" className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5 bg-white" required />
              </div>
              <div>
                <label className="block font-semibold mb-1">Bought By (Name) *</label>
                <input type="text" value={addPurchasedBy} onChange={e => setAddPurchasedBy(e.target.value)} placeholder="Who bought this item?" className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5 bg-white" required />
              </div>
              <div className="flex items-end">
                <Button type="submit" size="sm" className="w-full">Save Item &amp; Purchase</Button>
              </div>
            </form>
          )}
          <div className="space-y-2">
            {filteredItems.map(item => {
              const isEditingThis = editingItemId === item.id;
              const barMax = Math.max(item.reorderLevelBase * 2, item.availableBase, 1);
              const barPct = Math.max(0, Math.min(100, Math.round((item.availableBase / barMax) * 100)));
              return (
                <div key={item.id} className="border border-[#e1d8c6] rounded-lg p-2.5 bg-white space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm text-[#1b2a22]">{item.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#f3ece0] text-[#6b7468]">{item.categoryName}</span>
                        {item.status === "out" && <Badge status="dirty">Out</Badge>}
                        {item.status === "low" && <Badge status="occupied">Low</Badge>}
                        {item.status === "negative" && <Badge status="dirty">Negative</Badge>}
                        {!item.trackPerPlate && <span className="text-[10px] text-[#6b7468]">(Overhead)</span>}
                        {item.storagePlace && <span className="text-[10px] text-[#6b7468]">📍 {item.storagePlace}</span>}
                      </div>
                      <div className="text-xs text-[#6b7468] mt-0.5">
                        Available: <strong className="text-[#1b2a22]">{fmtQty(item.availableBase, item.stockUnit, item.baseUnit)}</strong>
                        {item.reorderLevelBase > 0 && ` · Reorder: ${fmtQty(item.reorderLevelBase, item.stockUnit, item.baseUnit)}`}
                        {item.reservedBase > 0 && ` (Reserved: ${item.reservedBase} ${item.baseUnit})`}
                        {isManagerOrOwner && item.stockValuePaise > 0 && ` · Value: ${formatPaiseToINR(item.stockValuePaise)}`}
                      </div>
                      {item.reorderLevelBase > 0 && (
                        <div className="h-1.5 w-full max-w-xs bg-neutral-100 rounded-full overflow-hidden mt-1">
                          <div
                            className={`h-full rounded-full ${
                              item.status === "out" || item.status === "negative"
                                ? "bg-rose-500"
                                : item.status === "low"
                                  ? "bg-amber-500"
                                  : "bg-emerald-500"
                            }`}
                            style={{ width: `${barPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isManagerOrOwner && (
                        <Button
                          size="sm"
                          variant="muted"
                          onClick={() => {
                            if (isEditingThis) {
                              setEditingItemId(null);
                            } else {
                              setEditingItemId(item.id);
                              setEditReorderBase(String(item.reorderLevelBase || 0));
                              setEditSafetyBase(String(item.safetyStockBase || 0));
                              setEditStoragePlace(item.storagePlace || "");
                            }
                          }}
                        >
                          {isEditingThis ? "Close" : "Edit"}
                        </Button>
                      )}
                      <Button size="sm" variant="secondary" onClick={() => { setRcvItemId(item.id); setRcvUnit(item.purchaseUnit || item.stockUnit); setTab("receive"); }}>
                        Receive
                      </Button>
                    </div>
                  </div>
                  {isEditingThis && isManagerOrOwner && (
                    <div className="border-t border-[#e1d8c6] pt-2 grid gap-2 sm:grid-cols-4 text-xs bg-[#faf6ee] p-2 rounded-lg">
                      <div>
                        <label className="block font-semibold mb-1">Reorder Level ({item.baseUnit})</label>
                        <input
                          type="number"
                          min="0"
                          value={editReorderBase}
                          onChange={e => setEditReorderBase(e.target.value)}
                          className="w-full border border-[#e1d8c6] rounded px-2 py-1 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Safety Stock ({item.baseUnit})</label>
                        <input
                          type="number"
                          min="0"
                          value={editSafetyBase}
                          onChange={e => setEditSafetyBase(e.target.value)}
                          className="w-full border border-[#e1d8c6] rounded px-2 py-1 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold mb-1">Storage Place</label>
                        <input
                          type="text"
                          value={editStoragePlace}
                          onChange={e => setEditStoragePlace(e.target.value)}
                          placeholder="e.g. Dry Store Rack 2"
                          className="w-full border border-[#e1d8c6] rounded px-2 py-1 bg-white"
                        />
                      </div>
                      <div className="flex items-end">
                        <Button size="sm" className="w-full" onClick={() => handleSaveItemEdit(item.id)}>
                          Save Changes
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            {filteredItems.length === 0 && (
              <div className="text-xs text-center text-[#6b7468] py-6">
                No ingredients match your search or status filter.
              </div>
            )}
          </div>
        </Card>
      )}

      {/* TAB 2: DISHES & IMPACT */}
      {tab === "dishes" && (
        <div className="space-y-3">
          {impacts.length > 0 && (
            <Card className="p-3 space-y-2">
              <h2 className="text-sm font-bold text-[#14307a]">Shared Ingredient Impact</h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {impacts.map((imp: any) => (
                  <div key={imp.inventoryItemId} className="border border-[#e1d8c6] rounded-lg p-2.5 text-xs">
                    <div className="font-bold text-[#1b2a22]">
                      {imp.name}: {imp.formattedAvailable} across {imp.affectedDishes.length} dish(es)
                    </div>
                    <div className="text-[#6b7468] mt-1">
                      {imp.affectedDishes.map((d: any) => `${d.name} (${d.portionsAvailable})`).join(", ")}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}
          <Card className="p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#14307a]">
                Menu Dishes ({dishes.length}) · Auto Sold-Out ({autoSoldOut.length}) · Missing Recipes ({missingRecipes.length})
              </h2>
              {isManagerOrOwner && (
                <Button size="sm" onClick={() => setShowAddDish(v => !v)}>
                  {showAddDish ? "Close" : "+ Add Menu Dish"}
                </Button>
              )}
            </div>

            {showAddDish && isManagerOrOwner && (
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  if (!newDishName.trim() || !newDishCategoryId) return;
                  const res = await fetch("/api/v1/settings/menu/items", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      name: newDishName.trim(),
                      categoryId: newDishCategoryId,
                      diet: newDishDiet,
                      pricePaise: Math.round(Number(newDishPriceRs || 0) * 100),
                      station: "kitchen"
                    })
                  });
                  const dJson = await res.json();
                  if (!res.ok) return setError(dJson.error || "Failed to add menu dish");
                  showToast(`Added menu dish "${newDishName.trim()}" — now set its recipe below!`);
                  setNewDishName("");
                  setShowAddDish(false);
                  await loadAll();
                }}
                className="border border-[#14307a]/30 bg-[#f3ece0]/40 rounded-lg p-3 grid gap-2 sm:grid-cols-5 text-xs"
              >
                <input
                  type="text"
                  placeholder="Dish name (e.g. Butter Chicken)"
                  value={newDishName}
                  onChange={e => setNewDishName(e.target.value)}
                  className="sm:col-span-2 border border-[#e1d8c6] rounded px-2.5 py-1.5 bg-white"
                  required
                />
                <select value={newDishCategoryId} onChange={e => setNewDishCategoryId(e.target.value)} className="border border-[#e1d8c6] rounded px-2 py-1.5 bg-white">
                  {menuCategories.map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <div className="flex gap-1.5">
                  <input type="number" min="1" placeholder="Price ₹" value={newDishPriceRs} onChange={e => setNewDishPriceRs(e.target.value)} className="w-20 border border-[#e1d8c6] rounded px-2 py-1.5 bg-white" required />
                  <select value={newDishDiet} onChange={e => setNewDishDiet(e.target.value as any)} className="border border-[#e1d8c6] rounded px-2 py-1.5 bg-white">
                    <option value="N">Non-Veg</option>
                    <option value="V">Veg</option>
                    <option value="E">Egg</option>
                  </select>
                </div>
                <Button type="submit" size="sm">Create Dish</Button>
              </form>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                placeholder="Search dish name (e.g. Butter Chicken, Chilli Chicken)..."
                value={dishSearch}
                onChange={e => setDishSearch(e.target.value)}
                className="flex-1 border border-[#e1d8c6] rounded-lg px-3 py-1.5 text-xs"
              />
              <div className="flex gap-1 overflow-x-auto">
                {([
                  ["all", "All"],
                  ["missing", "Missing Recipe"],
                  ["mapped", "Has Recipe"],
                  ["soldout", "Auto Sold-Out"]
                ] as const).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setDishFilter(val)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border whitespace-nowrap cursor-pointer ${
                      dishFilter === val ? "bg-[#14307a] text-white border-[#14307a]" : "bg-white text-[#14307a] border-[#e1d8c6]"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {dishes
                .filter((d: any) => {
                  if (dishFilter === "missing" && d.hasRecipe) return false;
                  if (dishFilter === "mapped" && !d.hasRecipe) return false;
                  if (dishFilter === "soldout" && !d.autoSoldOut) return false;
                  if (dishSearch && !(d.dishName || "").toLowerCase().includes(dishSearch.toLowerCase())) return false;
                  return true;
                })
                .map((d: any) => {
                  const rowKey = `${d.menuItemId}_${d.variantId || ""}`;
                  const existingRecipe = recipes.find(
                    (r: any) => r.menu_item_id === d.menuItemId && (r.variant_id || null) === (d.variantId || null)
                  );
                  const isEditing = editingDishKey === rowKey;

                  return (
                    <div key={rowKey} className="border border-[#e1d8c6] rounded-lg p-2.5 text-xs bg-white space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-[#1b2a22]">{d.dishName || d.menuItemId}</span>
                            {d.categoryName && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#f3ece0] text-[#6b7468]">{d.categoryName}</span>
                            )}
                            {d.limitingIngredientName && (
                              <span className="text-[#6b7468]">· Limited by {d.limitingIngredientName}</span>
                            )}
                          </div>
                          {existingRecipe && (
                            <div className="text-[11px] text-[#6b7468] mt-0.5">
                              Recipe: {existingRecipe.lines.map((l: any) => `${l.ingredientName} ${l.quantity_base} ${l.baseUnit}/plate`).join(", ")}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`font-bold ${d.effectiveSoldOut ? "text-red-700" : d.hasRecipe ? "text-emerald-700" : "text-amber-700"}`}>
                            {d.hasRecipe ? `${d.portionsAvailable} plates` : "Recipe missing"}
                          </span>
                          {isManagerOrOwner && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingDishKey(null);
                                  return;
                                }
                                setEditingDishKey(rowKey);
                                if (existingRecipe && existingRecipe.lines?.length > 0) {
                                  setEditRecipeLines(
                                    existingRecipe.lines.map((l: any) => ({
                                      inventoryItemId: l.inventory_item_id || items[0]?.id || "",
                                      inputMode: "per_plate" as const,
                                      stockQty: "1",
                                      stockUnit: l.baseUnit === "g" ? "kg" : l.baseUnit === "ml" ? "litre" : "piece",
                                      platesCount: "2",
                                      perPlateQty: String(l.quantity_base),
                                      perPlateUnit: l.baseUnit || "g"
                                    }))
                                  );
                                } else {
                                  const defItem = items.find(i => i.code === "ing-chicken-raw") || items[0];
                                  setEditRecipeLines([
                                    {
                                      inventoryItemId: defItem?.id || "",
                                      inputMode: "plates_per_unit",
                                      stockQty: "1",
                                      stockUnit: defItem?.stockUnit || "kg",
                                      platesCount: "2",
                                      perPlateQty: "500",
                                      perPlateUnit: defItem?.baseUnit || "g"
                                    }
                                  ]);
                                }
                              }}
                            >
                              {isEditing ? "Cancel" : d.hasRecipe ? "Edit Recipe" : "Set Recipe"}
                            </Button>
                          )}
                          {isManagerOrOwner && existingRecipe && (
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => handleDeleteRecipe(existingRecipe.id, d.dishName || existingRecipe.name)}
                            >
                              Remove
                            </Button>
                          )}
                        </div>
                      </div>

                      {isEditing && isManagerOrOwner && (
                        <div className="border-t border-[#e1d8c6] pt-2.5 space-y-2 bg-[#faf7f2] p-2.5 rounded-lg">
                          <div className="font-semibold text-[#14307a]">
                            Set Recipe for {d.dishName} (choose &ldquo;Plates per Stock Unit&rdquo; or &ldquo;Exact per Plate&rdquo;)
                          </div>
                          {editRecipeLines.map((line, lIdx) => {
                            const selectedItem = items.find(i => i.id === line.inventoryItemId);
                            const baseMult =
                              line.stockUnit === "kg" || line.stockUnit === "litre"
                                ? 1000
                                : line.stockUnit === "dozen"
                                ? 12
                                : selectedItem?.purchaseUnit === line.stockUnit && selectedItem?.purchaseConversionBase
                                ? selectedItem.purchaseConversionBase
                                : 1;
                            const computedPerPlateBase =
                              line.inputMode === "plates_per_unit"
                                ? Math.max(1, Math.round((Number(line.stockQty || 1) * baseMult) / Math.max(1, Number(line.platesCount || 1))))
                                : Math.max(1, Math.round(Number(line.perPlateQty || 1)));

                            return (
                              <div key={lIdx} className="border border-[#e1d8c6] bg-white rounded p-2 space-y-2">
                                <div className="flex flex-wrap gap-2 items-center">
                                  <select
                                    value={line.inventoryItemId}
                                    onChange={e => {
                                      const next = [...editRecipeLines];
                                      const it = items.find(i => i.id === e.target.value);
                                      next[lIdx] = {
                                        ...next[lIdx],
                                        inventoryItemId: e.target.value,
                                        stockUnit: it?.stockUnit || "kg",
                                        perPlateUnit: it?.baseUnit || "g"
                                      };
                                      setEditRecipeLines(next);
                                    }}
                                    className="border border-[#e1d8c6] rounded px-2 py-1 bg-white font-semibold"
                                  >
                                    {items.map(i => (
                                      <option key={i.id} value={i.id}>{i.name} ({i.stockUnit})</option>
                                    ))}
                                  </select>
                                  <select
                                    value={line.inputMode}
                                    onChange={e => {
                                      const next = [...editRecipeLines];
                                      next[lIdx] = { ...next[lIdx], inputMode: e.target.value as any };
                                      setEditRecipeLines(next);
                                    }}
                                    className="border border-[#e1d8c6] rounded px-2 py-1 bg-white"
                                  >
                                    <option value="plates_per_unit">By plates per stock (e.g. 1 kg = 2 plates)</option>
                                    <option value="per_plate">Exact quantity per 1 plate</option>
                                  </select>
                                </div>

                                {line.inputMode === "plates_per_unit" ? (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span>With</span>
                                    <input
                                      type="number"
                                      step="0.1"
                                      min="0.1"
                                      value={line.stockQty}
                                      onChange={e => {
                                        const next = [...editRecipeLines];
                                        next[lIdx] = { ...next[lIdx], stockQty: e.target.value };
                                        setEditRecipeLines(next);
                                      }}
                                      className="w-16 border border-[#e1d8c6] rounded px-1.5 py-1"
                                    />
                                    <input
                                      type="text"
                                      value={line.stockUnit}
                                      onChange={e => {
                                        const next = [...editRecipeLines];
                                        next[lIdx] = { ...next[lIdx], stockUnit: e.target.value };
                                        setEditRecipeLines(next);
                                      }}
                                      className="w-16 border border-[#e1d8c6] rounded px-1.5 py-1"
                                    />
                                    <span>→ makes</span>
                                    <input
                                      type="number"
                                      min="1"
                                      value={line.platesCount}
                                      onChange={e => {
                                        const next = [...editRecipeLines];
                                        next[lIdx] = { ...next[lIdx], platesCount: e.target.value };
                                        setEditRecipeLines(next);
                                      }}
                                      className="w-16 border border-[#e1d8c6] rounded px-1.5 py-1 font-bold"
                                    />
                                    <span>plates</span>
                                    <span className="text-[#14307a] font-semibold ml-1">
                                      (= {computedPerPlateBase} {selectedItem?.baseUnit || "g"} / plate)
                                    </span>
                                  </div>
                                ) : (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span>Uses</span>
                                    <input
                                      type="number"
                                      min="1"
                                      value={line.perPlateQty}
                                      onChange={e => {
                                        const next = [...editRecipeLines];
                                        next[lIdx] = { ...next[lIdx], perPlateQty: e.target.value };
                                        setEditRecipeLines(next);
                                      }}
                                      className="w-20 border border-[#e1d8c6] rounded px-1.5 py-1 font-bold"
                                    />
                                    <input
                                      type="text"
                                      value={line.perPlateUnit}
                                      onChange={e => {
                                        const next = [...editRecipeLines];
                                        next[lIdx] = { ...next[lIdx], perPlateUnit: e.target.value };
                                        setEditRecipeLines(next);
                                      }}
                                      className="w-16 border border-[#e1d8c6] rounded px-1.5 py-1"
                                    />
                                    <span>per 1 plate</span>
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                const defItem = items[0];
                                setEditRecipeLines([
                                  ...editRecipeLines,
                                  {
                                    inventoryItemId: defItem?.id || "",
                                    inputMode: "per_plate",
                                    stockQty: "1",
                                    stockUnit: defItem?.stockUnit || "kg",
                                    platesCount: "1",
                                    perPlateQty: "20",
                                    perPlateUnit: defItem?.baseUnit || "g"
                                  }
                                ]);
                              }}
                            >
                              + Add Ingredient
                            </Button>
                            <Button
                              size="sm"
                              onClick={async () => {
                                const payloadLines = editRecipeLines.map(line => {
                                  const selectedItem = items.find(i => i.id === line.inventoryItemId);
                                  if (line.inputMode === "plates_per_unit") {
                                    const baseMult =
                                      line.stockUnit === "kg" || line.stockUnit === "litre"
                                        ? 1000
                                        : line.stockUnit === "dozen"
                                        ? 12
                                        : selectedItem?.purchaseUnit === line.stockUnit && selectedItem?.purchaseConversionBase
                                        ? selectedItem.purchaseConversionBase
                                        : 1;
                                    const qtyBase = Math.max(
                                      1,
                                      Math.round((Number(line.stockQty || 1) * baseMult) / Math.max(1, Number(line.platesCount || 1)))
                                    );
                                    return {
                                      inventoryItemId: line.inventoryItemId,
                                      quantity: qtyBase,
                                      unit: selectedItem?.baseUnit || "g"
                                    };
                                  }
                                  return {
                                    inventoryItemId: line.inventoryItemId,
                                    quantity: Number(line.perPlateQty),
                                    unit: line.perPlateUnit
                                  };
                                });

                                const res = await fetch("/api/v1/inventory/recipes", {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({
                                    menuItemId: d.menuItemId,
                                    variantId: d.variantId || null,
                                    lines: payloadLines
                                  })
                                });
                                const rJson = await res.json();
                                if (!res.ok) return setError(rJson.error || "Failed to save recipe");
                                showToast(`Recipe saved for ${d.dishName}!`);
                                setEditingDishKey(null);
                                loadAll();
                              }}
                            >
                              Save Recipe
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          </Card>
        </div>
      )}

      {/* TAB 3: RECEIVE STOCK */}
      {tab === "receive" && (() => {
        const selectedRcvItem = items.find(i => i.id === rcvItemId);
        const unitOptions = Array.from(
          new Set(
            [
              selectedRcvItem?.purchaseUnit,
              selectedRcvItem?.stockUnit,
              selectedRcvItem?.baseUnit,
              "kg",
              "g",
              "litre",
              "ml",
              "pcs",
              "dozen"
            ].filter(Boolean) as string[]
          )
        );
        return (
        <Card className="p-3 md:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#14307a]">Receive Stock / Purchase Receipt</h2>
            {selectedRcvItem && (
              <span className="text-xs text-[#6b7468] bg-[#f3ece0] px-2.5 py-1 rounded-lg">
                Current Available:{" "}
                <strong className="text-[#14307a]">
                  {fmtQty(selectedRcvItem.availableBase, selectedRcvItem.stockUnit, selectedRcvItem.baseUnit)}
                </strong>
              </span>
            )}
          </div>
          <form onSubmit={handleReceiveStock} className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold mb-1">Ingredient</label>
              <select
                value={rcvItemId}
                onChange={e => {
                  setRcvItemId(e.target.value);
                  const found = items.find(i => i.id === e.target.value);
                  if (found) setRcvUnit(found.purchaseUnit || found.stockUnit);
                }}
                className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-2 text-xs bg-white"
              >
                {items.map(i => <option key={i.id} value={i.id}>{i.name} ({i.stockUnit})</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Supplier</label>
              <select value={rcvSupplierId} onChange={e => setRcvSupplierId(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-2 text-xs bg-white">
                <option value="">Cash / Walk-in</option>
                {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Quantity &amp; Unit</label>
              <div className="flex gap-2">
                <input type="number" step="0.01" min="0.01" value={rcvQty} onChange={e => setRcvQty(e.target.value)} className="flex-1 border border-[#e1d8c6] rounded-lg px-2.5 py-2 text-xs" required />
                <select value={rcvUnit} onChange={e => setRcvUnit(e.target.value)} className="w-28 border border-[#e1d8c6] rounded-lg px-2.5 py-2 text-xs bg-white">
                  {unitOptions.map(u => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Unit Price (₹)</label>
              <input type="number" step="0.01" min="0" value={rcvPriceRs} onChange={e => setRcvPriceRs(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-2 text-xs" required />
              <div className="text-[11px] text-[#6b7468] mt-1">
                Total Cost: <strong>{formatPaiseToINR(Math.round((Number(rcvQty || 0) * Number(rcvPriceRs || 0)) * 100))}</strong>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Bought By (Person Name)</label>
              <input type="text" value={rcvPurchasedBy} onChange={e => setRcvPurchasedBy(e.target.value)} placeholder="Who bought this item? (e.g. Ramesh)" className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Bill Number</label>
              <input type="text" value={rcvBillNumber} onChange={e => setRcvBillNumber(e.target.value)} placeholder="Optional" className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Payment Status</label>
              <select value={rcvPayStatus} onChange={e => setRcvPayStatus(e.target.value as any)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-2 text-xs bg-white">
                <option value="paid">Paid</option>
                <option value="unpaid">Unpaid</option>
                <option value="partly">Partly Paid</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <Button type="submit">Post Receipt &amp; Update Stock</Button>
            </div>
          </form>
        </Card>
        );
      })()}

      {/* TAB 4: PURCHASES & SUPPLIERS */}
      {tab === "purchases" && (
        <div className="space-y-3">
          <Card className="p-3 space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#14307a]">Needs Ordering ({needsOrdering.items.length})</h2>
              <Button size="sm" variant="secondary" onClick={() => { navigator.clipboard?.writeText(needsOrdering.whatsappText); showToast("Order list copied for WhatsApp"); }}>
                Copy WhatsApp List
              </Button>
            </div>
            <div className="text-xs text-[#6b7468] whitespace-pre-line">{needsOrdering.whatsappText}</div>
          </Card>

          {isManagerOrOwner && (
            <Card className="p-3 space-y-2">
              <h2 className="text-sm font-bold text-[#14307a]">Suppliers</h2>
              <div className="flex flex-col sm:flex-row gap-2">
                <input type="text" placeholder="Supplier name" value={supName} onChange={e => setSupName(e.target.value)} className="flex-1 border border-[#e1d8c6] rounded-lg px-2.5 py-1.5 text-xs" />
                <input type="text" placeholder="Phone" value={supPhone} onChange={e => setSupPhone(e.target.value)} className="border border-[#e1d8c6] rounded-lg px-2.5 py-1.5 text-xs" />
                <Button size="sm" onClick={async () => {
                  if (!supName) return;
                  await fetch("/api/v1/inventory/suppliers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: supName, phone: supPhone }) });
                  setSupName(""); setSupPhone(""); loadAll();
                }}>Add Supplier</Button>
              </div>
              {suppliers.map(s => (
                <div key={s.id} className="border border-[#e1d8c6] rounded p-2 text-xs flex justify-between">
                  <span><strong>{s.name}</strong> {s.phone ? `· ${s.phone}` : ""}</span>
                  <span>Owed: {formatPaiseToINR(s.balance_owed_paise || 0)}</span>
                </div>
              ))}
            </Card>
          )}

          <Card className="p-3 space-y-2">
            <h2 className="text-sm font-bold text-[#14307a]">Recent Receipts ({receipts.length})</h2>
            {receipts.map(r => (
              <div key={r.id} className="border border-[#e1d8c6] rounded p-2 text-xs flex flex-wrap justify-between items-center gap-2">
                <div>
                  <span><strong>{r.receipt_number}</strong> · {r.receipt_date} ({r.status})</span>
                  {r.purchased_by_name && (
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 text-[10px] font-semibold">
                      Bought by: {r.purchased_by_name}
                    </span>
                  )}
                  {Array.isArray(r.lines) && r.lines.length > 0 && (
                    <div className="text-[11px] text-[#6b7468] mt-0.5">
                      {r.lines.map((l: any) => `${l.item_name || l.inventory_item_id}: ${l.purchase_qty_display} ${l.purchase_unit} @ ${formatPaiseToINR(l.unit_price_paise || 0)}`).join(" · ")}
                    </div>
                  )}
                </div>
                <span className="font-bold">{formatPaiseToINR(r.total_paise || 0)}</span>
              </div>
            ))}
          </Card>
        </div>
      )}

      {/* TAB 5: RECIPES */}
      {tab === "recipes" && isManagerOrOwner && (
        <div className="space-y-3">
          <Card className="p-3 md:p-4 space-y-3">
            <h2 className="text-sm font-bold text-[#14307a]">Guided Recipe Builder ({missingRecipes.length} dishes missing recipe)</h2>
            <form onSubmit={handleSaveRecipe} className="grid gap-2.5 sm:grid-cols-4">
              <select value={recMenuItemId} onChange={e => setRecMenuItemId(e.target.value)} className="border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs bg-white">
                {missingRecipes.map((m: any) => (
                  <option key={`${m.menuItemId}_${m.variantId || ""}`} value={m.menuItemId}>{m.name} (Missing)</option>
                ))}
                {recipes.map((r: any) => (
                  <option key={r.id} value={r.menu_item_id}>{r.name} (Edit)</option>
                ))}
              </select>
              <select value={recIngId} onChange={e => setRecIngId(e.target.value)} className="border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs bg-white">
                {items.map(i => <option key={i.id} value={i.id}>{i.name} ({i.baseUnit})</option>)}
              </select>
              <div className="flex gap-1.5">
                <input type="number" min="1" value={recQty} onChange={e => setRecQty(e.target.value)} className="flex-1 border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs" />
                <input type="text" value={recUnit} onChange={e => setRecUnit(e.target.value)} className="w-16 border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs" />
              </div>
              <Button type="submit" size="sm">Save Recipe</Button>
            </form>
          </Card>

          <Card className="p-3 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-sm font-bold text-[#14307a]">Active Recipes ({recipes.length})</h2>
              <div className="flex items-center gap-2">
                <a href="/api/v1/inventory/recipes/csv-export" className="text-xs font-semibold text-[#14307a] underline">Export CSV</a>
                {recipes.length > 0 && (
                  <Button size="sm" variant="destructive" onClick={handleClearAllRecipes}>
                    Remove All Recipes
                  </Button>
                )}
              </div>
            </div>
            {recipes.map(r => (
              <div key={r.id} className="border border-[#e1d8c6] rounded-lg p-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{r.name} {r.needs_confirm && <span className="text-amber-700">[CONFIRM]</span>}</div>
                  <div className="text-[#6b7468]">
                    {r.lines.map((l: any) => `${l.ingredientName}: ${l.quantity_base} ${l.baseUnit}`).join(" · ")}
                  </div>
                </div>
                <div className="flex items-center gap-3 justify-between sm:justify-end">
                  <div className="text-right">
                    <div>Cost: {formatPaiseToINR(r.costPerPortionPaise)} · Price: {formatPaiseToINR(r.sellingPricePaise)}</div>
                    <div className="font-semibold text-emerald-700">Margin: {formatPaiseToINR(r.marginPaise)} ({r.foodCostPct}% FC)</div>
                  </div>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => handleDeleteRecipe(r.id, r.name)}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </Card>

          <Card className="p-3 space-y-2">
            <h2 className="text-sm font-bold text-[#14307a]">Recipe CSV Import (Dry-Run Validation)</h2>
            <textarea rows={3} value={csvText} onChange={e => setCsvText(e.target.value)} placeholder="menu_item_code,variant_code,ingredient_code,quantity,unit" className="w-full border border-[#e1d8c6] rounded-lg p-2 text-xs font-mono" />
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={async () => {
                const res = await fetch("/api/v1/inventory/recipes/csv-import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ csvText, dryRun: true }) });
                setCsvPreview(await res.json());
              }}>Validate Dry-Run</Button>
              <Button size="sm" onClick={async () => {
                await fetch("/api/v1/inventory/recipes/csv-import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ csvText, dryRun: false }) });
                setCsvPreview(null); loadAll();
              }}>Import Recipes</Button>
            </div>
            {csvPreview && <div className="text-xs text-[#6b7468]">Valid: {csvPreview.validRows} · Errors: {csvPreview.errors?.length || 0} {csvPreview.errors?.join("; ")}</div>}
          </Card>
        </div>
      )}

      {/* TAB 6: STOCK COUNT (360px Mobile Number Pad) */}
      {tab === "count" && (
        <Card className="p-4 space-y-3 max-w-md mx-auto">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#14307a]">Physical Stock Count</h2>
            {activeCountId && (
              <Button size="sm" variant="muted" onClick={() => setActiveCountId(null)}>
                Cancel
              </Button>
            )}
          </div>
          {!activeCountId ? (
            <Button onClick={handleStartCount} className="w-full">Start New Stock Count</Button>
          ) : items[countIndex] ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs text-[#6b7468]">
                <span>Item {countIndex + 1} of {items.length}</span>
                <select
                  value={countIndex}
                  onChange={e => {
                    const idx = Number(e.target.value);
                    setCountIndex(idx);
                    setCountInput(String(Math.max(0, items[idx]?.onHandBase ?? 0)));
                  }}
                  className="border border-[#e1d8c6] rounded px-2 py-1 text-xs bg-white max-w-[180px]"
                >
                  {items.map((it, idx) => (
                    <option key={it.id} value={idx}>{idx + 1}. {it.name}</option>
                  ))}
                </select>
              </div>
              <div className="text-lg font-bold text-[#1b2a22]">{items[countIndex].name}</div>
              <div className="text-xs">System: {items[countIndex].onHandBase} {items[countIndex].baseUnit}</div>
              <div className="text-2xl font-mono font-bold border border-[#e1d8c6] rounded-lg p-3 text-right bg-[#f3ece0]/50">
                {countInput} {items[countIndex].baseUnit}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {["1","2","3","4","5","6","7","8","9","0","C","←"].map(k => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      if (k === "C") setCountInput("0");
                      else if (k === "←") setCountInput(prev => prev.length > 1 ? prev.slice(0, -1) : "0");
                      else setCountInput(prev => prev === "0" ? k : prev + k);
                    }}
                    className="py-3 rounded-lg border border-[#e1d8c6] bg-white font-bold text-base active:bg-[#f3ece0] cursor-pointer"
                  >
                    {k}
                  </button>
                ))}
              </div>
              <Button onClick={handleSaveCountLine} className="w-full">
                {countIndex + 1 < items.length ? "Save & Next Item" : "Finish & Post Count"}
              </Button>
            </div>
          ) : null}
        </Card>
      )}

      {/* TAB 7: WASTAGE */}
      {tab === "wastage" && (
        <div className="space-y-3">
          <Card className="p-3 md:p-4">
            <h2 className="text-sm font-bold text-[#14307a] mb-2">Record Wastage / Spoilage</h2>
            <form onSubmit={handleRecordWastage} className="grid gap-2.5 sm:grid-cols-5">
              <select value={wstItemId} onChange={e => setWstItemId(e.target.value)} className="border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs bg-white">
                {items.map(i => <option key={i.id} value={i.id}>{i.name} ({i.baseUnit})</option>)}
              </select>
              <input type="number" min="1" value={wstQty} onChange={e => setWstQty(e.target.value)} placeholder="Qty in base unit" className="border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs" required />
              <select value={wstReason} onChange={e => setWstReason(e.target.value)} className="border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs bg-white">
                <option value="spoiled">Spoiled</option>
                <option value="dropped">Dropped</option>
                <option value="burnt">Burnt</option>
                <option value="returned_by_guest">Returned by guest</option>
                <option value="expired">Expired</option>
                <option value="other">Other</option>
              </select>
              <input type="text" value={wstNotes} onChange={e => setWstNotes(e.target.value)} placeholder="Notes (optional)" className="border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs" />
              <Button type="submit" size="sm">Log Wastage</Button>
            </form>
          </Card>
          <Card className="p-3 space-y-1.5">
            <h3 className="text-xs font-bold text-[#14307a]">Wastage History ({wastageList.length})</h3>
            {wastageList.map(w => (
              <div key={w.id} className="border border-[#e1d8c6] rounded p-2 text-xs flex justify-between items-center gap-2">
                <div>
                  <div className="font-semibold text-[#1b2a22]">
                    {w.itemName || "Inventory Item"} · {w.quantity_base} {w.baseUnit || "base units"}{" "}
                    <span className="text-[10px] uppercase bg-rose-50 text-rose-700 px-1.5 py-0.5 rounded font-bold ml-1">
                      {String(w.reason || "").replace(/_/g, " ")}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#6b7468]">
                    {w.created_at ? String(w.created_at).slice(0, 16).replace("T", " ") : ""}
                    {w.notes ? ` · ${w.notes}` : ""}
                  </div>
                </div>
                <span className="font-mono font-bold text-rose-700">{formatPaiseToINR(w.cost_paise || 0)}</span>
              </div>
            ))}
            {wastageList.length === 0 && (
              <div className="text-xs text-[#6b7468] text-center py-4">No wastage recorded yet.</div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 8: ALERTS & SETTINGS */}
      {tab === "settings" && isManagerOrOwner && settings && (
        <div className="space-y-3">
          <Card className="p-4 space-y-2.5">
            <h2 className="text-sm font-bold text-[#14307a]">Active Stock &amp; Recipe Alerts ({alerts.length})</h2>
            {alerts.length === 0 ? (
              <div className="text-xs text-[#6b7468]">No active inventory alerts.</div>
            ) : (
              <div className="space-y-2">
                {alerts.map((al: any) => (
                  <div key={al.id} className="border border-[#e1d8c6] rounded-lg p-2.5 text-xs flex flex-wrap items-center justify-between gap-2 bg-white">
                    <div>
                      <div className="font-bold text-[#1b2a22]">{al.title || al.alert_type}</div>
                      <div className="text-[#6b7468]">
                        {al.message} · State: <b className="uppercase">{al.state}</b>
                      </div>
                    </div>
                    <div className="flex gap-1.5">
                      <Button size="sm" variant="muted" onClick={() => handleSnoozeAlert(al.id, 60)}>
                        Snooze 1h
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => handleSnoozeAlert(al.id, 240)}>
                        Snooze 4h
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-4 space-y-3">
            <h2 className="text-sm font-bold text-[#14307a]">Inventory Settings</h2>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <label className="flex items-center justify-between border border-[#e1d8c6] rounded-lg p-2.5">
                <span>Consumption Moment</span>
                <select value={settings.consumptionMoment} onChange={e => handleUpdateSettings({ consumptionMoment: e.target.value })} className="border rounded px-2 py-1 bg-white">
                  <option value="preparing">Preparing</option>
                  <option value="ready">Ready</option>
                </select>
              </label>
              <label className="flex items-center justify-between border border-[#e1d8c6] rounded-lg p-2.5">
                <span>Costing Method</span>
                <select value={settings.costingMethod} onChange={e => handleUpdateSettings({ costingMethod: e.target.value })} className="border rounded px-2 py-1 bg-white">
                  <option value="weighted_average">Weighted Average</option>
                  <option value="fifo">FIFO</option>
                </select>
              </label>
              <label className="flex items-center justify-between border border-[#e1d8c6] rounded-lg p-2.5">
                <span>Allow Cooks to Receive / Count</span>
                <input type="checkbox" checked={settings.allowCookStockOps} onChange={e => handleUpdateSettings({ allowCookStockOps: e.target.checked })} />
              </label>
              <label className="flex items-center justify-between border border-[#e1d8c6] rounded-lg p-2.5">
                <span>Allow Negative Stock Override (Manager)</span>
                <input type="checkbox" checked={settings.allowNegativeOverride} onChange={e => handleUpdateSettings({ allowNegativeOverride: e.target.checked })} />
              </label>
              <label className="flex items-center justify-between border border-[#e1d8c6] rounded-lg p-2.5">
                <span>Ring on Out-of-Stock (Off = Silent/Normal)</span>
                <input type="checkbox" checked={settings.ringOnStockout} onChange={e => handleUpdateSettings({ ringOnStockout: e.target.checked })} />
              </label>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 9: REPORTS */}
      {tab === "reports" && isManagerOrOwner && reports && (
        <div className="space-y-3">
          <Card className="p-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#14307a]">Inventory Reports, Margins &amp; Variance</h2>
            <div className="flex items-center gap-2">
              <a
                href="/api/v1/inventory/reports/export-csv"
                className="px-3 py-1.5 rounded-lg bg-[#2fa36b] text-white text-xs font-bold hover:bg-[#258255]"
              >
                📥 Export Stock CSV
              </a>
              <a
                href="/api/v1/inventory/reports/export-pdf"
                className="px-3 py-1.5 rounded-lg bg-[#14307a] text-white text-xs font-bold hover:bg-[#0f245c]"
              >
                📄 Download A4 PDF
              </a>
            </div>
          </Card>

          <div className="grid gap-3 md:grid-cols-2">
            <Card className="p-3 space-y-2">
              <h3 className="text-xs font-bold text-[#14307a]">Dish Food Cost % &amp; Gross Margin ({reports.dishMargins?.length || 0})</h3>
              {(!reports.dishMargins || reports.dishMargins.length === 0) ? (
                <div className="text-xs text-[#6b7468]">No recipes configured yet.</div>
              ) : (
                <div className="space-y-1.5 max-h-64 overflow-y-auto">
                  {reports.dishMargins.map((dm: any) => (
                    <div key={dm.recipeId} className="border border-[#e1d8c6] rounded p-2 text-xs flex justify-between items-center gap-2">
                      <div>
                        <div className="font-semibold text-[#1b2a22]">{dm.dishName}</div>
                        <div className="text-[11px] text-[#6b7468]">
                          Cost {formatPaiseToINR(dm.costPaise)} · Price {formatPaiseToINR(dm.sellingPricePaise)}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-mono font-bold text-emerald-700">{formatPaiseToINR(dm.marginPaise)}</div>
                        <div className={`text-[10px] font-bold ${dm.foodCostPct > 40 ? "text-rose-700" : "text-[#6b7468]"}`}>
                          {dm.foodCostPct}% FC
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="p-3 space-y-2">
              <h3 className="text-xs font-bold text-[#14307a]">Wastage by Reason &amp; Supplier Balances</h3>
              <div className="space-y-1 text-xs">
                {Object.entries(reports.wastageByReason || {}).length === 0 ? (
                  <div className="text-[#6b7468]">No wastage recorded.</div>
                ) : (
                  Object.entries(reports.wastageByReason || {}).map(([reason, cost]) => (
                    <div key={reason} className="flex justify-between border-b border-[#eee5d3] py-1">
                      <span className="uppercase font-semibold">{reason.replace(/_/g, " ")}</span>
                      <span className="font-mono font-bold text-rose-700">{formatPaiseToINR(Number(cost))}</span>
                    </div>
                  ))
                )}
              </div>
              {Array.isArray(reports.supplierBalances) && reports.supplierBalances.length > 0 && (
                <div className="pt-2 border-t border-[#e1d8c6] space-y-1 text-xs">
                  <div className="font-bold text-[#14307a]">Supplier Payables</div>
                  {reports.supplierBalances.map((sb: any) => (
                    <div key={sb.id} className="flex justify-between">
                      <span>{sb.name}</span>
                      <span className="font-mono font-bold">{formatPaiseToINR(sb.balanceOwedPaise || 0)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <Card className="p-3 space-y-2">
            <h3 className="text-xs font-bold text-[#14307a]">Theoretical vs Actual Variance</h3>
            {reports.variance?.length === 0 ? (
              <div className="text-xs text-[#6b7468]">No consumption variance data yet.</div>
            ) : (
              reports.variance.map((v: any) => (
                <div key={v.inventoryItemId} className="border border-[#e1d8c6] rounded p-2 text-xs flex justify-between">
                  <span>{v.name}: Theo {v.theoreticalBase} {v.baseUnit} vs Actual {v.actualBase} {v.baseUnit}</span>
                  <span className="font-semibold">Gap: {v.gapBase} {v.baseUnit} ({formatPaiseToINR(v.gapCostPaise)})</span>
                </div>
              ))
            )}
          </Card>
          <Card className="p-3 space-y-2">
            <h3 className="text-xs font-bold text-[#14307a]">Negative Stock Overrides ({reports.negativeStock?.length || 0})</h3>
            {reports.negativeStock?.map((n: any) => (
              <div key={n.id} className="border border-red-200 bg-red-50 rounded p-2 text-xs flex justify-between">
                <span>{n.name}</span>
                <span className="font-bold text-red-700">{n.availableBase} {n.baseUnit}</span>
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
};
