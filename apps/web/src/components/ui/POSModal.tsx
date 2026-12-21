import React, { useState, useEffect } from "react";
import { Dialog } from "./Dialog";
import { Button } from "./Button";
import { MenuItemDTO, RoomDTO, formatPaiseToINR, formatTableLabel } from "@coastal-view/shared";
import { Printer, CheckCircle, Search, X } from "lucide-react";

interface POSModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultRoomNumber?: string;
  defaultTableNumber?: string | null;
  onOrderSuccess?: () => void;
}

export const POSModal: React.FC<POSModalProps> = ({
  isOpen,
  onClose,
  defaultRoomNumber,
  defaultTableNumber,
  onOrderSuccess
}) => {
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItemDTO[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [occupiedRooms, setOccupiedRooms] = useState<RoomDTO[]>([]);
  const [tablesList, setTablesList] = useState<{ id: string; tableNumber: string; section?: string; status: string }[]>([]);
  const [targetMode, setTargetMode] = useState<"dine_in" | "room" | "takeaway">(
    defaultTableNumber ? "dine_in" : defaultRoomNumber ? "room" : "dine_in"
  );
  const [selectedRoomNumber, setSelectedRoomNumber] = useState<string>(defaultRoomNumber || "");
  const [selectedTableNumber, setSelectedTableNumber] = useState<string>(defaultTableNumber || "");
  const [cart, setCart] = useState<{ [itemId: string]: number }>({});
  const [kitchenNotes, setKitchenNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const [placedKOT, setPlacedKOT] = useState<{
    orderNumber: string;
    room: string;
    subtotalPaise: number;
    gstPaise: number;
    totalPaise: number;
    items: { name: string; quantity: number; unitPricePaise: number; lineTotalPaise: number }[];
  } | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery("");
      setPlacedKOT(null);
      setErrorMsg("");
      setCart({});
      setKitchenNotes("");
      setSelectedTableNumber(defaultTableNumber || "");
      setSelectedRoomNumber(defaultRoomNumber || "");
      return;
    }

    setPlacedKOT(null);
    setErrorMsg("");
    setCart({});
    setKitchenNotes("");
    if (defaultTableNumber) {
      setTargetMode("dine_in");
      setSelectedTableNumber(defaultTableNumber);
    } else if (defaultRoomNumber) {
      setTargetMode("room");
      setSelectedRoomNumber(defaultRoomNumber);
    } else {
      setTargetMode("dine_in");
      setSelectedTableNumber("");
      setSelectedRoomNumber("");
    }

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
        if (!defaultRoomNumber && occ.length > 0) {
          setSelectedRoomNumber(occ[0].roomNumber);
        }
      })
      .catch(() => {});

    // Load Restaurant Tables
    fetch("/api/v1/tables")
      .then(res => res.json())
      .then(data => {
        const tbls = data.tables || [];
        setTablesList(tbls);
        if (defaultTableNumber) {
          setTargetMode("dine_in");
          setSelectedTableNumber(defaultTableNumber);
        } else if (defaultRoomNumber) {
          setTargetMode("room");
          setSelectedRoomNumber(defaultRoomNumber);
        } else if (tbls.length > 0) {
          setSelectedTableNumber(tbls[0].tableNumber);
        }
      })
      .catch(() => {});
  }, [isOpen, defaultRoomNumber, defaultTableNumber]);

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

  const { subtotalPaise, gstPaise, totalPayablePaise } = cartEntries.reduce(
    (acc, e) => {
      const treatment = (e.item as any).taxTreatment || "restaurant_service";
      const rate =
        treatment === "exempt_nil" || treatment === "non_gst_pass_through"
          ? 0
          : Number(e.item.taxPercent ?? 5);
      if (treatment === "exempt_nil" || treatment === "non_gst_pass_through" || rate === 0) {
        acc.subtotalPaise += e.total;
        acc.totalPayablePaise += e.total;
      } else if (treatment === "goods_mrp") {
        const taxable = Math.round((e.total * 100) / (100 + rate));
        acc.subtotalPaise += taxable;
        acc.gstPaise += Math.max(0, e.total - taxable);
        acc.totalPayablePaise += e.total;
      } else {
        const tax = Math.round((e.total * rate) / 100);
        acc.subtotalPaise += e.total;
        acc.gstPaise += tax;
        acc.totalPayablePaise += e.total + tax;
      }
      return acc;
    },
    { subtotalPaise: 0, gstPaise: 0, totalPayablePaise: 0 }
  );

  const handlePlaceOrder = async (method: "room_bill" | "cash" | "upi" | "pending") => {
    setErrorMsg("");
    if (cartEntries.length === 0) {
      setErrorMsg("Please add at least one item to the cart.");
      return;
    }

    if (targetMode === "dine_in" && !selectedTableNumber) {
      setErrorMsg("Please select a table.");
      return;
    }
    if (targetMode === "room" && !selectedRoomNumber) {
      setErrorMsg("Please select an occupied room.");
      return;
    }

    const targetType = targetMode === "dine_in" ? "table" : targetMode;

    setLoading(true);
    try {
      const res = await fetch("/api/v1/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetType,
          roomNumber: targetMode === "room" ? selectedRoomNumber : undefined,
          tableNumber: targetMode === "dine_in" ? selectedTableNumber : undefined,
          items: cartEntries.map(e => ({ menuItemId: e.item.id, quantity: e.qty })),
          paymentMethod: targetMode === "dine_in" ? "pending" : method,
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
        room:
          targetMode === "dine_in"
            ? `${formatTableLabel(selectedTableNumber)} (Occupied)`
            : targetMode === "room"
            ? `Room ${selectedRoomNumber}`
            : "Takeaway",
        subtotalPaise: data.order.subtotalPaise ?? subtotalPaise,
        gstPaise: data.order.gstPaise ?? gstPaise,
        totalPaise: data.order.totalPaise,
        items: cartEntries.map(e => ({
          name: e.item.name,
          quantity: e.qty,
          unitPricePaise: e.item.pricePaise,
          lineTotalPaise: e.total
        }))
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

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const filteredItems = menuItems.filter(m => {
    const matchesCategory = activeCategory === "all" || m.categoryId === activeCategory;
    if (!matchesCategory) return false;
    if (!trimmedQuery) return true;
    return (
      m.name.toLowerCase().includes(trimmedQuery) ||
      (m.categoryName || "").toLowerCase().includes(trimmedQuery)
    );
  });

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
            <div className="bg-white p-4 w-[310px] shadow-sm border border-neutral-300 font-mono text-xs leading-relaxed">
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

              <div className="flex justify-between text-[10px] font-bold text-neutral-500 border-b border-dashed border-neutral-300 pb-1 mb-1.5">
                <span>QTY × ITEM</span>
                <span>PRICE</span>
              </div>

              <div className="space-y-1.5 border-b border-dashed border-neutral-400 pb-2 mb-2">
                {placedKOT.items.map((it, i) => (
                  <div key={i} className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <div>
                        <b>{it.quantity} ×</b> {it.name}
                      </div>
                      <div className="text-[10px] text-neutral-500">
                        @ {formatPaiseToINR(it.unitPricePaise)}
                      </div>
                    </div>
                    <span className="font-semibold whitespace-nowrap">
                      {formatPaiseToINR(it.lineTotalPaise)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-0.5 border-b border-dashed border-neutral-400 pb-2 mb-2 text-[11px]">
                <div className="flex justify-between text-neutral-600">
                  <span>Subtotal</span>
                  <span>{formatPaiseToINR(placedKOT.subtotalPaise)}</span>
                </div>
                <div className="flex justify-between text-neutral-600">
                  <span>GST (5%)</span>
                  <span>{formatPaiseToINR(placedKOT.gstPaise)}</span>
                </div>
                <div className="flex justify-between font-bold text-xs text-neutral-900 pt-0.5">
                  <span>TOTAL</span>
                  <span>{formatPaiseToINR(placedKOT.totalPaise)}</span>
                </div>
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
            {/* Search Bar */}
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6b7468]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search dish or category (e.g. chicken, hilsa, roti, mocktail)..."
                className="w-full pl-9 pr-8 py-2 text-xs bg-white border border-[#e1d8c6] rounded-xl focus:outline-hidden focus:ring-2 focus:ring-[#14307a]/25 focus:border-[#14307a] text-[#1b2a22]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear menu search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6b7468] hover:text-[#1b2a22] p-0.5 rounded cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>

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
              {filteredItems.length === 0 && (
                <div className="col-span-2 sm:col-span-3 py-8 text-center text-xs text-[#6b7468] bg-[#f3ece0]/30 rounded-xl border border-dashed border-[#e1d8c6]">
                  <div>No menu items match{trimmedQuery ? ` "${searchQuery.trim()}"` : ""}.</div>
                  {activeCategory !== "all" && trimmedQuery && (
                    <button
                      type="button"
                      onClick={() => setActiveCategory("all")}
                      className="mt-2 px-3 py-1 rounded-lg bg-[#14307a] text-white font-semibold text-[11px] cursor-pointer"
                    >
                      Search in All Items
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Cart & Billing Target Panel */}
          <div className="bg-[#f3ece0]/40 p-3.5 rounded-xl border border-[#e1d8c6] flex flex-col justify-between space-y-3">
            <div>
              {/* Target Type Switcher: Table (Dine-in) | Room | Takeaway */}
              <div className="mb-3 space-y-2">
                <label className="text-xs font-semibold text-[#6b7468] block">
                  Order Target:
                </label>
                <div className="grid grid-cols-3 gap-1 bg-white p-1 rounded-lg border border-[#e1d8c6] text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setTargetMode("dine_in")}
                    className={`py-1.5 rounded-md cursor-pointer ${targetMode === "dine_in" ? "bg-[#14307a] text-white" : "text-[#6b7468]"}`}
                  >
                    Table
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetMode("room")}
                    className={`py-1.5 rounded-md cursor-pointer ${targetMode === "room" ? "bg-[#14307a] text-white" : "text-[#6b7468]"}`}
                  >
                    Room
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetMode("takeaway")}
                    className={`py-1.5 rounded-md cursor-pointer ${targetMode === "takeaway" ? "bg-[#14307a] text-white" : "text-[#6b7468]"}`}
                  >
                    Takeaway
                  </button>
                </div>

                {targetMode === "dine_in" && (
                  <select
                    value={selectedTableNumber}
                    onChange={(e) => setSelectedTableNumber(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#e1d8c6] rounded-lg font-semibold"
                  >
                    {tablesList.map(t => (
                      <option key={t.id} value={t.tableNumber}>
                        {formatTableLabel(t.tableNumber)} ({t.status === "busy" ? "Occupied" : t.status})
                      </option>
                    ))}
                  </select>
                )}

                {targetMode === "room" && (
                  <select
                    value={selectedRoomNumber}
                    onChange={(e) => setSelectedRoomNumber(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#e1d8c6] rounded-lg font-semibold"
                  >
                    {occupiedRooms.length === 0 && <option value="">No occupied rooms</option>}
                    {occupiedRooms.map(r => (
                      <option key={r.id} value={r.roomNumber}>
                        Room {r.roomNumber} ({r.currentStay?.guestName || "Occupied"})
                      </option>
                    ))}
                  </select>
                )}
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
                  <span>GST (By Item Tax Treatment):</span>
                  <span className="font-mono">{formatPaiseToINR(gstPaise)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm text-[#14307a] border-t border-neutral-200 pt-1">
                  <span>Total Payable:</span>
                  <span className="font-mono text-[#1f7a4d]">{formatPaiseToINR(totalPayablePaise)}</span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-1.5 pt-1">
                {targetMode === "dine_in" && (
                  <>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={loading || cartEntries.length === 0 || !selectedTableNumber}
                      onClick={() => handlePlaceOrder("pending")}
                      className="w-full min-h-[44px]"
                    >
                      Place Table Order (Occupy &amp; Send to Kitchen)
                    </Button>
                    <p className="text-[10px] text-[#6b7468] text-center">
                      Table will be marked Occupied. Set Cash / UPI / Card / Room Charge when requesting the bill.
                    </p>
                  </>
                )}

                {targetMode === "room" && (
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={loading || cartEntries.length === 0 || !selectedRoomNumber}
                    onClick={() => handlePlaceOrder("room_bill")}
                    className="w-full min-h-[44px]"
                  >
                    Charge to Room Bill (Add to Folio)
                  </Button>
                )}

                {targetMode === "takeaway" && (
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
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
};
