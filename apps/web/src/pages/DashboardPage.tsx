import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Badge, BadgeStatus } from "../components/ui/Badge";
import { StatTile, ColourTile } from "../components/ui/Tiles";
import { Dialog } from "../components/ui/Dialog";
import { POSModal } from "../components/ui/POSModal";
import { CheckOutModal } from "../components/ui/CheckOutModal";
import { FinalInvoiceModal } from "../components/ui/FinalInvoiceModal";
import { RoomDTO, RoomStatus, OrderDTO, formatPaiseToINR, InvoiceDTO } from "@coastal-view/shared";

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState<RoomDTO[]>([]);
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

  // Stage 8 Reservations Modal State & Website Bookings
  const [reservationsModalOpen, setReservationsModalOpen] = useState(false);
  const [reservationsList, setReservationsList] = useState<any[]>([]);

  // KDS & Waiter tickets
  const [kitchenOrders, setKitchenOrders] = useState<OrderDTO[]>([]);
  const [waiterOrders, setWaiterOrders] = useState<OrderDTO[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<OrderDTO[]>([]);

  const [summary, setSummary] = useState({
    totalRooms: 16,
    occupiedCount: 2,
    occupancyPercent: 12,
    pendingCheckins: 2,
    pendingDepartures: 2,
    revenueTodayPaise: 500000
  });

  const loadPendingApprovals = async () => {
    try {
      const res = await fetch("/api/v1/orders/pending-approvals");
      if (res.ok) {
        const data = await res.json();
        setPendingApprovals(data.pendingOrders || []);
      }
    } catch {}
  };

  const handleApproveOrder = async (orderId: string) => {
    try {
      const res = await fetch(`/api/v1/orders/${orderId}/approve`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" }
      });
      if (res.ok) {
        loadPendingApprovals();
        loadData();
      }
    } catch {}
  };

  const handleDeclineOrder = async (orderId: string) => {
    try {
      const res = await fetch(`/api/v1/orders/${orderId}/decline`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Declined by management" })
      });
      if (res.ok) {
        loadPendingApprovals();
      }
    } catch {}
  };

  const loadData = async () => {
    try {
      const [roomsRes, sumRes, resRes] = await Promise.all([
        fetch("/api/v1/rooms"),
        fetch("/api/v1/rooms/dashboard-summary"),
        fetch("/api/v1/reservations")
      ]);
      if (roomsRes.ok) {
        const data = await roomsRes.json();
        setRooms(data.rooms);
      }
      if (sumRes.ok) {
        const sumData = await sumRes.json();
        setSummary(sumData);
      }
      if (resRes?.ok) {
        const rData = await resRes.json();
        setReservationsList(rData.reservations || []);
      }
    } catch {
      // Fallback local mock state if offline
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
      loadPendingApprovals();
      const interval = setInterval(loadPendingApprovals, 5000);
      return () => clearInterval(interval);
    }
    if (user?.role === "cook") {
      loadKitchenTickets();
      const interval = setInterval(loadKitchenTickets, 5000);
      return () => clearInterval(interval);
    }
    if (user?.role === "waiter") {
      loadWaiterTickets();
      const interval = setInterval(loadWaiterTickets, 5000);
      return () => clearInterval(interval);
    }
  }, [user?.role]);

  const handleRoomClick = (room: RoomDTO) => {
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

  const goingToVacate = rooms.filter(r => r.status === "occupied");

  const roomStatusCounts = {
    all: rooms.length,
    available: rooms.filter(r => r.status === "available").length,
    occupied: rooms.filter(r => r.status === "occupied").length,
    dirty: rooms.filter(r => r.status === "dirty").length,
    maintenance: rooms.filter(r => r.status === "maintenance").length,
    blocked: rooms.filter(r => r.status === "blocked").length
  };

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
      {/* Top Section */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <div className="lg:col-span-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
            <ColourTile title="Guest Check-in" icon="✅" colorHex="#2fa36b" onClick={() => navigate("/checkin")} />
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
            <ColourTile
              title="Reservations"
              icon="📅"
              colorHex="#6d7fd1"
              badgeCount={reservationsList.length || summary.pendingCheckins}
              onClick={() => setReservationsModalOpen(true)}
            />
            <ColourTile title="Housekeeping" icon="🧹" colorHex="#3bb7d8" />
            <ColourTile
              title="Restaurant"
              icon="🍽️"
              colorHex="#e8825a"
              onClick={() => {
                setPosTargetRoom(undefined);
                setPosModalOpen(true);
              }}
            />
            <ColourTile title="WhatsApp" icon="💬" colorHex="#35b85a" />
            <ColourTile title="Rooms" icon="🛏️" colorHex="#b565c9" />
            <ColourTile title="Staff" icon="👥" colorHex="#4f8fe0" />
            <ColourTile title="Floors" icon="🏢" colorHex="#2cbfa3" />
            <ColourTile title="Reports" icon="📊" colorHex="#e2b030" onClick={() => navigate("/reports")} />
            <ColourTile title="Settings" icon="⚙️" colorHex="#8a8a8a" />
            <ColourTile title="Expenses & P&L" icon="💲" colorHex="#e0607a" />
          </div>
        </div>

        {/* Operational Overview Card */}
        <Card className="flex flex-col justify-between">
          <b className="text-xs uppercase text-[#6b7468] tracking-wider block mb-2">Operational Overview</b>
          <div className="grid grid-cols-2 gap-2">
            <StatTile label="Occupancy" value={`${summary.occupancyPercent}%`} />
            <StatTile label="Pending In" value={summary.pendingCheckins} />
            <StatTile label="Departures" value={summary.pendingDepartures} />
            <StatTile label="Revenue Today" value={formatPaiseToINR(summary.revenueTodayPaise)} highlight />
          </div>
        </Card>
      </div>

      {/* Stage 8: Online Website Bookings Stream Alert */}
      {reservationsList.some(r => r.source === "website") && (
        <Card className="bg-[#eff6ff] border-2 border-[#3b82f6] p-4 shadow-sm animate-in fade-in">
          <div className="flex justify-between items-center mb-2 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xl">🌐</span>
              <div>
                <b className="text-sm font-bold text-[#1e40af]">
                  Website Bookings ({reservationsList.filter(r => r.source === "website").length})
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
            {reservationsList.filter(r => r.source === "website").slice(0, 3).map(r => (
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
            ))}
          </div>
        </Card>
      )}

      {/* Pending Room Bill Approvals from Guest Portal */}
      {pendingApprovals.length > 0 && (
        <Card className="bg-[#fff9eb] border-2 border-amber-400 p-4 shadow-sm animate-in fade-in">
          <div className="flex justify-between items-center mb-3">
            <div className="flex items-center gap-2">
              <span className="text-xl">🔔</span>
              <div>
                <b className="text-sm font-bold text-[#b45309]">
                  Guest Portal: Pending Room Bill Approvals ({pendingApprovals.length})
                </b>
                <p className="text-xs text-[#78350f]">
                  Guests have charged food orders to their room bill. Review and approve to dispatch to kitchen.
                </p>
              </div>
            </div>
            <Button size="sm" variant="muted" onClick={loadPendingApprovals}>
              🔄 Refresh
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {pendingApprovals.map((po) => (
              <div key={po.id} className="bg-white p-3.5 rounded-xl border border-amber-300 space-y-2 shadow-xs">
                <div className="flex justify-between items-center">
                  <span className="bg-[#14307a] text-white font-extrabold text-xs px-2 py-0.5 rounded">
                    ROOM {po.roomNumber}
                  </span>
                  <span className="font-mono text-xs font-bold text-[#b45309]">{po.orderNumber}</span>
                </div>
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
                <div className="flex gap-2 pt-1">
                  <Button
                    variant="primary"
                    size="sm"
                    className="flex-1 bg-[#2fa36b] hover:bg-[#258255] text-white font-bold"
                    onClick={() => handleApproveOrder(po.id)}
                  >
                    ✓ Approve to Kitchen
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => handleDeclineOrder(po.id)}
                  >
                    ✕ Decline
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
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

        <div className="space-y-3 mt-4">
          {floors.map((floor) => (
            <div key={floor.floorNum} className="flex items-center gap-3">
              <span className="w-20 text-xs font-bold text-[#6b7468]">{floor.name}</span>
              <div className="flex flex-wrap gap-2 flex-1">
                {floor.rooms.map((room) => {
                  const isDimmed = filter !== "all" && room.status !== filter;
                  return (
                    <button
                      key={room.id}
                      onClick={() => handleRoomClick(room)}
                      style={{ opacity: isDimmed ? 0.25 : 1 }}
                      className={`${getStatusColor(room.status)} text-white font-bold text-xs rounded-lg px-3.5 py-2 min-w-[50px] shadow-xs hover:brightness-110 cursor-pointer min-h-[44px] transition-transform active:scale-95`}
                    >
                      {room.roomNumber}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Two Column Section: Going to Vacate & Quick Room Status Changer */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Going to Vacate */}
        <Card>
          <b className="text-sm text-[#14307a] block mb-2">🛏️ Going to Vacate Rooms</b>
          <div className="space-y-2 mt-3">
            {goingToVacate.map(r => (
              <div
                key={r.id}
                className="bg-[#f3ece0] p-3 rounded-xl border border-[#e1d8c6] flex justify-between items-center"
              >
                <div>
                  <b className="text-sm block">Room {r.roomNumber}</b>
                  <span className="text-xs text-[#6b7468]">
                    {r.currentStay?.guestName || "Guest"} · Checkout scheduled
                  </span>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => handleRoomClick(r)}
                >
                  Check-out
                </Button>
              </div>
            ))}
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
                    setPosTargetRoom(selectedRoom.roomNumber);
                    setModalOpen(false);
                    setPosModalOpen(true);
                  }}
                >
                  Order Food to this Room (POS)
                </Button>
                <Button variant="navy" className="w-full">
                  Request Housekeeping Cleaning
                </Button>
                <Button
                  variant="muted"
                  className="w-full text-xs font-bold"
                  onClick={() => {
                    window.open(`/guest`, "_blank");
                  }}
                >
                  📱 Preview Guest Digital Portal (In-Room)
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
                    className="w-full mt-2"
                    onClick={() => {
                      setModalOpen(false);
                      navigate("/checkin");
                    }}
                  >
                    Start Check-in (Scan ID)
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
    </div>
  );
};
