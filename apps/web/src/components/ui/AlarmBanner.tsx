import React, { useState } from "react";
import { useAlarm } from "../../context/AlarmContext";
import { Bell, Volume2, VolumeX, ShieldCheck, Check, AlertTriangle, Monitor, X } from "lucide-react";

export const AlarmBanner: React.FC = () => {
  const {
    ringingAlarm,
    activeAlarms,
    claimedNotification,
    isAudioMuted,
    isWakeLockActive,
    claimAlarm,
    toggleAudioMute,
    toggleStationMode,
    dismissClaimNotification
  } = useAlarm();

  const [claimLoading, setClaimLoading] = useState(false);
  const [claimError, setClaimError] = useState<string | null>(null);

  if (!ringingAlarm && !claimedNotification) {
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

  return (
    <div className="z-50 sticky top-[57px] left-0 right-0 shadow-md">
      {/* 1. Claimed Silence Notification Bar */}
      {claimedNotification && !ringingAlarm && (
        <div className="bg-[#2fa36b] text-white px-4 py-2 text-xs font-semibold flex justify-between items-center transition-all animate-in fade-in">
          <div className="flex items-center gap-2">
            <Check size={16} />
            <span>{claimedNotification}</span>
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

      {/* 2. Active Ringing Alarm Pulse Banner */}
      {ringingAlarm && (
        <div
          className={`${
            ringingAlarm.urgency === "critical"
              ? "bg-[#991b1b] animate-pulse"
              : ringingAlarm.urgency === "high"
              ? "bg-[#b91c1c]"
              : "bg-[#c2410c]"
          } text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3`}
        >
          {/* Left Info */}
          <div className="flex items-center gap-3 flex-1 min-w-[280px]">
            <div className="bg-white/20 p-2 rounded-full flex items-center justify-center animate-bounce">
              <Bell size={20} className="text-white" />
            </div>

            <div>
              <div className="flex items-center gap-2 flex-wrap">
                {ringingAlarm.roomNumber && (
                  <span className="bg-white text-black font-extrabold px-2 py-0.5 rounded text-xs">
                    ROOM {ringingAlarm.roomNumber}
                  </span>
                )}
                <span className="font-bold text-sm md:text-base tracking-wide">
                  {ringingAlarm.title}
                </span>
                {ringingAlarm.escalationLevel > 1 && (
                  <span className="bg-amber-400 text-black font-black text-[10px] px-2 py-0.5 rounded uppercase flex items-center gap-1">
                    <AlertTriangle size={12} />
                    Tier {ringingAlarm.escalationLevel} Escalated
                  </span>
                )}
                <span className="text-[11px] bg-black/30 px-2 py-0.5 rounded uppercase font-semibold">
                  {ringingAlarm.category} · {activeAlarms.length} active
                </span>
              </div>
              <p className="text-xs text-white/90 mt-0.5">
                {ringingAlarm.description}
              </p>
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

            {/* Atomic Claim Button */}
            <button
              onClick={() => handleClaim(ringingAlarm.id)}
              disabled={claimLoading}
              className="bg-amber-400 hover:bg-amber-300 active:scale-95 text-black font-extrabold text-sm px-5 py-2.5 rounded-lg shadow-lg transition-transform cursor-pointer flex items-center gap-2"
            >
              <span>🚨 CLAIM ALARM</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
