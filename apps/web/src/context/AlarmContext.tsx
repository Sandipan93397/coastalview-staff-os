import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { AlarmDTO, CreateAlarmPayload, AlarmEventPayload } from "@coastal-view/shared";
import { WebAlarmAudio } from "../services/WebAlarmAudio";
import { useAuth } from "./AuthContext";

const SESSION_MUTED_KEY = "coastal_muted_alarm_ids";

const getPersistedMutedIds = (): Set<string> => {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = sessionStorage.getItem(SESSION_MUTED_KEY);
    if (raw) return new Set(JSON.parse(raw));
  } catch {}
  return new Set();
};

const savePersistedMutedIds = (ids: Set<string>) => {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(SESSION_MUTED_KEY, JSON.stringify(Array.from(ids)));
  } catch {}
};

interface AlarmContextType {
  activeAlarms: AlarmDTO[];
  ringingAlarm: AlarmDTO | null;
  claimedNotification: string | null;
  isStationMode: boolean;
  isAudioMuted: boolean;
  isAutoplayBlocked: boolean;
  isWakeLockActive: boolean;
  claimAlarm: (id: string) => Promise<{ success: boolean; error?: string }>;
  resolveAlarm: (id: string) => Promise<boolean>;
  silenceAllAlarms: () => Promise<void>;
  triggerTestAlarm: (payload?: Partial<CreateAlarmPayload>) => Promise<void>;
  toggleStationMode: () => void;
  toggleAudioMute: () => void;
  dismissClaimNotification: () => void;
}

const AlarmContext = createContext<AlarmContextType | null>(null);

