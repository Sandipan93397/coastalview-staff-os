import React, { useState, useEffect } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import { CameraScanner, ScanResult } from "../components/ui/CameraScanner";
import {
  OnlineBookingRequestDTO,
  formatPaiseToINR
} from "@coastal-view/shared";
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Camera,
  ExternalLink,
  MessageCircle
} from "lucide-react";
import { dispatchClickToWhatsApp } from "../lib/whatsapp";

interface RoomGridItem {
  id: string;
  roomNumber: string;
  floor: number;
  roomTypeId: string;
  roomTypeName: string;
  baseRatePaise: number;
  isAvailable: boolean;
  isClean: boolean;
  status: string;
  disabledReason?: string | null;
  isMatchingRequestedType: boolean;
}

export const OnlineBookingDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [booking, setBooking] = useState<OnlineBookingRequestDTO | null>(null);
  const [roomGrid, setRoomGrid] = useState<RoomGridItem[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modals & Action States
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);

  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState("");
  const [upgradeTargetRoom, setUpgradeTargetRoom] = useState<RoomGridItem | null>(null);

  const [accepting, setAccepting] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [concurrencyError, setConcurrencyError] = useState<string | null>(null);

  // Staff In-Person Camera Scanner for Desk Verification
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [cameraTargetGuestId, setCameraTargetGuestId] = useState<string | null>(null);

  // Re-upload Request Modal
  const [reuploadModalOpen, setReuploadModalOpen] = useState(false);
  const [reuploadGuestId, setReuploadGuestId] = useState<string | null>(null);
  const [reuploadReason, setReuploadReason] = useState("");

  const loadBookingDetails = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/v1/online-bookings/${id}`);
      if (!res.ok) {
        throw new Error("Failed to load booking request details");
      }
      const data = await res.json();
      setBooking(data.booking);
      setRoomGrid(data.roomGrid || []);

      // If room already assigned, select it
      if (data.booking.assignedRoomId) {
        setSelectedRoomId(data.booking.assignedRoomId);
      } else {
        // Pre-select first free matching room
        const firstMatching = (data.roomGrid || []).find((r: RoomGridItem) => r.isMatchingRequestedType && r.isAvailable);
        if (firstMatching) {
          setSelectedRoomId(firstMatching.id);
        }
      }
    } catch (err: any) {
      setError(err.message || "Failed to load booking");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (id) {
      loadBookingDetails();
      // Mark as under review
      fetch(`/api/v1/online-bookings/${id}/under-review`, { method: "POST" }).catch(() => {});
    }
  }, [id]);

  // Auto-assign best room (lowest number free clean-able room of requested type)
  const handleAutoAssign = () => {
    if (!booking) return;
    const candidates = roomGrid.filter(r => r.isMatchingRequestedType && r.isAvailable);
    if (candidates.length === 0) {
      alert("No clean, free rooms of the requested type are available for these dates.");
      return;
    }
    // Sort by room number ascending (e.g. 101, 102...)
    candidates.sort((a, b) => a.roomNumber.localeCompare(b.roomNumber));
    setSelectedRoomId(candidates[0].id);
  };

  // Staff clicks a room in the grid
  const handleSelectRoom = (room: RoomGridItem) => {
    if (!room.isAvailable) return;

    if (!room.isMatchingRequestedType) {
      // Room type mismatch -> triggers Upgrade / Downgrade approval workflow
      setUpgradeTargetRoom(room);
      setUpgradeModalOpen(true);
      return;
    }

    setSelectedRoomId(room.id);
  };

  const handleConfirmUpgrade = () => {
    if (!upgradeReason.trim()) {
      alert("A documented reason is required for room type change / upgrade.");
      return;
    }
    if (upgradeTargetRoom) {
      setSelectedRoomId(upgradeTargetRoom.id);
    }
    setUpgradeModalOpen(false);
  };

  // Accept Booking
  const handleAcceptBooking = async () => {
    if (!booking || !selectedRoomId) {
      alert("Please select a room to allocate.");
      return;
    }

    try {
      setAccepting(true);
      setConcurrencyError(null);

      const res = await fetch(`/api/v1/online-bookings/${booking.id}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          assignedRoomId: selectedRoomId,
          upgradeDowngradeReason: upgradeReason || undefined
        })
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setConcurrencyError(data.error || "Conflict: This request was already handled or the room is no longer free.");
          return;
        }
        throw new Error(data.error || "Failed to accept booking.");
      }

      setActionSuccess(`Booking accepted! Room ${data.booking.assignedRoomNumber} allocated. Confirmation voucher & pre-arrival link dispatched.`);
      loadBookingDetails();
    } catch (err: any) {
      alert(err.message || "Failed to accept booking.");
    } finally {
      setAccepting(false);
    }
  };

  // Reject Booking
  const handleConfirmReject = async () => {
    if (!booking || !rejectReason.trim()) {
      alert("A rejection reason is required.");
      return;
    }

    try {
      setRejecting(true);
      const res = await fetch(`/api/v1/online-bookings/${booking.id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: rejectReason.trim() })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to reject booking.");
      }

      setRejectModalOpen(false);
      setActionSuccess("Booking request rejected. Guest notified and any advance payment flagged for refund approval.");
      loadBookingDetails();
    } catch (err: any) {
      alert(err.message || "Failed to reject booking.");
    } finally {
      setRejecting(false);
    }
  };

  // Staff Verifies Guest ID
  const handleVerifyGuestId = async (guestId: string) => {
    try {
      const res = await fetch(`/api/v1/online-bookings/guests/${guestId}/verify`, { method: "POST" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed to verify ID.");
      }
      loadBookingDetails();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // Staff Submits Re-upload Request
  const handleConfirmReupload = async () => {
    if (!reuploadGuestId || !reuploadReason.trim()) {
      alert("A reason is mandatory for requesting ID re-upload.");
      return;
    }

    try {
      const res = await fetch(`/api/v1/online-bookings/guests/${reuploadGuestId}/reupload`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reuploadReason.trim() })
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || "Failed to request re-upload.");
      }
      setReuploadModalOpen(false);
      setReuploadReason("");
      loadBookingDetails();
    } catch (err: any) {
      alert(err.message);
    }
  };

  // Staff captures ID at front desk
  const handleCaptureDeskId = async (result: ScanResult) => {
    setCameraModalOpen(false);
    if (!booking || !cameraTargetGuestId) return;

    try {
      const imagePayload = result.croppedImageData || result.imageData;
      let detectedType = "ID Document";
      let detectedNumber = "";

      // Run real OCR analysis to extract authentic document type and number
      try {
        const ocrRes = await fetch("/api/v1/scan-lab/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageData: imagePayload })
        });
        if (ocrRes.ok) {
          const ocrData = await ocrRes.json();
          const p = ocrData.stage7_parsed;
          if (p.isAadhaarBlocked) {
            alert("Aadhaar card capture is not accepted under hotel policy. Please upload a Driving Licence, Voter ID, or Passport.");
            return;
          }
          if (p.documentTypeLabel) detectedType = p.documentTypeLabel;
          if (p.idNumber?.value) detectedNumber = p.idNumber.value;
        }
      } catch {}

      const res = await fetch(`/api/v1/online-bookings/public/pre-arrival/${booking.preArrivalToken}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentObtained: true,
          guests: [
            {
              guestId: cameraTargetGuestId,
              role: "Adult",
              name: booking.guests?.find(g => g.id === cameraTargetGuestId)?.name || "Guest",
              imageBase64: imagePayload,
              idType: detectedType,
              idNumber: detectedNumber || undefined
            }
          ]
        })
      });
      if (res.ok) {
        loadBookingDetails();
      }
    } catch {}
  };

  if (loading) {
    return (
      <div className="p-12 text-center text-xs text-neutral-500">
        <div className="w-8 h-8 border-3 border-[#14307a] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
        Loading review panels…
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="p-8 text-center text-xs text-red-600">
        <p className="font-bold text-sm mb-2">Error Loading Booking Request</p>
        <p>{error || "Booking not found"}</p>
        <Link to="/online-bookings" className="mt-4 inline-block text-[#14307a] font-bold underline">
          ← Return to Online Bookings Inbox
        </Link>
      </div>
    );
  }

  const floor1Rooms = roomGrid.filter(r => r.floor === 1);
  const floor2Rooms = roomGrid.filter(r => r.floor === 2);
  const isAcceptedOrBeyond = ["accepted", "id_pending", "ready_for_arrival", "checked_in"].includes(booking.status);
  const isClosed = ["checked_in", "rejected", "expired", "cancelled", "no_show"].includes(booking.status);

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Action Banner */}
      <div className="flex justify-between items-center flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <Link
            to="/online-bookings"
            className="p-1.5 rounded-lg border border-[#e1d8c6] hover:bg-white text-neutral-700 transition-colors"
            title="Back to inbox"
          >
            <ArrowLeft size={16} />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg md:text-xl font-black text-[#14307a] font-mono">
                {booking.reference}
              </h1>
              <span className="text-xs uppercase px-2 py-0.5 rounded-md font-bold bg-[#14307a] text-white">
                {String(booking.status).replace(/_/g, " ")}
              </span>
            </div>
            <p className="text-xs text-[#6b7468]">
              Submitted via <b className="capitalize">{booking.source}</b> on {new Date(booking.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
            </p>
          </div>
        </div>

        {/* Concurrency Banner */}
        {concurrencyError && (
          <div className="bg-red-50 border border-red-300 text-red-900 px-4 py-2 rounded-xl text-xs flex items-center gap-2 font-bold animate-bounce">
            <AlertTriangle size={16} className="text-red-600" />
            <span>{concurrencyError}</span>
          </div>
        )}

        {actionSuccess && (
          <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-2 rounded-xl text-xs flex items-center gap-2 font-bold">
            <CheckCircle2 size={16} className="text-emerald-600" />
            <span>{actionSuccess}</span>
          </div>
        )}
      </div>

      {/* 3-Panel Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* PANEL A: Request Details (4 cols) */}
        <div className="lg:col-span-4 space-y-4">
          <Card className="p-4 border-[#e1d8c6] space-y-4">
            <h2 className="font-bold text-xs uppercase tracking-wider text-[#14307a] border-b border-[#e1d8c6] pb-2 flex items-center gap-1.5">
              <span>📋</span> Panel A: Guest & Request Details
            </h2>

            <div className="space-y-3 text-xs">
              <div>
                <span className="text-neutral-400 text-[10px] uppercase font-bold block">Lead Guest</span>
                <span className="font-bold text-sm text-neutral-900">{booking.guestName}</span>
                <div className="text-neutral-500 text-[11px] mt-0.5 flex flex-wrap items-center gap-2">
                  <span>📞 {booking.guestMobile} {booking.guestEmail ? `· ✉️ ${booking.guestEmail}` : ""}</span>
                  {booking.guestMobile && (
                    <button
                      type="button"
                      onClick={() => {
                        const msg = `✅ *Booking Update — Hotel Coastal View*\nHello *${booking.guestName}*, greetings from *Hotel Coastal View*! 🌴\n\n📋 *Booking Ref:* ${booking.reference}\n🏨 *Room Category:* ${booking.requestedRoomTypeName}\n📅 *Check-in:* ${booking.checkInDate}\n📅 *Check-out:* ${booking.checkOutDate}\n💰 *Total:* ${formatPaiseToINR(booking.quotedTotalPaise)} | *Balance at Desk:* ${formatPaiseToINR(booking.balanceDuePaise)}\n\nWe look forward to hosting you! ✨`;
                        void dispatchClickToWhatsApp({
                          recipientMobile: booking.guestMobile,
                          recipientName: booking.guestName,
                          templateKey: "booking_confirmation",
                          placeholders: {
                            booking_ref: booking.reference,
                            check_in_date: booking.checkInDate,
                            check_out_date: booking.checkOutDate,
                            room_type: booking.requestedRoomTypeName
                          },
                          messageText: msg
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10px] font-bold"
                    >
                      <MessageCircle size={11} className="text-[#25D366]" /> WhatsApp
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 bg-[#f8fafc] p-2.5 rounded-lg border border-neutral-200">
                <div>
                  <span className="text-neutral-400 text-[10px] uppercase font-bold block">Check-In</span>
                  <span className="font-bold text-neutral-800">{booking.checkInDate}</span>
                </div>
                <div>
                  <span className="text-neutral-400 text-[10px] uppercase font-bold block">Check-Out</span>
                  <span className="font-bold text-neutral-800">{booking.checkOutDate}</span>
                </div>
                <div className="col-span-2 pt-1 border-t border-neutral-200 flex justify-between">
                  <span className="text-neutral-500 font-semibold">{booking.nights} night(s)</span>
                  <span className="text-neutral-700 font-bold">{booking.adults} Adults · {booking.children} Children</span>
                </div>
              </div>

              <div>
                <span className="text-neutral-400 text-[10px] uppercase font-bold block">Requested Room Category</span>
                <span className="font-bold text-neutral-800">{booking.requestedRoomTypeName}</span>
              </div>

              {booking.specialRequests && (
                <div className="bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                  <span className="text-amber-800 text-[10px] uppercase font-bold block">Special Requests</span>
                  <p className="text-[11px] text-amber-900 italic mt-0.5">"{booking.specialRequests}"</p>
                </div>
              )}

              {/* Price & GST Breakdown */}
              <div className="border-t border-[#e1d8c6] pt-3 space-y-1.5">
                <span className="text-neutral-400 text-[10px] uppercase font-bold block mb-1">
                  Quoted Price & CA GST Breakup
                </span>
                <div className="flex justify-between text-neutral-600 text-[11px]">
                  <span>Base Room Rent:</span>
                  <span>{formatPaiseToINR(booking.quotedBaseRatePaise * booking.nights)}</span>
                </div>
                <div className="flex justify-between text-neutral-600 text-[11px]">
                  <span>GST ({booking.quotedGstPercent}%):</span>
                  <span>{formatPaiseToINR(booking.quotedTotalPaise - (booking.quotedBaseRatePaise * booking.nights))}</span>
                </div>
                <div className="flex justify-between font-bold text-sm text-[#14307a] border-t border-neutral-200 pt-1">
                  <span>Grand Total:</span>
                  <span>{formatPaiseToINR(booking.quotedTotalPaise)}</span>
                </div>
              </div>

              {/* Payment Details */}
              <div className="bg-[#f3ece0]/40 p-3 rounded-xl border border-[#e1d8c6] text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-neutral-500">Payment Status:</span>
                  <span className="font-bold capitalize">{String(booking.paymentStatus).replace(/_/g, " ")}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Advance Paid:</span>
                  <span className="font-bold text-emerald-800">{formatPaiseToINR(booking.advancePaidPaise)}</span>
                </div>
                <div className="flex justify-between font-bold border-t border-neutral-200 pt-1">
                  <span className="text-neutral-700">Balance Due at Desk:</span>
                  <span className="text-[#14307a]">{formatPaiseToINR(booking.balanceDuePaise)}</span>
                </div>
                {booking.paymentReference && (
                  <div className="text-[10px] text-neutral-400 pt-1">
                    Gateway Ref: {booking.paymentReference}
                  </div>
                )}
              </div>

              {/* Cancellation Policy Snapshot */}
              {booking.cancellationPolicySnapshot && (
                <div className="text-[10px] text-neutral-500 bg-neutral-50 p-2 rounded-lg border border-neutral-200">
                  <b>Policy Snapshot:</b> {booking.cancellationPolicySnapshot}
                </div>
              )}
            </div>
          </Card>
        </div>

        {/* PANEL B: Room Availability Grid (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <Card className="p-4 border-[#e1d8c6] space-y-3">
            <div className="flex justify-between items-center border-b border-[#e1d8c6] pb-2 flex-wrap gap-2">
              <h2 className="font-bold text-xs uppercase tracking-wider text-[#14307a] flex items-center gap-1.5">
                <span>🏨</span> Panel B: Floor Room Availability
              </h2>

              {!isClosed && (
                <Button
                  size="sm"
                  variant="secondary"
                  data-action="auto-assign"
                  onClick={handleAutoAssign}
                  className="text-[11px] h-7 px-2.5 flex items-center gap-1"
                >
                  <Sparkles size={12} className="text-amber-500" /> Auto-assign best room
                </Button>
              )}
            </div>

            <p className="text-[11px] text-[#6b7468]">
              Floor plan filtered for exactly <b>{booking.checkInDate} to {booking.checkOutDate}</b>. Only free, clean-able rooms are selectable.
            </p>

            {/* Floor 1 Grid (Deluxe 101-108) */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-bold text-neutral-700 uppercase">
                Floor 1 — Deluxe Rooms (101–108)
              </span>
              <div className="grid grid-cols-4 gap-2">
                {floor1Rooms.map(rm => {
                  const isSelected = selectedRoomId === rm.id;
                  const isAssigned = booking.assignedRoomId === rm.id;
                  return (
                    <button
                      key={rm.id}
                      type="button"
                      disabled={!rm.isAvailable && !isAssigned}
                      onClick={() => handleSelectRoom(rm)}
                      className={`p-2 rounded-xl text-center border-2 transition-all cursor-pointer relative ${
                        isSelected || isAssigned
                          ? "border-[#14307a] bg-[#14307a] text-white shadow-md scale-102"
                          : rm.isAvailable
                          ? "border-emerald-300 bg-emerald-50/60 hover:bg-emerald-100/70 text-emerald-950"
                          : "border-neutral-200 bg-neutral-100 text-neutral-400 opacity-60 cursor-not-allowed"
                      }`}
                      title={rm.disabledReason || `Room ${rm.roomNumber}: Available`}
                    >
                      <div className="font-mono font-bold text-sm">{rm.roomNumber}</div>
                      <div className="text-[9px] uppercase tracking-tighter truncate">
                        {isAssigned ? "Assigned" : rm.isAvailable ? "Free" : rm.status}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Floor 2 Grid (Suite 201-208) */}
            <div className="space-y-1.5 pt-2">
              <span className="text-[11px] font-bold text-neutral-700 uppercase">
                Floor 2 — Executive Suites (201–208)
              </span>
              <div className="grid grid-cols-4 gap-2">
                {floor2Rooms.map(rm => {
                  const isSelected = selectedRoomId === rm.id;
                  const isAssigned = booking.assignedRoomId === rm.id;
                  return (
                    <button
                      key={rm.id}
                      type="button"
                      disabled={!rm.isAvailable && !isAssigned}
                      onClick={() => handleSelectRoom(rm)}
                      className={`p-2 rounded-xl text-center border-2 transition-all cursor-pointer relative ${
                        isSelected || isAssigned
                          ? "border-[#14307a] bg-[#14307a] text-white shadow-md scale-102"
                          : rm.isAvailable
                          ? "border-emerald-300 bg-emerald-50/60 hover:bg-emerald-100/70 text-emerald-950"
                          : "border-neutral-200 bg-neutral-100 text-neutral-400 opacity-60 cursor-not-allowed"
                      }`}
                      title={rm.disabledReason || `Room ${rm.roomNumber}: Available`}
                    >
                      <div className="font-mono font-bold text-sm">{rm.roomNumber}</div>
                      <div className="text-[9px] uppercase tracking-tighter truncate">
                        {isAssigned ? "Assigned" : rm.isAvailable ? "Free" : rm.status}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Selected Room Banner */}
            {selectedRoomId && (
              <div className="bg-[#f8fafc] border border-neutral-300 rounded-xl p-3 text-xs flex justify-between items-center">
                <div>
                  <span className="text-neutral-400 text-[10px] uppercase font-bold block">Allocated Room</span>
                  <span className="font-bold text-sm text-[#14307a]">
                    Room {roomGrid.find(r => r.id === selectedRoomId)?.roomNumber} · {roomGrid.find(r => r.id === selectedRoomId)?.roomTypeName}
                  </span>
                </div>
                {roomGrid.find(r => r.id === selectedRoomId)?.roomTypeId !== booking.requestedRoomTypeId && (
                  <span className="text-[10px] bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full font-bold">
                    Room Type Override
                  </span>
                )}
              </div>
            )}
          </Card>
        </div>

        {/* PANEL C: Decision & ID Verification (3 cols) */}
        <div className="lg:col-span-3 space-y-4">
          <Card className="p-4 border-[#e1d8c6] space-y-4">
            <h2 className="font-bold text-xs uppercase tracking-wider text-[#14307a] border-b border-[#e1d8c6] pb-2 flex items-center gap-1.5">
              <span>⚡</span> Panel C: Decision & Actions
            </h2>

            {/* Accept / Reject Buttons for New Requests */}
            {!isAcceptedOrBeyond && !isClosed && (
              <div className="space-y-2">
                <Button
                  onClick={handleAcceptBooking}
                  disabled={accepting || !selectedRoomId}
                  className="w-full bg-[#14307a] hover:bg-[#0f245c] text-white font-bold text-xs py-2.5 rounded-xl shadow-xs"
                >
                  {accepting ? "Allocating Room & Creating Hold…" : "Accept & Allocate Room"}
                </Button>

                <Button
                  variant="secondary"
                  onClick={() => setRejectModalOpen(true)}
                  className="w-full text-red-700 hover:bg-red-50 border-red-200 font-bold text-xs py-2 rounded-xl"
                >
                  Reject Request…
                </Button>
              </div>
            )}

            {/* If Already Accepted */}
            {isAcceptedOrBeyond && (
              <div className="space-y-3">
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-900 space-y-1">
                  <div className="font-bold flex items-center gap-1 text-emerald-950">
                    <CheckCircle2 size={14} className="text-emerald-700" />
                    Reservation Held & Confirmed
                  </div>
                  <div className="text-[11px] text-emerald-800">
                    Allocated: <b>Room {booking.assignedRoomNumber}</b>
                  </div>
                </div>

                {/* Pre-Arrival Link Action */}
                {booking.preArrivalToken && (
                  <div className="space-y-1">
                    <span className="text-[10px] text-neutral-400 uppercase font-bold block">
                      Secure Guest Pre-Arrival Link
                    </span>
                    <a
                      href={`/pre-arrival/${booking.preArrivalToken}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-[#14307a] font-bold underline"
                    >
                      <span>Open Guest ID Upload Page</span>
                      <ExternalLink size={12} />
                    </a>
                  </div>
                )}

                {/* Check-in Handoff Button if Ready for Arrival */}
                {booking.status === "ready_for_arrival" && (
                  <Button
                    onClick={() => {
                      navigate("/checkin", {
                        state: {
                          onlineBookingId: booking.id,
                          onlineBooking: booking,
                          reservation: {
                            id: booking.assignedReservationId,
                            assignedRoomId: booking.assignedRoomId,
                            guestName: booking.guestName,
                            mobile: booking.guestMobile,
                            checkInDate: booking.checkInDate,
                            checkOutDate: booking.checkOutDate,
                            advancePaise: booking.advancePaidPaise
                          }
                        }
                      });
                    }}
                    className="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs py-3 rounded-xl shadow-md"
                  >
                    Check-in This Booking Now →
                  </Button>
                )}
              </div>
            )}

            {/* Guest ID Verification Cards */}
            <div className="pt-2 border-t border-[#e1d8c6] space-y-3">
              <span className="text-[11px] uppercase tracking-wider font-bold text-neutral-700 block">
                Guest Identification ({booking.guests?.length || 0})
              </span>

              <div className="space-y-2.5">
                {(booking.guests || []).map((g) => (
                  <div
                    key={g.id}
                    className="bg-neutral-50 border border-neutral-200 rounded-xl p-3 text-xs space-y-2"
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="font-bold text-neutral-900">{g.name}</div>
                        <div className="text-[10px] text-neutral-500">
                          {g.role} · {g.nationality} {g.age !== undefined ? `· Age: ${g.age}` : ""}
                        </div>
                      </div>
                      <span
                        className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded-full ${
                          g.idStatus === "verified"
                            ? "bg-emerald-100 text-emerald-800"
                            : g.idStatus === "uploaded"
                            ? "bg-blue-100 text-blue-800"
                            : g.idStatus === "rejected"
                            ? "bg-red-100 text-red-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {g.idStatus}
                      </span>
                    </div>

                    {/* Preview document image if uploaded */}
                    {g.idDocument && (
                      <div className="flex items-center gap-2 bg-white p-1.5 rounded-lg border border-neutral-200">
                        <img
                          src={g.idDocument.previewUrl}
                          alt="ID preview"
                          className="w-16 h-10 object-cover rounded border border-neutral-300"
                        />
                        <div className="text-[10px] text-neutral-600">
                          <div className="font-semibold">{g.idDocument.idType}</div>
                          <div className="font-mono text-neutral-800 font-bold">{g.idDocument.idNumberMasked}</div>
                        </div>
                      </div>
                    )}

                    {/* Verification Actions */}
                    <div className="flex gap-1.5 pt-1">
                      {g.idStatus !== "verified" && g.idStatus === "uploaded" && (
                        <button
                          type="button"
                          onClick={() => handleVerifyGuestId(g.id)}
                          className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] py-1 rounded-md"
                        >
                          Verify ID
                        </button>
                      )}

                      {g.idStatus !== "verified" && (
                        <button
                          type="button"
                          onClick={() => {
                            setReuploadGuestId(g.id);
                            setReuploadModalOpen(true);
                          }}
                          className="text-[10px] text-amber-700 hover:bg-amber-100 border border-amber-300 px-2 py-1 rounded-md font-semibold"
                        >
                          Re-upload…
                        </button>
                      )}

                      {g.idStatus === "missing" && (
                        <button
                          type="button"
                          onClick={() => {
                            setCameraTargetGuestId(g.id);
                            setCameraModalOpen(true);
                          }}
                          className="flex-1 bg-[#14307a] hover:bg-[#0f245c] text-white font-bold text-[10px] py-1 rounded-md flex items-center justify-center gap-1"
                        >
                          <Camera size={11} /> Scan Here
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Audit Status History */}
            <div className="pt-2 border-t border-[#e1d8c6] space-y-2">
              <span className="text-[10px] uppercase font-bold text-neutral-400 block">
                Booking Status History
              </span>
              <div className="space-y-1.5 max-h-40 overflow-y-auto text-[10px]">
                {(booking.statusHistory || []).map(h => (
                  <div key={h.id} className="border-l-2 border-[#14307a] pl-2 py-0.5">
                    <div className="font-bold text-neutral-800 capitalize">
                      {h.fromStatus} → {h.toStatus}
                    </div>
                    <div className="text-neutral-500">
                      by {h.changedByName || h.changedBy} · {h.reason || "Updated"}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Reject Modal */}
      <Dialog
        isOpen={rejectModalOpen}
        onClose={() => setRejectModalOpen(false)}
        title="Reject Online Booking Request"
      >
        <div className="space-y-4 text-xs">
          <p className="text-neutral-600">
            Rejecting this booking will notify the guest. If an advance payment was collected, it will be flagged for manager refund approval.
          </p>
          <div>
            <label className="block text-[11px] font-bold text-neutral-700 mb-1">
              Mandatory Rejection Reason *
            </label>
            <textarea
              id="rejectReasonInput"
              rows={3}
              required
              value={rejectReason}
              onChange={e => setRejectReason(e.target.value)}
              placeholder="e.g. Hotel is sold out for these dates, guest payment failed, etc."
              className="w-full p-2.5 border border-neutral-300 rounded-lg text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setRejectModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={rejecting || !rejectReason.trim()}
              onClick={handleConfirmReject}
              className="bg-red-600 hover:bg-red-700 text-white font-bold"
            >
              {rejecting ? "Rejecting…" : "Confirm Rejection"}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Upgrade / Room Type Override Modal */}
      <Dialog
        isOpen={upgradeModalOpen}
        onClose={() => setUpgradeModalOpen(false)}
        title="Confirm Room Type Upgrade / Override"
      >
        <div className="space-y-4 text-xs">
          <p className="text-neutral-600">
            You are selecting <b>Room {upgradeTargetRoom?.roomNumber} ({upgradeTargetRoom?.roomTypeName})</b>, which differs from the requested type (<b>{booking.requestedRoomTypeName}</b>).
          </p>
          <div>
            <label className="block text-[11px] font-bold text-neutral-700 mb-1">
              Documented Written Reason *
            </label>
            <textarea
              rows={2}
              required
              value={upgradeReason}
              onChange={e => setUpgradeReason(e.target.value)}
              placeholder="e.g. Complimentary upgrade to Suite due to VIP guest or requested category fully occupied."
              className="w-full p-2.5 border border-neutral-300 rounded-lg text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setUpgradeModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!upgradeReason.trim()}
              onClick={handleConfirmUpgrade}
              className="bg-[#14307a] text-white font-bold"
            >
              Confirm Room Selection
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Re-upload Request Modal */}
      <Dialog
        isOpen={reuploadModalOpen}
        onClose={() => setReuploadModalOpen(false)}
        title="Request Guest ID Re-Upload"
      >
        <div className="space-y-4 text-xs">
          <p className="text-neutral-600">
            Explain why the guest needs to re-upload their document (e.g. document is blurry, corner cut off, or name mismatch).
          </p>
          <div>
            <label className="block text-[11px] font-bold text-neutral-700 mb-1">Reason *</label>
            <input
              type="text"
              required
              value={reuploadReason}
              onChange={e => setReuploadReason(e.target.value)}
              placeholder="e.g. ID photo is blurry, please retake in good lighting"
              className="w-full p-2.5 border border-neutral-300 rounded-lg text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setReuploadModalOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!reuploadReason.trim()}
              onClick={handleConfirmReupload}
              className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
            >
              Send Request
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Desk Camera Scanner Modal */}
      {cameraModalOpen && (
        <CameraScanner
          onCapture={handleCaptureDeskId}
          onClose={() => setCameraModalOpen(false)}
        />
      )}
    </div>
  );
};
export default OnlineBookingDetailPage;
