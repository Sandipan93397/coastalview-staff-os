import React, { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { Activity, AlertTriangle, CheckCircle2, ShieldAlert } from "lucide-react";
import { startVisibilityPoll } from "../utils/visibilityPoll";

export const SystemStatusPage: React.FC = () => {
  const { user } = useAuth();
  const [statusData, setStatusData] = useState<any>(null);
  const [metrics, setMetrics] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const res = await fetch("/api/v1/public/status");
      if (res.ok) {
        setStatusData(await res.json());
        setError(null);
      } else {
        setError("Server unreachable or degraded");
      }
      if (user && ["owner", "manager"].includes(user.role)) {
        const mRes = await fetch("/api/v1/monitoring/metrics");
        if (mRes.ok) {
          setMetrics((await mRes.json()).metrics);
        }
      }
    } catch {
      setError("Cannot reach API server");
    }
  };

  useEffect(() => {
    return startVisibilityPoll(load, 15_000);
  }, [user]);

  const toggleSafeMode = async () => {
    if (!statusData) return;
    await fetch("/api/v1/monitoring/safe-mode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !statusData.safeMode })
    });
    load();
  };

  return (
    <div className="min-h-screen bg-[#f3ece0] p-4 sm:p-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="bg-white p-5 rounded-2xl border border-[#e1d8c6] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-[#14307a] flex items-center gap-2">
              <Activity size={20} /> Hotel Coastal View — System Status
            </h1>
            <p className="text-xs text-[#6b7468]">Live health, uptime, worker heartbeat, and incident history</p>
          </div>
          {statusData && (
            <span
              className={`px-3 py-1 rounded-full text-xs font-extrabold uppercase flex items-center gap-1.5 ${
                statusData.status === "operational"
                  ? "bg-emerald-100 text-emerald-800"
                  : statusData.status === "safe_mode"
                  ? "bg-amber-100 text-amber-800"
                  : "bg-red-100 text-red-800"
              }`}
            >
              {statusData.status === "operational" ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
              {String(statusData.status).replace(/_/g, " ")}
            </span>
          )}
        </div>

        {error && <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl">{error}</div>}

        {statusData && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="bg-white p-3.5 rounded-xl border border-[#e1d8c6]">
              <div className="text-[#6b7468] font-bold">Uptime</div>
              <div className="text-base font-black text-[#14307a]">{statusData.uptimeSeconds}s</div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-[#e1d8c6]">
              <div className="text-[#6b7468] font-bold">Database</div>
              <div className="text-base font-black text-emerald-700 uppercase">{statusData.database}</div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-[#e1d8c6]">
              <div className="text-[#6b7468] font-bold">Worker</div>
              <div className="text-base font-black text-[#14307a]">{statusData.workerHealthy ? "Healthy" : "Stopped"}</div>
            </div>
            <div className="bg-white p-3.5 rounded-xl border border-[#e1d8c6]">
              <div className="text-[#6b7468] font-bold">Last Restart Reason</div>
              <div className="text-xs font-mono font-bold text-[#14307a] truncate">{statusData.lastRestartReason}</div>
            </div>
          </div>
        )}

        {metrics && (
          <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] text-xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-[#14307a]">Owner / Manager Live Telemetry</h2>
              <button
                onClick={toggleSafeMode}
                className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1 ${
                  metrics.safeMode ? "bg-amber-600 text-white" : "border border-amber-500 text-amber-800"
                }`}
              >
                <ShieldAlert size={13} /> {metrics.safeMode ? "Disable Safe Mode" : "Enable Safe Mode"}
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div className="p-2 bg-slate-50 rounded">Heap: <strong>{metrics.memory.heapUsedMb} / {metrics.memory.maxHeapMb} MB</strong></div>
              <div className="p-2 bg-slate-50 rounded">RSS: <strong>{metrics.memory.rssMb} MB</strong></div>
              <div className="p-2 bg-slate-50 rounded">Event Loop p99: <strong>{metrics.eventLoopLagP99Ms} ms</strong></div>
              <div className="p-2 bg-slate-50 rounded">SSE Clients: <strong>{metrics.sseClients}</strong></div>
              <div className="p-2 bg-slate-50 rounded">1m RPM / 5xx: <strong>{metrics.trafficLastMinute.rpm} / {metrics.trafficLastMinute.count5xx}</strong></div>
            </div>
          </div>
        )}

        <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] text-xs space-y-2">
          <h2 className="font-bold text-sm text-[#14307a]">Incident Log</h2>
          {(statusData?.incidents || []).length === 0 ? (
            <p className="text-[#6b7468]">No incidents recorded in current uptime window.</p>
          ) : (
            <div className="space-y-1.5">
              {statusData.incidents.map((inc: any) => (
                <div key={inc.id} className="p-2 border rounded flex justify-between gap-2">
                  <span><strong>[{inc.component}]</strong> {inc.cause}</span>
                  <span className="text-[#6b7468] whitespace-nowrap">{inc.startedAt.slice(0, 19).replace("T", " ")}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] text-xs space-y-1.5">
          <h2 className="font-bold text-sm text-[#14307a]">If the Server Goes Down — Reception Checklist</h2>
          <ol className="list-decimal pl-5 space-y-1 text-[#1b2a22]">
            <li>Check that the Reception PC is awake and connected to Wi-Fi/LAN (never let Windows Sleep turn on).</li>
            <li>Open <strong>Start Menu → Coastal View Launcher</strong> (or run <code>scripts\windows\start-coastalview.ps1</code>) if the tunnel/API is stopped.</li>
            <li>If the screen shows <strong>Cloudflare Access</strong>, enter your staff email and 6-digit PIN.</li>
            <li>Check this <code>/status</code> page: if <strong>Database</strong> or <strong>Worker</strong> is red, contact support with the <em>Last Restart Reason</em> above.</li>
          </ol>
        </div>
      </div>
    </div>
  );
};
