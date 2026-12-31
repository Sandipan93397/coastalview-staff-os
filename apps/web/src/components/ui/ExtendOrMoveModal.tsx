import React, { useEffect, useState } from "react";
import { RoomDTO, formatPaiseToINR } from "@coastal-view/shared";
import { useAuth } from "../../context/AuthContext";
import { Button } from "./Button";
import {
  SplitPaymentControl,
  SplitPaymentDraft,
  EMPTY_SPLIT_DRAFT,
  parseSplitDraftPaise
} from "./SplitPaymentControl";
import { X, Calendar, Clock, ArrowRightLeft, AlertTriangle, CheckCircle2, Sparkles } from "lucide-react";

interface ExtendOrMoveModalProps {
  isOpen: boolean;
  room: RoomDTO | null;
  initialTab?: "extend" | "move";
  onClose: () => void;
  onSuccess: (message: string) => void;
  onOpenCheckout?: (roomNumber: string) => void;
}

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export const ExtendOrMoveModal: React.FC<ExtendOrMoveModalProps> = ({
  isOpen,
  room,
  initialTab = "extend",
  onClose,
  onSuccess,
  onOpenCheckout
}) => {
  const { user } = useAuth();
  const isManagerOrOwner = user?.role === "owner" || user?.role === "manager";

  const [activeTab, setActiveTab] = useState<"extend" | "move">(initialTab);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Tab 1: Extend State
  const [extMode, setExtMode] = useState<"date" | "time" | "hours">("date");
  const [newCheckOutDate, setNewCheckOutDate] = useState("");
  const [newCheckOutTime, setNewCheckOutTime] = useState("09:30");
  const [extraHours, setExtraHours] = useState("2");
  const [manualPriceRs, setManualPriceRs] = useState("");
  const [priceOverrideReason, setPriceOverrideReason] = useState("");
  const [waiveOverdue, setWaiveOverdue] = useState(false);
  const [allowOverride, setAllowOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [paymentChoice, setPaymentChoice] = useState<"room_bill" | "pay_now">("room_bill");
  const [paymentMode, setPaymentMode] = useState<"cash" | "upi" | "card" | "split">("cash");
  const [splitDraft, setSplitDraft] = useState<SplitPaymentDraft>(EMPTY_SPLIT_DRAFT);
  const [extReason, setExtReason] = useState("guest_request");
  const [extNotes, setExtNotes] = useState("");
  const [preview, setPreview] = useState<any>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  // Tab 2: Move Room State
  const [moveType, setMoveType] = useState<"rest_of_stay" | "scheduled">("rest_of_stay");
  const [scheduledAt, setScheduledAt] = useState("");
  const [moveRoomsData, setMoveRoomsData] = useState<any>(null);
  const [loadingMoveRooms, setLoadingMoveRooms] = useState(false);
  const [selectedToRoomId, setSelectedToRoomId] = useState("");
  const [pricingMode, setPricingMode] = useState<"charge_difference" | "complimentary_upgrade" | "keep_old_rate">("charge_difference");
  const [moveReason, setMoveReason] = useState("guest_request");
  const [moveNotes, setMoveNotes] = useState("");
  const [noChargeFault, setNoChargeFault] = useState(false);
  const [carryExtendDate, setCarryExtendDate] = useState<string | undefined>(undefined);

  const stayId = room?.currentStay?.stayId || room?.currentStay?.id;
  const currentOutDate = room?.currentStay?.checkOutDate || new Date().toISOString().slice(0, 10);
  const currentOutTime = room?.currentStay?.lateCheckOutTime || room?.currentStay?.checkOutTime || "09:30";

  useEffect(() => {
    if (!isOpen || !room) return;
    setActiveTab(initialTab);
    setError(null);
    setCarryExtendDate(undefined);
    const isHourly = room.currentStay?.stayType === "hourly";
    setExtMode(isHourly ? "hours" : "date");
    setNewCheckOutDate(addDays(currentOutDate, 1));
    setNewCheckOutTime(isHourly ? currentOutTime : "09:30");
    setManualPriceRs("");
    setPriceOverrideReason("");
    setAllowOverride(false);
    setOverrideReason("");
    setWaiveOverdue(false);
    setPaymentChoice("room_bill");
    setPaymentMode("cash");
    setSplitDraft(EMPTY_SPLIT_DRAFT);
  }, [isOpen, room, initialTab]);

  // Live Extend Preview
  useEffect(() => {
    if (!isOpen || activeTab !== "extend" || !stayId) return;
    const timer = setTimeout(async () => {
      setLoadingPreview(true);
      setError(null);
      try {
        const res = await fetch(`/api/v1/checkout/stay/${stayId}/extend/preview`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: extMode,
            newCheckOutDate: extMode === "date" ? newCheckOutDate : undefined,
            newCheckOutTime: extMode !== "hours" ? newCheckOutTime : undefined,
            extraHours: extMode === "hours" ? Number(extraHours || 1) : undefined,
            manualTotalPaise: manualPriceRs.trim() !== "" ? Math.round(Number(manualPriceRs) * 100) : undefined,
            waiveOverdueFee: waiveOverdue
          })
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to calculate extension");
        setPreview(json.preview);
      } catch (e: any) {
        setPreview(null);
        setError(e.message || "Preview failed");
      } finally {
        setLoadingPreview(false);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [isOpen, activeTab, stayId, extMode, newCheckOutDate, newCheckOutTime, extraHours, manualPriceRs, waiveOverdue]);

  // Load Available Move Rooms
  useEffect(() => {
    if (!isOpen || activeTab !== "move" || !stayId) return;
    (async () => {
      setLoadingMoveRooms(true);
      setError(null);
      try {
        const qs = carryExtendDate ? `?checkOutDate=${encodeURIComponent(carryExtendDate)}` : "";
        const res = await fetch(`/api/v1/checkout/stay/${stayId}/move-rooms/available${qs}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "Failed to load available rooms");
        setMoveRoomsData(json);
        if (json.autoSuggestedRoomId) {
          setSelectedToRoomId(json.autoSuggestedRoomId);
        }
      } catch (e: any) {
        setError(e.message || "Failed to load rooms");
      } finally {
        setLoadingMoveRooms(false);
      }
    })();
  }, [isOpen, activeTab, stayId, carryExtendDate]);

  if (!isOpen || !room) return null;

  const handleConfirmExtend = async () => {
    if (!stayId) {
      setError("Active stay ID is missing for this room.");
      return;
    }
    const dueExtraPaise = Math.max(0, Math.round(Number(preview?.totalExtraPaise || 0)));
    const isSplitExt = paymentChoice === "pay_now" && paymentMode === "split";
    const parsedExtSplit = isSplitExt ? parseSplitDraftPaise(splitDraft) : null;
    if (isSplitExt) {
      if (dueExtraPaise <= 0) {
        setError("Split payment applies only when extra charge is greater than ₹0.");
        return;
      }
      if (!parsedExtSplit?.validNumbers || parsedExtSplit.totalPaise !== dueExtraPaise) {
        setError(`Split Cash + UPI + Card total must equal extension fee (${formatPaiseToINR(dueExtraPaise)}).`);
        return;
      }
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/checkout/stay/${stayId}/extend/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: extMode,
          newCheckOutDate: extMode === "date" ? newCheckOutDate : undefined,
          newCheckOutTime: extMode !== "hours" ? newCheckOutTime : undefined,
          extraHours: extMode === "hours" ? Number(extraHours || 1) : undefined,
          manualTotalPaise: manualPriceRs.trim() !== "" ? Math.round(Number(manualPriceRs) * 100) : undefined,
          priceOverrideReason: priceOverrideReason || undefined,
          waiveOverdueFee: waiveOverdue,
          allowConflictOverride: allowOverride,
          conflictOverrideReason: overrideReason || undefined,
          paymentChoice,
          paymentMode,
          splitPayment:
            isSplitExt && parsedExtSplit
              ? {
                  cashPaise: parsedExtSplit.cashPaise,
                  upiPaise: parsedExtSplit.upiPaise,
                  cardPaise: parsedExtSplit.cardPaise
                }
              : undefined,
          reason: extReason,
          notes: extNotes
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Extension failed");
      onSuccess(json.summaryMessage || `Room ${room.roomNumber} extended.`);
      onClose();
    } catch (e: any) {
      setError(e.message || "Extension failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmMove = async () => {
    if (!stayId) {
      setError("Active stay ID is missing for this room.");
      return;
    }
    if (!selectedToRoomId) {
      setError("Please select a clean, available target room.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/checkout/stay/${stayId}/move-room`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          toRoomId: selectedToRoomId,
          moveType,
          scheduledAt: moveType === "scheduled" ? scheduledAt : undefined,
          pricingMode,
          reason: moveReason,
          notes: moveNotes,
          noChargeFault,
          extendCheckOutDate: carryExtendDate,
          extendCheckOutTime: carryExtendDate ? newCheckOutTime : undefined
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Room move failed");
      onSuccess(json.summaryMessage || `Moved Room ${room.roomNumber}.`);
      onClose();
    } catch (e: any) {
      setError(e.message || "Room move failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-xl sm:rounded-2xl rounded-t-2xl max-h-[92vh] flex flex-col shadow-2xl border border-[#e1d8c6] overflow-hidden">
        {/* Header */}
        <div className="bg-[#14307a] text-white px-4 py-3 flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold">Room {room.roomNumber} · {room.currentStay?.guestName || "Guest"}</h2>
              {preview?.overdueMinutes > 0 && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500 text-white">
                  Overdue {preview.overdueMinutes}m
                </span>
              )}
            </div>
            <div className="text-[11px] text-white/80 mt-0.5 flex flex-wrap gap-x-3">
              <span>{room.roomTypeName}</span>
              <span>C/In: {room.currentStay?.checkInDate || "—"}</span>
              <span>C/Out: {currentOutDate} {currentOutTime} IST</span>
              {room.currentStay?.folioBalancePaise !== undefined && (
                <span>Balance: {formatPaiseToINR(room.currentStay.folioBalancePaise)}</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onOpenCheckout && (
              <button
                type="button"
                onClick={() => { onClose(); onOpenCheckout(room.roomNumber); }}
                className="text-[11px] underline text-white/90 hover:text-white whitespace-nowrap cursor-pointer"
              >
                Check out now
              </button>
            )}
            <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/15 cursor-pointer" aria-label="Close">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Two Big Tabs */}
        <div className="grid grid-cols-2 border-b border-[#e1d8c6] bg-[#faf7f2]">
          <button
            type="button"
            onClick={() => { setActiveTab("extend"); setError(null); }}
            className={`py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 border-b-2 cursor-pointer ${
              activeTab === "extend" ? "border-[#14307a] text-[#14307a] bg-white" : "border-transparent text-[#6b7468]"
            }`}
          >
            <Calendar size={14} /> Extend stay
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab("move"); setError(null); }}
            className={`py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 border-b-2 cursor-pointer ${
              activeTab === "move" ? "border-[#14307a] text-[#14307a] bg-white" : "border-transparent text-[#6b7468]"
            }`}
          >
            <ArrowRightLeft size={14} /> Move to another room
          </button>
        </div>

        {/* Body */}
        <div className="p-4 overflow-y-auto space-y-3 text-xs">
          {error && (
            <div className="bg-red-50 border border-red-300 text-red-900 px-3 py-2 rounded-lg font-semibold flex items-center gap-2">
              <AlertTriangle size={15} />
              <span>{error}</span>
            </div>
          )}

          {!stayId && (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 px-3 py-2 rounded-lg font-semibold">
              No active stay record found for Room {room.roomNumber}. Please check in or use Check-out.
            </div>
          )}

          {/* TAB 1: EXTEND STAY */}
          {activeTab === "extend" && stayId && (
            <>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  ["date", "By Date (+Nights)"],
                  ["time", "Late Check-out"],
                  ["hours", "Hourly Extend"]
                ] as const).map(([m, lbl]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setExtMode(m)}
                    className={`py-1.5 px-2 rounded-lg font-semibold border cursor-pointer ${
                      extMode === m ? "bg-[#14307a] text-white border-[#14307a]" : "bg-white text-[#14307a] border-[#e1d8c6]"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {extMode === "date" && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: "+1 night", days: 1 },
                      { label: "+2 nights", days: 2 },
                      { label: "+1 week", days: 7 }
                    ].map(q => (
                      <button
                        key={q.days}
                        type="button"
                        onClick={() => setNewCheckOutDate(addDays(currentOutDate, q.days))}
                        className="px-2.5 py-1 rounded-full bg-[#f3ece0] border border-[#e1d8c6] font-semibold text-[#14307a] hover:bg-[#e8decb] cursor-pointer"
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold mb-1">New Check-out Date</label>
                      <input type="date" value={newCheckOutDate} onChange={e => setNewCheckOutDate(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">Check-out Time (IST)</label>
                      <input type="time" value={newCheckOutTime} onChange={e => setNewCheckOutTime(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
                    </div>
                  </div>
                </div>
              )}

              {extMode === "time" && (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {["11:30", "12:00", "14:00", "18:00"].map(t => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setNewCheckOutTime(t)}
                        className={`px-2.5 py-1 rounded-full border font-semibold cursor-pointer ${
                          newCheckOutTime === t ? "bg-[#14307a] text-white border-[#14307a]" : "bg-[#f3ece0] border-[#e1d8c6] text-[#14307a]"
                        }`}
                      >
                        <Clock size={11} className="inline mr-1" />{t}
                      </button>
                    ))}
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">New Check-out Time Today (IST)</label>
                    <input type="time" value={newCheckOutTime} onChange={e => setNewCheckOutTime(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
                  </div>
                </div>
              )}

              {extMode === "hours" && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold mb-1">Extra Hours</label>
                    <input type="number" min="1" value={extraHours} onChange={e => setExtraHours(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1">Manual Price (₹)</label>
                    <input type="number" min="0" value={manualPriceRs} onChange={e => setManualPriceRs(e.target.value)} placeholder="e.g. 300" className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
                  </div>
                </div>
              )}

              {/* Availability & Pricing Live Summary */}
              {loadingPreview ? (
                <div className="text-[#6b7468] py-2">Checking calendar availability &amp; GST...</div>
              ) : preview ? (
                <div className="space-y-2.5">
                  {preview.available ? (
                    <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-3 py-2 rounded-lg font-semibold flex items-center gap-2">
                      <CheckCircle2 size={15} />
                      <span>Room is free until {preview.newCheckOutDate} {preview.newCheckOutTime} IST</span>
                    </div>
                  ) : (
                    <div className="bg-red-50 border border-red-300 text-red-900 p-2.5 rounded-lg space-y-2">
                      <div className="font-bold flex items-center gap-1.5">
                        <AlertTriangle size={15} />
                        Conflict: booked from {preview.conflicts[0]?.checkInDate} ({preview.conflicts[0]?.ref || preview.conflicts[0]?.type})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {preview.maxAvailableCheckOutDate && (
                          <Button size="sm" variant="secondary" onClick={() => setNewCheckOutDate(preview.maxAvailableCheckOutDate)}>
                            Shorten to {preview.maxAvailableCheckOutDate}
                          </Button>
                        )}
                        <Button
                          size="sm"
                          onClick={() => {
                            setCarryExtendDate(newCheckOutDate);
                            setActiveTab("move");
                          }}
                        >
                          Move to another room
                        </Button>
                      </div>
                      {isManagerOrOwner && (
                        <label className="flex items-center gap-2 pt-1">
                          <input type="checkbox" checked={allowOverride} onChange={e => setAllowOverride(e.target.checked)} />
                          <span className="font-semibold">Manager Override</span>
                        </label>
                      )}
                      {allowOverride && (
                        <input
                          type="text"
                          placeholder="Override reason (required)"
                          value={overrideReason}
                          onChange={e => setOverrideReason(e.target.value)}
                          className="w-full border border-red-300 rounded px-2 py-1 bg-white"
                        />
                      )}
                    </div>
                  )}

                  {/* Charges Box */}
                  <div className="border border-[#e1d8c6] rounded-xl p-3 bg-[#faf7f2] space-y-1">
                    <div className="flex justify-between">
                      <span>Extension ({preview.nightsAdded > 0 ? `${preview.nightsAdded} night(s)` : `${preview.hoursAdded} hr(s)`})</span>
                      <span className="font-semibold">{formatPaiseToINR(preview.subtotalPaise)}</span>
                    </div>
                    {preview.overdueFeePaise > 0 && (
                      <div className="flex justify-between text-amber-800">
                        <span>Includes Overdue Fee ({preview.overdueMinutes}m)</span>
                        {isManagerOrOwner && (
                          <button type="button" onClick={() => setWaiveOverdue(true)} className="underline text-[11px] cursor-pointer">
                            Waive
                          </button>
                        )}
                      </div>
                    )}
                    <div className="flex justify-between text-[#6b7468]">
                      <span>GST ({preview.appliedTaxRatePct}%)</span>
                      <span>{formatPaiseToINR(preview.taxPaise)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-sm border-t border-[#e1d8c6] pt-1">
                      <span>Total Extra</span>
                      <span className="text-[#14307a]">{formatPaiseToINR(preview.totalExtraPaise)}</span>
                    </div>
                    <div className="flex justify-between text-[11px] text-[#6b7468]">
                      <span>New Folio Balance</span>
                      <span>{formatPaiseToINR(preview.newFolioBalancePaise)}</span>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Price Override & Payment */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Custom Subtotal (₹, optional)</label>
                  <input type="number" min="0" value={manualPriceRs} onChange={e => setManualPriceRs(e.target.value)} placeholder="Auto rate" className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Reason</label>
                  <select value={extReason} onChange={e => setExtReason(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2 py-1.5 bg-white">
                    <option value="guest_request">Guest request</option>
                    <option value="flight_delayed">Flight / train delayed</option>
                    <option value="weather">Weather</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              {manualPriceRs.trim() !== "" && (
                <input
                  type="text"
                  placeholder="Price override reason (required)"
                  value={priceOverrideReason}
                  onChange={e => setPriceOverrideReason(e.target.value)}
                  className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5"
                />
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentChoice("room_bill")}
                  className={`py-2 rounded-lg font-semibold border cursor-pointer ${
                    paymentChoice === "room_bill" ? "bg-[#14307a] text-white border-[#14307a]" : "bg-white border-[#e1d8c6]"
                  }`}
                >
                  Add to Room Bill
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentChoice("pay_now")}
                  className={`py-2 rounded-lg font-semibold border cursor-pointer ${
                    paymentChoice === "pay_now" ? "bg-emerald-700 text-white border-emerald-700" : "bg-white border-[#e1d8c6]"
                  }`}
                >
                  Take Payment Now
                </button>
              </div>
              {paymentChoice === "pay_now" && (
                <div className="space-y-2">
                  <div className="grid grid-cols-4 gap-1.5">
                    {(["cash", "upi", "card", "split"] as const).map(pm => (
                      <button
                        key={pm}
                        type="button"
                        onClick={() => setPaymentMode(pm)}
                        className={`py-1.5 rounded-lg font-semibold uppercase border cursor-pointer ${
                          paymentMode === pm ? "bg-emerald-700 text-white border-emerald-700" : "bg-white border-[#e1d8c6]"
                        }`}
                      >
                        {pm === "split" ? "Split" : pm}
                      </button>
                    ))}
                  </div>
                  {paymentMode === "split" && (
                    <SplitPaymentControl
                      balanceDuePaise={Math.max(0, Math.round(Number(preview?.totalExtraPaise || 0)))}
                      value={splitDraft}
                      onChange={setSplitDraft}
                      disabled={submitting}
                      compact
                    />
                  )}
                </div>
              )}

              <input
                type="text"
                placeholder="Notes (optional)"
                value={extNotes}
                onChange={e => setExtNotes(e.target.value)}
                className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5"
              />

              <div className="flex gap-2 pt-1">
                <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
                <Button className="flex-1" onClick={handleConfirmExtend} disabled={submitting || loadingPreview}>
                  {submitting ? "Confirming..." : "Confirm extension"}
                </Button>
              </div>
            </>
          )}

          {/* TAB 2: MOVE TO ANOTHER ROOM */}
          {activeTab === "move" && stayId && (
            <>
              {carryExtendDate && (
                <div className="bg-blue-50 border border-blue-200 text-blue-900 px-3 py-2 rounded-lg font-semibold">
                  Combined Move &amp; Extend to {carryExtendDate} {newCheckOutTime} IST
                </div>
              )}

              <div className="flex items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMoveType("rest_of_stay")}
                    className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${
                      moveType === "rest_of_stay" ? "bg-[#14307a] text-white border-[#14307a]" : "bg-white border-[#e1d8c6]"
                    }`}
                  >
                    Move Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoveType("scheduled")}
                    className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer ${
                      moveType === "scheduled" ? "bg-[#14307a] text-white border-[#14307a]" : "bg-white border-[#e1d8c6]"
                    }`}
                  >
                    Schedule Later
                  </button>
                </div>
                {moveRoomsData?.autoSuggestedRoomId && (
                  <button
                    type="button"
                    onClick={() => setSelectedToRoomId(moveRoomsData.autoSuggestedRoomId)}
                    className="text-[#14307a] font-bold flex items-center gap-1 underline cursor-pointer"
                  >
                    <Sparkles size={13} /> Auto-suggest best room
                  </button>
                )}
              </div>

              {moveType === "scheduled" && (
                <input type="datetime-local" value={scheduledAt} onChange={e => setScheduledAt(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5" />
              )}

              {/* Floor-Grouped Room Picker */}
              {loadingMoveRooms ? (
                <div className="text-[#6b7468] py-4 text-center">Checking clean &amp; free rooms...</div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto">
                  {(moveRoomsData?.rooms || []).map((r: any) => (
                    <button
                      key={r.roomId}
                      type="button"
                      disabled={!r.selectable}
                      onClick={() => setSelectedToRoomId(r.roomId)}
                      className={`p-2 rounded-lg border text-left transition-all ${
                        !r.selectable
                          ? "bg-neutral-100 border-neutral-200 text-neutral-400 cursor-not-allowed"
                          : selectedToRoomId === r.roomId
                          ? "bg-[#14307a] text-white border-[#14307a] cursor-pointer"
                          : "bg-white border-[#e1d8c6] hover:border-[#14307a] cursor-pointer"
                      }`}
                    >
                      <div className="font-bold">Room {r.roomNumber}</div>
                      <div className="text-[10px] opacity-80">{r.roomTypeName} · Fl {r.floor}</div>
                      <div className="text-[10px] mt-0.5 font-semibold">
                        {r.selectable
                          ? r.diffPerNightPaise === 0
                            ? "Same rate"
                            : `${r.diffPerNightPaise > 0 ? "+" : ""}${formatPaiseToINR(r.diffPerNightPaise)}/nt`
                          : r.disabledReason}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Price Option</label>
                  <select value={pricingMode} onChange={e => setPricingMode(e.target.value as any)} className="w-full border border-[#e1d8c6] rounded-lg px-2 py-1.5 bg-white">
                    <option value="charge_difference">Charge difference</option>
                    {isManagerOrOwner && <option value="complimentary_upgrade">Complimentary upgrade</option>}
                    {isManagerOrOwner && <option value="keep_old_rate">Keep old rate</option>}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Move Reason</label>
                  <select value={moveReason} onChange={e => setMoveReason(e.target.value)} className="w-full border border-[#e1d8c6] rounded-lg px-2 py-1.5 bg-white">
                    <option value="guest_request">Guest request</option>
                    <option value="room_needed_for_booking">Room needed for booking</option>
                    <option value="maintenance">Maintenance / AC fault</option>
                    <option value="noise">Noise issue</option>
                    <option value="upgrade">Upgrade</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>

              {isManagerOrOwner && (
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={noChargeFault} onChange={e => setNoChargeFault(e.target.checked)} />
                  <span>Mark as room fault (no extra charge)</span>
                </label>
              )}

              <input
                type="text"
                placeholder="Notes (optional)"
                value={moveNotes}
                onChange={e => setMoveNotes(e.target.value)}
                className="w-full border border-[#e1d8c6] rounded-lg px-2.5 py-1.5"
              />

              <div className="flex gap-2 pt-1">
                <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
                <Button className="flex-1" onClick={handleConfirmMove} disabled={submitting || !selectedToRoomId}>
                  {submitting ? "Moving..." : carryExtendDate ? "Confirm Move & Extend" : "Confirm Room Move"}
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
