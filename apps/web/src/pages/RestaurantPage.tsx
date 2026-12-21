import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { formatPaiseToINR, formatTableLabel, MenuItemDTO } from "@coastal-view/shared";
import { useAuth } from "../context/AuthContext";
import { POSModal } from "../components/ui/POSModal";
import { TableBillModal } from "../components/ui/TableBillModal";
import {
  Utensils,
  Layers,
  ChefHat,
  TrendingUp,
  Plus,
  RefreshCw,
  Search,
  CheckCircle,
  Clock,
  AlertCircle,
  ExternalLink,
  ArrowLeft,
  X,
  Receipt,
  Printer,
  Download,
  Pencil
} from "lucide-react";

interface TableData {
  id: string;
  tableNumber: string;
  section?: string;
  capacity: number;
  status: "free" | "busy" | "bill_requested";
  currentOrderId: string | null;
  currentOrderNumber: string | null;
  activeItemsCount: number;
  totalPaise: number;
  updatedAt: string;
}

interface SettlementBillItem {
  id: string;
  billNumber: string;
  orderId: string;
  orderNumber: string;
  kotNumbers: string[];
  targetType: "room" | "table" | "takeaway" | string;
  roomNumber?: string;
  tableNumber?: string;
  guestName?: string;
  items: {
    itemName: string;
    quantity: number;
    unitPricePaise: number;
    totalPaise: number;
    taxPercent?: number;
  }[];
  subtotalPaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  discountPaise: number;
  discountReason?: string;
  totalPaise: number;
  paymentMode: string;
  paymentStatus: string;
  splitPayment?: { cashPaise: number; upiPaise: number };
  settledByName?: string;
  settledAt: string;
  createdAt: string;
}

interface DailySalesData {
  date: string;
  totalOrders: number;
  totalRevenuePaise: number;
  netFoodPaise: number;
  taxPaise: number;
  tableRevenuePaise: number;
  roomRevenuePaise: number;
  takeawayRevenuePaise: number;
  tableOrdersCount: number;
  roomOrdersCount: number;
  takeawayOrdersCount: number;
  voidsCount: number;
  voidsPaise: number;
  categoryBreakdown: Record<string, { count: number; revenuePaise: number }>;
}

