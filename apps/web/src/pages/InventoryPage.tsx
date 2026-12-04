import React, { useEffect, useState, useMemo } from "react";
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
  const { user } = useAuth();
  const isManagerOrOwner = user?.role === "owner" || user?.role === "manager";

  const [tab, setTab] = useState<InventoryTab>("stock");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [cards, setCards] = useState<any>({});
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

  // Receive Stock Form
  const [rcvItemId, setRcvItemId] = useState("");
  const [rcvQty, setRcvQty] = useState("2");
  const [rcvUnit, setRcvUnit] = useState("kg");
  const [rcvPriceRs, setRcvPriceRs] = useState("240");
  const [rcvSupplierId, setRcvSupplierId] = useState("");
  const [rcvBillNumber, setRcvBillNumber] = useState("");
  const [rcvPayStatus, setRcvPayStatus] = useState<"paid" | "unpaid" | "partly">("paid");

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
        const [recRes, supRes, repRes] = await Promise.all([
          fetch("/api/v1/inventory/recipes"),
          fetch("/api/v1/inventory/suppliers"),
          fetch("/api/v1/inventory/reports")
        ]);
        if (recRes.ok) setRecipes((await recRes.json()).recipes || []);
        if (supRes.ok) setSuppliers((await supRes.json()).suppliers || []);
        if (repRes.ok) setReports(await repRes.json());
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
      if (search && !i.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [items, catFilter, search]);

  const handleReceiveStock = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/v1/inventory/purchases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        supplierId: rcvSupplierId || null,
        billNumber: rcvBillNumber || null,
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
    if (res.ok) {
      if (countIndex + 1 < items.length) {
        setCountIndex(countIndex + 1);
        setCountInput("0");
      } else {
        await fetch(`/api/v1/inventory/counts/${activeCountId}/post`, { method: "POST" });
        setActiveCountId(null);
        showToast("Stock count posted!");
        loadAll();
      }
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
    if (res.ok) {
      showToast("Wastage recorded");
      setWstNotes("");
      loadAll();
    }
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
          <h1 className="text-xl md:text-2xl font-bold text-[#14307a]">Inventory &amp; Recipes</h1>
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
          </div>
          <div className="space-y-2">
            {filteredItems.map(item => (
              <div key={item.id} className="border border-[#e1d8c6] rounded-lg p-2.5 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm text-[#1b2a22]">{item.name}</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#f3ece0] text-[#6b7468]">{item.categoryName}</span>
                    {item.status === "out" && <Badge status="dirty">Out</Badge>}
                    {item.status === "low" && <Badge status="occupied">Low</Badge>}
                    {item.status === "negative" && <Badge status="dirty">Negative</Badge>}
                    {!item.trackPerPlate && <span className="text-[10px] text-[#6b7468]">(Overhead)</span>}
                  </div>
                  <div className="text-xs text-[#6b7468] mt-0.5">
                    Available: <strong className="text-[#1b2a22]">{fmtQty(item.availableBase, item.stockUnit, item.baseUnit)}</strong>
                    {item.reservedBase > 0 && ` (Reserved: ${item.reservedBase} ${item.baseUnit})`}
                    {isManagerOrOwner && item.stockValuePaise > 0 && ` · Value: ${formatPaiseToINR(item.stockValuePaise)}`}
                  </div>
                </div>
                <Button size="sm" variant="secondary" onClick={() => { setRcvItemId(item.id); setRcvUnit(item.stockUnit); setTab("receive"); }}>
                  Receive
                </Button>
              </div>
            ))}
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
          <Card className="p-3 space-y-2">
            <h2 className="text-sm font-bold text-[#14307a]">
              Auto Sold-Out Dishes ({autoSoldOut.length}) · Missing Recipes ({missingRecipes.length})
            </h2>
            <div className="space-y-1.5">
              {dishes.map((d: any, idx: number) => (
                <div key={idx} className="border border-[#e1d8c6] rounded-lg p-2 text-xs flex items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold">{d.staffStatusText}</span>
                    {d.limitingIngredientName && <span className="text-[#6b7468] ml-2">Limited by {d.limitingIngredientName}</span>}
                  </div>
                  <span className={`font-bold ${d.effectiveSoldOut ? "text-red-700" : d.hasRecipe ? "text-emerald-700" : "text-amber-700"}`}>
                    {d.hasRecipe ? `${d.portionsAvailable} plates` : "Recipe missing"}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* TAB 3: RECEIVE STOCK */}
      {tab === "receive" && (
        <Card className="p-3 md:p-4">
          <h2 className="text-sm font-bold text-[#14307a] mb-3">Receive Stock / Purchase Receipt</h2>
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
                <input type="text" value={rcvUnit} onChange={e => setRcvUnit(e.target.value)} className="w-24 border border-[#e1d8c6] rounded-lg px-2.5 py-2 text-xs" required />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Unit Price (₹)</label>
              <input type="number" step="0.01" min="0" value={rcvPriceRs} onChange={e => setRcvPriceRs(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-2 text-xs" required />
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
      )}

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
              <div key={r.id} className="border border-[#e1d8c6] rounded p-2 text-xs flex justify-between">
                <span><strong>{r.receipt_number}</strong> · {r.receipt_date} ({r.status})</span>
                <span>{formatPaiseToINR(r.total_paise || 0)}</span>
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
              <a href="/api/v1/inventory/recipes/csv-export" className="text-xs font-semibold text-[#14307a] underline">Export CSV</a>
            </div>
            {recipes.map(r => (
              <div key={r.id} className="border border-[#e1d8c6] rounded-lg p-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="font-bold">{r.name} {r.needs_confirm && <span className="text-amber-700">[CONFIRM]</span>}</div>
                  <div className="text-[#6b7468]">
                    {r.lines.map((l: any) => `${l.ingredientName}: ${l.quantity_base} ${l.baseUnit}`).join(" · ")}
                  </div>
                </div>
                <div className="text-right">
                  <div>Cost: {formatPaiseToINR(r.costPerPortionPaise)} · Price: {formatPaiseToINR(r.sellingPricePaise)}</div>
                  <div className="font-semibold text-emerald-700">Margin: {formatPaiseToINR(r.marginPaise)} ({r.foodCostPct}% FC)</div>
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
          <h2 className="text-sm font-bold text-[#14307a]">Physical Stock Count</h2>
          {!activeCountId ? (
            <Button onClick={handleStartCount} className="w-full">Start New Stock Count</Button>
          ) : items[countIndex] ? (
            <div className="space-y-3">
              <div className="text-xs text-[#6b7468]">Item {countIndex + 1} of {items.length}</div>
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
                    className="py-3 rounded-lg border border-[#e1d8c6] bg-white font-bold text-base active:bg-[#f3ece0]"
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
            <form onSubmit={handleRecordWastage} className="grid gap-2.5 sm:grid-cols-4">
              <select value={wstItemId} onChange={e => setWstItemId(e.target.value)} className="border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs bg-white">
                {items.map(i => <option key={i.id} value={i.id}>{i.name} ({i.baseUnit})</option>)}
              </select>
              <input type="number" min="1" value={wstQty} onChange={e => setWstQty(e.target.value)} placeholder="Qty in base unit" className="border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs" />
              <select value={wstReason} onChange={e => setWstReason(e.target.value)} className="border border-[#e1d8c6] rounded-lg px-2 py-2 text-xs bg-white">
                <option value="spoiled">Spoiled</option>
                <option value="dropped">Dropped</option>
                <option value="burnt">Burnt</option>
                <option value="returned_by_guest">Returned by guest</option>
                <option value="expired">Expired</option>
                <option value="other">Other</option>
              </select>
              <Button type="submit" size="sm">Log Wastage</Button>
            </form>
          </Card>
          <Card className="p-3 space-y-1.5">
            {wastageList.map(w => (
              <div key={w.id} className="border border-[#e1d8c6] rounded p-2 text-xs flex justify-between">
                <span>{w.reason} · {w.quantity_base} base units</span>
                <span>{formatPaiseToINR(w.cost_paise || 0)}</span>
              </div>
            ))}
          </Card>
        </div>
      )}

      {/* TAB 8: SETTINGS */}
      {tab === "settings" && isManagerOrOwner && settings && (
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
      )}

      {/* TAB 9: REPORTS */}
      {tab === "reports" && isManagerOrOwner && reports && (
        <div className="space-y-3">
          <Card className="p-3 flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#14307a]">Inventory Reports &amp; Variance</h2>
            <a href="/api/v1/inventory/reports/export-pdf" className="text-xs font-semibold text-[#14307a] underline">Download A4 PDF</a>
          </Card>
          <Card className="p-3 space-y-2">
            <h3 className="text-xs font-bold">Theoretical vs Actual Variance</h3>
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
            <h3 className="text-xs font-bold">Negative Stock Overrides ({reports.negativeStock?.length || 0})</h3>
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
