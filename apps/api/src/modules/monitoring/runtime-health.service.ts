import { monitorEventLoopDelay } from "perf_hooks";

export interface IncidentEntry {
  id: string;
  startedAt: string;
  endedAt?: string | null;
  severity: "warning" | "critical";
  component: string;
  cause: string;
  fix?: string | null;
}

const elMonitor = monitorEventLoopDelay({ resolution: 20 });
elMonitor.enable();

const startedAt = new Date().toISOString();
let lastRestartReason = process.env.LAST_RESTART_REASON || "normal_boot";
let manualSafeMode = process.env.SAFE_MODE === "true";
let autoSafeMode = false;
let workerLastHeartbeatAt: number | null = null;
let sseClientCount = 0;

// Bounded rolling 60s request counters
interface RequestSample {
  ts: number;
  status: number;
}
const requestSamples: RequestSample[] = [];
const MAX_SAMPLES = 5000;

const incidents: IncidentEntry[] = [];
const MAX_INCIDENTS = 100;

export function setLastRestartReason(reason: string): void {
  lastRestartReason = reason;
}

export function getLastRestartReason(): string {
  return lastRestartReason;
}

export function setManualSafeMode(enabled: boolean): void {
  manualSafeMode = enabled;
}

export function isSafeModeActive(): boolean {
  return manualSafeMode || autoSafeMode;
}

export function setSseClientCount(count: number): void {
  sseClientCount = Math.max(0, count);
}

export function getSseClientCount(): number {
  return sseClientCount;
}

export function recordWorkerHeartbeat(): void {
  workerLastHeartbeatAt = Date.now();
}

export function getWorkerHeartbeatStatus(): { lastHeartbeatAt: string | null; healthy: boolean } {
  if (!workerLastHeartbeatAt) {
    return { lastHeartbeatAt: null, healthy: true }; // in-process fallback when separate worker not used
  }
  const ageMs = Date.now() - workerLastHeartbeatAt;
  return {
    lastHeartbeatAt: new Date(workerLastHeartbeatAt).toISOString(),
    healthy: ageMs < 90_000
  };
}

export function recordHttpSample(status: number): void {
  const now = Date.now();
  requestSamples.push({ ts: now, status });
  if (requestSamples.length > MAX_SAMPLES) {
    requestSamples.splice(0, requestSamples.length - MAX_SAMPLES);
  }
}

export function recordIncident(entry: Omit<IncidentEntry, "id">): IncidentEntry {
  const item: IncidentEntry = {
    id: `inc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    ...entry
  };
  incidents.unshift(item);
  if (incidents.length > MAX_INCIDENTS) {
    incidents.length = MAX_INCIDENTS;
  }
  return item;
}

export function resolveLatestIncident(component: string, fix: string): void {
  const open = incidents.find(i => i.component === component && !i.endedAt);
  if (open) {
    open.endedAt = new Date().toISOString();
    open.fix = fix;
  }
}

export function getIncidents(): IncidentEntry[] {
  return [...incidents];
}

export function getRuntimeMetrics() {
  const mem = process.memoryUsage();
  const heapUsedMb = Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10;
  const rssMb = Math.round((mem.rss / 1024 / 1024) * 10) / 10;
  const eventLoopLagP99Ms = Math.round((elMonitor.percentile(99) / 1e6) * 10) / 10;
  const maxHeapMb = Number(process.env.MAX_HEAP_MB || 768);

  // Auto-enable safe mode if heap > 90% of MAX_HEAP_MB or event loop lag > 500ms
  autoSafeMode = heapUsedMb > maxHeapMb * 0.9 || eventLoopLagP99Ms > 500;

  const cutoff = Date.now() - 60_000;
  while (requestSamples.length > 0 && requestSamples[0].ts < cutoff) {
    requestSamples.shift();
  }
  const rpm = requestSamples.length;
  const count5xx = requestSamples.filter(s => s.status >= 500).length;
  const count429 = requestSamples.filter(s => s.status === 429).length;

  return {
    startedAt,
    uptimeSeconds: Math.round(process.uptime()),
    lastRestartReason,
    safeMode: isSafeModeActive(),
    manualSafeMode,
    autoSafeMode,
    memory: {
      heapUsedMb,
      rssMb,
      maxHeapMb
    },
    eventLoopLagP99Ms,
    sseClients: sseClientCount,
    trafficLastMinute: {
      rpm,
      count5xx,
      count429
    },
    worker: getWorkerHeartbeatStatus(),
    incidents: getIncidents()
  };
}
