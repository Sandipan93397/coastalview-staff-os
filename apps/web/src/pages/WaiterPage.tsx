import React, { useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { useAlarm } from "../context/AlarmContext";
import { WebAlarmAudio } from "../services/WebAlarmAudio";
import { StaffStatusBar } from "../components/routing/StaffStatusBar";
import {
  MenuItemDTO,
  RestaurantTableDTO,
  OrderDTO,
  formatPaiseToINR
} from "@coastal-view/shared";
import {
  Utensils,
  Plus,
  Volume2,
  VolumeX,
  AlertTriangle,
  CheckCircle,
  Truck,
  Search,
  X,
  ShieldAlert,
  ChevronRight,
  LogOut,
  Send,
  Sparkles
} from "lucide-react";

interface OccupiedRoomOption {
  roomNumber: string;
  leadGuestFirstName: string;
  floor: number;
}

export const WaiterPage: React.FC = () => {
  const { user, logout } = useAuth();
  const { activeAlarms, claimAlarm } = useAlarm();

  // Shift & Audio State
  const [isOnDuty, setIsOnDuty] = useState(true);
  const [audioUnlocked, setAudioUnlocked] = useState(WebAlarmAudio.isAudioUnlocked());
  const [audioWarning, setAudioWarning] = useState(false);

  // Data
  const [tables, setTables] = useState<RestaurantTableDTO[]>([]);
  const [myOrders, setMyOrders] = useState<OrderDTO[]>([]);
  const [readyOrders, setReadyOrders] = useState<OrderDTO[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemDTO[]>([]);
  const [menuCategories, setMenuCategories] = useState<{ id: string; name: string }[]>([]);
  const [occupiedRooms, setOccupiedRooms] = useState<OccupiedRoomOption[]>([]);

  // Navigation / Views
  const [view, setView] = useState<"home" | "ordering">("home");

  // Ordering State
  const [targetType, setTargetType] = useState<"table" | "room" | "takeaway">("table");
  const [selectedTableNumber, setSelectedTableNumber] = useState<string>("1");
  const [selectedRoomNumber, setSelectedRoomNumber] = useState<string>("");
  const [takeawayName, setTakeawayName] = useState("");
  const [activeCategory, setActiveCategory] = useState("all");
  const [timeFilter, setTimeFilter] = useState<"all" | "breakfast" | "lunch" | "dinner">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [cart, setCart] = useState<{
    [itemId: string]: {
      quantity: number;
      modifiers: string[];
      notes: string;
    };
  }>({});
  const [itemModifierModal, setItemModifierModal] = useState<MenuItemDTO | null>(null);
  const [tempModifiers, setTempModifiers] = useState<string[]>([]);
  const [tempNote, setTempNote] = useState("");

  // Cancel Item Modal
  const [cancelModalItem, setCancelModalItem] = useState<{ orderId: string; orderItemId: string; itemName: string; pricePaise: number } | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelManagerPin, setCancelManagerPin] = useState("");
  const [cancelError, setCancelError] = useState("");

  // Full Screen Pickup Alarm Modal
  const [pickupAlarmData, setPickupAlarmData] = useState<{
    id: string;
    orderId?: string;
    target: string;
    items: string;
  } | null>(null);

  // Incoming Order for Waiter Alarm Modal
  const [incomingOrderAlarmData, setIncomingOrderAlarmData] = useState<{
    id: string;
    orderId?: string;
    roomNumber: string;
    items: string;
  } | null>(null);

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // 1. Initial Load & Polling
  const refreshData = async () => {
    try {
      // Shift
      const shiftRes = await fetch("/api/v1/staff/shift");
      if (shiftRes.ok) {
        const data = await shiftRes.json();
        setIsOnDuty(data.shift?.on_duty ?? true);
      }

      // Tables
      const tablesRes = await fetch("/api/v1/tables");
      if (tablesRes.ok) {
        const data = await tablesRes.json();
        setTables(data.tables || []);
      }

      // My Orders
      const myOrdersRes = await fetch("/api/v1/orders/my-orders");
      if (myOrdersRes.ok) {
        const data = await myOrdersRes.json();
        setMyOrders(data.orders || []);
      }

      // Ready Orders
      const readyRes = await fetch("/api/v1/orders/waiting-pickup");
      if (readyRes.ok) {
        const data = await readyRes.json();
        setReadyOrders(data.orders || []);
      }

      // Occupied Rooms (Sanitized: first name only!)
      const roomsRes = await fetch("/api/v1/rooms");
      if (roomsRes.ok) {
        const data = await roomsRes.json();
        const occ = (data.rooms || [])
          .filter((r: any) => r.status === "occupied")
          .map((r: any) => {
            const rawName = r.currentStay?.guestName || "Guest";
            const firstName = rawName.split(" ")[0];
            return {
              roomNumber: r.roomNumber,
              leadGuestFirstName: firstName,
              floor: r.floor
            };
          });
        setOccupiedRooms(occ);
        if (!selectedRoomNumber && occ.length > 0) {
          setSelectedRoomNumber(occ[0].roomNumber);
        }
      }

      // Menu
      const menuRes = await fetch("/api/v1/orders/menu");
      if (menuRes.ok) {
        const data = await menuRes.json();
        setMenuItems(data.items || []);
        setMenuCategories(data.categories || []);
      }
    } catch (err) {
      console.warn("Error refreshing waiter data:", err);
    }
  };

  useEffect(() => {
    refreshData();
    const interval = setInterval(refreshData, 5000);
    return () => clearInterval(interval);
  }, []);

  // 2. Pickup Alarm Listener
  useEffect(() => {
    const pickupAlarm = activeAlarms.find(
      a => a.status === "active" && (a.alarmType === "ready_for_pickup" || a.title?.includes("READY FOR PICKUP"))
    );

    if (pickupAlarm && isOnDuty) {
      const target = pickupAlarm.tableNumber
        ? `TABLE ${pickupAlarm.tableNumber}`
        : (pickupAlarm.roomNumber ? `ROOM ${pickupAlarm.roomNumber}` : "TAKEAWAY");
      setPickupAlarmData({
        id: pickupAlarm.id,
        orderId: pickupAlarm.orderId,
        target,
        items: pickupAlarm.itemsSummary || pickupAlarm.description
      });
      WebAlarmAudio.startAlarm(true);
      WebAlarmAudio.speak(`Order ready, ${target}`);
    } else if (!pickupAlarm) {
      if (pickupAlarmData) {
        setPickupAlarmData(null);
        if (!incomingOrderAlarmData) WebAlarmAudio.stopAlarm();
      }
    }
  }, [activeAlarms, isOnDuty, incomingOrderAlarmData]);

  // 2b. Incoming Order for Waiter Alarm Listener (First to Accept Wins)
  useEffect(() => {
    const incomingAlarm = activeAlarms.find(
      a =>
        a.status === "active" &&
        (a.alarmType === "order_for_waiter" ||
          (a.title?.includes("Food Order") && a.targetRoles?.includes("waiter")))
    );

    if (incomingAlarm && isOnDuty) {
      setIncomingOrderAlarmData({
        id: incomingAlarm.id,
        orderId: incomingAlarm.orderId,
        roomNumber: incomingAlarm.roomNumber || "",
        items: incomingAlarm.itemsSummary || incomingAlarm.description || ""
      });
      WebAlarmAudio.startAlarm(true);
      WebAlarmAudio.speak(`New food order for Room ${incomingAlarm.roomNumber || ""}`);
    } else if (!incomingAlarm) {
      if (incomingOrderAlarmData) {
        setIncomingOrderAlarmData(null);
        if (!pickupAlarmData) WebAlarmAudio.stopAlarm();
      }
    }
  }, [activeAlarms, isOnDuty, pickupAlarmData]);

  // 3. Audio Unlock Handler
  const handleUnlockAudio = async () => {
    const ok = await WebAlarmAudio.unlockAudio();
    setAudioUnlocked(ok);
    if (ok) {
      setAudioWarning(false);
      showToast("Alert sounds enabled successfully!");
    } else {
      setAudioWarning(true);
    }
  };

  // 4. Shift Toggle
  const handleToggleShift = async () => {
    try {
      const res = await fetch("/api/v1/staff/shift/toggle", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setIsOnDuty(data.shift.on_duty);
        showToast(data.shift.on_duty ? "You are now ON DUTY. Alarms active." : "You are OFF DUTY. Alarms paused.");
      }
    } catch {
      showToast("Failed to toggle shift");
    }
  };

  // 5. Cart Management
  const addToCart = (item: MenuItemDTO) => {
    if (item.isSoldOut) return;
    setCart(prev => {
      const existing = prev[item.id] || { quantity: 0, modifiers: [], notes: "" };
      return {
        ...prev,
        [item.id]: {
          ...existing,
          quantity: existing.quantity + 1
        }
      };
    });
  };

  const removeFromCart = (itemId: string) => {
    setCart(prev => {
      const existing = prev[itemId];
      if (!existing) return prev;
      if (existing.quantity <= 1) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return {
        ...prev,
        [itemId]: {
          ...existing,
          quantity: existing.quantity - 1
        }
      };
    });
  };

  const openModifiers = (item: MenuItemDTO, e: React.MouseEvent) => {
    e.stopPropagation();
    setItemModifierModal(item);
    const existing = cart[item.id];
    setTempModifiers(existing ? [...existing.modifiers] : []);
    setTempNote(existing ? existing.notes : "");
  };

  const saveModifiers = () => {
    if (!itemModifierModal) return;
    setCart(prev => {
      const existing = prev[itemModifierModal.id] || { quantity: 1, modifiers: [], notes: "" };
      return {
        ...prev,
        [itemModifierModal.id]: {
          ...existing,
          quantity: Math.max(1, existing.quantity),
          modifiers: tempModifiers,
          notes: tempNote
        }
      };
    });
    setItemModifierModal(null);
  };

  const cartEntries = Object.entries(cart)
    .map(([itemId, entry]) => {
      const item = menuItems.find(m => m.id === itemId);
      return item ? { item, ...entry, total: item.pricePaise * entry.quantity } : null;
    })
    .filter(Boolean) as { item: MenuItemDTO; quantity: number; modifiers: string[]; notes: string; total: number }[];

  const cartSubtotalPaise = cartEntries.reduce((sum, e) => sum + e.total, 0);
  const cartGstPaise = Math.round(cartSubtotalPaise * 0.05);
  const cartGrandTotalPaise = cartSubtotalPaise + cartGstPaise;

  // 6. Send Order to Kitchen
  const handleSendOrder = async () => {
    if (cartEntries.length === 0) {
      alert("Please add items to cart.");
      return;
    }

    const payloadItems = cartEntries.map(e => ({
      menuItemId: e.item.id,
      quantity: e.quantity,
      modifiers: e.modifiers,
      notes: e.notes
    }));

    const payload: any = {
      targetType,
      items: payloadItems,
      paymentMethod: targetType === "room" ? "room_bill" : "cash"
    };

    if (targetType === "table") {
      payload.tableNumber = selectedTableNumber;
    } else if (targetType === "room") {
      payload.roomNumber = selectedRoomNumber;
    } else {
      payload.notes = takeawayName ? `Takeaway for ${takeawayName}` : "Takeaway Order";
    }

    try {
      const res = await fetch("/api/v1/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Failed to place order");
        return;
      }

      showToast(
        data.isAppended
          ? `Added items to Table ${selectedTableNumber}! Emitted new KOT.`
          : `Order placed! Dispatched directly to Kitchen Cook.`
      );
      setCart({});
      setView("home");
      refreshData();
    } catch {
      alert("Network error sending order.");
    }
  };

  // 7. Request Bill Handler
  const handleRequestBill = async (orderId: string) => {
    try {
      const res = await fetch(`/api/v1/orders/${orderId}/request-bill`, { method: "POST" });
      if (res.ok) {
        showToast("Bill requested! Reception notified.");
        refreshData();
      }
    } catch {
      showToast("Error requesting bill");
    }
  };

  // 7b. Accept Incoming Order (First Waiter Wins)
  const handleAcceptIncomingOrder = async () => {
    if (!incomingOrderAlarmData?.orderId) return;
    try {
      const res = await fetch(`/api/v1/orders/${incomingOrderAlarmData.orderId}/waiter-accept`, {
        method: "POST"
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Order already accepted by another waiter.");
        setIncomingOrderAlarmData(null);
        WebAlarmAudio.stopAlarm();
        refreshData();
        return;
      }
      showToast("Order accepted! Sent to Kitchen.");
      setIncomingOrderAlarmData(null);
      WebAlarmAudio.stopAlarm();
      refreshData();
    } catch {
      showToast("Error accepting order");
    }
  };

  // 8. Mark Delivered Handler
  const handleMarkDelivered = async (orderId: string) => {
    try {
      const res = await fetch(`/api/v1/orders/${orderId}/delivered`, { method: "POST" });
      if (res.ok) {
        showToast("Order marked Delivered!");
        if (pickupAlarmData && pickupAlarmData.orderId === orderId) {
          setPickupAlarmData(null);
          WebAlarmAudio.stopAlarm();
        }
        refreshData();
      }
    } catch {
      showToast("Error marking delivered");
    }
  };

  // 9. Cancel Item Submit
  const handleCancelItemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModalItem || !cancelReason.trim()) return;
    setCancelError("");

    try {
      const res = await fetch(`/api/v1/orders/${cancelModalItem.orderId}/cancel-item`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderItemId: cancelModalItem.orderItemId,
          reason: cancelReason,
          managerPin: cancelManagerPin
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setCancelError(data.error || "Failed to cancel item");
        return;
      }

      showToast(`Cancelled item: ${cancelModalItem.itemName}`);
      setCancelModalItem(null);
      setCancelReason("");
      setCancelManagerPin("");
      refreshData();
    } catch {
      setCancelError("Network connection failed.");
    }
  };

  // Filtered Menu
  const filteredMenu = menuItems.filter(item => {
    if (activeCategory !== "all" && item.categoryId !== activeCategory) return false;
    if (timeFilter !== "all") {
      if (timeFilter === "breakfast" && item.categoryId !== "cat_breakfast") return false;
      if (timeFilter === "lunch" && item.categoryId !== "cat_main") return false;
      if (timeFilter === "dinner" && item.categoryId !== "cat_main" && item.categoryId !== "cat_dessert") return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      if (!item.name.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-[#f7f5f0] text-gray-900 pb-28 font-sans selection:bg-emerald-500 selection:text-white">
      {/* Sound Blocked Warning Banner */}
      {(!audioUnlocked || audioWarning) && (
        <div
          onClick={handleUnlockAudio}
          className={`${audioWarning ? "bg-red-700" : "bg-amber-600"} text-white text-xs px-4 py-2 font-semibold flex items-center justify-between cursor-pointer sticky top-0 z-50 shadow-md`}
        >
          <div className="flex items-center gap-2">
            <AlertTriangle size={16} className="animate-pulse" />
            <span>{audioWarning ? "Sound is blocked by your browser! Tap here to enable permissions." : "Sound alerts are muted or blocked by your browser."}</span>
          </div>
          <button className="bg-white text-amber-900 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider shadow">
            Enable Alerts
          </button>
        </div>
      )}

      {/* Top Navigation Bar */}
      <div className="max-w-3xl mx-auto px-4 pt-3">
        <StaffStatusBar onStatusChange={(onDuty) => setIsOnDuty(onDuty)} />
      </div>
      <header className="bg-white border-b border-[#e5dfd5] sticky top-0 z-40 px-4 py-3 shadow-sm">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center font-bold shadow-md">
              <Utensils size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-base text-gray-900 leading-tight">Waiter Terminal</h1>
                <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full uppercase">
                  {user?.fullName || "Waiter"}
                </span>
              </div>
              <p className="text-xs text-gray-500">Coastal View Restaurant & Dining</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Shift Toggle Switch */}
            <button
              onClick={handleToggleShift}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all shadow-sm ${
                isOnDuty
                  ? "bg-emerald-600 text-white ring-2 ring-emerald-400/50"
                  : "bg-gray-200 text-gray-700 hover:bg-gray-300"
              }`}
            >
              <div className={`w-2 h-2 rounded-full ${isOnDuty ? "bg-white animate-pulse" : "bg-gray-400"}`} />
              {isOnDuty ? "On Duty" : "Off Duty"}
            </button>

            {/* Audio Toggle */}
            <button
              onClick={handleUnlockAudio}
              className={`p-2 rounded-full transition-colors ${
                audioUnlocked ? "text-emerald-700 hover:bg-emerald-50" : "text-amber-600 hover:bg-amber-50"
              }`}
              title={audioUnlocked ? "Sound Alerts Active" : "Sound Muted (Tap to unmute)"}
            >
              {audioUnlocked ? <Volume2 size={20} /> : <VolumeX size={20} />}
            </button>

            {/* Logout */}
            <button
              onClick={() => logout()}
              className="p-2 text-gray-400 hover:text-red-600 rounded-full transition-colors"
              title="Logout"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-4xl mx-auto px-4 py-4 space-y-6">
        {/* Toast Alert */}
        {toastMessage && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-gray-900 text-white px-5 py-2.5 rounded-2xl shadow-xl text-sm font-semibold flex items-center gap-2 animate-bounce">
            <Sparkles size={16} className="text-emerald-400" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* VIEW 1: HOME DASHBOARD */}
        {view === "home" && (
          <>
            {/* Giant "New Order" Action Target */}
            <button
              onClick={() => {
                setTargetType("table");
                setView("ordering");
              }}
              className="w-full bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] text-white p-5 rounded-3xl shadow-lg flex items-center justify-between transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-white/20 rounded-2xl flex items-center justify-center font-bold">
                  <Plus size={28} />
                </div>
                <div className="text-left">
                  <div className="text-lg font-extrabold tracking-tight">Create New Order</div>
                  <div className="text-xs text-emerald-100">Dine-in Tables · Room Delivery · Takeaway</div>
                </div>
              </div>
              <ChevronRight size={24} className="opacity-80" />
            </button>

            {/* Section A: Orders Waiting for Pickup (Top Priority) */}
            {readyOrders.length > 0 && (
              <div className="bg-amber-50 border-2 border-amber-300 rounded-3xl p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Truck size={20} className="text-amber-700 animate-pulse" />
                    <h2 className="font-extrabold text-sm uppercase tracking-wider text-amber-900">
                      Orders Waiting for Pickup ({readyOrders.length})
                    </h2>
                  </div>
                  <span className="text-[10px] bg-amber-200 text-amber-900 font-bold px-2 py-0.5 rounded-full">
                    Immediate Action
                  </span>
                </div>

                <div className="space-y-2.5">
                  {readyOrders.map(order => {
                    const targetText = order.tableNumber
                      ? `Table ${order.tableNumber}`
                      : (order.roomNumber ? `Room ${order.roomNumber}` : "Takeaway");
                    return (
                      <div
                        key={order.id}
                        className="bg-white border border-amber-200 p-3.5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-base text-gray-900">{targetText}</span>
                            <span className="text-xs text-gray-500 font-mono">#{order.orderNumber}</span>
                          </div>
                          <div className="text-xs text-gray-600 mt-0.5">
                            {order.items.map(i => `${i.quantity}x ${i.name}`).join(", ")}
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleMarkDelivered(order.id)}
                            className="flex-1 sm:flex-none bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shadow"
                          >
                            <CheckCircle size={15} />
                            Mark Delivered
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Section B: Tables Overview Grid (12 Tables) */}
            <div className="bg-white border border-[#e5dfd5] rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-base text-gray-900">Restaurant Tables</h2>
                  <p className="text-xs text-gray-500">Tap a table to take order or view bill</p>
                </div>
                <div className="flex items-center gap-3 text-xs font-medium">
                  <div className="flex items-center gap-1">
                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    <span>Free</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                    <span>Busy</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <div className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                    <span>Bill Req.</span>
                  </div>
                </div>
              </div>

              {/* 12 Tables Grid */}
              <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-3">
                {tables.map(table => {
                  const isFree = table.status === "free";
                  const isBusy = table.status === "busy";
                  const isBillReq = table.status === "bill_requested";

                  let colorClasses = "bg-emerald-50 border-emerald-300 text-emerald-900 hover:bg-emerald-100";
                  let badge = "Free";
                  if (isBusy) {
                    colorClasses = "bg-amber-50 border-amber-300 text-amber-950 hover:bg-amber-100";
                    badge = "Busy";
                  } else if (isBillReq) {
                    colorClasses = "bg-purple-50 border-purple-300 text-purple-950 hover:bg-purple-100";
                    badge = "Bill Req";
                  }

                  return (
                    <button
                      key={table.id}
                      onClick={() => {
                        setSelectedTableNumber(table.tableNumber);
                        setTargetType("table");
                        setView("ordering");
                      }}
                      className={`p-3.5 rounded-2xl border-2 flex flex-col items-center justify-center text-center transition-transform active:scale-95 shadow-sm ${colorClasses}`}
                    >
                      <span className="text-xs font-semibold opacity-70">Table</span>
                      <span className="text-xl font-extrabold">{table.tableNumber}</span>
                      <span
                        className={`mt-1.5 text-[9px] font-bold px-2 py-0.5 rounded-full uppercase ${
                          isFree
                            ? "bg-emerald-200 text-emerald-800"
                            : isBusy
                            ? "bg-amber-200 text-amber-900"
                            : "bg-purple-200 text-purple-900"
                        }`}
                      >
                        {badge}
                      </span>
                      {table.activeItemsCount ? (
                        <span className="text-[10px] text-gray-600 mt-1 font-medium">
                          {table.activeItemsCount} items
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section C: My Open Orders */}
            <div className="bg-white border border-[#e5dfd5] rounded-3xl p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-base text-gray-900">My Open Orders</h2>
                  <p className="text-xs text-gray-500">Active tickets placed by your shift</p>
                </div>
                <span className="text-xs font-bold bg-gray-100 text-gray-700 px-2.5 py-1 rounded-full">
                  {myOrders.length} active
                </span>
              </div>

              {myOrders.length === 0 ? (
                <div className="text-center py-8 text-gray-400 text-sm">
                  You currently have no open orders. Tap "Create New Order" above.
                </div>
              ) : (
                <div className="space-y-3">
                  {myOrders.map(order => {
                    const target = order.tableNumber
                      ? `Table ${order.tableNumber}`
                      : (order.roomNumber ? `Room ${order.roomNumber}` : "Takeaway");

                    return (
                      <div
                        key={order.id}
                        className="border border-gray-200 rounded-2xl p-4 flex flex-col gap-3 hover:border-emerald-300 transition-colors"
                      >
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="font-bold text-gray-900 text-base">{target}</span>
                            <span className="text-xs text-gray-400 font-mono ml-2">#{order.orderNumber}</span>
                          </div>
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider ${
                              order.status === "ready"
                                ? "bg-amber-100 text-amber-800 animate-pulse"
                                : order.status === "preparing"
                                ? "bg-blue-100 text-blue-800"
                                : "bg-gray-100 text-gray-800"
                            }`}
                          >
                            {order.status}
                          </span>
                        </div>

                        {/* Items summary */}
                        <div className="text-xs text-gray-600 space-y-1">
                          {order.items.map((it, idx) => (
                            <div key={idx} className="flex justify-between items-center">
                              <span>
                                {it.quantity}x {it.name}
                                {it.modifiers && it.modifiers.length > 0 ? (
                                  <span className="text-[10px] text-emerald-700 ml-1">
                                    [{it.modifiers.join(", ")}]
                                  </span>
                                ) : null}
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-gray-700">
                                  {formatPaiseToINR(it.totalPaise)}
                                </span>
                                {order.status === "placed" && (
                                  <button
                                    onClick={() =>
                                      setCancelModalItem({
                                        orderId: order.id,
                                        orderItemId: it.menuItemId || String(idx),
                                        itemName: it.name,
                                        pricePaise: it.totalPaise
                                      })
                                    }
                                    className="text-[10px] text-red-600 hover:underline"
                                  >
                                    Void
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="border-t border-gray-100 pt-2 flex items-center justify-between">
                          <span className="text-xs font-bold text-gray-900">
                            Total: {formatPaiseToINR(order.totalPaise)}
                          </span>

                          <div className="flex items-center gap-2">
                            {order.targetType !== "room" && (
                              <button
                                onClick={() => handleRequestBill(order.id)}
                                className="text-xs bg-purple-50 text-purple-700 hover:bg-purple-100 font-bold px-3 py-1.5 rounded-xl border border-purple-200"
                              >
                                Request Bill
                              </button>
                            )}
                            {order.status === "ready" && (
                              <button
                                onClick={() => handleMarkDelivered(order.id)}
                                className="text-xs bg-emerald-600 text-white font-bold px-3 py-1.5 rounded-xl shadow hover:bg-emerald-700"
                              >
                                Delivered
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}

        {/* VIEW 2: MENU & ORDERING INTERFACE */}
        {view === "ordering" && (
          <div className="space-y-4">
            {/* Top Bar with Back Button */}
            <div className="flex items-center justify-between">
              <button
                onClick={() => setView("home")}
                className="text-xs font-bold text-gray-700 hover:text-gray-900 flex items-center gap-1 bg-white px-3 py-2 rounded-xl border border-gray-200 shadow-sm"
              >
                ← Back to Overview
              </button>
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-800">
                Menu & Cart Ordering
              </span>
            </div>

            {/* Target Picker (REQUIRED) */}
            <div className="bg-white border border-[#e5dfd5] p-4 rounded-3xl shadow-sm space-y-3">
              <span className="text-xs font-extrabold uppercase tracking-wider text-gray-700">
                1. Order Destination (Required)
              </span>

              {/* Segmented Switcher */}
              <div className="grid grid-cols-3 gap-2 bg-gray-100 p-1.5 rounded-2xl">
                <button
                  type="button"
                  onClick={() => setTargetType("table")}
                  className={`py-2 rounded-xl text-xs font-extrabold transition-all ${
                    targetType === "table" ? "bg-white text-emerald-800 shadow" : "text-gray-600"
                  }`}
                >
                  Table (Dine-in)
                </button>
                <button
                  type="button"
                  onClick={() => setTargetType("room")}
                  className={`py-2 rounded-xl text-xs font-extrabold transition-all ${
                    targetType === "room" ? "bg-white text-emerald-800 shadow" : "text-gray-600"
                  }`}
                >
                  Room Delivery
                </button>
                <button
                  type="button"
                  onClick={() => setTargetType("takeaway")}
                  className={`py-2 rounded-xl text-xs font-extrabold transition-all ${
                    targetType === "takeaway" ? "bg-white text-emerald-800 shadow" : "text-gray-600"
                  }`}
                >
                  Takeaway
                </button>
              </div>

              {/* Target Details */}
              {targetType === "table" && (
                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-gray-600">Select Table:</span>
                  <select
                    value={selectedTableNumber}
                    onChange={e => setSelectedTableNumber(e.target.value)}
                    className="flex-1 bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    {tables.map(t => (
                      <option key={t.id} value={t.tableNumber}>
                        Table {t.tableNumber} ({t.status === "free" ? "Free" : "Busy - Append"})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {targetType === "room" && (
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold text-gray-600">Occupied Room:</span>
                    <select
                      value={selectedRoomNumber}
                      onChange={e => setSelectedRoomNumber(e.target.value)}
                      className="flex-1 bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      {occupiedRooms.length === 0 ? (
                        <option value="">No occupied rooms currently</option>
                      ) : (
                        occupiedRooms.map(r => (
                          <option key={r.roomNumber} value={r.roomNumber}>
                            Room {r.roomNumber} · {r.leadGuestFirstName}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <p className="text-[11px] text-gray-500 italic">
                    Charges post directly to this guest's folio in the same transaction.
                  </p>
                </div>
              )}

              {targetType === "takeaway" && (
                <div className="flex items-center gap-3">
                  <span className="text-xs font-semibold text-gray-600">Customer Note:</span>
                  <input
                    type="text"
                    placeholder="e.g. Rahul / Counter Pickup"
                    value={takeawayName}
                    onChange={e => setTakeawayName(e.target.value)}
                    className="flex-1 bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              )}
            </div>

            {/* Menu Search & Category Chips */}
            <div className="bg-white border border-[#e5dfd5] p-4 rounded-3xl shadow-sm space-y-3">
              {/* Search Bar */}
              <div className="relative">
                <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  placeholder="Search food, beverages..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full bg-gray-50 border border-gray-300 rounded-2xl pl-10 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Time-Based Menus & Category Chips */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-[11px] font-bold">
                <span className="text-gray-400 uppercase text-[9px] mr-1">Shift Menu:</span>
                {(["all", "breakfast", "lunch", "dinner"] as const).map(tf => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setTimeFilter(tf)}
                    className={`px-2.5 py-1 rounded-lg uppercase tracking-wider transition-colors ${
                      timeFilter === tf ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>

              {/* Category Chips */}
              <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar text-xs">
                <button
                  onClick={() => setActiveCategory("all")}
                  className={`px-3.5 py-1.5 rounded-full font-bold whitespace-nowrap transition-colors ${
                    activeCategory === "all" ? "bg-emerald-700 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`}
                >
                  All Items
                </button>
                {menuCategories.map(cat => (
                  <button
                    key={cat.id}
                    onClick={() => setActiveCategory(cat.id)}
                    className={`px-3.5 py-1.5 rounded-full font-bold whitespace-nowrap transition-colors ${
                      activeCategory === cat.id ? "bg-emerald-700 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Menu Items List */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {filteredMenu.map(item => {
                const inCartQty = cart[item.id]?.quantity || 0;
                return (
                  <div
                    key={item.id}
                    className={`bg-white border rounded-2xl p-4 flex items-center justify-between transition-all ${
                      item.isSoldOut
                        ? "opacity-40 bg-gray-100 border-gray-200 cursor-not-allowed"
                        : "border-gray-200 hover:border-emerald-400 shadow-sm"
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {/* Diet badge V / E / N */}
                        {item.diet === "V" || item.isVeg ? (
                          <span className="w-4 h-4 rounded-xs border border-emerald-600 bg-emerald-50 text-emerald-700 font-extrabold text-[10px] flex items-center justify-center">
                            V
                          </span>
                        ) : item.diet === "E" ? (
                          <span className="w-4 h-4 rounded-xs border border-amber-600 bg-amber-50 text-amber-700 font-extrabold text-[10px] flex items-center justify-center">
                            E
                          </span>
                        ) : (
                          <span className="w-4 h-4 rounded-xs border border-rose-600 bg-rose-50 text-rose-700 font-extrabold text-[10px] flex items-center justify-center">
                            N
                          </span>
                        )}
                        <span className="font-bold text-sm text-gray-900">{item.name}</span>
                        {item.isSoldOut && (
                          <span className="text-[10px] bg-rose-100 text-rose-700 font-bold px-1.5 py-0.2 rounded border border-rose-200">
                            Back soon
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-gray-500 font-semibold mt-1">
                        {formatPaiseToINR(item.pricePaise)}
                        <span className="text-[10px] text-gray-400 ml-1.5">({item.prepTimeMinutes}m prep)</span>
                      </div>

                      {/* Modifiers Pill if selected */}
                      {cart[item.id]?.modifiers && cart[item.id].modifiers.length > 0 && (
                        <div className="text-[10px] text-emerald-700 mt-1 font-medium">
                          {cart[item.id].modifiers.join(", ")}
                        </div>
                      )}
                    </div>

                    {/* Quantity Stepper & Customize Button */}
                    <div className="flex items-center gap-2">
                      {!item.isSoldOut && (
                        <button
                          onClick={e => openModifiers(item, e)}
                          className="text-[11px] text-gray-500 hover:text-emerald-700 font-bold px-2 py-1 rounded border border-gray-200"
                        >
                          Customize
                        </button>
                      )}

                      {item.isSoldOut ? (
                        <span className="text-xs font-bold text-red-500 uppercase">Sold Out</span>
                      ) : inCartQty === 0 ? (
                        <button
                          onClick={() => addToCart(item)}
                          className="bg-emerald-50 hover:bg-emerald-600 hover:text-white text-emerald-800 border border-emerald-300 font-bold px-3 py-1.5 rounded-xl text-xs transition-colors"
                        >
                          + Add
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-300 rounded-xl px-1.5 py-0.5">
                          <button
                            onClick={() => removeFromCart(item.id)}
                            className="w-6 h-6 rounded-lg text-emerald-800 font-bold flex items-center justify-center hover:bg-emerald-200"
                          >
                            -
                          </button>
                          <span className="text-xs font-extrabold text-emerald-950 w-4 text-center">
                            {inCartQty}
                          </span>
                          <button
                            onClick={() => addToCart(item)}
                            className="w-6 h-6 rounded-lg text-emerald-800 font-bold flex items-center justify-center hover:bg-emerald-200"
                          >
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      {/* Sticky Bottom Cart Bar (Ordering View Only) */}
      {view === "ordering" && cartEntries.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-[#e5dfd5] p-4 shadow-2xl z-40">
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
            <div>
              <div className="text-xs text-gray-500 font-semibold">
                {cartEntries.reduce((sum, e) => sum + e.quantity, 0)} items for{" "}
                <span className="text-gray-900 font-bold">
                  {targetType === "table"
                    ? `Table ${selectedTableNumber}`
                    : targetType === "room"
                    ? `Room ${selectedRoomNumber}`
                    : "Takeaway"}
                </span>
              </div>
              <div className="text-lg font-extrabold text-emerald-900 leading-tight">
                {formatPaiseToINR(cartGrandTotalPaise)}
                <span className="text-[11px] font-normal text-gray-500 ml-1.5">(incl. 5% GST)</span>
              </div>
            </div>

            <button
              onClick={handleSendOrder}
              className="bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-sm px-6 py-3.5 rounded-2xl shadow-lg flex items-center gap-2 transition-transform active:scale-95"
            >
              <Send size={18} />
              Send to Kitchen
            </button>
          </div>
        </div>
      )}

      {/* Modifiers Modal */}
      {itemModifierModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl animate-in fade-in duration-200">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-extrabold text-gray-900 text-base">
                Customize: {itemModifierModal.name}
              </h3>
              <button
                onClick={() => setItemModifierModal(null)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modifier options */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-gray-600 uppercase">Spice & Prep Options</span>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {["Less Spicy", "Medium", "Spicy", "No Onion", "No Garlic", "Extra Crispy"].map(tag => {
                  const selected = tempModifiers.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => {
                        setTempModifiers(prev =>
                          prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
                        );
                      }}
                      className={`p-2 rounded-xl border text-center font-bold transition-colors ${
                        selected
                          ? "bg-emerald-700 text-white border-emerald-700"
                          : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom Notes */}
            <div className="space-y-1">
              <span className="text-xs font-bold text-gray-600 uppercase">Special Note</span>
              <input
                type="text"
                placeholder="e.g. Serve curd chilled"
                value={tempNote}
                onChange={e => setTempNote(e.target.value)}
                className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div className="pt-2 flex gap-2">
              <button
                type="button"
                onClick={() => setItemModifierModal(null)}
                className="flex-1 py-2 rounded-xl text-xs font-bold text-gray-600 bg-gray-100 hover:bg-gray-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveModifiers}
                className="flex-1 py-2 rounded-xl text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Item / Void Modal with Manager PIN */}
      {cancelModalItem && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCancelItemSubmit}
            className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-extrabold text-red-600 text-base flex items-center gap-2">
                <ShieldAlert size={18} />
                Cancel Sent Item
              </h3>
              <button
                type="button"
                onClick={() => setCancelModalItem(null)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-gray-600">
              Voiding <span className="font-bold text-gray-900">{cancelModalItem.itemName}</span> (
              {formatPaiseToINR(cancelModalItem.pricePaise)}). Sent items require audit logging.
            </p>

            {cancelError && (
              <div className="text-xs text-red-600 bg-red-50 p-2 rounded-xl font-semibold">
                {cancelError}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Reason for Cancellation (Required):</label>
              <input
                type="text"
                required
                placeholder="e.g. Guest changed mind / Wrong order"
                value={cancelReason}
                onChange={e => setCancelReason(e.target.value)}
                className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-xs"
              />
            </div>

            {cancelModalItem.pricePaise > 50000 && (
              <div className="space-y-1 bg-amber-50 p-3 rounded-2xl border border-amber-200">
                <span className="text-[11px] font-bold text-amber-900 block">
                  Item value &gt; ₹500 requires Manager PIN authorization:
                </span>
                <input
                  type="password"
                  maxLength={6}
                  placeholder="Manager PIN"
                  value={cancelManagerPin}
                  onChange={e => setCancelManagerPin(e.target.value)}
                  className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-xs tracking-widest text-center font-bold"
                />
              </div>
            )}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCancelModalItem(null)}
                className="flex-1 py-2 text-xs font-bold bg-gray-100 rounded-xl"
              >
                Close
              </button>
              <button
                type="submit"
                className="flex-1 py-2 text-xs font-bold bg-red-600 text-white rounded-xl shadow"
              >
                Confirm Void
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full Screen Flashing Pickup Alarm Modal */}
      {pickupAlarmData && (
        <div className="fixed inset-0 z-50 bg-amber-500/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-white text-center animate-pulse">
          <div className="max-w-md w-full bg-gray-950 p-8 rounded-3xl shadow-2xl border-4 border-white space-y-6">
            <div className="inline-flex items-center gap-2 bg-amber-500 text-gray-950 px-4 py-1.5 rounded-full font-extrabold text-xs uppercase tracking-widest">
              <Truck size={18} />
              Ready for Pickup
            </div>

            <div>
              <div className="text-4xl font-black text-white tracking-tight">
                {pickupAlarmData.target}
              </div>
              <p className="text-sm text-gray-300 mt-2 font-medium">
                {pickupAlarmData.items}
              </p>
            </div>

            <div className="pt-4 flex flex-col gap-3">
              <button
                data-testid="waiter-delivered-btn"
                onClick={() => {
                  WebAlarmAudio.stopAlarm();
                  if (pickupAlarmData.orderId) {
                    handleMarkDelivered(pickupAlarmData.orderId);
                  }
                  setPickupAlarmData(null);
                }}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-4 rounded-2xl font-black text-base shadow-xl flex items-center justify-center gap-2"
              >
                <CheckCircle size={22} />
                Delivered
              </button>

              <button
                data-testid="waiter-pickup-btn"
                onClick={async () => {
                  WebAlarmAudio.stopAlarm();
                  if (pickupAlarmData.orderId) {
                    try {
                      await fetch(`/api/v1/orders/${pickupAlarmData.orderId}/waiter-pickup`, { method: "POST" });
                    } catch {}
                  }
                  if (pickupAlarmData.id) {
                    claimAlarm(pickupAlarmData.id);
                  }
                  setPickupAlarmData(null);
                  showToast("Acknowledged: Picking up from kitchen!");
                  refreshData();
                }}
                className="w-full bg-gray-800 hover:bg-gray-700 text-amber-400 py-3 rounded-2xl font-bold text-sm border border-gray-700"
              >
                Picking Up
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Screen Incoming Food Order Alarm Modal (First Waiter to Accept Wins) */}
      {incomingOrderAlarmData && (
        <div className="fixed inset-0 z-50 bg-indigo-900/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-white text-center animate-pulse">
          <div className="max-w-md w-full bg-gray-950 p-8 rounded-3xl shadow-2xl border-4 border-indigo-400 space-y-6">
            <div className="inline-flex items-center gap-2 bg-indigo-500 text-white px-4 py-1.5 rounded-full font-extrabold text-xs uppercase tracking-widest">
              <Utensils size={18} />
              Incoming Food Order
            </div>

            <div>
              <div className="text-4xl font-black text-white tracking-tight">
                ROOM {incomingOrderAlarmData.roomNumber}
              </div>
              <p className="text-sm text-gray-300 mt-2 font-medium">
                {incomingOrderAlarmData.items}
              </p>
            </div>

            <div className="pt-4 flex flex-col gap-3">
              <button
                data-testid="waiter-accept-order-btn"
                onClick={handleAcceptIncomingOrder}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-4 rounded-2xl font-black text-base shadow-xl flex items-center justify-center gap-2 cursor-pointer"
              >
                <CheckCircle size={22} />
                ACCEPT ORDER (SEND TO KITCHEN)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
