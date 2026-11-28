export interface QueuedAction {
  id: string;
  type: "clean_room" | "deliver_order" | "complete_service_request" | "claim_alarm";
  payload: any;
  clientTimestamp: string;
  status: "pending" | "syncing" | "failed";
  retryCount: number;
}

type SyncListener = (isOnline: boolean, pendingCount: number) => void;

class OfflineSyncEngine {
  private storageKey = "cv_staff_offline_queue";
  private isOnline: boolean = typeof navigator !== "undefined" ? navigator.onLine : true;
  private listeners: SyncListener[] = [];
  private syncing = false;

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => {
        this.isOnline = true;
        this.notify();
        this.flushQueue();
      });

      window.addEventListener("offline", () => {
        this.isOnline = false;
        this.notify();
      });
    }
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.push(listener);
    listener(this.isOnline, this.getPendingCount());
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private notify() {
    const count = this.getPendingCount();
    this.listeners.forEach(l => l(this.isOnline, count));
  }

  public getQueue(): QueuedAction[] {
    try {
      const raw = localStorage.getItem(this.storageKey);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  public getPendingCount(): number {
    return this.getQueue().filter(q => q.status === "pending" || q.status === "failed").length;
  }

  private saveQueue(queue: QueuedAction[]) {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(queue));
      this.notify();
    } catch {}
  }

  public async enqueue(type: QueuedAction["type"], payload: any): Promise<string> {
    const action: QueuedAction = {
      id: "act_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
      type,
      payload,
      clientTimestamp: new Date().toISOString(),
      status: "pending",
      retryCount: 0
    };

    const current = this.getQueue();
    current.push(action);
    this.saveQueue(current);

    if (this.isOnline) {
      this.flushQueue();
    }

    return action.id;
  }

  public async flushQueue(): Promise<void> {
    if (this.syncing) return;
    const queue = this.getQueue();
    const pending = queue.filter(q => q.status === "pending" || q.status === "failed");
    if (pending.length === 0) return;

    this.syncing = true;
    try {
      const res = await fetch("/api/v1/staff/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actions: pending })
      });

      if (res.ok) {
        const data = await res.json();
        const successIds = new Set(
          (data.results || [])
            .filter((r: any) => r.success)
            .map((r: any) => r.actionId)
        );

        // Keep only failed or non-synced actions
        const remaining = queue.filter(q => !successIds.has(q.id));
        this.saveQueue(remaining);
      }
    } catch {
      // Still offline, will retry on next reconnect
    } finally {
      this.syncing = false;
      this.notify();
    }
  }
}

export const offlineSync = new OfflineSyncEngine();
