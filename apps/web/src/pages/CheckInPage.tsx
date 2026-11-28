import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import { CameraScanner } from "../components/ui/CameraScanner";
import { BillPreviewModal } from "../components/ui/BillPreviewModal";
import {
  RoomDTO,
  CheckinRoomAllocation,
  formatPaiseToINR
} from "@coastal-view/shared";
import { Search, Plus, Trash2, CheckCircle, Camera } from "lucide-react";

export const CheckInPage: React.FC = () => {
  const navigate = useNavigate();

  const [availableRooms, setAvailableRooms] = useState<RoomDTO[]>([]);
  const [allocations, setAllocations] = useState<CheckinRoomAllocation[]>([]);
  const [guestSearchQuery, setGuestSearchQuery] = useState("");
  const [advancePaid, setAdvancePaid] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<"Cash" | "UPI" | "Card">("Cash");

  // Modals & Scanner
  const [scannerOpen, setScannerOpen] = useState(false);
  const [activeScanTarget, setActiveScanTarget] = useState<{ roomIndex: number; guestIndex: number } | null>(null);
  const [setupModalIndex, setSetupModalIndex] = useState<number | null>(null);
  const [roomPickerIndex, setRoomPickerIndex] = useState<number | null>(null);
  const [billPreviewOpen, setBillPreviewOpen] = useState(false);
  const [previewDocType, setPreviewDocType] = useState<"bill" | "grc">("bill");
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const today = new Date().toISOString().split("T")[0];
  const tomorrow = new Date(Date.now() + 86400000).toISOString().split("T")[0];

  // Fetch available rooms
  const loadAvailableRooms = async () => {
    try {
      const res = await fetch("/api/v1/rooms");
      if (res.ok) {
        const data = await res.json();
        setAvailableRooms(data.rooms.filter((r: RoomDTO) => r.status === "available"));
      }
    } catch {
      // Offline fallback
    }
  };

  useEffect(() => {
    loadAvailableRooms();
  }, []);

  // Add room to group allocation
  const addRoomToAllocation = (room: RoomDTO) => {
    if (allocations.some(a => a.roomId === room.id)) return;

    const newAlloc: CheckinRoomAllocation = {
      roomId: room.id,
      roomNumber: room.roomNumber,
      rentPerNightPaise: room.baseRatePaise,
      discount: 0,
      discountType: "%",
      gstInclusive: true,
      gstPercent: 12,
      checkInDate: today,
      checkOutDate: tomorrow,
      bedChargePaise: 0,
      bedChargeMode: "fixed",
      otherChargePaise: 0,
      otherChargeMode: "fixed",
      guests: [
        {
          role: "Lead",
          name: "",
          mobile: "",
          age: "",
          sex: "Male",
          nationality: "Indian"
        }
      ]
    };
    setAllocations(prev => [...prev, newAlloc]);
  };

  // Search and autofill returning guest (Get Data)
  const handleGetData = async () => {
    if (!guestSearchQuery.trim()) return;
    try {
      const res = await fetch(`/api/v1/checkin/search-guest?q=${encodeURIComponent(guestSearchQuery)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.guests && data.guests.length > 0) {
          const ret = data.guests[0];
          if (allocations.length === 0) {
            setErrorMsg("Please choose/add a room first, then fetch guest data.");
            return;
          }
          setAllocations(prev => {
            const next = [...prev];
            next[0].guests[0] = {
              ...next[0].guests[0],
              name: ret.fullName,
              mobile: ret.mobile,
              age: ret.age || "",
              sex: ret.gender || "Male",
              nationality: ret.nationality || "Indian"
            };
            return next;
          });
          setSuccessMsg(`Returning guest loaded: ${ret.fullName} (${ret.visitsCount} previous stays).`);
        } else {
          setErrorMsg("No returning guest found with this mobile/name.");
        }
      }
    } catch {
      setErrorMsg("Failed to query guest database.");
    }
  };

  // OCR Document capture handler
  const handleCameraCapture = async (imageData: string) => {
    setScannerOpen(false);
    if (!activeScanTarget) return;

    try {
      const { roomIndex, guestIndex } = activeScanTarget;
      const targetRoom = allocations[roomIndex];

      const res = await fetch("/api/v1/checkin/scan-id", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageData, roomNumber: targetRoom.roomNumber })
      });

      if (res.ok) {
        const data = await res.json();
        const p = data.parsed;

        setAllocations(prev => {
          const next = [...prev];
          const g = next[roomIndex].guests[guestIndex];
          g.name = p.name;
          g.age = p.age;
          g.sex = p.sex;
          g.nationality = p.nationality;
          g.idType = p.idType;
          g.idNumber = p.idNumber;
          g.idPhotoUrl = imageData;
          return next;
        });

        setSuccessMsg(
          data.isReturningGuest
            ? `Returning guest auto-filled: ${p.name}`
            : `ID scanned successfully: ${p.name} (${p.idNumberMasked})`
        );
      }
    } catch {
      setErrorMsg("Failed to process ID document scan.");
    }
  };

  // Totals calculations
  const calculateRoomTotal = (alloc: CheckinRoomAllocation) => {
    const inTime = new Date(alloc.checkInDate).getTime();
    const outTime = new Date(alloc.checkOutDate).getTime();
    const nights = Math.max(1, Math.round((outTime - inTime) / (1000 * 60 * 60 * 24)));

    const baseTariff = alloc.rentPerNightPaise * nights;
    const discountPaise = alloc.discountType === "%"
      ? Math.round((baseTariff * alloc.discount) / 100)
      : alloc.discount * 100;
    const netTariff = baseTariff - discountPaise;
    const extra = (alloc.bedChargeMode === "daily" ? nights : 1) * alloc.bedChargePaise +
                  (alloc.otherChargeMode === "daily" ? nights : 1) * alloc.otherChargePaise;

    const gstPaise = alloc.gstInclusive
      ? Math.round((netTariff * alloc.gstPercent) / (100 + alloc.gstPercent))
      : Math.round((netTariff * alloc.gstPercent) / 100);

    const total = (alloc.gstInclusive ? netTariff : netTariff + gstPaise) + extra;

    return { nights, netTariff, extra, gstPaise, total };
  };

  const groupTotals = allocations.reduce(
    (acc, alloc) => {
      const c = calculateRoomTotal(alloc);
      acc.rent += c.netTariff;
      acc.extra += c.extra;
      acc.gst += c.gstPaise;
      acc.total += c.total;
      return acc;
    },
    { rent: 0, extra: 0, gst: 0, total: 0 }
  );

  const balanceDue = groupTotals.total - advancePaid;

  // 4-step checklist completion flags
  const step1ScanOk = allocations.length > 0 && allocations.every(a => a.guests.some(g => Boolean(g.idNumber || g.idPhotoUrl)));
  const step2VerifyOk = allocations.length > 0 && allocations.every(a => a.guests.every(g => Boolean(g.name && g.mobile)));
  const step3AdvanceOk = advancePaid > 0;

  // Complete Checkin
  const handleCompleteCheckin = async () => {
    setErrorMsg("");
    if (allocations.length === 0) {
      setErrorMsg("Please choose/allocate at least one room.");
      return;
    }
    for (const alloc of allocations) {
      for (const g of alloc.guests) {
        if (!g.name || !g.mobile) {
          setErrorMsg(`Room ${alloc.roomNumber}: Guest full name and mobile are required.`);
          return;
        }
      }
    }

    try {
      const res = await fetch("/api/v1/checkin/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          allocations,
          advancePaidPaise: advancePaid,
          paymentMode
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Check-in failed.");
        return;
      }

      setSuccessMsg(`Check-in completed successfully! Group Ref: ${data.groupBookingId}`);
      setPreviewDocType("bill");
      setBillPreviewOpen(true);
    } catch {
      setErrorMsg("Check-in request failed. Please check network connection.");
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap bg-white p-3.5 rounded-xl border border-[#e1d8c6] shadow-xs">
        <h1 className="text-xl font-bold text-[#14307a]">Guest Check-in</h1>

        <div className="flex-1 max-w-md flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-2.5 text-[#6b7468]" />
            <input
              type="text"
              placeholder="Search mobile no. / guest name…"
              value={guestSearchQuery}
              onChange={(e) => setGuestSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:bg-white"
            />
          </div>
          <Button variant="primary" size="sm" onClick={handleGetData}>
            Get Data
          </Button>
        </div>

        <div className="flex gap-2">
          <Button
            variant="navy"
            size="sm"
            onClick={() => setRoomPickerIndex(-1)}
            className="flex items-center gap-1"
          >
            <Plus size={14} /> Choose / Add Rooms
          </Button>
          <Button variant="muted" size="sm" onClick={() => navigate("/")}>
            Close Window
          </Button>
        </div>
      </div>

      {/* 4-Step Checklist Strip */}
      <div className="flex gap-2 flex-wrap text-xs">
        <span className={`px-3 py-1.5 rounded-full font-semibold border flex items-center gap-1.5 ${
          step1ScanOk ? "bg-[#e3f7ec] text-[#0a7a3d] border-[#9ddbb8]" : "bg-white text-[#6b7468] border-[#e1d8c6]"
        }`}>
          {step1ScanOk ? "✔" : "○"} 1. Scan ID
        </span>
        <span className={`px-3 py-1.5 rounded-full font-semibold border flex items-center gap-1.5 ${
          step2VerifyOk ? "bg-[#e3f7ec] text-[#0a7a3d] border-[#9ddbb8]" : "bg-white text-[#6b7468] border-[#e1d8c6]"
        }`}>
          {step2VerifyOk ? "✔" : "○"} 2. Verify details
        </span>
        <span className={`px-3 py-1.5 rounded-full font-semibold border flex items-center gap-1.5 ${
          step3AdvanceOk ? "bg-[#e3f7ec] text-[#0a7a3d] border-[#9ddbb8]" : "bg-white text-[#6b7468] border-[#e1d8c6]"
        }`}>
          {step3AdvanceOk ? "✔" : "○"} 3. Advance entered
        </span>
        <span className="px-3 py-1.5 rounded-full font-semibold border bg-white text-[#6b7468] border-[#e1d8c6] flex items-center gap-1.5">
          ○ 4. Complete check-in
        </span>
      </div>

      {errorMsg && (
        <div className="bg-[#fde8e8] text-[#b42323] p-3 rounded-lg text-xs font-semibold">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="bg-[#e3f7ec] text-[#0a7a3d] p-3 rounded-lg text-xs font-semibold flex items-center gap-2">
          <CheckCircle size={16} /> {successMsg}
        </div>
      )}

      {/* Main Grid: Left Allocation Table & Right Payment Finalization Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Left: Multi-Room Group Allocation Table */}
        <div className="lg:col-span-2 space-y-3">
          <Card className="p-0 overflow-hidden">
            <div className="bg-[#14307a] text-white px-4 py-3 font-semibold text-sm flex justify-between items-center">
              <span>Allocated Rooms & Guest Setup Table</span>
              <span className="text-xs font-normal">{allocations.length} Rooms Allocated</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[760px]">
                <thead>
                  <tr className="bg-[#f3ece0]/60 border-b border-[#e1d8c6] text-[#6b7468]">
                    <th className="p-2.5">ROOM</th>
                    <th className="p-2.5">RENT/NIGHT (MANUAL)</th>
                    <th className="p-2.5">DISCOUNT</th>
                    <th className="p-2.5">FINAL RENT</th>
                    <th className="p-2.5">GST</th>
                    <th className="p-2.5">LEAD GUEST</th>
                    <th className="p-2.5">GUESTS</th>
                    <th className="p-2.5">NIGHTS</th>
                    <th className="p-2.5">ID PROOF</th>
                    <th className="p-2.5">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e1d8c6]">
                  {allocations.map((alloc, idx) => {
                    const c = calculateRoomTotal(alloc);
                    const lead = alloc.guests[0] || { name: "", mobile: "" };
                    const hasId = alloc.guests.some(g => Boolean(g.idNumber || g.idPhotoUrl));

                    return (
                      <tr key={alloc.roomId}>
                        <td className="p-2.5 font-bold text-[#14307a]">{alloc.roomNumber}</td>
                        <td className="p-2.5">
                          <div className="flex items-center gap-1 font-mono">
                            <span className="text-gray-500 font-sans text-xs">₹</span>
                            <input
                              type="number"
                              min="0"
                              step="100"
                              value={alloc.rentPerNightPaise / 100}
                              onChange={(e) => {
                                const val = Math.round(Number(e.target.value || 0) * 100);
                                setAllocations(prev => {
                                  const next = [...prev];
                                  next[idx] = { ...next[idx], rentPerNightPaise: val };
                                  return next;
                                });
                              }}
                              className="w-20 px-2 py-1 text-xs font-bold border border-[#e1d8c6] rounded bg-white text-[#14307a] focus:ring-1 focus:ring-blue-500"
                              title="Manually set room rate for this check-in"
                            />
                          </div>
                          <span className="text-[10px] text-[#6b7468] block">manual price</span>
                        </td>
                        <td className="p-2.5">{alloc.discount}{alloc.discountType}</td>
                        <td className="p-2.5 font-bold text-[#1f7a4d] font-mono">{formatPaiseToINR(c.netTariff)}</td>
                        <td className="p-2.5 font-mono">{formatPaiseToINR(c.gstPaise)}</td>
                        <td className="p-2.5">
                          <b>{lead.name || "Not set"}</b>
                          <div className="text-[10px] text-[#6b7468]">{lead.mobile}</div>
                        </td>
                        <td className="p-2.5">{alloc.guests.length}</td>
                        <td className="p-2.5">{c.nights}</td>
                        <td className="p-2.5">
                          {hasId ? (
                            <span className="text-[#1f7a4d] font-semibold text-[11px]">✔ Attached</span>
                          ) : (
                            <button
                              onClick={() => {
                                setActiveScanTarget({ roomIndex: idx, guestIndex: 0 });
                                setScannerOpen(true);
                              }}
                              className="text-xs bg-[#14307a] text-white px-2 py-1 rounded flex items-center gap-1 font-semibold"
                            >
                              <Camera size={12} /> Scan
                            </button>
                          )}
                        </td>
                        <td className="p-2.5">
                          <div className="flex gap-1">
                            <Button
                              variant="navy"
                              size="sm"
                              onClick={() => setSetupModalIndex(idx)}
                              className="px-2 py-1 text-xs min-h-[32px]"
                            >
                              Setup
                            </Button>
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => setAllocations(prev => prev.filter((_, i) => i !== idx))}
                              className="px-2 py-1 text-xs min-h-[32px]"
                            >
                              <Trash2 size={12} />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {allocations.length === 0 && (
                    <tr>
                      <td colSpan={10} className="p-8 text-center text-[#6b7468]">
                        No rooms allocated. Click "Choose / Add Rooms" to select rooms from the 16 property rooms.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Group Total Yellow Strip */}
            <div className="bg-[#fbe9a3] text-[#78350f] px-4 py-3 flex justify-between items-center font-semibold text-xs flex-wrap gap-2">
              <span>
                {allocations.length} room(s) · Rent: {formatPaiseToINR(groupTotals.rent)} · Extra: {formatPaiseToINR(groupTotals.extra)} · GST: {formatPaiseToINR(groupTotals.gst)}
              </span>
              <span className="text-sm">
                GROUP TOTAL: <b className="font-bold text-base">{formatPaiseToINR(groupTotals.total)}</b>
              </span>
            </div>
          </Card>
        </div>

        {/* Right: Finalize Check-in & Payment */}
        <div>
          <Card className="space-y-4">
            <b className="text-sm text-[#14307a] block border-b border-[#e1d8c6] pb-2">
              Finalize Check-in & Payment
            </b>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#6b7468]">Total room charges:</span>
                <b className="font-mono">{formatPaiseToINR(groupTotals.rent)}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6b7468]">Extra charges:</span>
                <b className="font-mono">{formatPaiseToINR(groupTotals.extra)}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6b7468]">GST (12% Accommodation):</span>
                <b className="font-mono">{formatPaiseToINR(groupTotals.gst)}</b>
              </div>
              <div className="flex justify-between text-sm font-bold pt-2 border-t border-[#e1d8c6] text-[#14307a]">
                <span>Total Amount:</span>
                <b className="font-mono">{formatPaiseToINR(groupTotals.total)}</b>
              </div>
            </div>

            {/* Advance Amount Input */}
            <div className="space-y-1.5 pt-2 border-t border-[#e1d8c6]">
              <div className="flex justify-between items-center">
                <label className="text-xs font-semibold text-[#6b7468]">Advance / Paid:</label>
                <Button
                  variant="navy"
                  size="sm"
                  onClick={() => setAdvancePaid(groupTotals.total)}
                  className="px-2 py-0.5 text-xs min-h-[28px]"
                >
                  Full
                </Button>
              </div>
              <input
                type="number"
                min="0"
                value={advancePaid / 100}
                onChange={(e) => setAdvancePaid(Math.round(Number(e.target.value || 0) * 100))}
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden"
              />
            </div>

            {/* Payment Mode */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#6b7468]">Payment Mode:</label>
              <div className="flex gap-2">
                {(["Cash", "UPI", "Card"] as const).map(mode => (
                  <button
                    key={mode}
                    onClick={() => setPaymentMode(mode)}
                    className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer min-h-[44px] ${
                      paymentMode === mode
                        ? "bg-[#14307a] text-white border-[#14307a]"
                        : "bg-[#f3ece0] text-[#1b2a22] border-[#e1d8c6]"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {/* Balance Due */}
            <div className="bg-[#fde8e8] text-[#b42323] p-3 rounded-lg flex justify-between items-center font-bold text-xs">
              <span>Balance Due:</span>
              <span className="font-mono text-sm">{formatPaiseToINR(balanceDue)}</span>
            </div>

            {/* Complete Check-in */}
            <Button
              variant="primary"
              onClick={handleCompleteCheckin}
              className="w-full py-2.5 font-bold min-h-[48px]"
            >
              ✔ Complete Check-in & Bill
            </Button>

            <div className="flex gap-2">
              <Button
                variant="muted"
                size="sm"
                onClick={() => {
                  setPreviewDocType("bill");
                  setBillPreviewOpen(true);
                }}
                className="flex-1 min-h-[36px]"
              >
                Preview Bill
              </Button>
              <Button
                variant="navy"
                size="sm"
                onClick={() => {
                  setPreviewDocType("grc");
                  setBillPreviewOpen(true);
                }}
                className="flex-1 min-h-[36px]"
              >
                Print GRC
              </Button>
            </div>
          </Card>
        </div>
      </div>

      {/* Room Picker Dialog */}
      <Dialog
        isOpen={roomPickerIndex !== null}
        onClose={() => setRoomPickerIndex(null)}
        title="Choose Rooms to Allocate (16 Rooms: 1st Floor 101–107 · 2nd Floor 201–209)"
      >
        <div className="space-y-3">
          <p className="text-xs text-[#6b7468]">
            Click an available room below to add it to this check-in group:
          </p>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
            {availableRooms.map(r => {
              const isAllocated = allocations.some(a => a.roomId === r.id);
              return (
                <button
                  key={r.id}
                  disabled={isAllocated}
                  onClick={() => {
                    addRoomToAllocation(r);
                    setRoomPickerIndex(null);
                  }}
                  className={`p-3 rounded-xl font-bold text-xs min-h-[44px] transition-all cursor-pointer ${
                    isAllocated
                      ? "bg-neutral-300 text-neutral-500 cursor-not-allowed"
                      : "bg-[#17583a] text-white hover:brightness-110 shadow-xs"
                  }`}
                >
                  {r.roomNumber}
                </button>
              );
            })}
          </div>
        </div>
      </Dialog>

      {/* Room Occupants Setup Modal */}
      {setupModalIndex !== null && allocations[setupModalIndex] && (
        <Dialog
          isOpen={true}
          onClose={() => setSetupModalIndex(null)}
          title={`🛏️ Room ${allocations[setupModalIndex].roomNumber} — Occupants & Tariff Setup`}
          maxWidth="lg"
        >
          {(() => {
            const alloc = allocations[setupModalIndex];
            const c = calculateRoomTotal(alloc);

            return (
              <div className="space-y-4 text-xs">
                {/* Inputs Row */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="text-[#6b7468] block mb-1">Rent / Night (₹)</label>
                    <input
                      type="number"
                      value={alloc.rentPerNightPaise / 100}
                      onChange={(e) => {
                        const val = Math.round(Number(e.target.value) * 100);
                        setAllocations(prev => {
                          const next = [...prev];
                          next[setupModalIndex].rentPerNightPaise = val;
                          return next;
                        });
                      }}
                      className="w-full px-2 py-1.5 bg-white border border-[#e1d8c6] rounded"
                    />
                  </div>

                  <div>
                    <label className="text-[#6b7468] block mb-1">Discount</label>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        value={alloc.discount}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setAllocations(prev => {
                            const next = [...prev];
                            next[setupModalIndex].discount = val;
                            return next;
                          });
                        }}
                        className="w-full px-2 py-1.5 bg-white border border-[#e1d8c6] rounded"
                      />
                      <select
                        value={alloc.discountType}
                        onChange={(e) => {
                          const val = e.target.value as "%" | "₹";
                          setAllocations(prev => {
                            const next = [...prev];
                            next[setupModalIndex].discountType = val;
                            return next;
                          });
                        }}
                        className="px-1.5 py-1.5 bg-white border border-[#e1d8c6] rounded"
                      >
                        <option value="%">%</option>
                        <option value="₹">₹</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="text-[#6b7468] block mb-1">Check-in Date</label>
                    <input
                      type="date"
                      value={alloc.checkInDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAllocations(prev => {
                          const next = [...prev];
                          next[setupModalIndex].checkInDate = val;
                          return next;
                        });
                      }}
                      className="w-full px-2 py-1.5 bg-white border border-[#e1d8c6] rounded"
                    />
                  </div>

                  <div>
                    <label className="text-[#6b7468] block mb-1">Checkout Date</label>
                    <input
                      type="date"
                      value={alloc.checkOutDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setAllocations(prev => {
                          const next = [...prev];
                          next[setupModalIndex].checkOutDate = val;
                          return next;
                        });
                      }}
                      className="w-full px-2 py-1.5 bg-white border border-[#e1d8c6] rounded"
                    />
                  </div>
                </div>

                <div className="bg-[#fbe9a3] p-2.5 rounded-lg text-[#78350f] font-semibold flex justify-between">
                  <span>Room Net Tariff ({c.nights} nights): {formatPaiseToINR(c.netTariff)}</span>
                  <span>Calculated Room Total: <b>{formatPaiseToINR(c.total)}</b></span>
                </div>

                {/* Occupants List */}
                <div className="pt-2 border-t border-[#e1d8c6]">
                  <div className="flex justify-between items-center mb-2">
                    <b className="text-sm text-[#14307a]">Occupants ({alloc.guests.length})</b>
                    <Button
                      variant="navy"
                      size="sm"
                      onClick={() => {
                        setAllocations(prev => {
                          const next = [...prev];
                          next[setupModalIndex].guests.push({
                            role: "Adult",
                            name: "",
                            mobile: "",
                            age: "",
                            sex: "Male",
                            nationality: "Indian"
                          });
                          return next;
                        });
                      }}
                    >
                      + Add Occupant
                    </Button>
                  </div>

                  <div className="space-y-2">
                    {alloc.guests.map((g, gIdx) => (
                      <div key={gIdx} className="bg-[#f3ece0] p-3 rounded-xl border border-[#e1d8c6] flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[#14307a] w-12">{g.role}:</span>
                        <input
                          placeholder="Full Name *"
                          value={g.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAllocations(prev => {
                              const next = [...prev];
                              next[setupModalIndex].guests[gIdx].name = val;
                              return next;
                            });
                          }}
                          className="flex-1 min-w-[120px] px-2 py-1 bg-white border border-[#e1d8c6] rounded"
                        />
                        <input
                          placeholder="Mobile *"
                          value={g.mobile}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAllocations(prev => {
                              const next = [...prev];
                              next[setupModalIndex].guests[gIdx].mobile = val;
                              return next;
                            });
                          }}
                          className="w-28 px-2 py-1 bg-white border border-[#e1d8c6] rounded"
                        />
                        <select
                          value={g.nationality}
                          onChange={(e) => {
                            const val = e.target.value as "Indian" | "Foreign";
                            setAllocations(prev => {
                              const next = [...prev];
                              next[setupModalIndex].guests[gIdx].nationality = val;
                              return next;
                            });
                          }}
                          className="px-2 py-1 bg-white border border-[#e1d8c6] rounded"
                        >
                          <option value="Indian">Indian</option>
                          <option value="Foreign">Foreign (Form C)</option>
                        </select>
                        <Button
                          variant="navy"
                          size="sm"
                          onClick={() => {
                            setActiveScanTarget({ roomIndex: setupModalIndex, guestIndex: gIdx });
                            setScannerOpen(true);
                          }}
                          className="flex items-center gap-1"
                        >
                          <Camera size={12} /> Scan ID
                        </Button>
                        {gIdx > 0 && (
                          <Button
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                              setAllocations(prev => {
                                const next = [...prev];
                                next[setupModalIndex].guests.splice(gIdx, 1);
                                return next;
                              });
                            }}
                          >
                            <Trash2 size={12} />
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-[#e1d8c6]">
                  <Button variant="primary" onClick={() => setSetupModalIndex(null)}>
                    Save & Update Room
                  </Button>
                </div>
              </div>
            );
          })()}
        </Dialog>
      )}

      {/* Live Camera Scanner Component */}
      {scannerOpen && (
        <CameraScanner
          onCapture={handleCameraCapture}
          onClose={() => setScannerOpen(false)}
        />
      )}

      {/* Bill & GRC Preview Modal */}
      <BillPreviewModal
        isOpen={billPreviewOpen}
        onClose={() => setBillPreviewOpen(false)}
        documentType={previewDocType}
        leadGuestName={allocations[0]?.guests[0]?.name || "Guest"}
        leadMobile={allocations[0]?.guests[0]?.mobile || ""}
        allocations={allocations.map(a => {
          const c = calculateRoomTotal(a);
          return {
            roomNumber: a.roomNumber,
            rentPerNightPaise: a.rentPerNightPaise,
            nights: c.nights,
            totalPaise: c.total,
            occupants: a.guests.map(g => g.name).filter(Boolean)
          };
        })}
        grandTotalPaise={groupTotals.total}
        advancePaidPaise={advancePaid}
        paymentMode={paymentMode}
      />
    </div>
  );
};
