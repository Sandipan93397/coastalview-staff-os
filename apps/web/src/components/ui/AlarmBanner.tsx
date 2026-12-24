import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAlarm } from "../../context/AlarmContext";
import { useAuth } from "../../context/AuthContext";
import { WebAlarmAudio } from "../../services/WebAlarmAudio";
import { Bell, Volume2, VolumeX, ShieldCheck, Check, AlertTriangle, Monitor, X, ArrowRight, BellOff, Inbox, Eye } from "lucide-react";

export const AlarmBanner: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isOwner = user?.role === "owner";
  const {
    ringingAlarm,
    activeAlarms,
    claimedNotification,
    testAlarmBanner,
    isAudioMuted,
    isAutoplayBlocked,
    isWakeLockActive,
    claimAlarm,
    seenAlarm,
    resolveAlarm,
    silenceAllAlarms,
    resyncAll,
    dismissTestAlarm,
    toggleAudioMute,
    toggleStationMode,
    dismissClaimNotification
  } = useAlarm();

  const [claimLoading, setClaimLoading] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);
  const [rejectingOfferId, setRejectingOfferId] = useState<string | null>(null);

  if (isOwner && !testAlarmBanner) {
    return null;
  }

  if (!ringingAlarm && !claimedNotification && !testAlarmBanner) {
    return null;
  }

  const handleClaim = async (id: string) => {
    setClaimLoading(true);
    setClaimError(null);
    const res = await claimAlarm(id);
    setClaimLoading(false);
    if (!res.success) {
      setClaimError(res.error || "Claim failed");
    }
  };

  const handleAcceptOffer = async (offerId: string) => {
    setClaimLoading(true);
    setClaimError(null);
    try {
      const res = await fetch(`/api/v1/routing/offers/${offerId}/accept`, {
        method: "POST",
        credentials: "include"
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setClaimError(data.error || "Already taken");
      } else {
        WebAlarmAudio.stopAlarm();
      }
      await resyncAll();
    } catch {
      setClaimError("Network error accepting offer");
    } finally {
      setClaimLoading(false);
    }
  };

  const handleRejectOffer = async (offerId: string, reason: string) => {
    setClaimLoading(true);
    setClaimError(null);
    try {
      const res = await fetch(`/api/v1/routing/offers/${offerId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ reason })
      });
      if (res.ok) {
        setRejectingOfferId(null);
        WebAlarmAudio.stopAlarm();
      }
      await resyncAll();
    } catch {
      setClaimError("Network error rejecting offer");
    } finally {
      setClaimLoading(false);
    }
  };

  const handleClaimAndOpenBooking = async (id: string) => {
    setClaimLoading(true);
    setClaimError(null);
    await claimAlarm(id);
    setClaimLoading(false);
    // Navigate straight to the online booking intake queue workflow
    navigate("/online-bookings");
  };

  const handleClaimAndGoToRoom = async (id: string, roomNumber: string) => {
    setClaimLoading(true);
    setClaimError(null);
    await claimAlarm(id);
    setClaimLoading(false);
    navigate("/", { state: { highlightedRoomNumber: roomNumber } });
  };

  const handleResolve = async (id: string) => {
    setClaimLoading(true);
    await resolveAlarm(id);
    setClaimLoading(false);
  };

  const handleSilenceAll = async () => {
    setClaimLoading(true);
    await silenceAllAlarms();
    setClaimLoading(false);
  };

  // Check if ringing alarm is an Online Booking request
  const effectiveRingingAlarm = isOwner ? null : ringingAlarm;
  const effectiveClaimedNotification = isOwner ? null : claimedNotification;

  const isOnlineBooking =
    effectiveRingingAlarm &&
    (effectiveRingingAlarm.category === "front_desk" ||
      effectiveRingingAlarm.title.includes("Online Booking") ||
      effectiveRingingAlarm.title.includes("BK-"));

  const isFullScreenAlarm =
    Boolean(effectiveRingingAlarm) &&
    (effectiveRingingAlarm!.deliveryMode === "ring_critical" ||
      effectiveRingingAlarm!.deliveryMode === "ring_urgent" ||
      effectiveRingingAlarm!.urgency === "critical" ||
      effectiveRingingAlarm!.urgency === "high" ||
      Boolean(effectiveRingingAlarm!.offerId));

  return (
    <div
      className={
        isFullScreenAlarm
          ? "fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          : "z-50 sticky top-[57px] left-0 right-0 shadow-md"
      }
    >
      <div className={isFullScreenAlarm ? "w-full max-w-lg rounded-2xl overflow-hidden shadow-2xl border-2 border-red-400" : "w-full"}>
      {/* 0. Local-Only Test Alarm Banner */}
      {testAlarmBanner && (
        <div className="bg-indigo-700 text-white px-4 py-2.5 text-xs font-bold flex items-center justify-between gap-2 border-b border-indigo-400">
          <div className="flex items-center gap-2">
            <span className="bg-white text-indigo-900 px-2 py-0.5 rounded font-black uppercase text-[10px]">
              TEST
            </span>
            <span>{testAlarmBanner}</span>
          </div>
          <button
            onClick={dismissTestAlarm}
            className="bg-indigo-900 hover:bg-indigo-950 text-white px-3 py-1 rounded font-bold text-xs cursor-pointer"
          >
            Dismiss Test
          </button>
        </div>
      )}

      {/* 1. Claimed Silence Notification Bar */}
      {effectiveClaimedNotification && !effectiveRingingAlarm && (
        <div className="bg-[#2fa36b] text-white px-4 py-2 text-xs font-semibold flex justify-between items-center transition-all animate-in fade-in">
          <div className="flex items-center gap-2">
            <Check size={16} />
            <span>{effectiveClaimedNotification}</span>
          </div>
          <button
            onClick={dismissClaimNotification}
            className="hover:opacity-80 p-1 cursor-pointer"
            title="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* 1.5 Browser Autoplay Suspended Warning Banner */}
      {effectiveRingingAlarm && isAutoplayBlocked && !isAudioMuted && (
        <div
          onClick={() => WebAlarmAudio.unlockAudio()}
          className="bg-amber-400 hover:bg-amber-300 text-black px-4 py-2 text-xs font-black flex items-center justify-between cursor-pointer animate-pulse transition-all shadow-md select-none border-b border-black/20"
        >
          <div className="flex items-center gap-2">
            <Volume2 className="animate-bounce shrink-0" size={18} />
            <span>⚠️ ALARM RINGING! Tap anywhere on screen to enable loud audio sound.</span>
          </div>
          <span className="bg-black text-amber-400 px-3 py-1 rounded-md text-[11px] font-black uppercase tracking-wider shrink-0">
            Tap to Sound
          </span>
        </div>
      )}

      {/* 2. Active Ringing Alarm Pulse Banner */}
      {effectiveRingingAlarm && (
        <div
          className={`${
            effectiveRingingAlarm.urgency === "critical"
              ? "bg-[#991b1b] animate-pulse"
              : effectiveRingingAlarm.urgency === "high"
              ? "bg-[#b91c1c]"
              : "bg-[#c2410c]"
          } text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3`}
        >
          {/* Left Info */}
          <div className="flex items-center gap-3 flex-1 min-w-[280px]">
            <div className="bg-white/20 p-2 rounded-full flex items-center justify-center animate-bounce shrink-0">
              <Bell size={20} className="text-white" />
            </div>

            <div>
              <div className="flex items-center gap-2 flex-wrap">
                {effectiveRingingAlarm.roomNumber && (
                  <span className="bg-white text-black font-extrabold px-2 py-0.5 rounded text-xs">
                    ROOM {effectiveRingingAlarm.roomNumber}
                  </span>
                )}
                <span className="font-bold text-sm md:text-base tracking-wide">
                  {effectiveRingingAlarm.title}
                </span>
                {effectiveRingingAlarm.escalationLevel > 1 && (
                  <span className="bg-amber-400 text-black font-black text-[10px] px-2 py-0.5 rounded uppercase flex items-center gap-1">
                    <AlertTriangle size={12} />
                    Tier {effectiveRingingAlarm.escalationLevel} Escalated
                  </span>
                )}
                <span className="text-[11px] bg-black/30 px-2 py-0.5 rounded uppercase font-semibold">
                  {effectiveRingingAlarm.category} · {effectiveRingingAlarm.burstCount && effectiveRingingAlarm.burstCount > 1 ? `${effectiveRingingAlarm.burstCount} new orders` : `${activeAlarms.length} active`}
                </span>
              </div>
              <p className="text-xs text-white/90 mt-0.5">
                {effectiveRingingAlarm.description}
              </p>
              {effectiveRingingAlarm.alsoAlertedNames && effectiveRingingAlarm.alsoAlertedNames.length > 0 && (
                <p className="text-[11px] font-bold text-amber-200 mt-0.5">
                  Also alerted: {effectiveRingingAlarm.alsoAlertedNames.join(", ")}
                </p>
              )}
              {claimError && (
                <div className="text-xs bg-black/40 text-amber-300 font-bold px-2 py-1 rounded mt-1">
                  ⚠️ {claimError}
                </div>
              )}
            </div>
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Audio Mute/Unmute */}
            <button
              onClick={toggleAudioMute}
              className="bg-black/30 hover:bg-black/50 text-white px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title={isAudioMuted ? "Unmute Alarm Sound" : "Mute Alarm Sound"}
            >
              {isAudioMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              <span className="hidden sm:inline">{isAudioMuted ? "Unmute" : "Mute Sound"}</span>
            </button>

            {/* Station Mode Toggle */}
            <button
              onClick={toggleStationMode}
              className="bg-black/30 hover:bg-black/50 text-white px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Station Tablet Mode"
            >
              <Monitor size={16} />
              <span className="hidden sm:inline">Station Mode</span>
              {isWakeLockActive && <ShieldCheck size={14} className="text-emerald-400" />}
            </button>

            {/* Silence All Button */}
            {activeAlarms.length > 0 && (
              <button
                onClick={handleSilenceAll}
                disabled={claimLoading}
                className="bg-black/40 hover:bg-black/60 text-white px-2.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                title="Silence and dismiss all alarms"
              >
                <BellOff size={15} />
                <span className="hidden sm:inline">Silence All ({activeAlarms.length})</span>
              </button>
            )}

            {/* Contextual Workflow Action Button */}
            {isOnlineBooking ? (
              <button
                onClick={() => handleClaimAndOpenBooking(effectiveRingingAlarm.id)}
                disabled={claimLoading}
                className="bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-white font-extrabold text-sm px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-2 cursor-pointer transition-transform"
                title="Claim alarm, silence ring, and open online booking intake workflow"
              >
                <Inbox size={16} />
                <span>📥 Accept / View Booking</span>
                <ArrowRight size={15} />
              </button>
            ) : effectiveRingingAlarm.roomNumber ? (
              <button
                onClick={() => handleClaimAndGoToRoom(effectiveRingingAlarm.id, effectiveRingingAlarm.roomNumber!)}
                disabled={claimLoading}
                className="bg-blue-600 hover:bg-blue-500 active:scale-95 text-white font-extrabold text-sm px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-2 cursor-pointer transition-transform"
              >
                <span>🚪 Go to Room {effectiveRingingAlarm.roomNumber}</span>
                <ArrowRight size={15} />
              </button>
            ) : null}

            {/* Seen (Snooze 60s) Button */}
            <button
              onClick={() => seenAlarm(effectiveRingingAlarm.id)}
              disabled={claimLoading}
              className="bg-white/20 hover:bg-white/30 text-white font-bold text-xs px-3 py-2.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Silence ring for 60s while keeping job open"
            >
              <Eye size={14} />
              <span>Seen (60s)</span>
            </button>

            {/* Offer Accept / Reject (when routed job offer) or Atomic Claim & Silence */}
            {effectiveRingingAlarm.offerId ? (
              <>
                <button
                  onClick={() => handleAcceptOffer(effectiveRingingAlarm.offerId!)}
                  disabled={claimLoading}
                  data-testid="banner-accept-offer-btn"
                  className="bg-emerald-500 hover:bg-emerald-400 active:scale-95 text-white font-extrabold text-sm px-4 py-2.5 rounded-lg shadow-lg transition-transform cursor-pointer flex items-center gap-1.5"
                >
                  <Check size={16} />
                  <span>Accept</span>
                </button>
                <button
                  onClick={() => setRejectingOfferId(effectiveRingingAlarm.offerId!)}
                  disabled={claimLoading}
                  data-testid="banner-reject-offer-btn"
                  className="bg-black/40 hover:bg-black/60 text-white font-extrabold text-sm px-3.5 py-2.5 rounded-lg shadow-lg transition-transform cursor-pointer flex items-center gap-1.5"
                >
                  <X size={16} />
                  <span>Reject</span>
                </button>
              </>
            ) : (
              <button
                onClick={() => handleClaim(effectiveRingingAlarm.id)}
                disabled={claimLoading}
                className="bg-amber-400 hover:bg-amber-300 active:scale-95 text-black font-extrabold text-sm px-4 py-2.5 rounded-lg shadow-lg transition-transform cursor-pointer flex items-center gap-2"
                title="Claim this task and silence alarm"
              >
                <span>🚨 Claim & Silence</span>
              </button>
            )}

            {/* Quick Reject Reason Picker */}
            {rejectingOfferId && effectiveRingingAlarm.offerId === rejectingOfferId && (
              <div className="w-full flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-bold text-white/90 mr-1">Reject reason:</span>
                {[
                  { id: "with_another_guest", label: "Busy / With guest" },
                  { id: "out_of_stock", label: "Out of stock" },
                  { id: "other", label: "Other" }
                ].map(r => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => handleRejectOffer(rejectingOfferId, r.id)}
                    className="px-2.5 py-1 rounded bg-white text-slate-900 text-xs font-bold hover:bg-amber-200 cursor-pointer"
                  >
                    {r.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setRejectingOfferId(null)}
                  className="px-2 py-1 rounded bg-black/30 text-white text-xs cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            {/* Resolve Button */}
            <button
              onClick={() => handleResolve(effectiveRingingAlarm.id)}
              disabled={claimLoading}
              className="bg-emerald-700/80 hover:bg-emerald-700 text-white font-bold text-xs px-3 py-2.5 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Mark alarm resolved"
            >
              <Check size={14} />
              <span className="hidden sm:inline">Resolve</span>
            </button>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};
