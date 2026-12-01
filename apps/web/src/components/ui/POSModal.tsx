import React, { useState, useEffect } from "react";
import { Dialog } from "./Dialog";
import { Button } from "./Button";
import { MenuItemDTO, RoomDTO, formatPaiseToINR } from "@coastal-view/shared";
import { Printer, CheckCircle } from "lucide-react";

interface POSModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultRoomNumber?: string;
  onOrderSuccess?: () => void;
}

export const POSModal: React.FC<POSModalProps> = ({
  isOpen,
  onClose,
  defaultRoomNumber,
  onOrderSuccess
}) => {
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemDTO[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [occupiedRooms, setOccupiedRooms] = useState<RoomDTO[]>([]);
  const [selectedRoomNumber, setSelectedRoomNumber] = useState<string>(defaultRoomNumber || "");
  const [cart, setCart] = useState<{ [itemId: string]: number }>({});
  const [kitchenNotes, setKitchenNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const [placedKOT, setPlacedKOT] = useState<{
    orderNumber: string;
    room: string;
    totalPaise: number;
    items: { name: string; quantity: number }[];
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    // Load Menu
    fetch("/api/v1/orders/menu")
      .then(res => res.json())
      .then(data => {
        setCategories(data.categories || []);
        setMenuItems(data.items || []);
      })
      .catch(() => {});

    // Load Occupied Rooms
    fetch("/api/v1/rooms")
      .then(res => res.json())
      .then(data => {
        const occ = (data.rooms || []).filter((r: RoomDTO) => r.status === "occupied");
        setOccupiedRooms(occ);
        if (!selectedRoomNumber && occ.length > 0) {
          setSelectedRoomNumber(occ[0].roomNumber);
        }
      })
      .catch(() => {});
  }, [isOpen, defaultRoomNumber]);

  if (!isOpen) return null;

  const handleQuantity = (itemId: string, delta: number) => {
    setCart(prev => {
      const current = prev[itemId] || 0;
      const next = current + delta;
      if (next <= 0) {
        const copy = { ...prev };
        delete copy[itemId];
        return copy;
      }
      return { ...prev, [itemId]: next };
    });
  };

  const cartEntries = Object.entries(cart)
    .map(([itemId, qty]) => {
      const item = menuItems.find(m => m.id === itemId);
      return item ? { item, qty, total: item.pricePaise * qty } : null;
    })
    .filter(Boolean) as { item: MenuItemDTO; qty: number; total: number }[];

  const subtotalPaise = cartEntries.reduce((sum, e) => sum + e.total, 0);
  const gstPaise = Math.round(subtotalPaise * 0.05); // 5% Food GST
  const totalPayablePaise = subtotalPaise + gstPaise;

  const handlePlaceOrder = async (method: "room_bill" | "cash" | "upi") => {
    setErrorMsg("");
    if (cartEntries.length === 0) {
      setErrorMsg("Please add at least one item to the cart.");
      return;
    }

    const targetType = method === "room_bill" ? "room" : (selectedRoomNumber ? "room" : "takeaway");

    setLoading(true);
    try {
      const res = await fetch("/api/v1/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType,
          roomNumber: selectedRoomNumber || undefined,
          items: cartEntries.map(e => ({ menuItemId: e.item.id, quantity: e.qty })),
          paymentMethod: method,
          notes: kitchenNotes || undefined
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to place order.");
        setLoading(false);
        return;
      }

      setPlacedKOT({
        orderNumber: data.order.orderNumber,
        room: selectedRoomNumber ? `Room ${selectedRoomNumber}` : "Takeaway",
        totalPaise: data.order.totalPaise,
        items: cartEntries.map(e => ({ name: e.item.name, quantity: e.qty }))
      });

      setCart({});
      setKitchenNotes("");
      if (onOrderSuccess) onOrderSuccess();
    } catch {
      setErrorMsg("Network request failed.");
    } finally {
      setLoading(false);
    }
  };

  const filteredItems = activeCategory === "all"
    ? menuItems
    : menuItems.filter(m => m.categoryId === activeCategory);

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Room Service & Dining POS (Kitchen Order Ticket — KOT)"
      maxWidth="xl"
    >
      {placedKOT ? (
        <div className="space-y-4">
          <div className="bg-[#e3f7ec] border border-[#9ddbb8] p-4 rounded-xl text-center">
            <CheckCircle size={32} className="mx-auto text-[#0a7a3d] mb-2" />
            <b className="text-base text-[#0a7a3d] block">Order Placed & Dispatched to Kitchen!</b>
            <p className="text-xs text-[#1b2a22] mt-1 font-mono font-bold">
              {placedKOT.orderNumber} · {placedKOT.room} · {formatPaiseToINR(placedKOT.totalPaise)}
            </p>
            <p className="text-[11px] text-[#6b7468] mt-1">
              * Charges have been posted to the active guest's folio automatically.
            </p>
          </div>

          {/* Printable 80mm KOT Thermal Slip Preview */}
          <div className="bg-neutral-100 p-4 rounded-xl flex justify-center">
            <div className="bg-white p-4 w-[280px] shadow-sm border border-neutral-300 font-mono text-xs leading-relaxed">
              <div className="text-center border-b border-dashed border-neutral-400 pb-2 mb-2">
                <b className="text-sm block">KITCHEN ORDER TICKET</b>
                <span>{placedKOT.orderNumber}</span>
                <div className="text-[10px] text-neutral-500">
                  {new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}
                </div>
              </div>

              <div className="border-b border-dashed border-neutral-400 pb-2 mb-2 font-bold text-center text-[#14307a]">
                {placedKOT.room}
              </div>

              <div className="space-y-1.5 border-b border-dashed border-neutral-400 pb-2 mb-2">
                {placedKOT.items.map((it, i) => (
                  <div key={i} className="flex justify-between">
                    <b>{it.quantity} ×</b>
                    <span className="text-right">{it.name}</span>
                  </div>
                ))}
              </div>

              <div className="text-center text-[10px] text-neutral-500">
                Coastal View KDS Dispatch
              </div>
            </div>
          </div>

          <div className="flex justify-between gap-2 pt-2">
            <Button variant="muted" size="sm" onClick={() => setPlacedKOT(null)}>
              New Order
            </Button>
            <div className="flex gap-2">
              <Button variant="navy" size="sm" onClick={() => window.print()} className="flex items-center gap-1">
                <Printer size={14} /> Print KOT Slip
              </Button>
              <Button variant="primary" size="sm" onClick={onClose}>
                Done & Close
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Menu Items (2 cols) */}
          <div className="lg:col-span-2 space-y-3">
            {/* Category Tabs */}
            <div className="flex gap-1.5 flex-wrap">
              <button
                onClick={() => setActiveCategory("all")}
                className={`text-xs px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                  activeCategory === "all" ? "bg-[#14307a] text-white" : "bg-[#f3ece0] text-[#1b2a22]"
                }`}
              >
                All Items
              </button>
              {categories.map(c => (
                <button
                  key={c.id}
                  onClick={() => setActiveCategory(c.id)}
                  className={`text-xs px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${
                    activeCategory === c.id ? "bg-[#14307a] text-white" : "bg-[#f3ece0] text-[#1b2a22]"
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            {/* Menu Item Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[460px] overflow-y-auto p-1">
              {filteredItems.map(item => (
                <button
                  key={item.id}
                  disabled={item.isSoldOut}
                  onClick={() => handleQuantity(item.id, 1)}
                  className={`bg-[#f3ece0]/60 hover:bg-[#f3ece0] p-3 rounded-xl border border-[#e1d8c6] text-left flex flex-col justify-between min-h-[96px] cursor-pointer transition-all ${
                    item.isSoldOut ? "opacity-40 cursor-not-allowed" : "hover:shadow-xs active:scale-98"
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-1 mb-1 flex-wrap">
                      <span className="text-[10px] bg-[#1f7a4d] text-white px-1.5 py-0.2 rounded font-semibold inline-block">
                        {item.categoryName}
                      </span>
                      {item.diet === "V" && (
                        <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">V</span>
                      )}
                      {item.diet === "E" && (
                        <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-amber-100 text-amber-800 border border-amber-300">E</span>
                      )}
                      {item.diet === "N" && (
                        <span className="text-[9px] font-bold px-1 py-0.2 rounded bg-rose-100 text-rose-800 border border-rose-300">N</span>
                      )}
                      {item.isSoldOut && (
                        <span className="text-[9px] bg-rose-600 text-white font-bold px-1.5 py-0.2 rounded">
                          Back soon
                        </span>
                      )}
                    </div>
                    <b className="text-xs block text-[#1b2a22] line-clamp-2">{item.name}</b>
                  </div>
                  <div className="flex justify-between items-center mt-2">
                    <span className="text-xs font-bold text-[#1f7a4d] font-mono">
                      {formatPaiseToINR(item.pricePaise)}
                    </span>
                    <span className="text-xs font-bold bg-white text-[#14307a] w-6 h-6 rounded-full flex items-center justify-center border border-[#e1d8c6]">
                      +
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Cart & Billing Target Panel */}
          <div className="bg-[#f3ece0]/40 p-3.5 rounded-xl border border-[#e1d8c6] flex flex-col justify-between space-y-3">
            <div>
              {/* Room Target */}
              <div className="mb-3">
                <label className="text-xs font-semibold text-[#6b7468] block mb-1">
                  Target Room / Guest:
                </label>
                <select
                  value={selectedRoomNumber}
                  onChange={(e) => setSelectedRoomNumber(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#e1d8c6] rounded-lg font-semibold"
                >
                  <option value="">— None (Direct Takeaway) —</option>
                  {occupiedRooms.map(r => (
                    <option key={r.id} value={r.roomNumber}>
                      Room {r.roomNumber} ({r.currentStay?.guestName || "Occupied"})
                    </option>
                  ))}
                </select>
              </div>

              {/* Cart List */}
              <b className="text-xs text-[#14307a] block mb-2">Cart ({cartEntries.length} items)</b>
              <div className="space-y-1.5 max-h-[180px] overflow-y-auto pr-1">
                {cartEntries.map(({ item, qty, total }) => (
                  <div key={item.id} className="bg-white p-2 rounded-lg border border-[#e1d8c6] flex justify-between items-center text-xs">
                    <span className="font-semibold text-neutral-800 line-clamp-1 flex-1">{item.name}</span>
                    <div className="flex items-center gap-1.5 ml-2">
                      <button
                        onClick={() => handleQuantity(item.id, -1)}
                        className="w-5 h-5 rounded bg-neutral-100 border border-neutral-300 flex items-center justify-center font-bold"
                      >
                        -
                      </button>
                      <span className="w-5 text-center font-bold">{qty}</span>
                      <button
                        onClick={() => handleQuantity(item.id, 1)}
                        className="w-5 h-5 rounded bg-neutral-100 border border-neutral-300 flex items-center justify-center font-bold"
                      >
                        +
                      </button>
                    </div>
                    <span className="font-mono font-bold ml-2 w-16 text-right">{formatPaiseToINR(total)}</span>
                  </div>
                ))}
                {cartEntries.length === 0 && (
                  <p className="text-[11px] text-[#6b7468] text-center py-6">
                    Tap any menu item to add to cart.
                  </p>
                )}
              </div>

              {/* Special Notes */}
              <input
                type="text"
                placeholder="Special kitchen notes / requests…"
                value={kitchenNotes}
                onChange={(e) => setKitchenNotes(e.target.value)}
                className="w-full mt-2.5 px-2.5 py-1.5 text-xs bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden"
              />
            </div>

            {/* Calculations & Order Buttons */}
            <div className="space-y-2 pt-2 border-t border-[#e1d8c6]">
              {errorMsg && (
                <div className="bg-[#fde8e8] text-[#b42323] p-2 rounded text-[11px] font-semibold">
                  {errorMsg}
                </div>
              )}

              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-[#6b7468]">
                  <span>Subtotal:</span>
                  <span className="font-mono">{formatPaiseToINR(subtotalPaise)}</span>
                </div>
                <div className="flex justify-between text-[#6b7468]">
                  <span>Food GST (5%):</span>
                  <span className="font-mono">{formatPaiseToINR(gstPaise)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm text-[#14307a] border-t border-neutral-200 pt-1">
                  <span>Total Payable:</span>
                  <span className="font-mono text-[#1f7a4d]">{formatPaiseToINR(totalPayablePaise)}</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-1.5 pt-1">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={loading || cartEntries.length === 0 || !selectedRoomNumber}
                  onClick={() => handlePlaceOrder("room_bill")}
                  className="w-full min-h-[44px]"
                >
                  Charge to Room Bill (Add to Folio)
                </Button>

                <div className="flex gap-1.5">
                  <Button
                    variant="navy"
                    size="sm"
                    disabled={loading || cartEntries.length === 0}
                    onClick={() => handlePlaceOrder("cash")}
                    className="flex-1 min-h-[38px] text-[11px]"
                  >
                    Direct Cash
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={loading || cartEntries.length === 0}
                    onClick={() => handlePlaceOrder("upi")}
                    className="flex-1 min-h-[38px] text-[11px]"
                  >
                    Direct UPI
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
};
