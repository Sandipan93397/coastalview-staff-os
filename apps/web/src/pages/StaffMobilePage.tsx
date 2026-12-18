import React, { useState, useEffect, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import { useAlarm } from "../context/AlarmContext";
import { offlineSync } from "../utils/OfflineSyncEngine";
import { StaffStatusBar } from "../components/routing/StaffStatusBar";
import { WebAlarmAudio } from "../services/WebAlarmAudio";
import { startVisibilityPoll } from "../utils/visibilityPoll";
import { formatPaiseToINR, RoleName } from "@coastal-view/shared";
import {
  Bell,
  Wifi,
  WifiOff,
  CheckCircle,
  Camera,
  Utensils,
  Sparkles,
  RefreshCw,
  Smartphone,
  Shield,
  Coffee,
  Check,
  Upload
} from "lucide-react";

export const StaffMobilePage: React.FC = () => {
  const { user } = useAuth();
  const { activeAlarms, claimAlarm } = useAlarm();

  const [activeRole, setActiveRole] = useState<RoleName>(
    (user?.role as RoleName) || "housekeeping"
  );
  const [activeTab, setActiveTab] = useState<"tasks" | "alarms" | "proof">("tasks");
  const [tasks, setTasks] = useState<{
    dirtyRooms: any[];
    serviceRequests: any[];
    readyOrders: any[];
    kitchenTickets: any[];
  }>({
    dirtyRooms: [],
    serviceRequests: [],
    readyOrders: [],
    kitchenTickets: []
  });

  const [loading, setLoading] = useState(false);
  const [isOnline, setIsOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const [pendingQueueCount, setPendingQueueCount] = useState(0);
  const [successToast, setSuccessToast] = useState<string | null>(null);

  // Photo Proof Capture Modal / State
  const [photoRoomNumber, setPhotoRoomNumber] = useState<string | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photoNotes, setPhotoNotes] = useState<string>("");
  const [verifyingPhoto, setVerifyingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Wake lock
  const [wakeLockActive, setWakeLockActive] = useState(false);

  useEffect(() => {
    if (user?.role) {
      setActiveRole(user.role as RoleName);
    }
  }, [user]);

  // Subscribe to offline sync state
  useEffect(() => {
    const unsub = offlineSync.subscribe((online, count) => {
      setIsOnline(online);
      setPendingQueueCount(count);
    });
    return unsub;
  }, []);

  // Fetch staff task stream
  const fetchTasks = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/staff/tasks");
      if (res.ok) {
        const data = await res.json();
        setTasks({
          dirtyRooms: data.dirtyRooms || [],
          serviceRequests: data.serviceRequests || [],
          readyOrders: data.readyOrders || [],
          kitchenTickets: data.kitchenTickets || []
        });
      }
    } catch {
      // Offline fallback
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    return startVisibilityPoll(fetchTasks, 6000);
  }, [activeRole]);

  const showToast = (msg: string) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), 3500);
  };

  // 1-Tap WakeLock Toggle
  const toggleWakeLock = async () => {
    if (wakeLockActive) {
      WebAlarmAudio.releaseWakeLock();
      setWakeLockActive(false);
    } else {
      const acquired = await WebAlarmAudio.enableWakeLock();
      setWakeLockActive(acquired);
      if (acquired) showToast("Screen Wake-Lock Active (Shift Mode)");
    }
  };

  // 1-Tap Claim Alarm from Mobile
  const handleClaim = async (alarmId: string) => {
    if (isOnline) {
      const res = await claimAlarm(alarmId);
      if (res.success) {
        WebAlarmAudio.stopAlarm();
        showToast("Alarm claimed by you! Proceed to task.");
        fetchTasks();
      } else {
        alert(res.error || "Could not claim alarm.");
      }
    } else {
      // Offline queue
      await offlineSync.enqueue("claim_alarm", { alarmId });
      WebAlarmAudio.stopAlarm();
      showToast("Offline: Claim recorded locally & will sync.");
    }
  };

  // 1-Tap Mark Room Clean (Housekeeping)
  const handleMarkClean = async (roomNumber: string) => {
    if (isOnline) {
      try {
        const res = await fetch("/api/v1/staff/verify-cleaning", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ roomNumber, notes: "Quick cleaned from staff mobile app" })
        });
        if (res.ok) {
          showToast(`Room ${roomNumber} marked Clean & Available!`);
          fetchTasks();
        }
      } catch {
        // Enqueue offline
        await offlineSync.enqueue("clean_room", { roomNumber });
        showToast(`Offline: Room ${roomNumber} cleaning queued.`);
      }
    } else {
      await offlineSync.enqueue("clean_room", { roomNumber });
      showToast(`Offline: Room ${roomNumber} cleaning queued.`);
      // Optimistic update
      setTasks(prev => ({
        ...prev,
        dirtyRooms: prev.dirtyRooms.filter(r => r.roomNumber !== roomNumber)
      }));
    }
  };

  // 1-Tap Mark Order Delivered (Waiter)
  const handleMarkDelivered = async (orderId: string, orderNumber: string, roomNum?: string) => {
    if (isOnline) {
      try {
        const res = await fetch(`/api/v1/orders/${orderId}/status`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "delivered" })
        });
        if (res.ok) {
          showToast(`Order #${orderNumber} marked Delivered to Room ${roomNum || "Dine-in"}!`);
          fetchTasks();
        }
      } catch {
        await offlineSync.enqueue("deliver_order", { orderId });
        showToast(`Offline: Order #${orderNumber} delivery queued.`);
      }
    } else {
      await offlineSync.enqueue("deliver_order", { orderId });
      showToast(`Offline: Order #${orderNumber} delivery queued.`);
      setTasks(prev => ({
        ...prev,
        readyOrders: prev.readyOrders.filter(o => o.id !== orderId)
      }));
    }
  };

  // Photo proof capture handler
  const handlePhotoCapture = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setPhotoPreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleVerifyPhotoProof = async () => {
    if (!photoRoomNumber) return;
    setVerifyingPhoto(true);

    try {
      const res = await fetch("/api/v1/staff/verify-cleaning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomNumber: photoRoomNumber,
          photoData: photoPreview,
          notes: photoNotes || "Verified with Android photo capture"
        })
      });

      if (res.ok) {
        showToast(`Room ${photoRoomNumber} Verified & Cleaned!`);
        setPhotoRoomNumber(null);
        setPhotoPreview(null);
        setPhotoNotes("");
        fetchTasks();
      }
    } catch {
      await offlineSync.enqueue("clean_room", { roomNumber: photoRoomNumber });
      showToast(`Offline: Photo verification queued for Room ${photoRoomNumber}`);
      setPhotoRoomNumber(null);
    } finally {
      setVerifyingPhoto(false);
    }
  };

  // Filter alarms matching current role
  const relevantAlarms = activeAlarms.filter(
    (a: any) => a.targetRoles.length === 0 || a.targetRoles.includes(activeRole)
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans pb-20 select-none">
      {/* Top Android Header & Status Bar */}
      <div className="px-3 pt-3 text-slate-900">
        <StaffStatusBar />
      </div>
      <header className="sticky top-0 z-40 bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center justify-between shadow-md">
        <div className="flex items-center gap-2.5">
          <img
            src="/coastal-view-logo.jpg"
            alt="Logo"
            className="w-8 h-8 rounded-full border border-amber-400 object-cover"
          />
          <div>
            <h1 className="text-sm font-extrabold tracking-tight text-white flex items-center gap-1.5">
              Coastal View Staff
              <span className="text-[10px] bg-blue-900/80 text-blue-300 px-1.5 py-0.5 rounded uppercase font-semibold">
                {activeRole}
              </span>
            </h1>
            <p className="text-[10px] text-slate-400">
              {user?.fullName || "Staff Member"} · Mandarmani Beach
            </p>
          </div>
        </div>

        {/* Connectivity & Actions */}
        <div className="flex items-center gap-2">
          {/* Online / Offline badge */}
          {isOnline ? (
            <span className="flex items-center gap-1 text-[10px] bg-emerald-950/80 text-emerald-400 border border-emerald-800/80 px-2 py-1 rounded-full font-bold">
              <Wifi className="w-3 h-3" /> Live
            </span>
          ) : (
            <span
              onClick={() => offlineSync.flushQueue()}
              className="flex items-center gap-1 text-[10px] bg-amber-950/90 text-amber-300 border border-amber-700 px-2 py-1 rounded-full font-bold cursor-pointer"
            >
              <WifiOff className="w-3 h-3 animate-pulse" /> {pendingQueueCount} Queued
            </span>
          )}

          {/* Wake Lock Screen On Toggle */}
          <button
            onClick={toggleWakeLock}
            className={`p-1.5 rounded-lg border transition-colors ${
              wakeLockActive
                ? "bg-amber-500/20 text-amber-400 border-amber-500"
                : "bg-slate-800 text-slate-400 border-slate-700"
            }`}
            title="Keep Screen Awake (Shift Mode)"
          >
            <Smartphone className="w-4 h-4" />
          </button>

          <button
            onClick={fetchTasks}
            className="p-1.5 rounded-lg bg-slate-800 text-slate-300 border border-slate-700 hover:text-white"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </header>

      {/* Floating Success Toast */}
      {successToast && (
        <div className="fixed top-16 left-4 right-4 z-50 bg-emerald-600 text-white font-bold text-xs py-2.5 px-4 rounded-xl shadow-lg flex items-center justify-between animate-in slide-in-from-top">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4" />
            <span>{successToast}</span>
          </div>
        </div>
      )}

      {/* Urgent Audio Alarm Notification Card */}
      {relevantAlarms.length > 0 && (
        <div className="mx-4 mt-3 p-4 bg-gradient-to-r from-red-950 via-red-900 to-amber-950 border-2 border-red-500 rounded-2xl shadow-xl animate-pulse">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2">
              <span className="p-2 bg-red-600 text-white rounded-xl shadow">
                <Bell className="w-5 h-5 animate-bounce" />
              </span>
              <div>
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-red-200">
                  {relevantAlarms[0].urgency.toUpperCase()} ALARM · ESCALATION LVL {relevantAlarms[0].escalationLevel}
                </span>
                <h3 className="text-base font-black text-white leading-tight">
                  {relevantAlarms[0].title}
                </h3>
              </div>
            </div>
            {relevantAlarms[0].roomNumber && (
              <span className="bg-red-800 text-white font-mono font-bold text-xs px-2.5 py-1 rounded-lg">
                Room {relevantAlarms[0].roomNumber}
              </span>
            )}
          </div>

          <p className="text-xs text-red-100 mt-2 font-medium">
            {relevantAlarms[0].description}
          </p>

          <div className="mt-3.5">
            <button
              onClick={() => handleClaim(relevantAlarms[0].id)}
              className="w-full py-3 bg-white hover:bg-red-50 text-red-900 font-extrabold text-sm rounded-xl shadow-lg flex items-center justify-center gap-2 transition-transform active:scale-95"
            >
              <Check className="w-5 h-5" />
              1-TAP CLAIM TASK & SILENCE ALARM
            </button>
          </div>
        </div>
      )}

      {/* Main Task View Body */}
      <main className="flex-1 p-4 space-y-4">
        {/* Role Segmented Tabs (Quick switch for test & operations) */}
        <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs">
          <button
            onClick={() => setActiveRole("housekeeping")}
            className={`flex-1 py-1.5 rounded-lg font-bold transition-all ${
              activeRole === "housekeeping"
                ? "bg-teal-600 text-white shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            🧹 Housekeeping
          </button>
          <button
            onClick={() => setActiveRole("waiter")}
            className={`flex-1 py-1.5 rounded-lg font-bold transition-all ${
              activeRole === "waiter"
                ? "bg-amber-600 text-white shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            🍽️ Waiter
          </button>
          <button
            onClick={() => setActiveRole("cook")}
            className={`flex-1 py-1.5 rounded-lg font-bold transition-all ${
              activeRole === "cook"
                ? "bg-rose-600 text-white shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            👨‍🍳 Cook
          </button>
        </div>

        {/* 1. HOUSEKEEPING TASKS */}
        {activeRole === "housekeeping" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-teal-400" />
                Dirty Rooms Requiring Cleaning ({tasks.dirtyRooms.length})
              </h2>
            </div>

            {tasks.dirtyRooms.map((room) => (
              <div
                key={room.id}
                className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 space-y-2.5 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-9 h-9 rounded-lg bg-red-950/70 border border-red-700/60 flex items-center justify-center font-bold text-red-300 text-sm">
                      {room.roomNumber}
                    </span>
                    <div>
                      <h4 className="text-sm font-bold text-white">Room {room.roomNumber}</h4>
                      <p className="text-[11px] text-slate-400">Floor {room.floor} · Vacated / Dirty</p>
                    </div>
                  </div>
                  <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded bg-red-900/60 text-red-300">
                    Needs Sanitization
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    onClick={() => handleMarkClean(room.roomNumber)}
                    className="py-2.5 bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs rounded-lg flex items-center justify-center gap-1.5 shadow"
                  >
                    <CheckCircle className="w-4 h-4" /> 1-Tap Clean
                  </button>
                  <button
                    onClick={() => {
                      setPhotoRoomNumber(room.roomNumber);
                      setPhotoPreview(null);
                      setPhotoNotes("");
                      fileInputRef.current?.click();
                    }}
                    className="py-2.5 bg-slate-800 hover:bg-slate-700 text-teal-300 font-bold text-xs rounded-lg border border-teal-800/80 flex items-center justify-center gap-1.5"
                  >
                    <Camera className="w-4 h-4" /> Photo Proof
                  </button>
                </div>
              </div>
            ))}

            {tasks.dirtyRooms.length === 0 && (
              <div className="py-12 text-center bg-slate-900/50 rounded-xl border border-slate-800">
                <CheckCircle className="w-8 h-8 text-emerald-400 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-300">All Rooms Clean!</p>
                <p className="text-[11px] text-slate-500">No rooms currently waiting for housekeeping.</p>
              </div>
            )}

            {/* In-Room Guest Service Requests */}
            {tasks.serviceRequests.length > 0 && (
              <div className="pt-2 space-y-2">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                  Guest Digital Calls ({tasks.serviceRequests.length})
                </h3>
                {tasks.serviceRequests.map((req) => (
                  <div key={req.id} className="bg-slate-900 border border-slate-800 p-3 rounded-xl flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-white block">{req.title}</span>
                      <span className="text-[11px] text-slate-400">{req.description}</span>
                    </div>
                    <button
                      onClick={async () => {
                        await offlineSync.enqueue("complete_service_request", { requestId: req.id });
                        showToast(`Request for Room ${req.roomNumber} marked done!`);
                        fetchTasks();
                      }}
                      className="px-3 py-1.5 bg-teal-700 text-white text-xs font-bold rounded-lg"
                    >
                      Done
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 2. WAITER TASKS */}
        {activeRole === "waiter" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
                <Utensils className="w-3.5 h-3.5 text-amber-400" />
                Ready for Pickup from Kitchen ({tasks.readyOrders.length})
              </h2>
            </div>

            {tasks.readyOrders.map((order) => (
              <div
                key={order.id}
                className="bg-slate-900 border-2 border-emerald-500/70 rounded-xl p-3.5 space-y-2.5 shadow-md animate-pulse"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-amber-400 text-xs">
                    Order #{order.orderNumber}
                  </span>
                  <span className="bg-emerald-900 text-emerald-300 text-[10px] font-bold px-2 py-0.5 rounded uppercase">
                    Cook Ready
                  </span>
                </div>

                <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800">
                  <div className="text-sm font-extrabold text-white">
                    Deliver To: {order.roomNumber ? `Room ${order.roomNumber}` : "Direct Takeaway"}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Total Amount: {order.subtotalPaise ? formatPaiseToINR(order.subtotalPaise) : "Room Bill"}
                  </div>
                </div>

                <button
                  onClick={() => handleMarkDelivered(order.id, order.orderNumber, order.roomNumber)}
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs rounded-lg flex items-center justify-center gap-2 shadow-lg"
                >
                  <Check className="w-4 h-4" /> 1-Tap Delivered to Guest
                </button>
              </div>
            ))}

            {tasks.readyOrders.length === 0 && (
              <div className="py-12 text-center bg-slate-900/50 rounded-xl border border-slate-800">
                <Coffee className="w-8 h-8 text-amber-400 mx-auto mb-2" />
                <p className="text-xs font-bold text-slate-300">Kitchen Queue Clear</p>
                <p className="text-[11px] text-slate-500">No food orders awaiting room service delivery.</p>
              </div>
            )}
          </div>
        )}

        {/* 3. COOK TASKS (KDS) */}
        {activeRole === "cook" && (
          <div className="space-y-3">
            <h2 className="text-xs font-bold text-slate-400 uppercase tracking-wider">
              Kitchen Preparation Tickets ({tasks.kitchenTickets.length})
            </h2>

            {tasks.kitchenTickets.map((ticket) => (
              <div
                key={ticket.id}
                className={`bg-slate-900 rounded-xl p-3.5 space-y-2 border ${
                  ticket.status === "placed"
                    ? "border-rose-500"
                    : "border-amber-500"
                }`}
              >
                <div className="flex justify-between items-center text-xs">
                  <span className="font-mono font-bold text-amber-400">#{ticket.orderNumber}</span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                    ticket.status === "placed" ? "bg-rose-950 text-rose-300" : "bg-amber-950 text-amber-300"
                  }`}>
                    {ticket.status}
                  </span>
                </div>

                <div className="text-sm font-bold text-white">
                  {ticket.title}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  {ticket.status === "placed" && (
                    <button
                      onClick={async () => {
                        await fetch(`/api/v1/orders/${ticket.id}/status`, {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ status: "preparing" })
                        });
                        showToast(`Started preparing #${ticket.orderNumber}`);
                        fetchTasks();
                      }}
                      className="col-span-2 py-2.5 bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs rounded-lg"
                    >
                      🍳 Start Cooking
                    </button>
                  )}
                  {ticket.status === "preparing" && (
                    <button
                      onClick={async () => {
                        await fetch(`/api/v1/orders/${ticket.id}/status`, {
                          method: "PATCH",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ status: "ready" })
                        });
                        showToast(`Order #${ticket.orderNumber} Ready! Waiter Notified.`);
                        fetchTasks();
                      }}
                      className="col-span-2 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg"
                    >
                      🔔 Mark Ready (Chime Waiter)
                    </button>
                  )}
                </div>
              </div>
            ))}

            {tasks.kitchenTickets.length === 0 && (
              <div className="py-12 text-center bg-slate-900/50 rounded-xl border border-slate-800">
                <p className="text-xs font-bold text-slate-300">All Orders Prepared!</p>
                <p className="text-[11px] text-slate-500">Standing by for next order punch.</p>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Hidden File Input for Android Camera / Photo Proof */}
      <input
        type="file"
        ref={fileInputRef}
        accept="image/*"
        capture="environment"
        onChange={handlePhotoCapture}
        className="hidden"
      />

      {/* Photo Proof Review Modal */}
      {photoRoomNumber && photoPreview && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 w-full max-w-sm space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Camera className="w-4 h-4 text-teal-400" />
                Photo Proof: Room {photoRoomNumber}
              </h3>
              <button
                onClick={() => {
                  setPhotoRoomNumber(null);
                  setPhotoPreview(null);
                }}
                className="text-slate-400 hover:text-white text-xs font-bold"
              >
                Cancel
              </button>
            </div>

            <div className="relative rounded-xl overflow-hidden border border-slate-700 aspect-video bg-black flex items-center justify-center">
              <img src={photoPreview} alt="Cleaning Proof" className="w-full h-full object-cover" />
              <div className="absolute bottom-2 left-2 bg-black/70 backdrop-blur-sm px-2 py-0.5 rounded text-[10px] font-mono text-teal-300">
                ROOM {photoRoomNumber} · {new Date().toLocaleTimeString()}
              </div>
            </div>

            <input
              type="text"
              placeholder="Optional notes (e.g. linen changed, floor sanitized)"
              value={photoNotes}
              onChange={(e) => setPhotoNotes(e.target.value)}
              className="w-full text-xs px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-white"
            />

            <button
              onClick={handleVerifyPhotoProof}
              disabled={verifyingPhoto}
              className="w-full py-3 bg-teal-600 hover:bg-teal-500 text-white font-bold text-xs rounded-xl shadow-lg flex items-center justify-center gap-1.5"
            >
              <Upload className="w-4 h-4" />
              {verifyingPhoto ? "Submitting Proof..." : "Confirm & Mark Clean"}
            </button>
          </div>
        </div>
      )}

      {/* Bottom Sticky Mobile Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 bg-slate-900 border-t border-slate-800 px-6 py-2 flex items-center justify-between text-[11px] text-slate-400">
        <button
          onClick={() => setActiveTab("tasks")}
          className={`flex flex-col items-center gap-0.5 ${
            activeTab === "tasks" ? "text-teal-400 font-bold" : ""
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>My Tasks</span>
        </button>

        <button
          onClick={() => {
            window.location.href = "/";
          }}
          className="flex flex-col items-center gap-0.5 hover:text-white"
        >
          <Shield className="w-4 h-4" />
          <span>PMS Web</span>
        </button>

        <button
          onClick={toggleWakeLock}
          className={`flex flex-col items-center gap-0.5 ${
            wakeLockActive ? "text-amber-400 font-bold" : ""
          }`}
        >
          <Smartphone className="w-4 h-4" />
          <span>WakeLock</span>
        </button>
      </nav>
    </div>
  );
};
