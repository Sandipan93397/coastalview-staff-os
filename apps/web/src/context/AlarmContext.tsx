import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { AlarmDTO, CreateAlarmPayload, AlarmEventPayload, formatTableLabel } from "@coastal-view/shared";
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

export type SseConnectionStatus = "live" | "reconnecting" | "offline";

interface AlarmContextType {
  activeAlarms: AlarmDTO[];
  ringingAlarm: AlarmDTO | null;
  claimedNotification: string | null;
  testAlarmBanner: string | null;
  sseStatus: SseConnectionStatus;
  lastSyncAt: string | null;
  isStationMode: boolean;
  isAudioMuted: boolean;
  isAutoplayBlocked: boolean;
  isWakeLockActive: boolean;
  claimAlarm: (id: string) => Promise<{ success: boolean; error?: string }>;
  seenAlarm: (id: string) => Promise<boolean>;
  resolveAlarm: (id: string) => Promise<boolean>;
  silenceAllAlarms: () => Promise<void>;
  triggerTestAlarm: (payload?: Partial<CreateAlarmPayload>) => Promise<void>;
  dismissTestAlarm: () => void;
  toggleStationMode: () => void;
  toggleAudioMute: () => void;
  dismissClaimNotification: () => void;
  subscribeKitchenUpdates: (cb: () => void) => () => void;
  resyncAll: () => Promise<void>;
}

const AlarmContext = createContext<AlarmContextType | null>(null);

