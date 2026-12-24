import React, { useState, useEffect } from "react";
import { useAlarm } from "../../context/AlarmContext";
import { useAuth } from "../../context/AuthContext";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { Bell, Volume2, VolumeX, ShieldCheck, ShieldAlert, AlertTriangle, CheckCircle, Clock } from "lucide-react";

export const StationModeModal: React.FC = () => {
  const { user } = useAuth();
  const {
    activeAlarms,
    isStationMode,
    isAudioMuted,
    isWakeLockActive,
    claimAlarm,
    resolveAlarm,
    triggerTestAlarm,
    toggleStationMode,
    toggleAudioMute
  } = useAlarm();

  const [timeIST, setTimeIST] = useState("");
  const [claimError, setClaimError] = useState<{ [id: string]: string }>({});

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeIST(
        now.toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit"
        })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  if (!isStationMode || user?.role === "owner") return null;

  const handleClaim = async (id: string) => {
    const res = await claimAlarm(id);
    if (!res.success) {
      setClaimError(prev => ({ ...prev, [id]: res.error || "Already claimed" }));
    }
  };

  return (
    <Dialog
      isOpen={isStationMode}
      onClose={toggleStationMode}
      title="📟 Coastal View Station Tablet Mode"
      maxWidth="xl"
    >
      <div className="space-y-4">
        {/* Status Bar */}
        <div className="bg-[#10161a] text-white p-4 rounded-xl flex justify-between items-center flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <span className="text-2xl font-mono font-bold text-amber-400 flex items-center gap-2">
              <Clock size={22} />
              {timeIST} IST
            </span>
            <div className="text-xs">
              <div className="font-semibold text-neutral-300">Front Desk & Service Station</div>
              <div className="flex items-center gap-1.5 mt-0.5">
                {isWakeLockActive ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <ShieldCheck size={14} /> Screen Wake Lock Active (No Sleep)
                  </span>
                ) : (
                  <span className="text-neutral-400 flex items-center gap-1">
                    <ShieldAlert size={14} /> Wake Lock Inactive
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant={isAudioMuted ? "muted" : "secondary"}
              size="sm"
              onClick={toggleAudioMute}
              className="flex items-center gap-1"
            >
              {isAudioMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
              <span>{isAudioMuted ? "Unmute Alarm" : "Mute Sound"}</span>
            </Button>
            <Button variant="destructive" size="sm" onClick={toggleStationMode}>
              Exit Station Mode
            </Button>
          </div>
        </div>

        {/* Ringing Alarms Section */}
        <div>
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-bold text-base text-[#14307a] flex items-center gap-2">
              <Bell size={18} className="text-[#d4343a]" />
              <span>Active Ringing Alarms ({activeAlarms.length})</span>
            </h3>
            <span className="text-xs text-[#6b7468]">
              {activeAlarms.length === 0 ? "All stations silent" : "Continuous audio alarm playing"}
            </span>
          </div>

          <div className="space-y-3">
            {activeAlarms.map((alarm) => (
              <div
                key={alarm.id}
                className={`p-4 rounded-xl border-2 flex justify-between items-center flex-wrap gap-4 ${
                  alarm.urgency === "critical" || alarm.escalationLevel === 3
                    ? "bg-[#fff1f1] border-[#d4343a] animate-pulse"
                    : alarm.urgency === "high"
                    ? "bg-[#fff6e8] border-[#e8825a]"
                    : "bg-[#f3ece0] border-[#e1d8c6]"
                }`}
              >
                <div className="space-y-1 max-w-xl">
                  <div className="flex items-center gap-2 flex-wrap">
                    {alarm.roomNumber && (
                      <span className="bg-[#14307a] text-white font-extrabold px-2.5 py-0.5 rounded text-xs">
                        ROOM {alarm.roomNumber}
                      </span>
                    )}
                    <b className="text-base text-[#1b2a22]">{alarm.title}</b>
                    <span className="text-[11px] bg-black/10 px-2 py-0.5 rounded font-semibold uppercase">
                      {alarm.category}
                    </span>
                    {alarm.escalationLevel > 1 && (
                      <span className="bg-amber-400 text-black text-xs font-black px-2 py-0.5 rounded uppercase flex items-center gap-1">
                        <AlertTriangle size={12} />
                        Tier {alarm.escalationLevel} Escalated
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#6b7468]">{alarm.description}</p>
                  {claimError[alarm.id] && (
                    <div className="text-xs text-[#b42323] font-bold">
                      ⚠️ {claimError[alarm.id]}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleClaim(alarm.id)}
                    className="bg-amber-400 hover:bg-amber-300 active:scale-95 text-black font-extrabold text-sm px-6 py-3 rounded-xl shadow-md transition-transform cursor-pointer"
                  >
                    🚨 CLAIM TASK
                  </button>
                  <Button
                    variant="muted"
                    size="sm"
                    onClick={() => resolveAlarm(alarm.id)}
                    title="Mark resolved directly"
                  >
                    <CheckCircle size={16} />
                  </Button>
                </div>
              </div>
            ))}

            {activeAlarms.length === 0 && (
              <div className="bg-[#f3ece0] border border-[#e1d8c6] p-8 rounded-xl text-center">
                <CheckCircle size={32} className="text-[#2fa36b] mx-auto mb-2" />
                <b className="text-sm text-[#14307a] block">All Quiet — No Pending Alarms</b>
                <p className="text-xs text-[#6b7468] mt-1">
                  When a guest calls room service, housekeeping, or receptionist, this tablet will wake and sound an alarm.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Training & Simulation Drill Controls */}
        <div className="bg-[#f9f6f0] p-3 rounded-xl border border-[#e1d8c6] flex justify-between items-center flex-wrap gap-2 text-xs">
          <span className="font-semibold text-[#6b7468]">Staff Training & Simulation Drills:</span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() =>
                triggerTestAlarm({
                  title: "Room 105 Dining Service Bell",
                  description: "Guest placed call bell for evening snacks",
                  category: "order",
                  urgency: "high",
                  roomNumber: "105"
                })
              }
            >
              🔔 Simulate F&B Call (Room 105)
            </Button>
            <Button
              variant="navy"
              size="sm"
              onClick={() =>
                triggerTestAlarm({
                  title: "Room 203 Extra Linen Request",
                  description: "Housekeeping call for extra towels & bedsheets",
                  category: "housekeeping",
                  urgency: "medium",
                  roomNumber: "203"
                })
              }
            >
              🧹 Simulate Housekeeping (Room 203)
            </Button>
          </div>
        </div>
      </div>
    </Dialog>
  );
};
