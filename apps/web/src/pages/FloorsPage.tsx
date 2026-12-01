import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Building2,
  Plus,
  Edit3,
  ArrowRightLeft,
  RefreshCw,
  X,
  BedDouble
} from "lucide-react";

interface FloorRoom {
  id: string;
  roomNumber: string;
  floor: number;
  roomTypeId: string;
  roomTypeName: string;
  status: "available" | "occupied" | "dirty" | "maintenance";
  isActive: boolean;
  baseRatePaise: number;
}

interface FloorItem {
  id: string;
  floorNumber: number;
  name: string;
  description: string;
  isActive: boolean;
  roomCount: number;
  rooms: FloorRoom[];
}

const formatINR = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function FloorsPage() {
  const navigate = useNavigate();
  const [floors, setFloors] = useState<FloorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Add / Rename Modal
  const [floorModalOpen, setFloorModalOpen] = useState(false);
  const [editingFloor, setEditingFloor] = useState<FloorItem | null>(null);
  const [floorNumberInput, setFloorNumberInput] = useState("3");
  const [floorNameInput, setFloorNameInput] = useState("");
  const [floorDescInput, setFloorDescInput] = useState("");

  // Assign Rooms Modal
  const [assignModalFloor, setAssignModalFloor] = useState<FloorItem | null>(null);
  const [selectedRoomIds, setSelectedRoomIds] = useState<string[]>([]);

  const showBanner = (type: "ok" | "err", text: string) => {
    setBanner({ type, text });
    setTimeout(() => setBanner(null), 5000);
  };

  const fetchFloors = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/floors");
      if (res.ok) {
        const data = await res.json();
        setFloors(data.floors || []);
      } else {
        showBanner("err", "Failed to load floors.");
      }
    } catch {
      showBanner("err", "Network error loading floors.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchFloors();
  }, []);

  const allRooms = useMemo(() => floors.flatMap(f => f.rooms), [floors]);

  const openAddFloor = () => {
    setEditingFloor(null);
    const maxNum = floors.reduce((m, f) => Math.max(m, f.floorNumber), 0);
    setFloorNumberInput(String(maxNum + 1));
    setFloorNameInput("");
    setFloorDescInput("");
    setFloorModalOpen(true);
  };

  const openRenameFloor = (f: FloorItem) => {
    setEditingFloor(f);
    setFloorNumberInput(String(f.floorNumber));
    setFloorNameInput(f.name);
    setFloorDescInput(f.description || "");
    setFloorModalOpen(true);
  };

  const handleSaveFloor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const url = editingFloor ? `/api/v1/floors/${editingFloor.id}` : "/api/v1/floors";
      const method = editingFloor ? "PATCH" : "POST";
      const body = editingFloor
        ? { name: floorNameInput.trim(), description: floorDescInput.trim() }
        : {
            floorNumber: Number(floorNumberInput),
            name: floorNameInput.trim(),
            description: floorDescInput.trim()
          };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to save floor.");
      } else {
        showBanner("ok", editingFloor ? `Floor renamed to "${floorNameInput}".` : `Floor ${floorNumberInput} created.`);
        setFloorModalOpen(false);
        fetchFloors();
      }
    } catch {
      showBanner("err", "Network error saving floor.");
    }
  };

  const openAssignModal = (f: FloorItem) => {
    setAssignModalFloor(f);
    setSelectedRoomIds([]);
  };

  const handleAssignRooms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalFloor || selectedRoomIds.length === 0) return;
    try {
      const res = await fetch(`/api/v1/floors/${assignModalFloor.floorNumber}/assign-rooms`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomIds: selectedRoomIds })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to assign rooms.");
      } else {
        showBanner("ok", `Assigned ${data.updatedCount} room(s) to ${assignModalFloor.name}.`);
        setAssignModalFloor(null);
        fetchFloors();
      }
    } catch {
      showBanner("err", "Network error assigning rooms.");
    }
  };

  const otherRooms = useMemo(() => {
    if (!assignModalFloor) return [];
    return allRooms.filter(r => r.floor !== assignModalFloor.floorNumber);
  }, [allRooms, assignModalFloor]);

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
                <Building2 size={22} className="text-[#2cbfa3]" />
                Floors &amp; Room Allocation
              </h1>
              <p className="text-xs text-white/75">
                Add or rename floors and assign rooms across levels
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={openAddFloor}
              className="px-3.5 py-2 bg-[#2cbfa3] hover:bg-[#24a88e] text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5"
            >
              <Plus size={15} />
              Add Floor
            </button>
            <button
              onClick={fetchFloors}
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
      <div className="max-w-6xl mx-auto px-4 mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Total Floors</div>
          <div className="text-xl font-bold text-[#14307a] mt-0.5">{floors.length}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Total Rooms</div>
          <div className="text-xl font-bold text-neutral-900 mt-0.5">{allRooms.length}</div>
        </div>
        {floors.slice(0, 2).map(f => (
          <div key={f.id} className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
            <div className="text-[11px] text-neutral-500 font-semibold uppercase truncate">
              {f.name}
            </div>
            <div className="text-xl font-bold text-[#2cbfa3] mt-0.5">{f.roomCount} Rooms</div>
          </div>
        ))}
      </div>

      {/* Floors List */}
      <div className="max-w-6xl mx-auto px-4 mt-4 space-y-4">
        {floors.map(floor => (
          <div
            key={floor.id}
            className="bg-white rounded-xl border border-neutral-200 shadow-xs overflow-hidden"
          >
            <div className="px-4 py-3 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#14307a] text-white text-[10px] font-bold uppercase">
                    Floor {floor.floorNumber}
                  </span>
                  <h2 className="text-sm md:text-base font-bold text-neutral-900">{floor.name}</h2>
                  <span className="text-xs text-neutral-500 font-semibold">
                    ({floor.roomCount} rooms)
                  </span>
                </div>
                {floor.description && (
                  <p className="text-xs text-neutral-500 mt-0.5">{floor.description}</p>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => openRenameFloor(floor)}
                  className="px-2.5 py-1.5 text-xs font-semibold bg-white border border-neutral-300 hover:bg-neutral-100 rounded-lg flex items-center gap-1"
                >
                  <Edit3 size={12} />
                  Rename
                </button>
                <button
                  onClick={() => openAssignModal(floor)}
                  className="px-2.5 py-1.5 text-xs font-semibold bg-[#14307a] hover:bg-[#0f245c] text-white rounded-lg flex items-center gap-1"
                >
                  <ArrowRightLeft size={12} />
                  Assign Rooms
                </button>
              </div>
            </div>

            <div className="p-4">
              {floor.rooms.length === 0 ? (
                <div className="py-6 text-center text-xs text-neutral-400">
                  No rooms assigned to this floor yet. Click &ldquo;Assign Rooms&rdquo; to move rooms here.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-7 gap-2.5">
                  {floor.rooms.map(r => {
                    const badgeCls =
                      r.status === "available"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                        : r.status === "occupied"
                          ? "border-blue-200 bg-blue-50 text-blue-900"
                          : r.status === "dirty"
                            ? "border-rose-200 bg-rose-50 text-rose-900"
                            : "border-amber-200 bg-amber-50 text-amber-900";
                    return (
                      <div
                        key={r.id}
                        className={`border rounded-lg p-2.5 flex flex-col justify-between gap-1 ${badgeCls} ${
                          !r.isActive ? "opacity-50" : ""
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-bold flex items-center gap-1">
                            <BedDouble size={13} />
                            {r.roomNumber}
                          </span>
                        </div>
                        <div className="text-[10px] font-medium truncate">{r.roomTypeName}</div>
                        <div className="flex items-center justify-between text-[10px] pt-1 border-t border-black/10">
                          <span className="uppercase font-bold">{r.status}</span>
                          <span className="font-mono">{formatINR(r.baseRatePaise)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Add / Rename Floor Modal */}
      {floorModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-sm overflow-hidden">
            <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
              <b className="text-sm">{editingFloor ? `Rename Floor ${editingFloor.floorNumber}` : "Add New Floor"}</b>
              <button onClick={() => setFloorModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveFloor} className="p-4 space-y-3 text-xs">
              {!editingFloor && (
                <div>
                  <label className="block font-semibold mb-1">Floor Number *</label>
                  <input
                    type="number"
                    value={floorNumberInput}
                    onChange={e => setFloorNumberInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  />
                </div>
              )}
              <div>
                <label className="block font-semibold mb-1">Floor Name *</label>
                <input
                  type="text"
                  value={floorNameInput}
                  onChange={e => setFloorNameInput(e.target.value)}
                  placeholder="e.g. Third Floor / Terrace"
                  className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  required
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Description (Optional)</label>
                <input
                  type="text"
                  value={floorDescInput}
                  onChange={e => setFloorDescInput(e.target.value)}
                  placeholder="e.g. Rooms 301 to 305"
                  className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => setFloorModalOpen(false)}
                  className="px-3 py-1.5 border border-neutral-300 rounded font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#14307a] text-white rounded font-semibold"
                >
                  Save Floor
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Rooms Modal */}
      {assignModalFloor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
              <b className="text-sm">Assign Rooms to {assignModalFloor.name}</b>
              <button onClick={() => setAssignModalFloor(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAssignRooms} className="p-4 space-y-3 text-xs">
              <p className="text-neutral-600">
                Select rooms from other floors to move onto <b>Floor {assignModalFloor.floorNumber}</b>:
              </p>
              {otherRooms.length === 0 ? (
                <div className="py-6 text-center text-neutral-400">
                  All rooms are already on this floor.
                </div>
              ) : (
                <div className="max-h-60 overflow-y-auto border border-neutral-200 rounded-lg divide-y divide-neutral-100">
                  {otherRooms.map(r => {
                    const checked = selectedRoomIds.includes(r.id);
                    return (
                      <label
                        key={r.id}
                        className="flex items-center justify-between px-3 py-2 hover:bg-neutral-50 cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={e => {
                              if (e.target.checked) {
                                setSelectedRoomIds(prev => [...prev, r.id]);
                              } else {
                                setSelectedRoomIds(prev => prev.filter(id => id !== r.id));
                              }
                            }}
                          />
                          <span className="font-bold">Room {r.roomNumber}</span>
                          <span className="text-neutral-500">({r.roomTypeName})</span>
                        </div>
                        <span className="text-[10px] text-neutral-400">Currently Floor {r.floor}</span>
                      </label>
                    );
                  })}
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => setAssignModalFloor(null)}
                  className="px-3 py-1.5 border border-neutral-300 rounded font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={selectedRoomIds.length === 0}
                  className="px-4 py-1.5 bg-[#14307a] text-white rounded font-semibold disabled:opacity-40"
                >
                  Move {selectedRoomIds.length} Room(s)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