export const AlarmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const [activeAlarms, setActiveAlarms] = useState<AlarmDTO[]>([]);
  const [silencedAlarmIds, setSilencedAlarmIds] = useState<Set<string>>(new Set());
  const [explicitlyMutedAlarmIds, setExplicitlyMutedAlarmIds] = useState<Set<string>>(getPersistedMutedIds());
  const [claimedNotification, setClaimedNotification] = useState<string | null>(null);
  const [testAlarmBanner, setTestAlarmBanner] = useState<string | null>(null);
  const [sseStatus, setSseStatus] = useState<SseConnectionStatus>("reconnecting");
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [isStationMode, setIsStationMode] = useState(false);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isAutoplayBlocked, setIsAutoplayBlocked] = useState(false);
  const [isWakeLockActive, setIsWakeLockActive] = useState(false);

  const kitchenSubscribersRef = useRef<Set<() => void>>(new Set());
  const chimedAlarmIdsRef = useRef<Set<string>>(new Set());
  const activeFetchInFlightRef = useRef<Promise<void> | null>(null);
  const pendingFetchRef = useRef<boolean>(false);
  const sseConnectedRef = useRef<boolean>(false);
  const reconnectSseRef = useRef<(() => void) | null>(null);
  const lastResyncAtRef = useRef<number>(0);

  const notifyKitchenSubscribers = useCallback(() => {
    kitchenSubscribersRef.current.forEach(cb => {
      try {
        cb();
      } catch {}
    });
  }, []);

  const subscribeKitchenUpdates = useCallback((cb: () => void) => {
    kitchenSubscribersRef.current.add(cb);
    return () => {
      kitchenSubscribersRef.current.delete(cb);
    };
  }, []);

  // Highest priority active alarm that wants attention (Owner never receives alarms)
  const isOwner = user?.role === "owner";
  const ringingAlarm = isOwner
    ? null
    : activeAlarms.find(a => a.deliveryMode !== "silent") ||
      (activeAlarms.length > 0 ? activeAlarms[0] : null);

  useEffect(() => {
    const unsubscribe = WebAlarmAudio.subscribeAutoplayBlocked(blocked => {
      setIsAutoplayBlocked(blocked);
    });
    return unsubscribe;
  }, []);

  // 1. Fetch active alarms (server-filtered via shouldRingAlarmForUser + burst control)
  const fetchActiveAlarms = useCallback(async () => {
    if (!user) return;
    if (user.role === "owner") {
      setActiveAlarms([]);
      return;
    }
    if (activeFetchInFlightRef.current) {
      pendingFetchRef.current = true;
      return activeFetchInFlightRef.current;
    }
    const p = (async () => {
      try {
        do {
          pendingFetchRef.current = false;
          const res = await fetch("/api/v1/alarms/active", { cache: "no-store" });
          if (res.ok) {
            const data = await res.json();
            setActiveAlarms(data.alarms || []);
            setLastSyncAt(new Date().toISOString());
          }
        } while (pendingFetchRef.current);
      } catch {
        // offline / retry
      } finally {
        activeFetchInFlightRef.current = null;
      }
    })();
    activeFetchInFlightRef.current = p;
    return p;
  }, [user]);

  const resyncAll = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastResyncAtRef.current < 1500) {
      return;
    }
    lastResyncAtRef.current = now;
    await fetchActiveAlarms();
    notifyKitchenSubscribers();
  }, [fetchActiveAlarms, notifyKitchenSubscribers]);

  // 2. Audio control effect: strictly driven by server-approved activeAlarms and priority map
  useEffect(() => {
    if (user?.role === "owner") {
      WebAlarmAudio.stopAlarm();
      return;
    }
    const unhandledAlarms = activeAlarms.filter(
      a => !silencedAlarmIds.has(a.id) && !explicitlyMutedAlarmIds.has(a.id) && !a.isTest
    );

    const loudAlarms = unhandledAlarms.filter(
      a => a.deliveryMode === "ring_critical" || a.deliveryMode === "ring_urgent" || !a.deliveryMode
    );
    const chimeOnlyAlarms = unhandledAlarms.filter(a => a.deliveryMode === "chime_normal");

    if (loudAlarms.length > 0) {
      setIsAudioMuted(false);
      const hasCritical = loudAlarms.some(
        a => a.deliveryMode === "ring_critical" || a.urgency === "critical" || a.escalationLevel === 3
      );
      const primary = loudAlarms[0];
      const primaryTitle =
        primary.burstCount && primary.burstCount > 1
          ? `${primary.burstCount} new orders — ${primary.title}`
          : primary.title || "Hotel Staff Alarm";
      const roomOrTable = primary.tableNumber
        ? formatTableLabel(primary.tableNumber)
        : primary.roomNumber
        ? `Room ${primary.roomNumber}`
        : primary.title || "Hotel Staff Alarm";
      WebAlarmAudio.startAlarm(hasCritical, primaryTitle, {
        alarmId: primary.id,
        items: primary.itemsSummary || primary.description || "",
        room: roomOrTable,
        guest: primary.placedBy || "Staff"
      });
    } else {
      WebAlarmAudio.stopAlarm();
      if (chimeOnlyAlarms.length > 0) {
        for (const a of chimeOnlyAlarms) {
          if (!chimedAlarmIdsRef.current.has(a.id)) {
            chimedAlarmIdsRef.current.add(a.id);
            WebAlarmAudio.playChime();
          }
        }
      }
      if (activeAlarms.length > 0 && activeAlarms.every(a => explicitlyMutedAlarmIds.has(a.id))) {
        setIsAudioMuted(true);
      }
    }
  }, [activeAlarms, explicitlyMutedAlarmIds, silencedAlarmIds, user?.role]);

  // 3. SSE Real-time Subscription + Reconnect / Resume / 30s safety-net resync
  useEffect(() => {
    if (!user || user.role === "owner") {
      WebAlarmAudio.stopAlarm();
      setActiveAlarms([]);
      setClaimedNotification(null);
      setSseStatus("offline");
      return;
    }

    setSseStatus(navigator.onLine ? "reconnecting" : "offline");
    fetchActiveAlarms();

    let closed = false;
    let eventSource: EventSource | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let reconnectAttempt = 0;
    let lastEventId = "";

    const connectSse = () => {
      if (closed) return;
      const url = lastEventId ? `/api/v1/alarms/stream?lastEventId=${encodeURIComponent(lastEventId)}` : "/api/v1/alarms/stream";
      eventSource = new EventSource(url);

      eventSource.onopen = () => {
        reconnectAttempt = 0;
        sseConnectedRef.current = true;
        setSseStatus("live");
        resyncAll(true);
      };

      eventSource.onmessage = event => {
        if (event.lastEventId) lastEventId = event.lastEventId;
        try {
          const payload: AlarmEventPayload = JSON.parse(event.data);
          setSseStatus("live");

          if ((payload as any).type === "connected") {
            setLastSyncAt(new Date().toISOString());
            return;
          }

          if (payload.type === "kitchen_updated") {
            notifyKitchenSubscribers();
            return;
          }

          // Strict target check: ignore events targeted to other users
          if (payload.targetUserIds && payload.targetUserIds.length > 0 && !payload.targetUserIds.includes(user.id)) {
            return;
          }

          if (payload.type === "alarm_created" || payload.type === "alarm_escalated") {
            if (payload.alarm?.id) {
              setSilencedAlarmIds(prev => {
                if (!prev.has(payload.alarm.id)) return prev;
                const next = new Set(prev);
                next.delete(payload.alarm.id);
                return next;
              });
            }
            fetchActiveAlarms();
            notifyKitchenSubscribers();
            if (payload.type === "alarm_escalated") {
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
          } else if (payload.type === "alarm_taken") {
            setActiveAlarms(prev => prev.filter(a => a.id !== payload.alarm.id));
            notifyKitchenSubscribers();
            setClaimedNotification(payload.message || payload.alarm.title || `Taken by ${payload.alarm.claimedByName || "colleague"}`);
          } else if (
            payload.type === "alarm_silenced" ||
            payload.type === "alarm_claimed" ||
            payload.type === "alarm_resolved" ||
            payload.type === "alarm_seen"
          ) {
            setActiveAlarms(prev => prev.filter(a => a.id !== payload.alarm.id));
            notifyKitchenSubscribers();
            if (payload.type === "alarm_claimed" && payload.alarm.claimedByName) {
              setClaimedNotification(`Silenced! ${payload.alarm.title} claimed by ${payload.alarm.claimedByName}`);
            }
          }
        } catch {
          // Safe json parse catch
        }
      };

      eventSource.onerror = () => {
        eventSource?.close();
        eventSource = null;
        sseConnectedRef.current = false;
        if (closed) return;
        setSseStatus(navigator.onLine ? "reconnecting" : "offline");
        reconnectAttempt += 1;
        const baseDelay = Math.min(30_000, 1000 * Math.pow(2, reconnectAttempt - 1));
        const jitter = Math.floor(Math.random() * 1500);
        reconnectTimer = setTimeout(connectSse, baseDelay + jitter);
      };
    };

    const forceReconnectSse = () => {
      if (closed) return;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (eventSource && eventSource.readyState === EventSource.OPEN && sseConnectedRef.current) {
        return;
      }
      eventSource?.close();
      eventSource = null;
      sseConnectedRef.current = false;
      reconnectAttempt = 0;
      connectSse();
    };
    reconnectSseRef.current = forceReconnectSse;

    connectSse();

    const handleResume = () => {
      if (document.visibilityState === "hidden") return;
      forceReconnectSse();
      resyncAll(true);
    };
    const handleNativeResume = () => {
      forceReconnectSse();
      resyncAll(true);
    };
    const handleOnline = () => {
      setSseStatus("reconnecting");
      forceReconnectSse();
      resyncAll(true);
    };
    const handleOffline = () => {
      sseConnectedRef.current = false;
      setSseStatus("offline");
    };

    window.addEventListener("focus", handleResume);
    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("coastal:app-resume", handleNativeResume as EventListener);

    // 30-second safety-net resync (skipped when tab is hidden)
    const safetyTimer = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      resyncAll();
    }, 30_000);

    return () => {
      closed = true;
      sseConnectedRef.current = false;
      reconnectSseRef.current = null;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      eventSource?.close();
      clearInterval(safetyTimer);
      window.removeEventListener("focus", handleResume);
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("coastal:app-resume", handleNativeResume as EventListener);
      WebAlarmAudio.stopAlarm();
    };
  }, [user, fetchActiveAlarms, notifyKitchenSubscribers, resyncAll]);

  // 4. Atomic Claim Action
  const claimAlarm = async (alarmId: string): Promise<{ success: boolean; error?: string }> => {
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
        if (res.status !== 409) {
          setSilencedAlarmIds(prev => {
            const next = new Set(prev);
            next.delete(alarmId);
            return next;
          });
          fetchActiveAlarms();
        }
        return {
          success: false,
          error: data.error || (data.alreadyClaimedBy ? `Already claimed by ${data.alreadyClaimedBy}` : "Claim failed")
        };
      }
      setClaimedNotification(`You claimed ${data.alarm.title}.`);
      notifyKitchenSubscribers();
      return { success: true };
    } catch {
      setSilencedAlarmIds(prev => {
        const next = new Set(prev);
        next.delete(alarmId);
        return next;
      });
      fetchActiveAlarms();
      return { success: false, error: "Network error trying to claim alarm." };
    }
  };

  // 4b. Seen Action (silences ring locally & on server for 60s without claiming the job)
  const seenAlarm = async (alarmId: string): Promise<boolean> => {
    WebAlarmAudio.stopAlarm();
    setSilencedAlarmIds(prev => new Set(prev).add(alarmId));
    setActiveAlarms(prev => prev.filter(a => a.id !== alarmId));
    try {
      const res = await fetch(`/api/v1/alarms/${alarmId}/seen`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      return res.ok;
    } catch {
      return false;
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

  // 6. Test Alarm Trigger — STRICTLY LOCAL TO THIS DEVICE ONLY (never hits server or other phones)
  const triggerTestAlarm = async (payload?: Partial<CreateAlarmPayload>) => {
    await WebAlarmAudio.unlockAudio();
    WebAlarmAudio.playTestChime();
    const label = payload?.title || "Local Test Alarm";
    setTestAlarmBanner(`TEST ALARM (Local Only) — ${label}. No server record created and no other device alerted.`);
    const native = (window as any).CoastalStaffNative;
    if (native?.triggerAlarmNow) {
      try {
        native.triggerAlarmNow();
      } catch {}
    }
  };

  const dismissTestAlarm = () => {
    setTestAlarmBanner(null);
    const native = (window as any).CoastalStaffNative;
    if (native?.stopAlarmNow) {
      try {
        native.stopAlarmNow();
      } catch {}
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
    if (isAudioMuted) {
      setExplicitlyMutedAlarmIds(new Set());
      savePersistedMutedIds(new Set());
      setIsAudioMuted(false);
      WebAlarmAudio.unlockAudio();
    } else {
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
        testAlarmBanner,
        sseStatus,
        lastSyncAt,
        isStationMode,
        isAudioMuted,
        isAutoplayBlocked,
        isWakeLockActive,
        claimAlarm,
        seenAlarm,
        resolveAlarm,
        silenceAllAlarms,
        triggerTestAlarm,
        dismissTestAlarm,
        toggleStationMode,
        toggleAudioMute,
        dismissClaimNotification,
        subscribeKitchenUpdates,
        resyncAll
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
