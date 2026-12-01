import React, { useState, useEffect } from "react";
import { RoomDTO, formatPaiseToINR } from "@coastal-view/shared";
import { Dialog } from "./Dialog";
import { Button } from "./Button";
import { Search, Sparkles, AlertTriangle, CheckCircle, ShieldCheck } from "lucide-react";

export interface RoomPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (selectedRooms: RoomDTO[]) => void;
  currentAllocatedRoomIds?: string[];
  filterRoomTypeId?: string;
  filterRoomTypeName?: string;
  isReservationAssignment?: boolean;
}

export const RoomPickerModal: React.FC<RoomPickerModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  currentAllocatedRoomIds = [],
  filterRoomTypeId,
  filterRoomTypeName,
  isReservationAssignment = false
}) => {
  const [rooms, setRooms] = useState<RoomDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Selection & Filters
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [floorFilter, setFloorFilter] = useState<number | "all">("all");
  const [typeFilter, setTypeFilter] = useState<string>(filterRoomTypeId || "all");
  const [pickerSearch, setPickerSearch] = useState<string>("");

  // Upgrade/Downgrade Guard State
  const [upgradeWarning, setUpgradeWarning] = useState<string | null>(null);
  const [upgradeReason, setUpgradeReason] = useState<string>("");
  const [managerApproved, setManagerApproved] = useState<boolean>(false);
  const [pendingSelection, setPendingSelection] = useState<RoomDTO | null>(null);

  const loadRooms = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch("/api/v1/rooms");
      if (res.ok) {
        const data = await res.json();
        setRooms(data.rooms || []);
      } else {
        setError("Failed to load live room inventory from server.");
      }
    } catch {
      setError("Network error: Unable to load room inventory.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadRooms();
      setSelectedIds([...currentAllocatedRoomIds]);
      setTypeFilter(filterRoomTypeId || "all");
      setUpgradeWarning(null);
      setUpgradeReason("");
      setManagerApproved(false);
      setPendingSelection(null);
    }
  }, [isOpen, filterRoomTypeId]);

  if (!isOpen) return null;

  // Available room types
  const roomTypes = Array.from(new Set(rooms.map(r => JSON.stringify({ id: r.roomTypeId, name: r.roomTypeName }))))
    .map(s => JSON.parse(s) as { id: string; name: string });

  // Handle Room Click
  const handleToggleRoom = (room: RoomDTO) => {
    // Only available (clean) rooms can be selected
    if (room.status !== "available") return;

    // Check if this is a reservation assignment with a different room type (Upgrade/Downgrade)
    if (isReservationAssignment && filterRoomTypeId && room.roomTypeId !== filterRoomTypeId) {
      setPendingSelection(room);
      setUpgradeWarning(
        `Room ${room.roomNumber} is a "${room.roomTypeName}", but reservation is for "${filterRoomTypeName || "Standard"}".`
      );
      return;
    }

    setSelectedIds(prev => {
      if (prev.includes(room.id)) {
        return prev.filter(id => id !== room.id);
      } else {
        return [...prev, room.id];
      }
    });
  };

  // Confirm Upgrade/Downgrade Dialog Action
  const handleApproveUpgrade = () => {
    if (!pendingSelection) return;
    if (!upgradeReason.trim()) {
      alert("Please enter a reason for the room type change (upgrade/downgrade).");
      return;
    }
    if (!managerApproved) {
      alert("Manager approval checkbox must be confirmed.");
      return;
    }

    setSelectedIds(prev => [...prev.filter(id => id !== pendingSelection.id), pendingSelection.id]);
    setPendingSelection(null);
    setUpgradeWarning(null);
  };

  // Auto-Suggest Best Free Room
  const handleAutoSuggest = () => {
    // Find free rooms matching the active type filter
    const targetType = typeFilter !== "all" ? typeFilter : (filterRoomTypeId || undefined);
    const freeRooms = rooms.filter(r =>
      r.status === "available" &&
      !selectedIds.includes(r.id) &&
      (!targetType || r.roomTypeId === targetType)
    );

    if (freeRooms.length === 0) {
      alert("No additional clean, available rooms match the selected criteria.");
      return;
    }

    // Pick the first clean available room
    const bestRoom = freeRooms[0];
    setSelectedIds(prev => [...prev, bestRoom.id]);
  };

  const handleConfirm = () => {
    const selectedRoomObjs = rooms.filter(r => selectedIds.includes(r.id));
    onConfirm(selectedRoomObjs);
    onClose();
  };

  // Filtered rooms to render inside picker
  const filteredRooms = rooms.filter(r => {
    if (floorFilter !== "all" && r.floor !== floorFilter) return false;
    if (typeFilter !== "all" && r.roomTypeId !== typeFilter) return false;
    if (pickerSearch.trim() && !r.roomNumber.toLowerCase().includes(pickerSearch.trim().toLowerCase())) return false;
    return true;
  });

  const floor1Rooms = filteredRooms.filter(r => r.floor === 1);
  const floor2Rooms = filteredRooms.filter(r => r.floor === 2);

  const selectedRoomObjs = rooms.filter(r => selectedIds.includes(r.id));

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        isReservationAssignment
          ? `Choose Room for Reservation (${filterRoomTypeName || "Room"})`
          : "Choose Rooms to Allocate (16 Rooms Across 2 Floors)"
      }
      maxWidth="xl"
    >
      <div className="space-y-4 text-xs">
        {/* Error State */}
        {error && (
          <div className="bg-red-50 text-red-700 p-3 rounded-lg border border-red-200 flex justify-between items-center">
            <span>{error}</span>
            <Button size="sm" variant="muted" onClick={loadRooms}>
              Retry
            </Button>
          </div>
        )}

        {/* Upgrade / Downgrade Approval Warning Box */}
        {upgradeWarning && pendingSelection && (
          <div className="bg-amber-50 border-2 border-amber-400 p-4 rounded-xl space-y-3 animate-in fade-in">
            <div className="flex items-center gap-2 text-amber-900 font-bold text-sm">
              <AlertTriangle className="text-amber-600 w-5 h-5 flex-shrink-0" />
              <span>Room Type Change (Upgrade / Downgrade Authorization)</span>
            </div>
            <p className="text-amber-800 text-xs">
              {upgradeWarning} Tonight&apos;s rate will adjust to{" "}
              <b className="font-mono text-neutral-900">{formatPaiseToINR(pendingSelection.baseRatePaise)}</b>/night.
            </p>
            <div className="space-y-2">
              <div>
                <label className="block text-neutral-700 font-semibold mb-1">
                  Reason for Upgrade / Downgrade:
                </label>
                <input
                  type="text"
                  placeholder="e.g. Complimentary honeymoon upgrade, or Deluxe unavailable"
                  value={upgradeReason}
                  onChange={(e) => setUpgradeReason(e.target.value)}
                  className="w-full px-3 py-1.5 bg-white border border-amber-300 rounded-lg text-xs"
                />
              </div>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-neutral-800 pt-1">
                <input
                  type="checkbox"
                  checked={managerApproved}
                  onChange={(e) => setManagerApproved(e.target.checked)}
                  className="rounded text-blue-600 w-4 h-4"
                />
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>Authorized by Manager on Duty</span>
              </label>
            </div>
            <div className="flex gap-2 pt-2">
              <Button
                variant="primary"
                size="sm"
                onClick={handleApproveUpgrade}
                className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
              >
                Confirm Room Type Change
              </Button>
              <Button
                variant="muted"
                size="sm"
                onClick={() => {
                  setPendingSelection(null);
                  setUpgradeWarning(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {/* Filter Controls Bar */}
        <div className="bg-[#f8f9fa] p-3 rounded-xl border border-[#e1d8c6] flex flex-wrap gap-2.5 items-center justify-between">
          <div className="flex flex-wrap gap-2 items-center flex-1">
            {/* Floor filter */}
            <select
              value={floorFilter}
              onChange={(e) => setFloorFilter(e.target.value === "all" ? "all" : Number(e.target.value))}
              className="bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 font-semibold text-xs text-gray-800"
            >
              <option value="all">All Floors</option>
              <option value="1">1st Floor (101–107)</option>
              <option value="2">2nd Floor (201–209)</option>
            </select>

            {/* Room type filter */}
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="bg-white border border-gray-300 rounded-lg px-2.5 py-1.5 font-semibold text-xs text-gray-800"
            >
              <option value="all">All Room Types</option>
              {roomTypes.map(rt => (
                <option key={rt.id} value={rt.id}>{rt.name}</option>
              ))}
            </select>

            {/* Room number search filter */}
            <div className="relative min-w-[140px]">
              <Search size={13} className="absolute left-2.5 top-2.5 text-gray-400" />
              <input
                type="text"
                placeholder="Search room #…"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                className="w-full pl-7 pr-2 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
              />
            </div>
          </div>

          {/* Auto-suggest Button */}
          <Button
            size="sm"
            variant="primary"
            onClick={handleAutoSuggest}
            className="bg-emerald-700 hover:bg-emerald-800 text-white flex items-center gap-1.5 text-xs shadow-xs"
          >
            <Sparkles className="w-3.5 h-3.5" />
            {isReservationAssignment ? "Auto-Assign Room" : "Auto-Suggest Free Room"}
          </Button>
        </div>

        {/* Legend */}
        <div className="flex gap-3 text-[11px] text-gray-600 flex-wrap px-1">
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-emerald-600 inline-block"></span>
            <b>Available (Selectable)</b>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-blue-600 inline-block"></span>
            <span>Occupied (Locked)</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-red-600 inline-block"></span>
            <span>Dirty (Needs Cleaning)</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-amber-600 inline-block"></span>
            <span>Maintenance</span>
          </span>
        </div>

        {/* Visual Room Grid by Floor */}
        <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-1">
          {/* Floor 1 Section */}
          {floor1Rooms.length > 0 && (
            <div>
              <div className="text-xs font-bold text-gray-700 mb-2 border-b pb-1 flex justify-between">
                <span>1st Floor (101–107)</span>
                <span className="font-normal text-gray-500">Deluxe Rooms · ₹2,500/night</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                {floor1Rooms.map(room => renderRoomButton(room))}
              </div>
            </div>
          )}

          {/* Floor 2 Section */}
          {floor2Rooms.length > 0 && (
            <div>
              <div className="text-xs font-bold text-gray-700 mb-2 border-b pb-1 flex justify-between">
                <span>2nd Floor (201–209)</span>
                <span className="font-normal text-gray-500">Executive Suites · ₹3,000/night</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                {floor2Rooms.map(room => renderRoomButton(room))}
              </div>
            </div>
          )}

          {filteredRooms.length === 0 && !loading && (
            <div className="text-center py-8 text-gray-500 text-xs">
              No rooms match your filter criteria. Try clearing the search or filters above.
            </div>
          )}
        </div>

        {/* Bottom Footer: Selected Summary & Actions */}
        <div className="bg-[#f0f7ff] p-3.5 rounded-xl border border-blue-200 flex flex-wrap items-center justify-between gap-3 pt-3">
          <div>
            <span className="text-xs font-bold text-blue-950 block">
              {selectedIds.length === 0 ? "No rooms selected" : `${selectedIds.length} Room(s) Selected:`}
            </span>
            <span className="text-xs text-blue-800">
              {selectedRoomObjs.length > 0
                ? selectedRoomObjs.map(r => `Room ${r.roomNumber} (${r.roomTypeName})`).join(", ")
                : "Click an available green room above to select"}
            </span>
          </div>

          <div className="flex gap-2">
            <Button size="sm" variant="muted" onClick={onClose}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={selectedIds.length === 0}
              onClick={handleConfirm}
              className="bg-[#14307a] hover:bg-blue-900 text-white font-bold flex items-center gap-1.5 shadow-xs"
            >
              <CheckCircle className="w-4 h-4" />
              Confirm {selectedIds.length > 0 ? `(${selectedIds.length})` : ""}
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );

  // Helper to render individual room tile
  function renderRoomButton(room: RoomDTO) {
    const isSelected = selectedIds.includes(room.id);
    const isAvailable = room.status === "available";

    // Style card based on status & selection
    let bgStyle = "bg-white border-gray-200 opacity-60 cursor-not-allowed";
    let badgeText = room.status.toUpperCase();
    let badgeColor = "bg-gray-200 text-gray-700";

    if (room.status === "available") {
      if (isSelected) {
        bgStyle = "bg-emerald-50 border-2 border-emerald-600 shadow-md ring-2 ring-emerald-400";
        badgeText = "✔ SELECTED";
        badgeColor = "bg-emerald-600 text-white";
      } else {
        bgStyle = "bg-white border border-emerald-400 hover:border-emerald-600 hover:shadow-xs cursor-pointer";
        badgeText = "AVAILABLE";
        badgeColor = "bg-emerald-100 text-emerald-800";
      }
    } else if (room.status === "occupied") {
      bgStyle = "bg-blue-50/50 border border-blue-200 opacity-75 cursor-not-allowed";
      badgeText = "OCCUPIED";
      badgeColor = "bg-blue-600 text-white";
    } else if (room.status === "dirty") {
      bgStyle = "bg-red-50/50 border border-red-200 opacity-75 cursor-not-allowed";
      badgeText = "DIRTY";
      badgeColor = "bg-red-600 text-white";
    } else if (room.status === "maintenance") {
      bgStyle = "bg-amber-50/50 border border-amber-200 opacity-75 cursor-not-allowed";
      badgeText = "MAINTENANCE";
      badgeColor = "bg-amber-600 text-white";
    } else if (room.status === "blocked") {
      bgStyle = "bg-gray-100 border border-gray-300 opacity-60 cursor-not-allowed";
      badgeText = "BLOCKED";
      badgeColor = "bg-gray-500 text-white";
    }

    return (
      <button
        key={room.id}
        type="button"
        disabled={!isAvailable}
        onClick={() => handleToggleRoom(room)}
        className={`p-2.5 rounded-xl flex flex-col justify-between text-left transition-all ${bgStyle} min-h-[76px] relative`}
      >
        <div>
          <div className="flex justify-between items-start mb-0.5">
            <span className="font-extrabold text-sm text-neutral-900 font-mono">
              {room.roomNumber}
            </span>
            <span className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded uppercase ${badgeColor}`}>
              {badgeText}
            </span>
          </div>
          <div className="text-[10px] text-gray-500 font-medium truncate">
            {room.roomTypeName}
          </div>
        </div>

        <div className="text-[10px] font-bold text-emerald-700 font-mono mt-1">
          {formatPaiseToINR(room.baseRatePaise)}/nt
        </div>
      </button>
    );
  }
};
