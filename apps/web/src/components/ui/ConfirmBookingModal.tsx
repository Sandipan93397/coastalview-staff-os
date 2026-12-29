import React, { useState, useEffect } from "react";
import { Dialog } from "./Dialog";
import { Button } from "./Button";
import { GstToggleControl } from "./GstToggleControl";
import {
  formatPaiseToINR,
  GstRateMode,
  parseGstOverridePercent,
  resolveAccommodationGstRateFromTariff
} from "@coastal-view/shared";
import { CheckCircle2, Sparkles, AlertTriangle, BedDouble } from "lucide-react";

export interface PendingBookingForConfirm {
  id: string;
  reference: string;
  guestName: string;
  guestMobile: string;
  guestEmail?: string;
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  requestedRoomTypeId: string;
  requestedRoomTypeName: string;
  quotedTotalPaise: number;
  advancePaidPaise?: number;
  suggestedRoomNumber?: string;
}

interface PickerRoom {
  id: string;
  roomNumber: string;
  floor: number;
  roomTypeId: string;
  roomTypeName: string;
  baseRatePaise: number;
  selectable: boolean;
  reason: string | null;
}

interface ConfirmBookingModalProps {
  open: boolean;
  booking: PendingBookingForConfirm | null;
  onClose: () => void;
  onConfirmed: (result: { summary: string; alerts?: any[]; roomNumber?: string }) => void;
}

