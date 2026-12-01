import React, { useState, useEffect, useCallback } from "react";
import { RefreshCw, AlertTriangle, CheckCircle2, ChefHat } from "lucide-react";

export const KitchenDiagnosticsPage: React.FC = () => {
  const [cookId, setCookId] = useState<string>("");
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDiagnostics = useCallback(async (selectedId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = selectedId ? `?cookId=${encodeURIComponent(selectedId)}` : "";
      const res = await fetch(`/api/v1/dev/kitchen-diagnostics${qs}`, { cache: "no-store" });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setError(body.error || `HTTP ${res.status}`);
        setData(null);
        return;
      }
      const json = await res.json();
      setData(json);
      if (!selectedId && json.chosenCook?.id) {
        setCookId(json.chosenCook.id);
      }
    } catch (e: any) {
      setError(e.message || "Failed to load diagnostics");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDiagnostics();
  }, [loadDiagnostics]);

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-5 text-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <ChefHat className="text-orange-600" size={22} />
            <h1 className="text-lg font-black">Dev Kitchen Diagnostics (Read-Only)</h1>
            <span className="text-[11px] bg-amber-100 text-amber-900 font-bold px-2 py-0.5 rounded-full">
              DEV ONLY · OWNER / MANAGER
            </span>
          </div>
          {data && (
            <p className="text-xs text-slate-500 mt-1">
              Generated: {data.generatedAtIst} ({data.generatedAtUtc})
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {data?.cooks && (
            <select
              value={cookId || data.chosenCook?.id || ""}
              onChange={e => {
                setCookId(e.target.value);
                loadDiagnostics(e.target.value);
              }}
              className="border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold bg-white"
            >
              {data.cooks.map((c: any) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} ({c.status})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => loadDiagnostics(cookId)}
            className="px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-300 text-red-800 rounded-xl p-4 text-sm font-semibold">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Diff / Mismatch Proof */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-xs">
            <h2 className="font-black text-sm uppercase tracking-wide text-slate-700">
              Board Query vs Load Query Diff ({data.diff?.length || 0} issue(s))
            </h2>
            {data.diff?.length === 0 ? (
              <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs font-bold">
                <CheckCircle2 size={16} />
                Board query and load query agree completely for {data.chosenCook?.fullName}.
              </div>
            ) : (
              <div className="space-y-2">
                {data.diff.map((d: any, i: number) => (
                  <div
                    key={i}
                    className={`flex items-start gap-2 rounded-xl p-3 text-xs border font-semibold ${
                      d.severity === "critical"
                        ? "bg-red-50 border-red-300 text-red-900"
                        : "bg-amber-50 border-amber-300 text-amber-900"
                    }`}
                  >
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                    <div>
                      <div className="font-black">{d.code}</div>
                      <div>{d.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
                <div className="font-black text-slate-800">Board Query Output</div>
                <div>Raw db.kots open count: <b>{data.boardQuery.rawKotCount}</b></div>
                <div>Incoming For You: <b>{data.boardQuery.incomingForYouCount}</b></div>
                <div>Preparing (Mine): <b>{data.boardQuery.preparingMineCount}</b></div>
                <div>Ready For Pickup: <b>{data.boardQuery.readyForPickupCount}</b></div>
                <div>All Kitchen Open: <b>{data.boardQuery.allKitchenCount}</b></div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
                <div className="font-black text-slate-800">Load Query Output ({data.chosenCook?.fullName})</div>
                <div>Stored staffLoads.current_load: <b>{data.loadQuery.storedStaffLoad?.current_load ?? 0}</b></div>
                <div>Active jobAssignments count: <b>{data.loadQuery.activeAssignmentCount}</b></div>
                <div>Unified load derived: <b>{data.loadQuery.unifiedLoad.currentLoad} / {data.loadQuery.unifiedLoad.capacity}</b></div>
                <div>Unknown jobs in load: <b className="text-red-700">{data.loadQuery.unifiedLoad.unknownJobs.length}</b></div>
              </div>
            </div>
          </div>

          {/* Side-by-Side Tickets, Offers, Assignments & Alarms */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs overflow-x-auto">
            <h2 className="font-black text-sm uppercase tracking-wide text-slate-700 mb-3">
              All Kitchen Tickets & Orders Side-by-Side ({data.tickets?.length || 0})
            </h2>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase">
                  <th className="py-2 pr-3">Ticket / Order</th>
                  <th className="py-2 pr-3">Status (KOT / Order)</th>
                  <th className="py-2 pr-3">Cook / Station</th>
                  <th className="py-2 pr-3">Created (UTC / IST)</th>
                  <th className="py-2 pr-3">Offers & Assignments</th>
                  <th className="py-2">Alarms</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.tickets || []).map((t: any, idx: number) => (
                  <tr key={idx} className={t.rowType === "order_missing_kot" ? "bg-red-50/60" : ""}>
                    <td className="py-2.5 pr-3 align-top">
                      <div className="font-bold text-slate-900">{t.ticketNumber}</div>
                      <div className="text-[11px] text-slate-500">{t.target} · {t.itemsCount} item(s)</div>
                      <div className="text-[10px] font-mono text-slate-400">{t.kotId || t.orderId}</div>
                    </td>
                    <td className="py-2.5 pr-3 align-top">
                      <span
                        className={`inline-block px-2 py-0.5 rounded font-bold ${
                          t.kotStatus === "MISSING_KOT"
                            ? "bg-red-600 text-white"
                            : "bg-slate-100 text-slate-800"
                        }`}
                      >
                        KOT: {t.kotStatus}
                      </span>
                      <div className="text-[11px] text-slate-600 mt-1">Order: {t.orderStatus}</div>
                    </td>
                    <td className="py-2.5 pr-3 align-top">
                      <div className="font-semibold">{t.cookAssignment || "Unassigned"}</div>
                      <div className="text-[11px] text-slate-500">Station: {t.station}</div>
                    </td>
                    <td className="py-2.5 pr-3 align-top font-mono text-[11px]">
                      <div>{t.createdAtIst}</div>
                      <div className="text-slate-400">{t.createdAtUtc}</div>
                    </td>
                    <td className="py-2.5 pr-3 align-top">
                      {t.offers.map((o: any) => (
                        <div key={o.id} className="text-[11px]">
                          Offer &rarr; {o.userName}: <b>{o.status}</b>
                        </div>
                      ))}
                      {t.assignments.map((a: any) => (
                        <div key={a.id} className="text-[11px] text-indigo-700">
                          Asgn &rarr; {a.userName}: <b>{a.status}</b>
                        </div>
                      ))}
                      {t.offers.length === 0 && t.assignments.length === 0 && (
                        <span className="text-slate-400">None</span>
                      )}
                    </td>
                    <td className="py-2.5 align-top">
                      {t.alarms.map((a: any) => (
                        <div key={a.id} className="text-[11px]">
                          [{a.status}/{a.urgency}] {a.title}
                        </div>
                      ))}
                      {t.alarms.length === 0 && <span className="text-slate-400">None</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
