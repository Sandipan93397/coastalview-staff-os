import React, { useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { WebAlarmAudio } from "../services/WebAlarmAudio";
import { StaffStatusBar } from "../components/routing/StaffStatusBar";
import { KotDTO } from "@coastal-view/shared";
import {
  Flame,
  CheckCircle,
  AlertTriangle,
  XCircle,
  Volume2,
  VolumeX,
  LogOut,
  X,
  Sparkles
} from "lucide-react";

export const CookKDSPage: React.FC = () => {
  const { user, logout } = useAuth();

  // Shift & Audio State
  const [isOnDuty, setIsOnDuty] = useState(true);
  const [audioUnlocked, setAudioUnlocked] = useState(WebAlarmAudio.isAudioUnlocked());

  // KOT Tickets
  const [kots, setKots] = useState<KotDTO[]>([]);

  // Reject Item Modal State
  const [rejectModalKot, setRejectModalKot] = useState<KotDTO | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string>("");
  const [rejectReason, setRejectReason] = useState<string>("");
  const [rejectLoading, setRejectLoading] = useState(false);
  const [rejectError, setRejectError] = useState("");

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // 1. Fetch live tickets
  const fetchTickets = async () => {
    try {
      // Shift
      const shiftRes = await fetch("/api/v1/staff/shift");
      if (shiftRes.ok) {
        const data = await shiftRes.json();
        setIsOnDuty(data.shift?.on_duty ?? true);
      }

      // KOTs
      const res = await fetch("/api/v1/kitchen/kots");
      if (res.ok) {
        const data = await res.json();
        setKots(data.kots || []);
      }
    } catch (err) {
      console.warn("Failed to fetch KDS tickets:", err);
    }
  };

  useEffect(() => {
    fetchTickets();
    const interval = setInterval(fetchTickets, 3000);
    return () => clearInterval(interval);
  }, []);

  // 2. Looping Kitchen Alarm on New Tickets
  useEffect(() => {
    const hasNewTickets = kots.some(k => k.status === "new");
    if (hasNewTickets && isOnDuty) {
      WebAlarmAudio.startAlarm(true);
    } else {
      WebAlarmAudio.stopAlarm();
    }
  }, [kots, isOnDuty]);

  // 3. Audio Unlock
  const handleUnlockAudio = async () => {
    const ok = await WebAlarmAudio.unlockAudio();
    setAudioUnlocked(ok);
    if (ok) {
      showToast("Kitchen audio chime enabled!");
    }
  };

  // 4. Shift Toggle
  const handleToggleShift = async () => {
    try {
      const res = await fetch("/api/v1/staff/shift/toggle", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setIsOnDuty(data.shift.on_duty);
        showToast(data.shift.on_duty ? "Chef Station: ON DUTY" : "Chef Station: OFF DUTY");
      }
    } catch {
      showToast("Failed to toggle shift");
    }
  };

  // 5. Accept & Start Cooking (Atomic Claim)
  const handleAcceptTicket = async (kotId: string) => {
    try {
      const res = await fetch(`/api/v1/kitchen/kots/${kotId}/accept`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Claim failed. Already accepted by another cook.");
        fetchTickets();
        return;
      }
      showToast("Order accepted! Cooking timer running.");
      fetchTickets();
    } catch {
      alert("Error accepting ticket.");
    }
  };

  // 6. Mark Ready
  const handleMarkReady = async (kotId: string) => {
    try {
      const res = await fetch(`/api/v1/kitchen/kots/${kotId}/ready`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Failed to mark ready.");
        return;
      }
      showToast("Order ready! Waiter pickup alert dispatched.");
      fetchTickets();
    } catch {
      alert("Error marking ticket ready.");
    }
  };

  // 7. Running Late
  const handleRunningLate = async (kotId: string, minutes: number = 10) => {
    try {
      const res = await fetch(`/api/v1/kitchen/kots/${kotId}/running-late`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minutes })
      });
      if (res.ok) {
        showToast(`Added +${minutes}m prep time. Waiter notified.`);
        fetchTickets();
      }
    } catch {
      showToast("Failed to delay ticket.");
    }
  };

  // 8. Reject Item (Out of Stock) Submit
  const handleRejectItemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalKot || !selectedItemId || !rejectReason.trim()) return;
    setRejectLoading(true);
    setRejectError("");

    try {
      const res = await fetch(`/api/v1/kitchen/kots/${rejectModalKot.id}/reject-item`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          menuItemId: selectedItemId,
          reason: rejectReason
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setRejectError(data.error || "Failed to reject item");
        setRejectLoading(false);
        return;
      }

      showToast("Item marked Sold Out & Waiter alerted!");
      setRejectModalKot(null);
      setSelectedItemId("");
      setRejectReason("");
      fetchTickets();
    } catch {
      setRejectError("Connection failed");
    } finally {
      setRejectLoading(false);
    }
  };

  // Columns partition
  const newTickets = kots.filter(k => k.status === "new");
  const preparingTickets = kots.filter(k => k.status === "preparing");
  const readyTickets = kots.filter(k => k.status === "ready");

  // Timer helper
  const getElapsedSeconds = (createdAt: string) => {
    return Math.floor((Date.now() - new Date(createdAt).getTime()) / 1000);
  };

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  return (
    <div className="min-h-screen bg-gray-950 text-white font-sans flex flex-col selection:bg-orange-500 selection:text-white">
      {/* Sound Warning Banner */}
      {!audioUnlocked && (
        <div
          onClick={handleUnlockAudio}
          className="bg-orange-600 hover:bg-orange-700 text-white text-xs px-4 py-2 font-bold flex items-center justify-between cursor-pointer shadow-lg"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle size={18} className="animate-pulse" />
            <span>Kitchen audio buzzer is blocked by browser. Tap to enable live kitchen alerts.</span>
          </div>
          <button className="bg-white text-orange-950 px-3 py-1 rounded-full text-xs font-black uppercase">
            Enable Chime
          </button>
        </div>
      )}

      {/* Top Header */}
      <div className="px-6 pt-3">
        <StaffStatusBar onStatusChange={(onDuty) => setIsOnDuty(onDuty)} />
      </div>
      <header className="bg-gray-900 border-b border-gray-800 px-6 py-4 flex items-center justify-between shadow-xl">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-orange-600/20 text-orange-400 border border-orange-500/30 flex items-center justify-center font-black">
            <Flame size={28} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-black tracking-tight text-white">Kitchen Display System</h1>
              <span className="text-xs bg-orange-600 text-white font-black px-2.5 py-0.5 rounded-full uppercase">
                Chef Station
              </span>
            </div>
            <p className="text-xs text-gray-400">
              Logged in: <span className="font-bold text-gray-200">{user?.fullName || "Chef"}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Shift Switch */}
          <button
            onClick={handleToggleShift}
            className={`flex items-center gap-2 px-4 py-2 rounded-2xl text-xs font-black transition-all ${
              isOnDuty
                ? "bg-emerald-600 text-white ring-2 ring-emerald-500/50"
                : "bg-gray-800 text-gray-400 hover:bg-gray-700"
            }`}
          >
            <div className={`w-2.5 h-2.5 rounded-full ${isOnDuty ? "bg-white animate-pulse" : "bg-gray-500"}`} />
            {isOnDuty ? "On Duty" : "Off Duty"}
          </button>

          {/* Audio toggle */}
          <button
            onClick={handleUnlockAudio}
            className={`p-2.5 rounded-2xl border transition-colors ${
              audioUnlocked
                ? "border-orange-500/40 text-orange-400 bg-orange-500/10"
                : "border-gray-800 text-gray-500 hover:bg-gray-800"
            }`}
            title="Audio Buzzer"
          >
            {audioUnlocked ? <Volume2 size={20} /> : <VolumeX size={20} />}
          </button>

          {/* Logout */}
          <button
            onClick={() => logout()}
            className="p-2.5 rounded-2xl border border-gray-800 text-gray-400 hover:text-red-400 hover:bg-gray-800 transition-colors"
            title="Sign Out"
          >
            <LogOut size={20} />
          </button>
        </div>
      </header>

      {/* Toast */}
      {toastMessage && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 bg-orange-600 text-white px-6 py-3 rounded-2xl shadow-2xl font-black text-sm flex items-center gap-2 animate-bounce">
          <Sparkles size={18} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* KDS 3-Column Ticket Board */}
      <div className="flex-1 p-6 grid grid-cols-1 md:grid-cols-3 gap-6 overflow-hidden">
        {/* COLUMN 1: NEW (UNCLAIMED TICKETS) */}
        <div className="bg-gray-900/60 border border-gray-800 rounded-3xl p-4 flex flex-col space-y-4">
          <div className="flex items-center justify-between border-b border-gray-800 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-orange-500 animate-ping" />
              <h2 className="text-base font-black tracking-wide text-orange-400 uppercase">
                1. New Incoming ({newTickets.length})
              </h2>
            </div>
            {newTickets.length > 0 && (
              <span className="text-[10px] bg-orange-500/20 text-orange-400 border border-orange-500/30 px-2 py-0.5 rounded-full font-bold animate-pulse">
                Looping Buzzer
              </span>
            )}
          </div>

          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            {newTickets.length === 0 ? (
              <div className="text-center py-20 text-gray-600 text-sm font-semibold">
                No new orders waiting. Kitchen is clear.
              </div>
            ) : (
              newTickets.map(ticket => {
                const elapsed = getElapsedSeconds(ticket.createdAt);
                const targetText = ticket.tableNumber
                  ? `TABLE ${ticket.tableNumber}`
                  : (ticket.roomNumber ? `ROOM ${ticket.roomNumber}` : "TAKEAWAY");

                return (
                  <div
                    key={ticket.id}
                    className="bg-gray-900 border-2 border-orange-500/80 rounded-3xl p-5 shadow-2xl space-y-4 animate-in fade-in"
                  >
                    {/* Header */}
                    <div className="flex items-center justify-between border-b border-gray-800 pb-3">
                      <div>
                        <div className="text-2xl font-black text-white tracking-tight">
                          {targetText}
                        </div>
                        <div className="text-xs text-orange-400 font-mono font-bold mt-0.5">
                          {ticket.kotNumber}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-lg font-black font-mono text-orange-400">
                          {formatTimer(elapsed)}
                        </div>
                        <div className="text-[10px] text-gray-400 font-medium">
                          {ticket.source === "waiter" ? `Waiter: ${ticket.placedByName || "Staff"}` : "Guest Portal"}
                        </div>
                      </div>
                    </div>

                    {/* Items */}
                    <div className="space-y-2 py-1">
                      {ticket.items.map((it, idx) => (
                        <div key={idx} className="flex items-start justify-between">
                          <div className="flex items-start gap-2">
                            <span className="text-lg font-black text-orange-400 w-6">
                              {it.quantity}x
                            </span>
                            <div>
                              <div className="text-base font-bold text-gray-100">{it.itemName}</div>
                              {it.modifiers && it.modifiers.length > 0 && (
                                <div className="text-xs text-emerald-400 font-semibold mt-0.5">
                                  [{it.modifiers.join(", ")}]
                                </div>
                              )}
                              {it.notes && (
                                <div className="text-xs text-gray-400 italic mt-0.5">
                                  Note: {it.notes}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Actions */}
                    <div className="pt-2 flex gap-2">
                      <button
                        data-testid={`cook-accept-btn-${ticket.id}`}
                        onClick={() => handleAcceptTicket(ticket.id)}
                        className="flex-1 bg-orange-600 hover:bg-orange-500 text-white font-black text-sm py-3.5 rounded-2xl shadow-xl transition-transform active:scale-95 flex items-center justify-center gap-2"
                      >
                        <Flame size={18} />
                        Accept & Start
                      </button>

                      <button
                        onClick={() => {
                          setRejectModalKot(ticket);
                          if (ticket.items.length > 0) setSelectedItemId(ticket.items[0].menuItemId);
                        }}
                        className="bg-gray-800 hover:bg-red-900/50 text-red-400 border border-red-500/30 px-3 py-2 rounded-2xl text-xs font-bold"
                        title="Reject item (Out of Stock)"
                      >
                        Out of Stock
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* COLUMN 2: PREPARING (COOKING IN PROGRESS) */}
        <div className="bg-gray-900/60 border border-gray-800 rounded-3xl p-4 flex flex-col space-y-4">
          <div className="flex items-center justify-between border-b border-gray-800 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-blue-500" />
              <h2 className="text-base font-black tracking-wide text-blue-400 uppercase">
                2. Preparing ({preparingTickets.length})
              </h2>
            </div>
            <span className="text-xs text-gray-400 font-medium">Timer turns Red &gt; 20m</span>
          </div>

          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            {preparingTickets.length === 0 ? (
              <div className="text-center py-20 text-gray-600 text-sm font-semibold">
                No orders currently in preparation.
              </div>
            ) : (
              preparingTickets.map(ticket => {
                const elapsed = getElapsedSeconds(ticket.createdAt);
                const isAmber = elapsed >= 600 && elapsed < 1200; // 10-20m
                const isRed = elapsed >= 1200; // > 20m

                const targetText = ticket.tableNumber
                  ? `TABLE ${ticket.tableNumber}`
                  : (ticket.roomNumber ? `ROOM ${ticket.roomNumber}` : "TAKEAWAY");

                return (
                  <div
                    key={ticket.id}
                    className={`bg-gray-900 rounded-3xl p-5 shadow-xl space-y-4 border-2 transition-all ${
                      isRed
                        ? "border-red-500 shadow-red-900/30 animate-pulse"
                        : isAmber
                        ? "border-amber-500 shadow-amber-900/20"
                        : "border-blue-500/60"
                    }`}
                  >
                    {/* Header */}
                    <div className="flex items-center justify-between border-b border-gray-800 pb-3">
                      <div>
                        <div className="text-2xl font-black text-white tracking-tight">
                          {targetText}
                        </div>
                        <div className="text-xs text-blue-400 font-mono font-bold mt-0.5">
                          {ticket.kotNumber}
                        </div>
                      </div>

                      <div className="text-right">
                        <div
                          className={`text-2xl font-black font-mono ${
                            isRed ? "text-red-400" : isAmber ? "text-amber-400" : "text-blue-400"
                          }`}
                        >
                          {formatTimer(elapsed)}
                        </div>
                        <div className="text-[10px] text-gray-400">
                          Accepted by: <span className="font-bold text-gray-200">{ticket.acceptedByName || "Chef"}</span>
                        </div>
                        {ticket.acceptedBy && ticket.acceptedBy !== user?.id && (
                          <button
                            type="button"
                            onClick={async () => {
                              await fetch(`/api/v1/kitchen/kots/${ticket.id}/take-over`, {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ reason: "Cook take over on KDS" })
                              });
                              fetchTickets();
                            }}
                            className="mt-1 px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold"
                          >
                            Take over
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Items */}
                    <div className="space-y-2 py-1">
                      {ticket.items.map((it, idx) => (
                        <div key={idx} className="flex items-start justify-between">
                          <div className="flex items-start gap-2">
                            <span className="text-lg font-black text-blue-400 w-6">
                              {it.quantity}x
                            </span>
                            <div>
                              <div className="text-base font-bold text-gray-100">{it.itemName}</div>
                              {it.modifiers && it.modifiers.length > 0 && (
                                <div className="text-xs text-emerald-400 font-semibold mt-0.5">
                                  [{it.modifiers.join(", ")}]
                                </div>
                              )}
                              {it.notes && (
                                <div className="text-xs text-gray-400 italic mt-0.5">
                                  Note: {it.notes}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Actions */}
                    <div className="pt-2 flex items-center gap-2">
                      <button
                        data-testid={`cook-ready-btn-${ticket.id}`}
                        onClick={() => handleMarkReady(ticket.id)}
                        className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm py-3.5 rounded-2xl shadow-xl transition-transform active:scale-95 flex items-center justify-center gap-2"
                      >
                        <CheckCircle size={18} />
                        Mark Ready
                      </button>

                      <button
                        onClick={() => handleRunningLate(ticket.id, 10)}
                        className="bg-gray-800 hover:bg-gray-700 text-amber-400 border border-gray-700 px-3 py-3 rounded-2xl text-xs font-bold"
                        title="Running Late (+10 min)"
                      >
                        +10m Late
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* COLUMN 3: READY (AWAITING WAITER PICKUP) */}
        <div className="bg-gray-900/60 border border-gray-800 rounded-3xl p-4 flex flex-col space-y-4">
          <div className="flex items-center justify-between border-b border-gray-800 pb-3">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-emerald-500" />
              <h2 className="text-base font-black tracking-wide text-emerald-400 uppercase">
                3. Ready for Pickup ({readyTickets.length})
              </h2>
            </div>
            <span className="text-xs text-emerald-400/80 font-medium">Waiters Alerted</span>
          </div>

          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            {readyTickets.length === 0 ? (
              <div className="text-center py-20 text-gray-600 text-sm font-semibold">
                No orders waiting for pickup.
              </div>
            ) : (
              readyTickets.map(ticket => {
                const targetText = ticket.tableNumber
                  ? `TABLE ${ticket.tableNumber}`
                  : (ticket.roomNumber ? `ROOM ${ticket.roomNumber}` : "TAKEAWAY");

                return (
                  <div
                    key={ticket.id}
                    className="bg-gray-900 border-2 border-emerald-500/50 rounded-3xl p-5 shadow-lg space-y-3"
                  >
                    <div className="flex items-center justify-between border-b border-gray-800 pb-2">
                      <div>
                        <div className="text-2xl font-black text-emerald-300">
                          {targetText}
                        </div>
                        <div className="text-xs text-gray-400 font-mono mt-0.5">
                          {ticket.kotNumber}
                        </div>
                      </div>
                      <span className="text-[11px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2.5 py-1 rounded-full font-bold">
                        Cooked & Waiting
                      </span>
                    </div>

                    <div className="text-xs text-gray-300 space-y-1">
                      {ticket.items.map((it, idx) => (
                        <div key={idx} className="font-semibold">
                          {it.quantity}x {it.itemName}
                        </div>
                      ))}
                    </div>

                    <div className="text-[11px] text-gray-400 border-t border-gray-800/80 pt-2 flex items-center justify-between">
                      <span>Placing Waiter: <span className="font-bold text-gray-200">{ticket.placedByName || "Waiter"}</span></span>
                      <span className="text-emerald-400 font-mono">Alarm ringing</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Out of Stock Rejection Modal */}
      {rejectModalKot && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={handleRejectItemSubmit}
            className="bg-gray-900 border border-gray-800 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl text-white"
          >
            <div className="flex items-center justify-between border-b border-gray-800 pb-3">
              <h3 className="font-black text-red-400 text-base flex items-center gap-2">
                <XCircle size={20} />
                Reject Item (Out of Stock)
              </h3>
              <button
                type="button"
                onClick={() => setRejectModalKot(null)}
                className="text-gray-400 hover:text-white p-1"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-xs text-gray-400">
              Rejecting marks the menu item <span className="text-red-400 font-bold">SOLD OUT</span> globally, alerts the placing waiter and manager, and allows them to adjust the ticket.
            </p>

            {rejectError && (
              <div className="text-xs text-red-400 bg-red-950/50 p-2.5 rounded-xl border border-red-800">
                {rejectError}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-300">Select Item:</label>
              <select
                value={selectedItemId}
                onChange={e => setSelectedItemId(e.target.value)}
                className="w-full bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
              >
                {rejectModalKot.items.map(it => (
                  <option key={it.menuItemId} value={it.menuItemId}>
                    {it.quantity}x {it.itemName}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-300">Mandatory Reason:</label>
              <input
                type="text"
                required
                placeholder="e.g. Ran out of paneer / Fresh milk finished"
                value={rejectReason}
                onChange={e => setRejectReason(e.target.value)}
                className="w-full bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectModalKot(null)}
                className="flex-1 py-2 text-xs font-bold bg-gray-800 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={rejectLoading}
                className="flex-1 py-2 text-xs font-black bg-red-600 hover:bg-red-500 text-white rounded-xl shadow"
              >
                {rejectLoading ? "Rejecting..." : "Confirm Reject"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
