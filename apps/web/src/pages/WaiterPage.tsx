import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "../context/AuthContext";
import { useAlarm } from "../context/AlarmContext";
import { WebAlarmAudio } from "../services/WebAlarmAudio";
import { AlarmBanner } from "../components/ui/AlarmBanner";
import { AppUpdateButton } from "../components/ui/AppUpdateButton";
import { startVisibilityPoll } from "../utils/visibilityPoll";
import { MenuItemDTO, formatPaiseToINR, formatTableLabel } from "@coastal-view/shared";
import { WAITER_COPY, WaiterLang } from "../components/waiter/waiterCopy";
import {
  RoomDeliveryChecklistModal,
  TableActionSheet,
  QuickCommModal
} from "../components/waiter/WaiterModals";
import {
  Home,
  ClipboardList,
  Grid,
  UtensilsCrossed,
  MoreHorizontal,
  Volume2,
  VolumeX,
  RefreshCw,
  Wifi,
  WifiOff,
  Clock,
  AlertTriangle,
  Plus,
  Search,
  X,
  Heart,
  Flame,
  ShieldAlert,
  PhoneCall,
  MessageSquare,
  FileText,
  Moon,
  Sun,
  Globe,
  ChevronDown,
  ChevronUp,
  LogOut,
  Check
} from "lucide-react";

interface DraftItem {
  draftKey: string;
  menuItemId: string;
  name: string;
  unitPricePaise: number;
  taxPercent: number;
  variantId?: string;
  optionId?: string;
  quantity: number;
  notes: string;
  allergyFlag: boolean;
  courseTag: "regular" | "serve_first" | "serve_later";
  isRush: boolean;
  seatLabel?: string;
}

interface OfflineDraftOrder {
  idempotencyKey: string;
  createdAt: string;
  targetType: "table" | "room" | "takeaway";
  tableNumber?: string;
  roomNumber?: string;
  guestCount?: number;
  items: DraftItem[];
}

const OFFLINE_DRAFTS_KEY = "waiter_offline_drafts_v1";
const WAITER_THEME_KEY = "waiter_theme_mode";
const WAITER_LANG_KEY = "waiter_lang";

