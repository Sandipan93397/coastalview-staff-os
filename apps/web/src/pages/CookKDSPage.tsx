import React, { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import { useAlarm } from "../context/AlarmContext";
import { WebAlarmAudio } from "../services/WebAlarmAudio";
import { StaffStatusBar } from "../components/routing/StaffStatusBar";
import { AlarmBanner } from "../components/ui/AlarmBanner";
import { AppUpdateButton } from "../components/ui/AppUpdateButton";
import { startVisibilityPoll } from "../utils/visibilityPoll";
import { CookBoardResponseDTO, KotDTO, formatTableLabel } from "@coastal-view/shared";
import {
  Flame,
  CheckCircle,
  AlertTriangle,
  XCircle,
  Volume2,
  VolumeX,
  LogOut,
  X,
  Sparkles,
  RefreshCw,
  Clock,
  Wifi,
  WifiOff,
  Eye,
  Ban
} from "lucide-react";

type BoardFilter = "mine" | "all";

export const CookKDSPage: React.FC = () => {
  const { user, logout } = useAuth();
  const {
    sseStatus,
    lastSyncAt,
    activeAlarms,
    seenAlarm,
    subscribeKitchenUpdates,
    resyncAll
  } = useAlarm();

  const [board, setBoard] = useState<CookBoardResponseDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filterMode, setFilterMode] = useState<BoardFilter>("mine");
  const [searchQuery, setSearchQuery] = useState("");
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [audioUnlocked, setAudioUnlocked] = useState(WebAlarmAudio.isAudioUnlocked());

  useEffect(() => WebAlarmAudio.subscribeUnlockState(setAudioUnlocked), []);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showLoadModal, setShowLoadModal] = useState(false);

  // Reject Offer / Item Modal State
  const [rejectModalKot, setRejectModalKot] = useState<KotDTO | null>(null);
  const [rejectReason, setRejectReason] = useState<"out_of_stock" | "too_busy" | "other">("too_busy");
  const [selectedItemId, setSelectedItemId] = useState<string>("");
  const [rejectDetails, setRejectDetails] = useState<string>("");

  // Lead Cook / Manager Sold-Out Menu Control
  const canManageKitchenExtras = Boolean(user?.leadCook || user?.role === "owner" || user?.role === "manager");
  const [soldOutModalOpen, setSoldOutModalOpen] = useState(false);
  const [soldOutItems, setSoldOutItems] = useState<{ id: string; name: string; categoryName: string; isSoldOut: boolean }[]>([]);
  const [soldOutQuery, setSoldOutQuery] = useState("");
  const [togglingSoldOutId, setTogglingSoldOutId] = useState<string | null>(null);
  const [rejectLoading, setRejectLoading] = useState(false);
  const [rejectError, setRejectError] = useState("");

  // Pull-to-refresh touch tracking
  const pullStartYRef = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const fetchBoard = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await fetch("/api/v1/kitchen/board", { cache: "no-store" });
      if (res.ok) {
        const data: CookBoardResponseDTO = await res.json();
        setBoard(data);
      }
    } catch {
      // keep existing board state while offline
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const runReconcileAndRefresh = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/kitchen/reconcile", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        if (data.board) {
          setBoard(data.board);
          setLoading(false);
          return;
        }
      }
    } catch {
      // fallback to normal fetch
    }
    await fetchBoard();
  }, [fetchBoard]);

  // Initial reconcile + load + SSE subscription + 30s safety-net poll + 1s timer tick
  useEffect(() => {
    runReconcileAndRefresh();
    const unsubscribe = subscribeKitchenUpdates(() => {
      fetchBoard();
    });
    const handleAppResume = () => {
      fetchBoard();
    };
    window.addEventListener("coastal:app-resume", handleAppResume);
    const stopSafetyPoll = startVisibilityPoll(() => {
      fetchBoard();
    }, 30_000, { runImmediately: false });
    const clockTick = setInterval(() => {
      if (!document.hidden) setNowTick(Date.now());
    }, 1000);

    return () => {
      unsubscribe();
      window.removeEventListener("coastal:app-resume", handleAppResume);
      stopSafetyPoll();
      clearInterval(clockTick);
    };
  }, [fetchBoard, runReconcileAndRefresh, subscribeKitchenUpdates]);

  const handlePullRefresh = async () => {
    await resyncAll();
    await fetchBoard(true);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY <= 5) {
      pullStartYRef.current = e.touches[0]?.clientY ?? null;
    } else {
      pullStartYRef.current = null;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (pullStartYRef.current === null) return;
    const endY = e.changedTouches[0]?.clientY ?? 0;
    if (endY - pullStartYRef.current > 75) {
      handlePullRefresh();
    }
    pullStartYRef.current = null;
  };

  const handleUnlockAudio = async () => {
    const ok = await WebAlarmAudio.unlockAudio();
    setAudioUnlocked(ok);
    if (ok) showToast("Kitchen audio buzzer enabled!");
  };

  const handleToggleShift = async () => {
    if (!board) return;
    try {
      const nextOnDuty = !board.status.onDuty;
      const res = await fetch("/api/v1/routing/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onDuty: nextOnDuty })
      });
      if (res.ok) {
        await runReconcileAndRefresh();
        showToast(nextOnDuty ? "Station: ON DUTY" : "Station: OFF DUTY");
      }
    } catch {
      showToast("Failed to toggle duty");
    }
  };

  const handleAcceptTicket = async (kotId: string) => {
    try {
      const res = await fetch(`/api/v1/kitchen/kots/${kotId}/accept`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || "Already taken");
        await fetchBoard();
        return;
      }
      if (data.board) setBoard(data.board);
      else await fetchBoard();
      showToast("Accepted! Cooking timer started.");
    } catch {
      showToast("Connection failed");
    }
  };

  const openRejectModal = (kot: KotDTO) => {
    setRejectModalKot(kot);
    setRejectReason("too_busy");
    setSelectedItemId(kot.items[0]?.menuItemId || "");
    setRejectDetails("");
    setRejectError("");
  };

  const handleRejectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalKot) return;
    if (rejectReason === "out_of_stock" && !selectedItemId) {
      setRejectError("Please select the out-of-stock item.");
      return;
    }
    if (rejectReason === "other" && !rejectDetails.trim()) {
      setRejectError("Please enter a reason.");
      return;
    }

    setRejectLoading(true);
    setRejectError("");
    try {
      const res = await fetch(`/api/v1/kitchen/kots/${rejectModalKot.id}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: rejectReason,
          details: rejectDetails.trim() || undefined,
          menuItemId: rejectReason === "out_of_stock" ? selectedItemId : undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRejectError(data.error || "Failed to reject order");
        return;
      }
      setRejectModalKot(null);
      if (data.board) setBoard(data.board);
      else await fetchBoard();
      showToast(
        rejectReason === "out_of_stock"
          ? "Item marked Sold Out & passed to next cook"
          : "Order passed to next available cook"
      );
    } catch {
      setRejectError("Connection failed");
    } finally {
      setRejectLoading(false);
    }
  };

  const handleToggleItemCheck = async (kotId: string, idx: number, checked: boolean) => {
    try {
      const res = await fetch(`/api/v1/kitchen/kots/${kotId}/items/${idx}/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checked })
      });
      if (res.ok) {
        await fetchBoard();
      }
    } catch {
      // ignore transient
    }
  };

  const handleMarkReady = async (kotId: string) => {
    try {
      const res = await fetch(`/api/v1/kitchen/kots/${kotId}/ready`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || "Failed to mark ready");
        return;
      }
      if (data.board) setBoard(data.board);
      else await fetchBoard();
      showToast("Order ready! Waiter notified.");
    } catch {
      showToast("Error marking ticket ready");
    }
  };

  const handleRunningLate = async (kotId: string, minutes = 10) => {
    try {
      const res = await fetch(`/api/v1/kitchen/kots/${kotId}/running-late`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minutes })
      });
      if (res.ok) {
        showToast(`Added +${minutes}m prep time`);
        await fetchBoard();
      }
    } catch {
      showToast("Failed to add delay");
    }
  };

  const handleTakeOver = async (kotId: string) => {
    try {
      const res = await fetch(`/api/v1/kitchen/kots/${kotId}/take-over`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cook take-over from KDS" })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.board) setBoard(data.board);
        else await fetchBoard();
        showToast("Ticket taken over!");
      } else {
        showToast(data.error || "Not permitted to take over");
      }
    } catch {
      showToast("Failed to take over ticket");
    }
  };

  const openSoldOutDrawer = async () => {
    setSoldOutModalOpen(true);
    try {
      const res = await fetch("/api/v1/orders/menu");
      if (res.ok) {
        const data = await res.json();
        setSoldOutItems(
          (data.items || []).map((it: any) => ({
            id: it.id,
            name: it.name,
            categoryName: it.categoryName || "Menu",
            isSoldOut: Boolean(it.isSoldOut)
          }))
        );
      }
    } catch {
      showToast("Failed to load menu items");
    }
  };

  const handleToggleSoldOut = async (itemId: string) => {
    setTogglingSoldOutId(itemId);
    try {
      const res = await fetch(`/api/v1/orders/menu/${itemId}/toggle-sold-out`, { method: "PATCH" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || "Failed to update sold-out status");
        return;
      }
      setSoldOutItems(prev => prev.map(it => (it.id === itemId ? { ...it, isSoldOut: Boolean(data.isSoldOut) } : it)));
      showToast(data.isSoldOut ? "Item marked Sold Out" : "Item marked Available");
    } catch {
      showToast("Connection failed");
    } finally {
      setTogglingSoldOutId(null);
    }
  };

  const getElapsedSeconds = (iso: string) =>
    Math.max(0, Math.floor((nowTick - new Date(iso).getTime()) / 1000));

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
  };

  const getTargetLabel = (t: KotDTO) =>
    t.tableNumber ? formatTableLabel(t.tableNumber).toUpperCase() : t.roomNumber ? `ROOM ${t.roomNumber}` : "TAKEAWAY";

  const matchesSearch = (t: KotDTO) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      t.kotNumber.toLowerCase().includes(q) ||
      (t.roomNumber || "").toLowerCase().includes(q) ||
      (t.tableNumber || "").toLowerCase().includes(q) ||
      (t.waiterName || "").toLowerCase().includes(q) ||
      t.items.some(i => i.itemName.toLowerCase().includes(q))
    );
  };

  const incomingForYou = (board?.incomingForYou || []).filter(matchesSearch);
  const preparingMine = (board?.preparingMine || [])
    .filter(matchesSearch)
    .sort((a, b) => new Date(a.acceptedAt || a.createdAt).getTime() - new Date(b.acceptedAt || b.createdAt).getTime());
  const readyForPickup = (board?.readyForPickup || []).filter(matchesSearch);
  const allKitchenOthers = (board?.allKitchen || []).filter(
    k => !k.offeredToMe && !k.assignedToMe && matchesSearch(k)
  );

  const amberMin = board?.timerThresholds?.amberMinutes ?? 10;
  const redMin = board?.timerThresholds?.redMinutes ?? 20;
  const overdueCount = (board?.preparingMine || []).filter(
    k => getElapsedSeconds(k.acceptedAt || k.createdAt) >= redMin * 60
  ).length;
  const isTrulyEmpty =
    !loading &&
    sseStatus === "live" &&
    incomingForYou.length === 0 &&
    preparingMine.length === 0 &&
    readyForPickup.length === 0 &&
    (filterMode === "mine" || allKitchenOthers.length === 0);

  const matchingKitchenAlarm = activeAlarms.find(
    a => a.alarmType === "order_for_kitchen" || incomingForYou.some(k => k.id === a.kotId)
  );

  return (
    <div
      className="min-h-screen w-full max-w-full overflow-x-hidden bg-gray-950 text-white font-sans flex flex-col selection:bg-orange-500 selection:text-white"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      data-testid="cook-kds-page"
    >
      <AlarmBanner />
      {/* Sound Unlock Banner */}
      {!audioUnlocked && (
        <button
          type="button"
          onClick={handleUnlockAudio}
          className="w-full bg-orange-600 hover:bg-orange-700 text-white text-xs px-3 py-2 font-bold flex items-center justify-between gap-2 text-left cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0">
            <AlertTriangle size={16} className="shrink-0 animate-pulse" />
            <span className="truncate">Tap to enable kitchen sound buzzer</span>
          </span>
          <span className="bg-white text-orange-950 px-2.5 py-1 rounded-full text-[11px] font-black uppercase shrink-0">
            Enable
          </span>
        </button>
      )}

      {/* Compact Single-Line Header (360px safe, zero wrap/clip) */}
      <header className="bg-gray-900 border-b border-gray-800 px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-orange-600/20 text-orange-400 border border-orange-500/30 flex items-center justify-center shrink-0">
            <Flame size={20} />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-black tracking-tight text-white leading-tight truncate">
              Kitchen
            </h1>
            <p className="text-xs text-gray-400 truncate">
              {board?.cookName || user?.fullName || "Chef"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
          <button
            type="button"
            onClick={handleToggleShift}
            data-testid="header-duty-btn"
            className={`px-2.5 py-1.5 min-h-[38px] rounded-xl text-xs font-black whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
              board?.status.onDuty !== false
                ? "bg-emerald-600 text-white"
                : "bg-gray-800 text-gray-300 border border-gray-700"
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                board?.status.onDuty !== false ? "bg-white animate-pulse" : "bg-gray-500"
              }`}
            />
            <span>{board?.status.onDuty !== false ? "On Duty" : "Off Duty"}</span>
          </button>

          <button
            type="button"
            onClick={handleUnlockAudio}
            aria-label="Toggle Sound"
            className={`p-2 min-h-[38px] min-w-[38px] rounded-xl border flex items-center justify-center cursor-pointer ${
              audioUnlocked
                ? "border-orange-500/50 text-orange-400 bg-orange-500/10"
                : "border-gray-700 text-gray-400 bg-gray-800"
            }`}
          >
            {audioUnlocked ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>

          <AppUpdateButton variant="dark" />

          <button
            type="button"
            onClick={() => logout()}
            aria-label="Sign Out"
            className="p-2 min-h-[38px] min-w-[38px] rounded-xl border border-gray-700 bg-gray-800 text-gray-300 hover:text-red-400 flex items-center justify-center cursor-pointer"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      {/* Connection Status + Last Updated + Mine/All Filter Bar */}
      <div className="bg-gray-900/70 border-b border-gray-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span
            data-testid="kds-connection-badge"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold border ${
              sseStatus === "live"
                ? "bg-emerald-950 text-emerald-300 border-emerald-700"
                : sseStatus === "reconnecting"
                ? "bg-amber-950 text-amber-300 border-amber-700"
                : "bg-red-950 text-red-300 border-red-700"
            }`}
          >
            {sseStatus === "offline" ? <WifiOff size={12} /> : <Wifi size={12} />}
            {sseStatus === "live" ? "Live" : sseStatus === "reconnecting" ? "Reconnecting" : "Offline"}
          </span>
          <span className="text-[11px] text-gray-400">
            {lastSyncAt
              ? `Updated ${new Date(lastSyncAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`
              : "Syncing..."}
          </span>
          <button
            type="button"
            onClick={handlePullRefresh}
            className="p-1 rounded-lg bg-gray-800 border border-gray-700 text-gray-300 hover:text-white cursor-pointer"
            title="Refresh now"
          >
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
          </button>
        </div>

        {/* Mine / All Filter Switch + Lead Cook Sold Out */}
        <div className="flex items-center gap-1.5">
          {canManageKitchenExtras && (
            <button
              type="button"
              onClick={openSoldOutDrawer}
              data-testid="kds-sold-out-btn"
              className="px-2.5 py-1 rounded-lg text-xs font-black bg-amber-600/90 hover:bg-amber-500 text-white whitespace-nowrap flex items-center gap-1 cursor-pointer"
              title="Mark kitchen items sold out"
            >
              <Ban size={12} />
              <span>Sold Out</span>
            </button>
          )}
          <div className="flex bg-gray-800 p-0.5 rounded-lg border border-gray-700">
            <button
              type="button"
              onClick={() => setFilterMode("mine")}
              className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                filterMode === "mine" ? "bg-orange-600 text-white" : "text-gray-400"
              }`}
            >
              Mine
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("all")}
              className={`px-3 py-1 rounded-md text-xs font-bold cursor-pointer ${
                filterMode === "all" ? "bg-orange-600 text-white" : "text-gray-400"
              }`}
            >
              All ({board?.allKitchen.length || 0})
            </button>
          </div>
        </div>
      </div>

      {/* Dark Status & Availability Card */}
      <div className="px-3 pt-3">
        <StaffStatusBar
          theme="dark"
          hideOffers={true}
          statusOverride={board?.status}
          loadOverride={board?.load}
          onLoadClick={() => setShowLoadModal(true)}
          onAfterStatusAction={runReconcileAndRefresh}
        />
      </div>

      {/* Seen Snooze Bar when alarm is actively ringing for this cook */}
      {matchingKitchenAlarm && (
        <div className="px-3 pt-2">
          <div className="bg-rose-950 border border-rose-500 rounded-xl p-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-rose-200 truncate">
              Alarm ringing: {matchingKitchenAlarm.title}
            </span>
            <button
              type="button"
              onClick={() => seenAlarm(matchingKitchenAlarm.id)}
              className="px-3 py-1.5 min-h-[38px] rounded-lg bg-rose-600 text-white text-xs font-black flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <Eye size={14} />
              Seen (60s)
            </button>
          </div>
        </div>
      )}

      {/* Inline Feedback Banner (never overlaps action buttons) */}
      {toastMessage && (
        <div className="px-3 pt-2">
          <div className="bg-orange-600 text-white px-3 py-2 rounded-xl font-bold text-xs flex items-center gap-2">
            <Sparkles size={14} className="shrink-0" />
            <span>{toastMessage}</span>
          </div>
        </div>
      )}

      {/* Kitchen Summary KPI Strip + Quick Search */}
      <div className="px-3 pt-2.5 space-y-2">
        <div className="grid grid-cols-4 gap-1.5 text-center">
          <div className="bg-orange-950/60 border border-orange-500/40 rounded-xl py-1.5 px-1">
            <div className="text-[10px] font-bold uppercase text-orange-300">Incoming</div>
            <div className="text-base font-black text-white tabular-nums">{board?.incomingForYou.length || 0}</div>
          </div>
          <div className="bg-blue-950/60 border border-blue-500/40 rounded-xl py-1.5 px-1">
            <div className="text-[10px] font-bold uppercase text-blue-300">Preparing</div>
            <div className="text-base font-black text-white tabular-nums">{board?.preparingMine.length || 0}</div>
          </div>
          <div className={`border rounded-xl py-1.5 px-1 ${overdueCount > 0 ? "bg-rose-950 border-rose-500 animate-pulse" : "bg-gray-900 border-gray-800"}`}>
            <div className={`text-[10px] font-bold uppercase ${overdueCount > 0 ? "text-rose-300" : "text-gray-400"}`}>Overdue</div>
            <div className={`text-base font-black tabular-nums ${overdueCount > 0 ? "text-rose-300" : "text-gray-300"}`}>{overdueCount}</div>
          </div>
          <div className="bg-emerald-950/60 border border-emerald-500/40 rounded-xl py-1.5 px-1">
            <div className="text-[10px] font-bold uppercase text-emerald-300">Ready</div>
            <div className="text-base font-black text-white tabular-nums">{board?.readyForPickup.length || 0}</div>
          </div>
        </div>
        <div className="relative">
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Filter by Room, Table, KOT#, or Dish..."
            className="w-full bg-gray-900 border border-gray-800 focus:border-orange-500 rounded-xl px-3 py-2 text-xs text-white placeholder-gray-500 outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 hover:text-white cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>
      </div>

      {/* Main Board */}
      <main className="flex-1 p-3 space-y-4">
        {isTrulyEmpty ? (
          <div
            data-testid="kds-empty-state"
            className="bg-gray-900 border border-gray-800 rounded-2xl p-8 text-center text-gray-400"
          >
            <p className="text-base font-bold text-gray-200">No orders waiting</p>
            <p className="text-xs text-gray-500 mt-1">
              Connected live. New kitchen tickets will appear here immediately.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* 1. INCOMING FOR YOU (Offered to me) */}
            <section
              data-testid="section-incoming"
              className="bg-gray-900 border border-orange-500/40 rounded-2xl p-3 space-y-3"
            >
              <div className="flex items-center justify-between border-b border-gray-800 pb-2">
                <h2 className="text-sm font-black uppercase tracking-wide text-orange-400 flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-orange-500 animate-ping" />
                  1. Incoming For You ({incomingForYou.length})
                </h2>
              </div>

              {incomingForYou.length === 0 ? (
                <p className="text-xs text-gray-500 py-4 text-center">No incoming offers for you.</p>
              ) : (
                incomingForYou.map(ticket => {
                  const waitSec = getElapsedSeconds(ticket.createdAt);
                  const expiresSec = ticket.offerExpiresAt
                    ? Math.max(0, Math.floor((new Date(ticket.offerExpiresAt).getTime() - nowTick) / 1000))
                    : null;

                  return (
                    <article
                      key={ticket.id}
                      data-testid={`incoming-ticket-${ticket.id}`}
                      className="bg-gray-950 border-2 border-orange-500 rounded-2xl p-3.5 space-y-3 shadow-lg"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-lg font-black text-white leading-tight">
                            {getTargetLabel(ticket)}
                          </div>
                          <div className="text-xs text-orange-300 font-bold mt-0.5">
                            {ticket.kotNumber} · {ticket.source.replace("_", " ")}
                          </div>
                          {ticket.waiterName && (
                            <div className="text-xs text-gray-400">Waiter: {ticket.waiterName}</div>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          {expiresSec !== null && (
                            <div className="text-xs font-black bg-orange-600 text-white px-2.5 py-1 rounded-lg">
                              Expires {formatTimer(expiresSec)}
                            </div>
                          )}
                          <div className="text-[11px] text-gray-400 mt-1 flex items-center justify-end gap-1">
                            <Clock size={11} />
                            Wait {formatTimer(waitSec)}
                          </div>
                        </div>
                      </div>

                      {/* Items (never empty!) */}
                      {ticket.hasMissingItems || ticket.items.length === 0 ? (
                        <div className="bg-red-950/80 border border-red-500 rounded-xl p-3 text-xs text-red-200 font-bold">
                          Error: Order has no items — manager alerted. Do not cook blind.
                        </div>
                      ) : (
                        <ul className="space-y-1.5 border-t border-b border-gray-800 py-2.5">
                          {ticket.items.map((item, idx) => (
                            <li key={idx} className="text-base font-bold text-white leading-snug">
                              <span className="text-orange-400 mr-1.5">{item.quantity}x</span>
                              <span>{item.itemName}</span>
                              {item.variantName && (
                                <span className="text-xs text-gray-400 ml-1">({item.variantName})</span>
                              )}
                              {item.modifiers && item.modifiers.length > 0 && (
                                <div className="text-xs text-amber-300 font-normal pl-5">
                                  + {item.modifiers.join(", ")}
                                </div>
                              )}
                              {item.notes && (
                                <div className="text-xs text-sky-300 font-normal pl-5">
                                  Note: {item.notes}
                                </div>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}

                      {ticket.notes && (
                        <div className="text-xs bg-gray-900 border border-gray-800 rounded-lg px-2.5 py-1.5 text-amber-200">
                          Order Note: {ticket.notes}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleAcceptTicket(ticket.id)}
                          data-testid={`accept-ticket-${ticket.id}`}
                          className="min-h-[48px] bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] text-white font-black text-sm rounded-xl px-3 py-2.5 cursor-pointer"
                        >
                          ACCEPT & START
                        </button>
                        <button
                          type="button"
                          onClick={() => openRejectModal(ticket)}
                          data-testid={`reject-ticket-${ticket.id}`}
                          className="min-h-[48px] bg-gray-800 hover:bg-rose-900/60 border border-rose-500/60 text-rose-200 font-black text-sm rounded-xl px-3 py-2.5 cursor-pointer"
                        >
                          REJECT
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </section>

            {/* 2. PREPARING (Mine) */}
            <section
              data-testid="section-preparing"
              className="bg-gray-900 border border-gray-800 rounded-2xl p-3 space-y-3"
            >
              <div className="flex items-center justify-between border-b border-gray-800 pb-2 gap-2">
                <h2 className="text-sm font-black uppercase tracking-wide text-sky-400">
                  2. Preparing ({preparingMine.length})
                </h2>
                <span className="text-[11px] text-gray-400">
                  Timer turns Red &gt; {redMin}m
                </span>
              </div>

              {preparingMine.length === 0 ? (
                <p className="text-xs text-gray-500 py-4 text-center">No tickets currently preparing.</p>
              ) : (
                preparingMine.map(ticket => {
                  const elapsed = getElapsedSeconds(ticket.acceptedAt || ticket.createdAt);
                  const isRed = elapsed >= redMin * 60;
                  const isAmber = !isRed && elapsed >= amberMin * 60;
                  const timerStatusLabel = isRed ? "Late" : isAmber ? "Warning" : "On time";
                  const timerBadgeClass = isRed
                    ? "bg-red-950 text-red-200 border-red-500"
                    : isAmber
                    ? "bg-amber-950 text-amber-200 border-amber-500"
                    : "bg-emerald-950 text-emerald-200 border-emerald-500";

                  return (
                    <article
                      key={ticket.id}
                      data-testid={`preparing-ticket-${ticket.id}`}
                      className="bg-gray-950 border border-gray-700 rounded-2xl p-3.5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-lg font-black text-white">{getTargetLabel(ticket)}</div>
                          <div className="text-xs text-gray-400">
                            {ticket.kotNumber} {ticket.waiterName ? `· ${ticket.waiterName}` : ""}
                          </div>
                        </div>
                        <div className={`text-xs font-black px-2.5 py-1 rounded-lg border shrink-0 ${timerBadgeClass}`}>
                          {formatTimer(elapsed)} · {timerStatusLabel}
                        </div>
                      </div>

                      {ticket.hasMissingItems || ticket.items.length === 0 ? (
                        <div className="bg-red-950/80 border border-red-500 rounded-xl p-3 text-xs text-red-200 font-bold">
                          Error: Order has no items — manager alerted.
                        </div>
                      ) : (
                        <ul className="space-y-1 border-t border-b border-gray-800 py-2">
                          {ticket.items.map((item, idx) => {
                            const checked = Boolean(ticket.itemChecks?.[String(idx)]);
                            return (
                              <li key={idx}>
                                <label className="flex items-start gap-2.5 min-h-[44px] py-1.5 px-1 rounded-lg hover:bg-gray-900 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={e => handleToggleItemCheck(ticket.id, idx, e.target.checked)}
                                    className="w-5 h-5 mt-0.5 accent-emerald-500 rounded shrink-0"
                                  />
                                  <span
                                    className={`text-base font-bold ${
                                      checked ? "line-through text-gray-500" : "text-white"
                                    }`}
                                  >
                                    {item.quantity}x {item.itemName}
                                    {item.modifiers && item.modifiers.length > 0 && (
                                      <span className="block text-xs text-amber-300 font-normal">
                                        + {item.modifiers.join(", ")}
                                      </span>
                                    )}
                                    {item.notes && (
                                      <span className="block text-xs text-sky-300 font-normal">
                                        Note: {item.notes}
                                      </span>
                                    )}
                                  </span>
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleMarkReady(ticket.id)}
                          data-testid={`ready-ticket-${ticket.id}`}
                          className="flex-1 min-h-[48px] bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm rounded-xl px-3 py-2.5 flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <CheckCircle size={18} />
                          MARK READY
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRunningLate(ticket.id, 10)}
                          className="min-h-[48px] bg-gray-800 hover:bg-gray-700 border border-gray-700 text-amber-300 font-bold text-xs rounded-xl px-3 cursor-pointer"
                        >
                          +10m
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </section>

            {/* 3. READY FOR PICKUP */}
            <section
              data-testid="section-ready"
              className="bg-gray-900 border border-gray-800 rounded-2xl p-3 space-y-3"
            >
              <div className="flex items-center justify-between border-b border-gray-800 pb-2">
                <h2 className="text-sm font-black uppercase tracking-wide text-emerald-400">
                  3. Ready ({readyForPickup.length})
                </h2>
                <span className="text-[11px] text-gray-400">Waiting for pickup</span>
              </div>

              {readyForPickup.length === 0 ? (
                <p className="text-xs text-gray-500 py-4 text-center">No orders waiting for pickup.</p>
              ) : (
                readyForPickup.map(ticket => (
                  <article
                    key={ticket.id}
                    data-testid={`ready-card-${ticket.id}`}
                    className="bg-gray-950 border border-emerald-700/60 rounded-2xl p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-lg font-black text-white">{getTargetLabel(ticket)}</div>
                      <span className="text-xs font-bold bg-emerald-950 text-emerald-300 border border-emerald-600 px-2 py-0.5 rounded-lg">
                        READY
                      </span>
                    </div>
                    <div className="text-xs text-emerald-300 font-semibold">
                      Waiter: {ticket.waiterName || "Assigned Waiter"}
                    </div>
                    <div className="text-xs text-gray-400">
                      {ticket.kotNumber} · {ticket.items.map(i => `${i.quantity}x ${i.itemName}`).join(", ")}
                    </div>
                  </article>
                ))
              )}
            </section>
          </div>
        )}

        {/* 4. ALL KITCHEN (Other cooks' tickets, read-only with Take over) */}
        {(filterMode === "all" || allKitchenOthers.length > 0) && (
          <section
            data-testid="section-all-kitchen"
            className="bg-gray-900 border border-gray-800 rounded-2xl p-3 space-y-3"
          >
            <div className="flex items-center justify-between border-b border-gray-800 pb-2">
              <h2 className="text-sm font-black uppercase tracking-wide text-gray-300">
                4. All Kitchen ({allKitchenOthers.length} other)
              </h2>
              <span className="text-[11px] text-gray-400">
                {canManageKitchenExtras ? "Lead Cook / Manager can Take over" : "Read-only"}
              </span>
            </div>

            {allKitchenOthers.length === 0 ? (
              <p className="text-xs text-gray-500 py-3 text-center">No tickets assigned to other cooks.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {allKitchenOthers.map(ticket => (
                  <article
                    key={ticket.id}
                    data-testid={`other-ticket-${ticket.id}`}
                    className="bg-gray-950 border border-gray-800 rounded-xl p-3 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-base font-black text-white">{getTargetLabel(ticket)}</div>
                        <div className="text-xs text-gray-400">
                          {ticket.kotNumber} · {ticket.status.toUpperCase()}
                        </div>
                      </div>
                      <span className="text-xs bg-gray-800 text-gray-300 px-2 py-1 rounded-lg">
                        {ticket.acceptedByName || "Queued"}
                      </span>
                    </div>
                    <ul className="text-sm text-gray-200 space-y-0.5">
                      {ticket.items.map((it, idx) => (
                        <li key={idx}>
                          {it.quantity}x {it.itemName}
                        </li>
                      ))}
                    </ul>
                    {ticket.canTakeOver && canManageKitchenExtras && (
                      <button
                        type="button"
                        onClick={() => handleTakeOver(ticket.id)}
                        className="w-full min-h-[44px] bg-gray-800 hover:bg-gray-700 border border-gray-600 text-white text-xs font-black rounded-xl cursor-pointer"
                      >
                        Take over
                      </button>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Tappable Load Breakdown Modal */}
      {showLoadModal && board && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl max-w-md w-full p-4 space-y-3 text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-800 pb-2">
              <h3 className="text-base font-black">
                Load {board.load.currentLoad} of {board.load.capacity}
              </h3>
              <button
                type="button"
                onClick={() => setShowLoadModal(false)}
                className="p-1.5 rounded-lg bg-gray-800 text-gray-300 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>
            {board.load.hasMismatch && (
              <div className="bg-red-950 border border-red-500 rounded-xl p-2.5 text-xs text-red-200 font-semibold">
                Load mismatch detected ({board.load.unknownJobs.length} unknown job). Reconciliation runs every minute.
              </div>
            )}
            {board.load.items.length === 0 ? (
              <p className="text-xs text-gray-400 py-4 text-center">No active tickets in your load.</p>
            ) : (
              <ul className="space-y-2 max-h-72 overflow-y-auto">
                {board.load.items.map((item, idx) => (
                  <li
                    key={idx}
                    className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                      item.isUnknownJob
                        ? "bg-red-950/60 border-red-500 text-red-200"
                        : "bg-gray-950 border-gray-800 text-gray-100"
                    }`}
                  >
                    <div>
                      <div className="font-bold">
                        {item.isUnknownJob ? "Unknown job" : item.title}
                      </div>
                      <div className="text-[11px] text-gray-400">{item.targetLabel}</div>
                    </div>
                    <span className="font-black">+{item.weight}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectModalKot && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleRejectSubmit}
            className="bg-gray-900 border border-gray-700 rounded-2xl max-w-md w-full p-4 space-y-3 text-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-gray-800 pb-2">
              <div className="flex items-center gap-2 text-rose-400 font-black text-sm">
                <XCircle size={18} />
                <span>Reject {rejectModalKot.kotNumber}</span>
              </div>
              <button
                type="button"
                onClick={() => setRejectModalKot(null)}
                className="p-1 text-gray-400 hover:text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {rejectError && (
              <div className="bg-red-950 border border-red-500 text-red-200 text-xs font-bold px-3 py-2 rounded-lg">
                {rejectError}
              </div>
            )}

            <div className="space-y-2 text-xs">
              <label className="block font-bold text-gray-300">Reason (required)</label>
              {[
                { id: "too_busy", label: "Too busy right now" },
                { id: "out_of_stock", label: "Out of stock (mark item sold out)" },
                { id: "other", label: "Other reason" }
              ].map(opt => (
                <label
                  key={opt.id}
                  className="flex items-center gap-2.5 p-2.5 rounded-xl bg-gray-950 border border-gray-800 cursor-pointer"
                >
                  <input
                    type="radio"
                    name="kdsRejectReason"
                    value={opt.id}
                    checked={rejectReason === opt.id}
                    onChange={() => setRejectReason(opt.id as any)}
                  />
                  <span className="font-semibold text-gray-100">{opt.label}</span>
                </label>
              ))}
            </div>

            {rejectReason === "out_of_stock" && (
              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1">
                  Which item is sold out?
                </label>
                <select
                  value={selectedItemId}
                  onChange={e => setSelectedItemId(e.target.value)}
                  className="w-full bg-gray-950 border border-gray-700 rounded-xl px-3 py-2.5 text-sm text-white"
                >
                  {rejectModalKot.items.map(it => (
                    <option key={it.menuItemId} value={it.menuItemId}>
                      {it.quantity}x {it.itemName}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-gray-300 mb-1">
                Details {rejectReason === "other" ? "(required)" : "(optional)"}
              </label>
              <input
                type="text"
                value={rejectDetails}
                onChange={e => setRejectDetails(e.target.value)}
                placeholder="Add details..."
                className="w-full bg-gray-950 border border-gray-700 rounded-xl px-3 py-2 text-sm text-white"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectModalKot(null)}
                className="flex-1 min-h-[44px] bg-gray-800 border border-gray-700 rounded-xl text-xs font-bold text-gray-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={rejectLoading}
                className="flex-1 min-h-[44px] bg-rose-600 hover:bg-rose-500 rounded-xl text-xs font-black text-white cursor-pointer"
              >
                {rejectLoading ? "Sending..." : "Confirm Reject"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Lead Cook / Manager Sold-Out Menu Control Modal */}
      {soldOutModalOpen && canManageKitchenExtras && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-gray-900 border border-gray-700 rounded-2xl max-w-lg w-full p-4 space-y-3 text-white shadow-2xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-gray-800 pb-2">
              <div className="flex items-center gap-2 font-black text-sm text-amber-400">
                <Ban size={18} />
                <span>Mark Menu Items Sold Out (Lead Cook)</span>
              </div>
              <button type="button" onClick={() => setSoldOutModalOpen(false)} className="p-1 text-gray-400 hover:text-white cursor-pointer">
                <X size={18} />
              </button>
            </div>
            <input
              type="text"
              placeholder="Search dishes..."
              value={soldOutQuery}
              onChange={e => setSoldOutQuery(e.target.value)}
              className="w-full bg-gray-950 border border-gray-700 rounded-xl px-3 py-2 text-xs text-white"
            />
            <div className="overflow-y-auto space-y-1.5 pr-1 flex-1">
              {soldOutItems
                .filter(it => !soldOutQuery.trim() || it.name.toLowerCase().includes(soldOutQuery.toLowerCase()))
                .map(it => (
                  <div key={it.id} className="flex items-center justify-between gap-2 bg-gray-950 border border-gray-800 rounded-xl px-3 py-2">
                    <div>
                      <div className="text-xs font-bold text-white">{it.name}</div>
                      <div className="text-[10px] text-gray-400">{it.categoryName}</div>
                    </div>
                    <button
                      type="button"
                      disabled={togglingSoldOutId === it.id}
                      onClick={() => handleToggleSoldOut(it.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black cursor-pointer ${
                        it.isSoldOut ? "bg-rose-600 text-white" : "bg-emerald-700 text-white"
                      }`}
                    >
                      {it.isSoldOut ? "Sold Out" : "Available"}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
