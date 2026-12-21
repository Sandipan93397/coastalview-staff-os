import React, { useState, useEffect, useCallback } from "react";
import { OrderDTO, formatPaiseToINR } from "@coastal-view/shared";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import { startVisibilityPoll } from "../utils/visibilityPoll";
import {
  UtensilsCrossed,
  Package,
  Phone,
  CheckCircle,
  AlertTriangle,
  ShieldCheck,
  RotateCcw,
  PhoneCall,
  Search
} from "lucide-react";

interface BoardState {
  new: OrderDTO[];
  on_hold: OrderDTO[];
  in_progress: OrderDTO[];
  done: OrderDTO[];
  cancelled: OrderDTO[];
}

export const GuestOrdersPage: React.FC = () => {
  const [board, setBoard] = useState<BoardState>({
    new: [],
    on_hold: [],
    in_progress: [],
    done: [],
    cancelled: []
  });
  const [counts, setCounts] = useState<{ new: number; on_hold: number }>({ new: 0, on_hold: 0 });
  const [, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(Date.now());
  const [submittingIds, setSubmittingIds] = useState<Record<string, boolean>>({});

  // Search / filter
  const [searchFilter, setSearchFilter] = useState("");

  // Hold Modal
  const [holdModalOrder, setHoldModalOrder] = useState<OrderDTO | null>(null);
  const [holdReasonType, setHoldReasonType] = useState<string>("Kitchen busy");
  const [holdCustomReason, setHoldCustomReason] = useState<string>("");
  const [holdRemindMinutes, setHoldRemindMinutes] = useState<number>(10);
  const [holdSubmitting, setHoldSubmitting] = useState(false);

  // Cancel Modal
  const [cancelModalOrder, setCancelModalOrder] = useState<OrderDTO | null>(null);
  const [cancelReason, setCancelReason] = useState<string>("");
  const [cancelTellGuest, setCancelTellGuest] = useState<string>("");
  const [cancelSubmitting, setCancelSubmitting] = useState(false);


  // Call Room Notice
  const [callRoomInfo, setCallRoomInfo] = useState<{ roomNumber: string; realGuestName?: string } | null>(null);

  // Tick timer for waiting times
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 10000);
    return () => clearInterval(timer);
  }, []);

  // Fetch Board
  const fetchBoard = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/orders/guest-orders");
      if (res.ok) {
        const data = await res.json();
        setBoard(
          data.board || {
            new: data.new || [],
            on_hold: data.on_hold || [],
            in_progress: data.in_progress || [],
            done: data.done || [],
            cancelled: data.cancelled || []
          }
        );
        setCounts(
          data.counts || {
            new: Number(data.summary?.newCount ?? (data.new || []).length ?? 0),
            on_hold: Number(data.summary?.heldCount ?? (data.on_hold || []).length ?? 0)
          }
        );
      }
    } catch (err) {
      console.warn("Failed to fetch guest orders board:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return startVisibilityPoll(fetchBoard, 4000);
  }, [fetchBoard]);

  // Handle Confirm Order (Atomic Claim)
  const handleConfirm = async (order: OrderDTO) => {
    if (submittingIds[order.id]) return;
    setSubmittingIds(prev => ({ ...prev, [order.id]: true }));
    setActionError(null);
    setConflictNotice(null);
    try {
      const res = await fetch(`/api/v1/orders/${order.id}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json().catch(() => ({}));
      const handler = data.alreadyHandledBy || data.handledBy;
      if (!res.ok) {
        if (res.status === 409 || handler) {
          setConflictNotice(data.error || `Order already handled by ${handler || "another staff member"}.`);
        } else {
          setActionError(data.error || "Could not confirm order.");
        }
        await fetchBoard();
        return;
      }
      await fetchBoard();
    } catch {
      setActionError("Network error while confirming order.");
    } finally {
      setSubmittingIds(prev => ({ ...prev, [order.id]: false }));
    }
  };

  // Handle Record Phone Confirmation
  const handleRecordCall = async (orderId: string) => {
    if (submittingIds[orderId]) return;
    setSubmittingIds(prev => ({ ...prev, [orderId]: true }));
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/orders/${orderId}/confirm-call`, {
        method: "POST"
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error || "Could not record phone confirmation.");
        return;
      }
      await fetchBoard();
    } catch {
      setActionError("Network error while recording phone confirmation.");
    } finally {
      setSubmittingIds(prev => ({ ...prev, [orderId]: false }));
    }
  };

  // Handle Hold Submit
  const handleHoldSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holdModalOrder || holdSubmitting) return;
    setHoldSubmitting(true);
    setActionError(null);
    try {
      const reason = holdReasonType === "Other" ? holdCustomReason.trim() : holdReasonType;
      const res = await fetch(`/api/v1/orders/${holdModalOrder.id}/hold`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: reason || "Kitchen busy",
          remindMinutes: holdRemindMinutes || 10,
          remindInMinutes: holdRemindMinutes || 10,
          tellGuest: reason
        })
      });
      const data = await res.json().catch(() => ({}));
      const handler = data.alreadyHandledBy || data.handledBy;
      setHoldSubmitting(false);
      if (!res.ok) {
        if (res.status === 409 || handler) {
          setConflictNotice(data.error || `Order already handled by ${handler}.`);
        } else {
          setActionError(data.error || "Could not put order on hold.");
        }
        setHoldModalOrder(null);
        await fetchBoard();
        return;
      }
      setHoldModalOrder(null);
      await fetchBoard();
    } catch {
      setHoldSubmitting(false);
      setActionError("Network error while holding order.");
    }
  };

  // Handle Cancel Submit
  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModalOrder) return;
    setCancelSubmitting(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/orders/${cancelModalOrder.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: cancelReason.trim() || "Item unavailable",
          tellGuest: cancelTellGuest.trim() || cancelReason.trim() || "Order cancelled by hotel staff."
        })
      });
      const data = await res.json().catch(() => ({}));
      const handler = data.alreadyHandledBy || data.handledBy;
      setCancelSubmitting(false);
      if (!res.ok) {
        if (res.status === 409 || handler) {
          setConflictNotice(data.error || `Order already handled by ${handler}.`);
        } else {
          setActionError(data.error || "Could not cancel order.");
        }
        setCancelModalOrder(null);
        await fetchBoard();
        return;
      }
      setCancelModalOrder(null);
      setCancelReason("");
      setCancelTellGuest("");
      await fetchBoard();
    } catch {
      setCancelSubmitting(false);
      setActionError("Network error while cancelling order.");
    }
  };

  // Calculate Waiting Time Style
  const getWaitTimeMeta = (createdAt: string) => {
    const elapsedMinutes = Math.floor((nowTick - new Date(createdAt).getTime()) / 60000);
    if (elapsedMinutes >= 10) {
      return { text: `${elapsedMinutes}m ago`, color: "bg-red-100 text-red-800 border-red-300 font-black animate-pulse" };
    }
    if (elapsedMinutes >= 5) {
      return { text: `${elapsedMinutes}m ago`, color: "bg-amber-100 text-amber-900 border-amber-300 font-bold" };
    }
    return { text: `${Math.max(1, elapsedMinutes)}m ago`, color: "bg-neutral-100 text-neutral-700 border-neutral-200" };
  };

  // Filter cards by search
  const filterList = (list: OrderDTO[]) => {
    if (!searchFilter.trim()) return list;
    const q = searchFilter.toLowerCase();
    return list.filter(
      o =>
        (o.roomNumber && o.roomNumber.toLowerCase().includes(q)) ||
        (o.typedName && o.typedName.toLowerCase().includes(q)) ||
        (o.guestName && o.guestName.toLowerCase().includes(q)) ||
        (o.orderNumber && o.orderNumber.toLowerCase().includes(q)) ||
        (o.items && o.items.some(i => i.name.toLowerCase().includes(q)))
    );
  };

  // Render a Single Kanban Card
  const renderCard = (order: OrderDTO) => {
    const wait = getWaitTimeMeta(order.createdAt);
    const isMismatch = (order as any).verificationStatus === "mismatch" || (order as any).verification_status === "mismatch";
    const isCallConfirmed = Boolean((order as any).callConfirmedBy || (order as any).call_confirmed_by);
    const isHighValue = Boolean(order.highValueFlag || (order as any).high_value_flag);
    const orderType = (order as any).type || "food";

    return (
      <div
        key={order.id}
        data-testid={`guest-order-card-${order.id}`}
        className="bg-white rounded-2xl border border-[#e1d8c6] p-4 shadow-sm space-y-3 transition-all hover:shadow-md"
      >
        {/* Header: Room Number + Type + Wait Time */}
        <div className="flex justify-between items-start gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-black bg-[#14307a] text-white px-2.5 py-0.5 rounded-lg shadow-2xs">
              Room {order.roomNumber}
            </span>
            <span
              className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full flex items-center gap-1 ${
                orderType === "room_items" ? "bg-teal-50 text-teal-800 border border-teal-200" : "bg-orange-50 text-orange-800 border border-orange-200"
              }`}
            >
              {orderType === "room_items" ? <Package size={11} /> : <UtensilsCrossed size={11} />}
              <span>{orderType === "room_items" ? "Room Items" : "Food"}</span>
            </span>
          </div>

          <span className={`text-[11px] px-2 py-0.5 rounded-md border ${wait.color}`}>
            {wait.text}
          </span>
        </div>

        {/* Guest Name & Verification Status (Staff Only) */}
        <div className="bg-[#f8f6f2] p-2.5 rounded-xl border border-[#e1d8c6]/70 text-xs space-y-1">
          <div className="flex justify-between items-center">
            <span className="text-neutral-500 text-[11px]">Typed by guest:</span>
            <b className="text-neutral-900">{order.typedName || order.guestName || "Guest"}</b>
          </div>

          <div className="flex justify-between items-center">
            <span className="text-neutral-500 text-[11px]">Verification:</span>
            {isMismatch ? (
              <span className="text-[10px] font-black uppercase bg-red-100 text-red-800 border border-red-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                <AlertTriangle size={11} /> NAME MISMATCH
              </span>
            ) : (
              <span className="text-[10px] font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                <ShieldCheck size={11} /> VERIFIED
              </span>
            )}
          </div>

          {/* Real Lead Guest Name (Staff Only) */}
          {(order as any).realLeadGuestName && (
            <div className="flex justify-between items-center text-[11px] border-t border-black/5 pt-1">
              <span className="text-neutral-500">In-house lead guest:</span>
              <b className="text-[#14307a]">{(order as any).realLeadGuestName}</b>
            </div>
          )}

          {/* Phone confirmation badge */}
          {isCallConfirmed && (
            <div className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md flex items-center gap-1 border border-emerald-200">
              <PhoneCall size={10} /> Confirmed by Phone ({(order as any).callConfirmedBy || "Staff"})
            </div>
          )}
        </div>

        {/* Items List */}
        <div className="space-y-1 text-xs">
          {order.items.map((it, idx) => (
            <div key={idx} className="flex justify-between items-center text-neutral-800">
              <span>{it.quantity} × {it.name}</span>
              <span className="font-semibold text-neutral-900">
                {it.totalPaise ? formatPaiseToINR(it.totalPaise) : "Free"}
              </span>
            </div>
          ))}
          {(order as any).notes && (
            <p className="text-[11px] bg-amber-50 text-amber-900 p-2 rounded-lg border border-amber-200 italic">
              Note: "{(order as any).notes}"
            </p>
          )}
        </div>

        {/* Total & Payment Choice */}
        <div className="flex justify-between items-center border-t border-[#e1d8c6] pt-2 text-xs">
          <div>
            <span className="text-[11px] text-neutral-500 block">Payment:</span>
            <b className="text-[#14307a]">
              {order.paymentChoice === "pay_now" ? "Paid Online (TEST)" : "Add to Room Bill"}
            </b>
          </div>
          <div className="text-right">
            <span className="text-[11px] text-neutral-500 block">Total:</span>
            <b className="text-sm font-black text-neutral-900">{formatPaiseToINR(order.totalPaise)}</b>
          </div>
        </div>

        {/* Assigned Staff or Hold Reason if in progress or on hold */}
        {(order as any).holdReason && order.status === "on_hold" && (
          <div className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded-lg border border-amber-200">
            <b>Hold reason:</b> {(order as any).holdReason}
          </div>
        )}
        {(order as any).assignedWaiterName && (
          <div className="text-[11px] text-indigo-800 bg-indigo-50 p-1.5 rounded-lg border border-indigo-200 font-semibold">
            Waiter: {(order as any).assignedWaiterName}
          </div>
        )}

        {/* Action Buttons for New & On Hold Cards */}
        {["new", "pending_approval", "on_hold"].includes(order.status) && (
          <div className="space-y-2 pt-1 border-t border-[#e1d8c6]">
            {/* Call Room & Phone Confirm Actions for Mismatch or High-Value */}
            {(isMismatch || isHighValue) && !isCallConfirmed && (
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  variant="muted"
                  onClick={() => setCallRoomInfo({ roomNumber: order.roomNumber || "", realGuestName: (order as any).realLeadGuestName || "" })}
                  className="flex-1 py-1.5 text-xs font-bold flex items-center justify-center gap-1"
                >
                  <Phone size={12} />
                  <span>Call Room</span>
                </Button>
                <Button
                  size="sm"
                  variant="muted"
                  data-testid={`confirm-call-btn-${order.id}`}
                  disabled={Boolean(submittingIds[order.id])}
                  onClick={() => handleRecordCall(order.id)}
                  className="flex-1 py-1.5 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 flex items-center justify-center gap-1"
                >
                  <CheckCircle size={12} />
                  <span>Confirmed by Phone</span>
                </Button>
              </div>
            )}

            {/* Three Big Buttons: CONFIRM, HOLD, CANCEL */}
            <div className="grid grid-cols-3 gap-1.5">
              <Button
                variant="primary"
                size="sm"
                data-testid={`confirm-btn-${order.id}`}
                disabled={Boolean(submittingIds[order.id])}
                onClick={() => handleConfirm(order)}
                className="py-2 text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs"
              >
                {submittingIds[order.id] ? "SAVING..." : "CONFIRM"}
              </Button>

              <Button
                size="sm"
                variant="muted"
                data-testid={`hold-btn-${order.id}`}
                onClick={() => {
                  setHoldModalOrder(order);
                  setHoldReasonType("Kitchen busy");
                  setHoldCustomReason("");
                  setHoldRemindMinutes(10);
                }}
                className="py-2 text-xs font-bold bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300"
              >
                HOLD
              </Button>

              <Button
                size="sm"
                variant="muted"
                data-testid={`cancel-btn-${order.id}`}
                onClick={() => {
                  setCancelModalOrder(order);
                  setCancelReason("");
                  setCancelTellGuest("");
                }}
                className="py-2 text-xs font-bold bg-red-100 hover:bg-red-200 text-red-900 border border-red-300"
              >
                CANCEL
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Banner & Title */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-[#e1d8c6] shadow-sm">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-black text-[#14307a]">Guest Orders</h1>
            <div className="flex items-center gap-1.5">
              <span className="bg-red-500 text-white text-xs font-black px-2.5 py-0.5 rounded-full animate-pulse">
                {counts.new} New
              </span>
              {counts.on_hold > 0 && (
                <span className="bg-amber-500 text-white text-xs font-black px-2.5 py-0.5 rounded-full">
                  {counts.on_hold} Held
                </span>
              )}
            </div>
          </div>
          <p className="text-xs text-neutral-500 mt-1">
            Review, verify, and approve in-room dining and room item requests from in-house guests. First action wins.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Search Bar */}
          <div className="relative">
            <Search size={14} className="absolute left-3 top-2.5 text-neutral-400" />
            <input
              type="text"
              placeholder="Filter room or item..."
              value={searchFilter}
              onChange={e => setSearchFilter(e.target.value)}
              className="pl-8 pr-3 py-1.5 text-xs bg-[#f3ece0]/50 border border-[#e1d8c6] rounded-xl focus:bg-white focus:outline-hidden"
            />
          </div>

          <Button size="sm" variant="muted" onClick={fetchBoard} className="text-xs font-bold flex items-center gap-1">
            <RotateCcw size={13} /> Refresh
          </Button>
        </div>
      </div>

      {/* Conflict / Handled Notice Banner */}
      {conflictNotice && (
        <div className="bg-blue-50 border border-blue-300 text-blue-900 p-3 rounded-xl text-xs font-bold flex items-center justify-between shadow-xs">
          <span>ℹ️ {conflictNotice}</span>
          <button onClick={() => setConflictNotice(null)} className="font-black text-blue-700 hover:text-blue-950 px-2 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* Error Banner */}
      {actionError && (
        <div className="bg-red-50 border border-red-300 text-red-900 p-3 rounded-xl text-xs font-bold flex items-center justify-between shadow-xs">
          <span>⚠️ {actionError}</span>
          <button onClick={() => setActionError(null)} className="font-black text-red-700 hover:text-red-950 px-2 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* KANBAN BOARD COLUMNS */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4 items-start">
        {/* COLUMN 1: NEW */}
        <div className="space-y-3 bg-[#f8f6f2] p-3 rounded-2xl border border-[#e1d8c6]/80 min-h-[500px]">
          <div className="flex justify-between items-center px-1">
            <b className="text-xs font-black text-red-700 uppercase tracking-wider flex items-center gap-1.5">
              <span>NEW</span>
              <span className="bg-red-500 text-white text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                {board.new.length}
              </span>
            </b>
          </div>
          <div className="space-y-3">
            {filterList(board.new).map(renderCard)}
            {board.new.length === 0 && (
              <p className="text-xs text-neutral-400 text-center py-12">No new orders waiting.</p>
            )}
          </div>
        </div>

        {/* COLUMN 2: ON HOLD */}
        <div className="space-y-3 bg-[#f8f6f2] p-3 rounded-2xl border border-[#e1d8c6]/80 min-h-[500px]">
          <div className="flex justify-between items-center px-1">
            <b className="text-xs font-black text-amber-800 uppercase tracking-wider flex items-center gap-1.5">
              <span>ON HOLD</span>
              <span className="bg-amber-500 text-white text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                {board.on_hold.length}
              </span>
            </b>
          </div>
          <div className="space-y-3">
            {filterList(board.on_hold).map(renderCard)}
            {board.on_hold.length === 0 && (
              <p className="text-xs text-neutral-400 text-center py-12">No orders on hold.</p>
            )}
          </div>
        </div>

        {/* COLUMN 3: IN PROGRESS */}
        <div className="space-y-3 bg-[#f8f6f2] p-3 rounded-2xl border border-[#e1d8c6]/80 min-h-[500px]">
          <div className="flex justify-between items-center px-1">
            <b className="text-xs font-black text-indigo-800 uppercase tracking-wider flex items-center gap-1.5">
              <span>IN PROGRESS</span>
              <span className="bg-indigo-600 text-white text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                {board.in_progress.length}
              </span>
            </b>
          </div>
          <div className="space-y-3">
            {filterList(board.in_progress).map(renderCard)}
            {board.in_progress.length === 0 && (
              <p className="text-xs text-neutral-400 text-center py-12">No orders in progress.</p>
            )}
          </div>
        </div>

        {/* COLUMN 4: DONE */}
        <div className="space-y-3 bg-[#f8f6f2] p-3 rounded-2xl border border-[#e1d8c6]/80 min-h-[500px]">
          <div className="flex justify-between items-center px-1">
            <b className="text-xs font-black text-emerald-800 uppercase tracking-wider flex items-center gap-1.5">
              <span>DONE</span>
              <span className="bg-emerald-600 text-white text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                {board.done.length}
              </span>
            </b>
          </div>
          <div className="space-y-3">
            {filterList(board.done).slice(0, 10).map(renderCard)}
            {board.done.length === 0 && (
              <p className="text-xs text-neutral-400 text-center py-12">No completed orders yet.</p>
            )}
          </div>
        </div>

        {/* COLUMN 5: CANCELLED */}
        <div className="space-y-3 bg-[#f8f6f2] p-3 rounded-2xl border border-[#e1d8c6]/80 min-h-[500px]">
          <div className="flex justify-between items-center px-1">
            <b className="text-xs font-black text-neutral-600 uppercase tracking-wider flex items-center gap-1.5">
              <span>CANCELLED</span>
              <span className="bg-neutral-500 text-white text-[10px] px-1.5 py-0.2 rounded-full font-bold">
                {board.cancelled.length}
              </span>
            </b>
          </div>
          <div className="space-y-3">
            {filterList(board.cancelled).slice(0, 10).map(renderCard)}
            {board.cancelled.length === 0 && (
              <p className="text-xs text-neutral-400 text-center py-12">No cancelled orders.</p>
            )}
          </div>
        </div>
      </div>

      {/* MODAL 1: HOLD ORDER MODAL */}
      <Dialog
        isOpen={Boolean(holdModalOrder)}
        onClose={() => setHoldModalOrder(null)}
        title={`Hold Order for Room ${holdModalOrder?.roomNumber || ""}`}
        maxWidth="md"
      >
        <form onSubmit={handleHoldSubmit} className="space-y-4">
          <p className="text-xs text-neutral-600">
            Putting an order on hold silences active alarms and informs the guest. A reminder alarm will ring after the set duration.
          </p>

          <div>
            <label className="text-xs font-bold text-[#14307a] block mb-1">Reason for Hold</label>
            <select
              value={holdReasonType}
              onChange={e => setHoldReasonType(e.target.value)}
              className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-3 py-2 text-xs font-semibold focus:bg-white"
            >
              <option value="Calling the room">Calling the room</option>
              <option value="Kitchen busy">Kitchen busy</option>
              <option value="Item out of stock">Item out of stock</option>
              <option value="Kitchen closed">Kitchen closed</option>
              <option value="Other">Other reason...</option>
            </select>
          </div>

          {holdReasonType === "Other" && (
            <div>
              <label className="text-xs font-bold text-[#14307a] block mb-1">Custom Reason</label>
              <input
                type="text"
                placeholder="Explain why this order is on hold..."
                value={holdCustomReason}
                onChange={e => setHoldCustomReason(e.target.value)}
                required
                className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-3 py-2 text-xs focus:bg-white"
              />
            </div>
          )}

          <div>
            <label className="text-xs font-bold text-[#14307a] block mb-1">Remind Me In</label>
            <div className="flex gap-2">
              {[5, 10, 15, 20].map(mins => (
                <button
                  type="button"
                  key={mins}
                  onClick={() => setHoldRemindMinutes(mins)}
                  className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                    holdRemindMinutes === mins
                      ? "bg-[#14307a] text-white border-[#14307a]"
                      : "bg-white text-neutral-700 border-[#e1d8c6]"
                  }`}
                >
                  {mins} mins
                </button>
              ))}
            </div>
          </div>

          <Button
            variant="primary"
            type="submit"
            disabled={holdSubmitting}
            className="w-full py-2.5 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-md"
          >
            {holdSubmitting ? "Holding..." : "Confirm Hold & Silence Alarms"}
          </Button>
        </form>
      </Dialog>

      {/* MODAL 2: CANCEL ORDER MODAL */}
      <Dialog
        isOpen={Boolean(cancelModalOrder)}
        onClose={() => setCancelModalOrder(null)}
        title={`Cancel Order for Room ${cancelModalOrder?.roomNumber || ""}`}
        maxWidth="md"
      >
        <form onSubmit={handleCancelSubmit} className="space-y-4">
          <p className="text-xs text-neutral-600">
            Cancelling will cancel any pending alarms, flag any online payment for refund, and notify the guest on their tracker.
          </p>

          <div>
            <label className="text-xs font-bold text-[#14307a] block mb-1">Internal Reason (Audit Log)</label>
            <input
              type="text"
              placeholder="e.g. Guest did not answer room phone confirmation"
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              required
              className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-3 py-2 text-xs focus:bg-white"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-[#14307a] block mb-1">Message Shown to Guest</label>
            <textarea
              rows={2}
              placeholder="e.g. We were unable to reach you by phone to confirm this order. Please call reception."
              value={cancelTellGuest}
              onChange={e => setCancelTellGuest(e.target.value)}
              required
              className="w-full bg-[#f3ece0]/40 border border-[#e1d8c6] rounded-xl px-3 py-2 text-xs focus:bg-white"
            />
          </div>

          <Button
            variant="primary"
            type="submit"
            disabled={cancelSubmitting}
            className="w-full py-2.5 text-xs font-bold bg-red-600 hover:bg-red-700 text-white shadow-md"
          >
            {cancelSubmitting ? "Cancelling..." : "Cancel Order & Notify Guest"}
          </Button>
        </form>
      </Dialog>

      {/* MODAL 3: CALL ROOM EXTENSION POPUP */}
      <Dialog
        isOpen={Boolean(callRoomInfo)}
        onClose={() => setCallRoomInfo(null)}
        title={`Call Room ${callRoomInfo?.roomNumber || ""}`}
        maxWidth="sm"
      >
        <div className="space-y-4 text-center">
          <PhoneCall size={36} className="mx-auto text-[#14307a]" />
          <div>
            <h3 className="text-base font-bold text-[#14307a]">Room Extension: {callRoomInfo?.roomNumber}</h3>
            {callRoomInfo?.realGuestName && (
              <p className="text-xs text-neutral-600 mt-1">Lead Guest on File: <b>{callRoomInfo.realGuestName}</b></p>
            )}
          </div>
          <p className="text-xs text-neutral-500">
            Please dial extension <b>{callRoomInfo?.roomNumber}</b> on the reception intercom to verify the guest's identity before confirming the room bill.
          </p>
          <Button
            variant="primary"
            onClick={() => setCallRoomInfo(null)}
            className="w-full py-2 text-xs font-bold"
          >
            Done
          </Button>
        </div>
      </Dialog>
    </div>
  );
};