export const RestaurantPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManageTables = user?.role === "owner" || user?.role === "manager";
  const [activeTab, setActiveTab] = useState<"tables" | "menu" | "settlements" | "sales">("tables");

  // State for Tables
  const [tables, setTables] = useState<TableData[]>([]);
  const [loadingTables, setLoadingTables] = useState(false);

  // State for Menu
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemDTO[]>([]);
  const [menuSearch, setMenuSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [loadingMenu, setLoadingMenu] = useState(false);

  // State for Settlement Bills History
  const [settlementBills, setSettlementBills] = useState<SettlementBillItem[]>([]);
  const [loadingBills, setLoadingBills] = useState(false);
  const [billsSearch, setBillsSearch] = useState("");
  const [billsDate, setBillsDate] = useState("");
  const [billPreviewModal, setBillPreviewModal] = useState<{
    bill: SettlementBillItem;
    format: "80mm" | "A5" | "A4";
    html: string;
  } | null>(null);
  const [loadingBillPreview, setLoadingBillPreview] = useState(false);

  // State for Daily Sales
  const [dailySales, setDailySales] = useState<DailySalesData | null>(null);
  const [salesDate, setSalesDate] = useState<string>(() =>
    new Date(Date.now() + 330 * 60 * 1000).toISOString().split("T")[0]
  );
  const [loadingSales, setLoadingSales] = useState(false);

  // Modal State
  const [posModalOpen, setPosModalOpen] = useState(false);
  const [posTableNumber, setPosTableNumber] = useState<string | null>(null);
  const [showAddTable, setShowAddTable] = useState(false);
  const [newTableNum, setNewTableNum] = useState("");
  const [newTableCap, setNewTableCap] = useState("4");
  const [newTableSection, setNewTableSection] = useState("Restaurant");
  const [editingTable, setEditingTable] = useState<TableData | null>(null);
  const [editTableName, setEditTableName] = useState("");
  const [editTableCap, setEditTableCap] = useState("4");
  const [editTableSection, setEditTableSection] = useState("Restaurant");
  const [editTableError, setEditTableError] = useState<string | null>(null);
  const [savingTableEdit, setSavingTableEdit] = useState(false);
  const [billModalTable, setBillModalTable] = useState<string | null>(null);
  const [addItemModalOpen, setAddItemModalOpen] = useState(false);
  const [newItem, setNewItem] = useState({
    name: "",
    nameHi: "",
    categoryId: "",
    priceRupees: "",
    taxPercent: 5,
    isVeg: true,
    prepTimeMinutes: 15,
    station: "kitchen"
  });

  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const showBanner = (msg: string, isError = false) => {
    if (isError) {
      setActionError(msg);
      setTimeout(() => setActionError(null), 4000);
    } else {
      setActionSuccess(msg);
      setTimeout(() => setActionSuccess(null), 3500);
    }
  };

  // Fetch Tables
  const loadTables = useCallback(async () => {
    setLoadingTables(true);
    try {
      const res = await fetch("/api/v1/tables");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.tables) setTables(data.tables);
    } catch {
      showBanner("Failed to load tables.", true);
    } finally {
      setLoadingTables(false);
    }
  }, []);

  // Fetch Menu
  const loadMenu = useCallback(async () => {
    setLoadingMenu(true);
    try {
      const res = await fetch("/api/v1/orders/menu");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.categories) setCategories(data.categories);
      if (data.items) setMenuItems(data.items);
    } catch {
      showBanner("Failed to load menu items.", true);
    } finally {
      setLoadingMenu(false);
    }
  }, []);

  const billsAbortRef = React.useRef<AbortController | null>(null);

  // Fetch Settlement Bills
  const loadSettlementBills = useCallback(async (dateOverride?: string, searchOverride?: string) => {
    billsAbortRef.current?.abort();
    const controller = new AbortController();
    billsAbortRef.current = controller;
    setLoadingBills(true);
    try {
      const params = new URLSearchParams({ limit: "500" });
      const d = dateOverride !== undefined ? dateOverride : billsDate;
      const s = searchOverride !== undefined ? searchOverride : billsSearch;
      if (d) params.set("date", d);
      if (s.trim()) params.set("search", s.trim());
      const res = await fetch(`/api/v1/orders/settlement-bills?${params.toString()}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.bills) setSettlementBills(data.bills);
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        showBanner("Failed to load settlement bills.", true);
      }
    } finally {
      if (billsAbortRef.current === controller) {
        setLoadingBills(false);
      }
    }
  }, [billsDate, billsSearch]);

  const openSavedBillPreview = async (bill: SettlementBillItem, fmt: "80mm" | "A5" | "A4" = "80mm") => {
    setLoadingBillPreview(true);
    try {
      const params = new URLSearchParams({
        format: fmt,
        discountPaise: String(bill.discountPaise || 0),
        output: "html"
      });
      const res = await fetch(`/api/v1/orders/${bill.orderId}/bill-pdf?${params.toString()}`, {
        credentials: "include"
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.html) {
        throw new Error(json.error || "Failed to load settlement bill preview");
      }
      setBillPreviewModal({ bill, format: fmt, html: json.html });
    } catch (e: any) {
      showBanner(e.message || "Failed to open bill preview.", true);
    } finally {
      setLoadingBillPreview(false);
    }
  };

  // Fetch Sales
  const loadDailySales = useCallback(async (date: string) => {
    setLoadingSales(true);
    try {
      const res = await fetch(`/api/v1/orders/daily-sales?date=${date}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.summary) setDailySales(data.summary);
    } catch {
      showBanner("Failed to load daily sales.", true);
    } finally {
      setLoadingSales(false);
    }
  }, []);

  useEffect(() => {
    loadSettlementBills();
    return () => billsAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (activeTab === "tables") loadTables();
    if (activeTab === "menu") loadMenu();
    if (activeTab === "sales") loadDailySales(salesDate);
  }, [activeTab, loadTables, loadMenu, loadDailySales, salesDate]);

  useEffect(() => {
    if (activeTab !== "settlements") return;
    const timer = setTimeout(() => {
      loadSettlementBills();
    }, 300);
    return () => clearTimeout(timer);
  }, [activeTab, billsDate, billsSearch, loadSettlementBills]);

  // Table status toggle
  // Toggle Sold Out
  const toggleSoldOut = async (itemId: string) => {
    try {
      const res = await fetch(`/api/v1/orders/menu/${itemId}/toggle-sold-out`, {
        method: "PATCH"
      });
      if (res.ok) {
        setMenuItems(prev =>
          prev.map(item => (item.id === itemId ? { ...item, isSoldOut: !item.isSoldOut } : item))
        );
        showBanner("Menu item availability updated.");
      } else {
        const err = await res.json();
        showBanner(err.error || "Permission denied.", true);
      }
    } catch {
      showBanner("Network error toggling item status.", true);
    }
  };

  // Create Menu Item
  const handleCreateMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItem.name || !newItem.categoryId || !newItem.priceRupees) {
      showBanner("Please fill required fields (Name, Category, Price).", true);
      return;
    }

    const pricePaise = Math.round(parseFloat(newItem.priceRupees) * 100);
    if (isNaN(pricePaise) || pricePaise <= 0) {
      showBanner("Please enter a valid positive price.", true);
      return;
    }

    try {
      const res = await fetch("/api/v1/settings/menu/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category_id: newItem.categoryId,
          name: newItem.name,
          name_hi: newItem.nameHi || undefined,
          price_paise: pricePaise,
          diet: newItem.isVeg ? "V" : "N",
          station: newItem.station,
          prep_time_minutes: Number(newItem.prepTimeMinutes) || 15
        })
      });

      if (res.ok) {
        showBanner(`Item "${newItem.name}" added successfully.`);
        setAddItemModalOpen(false);
        setNewItem({
          name: "",
          nameHi: "",
          categoryId: "",
          priceRupees: "",
          taxPercent: 5,
          isVeg: true,
          prepTimeMinutes: 15,
          station: "kitchen"
        });
        loadMenu();
      } else {
        const err = await res.json();
        showBanner(err.error || "Failed to add menu item.", true);
      }
    } catch {
      showBanner("Network error creating item.", true);
    }
  };

  // Filtered menu items
  const filteredMenuItems = menuItems.filter(item => {
    const matchCat = selectedCategory === "all" || item.categoryId === selectedCategory;
    const matchSearch =
      !menuSearch ||
      item.name.toLowerCase().includes(menuSearch.toLowerCase()) ||
      (item.nameHi && item.nameHi.includes(menuSearch)) ||
      (item.code && item.code.toLowerCase().includes(menuSearch.toLowerCase()));
    return matchCat && matchSearch;
  });

  return (
    <div className="min-h-screen bg-[#f8f9fa] pb-12 font-sans text-neutral-800">
      {/* Top Header */}
      <div className="bg-[#14307a] text-white px-4 py-4 shadow-md">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/")}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors"
              title="Back to Dashboard"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h1 className="text-xl md:text-2xl font-bold flex items-center gap-2">
                <Utensils size={24} className="text-[#e8825a]" />
                Restaurant & POS Operations
              </h1>
              <p className="text-xs text-white/70">
                {tables.length} Tables · Live Menu Control · Settlement Bills History · Daily Revenue Analytics
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setPosModalOpen(true)}
              className="px-3.5 py-1.5 bg-[#e8825a] hover:bg-[#d9734b] text-white text-xs font-semibold rounded-lg shadow-sm flex items-center gap-1.5 transition-all"
            >
              <Plus size={15} /> New Food Order
            </button>
            <button
              onClick={() => navigate("/kitchen-kds")}
              className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 transition-all"
            >
              <ChefHat size={15} /> Open Cook KDS <ExternalLink size={12} />
            </button>
          </div>
        </div>
      </div>

      {/* Notifications Banner */}
      {actionSuccess && (
        <div className="bg-[#eaf7ee] border-b border-[#2cbfa3] text-[#1f7a4d] px-4 py-2 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle size={15} />
            <span>{actionSuccess}</span>
          </div>
          <button onClick={() => setActionSuccess(null)}><X size={14} /></button>
        </div>
      )}
      {actionError && (
        <div className="bg-[#fdeeed] border-b border-[#e0607a] text-[#b42323] px-4 py-2 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle size={15} />
            <span>{actionError}</span>
          </div>
          <button onClick={() => setActionError(null)}><X size={14} /></button>
        </div>
      )}

      {/* Tabs Navigation */}
      <div className="bg-white border-b border-neutral-200 sticky top-0 z-20 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto py-1">
          <button
            onClick={() => setActiveTab("tables")}
            className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 whitespace-nowrap transition-all ${
              activeTab === "tables"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/50"
                : "border-transparent text-neutral-500 hover:text-neutral-800"
            }`}
          >
            <Layers size={15} /> POS & Live Tables ({tables.length})
          </button>
          <button
            onClick={() => setActiveTab("menu")}
            className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 whitespace-nowrap transition-all ${
              activeTab === "menu"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/50"
                : "border-transparent text-neutral-500 hover:text-neutral-800"
            }`}
          >
            <Utensils size={15} /> Menu Management ({menuItems.length})
          </button>
          <button
            onClick={() => setActiveTab("settlements")}
            className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 whitespace-nowrap transition-all ${
              activeTab === "settlements"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/50"
                : "border-transparent text-neutral-500 hover:text-neutral-800"
            }`}
          >
            <Receipt size={15} /> Settlement Bills History ({settlementBills.length})
          </button>
          <button
            onClick={() => setActiveTab("sales")}
            className={`px-4 py-2.5 text-xs font-semibold flex items-center gap-2 border-b-2 whitespace-nowrap transition-all ${
              activeTab === "sales"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/50"
                : "border-transparent text-neutral-500 hover:text-neutral-800"
            }`}
          >
            <TrendingUp size={15} /> Daily Sales & Analytics
          </button>
        </div>
      </div>

      {/* Main Tab Content */}
      <div className="max-w-7xl mx-auto px-4 py-6">
        {/* ========================================================= */}
        {/* TAB 1: POS & LIVE TABLES                                  */}
        {/* ========================================================= */}
        {activeTab === "tables" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-neutral-900">Dining Floor ({tables.length} Tables)</h2>
                <p className="text-xs text-neutral-500">
                  Real-time occupancy status, active table folios, and quick action controls.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Free
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span> Occupied
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span> Bill Requested
                </span>
                {canManageTables && (
                  <button
                    type="button"
                    onClick={() => setShowAddTable(s => !s)}
                    className="px-2.5 py-1 bg-[#14307a] hover:bg-[#0f245c] text-white rounded-md font-semibold cursor-pointer"
                  >
                    {showAddTable ? "Cancel" : "+ Add Table"}
                  </button>
                )}
                <button
                  onClick={loadTables}
                  className="p-1.5 text-neutral-500 hover:text-neutral-800 hover:bg-neutral-100 rounded-md"
                  title="Refresh tables"
                >
                  <RefreshCw size={14} className={loadingTables ? "animate-spin" : ""} />
                </button>
              </div>
            </div>

            {showAddTable && (
              <form
                onSubmit={async e => {
                  e.preventDefault();
                  if (!newTableNum.trim()) return;
                  const res = await fetch("/api/v1/tables", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      tableNumber: newTableNum.trim(),
                      capacity: Number(newTableCap) || 4,
                      section: newTableSection
                    })
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    showBanner(data.error || "Failed to add table.", true);
                    return;
                  }
                  showBanner(`Table ${data.table?.table_number || newTableNum} added!`);
                  setNewTableNum("");
                  setShowAddTable(false);
                  loadTables();
                }}
                className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 flex flex-wrap items-end gap-2.5 text-xs"
              >
                <div>
                  <label className="block font-semibold mb-1">Table Name / Number *</label>
                  <input
                    type="text"
                    value={newTableNum}
                    onChange={e => setNewTableNum(e.target.value)}
                    placeholder="e.g. 9 or Garden-1"
                    className="border border-neutral-300 rounded-md px-2.5 py-1.5 bg-white"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Capacity</label>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    value={newTableCap}
                    onChange={e => setNewTableCap(e.target.value)}
                    className="w-20 border border-neutral-300 rounded-md px-2.5 py-1.5 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Section</label>
                  <select
                    value={newTableSection}
                    onChange={e => setNewTableSection(e.target.value)}
                    className="border border-neutral-300 rounded-md px-2.5 py-1.5 bg-white"
                  >
                    <option value="Restaurant">Restaurant</option>
                    <option value="Mocktail Counter">Mocktail Counter</option>
                    <option value="Outdoor">Outdoor</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md font-bold cursor-pointer"
                >
                  Save Extra Table
                </button>
              </form>
            )}

            {/* Tables Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
              {tables.map(table => {
                const isBusy = table.status === "busy";
                const isBillReq = table.status === "bill_requested";
                const isFree = table.status === "free";

                let borderClr = "border-emerald-200 bg-emerald-50/30";
                let badgeClr = "bg-emerald-100 text-emerald-800";
                if (isBusy) {
                  borderClr = "border-2 border-amber-400 bg-amber-100/70";
                  badgeClr = "bg-amber-500 text-white font-bold";
                }
                if (isBillReq) {
                  borderClr = "border-2 border-rose-400 bg-rose-100/70";
                  badgeClr = "bg-rose-600 text-white font-bold";
                }

                return (
                  <div
                    key={table.id}
                    onClick={() => {
                      if (isFree) {
                        setPosTableNumber(table.tableNumber);
                        setPosModalOpen(true);
                      } else {
                        setBillModalTable(table.tableNumber);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={e => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        if (isFree) {
                          setPosTableNumber(table.tableNumber);
                          setPosModalOpen(true);
                        } else {
                          setBillModalTable(table.tableNumber);
                        }
                      }
                    }}
                    className={`rounded-xl border p-3 flex flex-col justify-between shadow-xs transition-all hover:shadow-md cursor-pointer ${borderClr}`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1.5">
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full uppercase shrink-0 ${badgeClr}`}>
                          {table.status === "busy" ? "Occupied" : table.status.replace("_", " ")}
                        </span>
                        {canManageTables && (
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation();
                              setEditingTable(table);
                              setEditTableName(table.tableNumber);
                              setEditTableCap(String(table.capacity || 4));
                              setEditTableSection(
                                table.section || (table.tableNumber.startsWith("MC-") ? "Mocktail Counter" : "Restaurant")
                              );
                              setEditTableError(null);
                            }}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold text-[#14307a] bg-white/90 hover:bg-white border border-neutral-300 rounded cursor-pointer shrink-0"
                            title={`Edit ${formatTableLabel(table.tableNumber)}`}
                            aria-label={`Edit ${formatTableLabel(table.tableNumber)}`}
                          >
                            <Pencil size={10} /> Edit
                          </button>
                        )}
                      </div>
                      <div className="text-sm font-bold text-neutral-900 leading-snug mb-0.5 break-words">
                        {formatTableLabel(table.tableNumber)}
                      </div>
                      <p className="text-[11px] text-neutral-500 mb-2">
                        {table.section || (table.tableNumber.startsWith("MC-") ? "Mocktail Counter" : "Restaurant")} · Cap: {table.capacity}
                      </p>

                      {isBusy || isBillReq ? (
                        <div className="bg-white/80 rounded-md p-2 border border-neutral-200 text-xs space-y-1 mb-2">
                          <div className="flex justify-between text-[11px] text-neutral-600">
                            <span>Order:</span>
                            <span className="font-mono font-bold text-neutral-900">{table.currentOrderNumber || "Active"}</span>
                          </div>
                          <div className="flex justify-between text-[11px] text-neutral-600">
                            <span>Items:</span>
                            <b>{table.activeItemsCount} items</b>
                          </div>
                          <div className="flex justify-between text-xs font-bold text-[#14307a] border-t border-neutral-100 pt-1">
                            <span>Total:</span>
                            <span>{formatPaiseToINR(table.totalPaise)}</span>
                          </div>
                        </div>
                      ) : (
                        <div className="h-16 flex items-center justify-center text-xs text-neutral-400 italic">
                          Ready for guests
                        </div>
                      )}
                    </div>

                    <div className="space-y-1 pt-2 border-t border-neutral-200/60">
                      {isFree && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setPosTableNumber(table.tableNumber);
                            setPosModalOpen(true);
                          }}
                          className="w-full py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[11px] font-semibold transition-all cursor-pointer"
                        >
                          Seat & Order
                        </button>
                      )}
                      {isBusy && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setBillModalTable(table.tableNumber);
                          }}
                          className="w-full py-1 bg-amber-600 hover:bg-amber-700 text-white rounded text-[11px] font-semibold transition-all cursor-pointer"
                        >
                          Edit / Request Bill
                        </button>
                      )}
                      {isBillReq && (
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setBillModalTable(table.tableNumber);
                          }}
                          className="w-full py-1 bg-rose-600 hover:bg-rose-700 text-white rounded text-[11px] font-semibold transition-all cursor-pointer"
                        >
                          Edit / Settle & Free
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 2: MENU MANAGEMENT                                    */}
        {/* ========================================================= */}
        {activeTab === "menu" && (
          <div className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-neutral-900">Food & Beverage Catalogue</h2>
                <p className="text-xs text-neutral-500">
                  Manage restaurant items, integer prices in paise, tax categories, and live sold-out switches.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setAddItemModalOpen(true)}
                  className="px-3 py-1.5 bg-[#14307a] hover:bg-[#0f245c] text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 shadow-xs"
                >
                  <Plus size={14} /> Add Menu Item
                </button>
                <button
                  onClick={loadMenu}
                  className="p-1.5 text-neutral-500 hover:text-neutral-800 hover:bg-neutral-100 rounded-md"
                  title="Refresh menu"
                >
                  <RefreshCw size={14} className={loadingMenu ? "animate-spin" : ""} />
                </button>
              </div>
            </div>

            {/* Filter and Search Bar */}
            <div className="bg-white p-3 rounded-xl border border-neutral-200 flex flex-col md:flex-row gap-3 items-center justify-between">
              <div className="relative w-full md:w-72">
                <Search size={14} className="absolute left-3 top-2.5 text-neutral-400" />
                <input
                  type="text"
                  placeholder="Search item, Hindi name, code..."
                  value={menuSearch}
                  onChange={e => setMenuSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg focus:outline-hidden focus:border-[#14307a]"
                />
              </div>

              <div className="flex gap-1 overflow-x-auto w-full md:w-auto py-0.5">
                <button
                  onClick={() => setSelectedCategory("all")}
                  className={`px-3 py-1 text-xs rounded-full font-semibold transition-all ${
                    selectedCategory === "all"
                      ? "bg-[#14307a] text-white"
                      : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                  }`}
                >
                  All ({menuItems.length})
                </button>
                {categories.map(c => (
                  <button
                    key={c.id}
                    onClick={() => setSelectedCategory(c.id)}
                    className={`px-3 py-1 text-xs rounded-full font-semibold transition-all whitespace-nowrap ${
                      selectedCategory === c.id
                        ? "bg-[#14307a] text-white"
                        : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200"
                    }`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Menu Items Table */}
            <div className="bg-white rounded-xl border border-neutral-200 shadow-xs overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-600 uppercase font-semibold">
                    <tr>
                      <th className="py-2.5 px-3">Item Name</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Diet</th>
                      <th className="py-2.5 px-3">Station</th>
                      <th className="py-2.5 px-3 text-right">Price (₹)</th>
                      <th className="py-2.5 px-3 text-center">Tax %</th>
                      <th className="py-2.5 px-3 text-center">Availability</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {filteredMenuItems.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-neutral-400">
                          No menu items found.
                        </td>
                      </tr>
                    ) : (
                      filteredMenuItems.map(item => (
                        <tr key={item.id} className="hover:bg-neutral-50/70 transition-colors">
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-neutral-900">{item.name}</div>
                            {item.nameHi && <div className="text-[10px] text-neutral-400">{item.nameHi}</div>}
                          </td>
                          <td className="py-2.5 px-3 text-neutral-600">{item.categoryName}</td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                item.isVeg
                                  ? "bg-emerald-100 text-emerald-800 border border-emerald-300"
                                  : "bg-rose-100 text-rose-800 border border-rose-300"
                              }`}
                            >
                              {item.isVeg ? "VEG" : "NON-VEG"}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 capitalize text-neutral-600">{item.station}</td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-neutral-900">
                            {formatPaiseToINR(item.pricePaise)}
                          </td>
                          <td className="py-2.5 px-3 text-center font-mono text-neutral-600">
                            {item.taxPercent}%
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                item.isSoldOut
                                  ? "bg-rose-100 text-rose-700"
                                  : "bg-emerald-100 text-emerald-700"
                              }`}
                            >
                              {item.isSoldOut ? "SOLD OUT" : "IN STOCK"}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <button
                              onClick={() => toggleSoldOut(item.id)}
                              className={`text-[11px] font-semibold px-2 py-1 rounded transition-colors ${
                                item.isSoldOut
                                  ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200"
                                  : "bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                              }`}
                            >
                              {item.isSoldOut ? "Mark In Stock" : "Mark Sold Out"}
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 3: SETTLEMENT BILLS HISTORY                           */}
        {/* ========================================================= */}
        {activeTab === "settlements" && (
          <div className="space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-neutral-900">Settlement Bills History</h2>
                <p className="text-xs text-neutral-500">
                  Automatically saved restaurant &amp; POS settlement bills with payment details, GST, and printable receipts.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search size={13} className="absolute left-2.5 top-2 text-neutral-400" />
                  <input
                    type="text"
                    value={billsSearch}
                    onChange={e => setBillsSearch(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === "Enter") loadSettlementBills(billsDate, e.currentTarget.value);
                    }}
                    placeholder="Search bill #, table, item, mode..."
                    className="pl-8 pr-2.5 py-1 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:border-[#14307a] w-56"
                  />
                </div>
                <input
                  type="date"
                  value={billsDate}
                  onChange={e => {
                    setBillsDate(e.target.value);
                    loadSettlementBills(e.target.value, billsSearch);
                  }}
                  className="px-2.5 py-1 text-xs bg-white border border-neutral-300 rounded-lg focus:outline-hidden focus:border-[#14307a]"
                />
                {billsDate && (
                  <button
                    type="button"
                    onClick={() => {
                      setBillsDate("");
                      loadSettlementBills("", billsSearch);
                    }}
                    className="px-2 py-1 text-xs bg-neutral-100 hover:bg-neutral-200 text-neutral-700 rounded-lg font-medium"
                  >
                    All Dates
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => loadSettlementBills(billsDate, billsSearch)}
                  className="px-2.5 py-1 bg-[#14307a] hover:bg-[#0f245c] text-white text-xs font-semibold rounded-lg"
                >
                  Filter
                </button>
                <button
                  onClick={() => loadSettlementBills(billsDate, billsSearch)}
                  className="p-1.5 text-neutral-500 hover:text-neutral-800 hover:bg-neutral-100 rounded-md"
                  title="Refresh settlement bills"
                >
                  <RefreshCw size={14} className={loadingBills ? "animate-spin" : ""} />
                </button>
              </div>
            </div>

            {/* Summary Strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="bg-white p-3 rounded-xl border border-neutral-200 shadow-xs">
                <span className="text-[10px] text-neutral-500 font-semibold uppercase block">Saved Settlement Bills</span>
                <span className="text-lg font-bold font-mono text-[#14307a] mt-0.5 block">{settlementBills.length}</span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-neutral-200 shadow-xs">
                <span className="text-[10px] text-neutral-500 font-semibold uppercase block">Total Settled Amount</span>
                <span className="text-lg font-bold font-mono text-emerald-700 mt-0.5 block">
                  {formatPaiseToINR(settlementBills.reduce((s, b) => s + (b.totalPaise || 0), 0))}
                </span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-neutral-200 shadow-xs">
                <span className="text-[10px] text-neutral-500 font-semibold uppercase block">Total GST Collected</span>
                <span className="text-lg font-bold font-mono text-amber-700 mt-0.5 block">
                  {formatPaiseToINR(settlementBills.reduce((s, b) => s + (b.taxPaise || 0), 0))}
                </span>
              </div>
              <div className="bg-white p-3 rounded-xl border border-neutral-200 shadow-xs">
                <span className="text-[10px] text-neutral-500 font-semibold uppercase block">Total Discounts</span>
                <span className="text-lg font-bold font-mono text-rose-700 mt-0.5 block">
                  {formatPaiseToINR(settlementBills.reduce((s, b) => s + (b.discountPaise || 0), 0))}
                </span>
              </div>
            </div>

            {/* Settlement Bills Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {settlementBills.length === 0 ? (
                <div className="col-span-full py-12 text-center text-neutral-400 bg-white rounded-xl border border-neutral-200">
                  No settlement bills saved yet. Settled table and takeaway bills appear here automatically.
                </div>
              ) : (
                settlementBills.map(bill => {
                  const dest =
                    bill.targetType === "table" && bill.tableNumber
                      ? formatTableLabel(bill.tableNumber)
                      : bill.targetType === "room" && bill.roomNumber
                      ? `Room ${bill.roomNumber}`
                      : "Takeaway";

                  const modeLabel = (bill.paymentMode || "cash").toUpperCase();
                  const modeBadge =
                    modeLabel === "UPI"
                      ? "bg-indigo-100 text-indigo-800 border border-indigo-300"
                      : modeLabel === "CARD"
                      ? "bg-sky-100 text-sky-800 border border-sky-300"
                      : modeLabel === "SPLIT"
                      ? "bg-amber-100 text-amber-800 border border-amber-300"
                      : "bg-emerald-100 text-emerald-800 border border-emerald-300";

                  return (
                    <div
                      key={bill.id}
                      className="bg-white rounded-xl border border-neutral-200 p-4 shadow-xs flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-start justify-between border-b border-neutral-100 pb-2 mb-2 gap-2">
                          <div>
                            <div className="font-mono font-bold text-sm text-[#14307a]">{bill.billNumber}</div>
                            <div className="text-[11px] text-neutral-500">
                              {bill.orderNumber} · Dest: <b className="text-neutral-700">{dest}</b>
                            </div>
                          </div>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase whitespace-nowrap ${modeBadge}`}>
                            PAID · {modeLabel}
                          </span>
                        </div>

                        {/* Items list */}
                        <div className="space-y-1 py-1 text-xs max-h-36 overflow-y-auto">
                          {bill.items.map((it, idx) => (
                            <div key={idx} className="flex justify-between items-center text-neutral-800 gap-2">
                              <span className="truncate">
                                {it.itemName} <span className="text-neutral-400">×{it.quantity}</span>
                              </span>
                              <b className="font-mono text-[11px] whitespace-nowrap">
                                {formatPaiseToINR(it.totalPaise)}
                              </b>
                            </div>
                          ))}
                        </div>

                        {/* Bill Totals */}
                        <div className="mt-2 pt-2 border-t border-dashed border-neutral-200 space-y-0.5 text-[11px] text-neutral-600">
                          <div className="flex justify-between">
                            <span>Subtotal</span>
                            <span className="font-mono">{formatPaiseToINR(bill.subtotalPaise)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>GST (CGST + SGST)</span>
                            <span className="font-mono">{formatPaiseToINR(bill.taxPaise)}</span>
                          </div>
                          {bill.discountPaise > 0 && (
                            <div className="flex justify-between text-emerald-700">
                              <span>Discount{bill.discountReason ? ` (${bill.discountReason})` : ""}</span>
                              <span className="font-mono">-{formatPaiseToINR(bill.discountPaise)}</span>
                            </div>
                          )}
                          <div className="flex justify-between font-bold text-xs text-[#14307a] pt-1 border-t border-neutral-100">
                            <span>Grand Total</span>
                            <span className="font-mono">{formatPaiseToINR(bill.totalPaise)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-neutral-100 pt-2.5 mt-3 flex items-center justify-between gap-2 text-[10px] text-neutral-500">
                        <div>
                          <div className="flex items-center gap-1">
                            <Clock size={11} />
                            {new Date(bill.settledAt).toLocaleString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit"
                            })}
                          </div>
                          {bill.settledByName && <div>By: <b>{bill.settledByName}</b></div>}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={loadingBillPreview}
                            onClick={() => openSavedBillPreview(bill, "80mm")}
                            className="px-2 py-1 rounded bg-[#14307a]/10 hover:bg-[#14307a]/20 text-[#14307a] font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Printer size={11} /> View / Print
                          </button>
                          <a
                            href={`/api/v1/orders/${bill.orderId}/bill-pdf?format=80mm`}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold flex items-center gap-1"
                          >
                            <Download size={11} /> PDF
                          </a>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 4: DAILY SALES & ANALYTICS                            */}
        {/* ========================================================= */}
        {activeTab === "sales" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-neutral-900">Food & Beverage Sales Analytics</h2>
                <p className="text-xs text-neutral-500">
                  Comprehensive audit of daily restaurant revenue, tax breakdown, and category volumes.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={salesDate}
                  onChange={e => {
                    setSalesDate(e.target.value);
                    loadDailySales(e.target.value);
                  }}
                  className="px-2.5 py-1 text-xs border border-neutral-300 rounded-lg focus:outline-hidden focus:border-[#14307a]"
                />
                <button
                  onClick={() => loadDailySales(salesDate)}
                  className="p-1.5 text-neutral-500 hover:text-neutral-800 hover:bg-neutral-100 rounded-md"
                  title="Refresh sales"
                >
                  <RefreshCw size={14} className={loadingSales ? "animate-spin" : ""} />
                </button>
              </div>
            </div>

            {dailySales ? (
              <div className="space-y-6">
                {/* 4 Summary Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
                    <span className="text-[11px] text-neutral-500 font-semibold block uppercase">Total F&B Revenue</span>
                    <span className="text-xl font-bold font-mono text-[#14307a] mt-1 block">
                      {formatPaiseToINR(dailySales.totalRevenuePaise)}
                    </span>
                    <span className="text-[10px] text-neutral-400 mt-0.5 block">{dailySales.totalOrders} total orders</span>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
                    <span className="text-[11px] text-neutral-500 font-semibold block uppercase">Net Food Charges</span>
                    <span className="text-xl font-bold font-mono text-emerald-700 mt-1 block">
                      {formatPaiseToINR(dailySales.netFoodPaise)}
                    </span>
                    <span className="text-[10px] text-neutral-400 mt-0.5 block">Excluding GST</span>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
                    <span className="text-[11px] text-neutral-500 font-semibold block uppercase">GST Collected</span>
                    <span className="text-xl font-bold font-mono text-amber-700 mt-1 block">
                      {formatPaiseToINR(dailySales.taxPaise)}
                    </span>
                    <span className="text-[10px] text-neutral-400 mt-0.5 block">CGST + SGST (5%)</span>
                  </div>

                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
                    <span className="text-[11px] text-neutral-500 font-semibold block uppercase">Voids & Cancellations</span>
                    <span className="text-xl font-bold font-mono text-rose-700 mt-1 block">
                      {formatPaiseToINR(dailySales.voidsPaise)}
                    </span>
                    <span className="text-[10px] text-neutral-400 mt-0.5 block">{dailySales.voidsCount} voided items</span>
                  </div>
                </div>

                {/* Target Breakdown & Categories */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {/* Revenue Channels */}
                  <div className="bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
                    <h3 className="text-xs font-bold text-neutral-900 uppercase tracking-wider mb-3">
                      Revenue by Channel
                    </h3>
                    <div className="space-y-3 text-xs">
                      <div className="p-2.5 rounded-lg bg-neutral-50 border border-neutral-100 flex justify-between items-center">
                        <div>
                          <b>Dine-in Tables</b>
                          <div className="text-[10px] text-neutral-500">{dailySales.tableOrdersCount} orders</div>
                        </div>
                        <span className="font-mono font-bold text-[#14307a]">
                          {formatPaiseToINR(dailySales.tableRevenuePaise)}
                        </span>
                      </div>

                      <div className="p-2.5 rounded-lg bg-neutral-50 border border-neutral-100 flex justify-between items-center">
                        <div>
                          <b>In-Room Dining</b>
                          <div className="text-[10px] text-neutral-500">{dailySales.roomOrdersCount} orders</div>
                        </div>
                        <span className="font-mono font-bold text-[#14307a]">
                          {formatPaiseToINR(dailySales.roomRevenuePaise)}
                        </span>
                      </div>

                      <div className="p-2.5 rounded-lg bg-neutral-50 border border-neutral-100 flex justify-between items-center">
                        <div>
                          <b>Takeaway / Pickup</b>
                          <div className="text-[10px] text-neutral-500">{dailySales.takeawayOrdersCount} orders</div>
                        </div>
                        <span className="font-mono font-bold text-[#14307a]">
                          {formatPaiseToINR(dailySales.takeawayRevenuePaise)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Category Breakdown */}
                  <div className="md:col-span-2 bg-white p-4 rounded-xl border border-neutral-200 shadow-xs">
                    <h3 className="text-xs font-bold text-neutral-900 uppercase tracking-wider mb-3">
                      Sales Volume by Category
                    </h3>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-neutral-50 border-b border-neutral-200 text-neutral-600 font-semibold">
                          <tr>
                            <th className="py-2 px-3">Category</th>
                            <th className="py-2 px-3 text-center">Items Sold</th>
                            <th className="py-2 px-3 text-right">Revenue (₹)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {Object.entries(dailySales.categoryBreakdown).length === 0 ? (
                            <tr>
                              <td colSpan={3} className="py-4 text-center text-neutral-400">
                                No category data for this date.
                              </td>
                            </tr>
                          ) : (
                            Object.entries(dailySales.categoryBreakdown).map(([catName, stats]) => (
                              <tr key={catName}>
                                <td className="py-2 px-3 font-semibold text-neutral-800">{catName}</td>
                                <td className="py-2 px-3 text-center font-mono">{stats.count}</td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-[#14307a]">
                                  {formatPaiseToINR(stats.revenuePaise)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-12 text-center text-neutral-400 bg-white rounded-xl border border-neutral-200">
                Loading sales summary...
              </div>
            )}
          </div>
        )}
      </div>

      {/* POS Modal for Placing Orders */}
      <POSModal
        isOpen={posModalOpen}
        defaultTableNumber={posTableNumber}
        onClose={() => {
          setPosModalOpen(false);
          setPosTableNumber(null);
        }}
        onOrderSuccess={() => {
          showBanner("Order submitted to kitchen successfully!");
          loadTables();
          loadSettlementBills();
        }}
      />

      {/* Add Menu Item Modal */}
      {addItemModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full overflow-hidden border border-neutral-200">
            <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
              <b className="text-sm">Add New Food Item</b>
              <button onClick={() => setAddItemModalOpen(false)} className="text-white/80 hover:text-white">
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateMenuItem} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Item Name (English) *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Paneer Butter Masala"
                  value={newItem.name}
                  onChange={e => setNewItem({ ...newItem, name: e.target.value })}
                  className="w-full border border-neutral-300 rounded px-2.5 py-1.5 focus:border-[#14307a] focus:outline-hidden"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Hindi Name (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. पनीर बटर मसाला"
                  value={newItem.nameHi}
                  onChange={e => setNewItem({ ...newItem, nameHi: e.target.value })}
                  className="w-full border border-neutral-300 rounded px-2.5 py-1.5 focus:border-[#14307a] focus:outline-hidden"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Category *</label>
                  <select
                    required
                    value={newItem.categoryId}
                    onChange={e => setNewItem({ ...newItem, categoryId: e.target.value })}
                    className="w-full border border-neutral-300 rounded px-2.5 py-1.5 focus:border-[#14307a] focus:outline-hidden"
                  >
                    <option value="">Select Category</option>
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">Price in ₹ (Paise exact) *</label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    placeholder="250.00"
                    value={newItem.priceRupees}
                    onChange={e => setNewItem({ ...newItem, priceRupees: e.target.value })}
                    className="w-full border border-neutral-300 rounded px-2.5 py-1.5 focus:border-[#14307a] focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Diet Type</label>
                  <select
                    value={newItem.isVeg ? "veg" : "non-veg"}
                    onChange={e => setNewItem({ ...newItem, isVeg: e.target.value === "veg" })}
                    className="w-full border border-neutral-300 rounded px-2.5 py-1.5 focus:border-[#14307a] focus:outline-hidden"
                  >
                    <option value="veg">Veg (शाकाहारी)</option>
                    <option value="non-veg">Non-Veg (मांसाहारी)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">Prep Time (mins)</label>
                  <input
                    type="number"
                    min="1"
                    value={newItem.prepTimeMinutes}
                    onChange={e => setNewItem({ ...newItem, prepTimeMinutes: Number(e.target.value) })}
                    className="w-full border border-neutral-300 rounded px-2.5 py-1.5 focus:border-[#14307a] focus:outline-hidden"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-neutral-200 mt-2">
                <button
                  type="button"
                  onClick={() => setAddItemModalOpen(false)}
                  className="px-3 py-1.5 border border-neutral-300 rounded text-neutral-600 hover:bg-neutral-50 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#14307a] hover:bg-[#0f245c] text-white rounded font-semibold shadow-xs"
                >
                  Save Item
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <TableBillModal
        isOpen={Boolean(billModalTable)}
        tableNumber={billModalTable}
        onClose={() => setBillModalTable(null)}
        onItemsSaved={() => {
          loadTables();
          loadDailySales(salesDate);
        }}
        onSuccess={msg => {
          showBanner(msg);
          loadTables();
          loadSettlementBills();
          loadDailySales(salesDate);
        }}
        onAddMoreItems={(tblNum) => {
          setPosTableNumber(tblNum || billModalTable);
          setPosModalOpen(true);
        }}
      />

      {/* Saved Settlement Bill Preview Modal */}
      {billPreviewModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden border border-neutral-200">
            <div className="bg-[#14307a] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-sm">{billPreviewModal.bill.billNumber} · {billPreviewModal.bill.orderNumber}</div>
                <div className="text-[11px] text-white/75">
                  Paid ({billPreviewModal.bill.paymentMode.toUpperCase()}) · {formatPaiseToINR(billPreviewModal.bill.totalPaise)}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {(["80mm", "A5", "A4"] as const).map(fmt => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => openSavedBillPreview(billPreviewModal.bill, fmt)}
                    className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer ${
                      billPreviewModal.format === fmt ? "bg-[#e8825a] text-white" : "bg-white/15 text-white hover:bg-white/25"
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    const frame = document.getElementById("settlement-bill-preview-frame") as HTMLIFrameElement | null;
                    frame?.contentWindow?.focus();
                    frame?.contentWindow?.print();
                  }}
                  className="px-2.5 py-1 rounded bg-white text-[#14307a] text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Printer size={12} /> Print
                </button>
                <a
                  href={`/api/v1/orders/${billPreviewModal.bill.orderId}/bill-pdf?format=${billPreviewModal.format}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-2.5 py-1 rounded bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
                >
                  <Download size={12} /> PDF
                </a>
                <button
                  type="button"
                  onClick={() => setBillPreviewModal(null)}
                  className="p-1 text-white/80 hover:text-white cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-neutral-100 p-4 flex justify-center">
              <iframe
                id="settlement-bill-preview-frame"
                title="Settlement Bill Preview"
                srcDoc={billPreviewModal.html}
                className={`bg-white shadow border border-neutral-300 h-[65vh] ${
                  billPreviewModal.format === "80mm" ? "w-[330px]" : billPreviewModal.format === "A5" ? "w-[540px]" : "w-full"
                }`}
              />
            </div>
          </div>
        </div>
      )}

      {/* Edit Table Modal */}
      {editingTable && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md sm:rounded-2xl rounded-t-2xl shadow-2xl border border-neutral-200 overflow-hidden">
            <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold">Edit Table · {formatTableLabel(editingTable.tableNumber)}</h3>
                <p className="text-[11px] text-white/75">
                  Change table display name, seating capacity, or dining section.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTable(null)}
                className="p-1 text-white/80 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <form
              onSubmit={async e => {
                e.preventDefault();
                const trimmed = editTableName.trim();
                if (!trimmed) {
                  setEditTableError("Table name cannot be empty.");
                  return;
                }
                setSavingTableEdit(true);
                setEditTableError(null);
                try {
                  const res = await fetch(`/api/v1/tables/${encodeURIComponent(editingTable.id)}`, {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    credentials: "include",
                    body: JSON.stringify({
                      tableNumber: trimmed,
                      capacity: Math.max(1, Number(editTableCap) || 1),
                      section: editTableSection.trim() || "Restaurant"
                    })
                  });
                  const data = await res.json();
                  if (!res.ok) {
                    setEditTableError(data.error || "Failed to update table.");
                    return;
                  }
                  showBanner(`Updated ${formatTableLabel(data.table?.table_number || trimmed)}!`);
                  setEditingTable(null);
                  loadTables();
                } catch {
                  setEditTableError("Network error while saving table changes.");
                } finally {
                  setSavingTableEdit(false);
                }
              }}
              className="p-4 space-y-3 text-xs"
            >
              {editTableError && (
                <div className="bg-red-50 border border-red-300 text-red-800 px-3 py-2 rounded-lg font-semibold">
                  {editTableError}
                </div>
              )}
              <div>
                <label className="block font-semibold text-neutral-800 mb-1">Table Name / Number *</label>
                <input
                  type="text"
                  value={editTableName}
                  onChange={e => setEditTableName(e.target.value)}
                  placeholder="e.g. 1, VIP 1, Poolside, Garden-2"
                  className="w-full border border-neutral-300 rounded-lg px-3 py-2 bg-white text-sm"
                  autoFocus
                  required
                />
                <p className="text-[11px] text-neutral-500 mt-1">
                  Shows as: <b className="text-neutral-800">{formatTableLabel(editTableName) || "—"}</b> (use numbers like{" "}
                  <code>9</code> for &ldquo;Table 9&rdquo; or any custom name like &ldquo;Poolside 1&rdquo;)
                </p>
              </div>
              <div>
                <label className="block font-semibold text-neutral-800 mb-1">Guest Capacity</label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  value={editTableCap}
                  onChange={e => setEditTableCap(e.target.value)}
                  className="w-full border border-neutral-300 rounded-lg px-3 py-2 bg-white text-sm"
                  required
                />
              </div>
              <div>
                <label className="block font-semibold text-neutral-800 mb-1">Section</label>
                <input
                  type="text"
                  value={editTableSection}
                  onChange={e => setEditTableSection(e.target.value)}
                  placeholder="e.g. Restaurant, Mocktail Counter, Outdoor"
                  className="w-full border border-neutral-300 rounded-lg px-3 py-2 bg-white text-sm mb-1.5"
                />
                <div className="flex flex-wrap gap-1.5">
                  {["Restaurant", "Mocktail Counter", "Outdoor", "Poolside", "Garden"].map(sec => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setEditTableSection(sec)}
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border cursor-pointer ${
                        editTableSection === sec
                          ? "bg-[#14307a] text-white border-[#14307a]"
                          : "bg-neutral-50 text-neutral-600 border-neutral-200 hover:bg-neutral-100"
                      }`}
                    >
                      {sec}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100">
                <button
                  type="button"
                  onClick={() => setEditingTable(null)}
                  className="px-3.5 py-2 rounded-lg border border-neutral-300 text-neutral-700 font-semibold hover:bg-neutral-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTableEdit}
                  className="px-4 py-2 rounded-lg bg-[#14307a] hover:bg-[#0f245c] disabled:opacity-60 text-white font-bold cursor-pointer"
                >
                  {savingTableEdit ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
