import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { AlarmDTO, CreateAlarmPayload, AlarmEventPayload } from "@coastal-view/shared";
import { WebAlarmAudio } from "../services/WebAlarmAudio";
import { useAuth } from "./AuthContext";

interface AlarmContextType {
  activeAlarms: AlarmDTO[];
  ringingAlarm: AlarmDTO | null;
  claimedNotification: string | null;
  isStationMode: boolean;
  isAudioMuted: boolean;
  isWakeLockActive: boolean;
  claimAlarm: (id: string) => Promise<{ success: boolean; error?: string }>;
  resolveAlarm: (id: string) => Promise<boolean>;
  triggerTestAlarm: (payload?: Partial<CreateAlarmPayload>) => Promise<void>;
  toggleStationMode: () => void;
  toggleAudioMute: () => void;
  dismissClaimNotification: () => void;
}

const AlarmContext = createContext<AlarmContextType | null>(null);

export const AlarmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [activeAlarms, setActiveAlarms] = useState<AlarmDTO[]>([]);
  const [claimedNotification, setClaimedNotification] = useState<string | null>(null);
  const [isStationMode, setIsStationMode] = useState(false);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isWakeLockActive, setIsWakeLockActive] = useState(false);

  // Highest urgency active alarm currently ringing
  const ringingAlarm = activeAlarms.length > 0 ? activeAlarms[0] : null;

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

  // 2. Audio control effect
  useEffect(() => {
    if (activeAlarms.length > 0 && !isAudioMuted) {
      const hasCritical = activeAlarms.some(a => a.urgency === "critical" || a.escalationLevel === 3);
      WebAlarmAudio.startAlarm(hasCritical);
    } else {
      WebAlarmAudio.stopAlarm();
    }
  }, [activeAlarms, isAudioMuted]);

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
      // Immediately silence local audio and remove from active list
      setActiveAlarms(prev => prev.filter(a => a.id !== alarmId));
      WebAlarmAudio.stopAlarm();
      setClaimedNotification(`You claimed ${data.alarm.title}.`);
      return { success: true };
    } catch {
      return { success: false, error: "Network error trying to claim alarm." };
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

  const toggleAudioMute = () => {
    setIsAudioMuted(prev => !prev);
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
        isWakeLockActive,
        claimAlarm,
        resolveAlarm,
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