export const ConfirmBookingModal: React.FC<ConfirmBookingModalProps> = ({
  open,
  booking,
  onClose,
  onConfirmed
}) => {
  const [rooms, setRooms] = useState<PickerRoom[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [selectedRoomId, setSelectedRoomId] = useState<string>("");
  const [roomChangeReason, setRoomChangeReason] = useState<string>("");
  const [note, setNote] = useState<string>("");
  const [gstRateMode, setGstRateMode] = useState<GstRateMode>("auto");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRooms = async () => {
    if (!booking) return;
    setLoadingRooms(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/calendar/available-rooms?checkInDate=${encodeURIComponent(booking.checkInDate)}&checkOutDate=${encodeURIComponent(booking.checkOutDate)}`
      );
      if (!res.ok) throw new Error("Failed to load available rooms");
      const data = await res.json();
      setRooms(data.rooms || []);
      // Pre-select suggested room if selectable
      const available = (data.rooms || []).filter((r: PickerRoom) => r.selectable);
      const suggested = available.find((r: PickerRoom) => r.roomNumber === booking.suggestedRoomNumber);
      if (suggested) {
        setSelectedRoomId(suggested.id);
      } else {
        setSelectedRoomId("");
      }
    } catch (err: any) {
      setError(err.message || "Could not load rooms");
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    if (open && booking) {
      setSelectedRoomId("");
      setRoomChangeReason("");
      setNote("");
      setGstRateMode("auto");
      setError(null);
      loadRooms();
    }
  }, [open, booking?.id]);

  if (!booking) return null;

  const selectedRoom = rooms.find(r => r.id === selectedRoomId);
  const isDifferentRoomType = selectedRoom && selectedRoom.roomTypeId !== booking.requestedRoomTypeId;

  // Recalculate price with GST toggle (With GST / Without GST)
  const computeRecalculatedTotal = (room: PickerRoom | undefined): number => {
    const nights = Math.max(1, booking.nights);
    if (room) {
      const subtotal = room.baseRatePaise * nights;
      if (gstRateMode === "0") {
        return room.roomTypeId === booking.requestedRoomTypeId
          ? Math.round(subtotal)
          : subtotal;
      }
      const gstRate = resolveAccommodationGstRateFromTariff(room.baseRatePaise, gstRateMode) / 100;
      if (room.roomTypeId === booking.requestedRoomTypeId && gstRateMode === "auto") {
        return booking.quotedTotalPaise;
      }
      return Math.round(subtotal * (1 + gstRate));
    }
    return gstRateMode === "0" ? Math.round(booking.quotedTotalPaise / 1.05) : booking.quotedTotalPaise;
  };

  const finalPricePaise = computeRecalculatedTotal(selectedRoom);

  const handleAutoPick = () => {
    const selectable = rooms.filter(r => r.selectable);
    if (selectable.length === 0) {
      setError("No rooms are available for the entire stay.");
      return;
    }
    const exactMatch = selectable.find(r => r.roomTypeId === booking.requestedRoomTypeId);
    setSelectedRoomId((exactMatch || selectable[0]).id);
    setError(null);
  };

  const handleConfirm = async () => {
    if (!selectedRoomId) {
      setError("Please pick an available room for the entire stay.");
      return;
    }
    if (isDifferentRoomType && !roomChangeReason.trim()) {
      setError("Please provide a reason for upgrading or downgrading the room type.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/calendar/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: booking.id,
          roomId: selectedRoomId,
          roomChangeReason: isDifferentRoomType ? roomChangeReason.trim() : undefined,
          finalPricePaise,
          gstRateMode,
          gstOverridePercent: parseGstOverridePercent(gstRateMode),
          note: note.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to confirm booking");
        if (res.status === 409) {
          await loadRooms(); // Refresh picker if another staff took the room
        }
        return;
      }
      onConfirmed({
        summary: data.summary || `Room ${data.roomNumber || selectedRoom?.roomNumber} confirmed for ${booking.guestName} (${booking.checkInDate} to ${booking.checkOutDate})`,
        alerts: data.alerts || [],
        roomNumber: data.roomNumber || selectedRoom?.roomNumber
      });
    } catch (err: any) {
      setError(err.message || "Network error confirming booking");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog isOpen={open} onClose={onClose} title={`Confirm Website Booking · ${booking.reference}`}>
      <div className="space-y-4 text-xs">
        {/* Guest & Stay Summary */}
        <div className="bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-lg p-3 grid grid-cols-2 gap-2">
          <div>
            <div className="text-[10px] uppercase font-bold text-[#6b7468]">Guest</div>
            <div className="font-bold text-sm text-[#14307a]">{booking.guestName}</div>
            <div className="text-[11px] text-[#6b7468]">{booking.guestMobile}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-[#6b7468]">Stay Dates</div>
            <div className="font-bold text-[#1b2a22]">{booking.checkInDate} → {booking.checkOutDate}</div>
            <div className="text-[11px] text-[#6b7468]">{booking.nights} night(s) · {booking.requestedRoomTypeName}</div>
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-[#6b7468]">
              {gstRateMode === "0" ? "Total (Without GST)" : "Total (With GST)"}
            </div>
            <div className="font-black text-sm text-emerald-800">{formatPaiseToINR(finalPricePaise)}</div>
            {isDifferentRoomType && (
              <div className="text-[10px] text-amber-700 font-semibold">
                Recalculated from {formatPaiseToINR(booking.quotedTotalPaise)}
              </div>
            )}
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-[#6b7468]">Advance Paid</div>
            <div className="font-bold text-[#1b2a22]">
              {booking.advancePaidPaise ? formatPaiseToINR(booking.advancePaidPaise) : "₹0 (Pay at hotel)"}
            </div>
            {booking.suggestedRoomNumber && (
              <div className="text-[10px] text-amber-700 font-semibold">
                Suggestion only: Room {booking.suggestedRoomNumber}
              </div>
            )}
          </div>
        </div>

        {/* Room Picker Header */}
        <div className="flex items-center justify-between">
          <div className="font-bold text-[#14307a] flex items-center gap-1.5">
            <BedDouble size={15} /> Pick Room Free for Entire Stay ({booking.checkInDate} to {booking.checkOutDate})
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={handleAutoPick} className="text-[11px] py-1 px-2.5 flex items-center gap-1">
            <Sparkles size={12} /> Auto-pick Best Room
          </Button>
        </div>

        {/* Room Grid (No free-text room numbers) */}
        {loadingRooms ? (
          <div className="p-6 text-center text-[#6b7468]">Checking room availability across all 16 rooms…</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-60 overflow-y-auto p-1">
            {rooms.map(room => {
              const isSelected = selectedRoomId === room.id;
              const isSuggested = room.roomNumber === booking.suggestedRoomNumber;
              return (
                <button
                  key={room.id}
                  type="button"
                  disabled={!room.selectable}
                  onClick={() => setSelectedRoomId(room.id)}
                  className={`p-2 rounded-lg border text-left transition-all ${
                    !room.selectable
                      ? "bg-neutral-100 border-neutral-200 text-neutral-400 cursor-not-allowed opacity-70"
                      : isSelected
                      ? "bg-[#14307a] border-[#14307a] text-white shadow-sm"
                      : "bg-white border-[#e1d8c6] hover:border-[#14307a] text-[#1b2a22] cursor-pointer"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-black text-sm">Rm {room.roomNumber}</span>
                    {isSuggested && room.selectable && (
                      <span className={`text-[9px] px-1 rounded font-bold ${isSelected ? "bg-amber-300 text-amber-950" : "bg-amber-100 text-amber-800"}`}>
                        Suggested
                      </span>
                    )}
                  </div>
                  <div className={`text-[10px] truncate ${isSelected ? "text-blue-100" : "text-[#6b7468]"}`}>
                    {room.roomTypeName}
                  </div>
                  {!room.selectable && (
                    <div className="text-[9px] font-bold text-red-600 mt-0.5 truncate" title={room.reason || "Unavailable"}>
                      {room.reason || "Unavailable"}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* Upgrade / Downgrade Reason */}
        {isDifferentRoomType && (
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 space-y-1.5">
            <label className="block font-bold text-amber-900 text-[11px]">
              Room Type Changed ({booking.requestedRoomTypeName} → {selectedRoom?.roomTypeName}) — Reason Required *
            </label>
            <input
              type="text"
              value={roomChangeReason}
              onChange={e => setRoomChangeReason(e.target.value)}
              placeholder="e.g., Complimentary upgrade, requested room type full…"
              className="w-full px-2.5 py-1.5 border border-amber-300 rounded bg-white text-xs"
            />
          </div>
        )}

        <GstToggleControl
          value={gstRateMode}
          onChange={setGstRateMode}
          perNightPaise={selectedRoom?.baseRatePaise}
          label="Booking GST Option"
          compact
        />

        <div>
          <label className="block font-semibold text-[#6b7468] mb-1">Confirmation Note (optional)</label>
          <input
            type="text"
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="Special check-in notes for reception & housekeeping…"
            className="w-full px-2.5 py-1.5 border border-[#e1d8c6] rounded bg-white text-xs"
          />
        </div>

        {error && (
          <div className="bg-red-50 border border-red-300 text-red-800 p-2.5 rounded-lg flex items-start gap-2 font-semibold">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-[#e1d8c6]">
          <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
            Close
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={submitting || !selectedRoomId}
            className="bg-emerald-700 hover:bg-emerald-800 text-white flex items-center gap-1.5"
          >
            <CheckCircle2 size={14} />
            {submitting ? "Confirming…" : "Confirm & Allocate Room"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
};