export const AlarmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [activeAlarms, setActiveAlarms] = useState<AlarmDTO[]>([]);
  const [silencedAlarmIds, setSilencedAlarmIds] = useState<Set<string>>(new Set());
  const [explicitlyMutedAlarmIds, setExplicitlyMutedAlarmIds] = useState<Set<string>>(getPersistedMutedIds());
  const [claimedNotification, setClaimedNotification] = useState<string | null>(null);
  const [isStationMode, setIsStationMode] = useState(false);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isAutoplayBlocked, setIsAutoplayBlocked] = useState(false);
  const [isWakeLockActive, setIsWakeLockActive] = useState(false);

  // Highest urgency active alarm currently ringing
  const ringingAlarm = activeAlarms.length > 0 ? activeAlarms[0] : null;

  // Listen to WebAudio autoplay blocked status
  useEffect(() => {
    const unsubscribe = WebAlarmAudio.subscribeAutoplayBlocked((blocked) => {
      setIsAutoplayBlocked(blocked);
    });
    return unsubscribe;
  }, []);

  // 1. Fetch active alarms
  const fetchActiveAlarms = useCallback(async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/v1/alarms/active");
      if (res.ok) {
        const data = await res.json();
        setActiveAlarms(data.alarms || []);
      }
    } catch {
      // offline / retry
    }
  }, [user]);

  // 2. Audio control effect: Only ring for un-silenced active alarms that staff has not explicitly muted
  useEffect(() => {
    const unhandledAlarms = activeAlarms.filter(
      a => !silencedAlarmIds.has(a.id) && !explicitlyMutedAlarmIds.has(a.id)
    );

    if (unhandledAlarms.length > 0) {
      setIsAudioMuted(false);
      const hasCritical = unhandledAlarms.some(a => a.urgency === "critical" || a.escalationLevel === 3);
      const primaryTitle = unhandledAlarms[0].title || "Hotel Staff Alarm";
      WebAlarmAudio.startAlarm(hasCritical, primaryTitle);
    } else {
      WebAlarmAudio.stopAlarm();
      if (activeAlarms.length > 0 && activeAlarms.every(a => explicitlyMutedAlarmIds.has(a.id))) {
        setIsAudioMuted(true);
      }
    }
  }, [activeAlarms, explicitlyMutedAlarmIds, silencedAlarmIds]);

  // 3. SSE Real-time Subscription
  useEffect(() => {
    if (!user) {
      WebAlarmAudio.stopAlarm();
      return;
    }

    fetchActiveAlarms();

    const eventSource = new EventSource("/api/v1/alarms/stream");

    eventSource.onmessage = (event) => {
      try {
        const payload: AlarmEventPayload = JSON.parse(event.data);

        if (payload.type === "alarm_created") {
          // If matches user role or manager/owner, add to active alarms
          const userRole = user.role;
          const isTargeted = ["owner", "manager"].includes(userRole) || payload.alarm.targetRoles.includes(userRole);
          if (isTargeted) {
            setActiveAlarms(prev => {
              const exists = prev.some(a => a.id === payload.alarm.id);
              if (exists) return prev;
              return [payload.alarm, ...prev];
            });
            // Ensure new alarm is not marked as muted so it sounds immediately
            setExplicitlyMutedAlarmIds(prev => {
              if (prev.has(payload.alarm.id)) {
                const next = new Set(prev);
                next.delete(payload.alarm.id);
                savePersistedMutedIds(next);
                return next;
              }
              return prev;
            });
          }
        } else if (payload.type === "alarm_silenced" || payload.type === "alarm_claimed") {
          // Instantly silence audio and remove from ringing active list
          setActiveAlarms(prev => prev.filter(a => a.id !== payload.alarm.id));
          if (payload.alarm.claimedByName) {
            setClaimedNotification(`Silenced! ${payload.alarm.title} claimed by ${payload.alarm.claimedByName}`);
          }
        } else if (payload.type === "alarm_escalated") {
          // Update escalation level and re-evaluate role target
          const userRole = user.role;
          const isTargeted = ["owner", "manager"].includes(userRole) || payload.alarm.targetRoles.includes(userRole);
          if (isTargeted) {
            setActiveAlarms(prev => {
              const filtered = prev.filter(a => a.id !== payload.alarm.id);
              return [payload.alarm, ...filtered];
            });
            // Un-mute on critical escalation so staff is alerted
            setExplicitlyMutedAlarmIds(prev => {
              if (prev.has(payload.alarm.id)) {
                const next = new Set(prev);
                next.delete(payload.alarm.id);
                savePersistedMutedIds(next);
                return next;
              }
              return prev;
            });
          }
        } else if (payload.type === "alarm_resolved") {
          setActiveAlarms(prev => prev.filter(a => a.id !== payload.alarm.id));
        }
      } catch {
        // Safe json parse catch
      }
    };

    eventSource.onerror = () => {
      // Automatic reconnection handled by EventSource
    };

    return () => {
      eventSource.close();
      WebAlarmAudio.stopAlarm();
    };
  }, [user, fetchActiveAlarms]);

  // 4. Atomic Claim Action
  const claimAlarm = async (alarmId: string): Promise<{ success: boolean; error?: string }> => {
    // Stop local ringing immediately and mark silenced so it doesn't resume
    WebAlarmAudio.stopAlarm();
    setSilencedAlarmIds(prev => new Set(prev).add(alarmId));
    setActiveAlarms(prev => prev.filter(a => a.id !== alarmId));

    try {
      const res = await fetch(`/api/v1/alarms/${alarmId}/claim`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json();
      if (!res.ok) {
        return {
          success: false,
          error: data.error || (data.alreadyClaimedBy ? `Already claimed by ${data.alreadyClaimedBy}` : "Claim failed")
        };
      }
      setClaimedNotification(`You claimed ${data.alarm.title}.`);
      return { success: true };
    } catch {
      return { success: false, error: "Network error trying to claim alarm." };
    }
  };

  // 4.1 Silence & Dismiss All Alarms Action
  const silenceAllAlarms = async (): Promise<void> => {
    WebAlarmAudio.stopAlarm();
    setIsAudioMuted(true);
    const ids = activeAlarms.map(a => a.id);
    setSilencedAlarmIds(prev => {
      const next = new Set(prev);
      ids.forEach(id => next.add(id));
      return next;
    });
    setClaimedNotification("Silenced and dismissed all active alarms.");
    try {
      await fetch("/api/v1/alarms/resolve-all", {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      setActiveAlarms([]);
    } catch {
      // offline / local silence only
    }
  };

  // 5. Resolve Alarm Action
  const resolveAlarm = async (alarmId: string): Promise<boolean> => {
    try {
      const res = await fetch(`/api/v1/alarms/${alarmId}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      if (res.ok) {
        setActiveAlarms(prev => prev.filter(a => a.id !== alarmId));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  // 6. Test Alarm Trigger
  const triggerTestAlarm = async (payload?: Partial<CreateAlarmPayload>) => {
    try {
      await fetch("/api/v1/alarms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: payload?.title || "Room 107 Food Service Bell",
          description: payload?.description || "Guest pressed call button for assistance",
          category: payload?.category || "order",
          urgency: payload?.urgency || "high",
          targetRoles: payload?.targetRoles || [user?.role || "waiter"],
          roomNumber: payload?.roomNumber || "107"
        })
      });
    } catch {
      // test trigger catch
    }
  };

  // 7. Station Mode & Wake Lock
  const toggleStationMode = async () => {
    const nextState = !isStationMode;
    setIsStationMode(nextState);
    if (nextState) {
      const lockAcquired = await WebAlarmAudio.enableWakeLock();
      setIsWakeLockActive(lockAcquired);
    } else {
      WebAlarmAudio.releaseWakeLock();
      setIsWakeLockActive(false);
    }
  };

  // Toggle user-explicit Audio Mute
  // Only explicitly muting by tapping Mute silences the alarm; refreshing/reopening keeps ringing
  const toggleAudioMute = () => {
    if (isAudioMuted) {
      // User tapped UNMUTE -> clear all explicitly muted alarms and resume loud sound
      setExplicitlyMutedAlarmIds(new Set());
      savePersistedMutedIds(new Set());
      setIsAudioMuted(false);
      WebAlarmAudio.unlockAudio();
    } else {
      // User tapped MUTE -> record currently ringing alarm IDs as explicitly muted
      const currentIds = new Set(activeAlarms.map(a => a.id));
      setExplicitlyMutedAlarmIds(currentIds);
      savePersistedMutedIds(currentIds);
      setIsAudioMuted(true);
      WebAlarmAudio.stopAlarm();
    }
  };

  const dismissClaimNotification = () => {
    setClaimedNotification(null);
  };

  return (
    <AlarmContext.Provider
      value={{
        activeAlarms,
        ringingAlarm,
        claimedNotification,
        isStationMode,
        isAudioMuted,
        isAutoplayBlocked,
        isWakeLockActive,
        claimAlarm,
        resolveAlarm,
        silenceAllAlarms,
        triggerTestAlarm,
        toggleStationMode,
        toggleAudioMute,
        dismissClaimNotification
      }}
    >
      {children}
    </AlarmContext.Provider>
  );
};

export const useAlarm = () => {
  const context = useContext(AlarmContext);
  if (!context) {
    throw new Error("useAlarm must be used within an AlarmProvider");
  }
  return context;
};