function vibrateTap() {
  try {
    if (typeof navigator !== "undefined" && navigator.vibrate) {
      navigator.vibrate(15);
    }
  } catch {}
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

export const WaiterPage: React.FC = () => {
  const { user, logout } = useAuth();
  const { subscribeKitchenUpdates, resyncAll } = useAlarm();

  const [lang, setLang] = useState<WaiterLang>(() =>
    localStorage.getItem(WAITER_LANG_KEY) === "hi" ? "hi" : "en"
  );
  const [dark, setDark] = useState<boolean>(
    () => localStorage.getItem(WAITER_THEME_KEY) === "dark"
  );
  const copy = WAITER_COPY[lang];

  const [activeTab, setActiveTab] = useState<"home" | "orders" | "tables" | "menu" | "more">("home");
  const [tablesSubTab, setTablesSubTab] = useState<"tables" | "rooms">("tables");
  const [connState, setConnState] = useState<"live" | "reconnecting" | "offline">(
    typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "live"
  );
  const [lastSyncTime, setLastSyncTime] = useState<string>("--:--");
  const [audioReady, setAudioReady] = useState<boolean>(WebAlarmAudio.isAudioUnlocked());
  const [summaryOpen, setSummaryOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  // Server data
  const [homeData, setHomeData] = useState<any>(null);
  const [tables, setTables] = useState<any[]>([]);
  const [occupiedRooms, setOccupiedRooms] = useState<Array<{ roomNumber: string; floor: number }>>([]);
  const [menuItems, setMenuItems] = useState<MenuItemDTO[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [insights, setInsights] = useState<any>(null);

  // Order taking state
  const [targetType, setTargetType] = useState<"table" | "room" | "takeaway">("table");
  const [selectedTable, setSelectedTable] = useState<string>("1");
  const [selectedRoom, setSelectedRoom] = useState<string>("");
  const [guestCount, setGuestCount] = useState<number>(2);
  const [activeCat, setActiveCat] = useState<string>("all");
  const [menuFilterChip, setMenuFilterChip] = useState<"all" | "recent" | "favourites" | "popular">("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [cart, setCart] = useState<Record<string, DraftItem>>({});
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineDraftOrder[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(OFFLINE_DRAFTS_KEY) || "[]");
    } catch {
      return [];
    }
  });

  // Item customizer sheet
  const [customItem, setCustomItem] = useState<MenuItemDTO | null>(null);
  const [cVariantId, setCVariantId] = useState<string>("");
  const [cOptionId, setCOptionId] = useState<string>("");
  const [cNote, setCNote] = useState<string>("");
  const [cAllergy, setCAllergy] = useState<boolean>(false);
  const [cAllergyConfirmed, setCAllergyConfirmed] = useState<boolean>(false);
  const [cCourse, setCCourse] = useState<"regular" | "serve_first" | "serve_later">("regular");
  const [cRush, setCRush] = useState<boolean>(false);
  const [cSeat, setCSeat] = useState<string>("");

  // Modals
  const [rejectOfferId, setRejectOfferId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>("");
  const [checklistOrder, setChecklistOrder] = useState<any>(null);
  const [selectedTableObj, setSelectedTableObj] = useState<any>(null);
  const [commModal, setCommModal] = useState<{
    mode: "quick_msg" | "call_manager" | "handover" | "issue";
    order?: any;
  } | null>(null);
  const [editingOrder, setEditingOrder] = useState<any>(null);
  const [editReason, setEditReason] = useState<string>("");
  const [sendingOrder, setSendingOrder] = useState<boolean>(false);
  const [seenOfferIds] = useState<Set<string>>(() => new Set());

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  useEffect(() => {
    localStorage.setItem(WAITER_LANG_KEY, lang);
  }, [lang]);

  useEffect(() => {
    localStorage.setItem(WAITER_THEME_KEY, dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    localStorage.setItem(OFFLINE_DRAFTS_KEY, JSON.stringify(offlineDrafts));
  }, [offlineDrafts]);

  useEffect(() => {
    const onOn = () => setConnState("live");
    const onOff = () => setConnState("offline");
    window.addEventListener("online", onOn);
    window.addEventListener("offline", onOff);
    return () => {
      window.removeEventListener("online", onOn);
      window.removeEventListener("offline", onOff);
    };
  }, []);

  const refreshAll = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setConnState("offline");
      return;
    }
    try {
      const [hRes, tRes, rRes, mRes] = await Promise.all([
        fetch("/api/v1/waiter/home", { credentials: "include" }),
        fetch("/api/v1/tables", { credentials: "include" }),
        fetch("/api/v1/waiter/occupied-rooms", { credentials: "include" }),
        fetch("/api/v1/guest/menu", { credentials: "include" })
      ]);
      if (hRes.ok) {
        const hd = await hRes.json();
        setHomeData(hd);
        // Ring once for new job offers
        for (const offer of hd.jobOffers || []) {
          if (!seenOfferIds.has(offer.id)) {
            seenOfferIds.add(offer.id);
            if (WebAlarmAudio.isAudioUnlocked()) {
              WebAlarmAudio.playChime();
            }
          }
        }
      }
      if (tRes.ok) {
        const td = await tRes.json();
        setTables(td.tables || []);
      }
      if (rRes.ok) {
        const rd = await rRes.json();
        setOccupiedRooms(rd.rooms || []);
      }
      if (mRes.ok) {
        const md = await mRes.json();
        setMenuItems(md.items || []);
        setCategories(md.categories || []);
      }
      setConnState("live");
      setLastSyncTime(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    } catch {
      setConnState(navigator.onLine ? "reconnecting" : "offline");
    }
  }, [seenOfferIds]);

  const loadInsights = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/waiter/insights", { credentials: "include" });
      if (res.ok) setInsights(await res.json());
    } catch {}
  }, []);

  useEffect(() => {
    const stopPoll = startVisibilityPoll(refreshAll, 3500);
    const unsubKitchen = subscribeKitchenUpdates(() => {
      refreshAll();
    });
    const unsubUnlock = WebAlarmAudio.subscribeUnlockState(setAudioReady);
    return () => {
      stopPoll();
      unsubKitchen();
      unsubUnlock();
    };
  }, [refreshAll, subscribeKitchenUpdates]);

  useEffect(() => {
    if (activeTab === "more") loadInsights();
  }, [activeTab, loadInsights]);

  // Sync offline drafts automatically when back online
  const syncOfflineDrafts = useCallback(async () => {
    if (offlineDrafts.length === 0 || connState === "offline") return;
    const remaining: OfflineDraftOrder[] = [];
    for (const draft of offlineDrafts) {
      try {
        const res = await fetch("/api/v1/waiter/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify(draft)
        });
        if (!res.ok && res.status >= 500) {
          remaining.push(draft);
        } else {
          showToast(res.ok ? "Offline draft sent cleanly!" : "Draft flagged — check stock.");
        }
      } catch {
        remaining.push(draft);
      }
    }
    setOfflineDrafts(remaining);
    if (remaining.length !== offlineDrafts.length) refreshAll();
  }, [offlineDrafts, connState, refreshAll]);

  useEffect(() => {
    if (connState === "live" && offlineDrafts.length > 0) {
      syncOfflineDrafts();
    }
  }, [connState, offlineDrafts.length, syncOfflineDrafts]);

  // Shift & Status controls
  const toggleShift = async () => {
    vibrateTap();
    try {
      const res = await fetch("/api/v1/staff/shift/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ onDuty: !(homeData?.staff?.onDuty ?? false) })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || "Could not switch shift");
      }
    } catch {
      showToast("Network error while switching shift");
    }
    refreshAll();
    resyncAll();
  };

  const setStaffAvailability = async (status: "available" | "busy" | "break") => {
    vibrateTap();
    const apiStatus = status === "break" ? "ON_BREAK" : status.toUpperCase();
    try {
      const res = await fetch("/api/v1/routing/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status: apiStatus })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || "Could not update availability");
      }
    } catch {
      showToast("Network error updating availability");
    }
    refreshAll();
    resyncAll();
  };

  const unlockAlarmAudio = async () => {
    await WebAlarmAudio.unlockAudio();
    setAudioReady(WebAlarmAudio.isAudioUnlocked());
    showToast("Alarm sound enabled");
  };

  // Offer actions
  const acceptOffer = async (offerId: string) => {
    vibrateTap();
    const res = await fetch(`/api/v1/routing/offers/${offerId}/accept`, {
      method: "POST",
      credentials: "include"
    });
    const data = await res.json();
    if (!res.ok) {
      showToast(data.error || "Already taken by another waiter");
    } else {
      showToast("Job accepted!");
    }
    refreshAll();
  };

  const submitRejectOffer = async () => {
    if (!rejectOfferId || !rejectReason.trim()) return;
    vibrateTap();
    await fetch(`/api/v1/routing/offers/${rejectOfferId}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ reason: rejectReason.trim() })
    });
    setRejectOfferId(null);
    setRejectReason("");
    refreshAll();
  };

  // Pickup & Deliver
  const handlePickup = async (orderId: string) => {
    vibrateTap();
    try {
      const res = await fetch(`/api/v1/waiter/orders/${orderId}/pickup`, { method: "POST", credentials: "include" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast(data.error || "Could not mark picked up");
      }
    } catch {
      showToast("Network error marking pickup");
    }
    refreshAll();
    resyncAll();
  };

  const handleDeliver = async (order: any, checklistConfirmed = false) => {
    vibrateTap();
    if (order.targetType === "room" && !checklistConfirmed) {
      setChecklistOrder(order);
      return;
    }
    try {
      const res = await fetch(`/api/v1/waiter/orders/${order.id}/deliver`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ checklistConfirmed })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || "Could not mark delivered");
      } else if (data.folioPosted) {
        showToast(copy.order.roomBillQuiet);
      }
    } catch {
      showToast("Network error marking delivery");
    }
    setChecklistOrder(null);
    refreshAll();
    resyncAll();
  };

  // Order taking helpers
  const filteredMenu = useMemo(() => {
    const favSet = new Set<string>(homeData?.favouriteItemIds || []);
    const recSet = new Set<string>(homeData?.recentItemIds || []);
    const popSet = new Set<string>(homeData?.popularItemIds || []);
    const q = searchQuery.trim().toLowerCase();

    return menuItems.filter(m => {
      if (activeCat !== "all" && m.categoryId !== activeCat) return false;
      if (menuFilterChip === "favourites" && !favSet.has(m.id)) return false;
      if (menuFilterChip === "recent" && !recSet.has(m.id)) return false;
      if (menuFilterChip === "popular" && !popSet.has(m.id)) return false;
      if (q && !`${m.name} ${m.categoryName} ${m.note || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [menuItems, activeCat, menuFilterChip, searchQuery, homeData]);

  const openCustomItem = (item: MenuItemDTO) => {
    if (item.isSoldOut) return;
    setCustomItem(item);
    setCVariantId(item.variants?.[0]?.id || "");
    setCOptionId(item.options?.[0]?.id || "");
    setCNote("");
    setCAllergy(false);
    setCAllergyConfirmed(false);
    setCCourse("regular");
    setCRush(false);
    setCSeat("");
  };

  const addCustomToCart = () => {
    if (!customItem) return;
    if (cAllergy && !cAllergyConfirmed) {
      showToast("Please tap Confirm Allergy Flag first.");
      return;
    }
    vibrateTap();
    const v = customItem.variants?.find(x => x.id === cVariantId);
    const o = customItem.options?.find(x => x.id === cOptionId);
    const unitPrice = (v ? v.pricePaise : customItem.pricePaise) + (o ? o.extraPricePaise : 0);
    const label = [customItem.name, v?.name, o?.name].filter(Boolean).join(" · ");
    const draftKey = `${customItem.id}__${cVariantId}__${cOptionId}__${cNote}__${cAllergy}__${cCourse}__${cRush}__${cSeat}`;
    setCart(prev => ({
      ...prev,
      [draftKey]: {
        draftKey,
        menuItemId: customItem.id,
        name: label,
        unitPricePaise: unitPrice,
        taxPercent: customItem.taxPercent || 5,
        variantId: v?.id,
        optionId: o?.id,
        quantity: (prev[draftKey]?.quantity || 0) + 1,
        notes: cNote,
        allergyFlag: cAllergy,
        courseTag: cCourse,
        isRush: cRush,
        seatLabel: cSeat.trim() || undefined
      }
    }));
    setCustomItem(null);
  };

  const cartItems = useMemo(() => Object.values(cart), [cart]);
  const cartSubtotal = useMemo(() => cartItems.reduce((s, i) => s + i.unitPricePaise * i.quantity, 0), [cartItems]);
  const cartTax = useMemo(
    () =>
      homeData?.settings?.gstPricingMode === "inclusive"
        ? 0
        : cartItems.reduce((s, i) => s + Math.round((i.unitPricePaise * i.quantity * i.taxPercent) / 100), 0),
    [cartItems, homeData]
  );

  const sendCartOrder = async () => {
    if (cartItems.length === 0 || sendingOrder) return;
    setSendingOrder(true);
    vibrateTap();
    const idempotencyKey = "wdraft_" + crypto.randomUUID();
    const payload: OfflineDraftOrder = {
      idempotencyKey,
      createdAt: new Date().toISOString(),
      targetType,
      tableNumber: targetType === "table" ? selectedTable : undefined,
      roomNumber: targetType === "room" ? selectedRoom : undefined,
      guestCount,
      items: cartItems
    };

    if (connState === "offline" || (typeof navigator !== "undefined" && !navigator.onLine)) {
      setOfflineDrafts(prev => [...prev, payload]);
      setCart({});
      setSendingOrder(false);
      showToast("Saved as offline draft — will send once online.");
      setActiveTab("orders");
      return;
    }

    try {
      const res = await fetch("/api/v1/waiter/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.code === "ITEM_SOLD_OUT") {
        showToast("An item just went sold out — please remove it.");
        refreshAll();
        return;
      }
      if (!res.ok) {
        showToast(data.error || "Could not send order.");
        return;
      }
      setCart({});
      showToast(`Sent ${data.order.orderNumber} to kitchen!`);
      setActiveTab("home");
      refreshAll();
    } catch {
      setOfflineDrafts(prev => [...prev, payload]);
      setCart({});
      showToast("Connection lost — saved offline draft safely.");
    } finally {
      setSendingOrder(false);
    }
  };

  const repeatLastOrder = () => {
    const match = (homeData?.myActiveOrders || []).find(
      (o: any) =>
        (targetType === "table" && o.tableNumber === selectedTable) ||
        (targetType === "room" && o.roomNumber === selectedRoom)
    );
    if (!match) {
      showToast("No recent order found for this table/room.");
      return;
    }
    const next: Record<string, DraftItem> = {};
    for (const oi of match.items) {
      const mi = menuItems.find(m => m.id === oi.menuItemId);
      if (mi?.isSoldOut) continue;
      next[oi.menuItemId] = {
        draftKey: oi.menuItemId,
        menuItemId: oi.menuItemId,
        name: oi.name,
        unitPricePaise: oi.unitPricePaise,
        taxPercent: mi?.taxPercent || 5,
        quantity: oi.quantity,
        notes: oi.notes || "",
        allergyFlag: Boolean(oi.allergyFlag),
        courseTag: oi.courseTag || "regular",
        isRush: Boolean(oi.isRush)
      };
    }
    setCart(next);
    showToast("Loaded previous order items.");
  };

  // Grouping active orders
  const groupedOrders = useMemo(() => {
    const list = homeData?.myActiveOrders || [];
    return {
      waiting: list.filter((o: any) => ["new", "pending_approval", "placed", "confirmed"].includes(o.status)),
      preparing: list.filter((o: any) => ["preparing", "cooking"].includes(o.status)),
      ready: list.filter((o: any) => o.status === "ready"),
      onTheWay: list.filter((o: any) => ["on_the_way", "picked_up", "dispatched"].includes(o.status))
    };
  }, [homeData]);

  // Theme tokens
  const pageBg = dark ? "bg-slate-900 text-slate-100" : "bg-[#FDFBF7] text-[#122B4A]";
  const cardBg = dark ? "bg-slate-800 border-slate-700 text-slate-100" : "bg-white border-[#E6DCCB] text-[#122B4A]";
  const mutedText = dark ? "text-slate-400" : "text-[#4B5E73]";

  return (
    <div className={`min-h-screen pb-28 overflow-x-hidden ${pageBg}`}>
      <AlarmBanner />
      {/* Toast */}
      {toast ? (
        <div role="status" className="fixed top-3 inset-x-4 z-50 max-w-md mx-auto rounded-2xl bg-[#122B4A] text-white px-4 py-3 text-sm font-bold shadow-xl text-center">
          {toast}
        </div>
      ) : null}

      {/* 1a. TOP STATUS BAR */}
      <header className="bg-gradient-to-r from-[#122B4A] to-[#0E5A68] text-white px-4 py-3 sticky top-0 z-30 shadow-md">
        <div className="max-w-5xl mx-auto space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold truncate">
                {user?.fullName || copy.brand}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-white/85">
                <span className="inline-flex items-center gap-1 font-semibold">
                  {connState === "live" ? (
                    <Wifi className="w-3.5 h-3.5 text-emerald-300" />
                  ) : (
                    <WifiOff className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  {copy.status[connState]} · {lastSyncTime}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/15 font-bold tabular-nums">
                  {copy.status.load(homeData?.staff?.activeLoad ?? 0, homeData?.staff?.maxLoad ?? 3)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <AppUpdateButton variant="light" />
              <button
                type="button"
                onClick={() => { vibrateTap(); refreshAll(); }}
                aria-label={copy.status.pullRefresh}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-white/15 flex items-center justify-center"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={logout}
                aria-label="Logout"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-white/15 flex items-center justify-center"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Shift switch + Availability + Alarm Ready */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleShift}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-extrabold ${
                  homeData?.staff?.onDuty !== false ? "bg-emerald-500 text-slate-950" : "bg-slate-600 text-white"
                }`}
              >
                {homeData?.staff?.onDuty !== false ? copy.status.onShift : copy.status.offShift}
              </button>
              {(["available", "busy", "break"] as const).map(st => {
                const expectedApi = st === "break" ? "ON_BREAK" : st.toUpperCase();
                const currentNorm = String(homeData?.staff?.status || "AVAILABLE").toUpperCase();
                const active = currentNorm === expectedApi || currentNorm === st.toUpperCase();
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStaffAvailability(st)}
                    className={`min-h-[40px] px-2.5 rounded-xl text-xs font-bold capitalize ${
                      active ? "bg-[#D95D14] text-white" : "bg-white/15 text-white/90"
                    }`}
                  >
                    {copy.status[st]}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              {homeData?.staff?.androidReady === false && (
                <button
                  type="button"
                  onClick={() => {
                    try {
                      (window as any).CoastalStaffNative?.checkAlarmPermissions?.();
                    } catch {}
                    const issues: string[] = homeData?.staff?.readinessIssues || [];
                    showToast(
                      issues.length > 0
                        ? `Phone alarm issue: ${issues.join(", ").replace(/_/g, " ")}`
                        : "Check Android alarm permissions & volume"
                    );
                  }}
                  className="min-h-[40px] px-2.5 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 animate-pulse"
                >
                  Fix Phone Alerts
                </button>
              )}
              <button
                type="button"
                onClick={unlockAlarmAudio}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                  audioReady ? "bg-emerald-500/25 text-emerald-100" : "bg-red-600 text-white animate-pulse"
                }`}
              >
                {audioReady ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span>{audioReady ? copy.status.alarmReady : copy.status.alarmNotReady}</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="max-w-5xl mx-auto px-3 sm:px-4 pt-4 space-y-5">
        {/* HOME TAB */}
        {activeTab === "home" ? (
          <>
            {/* 1b. READY FOR PICKUP (Always first, highlighted) */}
            {(homeData?.readyOrders || []).length > 0 ? (
              <section aria-label={copy.home.readyTitle} className="space-y-2.5">
                <h2 className="text-sm font-extrabold uppercase tracking-wide text-[#B91C1C] flex items-center gap-1.5">
                  <Flame className="w-4 h-4" /> {copy.home.readyTitle} ({homeData.readyOrders.length})
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {homeData.readyOrders.map((o: any) => (
                    <article
                      key={o.id}
                      data-testid={`ready-card-${o.id}`}
                      className={`rounded-2xl border-2 p-4 space-y-3 shadow-sm ${
                        o.warningLevel === "red"
                          ? "border-red-600 bg-red-50 text-slate-900"
                          : o.warningLevel === "amber"
                            ? "border-amber-500 bg-amber-50 text-slate-900"
                            : "border-emerald-600 bg-emerald-50 text-slate-900"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-2xl font-black tracking-tight">{o.targetLabel}</p>
                          <p className="text-xs font-semibold opacity-75">{o.orderNumber}</p>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-extrabold tabular-nums ${
                            o.warningLevel === "red"
                              ? "bg-red-600 text-white"
                              : o.warningLevel === "amber"
                                ? "bg-amber-500 text-slate-950"
                                : "bg-emerald-600 text-white"
                          }`}
                        >
                          <Clock className="w-3 h-3 inline mr-1" />
                          {formatDuration(o.waitSeconds)}
                        </span>
                      </div>

                      {o.gettingCold ? (
                        <p className="text-xs font-extrabold text-red-700 flex items-center gap-1">
                          <AlertTriangle className="w-4 h-4" /> {copy.home.gettingCold}
                        </p>
                      ) : null}

                      <ul className="text-sm font-semibold space-y-0.5">
                        {o.items.map((it: any) => (
                          <li key={it.id}>{it.quantity}× {it.name}</li>
                        ))}
                      </ul>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handlePickup(o.id)}
                          className="min-h-[48px] rounded-xl bg-[#122B4A] text-white font-extrabold text-sm"
                        >
                          {copy.home.pickingUp}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeliver(o)}
                          className="min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-extrabold text-sm"
                        >
                          {copy.home.delivered}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ) : null}

            {/* 1c. OFFERS FOR YOU */}
            {(homeData?.jobOffers || []).length > 0 ? (
              <section aria-label={copy.home.offersTitle} className="space-y-2.5">
                <h2 className="text-sm font-extrabold uppercase tracking-wide text-[#D95D14]">
                  {copy.home.offersTitle}
                </h2>
                <div className="space-y-2.5">
                  {homeData.jobOffers.map((offer: any) => (
                    <article key={offer.id} data-testid={`offer-card-${offer.id}`} className={`rounded-2xl border-2 border-[#D95D14] p-4 space-y-3 ${cardBg}`}>
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-lg font-black">{offer.targetLabel}</p>
                          <p className={`text-xs ${mutedText}`}>{offer.orderNumber} · {offer.itemsSummary}</p>
                        </div>
                        <span className="px-3 py-1 rounded-full bg-[#D95D14] text-white text-xs font-extrabold tabular-nums">
                          {offer.remainingSeconds}s
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => acceptOffer(offer.id)}
                          className="min-h-[48px] rounded-xl bg-emerald-600 text-white font-extrabold text-sm"
                        >
                          {copy.home.accept}
                        </button>
                        <button
                          type="button"
                          onClick={() => { setRejectOfferId(offer.id); setRejectReason(""); }}
                          className="min-h-[48px] rounded-xl border border-red-500 text-red-600 font-extrabold text-sm"
                        >
                          {copy.home.reject}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ) : null}

            {/* 1f. QUICK ACTIONS */}
            <section aria-label={copy.home.quickActions} className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              <button type="button" onClick={() => setActiveTab("menu")} className="min-h-[52px] rounded-2xl bg-[#D95D14] text-white font-bold text-xs flex flex-col items-center justify-center gap-1 p-2">
                <Plus className="w-4 h-4" /> {copy.home.newOrder}
              </button>
              <button type="button" onClick={() => setActiveTab("tables")} className={`min-h-[52px] rounded-2xl border font-bold text-xs flex flex-col items-center justify-center gap-1 p-2 ${cardBg}`}>
                <Grid className="w-4 h-4 text-[#0E5A68]" /> {copy.home.tables}
              </button>
              <button type="button" onClick={() => setCommModal({ mode: "call_manager" })} className={`min-h-[52px] rounded-2xl border font-bold text-xs flex flex-col items-center justify-center gap-1 p-2 ${cardBg}`}>
                <PhoneCall className="w-4 h-4 text-red-600" /> {copy.home.callManager}
              </button>
              <button type="button" onClick={() => setCommModal({ mode: "quick_msg" })} className={`min-h-[52px] rounded-2xl border font-bold text-xs flex flex-col items-center justify-center gap-1 p-2 ${cardBg}`}>
                <MessageSquare className="w-4 h-4 text-[#0E5A68]" /> {copy.home.notes}
              </button>
              <button type="button" onClick={() => setCommModal({ mode: "handover" })} className={`min-h-[52px] rounded-2xl border font-bold text-xs flex flex-col items-center justify-center gap-1 p-2 ${cardBg}`}>
                <FileText className="w-4 h-4 text-[#0E5A68]" /> {copy.home.handover}
              </button>
            </section>

            {/* 1d. MY ACTIVE ORDERS (Grouped by status) */}
            <section aria-label={copy.home.activeTitle} className="space-y-3">
              <h2 className="text-base font-extrabold">{copy.home.activeTitle}</h2>
              {(homeData?.myActiveOrders || []).length === 0 ? (
                <div className={`rounded-2xl border p-6 text-center text-sm ${cardBg} ${mutedText}`}>
                  {copy.home.noActive}
                </div>
              ) : (
                (["waiting", "preparing", "ready", "onTheWay"] as const).map(grp => {
                  const items = groupedOrders[grp];
                  if (items.length === 0) return null;
                  const pct = grp === "waiting" ? 25 : grp === "preparing" ? 55 : grp === "ready" ? 80 : 95;
                  return (
                    <div key={grp} className="space-y-2">
                      <h3 className={`text-xs font-extrabold uppercase tracking-wider ${mutedText}`}>
                        {copy.groups[grp]} ({items.length})
                      </h3>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {items.map((o: any) => (
                          <article key={o.id} className={`rounded-2xl border p-3.5 space-y-2.5 shadow-sm ${cardBg}`}>
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <p className="text-lg font-black">{o.targetLabel}</p>
                                <p className={`text-xs ${mutedText}`}>
                                  {o.orderNumber} · KOT: <strong className="uppercase">{o.kotStatus}</strong> · ~{o.etaMinutes}m
                                </p>
                              </div>
                              <div className="flex items-center gap-1">
                                {o.isRush ? <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-extrabold">RUSH</span> : null}
                                {o.hasAllergy ? <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-extrabold">ALLERGY</span> : null}
                              </div>
                            </div>
                            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                              <div className="h-full bg-[#0E5A68]" style={{ width: `${pct}%` }} />
                            </div>
                            <ul className="text-xs space-y-0.5">
                              {o.items.map((it: any) => (
                                <li key={it.id} className="flex justify-between">
                                  <span>{it.quantity}× {it.name}</span>
                                  <span className="tabular-nums font-semibold">{formatPaiseToINR(it.totalPaise)}</span>
                                </li>
                              ))}
                            </ul>
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              <button type="button" onClick={() => setEditingOrder(o)} className="min-h-[40px] px-3 rounded-xl border border-current/20 text-xs font-bold">
                                {copy.order.editOrder}
                              </button>
                              <button type="button" onClick={() => setCommModal({ mode: "issue", order: o })} className="min-h-[40px] px-3 rounded-xl border border-red-400/50 text-red-600 text-xs font-bold">
                                {copy.order.reportIssue}
                              </button>
                              {o.status === "on_the_way" ? (
                                <button type="button" onClick={() => handleDeliver(o)} className="ml-auto min-h-[40px] px-3 rounded-xl bg-[#0E5A68] text-white text-xs font-bold">
                                  {copy.home.delivered}
                                </button>
                              ) : null}
                            </div>
                          </article>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
            </section>

            {/* 1e. TODAY SUMMARY (Collapsible, NO peer rankings) */}
            <section className={`rounded-2xl border p-3.5 ${cardBg}`}>
              <button
                type="button"
                onClick={() => setSummaryOpen(s => !s)}
                className="w-full flex items-center justify-between text-sm font-extrabold"
              >
                <span>{copy.home.summaryTitle}</span>
                {summaryOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
              {summaryOpen && homeData?.todaySummary ? (
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-3 text-center">
                  <div className="p-2 rounded-xl bg-[#0E5A68]/10">
                    <p className="text-xs opacity-75">{copy.home.ordersTaken}</p>
                    <p className="text-lg font-black tabular-nums">{homeData.todaySummary.ordersTaken}</p>
                  </div>
                  <div className="p-2 rounded-xl bg-[#0E5A68]/10">
                    <p className="text-xs opacity-75">{copy.home.ordersDelivered}</p>
                    <p className="text-lg font-black tabular-nums">{homeData.todaySummary.ordersDelivered}</p>
                  </div>
                  <div className="p-2 rounded-xl bg-[#0E5A68]/10">
                    <p className="text-xs opacity-75">{copy.home.avgPickup}</p>
                    <p className="text-lg font-black tabular-nums">{homeData.todaySummary.avgReadyToPickupSeconds}s</p>
                  </div>
                  <div className="p-2 rounded-xl bg-[#0E5A68]/10">
                    <p className="text-xs opacity-75">{copy.home.avgDelivery}</p>
                    <p className="text-lg font-black tabular-nums">{homeData.todaySummary.avgPickupToDeliverySeconds}s</p>
                  </div>
                  <div className="p-2 rounded-xl bg-[#0E5A68]/10 col-span-2 sm:col-span-1">
                    <p className="text-xs opacity-75">{copy.home.shiftHours}</p>
                    <p className="text-lg font-black tabular-nums">{homeData.todaySummary.shiftHours}h</p>
                  </div>
                </div>
              ) : null}
            </section>
          </>
        ) : null}

        {/* ORDERS TAB (Detailed item ticks, timeline, offline drafts) */}
        {activeTab === "orders" ? (
          <section className="space-y-4">
            {offlineDrafts.length > 0 ? (
              <div className="rounded-2xl border-2 border-amber-500 bg-amber-50 text-slate-900 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-extrabold text-sm">{copy.order.pendingDrafts} ({offlineDrafts.length})</p>
                  <button type="button" onClick={syncOfflineDrafts} className="min-h-[40px] px-3 rounded-xl bg-[#0E5A68] text-white text-xs font-bold">
                    {copy.order.syncNow}
                  </button>
                </div>
                <p className="text-xs">{copy.order.offlineBanner}</p>
              </div>
            ) : null}

            {(homeData?.myActiveOrders || []).map((o: any) => (
              <article key={o.id} className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xl font-black">{o.targetLabel}</p>
                    <p className={`text-xs ${mutedText}`}>{o.orderNumber} · {o.status} · ~{o.etaMinutes}m</p>
                  </div>
                  <span className="text-base font-extrabold tabular-nums">{formatPaiseToINR(o.totalPaise)}</span>
                </div>

                {/* Item-by-item served ticks */}
                <ul className="space-y-1.5">
                  {o.items.map((it: any) => (
                    <li key={it.id} className="flex items-center justify-between gap-2 text-sm">
                      <button
                        type="button"
                        onClick={async () => {
                          vibrateTap();
                          await fetch(`/api/v1/waiter/orders/${o.id}/items/${it.id}/served`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            credentials: "include",
                            body: JSON.stringify({ served: !it.served })
                          });
                          refreshAll();
                        }}
                        className="min-h-[44px] flex items-center gap-2 text-left flex-1"
                      >
                        <span className={`w-6 h-6 rounded-lg border flex items-center justify-center ${it.served ? "bg-emerald-600 border-emerald-600 text-white" : "border-current/30"}`}>
                          {it.served ? <Check className="w-4 h-4" /> : null}
                        </span>
                        <span className={it.served ? "line-through opacity-60" : "font-semibold"}>
                          {it.quantity}× {it.name}
                        </span>
                        {it.allergyFlag ? <span className="text-[10px] font-extrabold text-red-600 bg-red-100 px-1.5 py-0.5 rounded">ALLERGY</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>

                {/* Timeline */}
                {o.timeline?.length > 0 ? (
                  <div className={`text-[11px] flex flex-wrap gap-2 pt-2 border-t border-current/10 ${mutedText}`}>
                    {o.timeline.map((t: any, i: number) => (
                      <span key={i}>
                        {t.status} ({new Date(t.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})
                      </span>
                    ))}
                  </div>
                ) : null}
              </article>
            ))}
          </section>
        ) : null}

        {/* TABLES & ROOMS TAB */}
        {activeTab === "tables" ? (
          <section className="space-y-4">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setTablesSubTab("tables")}
                className={`flex-1 min-h-[48px] rounded-xl font-bold text-sm ${
                  tablesSubTab === "tables" ? "bg-[#122B4A] text-white" : `border ${cardBg}`
                }`}
              >
                {copy.tables.tablesTab}
              </button>
              <button
                type="button"
                onClick={() => setTablesSubTab("rooms")}
                className={`flex-1 min-h-[48px] rounded-xl font-bold text-sm ${
                  tablesSubTab === "rooms" ? "bg-[#122B4A] text-white" : `border ${cardBg}`
                }`}
              >
                {copy.tables.roomsTab} ({occupiedRooms.length})
              </button>
            </div>

            {tablesSubTab === "tables" ? (
              tables.length === 0 ? (
                <div className="p-6 text-center text-sm opacity-70 rounded-2xl border border-dashed">
                  No tables configured yet.
                </div>
              ) : (
                Array.from(new Set(tables.map(t => t.section || "Restaurant"))).map(section => {
                  const secTables = tables.filter(t => (t.section || "Restaurant") === section);
                  if (secTables.length === 0) return null;
                  return (
                  <div key={section} className="space-y-2">
                    <h2 className="text-sm font-extrabold uppercase tracking-wider">{section}</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {secTables.map(t => (
                        <button
                          key={t.tableNumber}
                          type="button"
                          onClick={() => { vibrateTap(); setSelectedTableObj(t); }}
                          data-testid={`table-tile-${t.tableNumber}`}
                          className={`min-h-[112px] rounded-2xl border-2 p-3 text-left flex flex-col justify-between transition-all ${
                            t.needsAttention
                              ? "border-amber-500 bg-amber-50 text-slate-900"
                              : t.displayStatus === "ready_to_serve"
                                ? "border-emerald-600 bg-emerald-50 text-slate-900"
                                : t.status === "bill_requested"
                                  ? "border-purple-600 bg-purple-50 text-slate-900"
                                  : t.status !== "free"
                                    ? "border-[#0E5A68] bg-[#E6F4F6] text-slate-900"
                                    : cardBg
                          }`}
                        >
                          <div className="flex items-center justify-between w-full">
                            <span className="text-xl font-black">
                              {/^\d+[a-z]?$/i.test(t.tableNumber) ? `T${t.tableNumber}` : formatTableLabel(t.tableNumber)}
                            </span>
                            {t.isMyTable ? (
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-[#122B4A] text-white">
                                {copy.tables.myTable}
                              </span>
                            ) : null}
                          </div>
                          <div>
                            <p className="text-xs font-bold">
                              {(copy.tables as any)[t.displayStatus] || t.displayStatus}
                            </p>
                            {t.currentOrderNumber ? (
                              <p className="text-[11px] opacity-80 tabular-nums">
                                {formatPaiseToINR(t.totalPaise || 0)}
                              </p>
                            ) : t.reservation ? (
                              <p className="text-[11px] font-semibold text-[#D95D14]">
                                Hold: {t.reservation.reserved_for_time}
                              </p>
                            ) : null}
                            {t.needsAttention ? (
                              <p className="text-[11px] font-extrabold text-amber-700 flex items-center gap-1 mt-0.5">
                                <AlertTriangle className="w-3 h-3" /> {copy.tables.needsAttention}
                              </p>
                            ) : null}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              }))
            ) : (
              <div className="space-y-3">
                <p className={`text-xs ${mutedText}`}>{copy.tables.roomPrivacyNote}</p>
                {occupiedRooms.length === 0 ? (
                  <div className={`rounded-2xl border p-6 text-center text-sm ${cardBg}`}>{copy.tables.noRooms}</div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {occupiedRooms.map(r => (
                      <button
                        key={r.roomNumber}
                        type="button"
                        onClick={() => {
                          setTargetType("room");
                          setSelectedRoom(r.roomNumber);
                          setActiveTab("menu");
                        }}
                        className={`min-h-[84px] rounded-2xl border p-4 text-left flex flex-col justify-between ${cardBg}`}
                      >
                        <span className="text-xl font-black">Room {r.roomNumber}</span>
                        <span className={`text-xs ${mutedText}`}>Floor {r.floor}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        ) : null}

        {/* MENU (ORDER TAKING) TAB */}
        {activeTab === "menu" ? (
          <section className="space-y-4">
            {/* Target selector */}
            <div className={`rounded-2xl border p-3.5 space-y-2.5 ${cardBg}`}>
              <div className="flex gap-2">
                {(["table", "room", "takeaway"] as const).map(tt => (
                  <button
                    key={tt}
                    type="button"
                    onClick={() => setTargetType(tt)}
                    className={`flex-1 min-h-[44px] rounded-xl text-xs font-extrabold ${
                      targetType === tt ? "bg-[#122B4A] text-white" : "border border-current/20"
                    }`}
                  >
                    {copy.order[tt]}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                {targetType === "table" ? (
                  <>
                    <select value={selectedTable} onChange={e => setSelectedTable(e.target.value)} aria-label="Select Table" className="min-h-[44px] rounded-xl border px-3 text-sm font-bold text-slate-900">
                      {tables.map(t => <option key={t.tableNumber} value={t.tableNumber}>{formatTableLabel(t.tableNumber)}</option>)}
                    </select>
                    <label className="text-xs font-bold flex items-center gap-1">
                      {copy.order.guestsCount}:
                      <input type="number" min={1} max={16} value={guestCount} onChange={e => setGuestCount(Number(e.target.value) || 1)} className="w-16 min-h-[44px] rounded-xl border px-2 text-slate-900" />
                    </label>
                  </>
                ) : targetType === "room" ? (
                  <select value={selectedRoom} onChange={e => setSelectedRoom(e.target.value)} aria-label="Select Room" className="min-h-[44px] rounded-xl border px-3 text-sm font-bold text-slate-900">
                    <option value="">Select Room...</option>
                    {occupiedRooms.map(r => <option key={r.roomNumber} value={r.roomNumber}>Room {r.roomNumber}</option>)}
                  </select>
                ) : null}

                <button type="button" onClick={repeatLastOrder} className="ml-auto min-h-[44px] px-3 rounded-xl border border-[#0E5A68] text-[#0E5A68] text-xs font-bold">
                  {copy.order.repeatLast}
                </button>
              </div>
            </div>

            {/* Search & Quick Filter Chips */}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 opacity-60" />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder={copy.order.searchPlaceholder}
                className={`w-full min-h-[48px] pl-10 pr-4 rounded-2xl border text-sm ${cardBg}`}
              />
            </div>

            <div className="flex gap-2 overflow-x-auto no-scrollbar">
              {(["all", "recent", "favourites", "popular"] as const).map(chip => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setMenuFilterChip(chip)}
                  className={`min-h-[40px] px-3 rounded-full text-xs font-bold whitespace-nowrap ${
                    menuFilterChip === chip ? "bg-[#0E5A68] text-white" : `border ${cardBg}`
                  }`}
                >
                  {chip === "all" ? "All" : (copy.order as any)[chip]}
                </button>
              ))}
              {categories.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setActiveCat(activeCat === c.id ? "all" : c.id)}
                  className={`min-h-[40px] px-3 rounded-full text-xs font-bold whitespace-nowrap ${
                    activeCat === c.id ? "bg-[#122B4A] text-white" : `border ${cardBg}`
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            {/* Menu grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredMenu.map(item => {
                const isFav = (homeData?.favouriteItemIds || []).includes(item.id);
                const diet = (item.diet || (item.isVeg ? "V" : "N")).toUpperCase();
                return (
                  <article
                    key={item.id}
                    className={`rounded-2xl border p-3.5 flex items-center justify-between gap-3 ${cardBg} ${item.isSoldOut ? "opacity-55 grayscale" : ""}`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <span className={`w-5 h-5 rounded border-2 text-[10px] font-extrabold flex items-center justify-center shrink-0 ${
                          diet === "N" ? "border-red-600 text-red-700" : diet === "E" ? "border-amber-600 text-amber-700" : "border-green-700 text-green-700"
                        }`}>
                          {diet}
                        </span>
                        <h3 className="font-bold text-sm truncate">{item.name}</h3>
                        <button
                          type="button"
                          aria-label={`Favourite ${item.name}`}
                          onClick={async () => {
                            await fetch(`/api/v1/waiter/favourites/${item.id}`, { method: "POST", credentials: "include" });
                            refreshAll();
                          }}
                          className="ml-auto p-1"
                        >
                          <Heart className={`w-4 h-4 ${isFav ? "fill-red-500 text-red-500" : "opacity-40"}`} />
                        </button>
                      </div>
                      <p className="text-sm font-extrabold tabular-nums">
                        {item.variants?.length ? `from ${formatPaiseToINR(Math.min(...item.variants.map(v => v.pricePaise)))}` : formatPaiseToINR(item.pricePaise)}
                        <span className={`ml-2 text-xs font-normal ${mutedText}`}>{item.prepTimeMinutes || 10}m</span>
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={item.isSoldOut}
                      onClick={() => openCustomItem(item)}
                      className="min-h-[48px] px-4 rounded-xl bg-[#D95D14] disabled:bg-slate-400 text-white font-bold text-sm shrink-0"
                    >
                      {item.isSoldOut ? copy.order.backSoon : "+ ADD"}
                    </button>
                  </article>
                );
              })}
            </div>

            {/* Sticky Cart Bar */}
            {cartItems.length > 0 ? (
              <div className="fixed bottom-20 inset-x-3 z-30 max-w-xl mx-auto rounded-2xl bg-[#122B4A] text-white p-3.5 shadow-2xl flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-slate-300">{cartItems.reduce((s, i) => s + i.quantity, 0)} items · Tax {formatPaiseToINR(cartTax)}</p>
                  <p className="text-base font-extrabold tabular-nums">{formatPaiseToINR(cartSubtotal + cartTax)}</p>
                </div>
                <button
                  type="button"
                  disabled={sendingOrder}
                  onClick={sendCartOrder}
                  data-testid="waiter-send-order-btn"
                  className="min-h-[48px] px-5 rounded-xl bg-[#D95D14] disabled:opacity-60 text-white font-extrabold text-sm"
                >
                  {sendingOrder ? "Sending..." : connState === "offline" ? copy.order.saveOffline : copy.order.sendOrder}
                </button>
              </div>
            ) : null}
          </section>
        ) : null}

        {/* MORE TAB (Insights, Notifications, Handover, Theme & Language) */}
        {activeTab === "more" ? (
          <section className="space-y-4">
            {/* Theme & Language */}
            <div className={`rounded-2xl border p-4 flex flex-wrap gap-2 ${cardBg}`}>
              <button type="button" onClick={() => setDark(d => !d)} className="flex-1 min-h-[48px] px-3 rounded-xl border border-current/20 font-bold text-sm flex items-center justify-center gap-2">
                {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                {dark ? copy.more.lightMode : copy.more.darkMode}
              </button>
              <button type="button" onClick={() => setLang(l => (l === "en" ? "hi" : "en"))} className="flex-1 min-h-[48px] px-3 rounded-xl border border-current/20 font-bold text-sm flex items-center justify-center gap-2">
                <Globe className="w-4 h-4" /> {copy.more.language}
              </button>
            </div>

            {/* Personal Insights */}
            {insights ? (
              <div className={`rounded-2xl border p-4 space-y-3 ${cardBg}`}>
                <h2 className="text-base font-extrabold">{copy.more.insightsTitle}</h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-[#0E5A68]/10">
                    <p className="text-xs opacity-75">{copy.more.ordersPerHr}</p>
                    <p className="text-lg font-black tabular-nums">{insights.ordersPerHour}</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0E5A68]/10">
                    <p className="text-xs opacity-75">{copy.home.avgPickup}</p>
                    <p className="text-lg font-black tabular-nums">{insights.avgPickupSeconds}s / {insights.teamPickupTargetSeconds}s</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0E5A68]/10">
                    <p className="text-xs opacity-75">{copy.more.tipsToday}</p>
                    <p className="text-lg font-black tabular-nums">{formatPaiseToINR(insights.tipsTodayPaise || 0)}</p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#0E5A68]/10">
                    <p className="text-xs opacity-75">{copy.more.missedJobs}</p>
                    <p className="text-lg font-black tabular-nums">{insights.rejectedOrMissedJobs?.length || 0}</p>
                  </div>
                </div>
                <ul className="text-xs space-y-1 list-disc pl-4">
                  {(insights.hints || []).map((h: string, i: number) => <li key={i}>{h}</li>)}
                </ul>
              </div>
            ) : null}

            {/* Handover Notes */}
            <div className={`rounded-2xl border p-4 space-y-2.5 ${cardBg}`}>
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold">{copy.more.handoverTitle}</h2>
                <button type="button" onClick={() => setCommModal({ mode: "handover" })} className="min-h-[40px] px-3 rounded-xl bg-[#0E5A68] text-white text-xs font-bold">
                  + Write
                </button>
              </div>
              {(homeData?.handoverNotes || []).slice(0, 3).map((n: any) => (
                <div key={n.id} className="text-xs border-t border-current/10 pt-2">
                  <p className="font-bold">{n.author_name}</p>
                  {n.tables_on_hold ? <p>Hold: {n.tables_on_hold}</p> : null}
                  {n.pending_issues ? <p>Issues: {n.pending_issues}</p> : null}
                </div>
              ))}
            </div>

            {/* Notification Centre */}
            <div className={`rounded-2xl border p-4 space-y-2 ${cardBg}`}>
              <h2 className="text-base font-extrabold">
                {copy.more.notifications} ({homeData?.notifications?.length || 0})
              </h2>
              {(homeData?.notifications || []).slice(0, 5).map((n: any) => (
                <div key={n.id} className="text-xs border-t border-current/10 pt-2 flex justify-between gap-2">
                  <span><strong>{n.title}</strong> — {n.description}</span>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </main>

      {/* 9. BOTTOM TAB BAR */}
      <nav aria-label="Waiter Navigation" className={`fixed bottom-0 inset-x-0 z-40 border-t ${dark ? "bg-slate-900 border-slate-700" : "bg-white border-[#E6DCCB]"}`}>
        <div className="max-w-3xl mx-auto grid grid-cols-5">
          {(
            [
              { id: "home", label: copy.tabs.home, icon: Home },
              { id: "orders", label: copy.tabs.orders, icon: ClipboardList },
              { id: "tables", label: copy.tabs.tables, icon: Grid },
              { id: "menu", label: copy.tabs.menu, icon: UtensilsCrossed },
              { id: "more", label: copy.tabs.more, icon: MoreHorizontal }
            ] as const
          ).map(t => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => { vibrateTap(); setActiveTab(t.id); }}
                data-testid={`waiter-tab-${t.id}`}
                className={`min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                  active ? "text-[#D95D14]" : mutedText
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ITEM CUSTOMIZER SHEET */}
      {customItem ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <div role="dialog" aria-modal="true" aria-label={customItem.name} className={`w-full sm:max-w-md max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border p-5 space-y-3.5 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold">{customItem.name}</h2>
              <button type="button" onClick={() => setCustomItem(null)} aria-label="Close" className="min-h-[44px] min-w-[44px] flex items-center justify-center">
                <X className="w-5 h-5" />
              </button>
            </div>

            {customItem.variants?.length ? (
              <div className="space-y-1.5">
                <p className="text-xs font-bold uppercase">Variant</p>
                {customItem.variants.map(v => (
                  <label key={v.id} className="min-h-[44px] px-3 rounded-xl border border-current/20 flex items-center justify-between text-sm font-semibold">
                    <span className="flex items-center gap-2">
                      <input type="radio" name="wv" checked={cVariantId === v.id} onChange={() => setCVariantId(v.id)} />
                      {v.name}
                    </span>
                    <span className="tabular-nums">{formatPaiseToINR(v.pricePaise)}</span>
                  </label>
                ))}
              </div>
            ) : null}

            {customItem.options?.length ? (
              <div className="space-y-1.5">
                <p className="text-xs font-bold uppercase">Option</p>
                {customItem.options.map(o => (
                  <label key={o.id} className="min-h-[44px] px-3 rounded-xl border border-current/20 flex items-center justify-between text-sm font-semibold">
                    <span className="flex items-center gap-2">
                      <input type="radio" name="wo" checked={cOptionId === o.id} onChange={() => setCOptionId(o.id)} />
                      {o.name}
                    </span>
                    <span className="tabular-nums">+{formatPaiseToINR(o.extraPricePaise)}</span>
                  </label>
                ))}
              </div>
            ) : null}

            {/* Quick Notes */}
            <div className="flex flex-wrap gap-1.5">
              {(homeData?.settings?.quickNotes || ["Less spicy", "No onion", "No garlic"]).map((qn: string) => (
                <button
                  key={qn}
                  type="button"
                  onClick={() => setCNote(p => (p ? `${p}, ${qn}` : qn))}
                  className="min-h-[36px] px-2.5 rounded-lg border border-current/20 text-xs font-semibold"
                >
                  + {qn}
                </button>
              ))}
            </div>

            <input type="text" value={cNote} onChange={e => setCNote(e.target.value)} placeholder="Item notes..." className="w-full min-h-[44px] rounded-xl border px-3 text-slate-900 text-sm" />
            <input type="text" value={cSeat} onChange={e => setCSeat(e.target.value)} placeholder={copy.order.seatPlaceholder} className="w-full min-h-[44px] rounded-xl border px-3 text-slate-900 text-sm" />

            {/* Course & Rush */}
            <div className="flex flex-wrap gap-2">
              {(["regular", "serve_first", "serve_later"] as const).map(c => (
                <button key={c} type="button" onClick={() => setCCourse(c)} className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border ${cCourse === c ? "bg-[#0E5A68] text-white" : "border-current/20"}`}>
                  {c === "regular" ? "Regular" : c === "serve_first" ? copy.order.serveFirst : copy.order.serveLater}
                </button>
              ))}
              <button type="button" onClick={() => setCRush(r => !r)} className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border ${cRush ? "bg-red-600 text-white" : "border-current/20"}`}>
                {copy.order.rushFlag}
              </button>
            </div>

            {/* Red Allergy Flag with confirm tap */}
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => { setCAllergy(a => !a); setCAllergyConfirmed(false); }}
                className={`w-full min-h-[44px] rounded-xl border-2 font-extrabold text-xs flex items-center justify-center gap-1.5 ${
                  cAllergy ? "border-red-600 bg-red-600 text-white" : "border-red-400 text-red-600"
                }`}
              >
                <ShieldAlert className="w-4 h-4" /> {copy.order.allergyFlag}
              </button>
              {cAllergy && !cAllergyConfirmed ? (
                <button
                  type="button"
                  onClick={() => setCAllergyConfirmed(true)}
                  className="w-full min-h-[44px] rounded-xl bg-amber-500 text-slate-950 font-extrabold text-xs"
                >
                  {copy.order.allergyConfirm}
                </button>
              ) : null}
            </div>

            <button type="button" onClick={addCustomToCart} className="w-full min-h-[48px] rounded-xl bg-[#D95D14] text-white font-extrabold text-sm">
              Add to Order
            </button>
          </div>
        </div>
      ) : null}

      {/* REJECT OFFER MODAL */}
      {rejectOfferId ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" className={`w-full max-w-sm rounded-3xl border p-5 space-y-3 ${cardBg}`}>
            <h2 className="text-lg font-extrabold">{copy.home.reject}</h2>
            <input type="text" value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder={copy.home.rejectReasonPlaceholder} className="w-full min-h-[48px] rounded-xl border px-3 text-slate-900" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setRejectOfferId(null)} className="min-h-[48px] px-4 rounded-xl border font-bold text-sm">Cancel</button>
              <button type="button" disabled={!rejectReason.trim()} onClick={submitRejectOffer} className="flex-1 min-h-[48px] rounded-xl bg-red-600 text-white font-bold text-sm disabled:opacity-50">Confirm Reject</button>
            </div>
          </div>
        </div>
      ) : null}

      {/* EDIT ORDER MODAL */}
      {editingOrder ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" className={`w-full max-w-md rounded-3xl border p-5 space-y-3 ${cardBg}`}>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold">Edit {editingOrder.orderNumber}</h2>
              <button type="button" onClick={() => setEditingOrder(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <input type="text" value={editReason} onChange={e => setEditReason(e.target.value)} placeholder="Reason (required after kitchen accepts)..." className="w-full min-h-[44px] rounded-xl border px-3 text-slate-900 text-sm" />
            <ul className="space-y-2">
              {editingOrder.items.map((it: any) => (
                <li key={it.id} className="flex items-center justify-between text-sm">
                  <span>{it.quantity}× {it.name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await fetch(`/api/v1/waiter/orders/${editingOrder.id}/edit`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        credentials: "include",
                        body: JSON.stringify({ removeOrderItemIds: [it.id], reason: editReason })
                      });
                      const data = await res.json();
                      if (!res.ok) {
                        showToast(data.error || "Edit failed");
                      } else if (data.requiresManagerApproval) {
                        showToast("Sent to manager for approval.");
                        setEditingOrder(null);
                      } else {
                        setEditingOrder(data.order);
                        refreshAll();
                      }
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-red-600 text-white text-xs font-bold"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {/* CHECKLIST, TABLE ACTIONS & COMMUNICATION MODALS */}
      {checklistOrder ? (
        <RoomDeliveryChecklistModal
          order={checklistOrder}
          checklist={homeData?.settings?.deliveryChecklist || ["Cutlery", "Napkins", "Sauces", "Drinks", "Room bill slip"]}
          dark={dark}
          onClose={() => setChecklistOrder(null)}
          onConfirm={() => handleDeliver(checklistOrder, true)}
        />
      ) : null}

      {selectedTableObj ? (
        <TableActionSheet
          table={selectedTableObj}
          allTables={tables}
          activeOrder={
            (homeData?.myActiveOrders || []).find((o: any) => o.id === selectedTableObj.currentOrderId) ||
            (selectedTableObj.currentOrderId
              ? {
                  id: selectedTableObj.currentOrderId,
                  orderNumber: selectedTableObj.currentOrderNumber || "Active Order",
                  totalPaise: selectedTableObj.totalPaise || 0,
                  tableNumber: selectedTableObj.tableNumber
                }
              : undefined)
          }
          canTakePayments={Boolean(homeData?.settings?.canTakePayments)}
          dark={dark}
          onClose={() => setSelectedTableObj(null)}
          onNewOrder={tbl => {
            setSelectedTableObj(null);
            setTargetType("table");
            setSelectedTable(tbl);
            setActiveTab("menu");
          }}
          onRequestBill={async tbl => {
            const res = await fetch(`/api/v1/tables/${encodeURIComponent(tbl)}/request-bill`, { method: "POST", credentials: "include" });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              showToast(data.error || "Could not request bill.");
              return;
            }
            showToast(`Bill requested for ${formatTableLabel(tbl)}: ${formatPaiseToINR(data.totalPaise || 0)}`);
            setSelectedTableObj(null);
            refreshAll();
          }}
          onMarkCleaned={async tbl => {
            const res = await fetch(`/api/v1/tables/${encodeURIComponent(tbl)}/status`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ status: "free" })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not mark table free.");
              return;
            }
            setSelectedTableObj(null);
            refreshAll();
          }}
          onMoveTable={async (from, to) => {
            const res = await fetch(`/api/v1/tables/${encodeURIComponent(from)}/move`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ toTableNumber: to })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not move table.");
              return;
            }
            setSelectedTableObj(null);
            refreshAll();
          }}
          onMergeTable={async (src, dst) => {
            const res = await fetch("/api/v1/tables/merge", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ sourceTableNumber: src, targetTableNumber: dst })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not merge tables.");
              return;
            }
            setSelectedTableObj(null);
            refreshAll();
          }}
          onReserveTable={async (tbl, guestLabel, reservedForTime) => {
            const res = await fetch(`/api/v1/tables/${encodeURIComponent(tbl)}/reserve`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ guestLabel, reservedForTime })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not reserve table.");
              return;
            }
            setSelectedTableObj(null);
            refreshAll();
          }}
          onSplitBill={async (orderId, mode, parts) => {
            const res = await fetch(`/api/v1/waiter/orders/${orderId}/split`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ mode, parts })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
              showToast(data.error || "Could not split bill.");
              return { splits: [] };
            }
            return data;
          }}
          onRecordTip={async (orderId, amountPaise) => {
            const res = await fetch(`/api/v1/waiter/orders/${orderId}/tip`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ amountPaise })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not record tip.");
              return;
            }
            showToast("Tip recorded!");
          }}
          onCollectPayment={async (orderId, paymentMode) => {
            const res = await fetch(`/api/v1/waiter/orders/${orderId}/collect-payment`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ paymentMode })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not collect payment.");
              return;
            }
            showToast("Payment collected!");
            setSelectedTableObj(null);
            refreshAll();
          }}
          onRequestDiscountVoid={async (orderId, requestType, reason) => {
            const res = await fetch(`/api/v1/waiter/orders/${orderId}/request-discount-void`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ requestType, reason })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not send void request.");
              return;
            }
            showToast("Void request sent to manager.");
          }}
        />
      ) : null}

      {commModal ? (
        <QuickCommModal
          mode={commModal.mode}
          templates={homeData?.settings?.quickMessages || []}
          targetOrder={commModal.order}
          dark={dark}
          onClose={() => setCommModal(null)}
          onSendQuickMsg={async (targetRole, templateKey, messageText) => {
            const res = await fetch("/api/v1/waiter/quick-message", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ targetRole, templateKey, messageText })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not send quick message.");
              return;
            }
            showToast("Quick message sent!");
          }}
          onCallManager={async (reason, emergency) => {
            const res = await fetch("/api/v1/waiter/call-manager", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ reason, emergency })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not alert manager.");
              return;
            }
            showToast(emergency ? "Emergency alert sent!" : "Manager notified.");
          }}
          onSaveHandover={async (tablesOnHold, vipNotes, pendingIssues) => {
            const res = await fetch("/api/v1/waiter/handover", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ tablesOnHold, vipNotes, pendingIssues })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not save handover note.");
              return;
            }
            showToast("Handover note saved.");
            refreshAll();
          }}
          onReportIssue={async (orderId, issueType, reason) => {
            const res = await fetch(`/api/v1/waiter/orders/${orderId}/issue`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ issueType, reason })
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              showToast(err.error || "Could not report issue.");
              return;
            }
            showToast("Issue reported to kitchen & manager.");
          }}
        />
      ) : null}
    </div>
  );
};
export default WaiterPage;
