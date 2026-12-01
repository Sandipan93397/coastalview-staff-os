import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  BedDouble,
  Plus,
  Edit3,
  ShieldAlert,
  CheckCircle2,
  Power,
  RefreshCw,
  Search,
  Image as ImageIcon,
  Wrench,
  X
} from "lucide-react";

interface RoomItem {
  id: string;
  roomNumber: string;
  floor: number;
  roomTypeId: string;
  roomTypeName: string;
  status: "available" | "occupied" | "dirty" | "maintenance";
  baseRatePaise: number;
  customRatePaise: number | null;
  extraBedRatePaise: number;
  maxOccupancy: number;
  isActive: boolean;
  isBlocked: boolean;
  blockReason: string | null;
  amenities: string[];
  photos: string[];
  currentStay?: {
    guestName: string;
    mobile: string;
    checkInDate: string;
    checkOutDate: string;
  };
}

interface RoomTypeItem {
  id: string;
  name: string;
  baseRatePaise: number;
  baseOccupancy: number;
  maxOccupancy: number;
  extraBedRatePaise: number;
  description: string;
  amenities: string[];
  photos: string[];
  isActive: boolean;
  roomCount: number;
}

const formatINR = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function RoomsPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"rooms" | "types">("rooms");
  const [rooms, setRooms] = useState<RoomItem[]>([]);
  const [roomTypes, setRoomTypes] = useState<RoomTypeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Filters
  const [floorFilter, setFloorFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Room Modal (Add / Edit)
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomItem | null>(null);
  const [roomNumberInput, setRoomNumberInput] = useState("");
  const [roomFloorInput, setRoomFloorInput] = useState("1");
  const [roomTypeIdInput, setRoomTypeIdInput] = useState("");
  const [roomCustomRateRupees, setRoomCustomRateRupees] = useState("");
  const [roomAmenitiesText, setRoomAmenitiesText] = useState("");
  const [roomPhotoUrl, setRoomPhotoUrl] = useState("");
  const [roomPhotosList, setRoomPhotosList] = useState<string[]>([]);

  // Block Modal
  const [blockModalRoom, setBlockModalRoom] = useState<RoomItem | null>(null);
  const [blockReason, setBlockReason] = useState("");

  // Room Type Modal (Add / Edit)
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [editingType, setEditingType] = useState<RoomTypeItem | null>(null);
  const [typeName, setTypeName] = useState("");
  const [typeRateRupees, setTypeRateRupees] = useState("");
  const [typeExtraBedRupees, setTypeExtraBedRupees] = useState("500");
  const [typeBaseOcc, setTypeBaseOcc] = useState("2");
  const [typeMaxOcc, setTypeMaxOcc] = useState("3");
  const [typeDesc, setTypeDesc] = useState("");
  const [typeAmenitiesText, setTypeAmenitiesText] = useState("");
  const [typePhotoUrl, setTypePhotoUrl] = useState("");
  const [typePhotosList, setTypePhotosList] = useState<string[]>([]);

  const showBanner = (type: "ok" | "err", text: string) => {
    setBanner({ type, text });
    setTimeout(() => setBanner(null), 5000);
  };

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [rRes, tRes] = await Promise.all([
        fetch("/api/v1/rooms"),
        fetch("/api/v1/rooms/types")
      ]);
      if (rRes.ok) {
        const rData = await rRes.json();
        setRooms(rData.rooms || []);
      }
      if (tRes.ok) {
        const tData = await tRes.json();
        setRoomTypes(tData.roomTypes || []);
      }
    } catch {
      showBanner("err", "Failed to load rooms inventory.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const floors = useMemo(() => {
    const set = new Set(rooms.map(r => r.floor));
    return Array.from(set).sort((a, b) => a - b);
  }, [rooms]);

  const filteredRooms = useMemo(() => {
    return rooms.filter(r => {
      if (floorFilter !== "all" && String(r.floor) !== floorFilter) return false;
      if (statusFilter === "inactive" && r.isActive) return false;
      if (statusFilter !== "all" && statusFilter !== "inactive") {
        if (!r.isActive) return false;
        if (r.status !== statusFilter) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        if (
          !r.roomNumber.toLowerCase().includes(q) &&
          !r.roomTypeName.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [rooms, floorFilter, statusFilter, searchQuery]);

  const kpis = useMemo(() => {
    const active = rooms.filter(r => r.isActive);
    return {
      total: active.length,
      available: active.filter(r => r.status === "available").length,
      occupied: active.filter(r => r.status === "occupied").length,
      blocked: active.filter(r => r.status === "maintenance").length,
      inactive: rooms.filter(r => !r.isActive).length
    };
  }, [rooms]);

  const openAddRoom = () => {
    setEditingRoom(null);
    setRoomNumberInput("");
    setRoomFloorInput("1");
    setRoomTypeIdInput(roomTypes[0]?.id || "");
    setRoomCustomRateRupees("");
    setRoomAmenitiesText("");
    setRoomPhotosList([]);
    setRoomPhotoUrl("");
    setRoomModalOpen(true);
  };

  const openEditRoom = (room: RoomItem) => {
    setEditingRoom(room);
    setRoomNumberInput(room.roomNumber);
    setRoomFloorInput(String(room.floor));
    setRoomTypeIdInput(room.roomTypeId);
    setRoomCustomRateRupees(room.customRatePaise != null ? String(room.customRatePaise / 100) : "");
    setRoomAmenitiesText((room.amenities || []).join(", "));
    setRoomPhotosList(room.photos || []);
    setRoomPhotoUrl("");
    setRoomModalOpen(true);
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const amenities = roomAmenitiesText
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);
    const customRatePaise = roomCustomRateRupees.trim()
      ? Math.round(Number(roomCustomRateRupees) * 100)
      : null;

    const payload = {
      roomNumber: roomNumberInput.trim(),
      floor: Number(roomFloorInput) || 1,
      roomTypeId: roomTypeIdInput,
      customRatePaise,
      amenities,
      photos: roomPhotosList
    };

    try {
      const url = editingRoom ? `/api/v1/rooms/${editingRoom.id}` : "/api/v1/rooms";
      const method = editingRoom ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to save room.");
      } else {
        showBanner("ok", editingRoom ? `Room ${roomNumberInput} updated.` : `Room ${roomNumberInput} added.`);
        setRoomModalOpen(false);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error saving room.");
    }
  };

  const handleBlockRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockModalRoom) return;
    try {
      const res = await fetch(`/api/v1/rooms/${blockModalRoom.id}/block`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: blockReason })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Could not block room.");
      } else {
        showBanner("ok", `Room ${blockModalRoom.roomNumber} blocked for maintenance.`);
        setBlockModalRoom(null);
        setBlockReason("");
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error blocking room.");
    }
  };

  const handleUnblockRoom = async (room: RoomItem) => {
    try {
      const res = await fetch(`/api/v1/rooms/${room.id}/unblock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetStatus: "available" })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to unblock room.");
      } else {
        showBanner("ok", `Room ${room.roomNumber} is now available.`);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error unblocking room.");
    }
  };

  const handleToggleActive = async (room: RoomItem) => {
    const nextActive = !room.isActive;
    try {
      const res = await fetch(`/api/v1/rooms/${room.id}/deactivate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          isActive: nextActive,
          reason: nextActive ? "Reactivated by staff" : "Deactivated by staff"
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Could not update room active state.");
      } else {
        showBanner("ok", `Room ${room.roomNumber} ${nextActive ? "reactivated" : "deactivated"}.`);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error toggling room.");
    }
  };

  const openAddType = () => {
    setEditingType(null);
    setTypeName("");
    setTypeRateRupees("2500");
    setTypeExtraBedRupees("500");
    setTypeBaseOcc("2");
    setTypeMaxOcc("3");
    setTypeDesc("");
    setTypeAmenitiesText("AC, Wi-Fi, TV, Hot Water");
    setTypePhotosList([]);
    setTypePhotoUrl("");
    setTypeModalOpen(true);
  };

  const openEditType = (rt: RoomTypeItem) => {
    setEditingType(rt);
    setTypeName(rt.name);
    setTypeRateRupees(String(rt.baseRatePaise / 100));
    setTypeExtraBedRupees(String(rt.extraBedRatePaise / 100));
    setTypeBaseOcc(String(rt.baseOccupancy));
    setTypeMaxOcc(String(rt.maxOccupancy));
    setTypeDesc(rt.description || "");
    setTypeAmenitiesText((rt.amenities || []).join(", "));
    setTypePhotosList(rt.photos || []);
    setTypePhotoUrl("");
    setTypeModalOpen(true);
  };

  const handleSaveType = async (e: React.FormEvent) => {
    e.preventDefault();
    const amenities = typeAmenitiesText
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);
    const payload = {
      name: typeName.trim(),
      baseRatePaise: Math.round(Number(typeRateRupees) * 100),
      extraBedRatePaise: Math.round(Number(typeExtraBedRupees || "0") * 100),
      baseOccupancy: Number(typeBaseOcc) || 2,
      maxOccupancy: Number(typeMaxOcc) || 3,
      description: typeDesc.trim(),
      amenities,
      photos: typePhotosList
    };

    try {
      const url = editingType ? `/api/v1/rooms/types/${editingType.id}` : "/api/v1/rooms/types";
      const method = editingType ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to save room type.");
      } else {
        showBanner("ok", `Room type "${typeName}" saved.`);
        setTypeModalOpen(false);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error saving room type.");
    }
  };

  const handlePhotoFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setter(prev => [...prev, reader.result as string]);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="min-h-screen bg-[#f8f9fa] pb-12 font-sans text-neutral-800">
      {/* Header */}
      <div className="bg-[#14307a] text-white px-4 py-4 shadow-md">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/dashboard")}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition-all"
              title="Back to Dashboard"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h1 className="text-lg md:text-2xl font-bold flex items-center gap-2">
                <BedDouble size={22} className="text-[#b565c9]" />
                Rooms &amp; Room Types
              </h1>
              <p className="text-xs text-white/75">
                Manage rooms, tariffs, maintenance blocks, amenities &amp; photos
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={activeTab === "rooms" ? openAddRoom : openAddType}
              className="px-3.5 py-2 bg-[#e8825a] hover:bg-[#d9734b] text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5"
            >
              <Plus size={15} />
              {activeTab === "rooms" ? "Add Room" : "Add Room Type"}
            </button>
            <button
              onClick={fetchAll}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              title="Refresh"
            >
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
      </div>

      {/* Banner */}
      {banner && (
        <div
          className={`px-4 py-2.5 text-xs font-semibold border-b ${
            banner.type === "ok"
              ? "bg-emerald-50 border-emerald-300 text-emerald-800"
              : "bg-rose-50 border-rose-300 text-rose-800"
          }`}
        >
          <div className="max-w-6xl mx-auto flex items-center justify-between">
            <span>{banner.text}</span>
            <button onClick={() => setBanner(null)} className="underline ml-4">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="max-w-6xl mx-auto px-4 mt-4 grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Active Rooms</div>
          <div className="text-xl font-bold text-[#14307a] mt-0.5">{kpis.total}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Available</div>
          <div className="text-xl font-bold text-emerald-700 mt-0.5">{kpis.available}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Occupied</div>
          <div className="text-xl font-bold text-blue-700 mt-0.5">{kpis.occupied}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Blocked</div>
          <div className="text-xl font-bold text-amber-600 mt-0.5">{kpis.blocked}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs col-span-2 sm:col-span-1">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Deactivated</div>
          <div className="text-xl font-bold text-neutral-500 mt-0.5">{kpis.inactive}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="max-w-6xl mx-auto px-4 mt-4">
        <div className="flex border-b border-neutral-200 bg-white rounded-t-xl px-2">
          <button
            onClick={() => setActiveTab("rooms")}
            className={`px-4 py-3 text-xs font-semibold border-b-2 transition-all ${
              activeTab === "rooms"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/40"
                : "border-transparent text-neutral-500 hover:text-neutral-800"
            }`}
          >
            Rooms ({rooms.length})
          </button>
          <button
            onClick={() => setActiveTab("types")}
            className={`px-4 py-3 text-xs font-semibold border-b-2 transition-all ${
              activeTab === "types"
                ? "border-[#14307a] text-[#14307a] bg-blue-50/40"
                : "border-transparent text-neutral-500 hover:text-neutral-800"
            }`}
          >
            Room Types &amp; Rates ({roomTypes.length})
          </button>
        </div>

        <div className="bg-white rounded-b-xl border border-t-0 border-neutral-200 p-4 shadow-xs">
          {activeTab === "rooms" && (
            <div className="space-y-4">
              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[180px]">
                  <Search size={14} className="absolute left-3 top-2.5 text-neutral-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Search room # or type..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-neutral-300 rounded-lg"
                  />
                </div>
                <select
                  value={floorFilter}
                  onChange={e => setFloorFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                >
                  <option value="all">All Floors</option>
                  {floors.map(f => (
                    <option key={f} value={String(f)}>
                      Floor {f}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                >
                  <option value="all">All Statuses</option>
                  <option value="available">Available</option>
                  <option value="occupied">Occupied</option>
                  <option value="dirty">Dirty</option>
                  <option value="maintenance">Maintenance Blocked</option>
                  <option value="inactive">Deactivated</option>
                </select>
              </div>

              {/* Rooms Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {filteredRooms.map(room => {
                  const statusBadge = !room.isActive
                    ? "bg-neutral-200 text-neutral-600"
                    : room.status === "available"
                      ? "bg-emerald-100 text-emerald-800"
                      : room.status === "occupied"
                        ? "bg-blue-100 text-blue-800"
                        : room.status === "dirty"
                          ? "bg-rose-100 text-rose-800"
                          : "bg-amber-100 text-amber-800";

                  return (
                    <div
                      key={room.id}
                      className={`border rounded-xl p-3.5 flex flex-col justify-between gap-3 ${
                        !room.isActive
                          ? "bg-neutral-50 border-neutral-200 opacity-75"
                          : "bg-white border-neutral-200 shadow-2xs"
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-base font-bold text-neutral-900">
                                Room {room.roomNumber}
                              </span>
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-600">
                                Floor {room.floor}
                              </span>
                            </div>
                            <div className="text-xs text-neutral-500">{room.roomTypeName}</div>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${statusBadge}`}>
                            {!room.isActive ? "Inactive" : room.status}
                          </span>
                        </div>

                        <div className="flex items-center justify-between text-xs bg-neutral-50 px-2.5 py-1.5 rounded-lg">
                          <span className="text-neutral-500">Nightly Rate</span>
                          <span className="font-mono font-bold text-[#14307a]">
                            {formatINR(room.baseRatePaise)}
                            {room.customRatePaise != null && (
                              <span className="ml-1 text-[10px] text-amber-700 font-sans">(Custom)</span>
                            )}
                          </span>
                        </div>

                        {room.blockReason && room.status === "maintenance" && (
                          <div className="text-[11px] bg-amber-50 border border-amber-200 text-amber-800 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5">
                            <Wrench size={12} className="shrink-0" />
                            <span>{room.blockReason}</span>
                          </div>
                        )}

                        {room.currentStay && (
                          <div className="text-[11px] bg-blue-50 border border-blue-200 text-blue-900 px-2.5 py-1.5 rounded-lg">
                            Guest: <b>{room.currentStay.guestName}</b>
                          </div>
                        )}

                        {room.amenities.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {room.amenities.slice(0, 4).map((a, idx) => (
                              <span
                                key={idx}
                                className="px-1.5 py-0.5 bg-neutral-100 text-neutral-600 rounded text-[10px]"
                              >
                                {a}
                              </span>
                            ))}
                            {room.amenities.length > 4 && (
                              <span className="text-[10px] text-neutral-400">
                                +{room.amenities.length - 4}
                              </span>
                            )}
                          </div>
                        )}

                        {room.photos.length > 0 && (
                          <div className="flex items-center gap-1 text-[11px] text-neutral-500">
                            <ImageIcon size={12} />
                            <span>{room.photos.length} photo(s)</span>
                          </div>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-neutral-100">
                        <button
                          onClick={() => openEditRoom(room)}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded flex items-center gap-1"
                        >
                          <Edit3 size={11} />
                          Edit
                        </button>
                        {room.status === "maintenance" ? (
                          <button
                            onClick={() => handleUnblockRoom(room)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded flex items-center gap-1"
                          >
                            <CheckCircle2 size={11} />
                            Unblock
                          </button>
                        ) : (
                          <button
                            onClick={() => {
                              setBlockModalRoom(room);
                              setBlockReason("");
                            }}
                            disabled={room.status === "occupied"}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 rounded flex items-center gap-1 disabled:opacity-40"
                          >
                            <ShieldAlert size={11} />
                            Block
                          </button>
                        )}
                        <button
                          onClick={() => handleToggleActive(room)}
                          disabled={room.status === "occupied" && room.isActive}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded flex items-center gap-1 ml-auto disabled:opacity-40 ${
                            room.isActive
                              ? "bg-rose-50 hover:bg-rose-100 text-rose-700"
                              : "bg-emerald-50 hover:bg-emerald-100 text-emerald-700"
                          }`}
                        >
                          <Power size={11} />
                          {room.isActive ? "Deactivate" : "Activate"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {activeTab === "types" && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {roomTypes.map(rt => (
                <div
                  key={rt.id}
                  className="border border-neutral-200 rounded-xl p-4 bg-white flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-base font-bold text-neutral-900">{rt.name}</h3>
                        <p className="text-[11px] text-neutral-500">
                          {rt.roomCount} active room(s) • Max {rt.maxOccupancy} guests
                        </p>
                      </div>
                      <button
                        onClick={() => openEditType(rt)}
                        className="p-1.5 bg-neutral-100 hover:bg-neutral-200 rounded-lg text-neutral-700"
                        title="Edit Room Type"
                      >
                        <Edit3 size={14} />
                      </button>
                    </div>

                    {rt.description && <p className="text-xs text-neutral-600">{rt.description}</p>}

                    <div className="grid grid-cols-2 gap-2 bg-neutral-50 p-2.5 rounded-lg text-xs">
                      <div>
                        <span className="text-[10px] text-neutral-500 block">Base Rate</span>
                        <span className="font-mono font-bold text-[#14307a]">
                          {formatINR(rt.baseRatePaise)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] text-neutral-500 block">Extra Bed</span>
                        <span className="font-mono font-bold text-neutral-800">
                          {formatINR(rt.extraBedRatePaise)}
                        </span>
                      </div>
                    </div>

                    {rt.amenities.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {rt.amenities.map((a, i) => (
                          <span
                            key={i}
                            className="px-2 py-0.5 bg-blue-50 text-[#14307a] rounded text-[10px] font-medium"
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    )}

                    {rt.photos.length > 0 && (
                      <div className="flex gap-2 overflow-x-auto pt-1">
                        {rt.photos.map((src, i) => (
                          <img
                            key={i}
                            src={src}
                            alt={rt.name}
                            className="w-16 h-12 object-cover rounded border border-neutral-200 shrink-0"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Add / Edit Room Modal */}
      {roomModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
              <b className="text-sm">{editingRoom ? `Edit Room ${editingRoom.roomNumber}` : "Add New Room"}</b>
              <button onClick={() => setRoomModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveRoom} className="p-4 space-y-3 text-xs max-h-[80vh] overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Room Number *</label>
                  <input
                    type="text"
                    value={roomNumberInput}
                    onChange={e => setRoomNumberInput(e.target.value)}
                    placeholder="e.g. 210"
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Floor *</label>
                  <input
                    type="number"
                    value={roomFloorInput}
                    onChange={e => setRoomFloorInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Room Type *</label>
                  <select
                    value={roomTypeIdInput}
                    onChange={e => setRoomTypeIdInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  >
                    {roomTypes.map(rt => (
                      <option key={rt.id} value={rt.id}>
                        {rt.name} ({formatINR(rt.baseRatePaise)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Custom Rate (₹, optional)</label>
                  <input
                    type="number"
                    value={roomCustomRateRupees}
                    onChange={e => setRoomCustomRateRupees(e.target.value)}
                    placeholder="Use type default"
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Amenities (comma-separated)</label>
                <input
                  type="text"
                  value={roomAmenitiesText}
                  onChange={e => setRoomAmenitiesText(e.target.value)}
                  placeholder="AC, Sea View, Balcony, Wi-Fi"
                  className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                />
              </div>

              <div>
                <label className="block font-semibold mb-1">Photos</label>
                <div className="flex gap-2 mb-2">
                  <input
                    type="url"
                    value={roomPhotoUrl}
                    onChange={e => setRoomPhotoUrl(e.target.value)}
                    placeholder="Paste photo URL..."
                    className="flex-1 px-2.5 py-1.5 border border-neutral-300 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (roomPhotoUrl.trim()) {
                        setRoomPhotosList(prev => [...prev, roomPhotoUrl.trim()]);
                        setRoomPhotoUrl("");
                      }
                    }}
                    className="px-2.5 py-1.5 bg-neutral-100 rounded font-semibold"
                  >
                    Add
                  </button>
                </div>
                <input
                  type="file"
                  accept="image/*"
                  onChange={e => handlePhotoFileUpload(e, setRoomPhotosList)}
                  className="text-[11px]"
                />
                {roomPhotosList.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {roomPhotosList.map((src, i) => (
                      <div key={i} className="relative">
                        <img src={src} alt="Room" className="w-14 h-10 object-cover rounded border" />
                        <button
                          type="button"
                          onClick={() => setRoomPhotosList(prev => prev.filter((_, idx) => idx !== i))}
                          className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full w-4 h-4 text-[10px] flex items-center justify-center"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => setRoomModalOpen(false)}
                  className="px-3 py-1.5 border border-neutral-300 rounded font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#14307a] text-white rounded font-semibold"
                >
                  Save Room
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Block Room Modal */}
      {blockModalRoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden">
            <div className="bg-amber-600 text-white px-4 py-3 flex items-center justify-between">
              <b className="text-sm">Block Room {blockModalRoom.roomNumber}</b>
              <button onClick={() => setBlockModalRoom(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleBlockRoom} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Maintenance Reason *</label>
                <input
                  type="text"
                  value={blockReason}
                  onChange={e => setBlockReason(e.target.value)}
                  placeholder="e.g. AC servicing / Plumbing leak"
                  className="w-full px-2.5 py-2 border border-neutral-300 rounded"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBlockModalRoom(null)}
                  className="px-3 py-1.5 border border-neutral-300 rounded font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-amber-600 text-white rounded font-semibold"
                >
                  Block Room
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Room Type Modal */}
      {typeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
              <b className="text-sm">{editingType ? `Edit ${editingType.name}` : "Add Room Type"}</b>
              <button onClick={() => setTypeModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveType} className="p-4 space-y-3 text-xs max-h-[80vh] overflow-y-auto">
              <div>
                <label className="block font-semibold mb-1">Room Type Name *</label>
                <input
                  type="text"
                  value={typeName}
                  onChange={e => setTypeName(e.target.value)}
                  placeholder="e.g. Sea View Deluxe"
                  className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Base Rate (₹) *</label>
                  <input
                    type="number"
                    value={typeRateRupees}
                    onChange={e => setTypeRateRupees(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Extra Bed Rate (₹)</label>
                  <input
                    type="number"
                    value={typeExtraBedRupees}
                    onChange={e => setTypeExtraBedRupees(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Base Occupancy</label>
                  <input
                    type="number"
                    value={typeBaseOcc}
                    onChange={e => setTypeBaseOcc(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Max Occupancy</label>
                  <input
                    type="number"
                    value={typeMaxOcc}
                    onChange={e => setTypeMaxOcc(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Description</label>
                <input
                  type="text"
                  value={typeDesc}
                  onChange={e => setTypeDesc(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Amenities (comma-separated)</label>
                <input
                  type="text"
                  value={typeAmenitiesText}
                  onChange={e => setTypeAmenitiesText(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Photos</label>
                <div className="flex gap-2 mb-2">
                  <input
                    type="url"
                    value={typePhotoUrl}
                    onChange={e => setTypePhotoUrl(e.target.value)}
                    placeholder="Paste photo URL..."
                    className="flex-1 px-2.5 py-1.5 border border-neutral-300 rounded"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (typePhotoUrl.trim()) {
                        setTypePhotosList(prev => [...prev, typePhotoUrl.trim()]);
                        setTypePhotoUrl("");
                      }
                    }}
                    className="px-2.5 py-1.5 bg-neutral-100 rounded font-semibold"
                  >
                    Add
                  </button>
                </div>
                <input
                  type="file"
                  accept="image/*"
                  onChange={e => handlePhotoFileUpload(e, setTypePhotosList)}
                  className="text-[11px]"
                />
                {typePhotosList.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {typePhotosList.map((src, i) => (
                      <div key={i} className="relative">
                        <img src={src} alt="Type" className="w-14 h-10 object-cover rounded border" />
                        <button
                          type="button"
                          onClick={() => setTypePhotosList(prev => prev.filter((_, idx) => idx !== i))}
                          className="absolute -top-1 -right-1 bg-rose-600 text-white rounded-full w-4 h-4 text-[10px] flex items-center justify-center"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => setTypeModalOpen(false)}
                  className="px-3 py-1.5 border border-neutral-300 rounded font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#14307a] text-white rounded font-semibold"
                >
                  Save Room Type
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
