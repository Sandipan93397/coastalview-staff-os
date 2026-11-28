import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Badge, BadgeStatus } from "../components/ui/Badge";
import { StatTile, ColourTile } from "../components/ui/Tiles";
import { Dialog } from "../components/ui/Dialog";
import { RoomDTO, RoomStatus, formatPaiseToINR } from "@coastal-view/shared";

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [rooms, setRooms] = useState<RoomDTO[]>([]);
  const [filter, setFilter] = useState<string>("all");
  const [selectedRoom, setSelectedRoom] = useState<RoomDTO | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const [quickSelectNumber, setQuickSelectNumber] = useState<string>("101");

  const [summary, setSummary] = useState({
    totalRooms: 16,
    occupiedCount: 2,
    occupancyPercent: 12,
    pendingCheckins: 2,
    pendingDepartures: 2,
    revenueTodayPaise: 500000
  });

  const loadData = async () => {
    try {
      const [roomsRes, sumRes] = await Promise.all([
        fetch("/api/v1/rooms"),
        fetch("/api/v1/rooms/dashboard-summary")
      ]);
      if (roomsRes.ok) {
        const data = await roomsRes.json();
        setRooms(data.rooms);
      }
      if (sumRes.ok) {
        const sumData = await sumRes.json();
        setSummary(sumData);
      }
    } catch {
      // Fallback local mock state if offline
    }
  };

  useEffect(() => {
    loadData();
  }, []);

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

  // Cook Kitchen Display Screen
  if (user?.role === "cook") {
    return (
      <div className="bg-[#10161a] text-white p-6 rounded-2xl min-h-[75vh]">
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <span>🍳 Kitchen Display System (KDS)</span>
          </h2>
          <span className="text-xs bg-[#ff5a5f] px-3 py-1 rounded-full font-bold">
            Live Tickets: 1 New
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-[#1c252b] p-4 rounded-xl border-l-4 border-[#ff5a5f]">
            <span className="text-xs font-bold text-[#ff5a5f] block mb-1">NEW (1)</span>
            <div className="bg-[#10161a] p-3 rounded-lg mt-2">
              <div className="flex justify-between text-xs font-bold">
                <span>KOT-001 · ROOM 104</span>
                <span className="text-amber-400">1 min ago</span>
              </div>
              <div className="text-sm font-semibold mt-2">
                <div>1 × Masala Chai</div>
                <div>2 × Aloo Paratha with Curd</div>
              </div>
              <Button variant="secondary" size="sm" className="w-full mt-3">
                Accept & Start
              </Button>
            </div>
          </div>

          <div className="bg-[#1c252b] p-4 rounded-xl border-l-4 border-[#ffb02e]">
            <span className="text-xs font-bold text-[#ffb02e] block mb-1">PREPARING (0)</span>
            <p className="text-xs text-neutral-400 mt-4 text-center">No orders preparing</p>
          </div>

          <div className="bg-[#1c252b] p-4 rounded-xl border-l-4 border-[#3ddc97]">
            <span className="text-xs font-bold text-[#3ddc97] block mb-1">READY FOR PICKUP (0)</span>
            <p className="text-xs text-neutral-400 mt-4 text-center">No orders ready</p>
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
        <div className="flex justify-between items-center">
          <h2 className="text-xl font-bold text-[#14307a]">🍽️ Waiter Order Terminal</h2>
          <Button variant="primary">
            + New Order (POS)
          </Button>
        </div>
        <Card>
          <b className="text-sm block mb-2">Active Room Service Tickets</b>
          <p className="text-xs text-[#6b7468]">
            Orders placed via guest room QR or staff POS appear here for delivery dispatch.
          </p>
        </Card>
      </div>
    );
  }

  // Manager, Owner, and Reception Full PMS Dashboard View
  const floors = [
    { floorNum: 1, name: "1st Floor", rooms: rooms.filter(r => r.floor === 1) },
    { floorNum: 2, name: "2nd Floor", rooms: rooms.filter(r => r.floor === 2) }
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
            <ColourTile title="Guest Check-Out" icon="🚪" colorHex="#3aa6a0" />
            <ColourTile title="Reservations" icon="📅" colorHex="#6d7fd1" badgeCount={summary.pendingCheckins} />
            <ColourTile title="Housekeeping" icon="🧹" colorHex="#3bb7d8" />
            <ColourTile title="Restaurant" icon="🍽️" colorHex="#e8825a" />
            <ColourTile title="WhatsApp" icon="💬" colorHex="#35b85a" />
            <ColourTile title="Rooms" icon="🛏️" colorHex="#b565c9" />
            <ColourTile title="Staff" icon="👥" colorHex="#4f8fe0" />
            <ColourTile title="Floors" icon="🏢" colorHex="#2cbfa3" />
            <ColourTile title="Reports" icon="📊" colorHex="#e2b030" />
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

      {/* 16 Rooms Across 2 Floors Interactive Floor Plan */}
      <Card>
        <div className="flex justify-between items-center mb-3 flex-wrap gap-2">
          <div>
            <b className="text-sm text-[#14307a] block">Room Status – Interactive Floor View</b>
            <span className="text-xs text-[#6b7468]">16 rooms across 2 floors</span>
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
                <Button variant="primary" className="w-full">
                  Check Out Guest & Settle Bill
                </Button>
                <Button variant="secondary" className="w-full">
                  Order Food to this Room (POS)
                </Button>
                <Button variant="navy" className="w-full">
                  Request Housekeeping Cleaning
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div>
                <b>Base Tariff:</b> {formatPaiseToINR(selectedRoom.baseRatePaise)} / night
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
    </div>
  );
};
