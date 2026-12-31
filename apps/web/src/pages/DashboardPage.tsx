import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useSearch } from "../context/SearchContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Badge, BadgeStatus } from "../components/ui/Badge";
import { StatTile, ColourTile } from "../components/ui/Tiles";
import { Dialog } from "../components/ui/Dialog";
import { POSModal } from "../components/ui/POSModal";
import { startVisibilityPoll } from "../utils/visibilityPoll";
import { CheckOutModal } from "../components/ui/CheckOutModal";
import { FinalInvoiceModal } from "../components/ui/FinalInvoiceModal";
import { ExtendOrMoveModal } from "../components/ui/ExtendOrMoveModal";
import { RoomDTO, RoomStatus, OrderDTO, formatPaiseToINR, InvoiceDTO } from "@coastal-view/shared";
import { dispatchClickToWhatsApp } from "../lib/whatsapp";

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const { searchQuery } = useSearch();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState<RoomDTO[]>([]);
  const [loadingRooms, setLoadingRooms] = useState<boolean>(true);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [isSeedingRooms, setIsSeedingRooms] = useState<boolean>(false);
  const [filter, setFilter] = useState<string>("all");
  const [selectedRoom, setSelectedRoom] = useState<RoomDTO | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [quickSelectNumber, setQuickSelectNumber] = useState<string>("101");
  const [manualRateInput, setManualRateInput] = useState<string>("");
  const [savingRate, setSavingRate] = useState(false);

  // POS Modal State
  const [posModalOpen, setPosModalOpen] = useState(false);
  const [posTargetRoom, setPosTargetRoom] = useState<string | undefined>(undefined);

  // Stage 6 Check-Out & Final Invoice Modal State
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [checkoutRoomNumber, setCheckoutRoomNumber] = useState<string>("101");
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [settledInvoice, setSettledInvoice] = useState<InvoiceDTO | null>(null);
  const [extendModalRoom, setExtendModalRoom] = useState<RoomDTO | null>(null);
  const [extendInitialTab, setExtendInitialTab] = useState<"extend" | "move">("extend");

  // Stage 8 Reservations Modal State & Website Bookings
  const [reservationsModalOpen, setReservationsModalOpen] = useState(false);
  const [reservationsList, setReservationsList] = useState<any[]>([]);
  const [onlineNewCount, setOnlineNewCount] = useState<number>(0);

  // KDS & Waiter tickets
  const [kitchenOrders, setKitchenOrders] = useState<OrderDTO[]>([]);
  const [waiterOrders, setWaiterOrders] = useState<OrderDTO[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<OrderDTO[]>([]);
  const [unverifiedRequests, setUnverifiedRequests] = useState<any[]>([]);
  const [pausedRooms, setPausedRooms] = useState<any[]>([]);
  const [nowTick, setNowTick] = useState<number>(Date.now());
  const [callRoomOrderId, setCallRoomOrderId] = useState<string | null>(null);
  const [rejectModalOrder, setRejectModalOrder] = useState<OrderDTO | null>(null);
  const [rejectReason, setRejectReason] = useState<string>("");
  const [editModalOrder, setEditModalOrder] = useState<OrderDTO | null>(null);
  const [editItems, setEditItems] = useState<{ menuItemId: string; name: string; quantity: number }[]>([]);
  const [editNotes, setEditNotes] = useState<string>("");
  const [approvalActionError, setApprovalActionError] = useState<string | null>(null);
  const [guestOrderCounts, setGuestOrderCounts] = useState<{ new: number; on_hold: number }>({ new: 0, on_hold: 0 });

  // Housekeeping Calling (One-Time Alarm) State
  const [hkCallRoom, setHkCallRoom] = useState<string>("101");
  const [hkCallReason, setHkCallReason] = useState<string>("Room Cleaning");
  const [hkCallNote, setHkCallNote] = useState<string>("");
  const [hkCallSending, setHkCallSending] = useState<boolean>(false);
  const [hkCallFeedback, setHkCallFeedback] = useState<string | null>(null);

  const [summary, setSummary] = useState<{
    totalRooms: number;
    occupiedCount: number;
    occupancyPercent: number;
    pendingCheckins: number;
    pendingDepartures: number;
    revenueTodayPaise: number;
    totalBookedTodayPaise?: number;
    unsettledTodayPaise?: number;
  }>({
    totalRooms: 16,
    occupiedCount: 0,
    occupancyPercent: 0,
    pendingCheckins: 0,
    pendingDepartures: 0,
    revenueTodayPaise: 0
  });

  const loadPendingApprovals = async () => {
    try {
      const [paRes, uvRes, prRes, goRes] = await Promise.all([
        fetch("/api/v1/orders/pending-approvals"),
        fetch("/api/v1/orders/unverified-requests"),
        fetch("/api/v1/guest/admin/paused-rooms"),
        fetch("/api/v1/orders/guest-orders")
      ]);
      if (paRes.ok) {
        const data = await paRes.json();
        setPendingApprovals(data.pendingOrders || []);
      }
      if (uvRes.ok) {
        const uvData = await uvRes.json();
        setUnverifiedRequests(uvData.requests || []);
      }
      if (prRes.ok) {
        const prData = await prRes.json();
        setPausedRooms(prData.pausedRooms || []);
      }
      if (goRes.ok) {
        const goData = await goRes.json();
        setGuestOrderCounts(
          goData.counts || {
            new: Number(goData.summary?.newCount ?? (goData.new || []).length ?? 0),
            on_hold: Number(goData.summary?.heldCount ?? (goData.on_hold || []).length ?? 0)
          }
        );
      }
    } catch {}
  };

  const handleApproveOrder = async (orderId: string) => {
    setApprovalActionError(null);
    try {
      const res = await fetch(`/api/v1/orders/${orderId}/approve`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" }
      });
      if (res.ok) {
        loadPendingApprovals();
        loadData();
      } else {
        const err = await res.json().catch(() => ({}));
        setApprovalActionError(err.error || "Could not approve order.");
      }
    } catch {}
  };

  const handleConfirmPhoneCall = async (orderId: string) => {
    setApprovalActionError(null);
    try {
      const res = await fetch(`/api/v1/orders/${orderId}/confirm-call`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      if (res.ok) {
        loadPendingApprovals();
      } else {
        const err = await res.json().catch(() => ({}));
        setApprovalActionError(err.error || "Could not record phone confirmation.");
      }
    } catch {}
  };

  const handleDeclineOrderSubmit = async () => {
    if (!rejectModalOrder || !rejectReason.trim()) return;
    try {
      const res = await fetch(`/api/v1/orders/${rejectModalOrder.id}/decline`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason.trim() })
      });
      if (res.ok) {
        setRejectModalOrder(null);
        setRejectReason("");
        loadPendingApprovals();
      }
    } catch {}
  };

  const handleSaveEditedOrder = async () => {
    if (!editModalOrder || editItems.length === 0) return;
    try {
      const res = await fetch(`/api/v1/orders/${editModalOrder.id}/edit`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: editItems.filter(i => i.quantity > 0).map(i => ({ menuItemId: i.menuItemId, quantity: i.quantity })),
          notes: editNotes
        })
      });
      if (res.ok) {
        setEditModalOrder(null);
        loadPendingApprovals();
      }
    } catch {}
  };

  const handleUnlockPausedRoom = async (roomNumber: string) => {
    try {
      const res = await fetch(`/api/v1/guest/admin/rooms/${encodeURIComponent(roomNumber)}/unlock`, {
        method: "POST"
      });
      if (res.ok) {
        loadPendingApprovals();
      }
    } catch {}
  };

  const handleDismissUnverifiedRequest = async (id: string) => {
    try {
      const res = await fetch(`/api/v1/orders/unverified-requests/${id}`, {
        method: "DELETE"
      });
      if (res.ok) {
        loadPendingApprovals();
      }
    } catch {}
  };

  const loadData = async () => {
    try {
      setLoadingRooms(true);
      setRoomsError(null);
      const [roomsRes, sumRes, resRes] = await Promise.all([
        fetch("/api/v1/rooms"),
        fetch("/api/v1/rooms/dashboard-summary"),
        fetch("/api/v1/reservations")
      ]);

      if (roomsRes.ok) {
        const data = await roomsRes.json();
        setRooms(data.rooms || []);
      } else {
        if (roomsRes.status === 401) {
          // Attempt automatic session recovery via demo-switch
          const recoverRes = await fetch("/api/v1/auth/demo-switch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ role: user?.role || "manager" })
          });
          if (recoverRes.ok) {
            const retryRes = await fetch("/api/v1/rooms");
            if (retryRes.ok) {
              const retryData = await retryRes.json();
              setRooms(retryData.rooms || []);
              setLoadingRooms(false);
              return;
            }
          }
          setRoomsError("Session expired or authentication failed (HTTP 401). Please reconnect.");
        } else {
          const errData = await roomsRes.json().catch(() => ({}));
          setRoomsError(errData.error || `Failed to load rooms (HTTP ${roomsRes.status})`);
        }
      }

      if (sumRes.ok) {
        const sumData = await sumRes.json();
        setSummary(sumData);
      }
      if (resRes?.ok) {
        const rData = await resRes.json();
        setReservationsList(rData.reservations || []);
      }

      if (["owner", "manager", "reception"].includes(user?.role || "")) {
        try {
          const obRes = await fetch("/api/v1/online-bookings/counts");
          if (obRes.ok) {
            const obData = await obRes.json();
            setOnlineNewCount(obData.newCount || 0);
          }
        } catch {}
      }
    } catch {
      setRoomsError("Network error: Unable to connect to Coastal View OS server.");
    } finally {
      setLoadingRooms(false);
    }
  };

  const handleSeedRooms = async () => {
    try {
      setIsSeedingRooms(true);
      const res = await fetch("/api/v1/rooms/seed", {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      if (res.ok) {
        await loadData();
      } else {
        alert("Failed to seed property rooms.");
      }
    } catch {
      alert("Network error while seeding rooms.");
    } finally {
      setIsSeedingRooms(false);
    }
  };

  const loadKitchenTickets = async () => {
    try {
      const res = await fetch("/api/v1/orders/kitchen-tickets");
      if (res.ok) {
        const data = await res.json();
        setKitchenOrders(data.orders || []);
      }
    } catch {
      // offline
    }
  };

  const loadWaiterTickets = async () => {
    try {
      const res = await fetch("/api/v1/orders/waiter-tickets");
      if (res.ok) {
        const data = await res.json();
        setWaiterOrders(data.orders || []);
      }
    } catch {
      // offline
    }
  };

  useEffect(() => {
    loadData();
    if (["manager", "owner", "reception"].includes(user?.role || "")) {
      const stopPoll = startVisibilityPoll(loadPendingApprovals, 5000);
      const tick = setInterval(() => {
        if (!document.hidden) setNowTick(Date.now());
      }, 1000);
      return () => {
        stopPoll();
        clearInterval(tick);
      };
    }
    if (user?.role === "cook") {
      return startVisibilityPoll(loadKitchenTickets, 5000);
    }
    if (user?.role === "waiter") {
      return startVisibilityPoll(loadWaiterTickets, 5000);
    }
  }, [user?.role]);

  const handleRoomClick = (room: RoomDTO) => {
    // PART 2: Clicking an AVAILABLE room on the dashboard opens this Guest Check-in screen with that room pre-selected once
    if (room.status === "available") {
      navigate("/checkin", {
        state: {
          preSelectedRoomId: room.id,
          preSelectedRoomNumber: room.roomNumber
        }
      });
      return;
    }

    // Occupied rooms stay locked; dirty, maintenance, and blocked rooms cannot be selected for check-in
    setSelectedRoom(room);
    setModalOpen(true);
    setStatusMessage("");
  };

  const handleUpdateStatus = async (roomId: string, newStatus: RoomStatus, reason?: string) => {
    try {
      const res = await fetch(`/api/v1/rooms/${roomId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus, reason: reason || "Manual dashboard update" })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMessage(data.error || "Failed to update status");
        return;
      }
      setModalOpen(false);
      loadData();
    } catch {
      setStatusMessage("Status update request failed.");
    }
  };

  const handleSaveRoomRate = async (roomId: string) => {
    if (!manualRateInput) return;
    try {
      setSavingRate(true);
      const res = await fetch(`/api/v1/rooms/${roomId}/rate`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rateRupees: Number(manualRateInput) })
      });
      if (res.ok) {
        setStatusMessage("Room tariff updated successfully!");
        loadData();
      } else {
        setStatusMessage("Failed to update room price.");
      }
    } catch {
      setStatusMessage("Failed to update room price.");
    } finally {
      setSavingRate(false);
    }
  };

  const handleUpdateOrderStatus = async (orderId: string, status: "preparing" | "ready" | "delivered" | "cancelled") => {
    try {
      const res = await fetch(`/api/v1/orders/${orderId}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status })
      });
      if (res.ok) {
        if (user?.role === "cook") loadKitchenTickets();
        if (user?.role === "waiter") loadWaiterTickets();
      }
    } catch {
      // ignore
    }
  };

  // Cook Kitchen Display Screen (KDS)
  if (user?.role === "cook") {
    const newOrders = kitchenOrders.filter(o => o.status === "placed");
    const preparingOrders = kitchenOrders.filter(o => o.status === "preparing");
    const readyOrders = kitchenOrders.filter(o => o.status === "ready");

    return (
      <div className="bg-[#10161a] text-white p-6 rounded-2xl min-h-[75vh]">
        <div className="flex justify-between items-center mb-6 flex-wrap gap-3">
          <div>
            <h2 className="text-xl font-bold flex items-center gap-2">
              <span>🍳 Kitchen Display System (KDS)</span>
            </h2>
            <p className="text-xs text-neutral-400">Live order punch stream · Auto-refreshes every 5s</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs bg-[#ff5a5f] px-3 py-1 rounded-full font-bold">
              {newOrders.length} New Orders
            </span>
            <Button size="sm" variant="muted" onClick={loadKitchenTickets}>
              🔄 Refresh
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* New Orders Column */}
          <div className="bg-[#1c252b] p-4 rounded-xl border-l-4 border-[#ff5a5f] flex flex-col">
            <div className="flex justify-between items-center mb-2">
              <span className="text-xs font-bold text-[#ff5a5f]">NEW ({newOrders.length})</span>
            </div>
            <div className="space-y-3 flex-1 overflow-y-auto max-h-[65vh]">
              {newOrders.map((order) => (
                <div key={order.id} className="bg-[#10161a] p-3.5 rounded-lg border border-neutral-800">
                  <div className="flex justify-between text-xs font-bold mb-1">
                    <span className="text-amber-400 font-mono">{order.orderNumber}</span>
                    <span className="bg-[#2a1c1c] text-[#ff7575] px-2 py-0.5 rounded">
                      {order.roomNumber ? `ROOM ${order.roomNumber}` : "DINE-IN / TAKEAWAY"}
                    </span>
                  </div>
                  {order.kitchenNotes && (
                    <div className="text-[11px] bg-[#222] p-1.5 rounded my-1 text-amber-200">
                      Note: {order.kitchenNotes}
                    </div>
                  )}
                  <div className="text-sm font-semibold mt-2 divide-y divide-neutral-800">
                    {order.items?.map((it, idx) => (
                      <div key={idx} className="py-1 flex justify-between">
                        <span>{it.quantity} × {it.name}</span>
                      </div>
                    ))}
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    className="w-full mt-3 bg-[#e8825a] hover:bg-[#d46a40] text-white"
                    onClick={() => handleUpdateOrderStatus(order.id, "preparing")}
                  >
                    Accept & Start Cooking
                  </Button>
                </div>
              ))}
              {newOrders.length === 0 && (
                <p className="text-xs text-neutral-500 text-center py-8">No new tickets</p>
              )}
            </div>
          </div>

          {/* Preparing Column */}
          <div className="bg-[#1c252b] p-4 rounded-xl border-l-4 border-[#ffb02e] flex flex-col">
            <div className="flex justify-between items-center mb-2">
              <span className="text-xs font-bold text-[#ffb02e]">PREPARING ({preparingOrders.length})</span>
            </div>
            <div className="space-y-3 flex-1 overflow-y-auto max-h-[65vh]">
              {preparingOrders.map((order) => (
                <div key={order.id} className="bg-[#10161a] p-3.5 rounded-lg border border-neutral-800">
                  <div className="flex justify-between text-xs font-bold mb-1">
                    <span className="text-amber-400 font-mono">{order.orderNumber}</span>
                    <span className="bg-[#2a2318] text-[#ffb02e] px-2 py-0.5 rounded">
                      {order.roomNumber ? `ROOM ${order.roomNumber}` : "DINE-IN / TAKEAWAY"}
                    </span>
                  </div>
                  {order.kitchenNotes && (
                    <div className="text-[11px] bg-[#222] p-1.5 rounded my-1 text-amber-200">
                      Note: {order.kitchenNotes}
                    </div>
                  )}
                  <div className="text-sm font-semibold mt-2 divide-y divide-neutral-800">
                    {order.items?.map((it, idx) => (
                      <div key={idx} className="py-1 flex justify-between">
                        <span>{it.quantity} × {it.name}</span>
                      </div>
                    ))}
                  </div>
                  <Button
                    variant="primary"
                    size="sm"
                    className="w-full mt-3 bg-[#2fa36b] hover:bg-[#258255] text-white"
                    onClick={() => handleUpdateOrderStatus(order.id, "ready")}
                  >
                    Mark Ready for Pickup
                  </Button>
                </div>
              ))}
              {preparingOrders.length === 0 && (
                <p className="text-xs text-neutral-500 text-center py-8">No orders currently preparing</p>
              )}
            </div>
          </div>

          {/* Ready Column */}
          <div className="bg-[#1c252b] p-4 rounded-xl border-l-4 border-[#3ddc97] flex flex-col">
            <div className="flex justify-between items-center mb-2">
              <span className="text-xs font-bold text-[#3ddc97]">READY FOR PICKUP ({readyOrders.length})</span>
            </div>
            <div className="space-y-3 flex-1 overflow-y-auto max-h-[65vh]">
              {readyOrders.map((order) => (
                <div key={order.id} className="bg-[#10161a] p-3.5 rounded-lg border border-neutral-800 opacity-90">
                  <div className="flex justify-between text-xs font-bold mb-1">
                    <span className="text-emerald-400 font-mono">{order.orderNumber}</span>
                    <span className="bg-[#162d22] text-[#3ddc97] px-2 py-0.5 rounded">
                      {order.roomNumber ? `ROOM ${order.roomNumber}` : "DINE-IN / TAKEAWAY"}
                    </span>
                  </div>
                  <div className="text-sm font-semibold mt-2 divide-y divide-neutral-800">
                    {order.items?.map((it, idx) => (
                      <div key={idx} className="py-1 flex justify-between">
                        <span>{it.quantity} × {it.name}</span>
                      </div>
                    ))}
                  </div>
                  <div className="text-[11px] text-neutral-400 mt-2 text-center">
                    Awaiting waiter delivery dispatch
                  </div>
                </div>
              ))}
              {readyOrders.length === 0 && (
                <p className="text-xs text-neutral-500 text-center py-8">No orders waiting for pickup</p>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Housekeeping task screen
  if (user?.role === "housekeeping") {
    const dirtyRooms = rooms.filter(r => r.status === "dirty");
    return (
      <div className="space-y-4">
        <h2 className="text-xl font-bold text-[#14307a]">🧹 Housekeeping Tasks</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          {dirtyRooms.map(r => (
            <Card key={r.id} className="border-l-4 border-[#d4343a]">
              <div className="flex justify-between items-start">
                <div>
                  <b className="text-lg">Room {r.roomNumber}</b>
                  <div className="text-xs text-[#6b7468]">Check-out Cleaning</div>
                </div>
                <Badge status="dirty">To Clean</Badge>
              </div>
              <div className="mt-4 flex gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  className="flex-1"
                  onClick={() => handleUpdateStatus(r.id, "available", "Cleaned by housekeeping")}
                >
                  Mark Clean & Ready
                </Button>
              </div>
            </Card>
          ))}
          {dirtyRooms.length === 0 && (
            <Card>
              <p className="text-xs text-[#6b7468]">All rooms are currently clean. 🎉</p>
            </Card>
          )}
        </div>
      </div>
    );
  }

  // Waiter Order Terminal
  if (user?.role === "waiter") {
    return (
      <div className="space-y-4">
        <div className="flex justify-between items-center flex-wrap gap-2">
          <div>
            <h2 className="text-xl font-bold text-[#14307a]">🍽️ Waiter Order Terminal</h2>
            <p className="text-xs text-[#6b7468]">Room service punch, KOT tickets & delivery tracking</p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              onClick={() => {
                setPosTargetRoom(undefined);
                setPosModalOpen(true);
              }}
            >
              + New Order (POS)
            </Button>
            <Button variant="muted" size="sm" onClick={loadWaiterTickets}>
              🔄 Refresh
            </Button>
          </div>
        </div>

        <Card>
          <div className="flex justify-between items-center mb-3">
            <b className="text-sm text-[#14307a]">Active Room Service & Dining Orders ({waiterOrders.length})</b>
            <span className="text-xs text-[#6b7468]">Live Kitchen & Delivery Feed</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {waiterOrders.map(order => (
              <div
                key={order.id}
                className={`p-3.5 rounded-xl border ${
                  order.status === "ready"
                    ? "bg-[#eaf8f1] border-[#2fa36b]"
                    : order.status === "preparing"
                    ? "bg-[#fff9eb] border-[#ffb02e]"
                    : "bg-[#f3ece0] border-[#e1d8c6]"
                } space-y-2`}
              >
                <div className="flex justify-between items-center">
                  <span className="font-mono font-bold text-xs">{order.orderNumber}</span>
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full uppercase ${
                    order.status === "ready"
                      ? "bg-[#2fa36b] text-white animate-pulse"
                      : order.status === "preparing"
                      ? "bg-[#ffb02e] text-white"
                      : "bg-[#14307a] text-white"
                  }`}>
                    {order.status}
                  </span>
                </div>

                <div className="text-xs font-semibold text-[#14307a]">
                  Destination: {order.roomNumber ? `Room ${order.roomNumber}` : "Direct Takeaway / Cash"}
                </div>

                <div className="text-xs space-y-0.5 py-1.5 border-t border-b border-black/10">
                  {order.items?.map((it, idx) => (
                    <div key={idx} className="flex justify-between text-[#333]">
                      <span>{it.quantity} × {it.name}</span>
                      <span>{formatPaiseToINR(it.totalPaise)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between font-bold pt-1 text-[#14307a]">
                    <span>Total Bill:</span>
                    <span>{formatPaiseToINR(order.totalPaise)}</span>
                  </div>
                </div>

                {order.status === "ready" && (
                  <Button
                    variant="primary"
                    size="sm"
                    className="w-full bg-[#2fa36b] hover:bg-[#258255] text-white font-bold"
                    onClick={() => handleUpdateOrderStatus(order.id, "delivered")}
                  >
                    🚀 Mark Delivered to Guest
                  </Button>
                )}

                {order.status === "preparing" && (
                  <div className="text-[11px] text-amber-700 italic text-center">
                    🍳 In Kitchen: Cooking in progress...
                  </div>
                )}

                {order.status === "placed" && (
                  <div className="text-[11px] text-neutral-600 italic text-center">
                    ⏳ Sent to Kitchen: Awaiting cook acknowledgment
                  </div>
                )}
              </div>
            ))}
            {waiterOrders.length === 0 && (
              <div className="col-span-full py-8 text-center text-xs text-[#6b7468]">
                No active food orders at the moment. Click "+ New Order (POS)" to punch a room service or dining order.
              </div>
            )}
          </div>
        </Card>

        {/* POS Modal for Waiter */}
        <POSModal
          isOpen={posModalOpen}
          onClose={() => setPosModalOpen(false)}
          defaultRoomNumber={posTargetRoom}
          onOrderSuccess={() => {
            loadWaiterTickets();
            loadData();
          }}
        />
      </div>
    );
  }

  // Manager, Owner, and Reception Full PMS Dashboard View
  const floors = [
    { floorNum: 1, name: "1st Floor (101–107)", rooms: rooms.filter(r => r.floor === 1) },
    { floorNum: 2, name: "2nd Floor (201–209)", rooms: rooms.filter(r => r.floor === 2) }
  ];

  const todayStr = new Date().toISOString().split("T")[0];
  const getCheckoutUrgency = (r: RoomDTO) => {
    const outDate = r.currentStay?.checkOutDate || todayStr;
    const outTime = (r.currentStay as any)?.lateCheckOutTime || "09:30";
    const expectedMs = new Date(`${outDate}T${outTime}:00+05:30`).getTime();
    const diffMs = expectedMs - Date.now();
    const diffHours = diffMs / (1000 * 60 * 60);

    if (diffMs < 0) {
      const overdueMins = Math.abs(Math.round(diffMs / 60000));
      const label = overdueMins >= 60 ? `Overdue ${Math.floor(overdueMins / 60)}h ${overdueMins % 60}m` : `Overdue ${overdueMins}m`;
      return { status: "overdue", colorClass: "bg-rose-100 text-rose-800 border-rose-300", label, diffMs };
    } else if (diffHours <= 2) {
      const leftMins = Math.max(1, Math.round(diffMs / 60000));
      return { status: "soon", colorClass: "bg-amber-100 text-amber-800 border-amber-300", label: `${leftMins}m left`, diffMs };
    } else {
      const leftHours = Math.round(diffHours);
      const label = leftHours >= 24 ? `${Math.round(leftHours / 24)}d left` : `${leftHours}h left`;
      return { status: "ok", colorClass: "bg-emerald-100 text-emerald-800 border-emerald-300", label, diffMs };
    }
  };

  const goingToVacate = rooms
    .filter(r => r.status === "occupied")
    .sort((a, b) => getCheckoutUrgency(a).diffMs - getCheckoutUrgency(b).diffMs);

  const departuresTodayCount = goingToVacate.filter(r => (r.currentStay?.checkOutDate || todayStr) === todayStr).length;
  const overdueCount = goingToVacate.filter(r => getCheckoutUrgency(r).status === "overdue").length;

  const roomStatusCounts = {
    all: rooms.length,
    available: rooms.filter(r => r.status === "available").length,
    occupied: rooms.filter(r => r.status === "occupied").length,
    dirty: rooms.filter(r => r.status === "dirty").length,
    maintenance: rooms.filter(r => r.status === "maintenance").length,
    blocked: rooms.filter(r => r.status === "blocked").length
  };

  const computedOccupancyPercent = rooms.length > 0
    ? Math.round((roomStatusCounts.occupied / rooms.length) * 100)
    : 0;

  const getStatusColor = (status: RoomStatus) => {
    switch (status) {
      case "available": return "bg-[#17583a]";
      case "occupied": return "bg-[#2f6fc9]";
      case "dirty": return "bg-[#d4343a]";
      case "maintenance": return "bg-[#d97a14]";
      case "blocked": return "bg-[#7a808a]";
    }
  };

  const quickRoom = rooms.find(r => r.roomNumber === quickSelectNumber) || rooms[0];

  return (
    <div className="space-y-6">
      {statusMessage && !modalOpen && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-3.5 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2">
          <span>{statusMessage}</span>
          <button type="button" onClick={() => setStatusMessage("")} className="font-bold cursor-pointer">✕</button>
        </div>
      )}
      {/* Top Section */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <div className="lg:col-span-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
            <ColourTile title="Guest Check-in" icon="✅" colorHex="#2fa36b" onClick={() => navigate("/checkin")} />
            {["owner", "manager", "reception"].includes(user?.role || "") && (
              <ColourTile
                title="Hourly Stay"
                icon="⏱️"
                colorHex="#2563eb"
                onClick={() => navigate("/hourly-checkin")}
              />
            )}
            <ColourTile
              title="Guest Check-Out"
              icon="🚪"
              colorHex="#3aa6a0"
              onClick={() => {
                const firstOccupied = rooms.find(r => r.status === "occupied");
                setCheckoutRoomNumber(firstOccupied ? firstOccupied.roomNumber : "101");
                setCheckoutModalOpen(true);
              }}
            />
            {["owner", "manager"].includes(user?.role || "") && (
              <ColourTile
                title="Inventory"
                icon="📦"
                colorHex="#0f766e"
                onClick={() => navigate("/inventory")}
              />
            )}
            <ColourTile
              title="Reservations"
              icon="📅"
              colorHex="#6d7fd1"
              badgeCount={reservationsList.filter((r) => r.status === "confirmed").length}
              onClick={() => navigate("/reservations")}
            />
            {["owner", "manager", "reception"].includes(user?.role || "") && (
              <ColourTile
                title="Group Bookings"
                icon="👥"
                colorHex="#4f46e5"
                onClick={() => navigate("/group-bookings")}
              />
            )}
            {["owner", "manager", "reception"].includes(user?.role || "") && (
              <ColourTile
                title="Checked-In Guests"
                icon="🪪"
                colorHex="#1d4ed8"
                badgeCount={roomStatusCounts.occupied}
                onClick={() => navigate("/checked-in-guests")}
              />
            )}
            {["owner", "manager", "reception"].includes(user?.role || "") && (
              <ColourTile
                title="Availability Calendar"
                icon="🗓️"
                colorHex="#0d9488"
                onClick={() => navigate("/calendar")}
              />
            )}
            {["owner", "manager", "reception"].includes(user?.role || "") && (
              <ColourTile
                title="Guest Orders"
                icon="🛎️"
                colorHex="#d97706"
                badgeCount={guestOrderCounts.new}
                onClick={() => navigate("/guest-orders")}
              />
            )}
            {["owner", "manager", "reception"].includes(user?.role || "") && (
              <ColourTile
                title="Online Bookings"
                icon="🌐"
                colorHex="#0284c7"
                badgeCount={onlineNewCount}
                onClick={() => navigate("/online-bookings")}
              />
            )}
            <ColourTile
              title="Housekeeping"
              icon="🧹"
              colorHex="#3bb7d8"
              badgeCount={rooms.filter((r) => r.status === "dirty").length}
              onClick={() => navigate("/housekeeping")}
            />
            {["owner", "manager", "reception"].includes(user?.role || "") && (
              <ColourTile
                title="Call Housekeeping"
                icon="🔔"
                colorHex="#0ea5e9"
                onClick={() => {
                  const el = document.getElementById("hk-calling-section");
                  if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
                }}
              />
            )}
            <ColourTile
              title="Restaurant"
              icon="🍽️"
              colorHex="#e8825a"
              onClick={() => navigate("/restaurant")}
            />
            <ColourTile
              title="WhatsApp"
              icon="💬"
              colorHex="#35b85a"
              onClick={() => navigate("/whatsapp")}
            />
            <ColourTile
              title="Rooms"
              icon="🛏️"
              colorHex="#b565c9"
              onClick={() => navigate("/rooms")}
            />
            <ColourTile
              title="Staff"
              icon="👥"
              colorHex="#4f8fe0"
              onClick={() => navigate("/staff")}
            />
            {["owner", "manager"].includes(user?.role || "") && (
              <ColourTile
                title="Team"
                icon="📡"
                colorHex="#6d5bd0"
                onClick={() => navigate("/team")}
              />
            )}
            <ColourTile
              title="Floors"
              icon="🏢"
              colorHex="#2cbfa3"
              onClick={() => navigate("/floors")}
            />
            <ColourTile title="Reports" icon="📊" colorHex="#e2b030" onClick={() => navigate("/reports")} />
            <ColourTile title="Settings" icon="⚙️" colorHex="#8a8a8a" onClick={() => navigate("/settings")} />
            <ColourTile
              title="Expenses"
              icon="💲"
              colorHex="#e0607a"
              onClick={() => navigate("/expenses")}
            />
            <ColourTile
              title="Invoice Generator"
              icon="🧾"
              colorHex="#2563eb"
              onClick={() => navigate("/invoice-generator")}
            />
          </div>
        </div>

        {/* Operational Overview Card */}
        <Card className="flex flex-col justify-between">
          <b className="text-xs uppercase text-[#6b7468] tracking-wider block mb-2">Operational Overview</b>
          <div className="grid grid-cols-2 gap-2">
            <StatTile label="Occupancy" value={`${computedOccupancyPercent}%`} />
            <StatTile label="Departures Today" value={departuresTodayCount} />
            <StatTile label="Overdue" value={overdueCount} />
            <StatTile
              label="Collected Today"
              value={formatPaiseToINR(summary.revenueTodayPaise)}
              subtext={
                summary.totalBookedTodayPaise !== undefined
                  ? `Total Booked: ${formatPaiseToINR(summary.totalBookedTodayPaise)}`
                  : undefined
              }
              highlight
            />
          </div>
        </Card>
      </div>

      {/* Stage 8: Online Website Bookings Stream Alert */}
      {reservationsList.some(r => r.source === "website" && r.status !== "cancelled") && (
        <Card className="bg-[#eff6ff] border-2 border-[#3b82f6] p-4 shadow-sm animate-in fade-in">
          <div className="flex justify-between items-center mb-2 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xl">🌐</span>
              <div>
                <b className="text-sm font-bold text-[#1e40af]">
                  Website Bookings ({reservationsList.filter(r => r.source === "website" && r.status !== "cancelled").length})
                </b>
                <p className="text-xs text-[#1e3a8a]">
                  Direct online reservations received from mandarmaniproject
                </p>
              </div>
            </div>
            <Button size="sm" variant="primary" onClick={() => setReservationsModalOpen(true)}>
              View All Reservations
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 mt-2">
            {reservationsList.filter(r => r.source === "website" && r.status !== "cancelled").slice(0, 3).map(r => (
              <div key={r.id} className="bg-white p-3 rounded-lg border border-blue-200 text-xs flex justify-between items-center shadow-2xs">
                <div>
                  <div className="flex items-center gap-1.5 mb-1">
                    <span className="bg-[#1d4ed8] text-white text-[10px] font-extrabold px-1.5 py-0.5 rounded tracking-wider">
                      WEBSITE
                    </span>
                    <span className="font-mono font-bold text-neutral-800">{r.bookingReference || r.id}</span>
                  </div>
                  <div className="font-semibold text-neutral-900">{r.guestName} · {r.guestMobile}</div>
                  <div className="text-[11px] text-neutral-500">
                    Room {r.rooms?.[0]?.roomNumber || "Assigned"} · {r.rooms?.[0]?.checkInDate} → {r.rooms?.[0]?.checkOutDate}
                  </div>
                  {r.externalReference && (
                    <div className="text-[10px] text-neutral-400 font-mono mt-0.5">
                      Ext Ref: {r.externalReference}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="primary"
                    className="text-xs bg-[#17583a] hover:bg-emerald-800 text-white font-bold"
                    onClick={() => {
                      navigate("/checkin", {
                        state: {
                          reservation: {
                            id: r.id,
                            guestName: r.guestName,
                            mobile: r.guestMobile,
                            checkInDate: r.rooms?.[0]?.checkInDate,
                            checkOutDate: r.rooms?.[0]?.checkOutDate,
                            roomTypeId: r.rooms?.[0]?.roomTypeId || r.roomTypeId || "rt_deluxe",
                            roomTypeName: r.rooms?.[0]?.roomTypeName || "Deluxe Room",
                            assignedRoomId: r.rooms?.[0]?.roomId,
                            assignedRoomNumber: r.rooms?.[0]?.roomNumber,
                            advancePaise: r.payment?.amountPaise || r.advancePaidPaise || 0
                          }
                        }
                      });
                    }}
                  >
                    Check-in
                  </Button>
                  {r.bookingReference && (
                    <Button
                      size="sm"
                      variant="muted"
                      className="text-xs"
                      onClick={() => window.open(`/api/v1/integrations/website/vouchers/${r.bookingReference}`, "_blank")}
                    >
                      📄 Voucher
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Pending Guest Portal Food Orders (Manager / Reception View) */}
      {pendingApprovals.length > 0 && (
        <Card className="bg-[#fff9eb] border-2 border-amber-400 p-4 shadow-sm animate-in fade-in">
          <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xl">🔔</span>
              <div>
                <b className="text-sm font-bold text-[#b45309]">
                  Guest Food Orders Awaiting Approval ({pendingApprovals.length})
                </b>
                <p className="text-xs text-[#78350f]">
                  Review verification badge, payment option, and confirm by phone when flagged.
                </p>
              </div>
            </div>
            <Button size="sm" variant="muted" onClick={loadPendingApprovals}>
              🔄 Refresh
            </Button>
          </div>

          {approvalActionError && (
            <div className="mb-3 bg-red-100 border border-red-300 text-red-900 px-3 py-2 rounded-lg text-xs font-semibold">
              {approvalActionError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {pendingApprovals.map((po) => {
              const isMismatch = po.verificationStatus === "mismatch";
              const isRoomBill = po.paymentChoice === "room_bill" || po.paymentStatus === "charged_to_room";
              const needsCallConfirm = (isMismatch && isRoomBill) || Boolean(po.highValueFlag);
              const isCallConfirmed = Boolean(po.callConfirmedAt);
              const elapsedSec = Math.max(0, Math.floor((nowTick - new Date(po.createdAt).getTime()) / 1000));
              const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
              const ss = String(elapsedSec % 60).padStart(2, "0");

              return (
                <div
                  key={po.id}
                  data-testid={`manager-order-card-${po.id}`}
                  className={`bg-white p-3.5 rounded-xl border-2 space-y-2.5 shadow-xs ${
                    isMismatch ? "border-red-500" : "border-amber-300"
                  }`}
                >
                  {isMismatch && (
                    <div className="bg-red-600 text-white text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg uppercase tracking-wide">
                      NAME MISMATCH. Call the room to confirm
                    </div>
                  )}

                  {po.highValueFlag && (
                    <div className="bg-amber-600 text-white text-[11px] font-extrabold px-2.5 py-1 rounded-lg">
                      HIGH-VALUE ORDER — Call room to confirm
                    </div>
                  )}

                  <div className="flex justify-between items-center gap-1 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span className="bg-[#14307a] text-white font-extrabold text-xs px-2 py-0.5 rounded">
                        ROOM {po.roomNumber}
                      </span>
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded uppercase ${
                          isMismatch
                            ? "bg-red-100 text-red-800 border border-red-300"
                            : "bg-emerald-100 text-emerald-800 border border-emerald-300"
                        }`}
                      >
                        {isMismatch ? "NAME MISMATCH" : "VERIFIED"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono">
                      <span className="font-bold text-[#b45309]">{po.orderNumber}</span>
                      <span className="bg-neutral-100 px-1.5 py-0.5 rounded text-[11px] font-bold text-neutral-700">
                        ⏱ {mm}:{ss}
                      </span>
                    </div>
                  </div>

                  {/* Typed Name vs Real In-House Lead Guest Name (Manager Only) */}
                  <div className="bg-[#f8f6f2] p-2 rounded-lg border border-[#e1d8c6] text-xs space-y-0.5">
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500">Typed by guest:</span>
                      <b className="text-neutral-900">{po.typedName || po.guestName || "—"}</b>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500">In-house lead guest:</span>
                      <b className="text-[#14307a]">{po.realLeadGuestName || "Unknown"}</b>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-neutral-500">Payment choice:</span>
                      <span className="font-bold">
                        {isRoomBill ? "Add to room bill" : "Pay now"} ({po.paymentStatus})
                      </span>
                    </div>
                  </div>

                  {po.fraudFlags && po.fraudFlags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {po.fraudFlags.map(f => (
                        <span key={f} className="text-[10px] bg-red-50 text-red-800 border border-red-200 px-2 py-0.5 rounded font-bold">
                          ⚠ {f === "multi_room_probe" ? "Same device tried multiple rooms" : "Many mismatches for room"}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="text-xs text-[#1b2a22] divide-y divide-neutral-100">
                    {po.items?.map((it, idx) => (
                      <div key={idx} className="py-1 flex justify-between">
                        <span>{it.quantity} × {it.name}</span>
                        <span className="font-semibold">{formatPaiseToINR(it.totalPaise)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between font-bold pt-1 text-[#14307a]">
                      <span>Total Bill:</span>
                      <span>{formatPaiseToINR(po.totalPaise)}</span>
                    </div>
                  </div>

                  {isCallConfirmed && (
                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold">
                      ✓ Confirmed by phone: {po.callConfirmedBy} at {new Date(po.callConfirmedAt!).toLocaleTimeString()}
                    </div>
                  )}

                  {callRoomOrderId === po.id && (
                    <div className="bg-blue-50 border border-blue-200 text-blue-950 p-2.5 rounded-lg text-xs space-y-1">
                      <div><b>In-House Guest:</b> {po.realLeadGuestName || "Guest"}</div>
                      <div><b>Room Intercom:</b> Room {po.roomNumber}</div>
                      {po.inHouseMobile && (
                        <div>
                          <b>Mobile:</b>{" "}
                          <a href={`tel:${po.inHouseMobile}`} className="underline font-bold">
                            {po.inHouseMobile}
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <Button
                      variant="muted"
                      size="sm"
                      onClick={() => setCallRoomOrderId(callRoomOrderId === po.id ? null : po.id)}
                    >
                      📞 Call room
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={isCallConfirmed}
                      onClick={() => handleConfirmPhoneCall(po.id)}
                    >
                      {isCallConfirmed ? "✓ Phone Confirmed" : "Confirmed by phone"}
                    </Button>
                    <Button
                      variant="muted"
                      size="sm"
                      onClick={() => {
                        setEditModalOrder(po);
                        setEditItems(
                          (po.items || []).map(it => ({
                            menuItemId: it.menuItemId || "",
                            name: it.name,
                            quantity: it.quantity
                          }))
                        );
                        setEditNotes(po.kitchenNotes || "");
                      }}
                    >
                      ✏️ Edit
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => {
                        setRejectModalOrder(po);
                        setRejectReason("");
                      }}
                    >
                      ✕ Reject with reason
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={needsCallConfirm && !isCallConfirmed}
                      className="col-span-2 bg-[#2fa36b] hover:bg-[#258255] text-white font-bold disabled:opacity-50"
                      onClick={() => handleApproveOrder(po.id)}
                    >
                      {needsCallConfirm && !isCallConfirmed
                        ? "Confirm by phone to Accept"
                        : "✓ Accept & Send to Kitchen"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Quiet Unverified Requests (Unoccupied Rooms) & Paused Rooms Panel */}
      {(unverifiedRequests.length > 0 || pausedRooms.length > 0) && (
        <Card className="bg-[#f8f9fa] border border-[#e1d8c6] p-4 space-y-3">
          <b className="text-xs uppercase text-[#6b7468] tracking-wider block">
            Reception Quiet Queue · Unverified Requests ({unverifiedRequests.length}) & Paused Rooms ({pausedRooms.length})
          </b>

          {pausedRooms.length > 0 && (
            <div className="space-y-2">
              {pausedRooms.map(pr => (
                <div key={pr.room_number} className="bg-amber-50 border border-amber-300 rounded-lg p-2.5 flex justify-between items-center text-xs">
                  <div>
                    <b className="text-amber-900">Room {pr.room_number} (Unverified sessions paused)</b>
                    <div className="text-[11px] text-amber-800">{pr.reason}</div>
                  </div>
                  <Button size="sm" variant="primary" onClick={() => handleUnlockPausedRoom(pr.room_number)}>
                    Unlock Room
                  </Button>
                </div>
              ))}
            </div>
          )}

          {unverifiedRequests.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {unverifiedRequests.map(req => (
                <div key={req.id} className="bg-white border border-neutral-200 rounded-lg p-3 text-xs flex justify-between items-start gap-2">
                  <div className="space-y-0.5">
                    <div className="font-bold text-neutral-800">
                      Room {req.roomNumber} (Unoccupied) · Typed: {req.typedName}
                    </div>
                    <div className="text-neutral-600">
                      {req.items?.map((it: any) => `${it.quantity}× ${it.name}`).join(", ")} — {formatPaiseToINR(req.totalPaise)}
                    </div>
                    {req.expiresAt && (
                      <div className="text-[10px] text-neutral-400">
                        Auto-deletes: {new Date(req.expiresAt).toLocaleString()}
                      </div>
                    )}
                  </div>
                  <Button size="sm" variant="muted" onClick={() => handleDismissUnverifiedRequest(req.id)}>
                    Dismiss
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* Housekeeping Calling Section (One-Time Alarm) — Placed prominently above Floor View */}
      {["owner", "manager", "reception"].includes(user?.role || "") && (
        <div id="hk-calling-section">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <b className="text-sm text-[#14307a] block">🧹 Housekeeping Calling (One-Time Alarm)</b>
                <p className="text-[11px] text-[#6b7468]">
                  Ring all on-duty housekeeping staff once for a room or general request (no repeat/escalation loop).
                </p>
              </div>
              {hkCallFeedback && (
                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                  {hkCallFeedback}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-center">
              <select
                value={hkCallRoom}
                onChange={e => setHkCallRoom(e.target.value)}
                className="bg-white border border-[#e1d8c6] rounded-md px-3 py-2 text-xs font-semibold"
              >
                <option value="General">General / Lobby</option>
                {rooms.map(r => (
                  <option key={r.id} value={r.roomNumber}>
                    Room {r.roomNumber} ({r.status})
                  </option>
                ))}
              </select>

              <select
                value={hkCallReason}
                onChange={e => setHkCallReason(e.target.value)}
                className="bg-white border border-[#e1d8c6] rounded-md px-3 py-2 text-xs font-semibold"
              >
                <option value="Room Cleaning">Room Cleaning</option>
                <option value="Fresh Towels / Linen">Fresh Towels / Linen</option>
                <option value="Water / Amenities">Water / Amenities</option>
                <option value="Urgent Spill / Cleanup">Urgent Spill / Cleanup</option>
                <option value="Guest Request">Guest Request</option>
              </select>

              <input
                type="text"
                placeholder="Optional note (e.g. 2 extra towels)"
                value={hkCallNote}
                onChange={e => setHkCallNote(e.target.value)}
                className="bg-white border border-[#e1d8c6] rounded-md px-3 py-2 text-xs"
              />

              <Button
                variant="primary"
                size="sm"
                disabled={hkCallSending}
                onClick={async () => {
                  setHkCallSending(true);
                  setHkCallFeedback(null);
                  try {
                    const roomLabel = hkCallRoom === "General" ? "General / Lobby" : `Room ${hkCallRoom}`;
                    const summaryText = hkCallNote.trim() ? `${hkCallReason} — ${hkCallNote.trim()}` : hkCallReason;
                    const res = await fetch("/api/v1/alarms", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        title: `Housekeeping Call: ${roomLabel} (${hkCallReason})`,
                        description: summaryText,
                        category: "housekeeping",
                        alarmType: "housekeeping_call",
                        urgency: "normal",
                        targetRoles: ["housekeeping"],
                        roomNumber: hkCallRoom === "General" ? undefined : hkCallRoom,
                        itemsSummary: summaryText,
                        oneTime: true,
                        decisionReason: "manager_housekeeping_one_time_call"
                      })
                    });
                    if (res.ok) {
                      setHkCallFeedback(`✓ 1-Time Alarm sent to Housekeeping (${roomLabel})`);
                      setHkCallNote("");
                      setTimeout(() => setHkCallFeedback(null), 5000);
                    } else {
                      const err = await res.json().catch(() => ({}));
                      setHkCallFeedback(err.error || "Failed to send call alarm");
                    }
                  } finally {
                    setHkCallSending(false);
                  }
                }}
                className="font-bold py-2"
              >
                {hkCallSending ? "Calling..." : "🔔 Call Housekeeping (1-Time)"}
              </Button>
            </div>
          </Card>
        </div>
      )}

      {/* 16 Rooms Across 2 Floors Interactive Floor Plan */}
      <Card>
        <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
          <div>
            <b className="text-sm text-[#14307a] block">Room Status – Interactive Floor View</b>
            <span className="text-xs text-[#6b7468]">16 rooms across 2 floors (1st Floor: 101–107 · 2nd Floor: 201–209)</span>
          </div>

          {/* Filter Chips */}
          <div className="flex gap-1.5 flex-wrap">
            {(["all", "available", "occupied", "dirty", "maintenance", "blocked"] as const).map(st => (
              <button
                key={st}
                onClick={() => setFilter(st)}
                className={`text-xs px-2.5 py-1 rounded-full font-semibold transition-all cursor-pointer ${
                  filter === st ? "ring-2 ring-amber-400 font-bold" : "opacity-80 hover:opacity-100"
                } ${st === "all" ? "bg-[#14307a] text-white" : getStatusColor(st as RoomStatus) + " text-white"}`}
              >
                {st.charAt(0).toUpperCase() + st.slice(1)} ({roomStatusCounts[st]})
              </button>
            ))}
          </div>
        </div>

        {/* Error Banner State */}
        {roomsError && (
          <div className="my-3 bg-red-50 border-2 border-red-300 p-3.5 rounded-xl text-xs text-red-800 flex items-center justify-between gap-3 animate-in fade-in">
            <div className="flex items-center gap-2">
              <span className="text-base">⚠️</span>
              <span className="font-semibold">{roomsError}</span>
            </div>
            <Button size="sm" variant="destructive" onClick={loadData} className="px-3 py-1 text-xs">
              🔄 Retry / Reconnect
            </Button>
          </div>
        )}

        {/* Loading Skeleton */}
        {loadingRooms && rooms.length === 0 && (
          <div className="space-y-4 py-4 animate-pulse">
            {[1, 2].map(fl => (
              <div key={fl} className="flex items-center gap-3">
                <div className="w-20 h-4 bg-gray-200 rounded"></div>
                <div className="flex gap-2 flex-1 flex-wrap">
                  {Array.from({ length: fl === 1 ? 7 : 9 }).map((_, i) => (
                    <div key={i} className="w-12 h-10 bg-gray-200 rounded-lg"></div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Empty State with Seed Action for Managers */}
        {!loadingRooms && !roomsError && rooms.length === 0 && (
          <div className="text-center py-10 bg-[#f8f9fa] rounded-xl border border-dashed border-[#e1d8c6] my-3">
            <p className="text-sm font-bold text-gray-700 mb-1">No property rooms found in database</p>
            <p className="text-xs text-gray-500 mb-4">The property inventory needs to be initialized with the 16 rooms across 2 floors.</p>
            <Button
              variant="primary"
              size="sm"
              disabled={isSeedingRooms}
              onClick={handleSeedRooms}
              className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
            >
              {isSeedingRooms ? "Seeding..." : "🌱 Seed 16 Property Rooms"}
            </Button>
          </div>
        )}

        {/* Render Rooms */}
        {!loadingRooms && rooms.length > 0 && (
          <div className="space-y-3 mt-4">
            {floors.map((floor) => (
              <div key={floor.floorNum} className="flex items-center gap-3">
                <span className="w-20 text-xs font-bold text-[#6b7468]">{floor.name}</span>
                <div className="flex flex-wrap gap-2 flex-1">
                  {floor.rooms.map((room) => {
                    const isDimmed = filter !== "all" && room.status !== filter;
                    const isHighlighted = Boolean(searchQuery && room.roomNumber.toLowerCase().includes(searchQuery.trim().toLowerCase()));

                    return (
                      <button
                        key={room.id}
                        data-room-number={room.roomNumber}
                        onClick={() => handleRoomClick(room)}
                        style={{ opacity: isDimmed ? 0.25 : 1 }}
                        className={`${getStatusColor(room.status)} text-white font-bold text-xs rounded-lg px-3.5 py-2 min-w-[50px] shadow-xs hover:brightness-110 cursor-pointer min-h-[44px] transition-all active:scale-95 ${
                          isHighlighted ? "ring-4 ring-amber-400 scale-110 shadow-lg font-extrabold z-10 animate-pulse" : ""
                        }`}
                      >
                        {room.roomNumber}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Two Column Section: Going to Vacate & Quick Room Status Changer */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Going to Vacate */}
        <Card>
          <b className="text-sm text-[#14307a] block mb-2">🛏️ Going to Vacate Rooms</b>
          <div className="space-y-2 mt-3">
            {goingToVacate.map(r => {
              const urg = getCheckoutUrgency(r);
              const outDate = r.currentStay?.checkOutDate || todayStr;
              const outTime = (r.currentStay as any)?.lateCheckOutTime || "09:30";
              return (
                <div
                  key={r.id}
                  className="bg-[#f3ece0] p-3 rounded-xl border border-[#e1d8c6] flex justify-between items-center gap-2"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <b className="text-sm">Room {r.roomNumber}</b>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${urg.colorClass}`}>
                        {urg.label}
                      </span>
                    </div>
                    <span className="text-xs text-[#6b7468] block mt-0.5">
                      {r.currentStay?.guestName || "Guest"} · C/Out: {outDate} {outTime} IST
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(r.currentStay as any)?.stayType === "hourly" && (
                      <Button
                        variant="muted"
                        size="sm"
                        onClick={async () => {
                          const hrs = Number(window.prompt("Extra hours to extend:", "1"));
                          if (!hrs || hrs <= 0) return;
                          const priceRupees = Number(window.prompt("Manual extra price (₹):", "300"));
                          if (isNaN(priceRupees) || priceRupees < 0) return;
                          const stayId = (r.currentStay as any)?.stayId || (r.currentStay as any)?.id;
                          if (!stayId) return;
                          const res = await fetch(`/api/v1/checkout/stay/${stayId}/extend-hourly`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ extraHours: hrs, pricePaise: Math.round(priceRupees * 100) })
                          });
                          if (res.ok) loadData();
                          else {
                            const err = await res.json();
                            alert(err.error || "Could not extend hourly stay");
                          }
                        }}
                      >
                        ⏱️ Extend
                      </Button>
                    )}
                    {(r.currentStay as any)?.stayType === "hourly" && (
                      <Button
                        variant="muted"
                        size="sm"
                        onClick={async () => {
                          const tomorrow = new Date(Date.now() + 86400000).toISOString().split("T")[0];
                          const outDate = window.prompt("Overnight check-out date (YYYY-MM-DD):", tomorrow);
                          if (!outDate) return;
                          const stayId = (r.currentStay as any)?.stayId || (r.currentStay as any)?.id;
                          if (!stayId) return;
                          const res = await fetch(`/api/v1/checkout/stay/${stayId}/convert-to-overnight`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ checkOutDate: outDate, priceMode: "rate_plan" })
                          });
                          if (res.ok) loadData();
                          else {
                            const err = await res.json();
                            alert(err.error || "Could not convert to overnight");
                          }
                        }}
                      >
                        🌙 Overnight
                      </Button>
                    )}
                    <Button
                      variant="muted"
                      size="sm"
                      onClick={() => {
                        setExtendInitialTab("extend");
                        setExtendModalRoom(r);
                      }}
                    >
                      Extend
                    </Button>
                    <Button
                      variant="muted"
                      size="sm"
                      onClick={() => {
                        setExtendInitialTab("move");
                        setExtendModalRoom(r);
                      }}
                      title="Move to another room"
                    >
                      Move
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setCheckoutRoomNumber(r.roomNumber);
                        setCheckoutModalOpen(true);
                      }}
                    >
                      Check-out
                    </Button>
                  </div>
                </div>
              );
            })}
            {goingToVacate.length === 0 && (
              <p className="text-xs text-[#6b7468]">No departures pending.</p>
            )}
          </div>
        </Card>

        {/* Quick Room Status Changer */}
        <Card>
          <b className="text-sm text-[#14307a] block mb-2">Quick Room Status Changer & Actions</b>
          <div className="flex items-center gap-2 mb-3 mt-2">
            <select
              value={quickSelectNumber}
              onChange={(e) => setQuickSelectNumber(e.target.value)}
              className="bg-white border border-[#e1d8c6] rounded-md px-3 py-1.5 text-xs font-semibold"
            >
              {rooms.map(r => (
                <option key={r.id} value={r.roomNumber}>
                  Room {r.roomNumber} ({r.status})
                </option>
              ))}
            </select>
            <span className="text-xs text-[#6b7468]">
              Current status: <Badge status={quickRoom?.status as BadgeStatus || "available"}>{quickRoom?.status || "available"}</Badge>
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={quickRoom?.status === "occupied"}
              onClick={() => quickRoom && handleUpdateStatus(quickRoom.id, "available", "Set clean")}
            >
              Mark Clean
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={quickRoom?.status === "occupied"}
              onClick={() => quickRoom && handleUpdateStatus(quickRoom.id, "dirty", "Set dirty")}
            >
              Set Dirty
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={quickRoom?.status === "occupied"}
              onClick={() => quickRoom && handleUpdateStatus(quickRoom.id, "maintenance", "Set maintenance")}
            >
              Maintenance
            </Button>
            <Button
              variant="muted"
              size="sm"
              disabled={quickRoom?.status === "occupied"}
              onClick={() => quickRoom && handleUpdateStatus(quickRoom.id, "blocked", "Set blocked")}
            >
              Block
            </Button>
          </div>
          {quickRoom?.status === "occupied" && (
            <p className="text-[11px] text-[#b42323] mt-2 font-semibold">
              * Occupied rooms cannot be changed manually. Use Check-out to settle & vacate.
            </p>
          )}
        </Card>
      </div>

      {/* Room Click Action Modal */}
      {selectedRoom && (
        <Dialog
          isOpen={modalOpen}
          onClose={() => setModalOpen(false)}
          title={`Room ${selectedRoom.roomNumber} · ${selectedRoom.roomTypeName} (${selectedRoom.status.toUpperCase()})`}
        >
          {statusMessage && (
            <div className="bg-[#fde8e8] text-[#b42323] p-2.5 rounded-lg text-xs font-semibold mb-3">
              {statusMessage}
            </div>
          )}

          {selectedRoom.status === "occupied" ? (
            <div className="space-y-4">
              <div className="bg-amber-50 border border-amber-200 text-amber-900 p-3 rounded-lg text-xs">
                <b>Room is currently Occupied.</b> Manual status changes are locked while a guest is staying.
              </div>

              {selectedRoom.currentStay && (
                <div className="bg-[#f3ece0] p-3 rounded-lg text-xs space-y-1">
                  <div><b>Guest:</b> {selectedRoom.currentStay.guestName}</div>
                  <div><b>Mobile:</b> {selectedRoom.currentStay.mobile}</div>
                  <div><b>Stay Dates:</b> {selectedRoom.currentStay.checkInDate} → {selectedRoom.currentStay.checkOutDate}</div>
                  <div><b>Tariff:</b> {formatPaiseToINR(selectedRoom.baseRatePaise)} / night</div>
                </div>
              )}

              <div className="space-y-2">
                <Button
                  variant="primary"
                  className="w-full bg-[#004b87] hover:bg-blue-800 text-white font-bold"
                  onClick={() => {
                    setCheckoutRoomNumber(selectedRoom.roomNumber);
                    setModalOpen(false);
                    setCheckoutModalOpen(true);
                  }}
                >
                  🚪 Check Out Guest & Settle Bill
                </Button>
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => {
                    setModalOpen(false);
                    setExtendInitialTab("extend");
                    setExtendModalRoom(selectedRoom);
                  }}
                >
                  📅 Extend Stay / Move Room
                </Button>
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => {
                    setPosTargetRoom(selectedRoom.roomNumber);
                    setModalOpen(false);
                    setPosModalOpen(true);
                  }}
                >
                  Order Food to this Room (POS)
                </Button>
                <Button
                  variant="navy"
                  className="w-full"
                  onClick={async () => {
                    try {
                      const res = await fetch("/api/v1/housekeeping/service-request", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          roomNumber: selectedRoom.roomNumber,
                          type: "cleaning",
                          note: `Room ${selectedRoom.roomNumber} cleaning requested from front desk`
                        })
                      });
                      const data = await res.json();
                      if (!res.ok) {
                        setStatusMessage(data.error || "Failed to request housekeeping cleaning.");
                        return;
                      }
                      setStatusMessage(`Housekeeping cleaning requested for Room ${selectedRoom.roomNumber}.`);
                      setModalOpen(false);
                    } catch {
                      setStatusMessage("Network error requesting housekeeping cleaning.");
                    }
                  }}
                >
                  Request Housekeeping Cleaning
                </Button>
                <Button
                  variant="muted"
                  className="w-full text-xs font-bold"
                  onClick={() => {
                    window.open(`/order`, "_blank");
                  }}
                >
                  📱 Preview Guest Food Portal (/order)
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="bg-[#f8f9fa] p-3 rounded-xl border border-[#e1d8c6] space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-semibold text-gray-700">Walk-in / Desk Booking:</span>
                  <span className="text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    Manually set per check-in
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="font-semibold text-gray-700">Online Website Booking:</span>
                  <span className="font-mono font-bold text-blue-700">
                    {formatPaiseToINR(selectedRoom.onlineRatePaise || selectedRoom.baseRatePaise)} / night + GST
                  </span>
                </div>
                <div className="text-[11px] text-gray-500 italic">
                  * Website guests can only book at this set rate. Reception enters any negotiated price directly in the check-in table.
                </div>
                <div className="flex items-center gap-2 pt-2 border-t border-gray-200">
                  <span className="text-gray-700 font-semibold whitespace-nowrap">Edit Default Price: ₹</span>
                  <input
                    type="number"
                    step="100"
                    placeholder={String(selectedRoom.baseRatePaise / 100)}
                    value={manualRateInput}
                    onChange={(e) => setManualRateInput(e.target.value)}
                    className="w-24 px-2 py-1 text-xs border border-gray-300 rounded bg-white font-mono font-bold"
                  />
                  <Button
                    size="sm"
                    variant="navy"
                    disabled={savingRate}
                    onClick={() => handleSaveRoomRate(selectedRoom.id)}
                    className="px-2.5 py-1 text-xs min-h-[30px]"
                  >
                    {savingRate ? "Saving…" : "Update Price"}
                  </Button>
                </div>
              </div>

              <div>
                <b>Floor:</b> Floor {selectedRoom.floor}
              </div>

              <div className="pt-2 border-t border-[#e1d8c6]">
                <b className="block mb-2 text-[#14307a]">Quick Status Change:</b>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => handleUpdateStatus(selectedRoom.id, "available")}
                  >
                    Mark Clean (Available)
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => handleUpdateStatus(selectedRoom.id, "dirty")}
                  >
                    Set Dirty
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleUpdateStatus(selectedRoom.id, "maintenance")}
                  >
                    Maintenance
                  </Button>
                  <Button
                    variant="muted"
                    size="sm"
                    onClick={() => handleUpdateStatus(selectedRoom.id, "blocked")}
                  >
                    Block
                  </Button>
                </div>
              </div>

              {selectedRoom.status === "available" && (
                <div className="pt-2">
                  <Button
                    variant="primary"
                    className="w-full mt-2 bg-[#17583a] hover:bg-emerald-800 text-white font-bold"
                    onClick={() => {
                      setModalOpen(false);
                      navigate("/checkin", {
                        state: {
                          preSelectedRoomId: selectedRoom.id,
                          preSelectedRoomNumber: selectedRoom.roomNumber
                        }
                      });
                    }}
                  >
                    Start Check-in (Room {selectedRoom.roomNumber})
                  </Button>
                </div>
              )}
            </div>
          )}
        </Dialog>
      )}

      {/* POS Modal for Reception / Manager */}
      <POSModal
        isOpen={posModalOpen}
        onClose={() => setPosModalOpen(false)}
        defaultRoomNumber={posTargetRoom}
        onOrderSuccess={() => {
          loadData();
        }}
      />

      {/* Stage 6: Check-Out Folio Settlement Modal */}
      <CheckOutModal
        isOpen={checkoutModalOpen}
        onClose={() => setCheckoutModalOpen(false)}
        initialRoomNumber={checkoutRoomNumber}
        onBillSettled={(invoice) => {
          setSettledInvoice(invoice);
          setInvoiceModalOpen(true);
          loadData();
        }}
      />

      {/* Stage 6: Official Authentic Ani's Mandarmani Tax Invoice Modal */}
      <FinalInvoiceModal
        isOpen={invoiceModalOpen}
        onClose={() => setInvoiceModalOpen(false)}
        invoice={settledInvoice}
      />

      {/* Stage 8: Reservations & Online Website Bookings Modal */}
      <Dialog
        isOpen={reservationsModalOpen}
        onClose={() => setReservationsModalOpen(false)}
        title="📅 Reservations & Website Bookings"
      >
        <div className="space-y-4 max-h-[75vh] overflow-y-auto">
          <div className="flex justify-between items-center bg-[#f3ece0] p-3 rounded-xl border border-[#e1d8c6]">
            <div>
              <b className="text-sm text-[#14307a]">All Reservations ({reservationsList.length})</b>
              <p className="text-xs text-[#6b7468]">
                Shows direct reception walk-ins and automated website intake
              </p>
            </div>
            <Button size="sm" variant="muted" onClick={loadData}>
              🔄 Refresh
            </Button>
          </div>

          <div className="space-y-2.5">
            {reservationsList.map((res) => {
              const isWebsite = res.source === "website";
              return (
                <div
                  key={res.id}
                  className={`p-3.5 rounded-xl border ${
                    isWebsite ? "bg-[#f0f7ff] border-[#93c5fd]" : "bg-white border-[#e1d8c6]"
                  } space-y-2`}
                >
                  <div className="flex justify-between items-start flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-extrabold px-2 py-0.5 rounded uppercase tracking-wider ${
                          isWebsite ? "bg-[#1d4ed8] text-white" : "bg-[#14307a] text-white"
                        }`}
                      >
                        {isWebsite ? "🌐 Website" : "🏢 Reception"}
                      </span>
                      <span className="font-mono font-bold text-xs text-neutral-800">
                        {res.bookingReference || res.id}
                      </span>
                      {res.status === "confirmed" ? (
                        <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded font-bold">
                          Confirmed
                        </span>
                      ) : (
                        <span className="text-[10px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded font-bold">
                          {res.status}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="primary"
                        className="text-xs bg-[#17583a] hover:bg-emerald-800 text-white font-bold"
                        onClick={() => {
                          setReservationsModalOpen(false);
                          navigate("/checkin", {
                            state: {
                              reservation: {
                                id: res.id,
                                guestName: res.guestName,
                                mobile: res.guestMobile,
                                checkInDate: res.rooms?.[0]?.checkInDate,
                                checkOutDate: res.rooms?.[0]?.checkOutDate,
                                roomTypeId: res.rooms?.[0]?.roomTypeId || res.roomTypeId || "rt_deluxe",
                                roomTypeName: res.rooms?.[0]?.roomTypeName || "Deluxe Room",
                                assignedRoomId: res.rooms?.[0]?.roomId,
                                assignedRoomNumber: res.rooms?.[0]?.roomNumber,
                                advancePaise: res.payment?.amountPaise || res.advancePaidPaise || 0
                              }
                            }
                          });
                        }}
                      >
                        Check-in Guest
                      </Button>
                      {res.bookingReference && (
                        <Button
                          size="sm"
                          variant="muted"
                          className="text-xs"
                          onClick={() => window.open(`/api/v1/integrations/website/vouchers/${res.bookingReference}`, "_blank")}
                        >
                          📄 Print Voucher
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="muted"
                        className="text-xs border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold"
                        onClick={() => {
                          const refCode = res.bookingReference || res.id;
                          const cIn = res.rooms?.[0]?.checkInDate || "";
                          const cOut = res.rooms?.[0]?.checkOutDate || "";
                          const rNum = res.rooms?.map((rm: any) => rm.roomNumber).filter(Boolean).join(", ") || "";
                          const rType = res.rooms?.[0]?.roomTypeName || "Room";
                          const roomLabel = rNum ? `Room ${rNum} (${rType})` : rType;
                          void dispatchClickToWhatsApp({
                            recipientMobile: res.guestMobile,
                            recipientName: res.guestName,
                            templateKey: "booking_confirmation",
                            placeholders: {
                              booking_ref: refCode,
                              check_in_date: cIn,
                              check_out_date: cOut,
                              room_type: roomLabel
                            },
                            messageText: `✅ *Booking Confirmed!*\nHello *${res.guestName}*, thank you for choosing *Hotel Coastal View* 🌴\n\n📋 *Booking Ref:* ${refCode}\n📅 *Check-in:* ${cIn}\n📅 *Check-out:* ${cOut}\n🏨 *Room:* ${roomLabel}\n\nWe look forward to hosting you! ✨`
                          });
                        }}
                      >
                        💬 WhatsApp
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-neutral-500 block">Guest Name:</span>
                      <b className="text-neutral-800">{res.guestName}</b>
                    </div>
                    <div>
                      <span className="text-neutral-500 block">Contact:</span>
                      <span className="font-mono text-neutral-800">{res.guestMobile} {res.guestEmail ? `· ${res.guestEmail}` : ""}</span>
                    </div>
                    <div>
                      <span className="text-neutral-500 block">Stay Dates:</span>
                      <span className="font-semibold text-neutral-800">
                        {res.rooms?.[0]?.checkInDate} → {res.rooms?.[0]?.checkOutDate}
                      </span>
                    </div>
                    <div>
                      <span className="text-neutral-500 block">Room Allocation:</span>
                      <span className="font-bold text-[#14307a]">
                        {res.rooms?.map((rm: any) => `Room ${rm.roomNumber}`).join(", ") || "Auto-assigned"}
                      </span>
                    </div>
                  </div>

                  {res.externalReference && (
                    <div className="text-[11px] text-neutral-500 font-mono bg-white/70 p-1.5 rounded border border-neutral-200">
                      Website Reference: <b>{res.externalReference}</b>
                    </div>
                  )}
                </div>
              );
            })}

            {reservationsList.length === 0 && (
              <div className="text-center py-8 text-neutral-500 text-xs">
                No active reservations found.
              </div>
            )}
          </div>
        </div>
      </Dialog>
      {/* Reject Order With Reason Dialog */}
      <Dialog
        isOpen={Boolean(rejectModalOrder)}
        onClose={() => setRejectModalOrder(null)}
        title={`Reject Order ${rejectModalOrder?.orderNumber || ""}`}
      >
        <div className="space-y-3">
          <p className="text-xs text-neutral-600">
            Enter a reason for rejecting this order (shown on the guest tracker):
          </p>
          <input
            type="text"
            value={rejectReason}
            onChange={e => setRejectReason(e.target.value)}
            placeholder="e.g. Guest did not answer room phone confirmation"
            className="w-full border border-[#e1d8c6] rounded-lg px-3 py-2 text-xs"
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="muted" onClick={() => setRejectModalOrder(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={!rejectReason.trim()}
              onClick={handleDeclineOrderSubmit}
            >
              Confirm Reject
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Edit Pending Order Dialog */}
      <Dialog
        isOpen={Boolean(editModalOrder)}
        onClose={() => setEditModalOrder(null)}
        title={`Edit Order ${editModalOrder?.orderNumber || ""}`}
      >
        <div className="space-y-3">
          {editItems.map((it, idx) => (
            <div key={idx} className="flex items-center justify-between gap-2 text-xs border-b border-neutral-100 pb-2">
              <span className="font-semibold">{it.name}</span>
              <input
                type="number"
                min={0}
                value={it.quantity}
                onChange={e => {
                  const val = Math.max(0, Number(e.target.value) || 0);
                  setEditItems(prev => prev.map((x, i) => (i === idx ? { ...x, quantity: val } : x)));
                }}
                className="w-20 border border-[#e1d8c6] rounded px-2 py-1 text-xs font-bold"
              />
            </div>
          ))}
          <input
            type="text"
            value={editNotes}
            onChange={e => setEditNotes(e.target.value)}
            placeholder="Kitchen notes..."
            className="w-full border border-[#e1d8c6] rounded-lg px-3 py-2 text-xs"
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="muted" onClick={() => setEditModalOrder(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!editItems.some(i => i.quantity > 0)}
              onClick={handleSaveEditedOrder}
            >
              Save Changes
            </Button>
          </div>
        </div>
      </Dialog>

      <ExtendOrMoveModal
        isOpen={Boolean(extendModalRoom)}
        room={extendModalRoom}
        initialTab={extendInitialTab}
        onClose={() => setExtendModalRoom(null)}
        onSuccess={msg => {
          setStatusMessage(msg);
          loadData();
        }}
        onOpenCheckout={roomNum => {
          setCheckoutRoomNumber(roomNum);
          setCheckoutModalOpen(true);
        }}
      />
    </div>
  );
};
