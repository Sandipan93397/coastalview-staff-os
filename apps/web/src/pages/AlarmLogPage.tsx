import React, { useState, useEffect, useCallback } from "react";
import { AlarmLogResponseDTO } from "@coastal-view/shared";
import { Bell, AlertTriangle, RefreshCw, CheckCircle2 } from "lucide-react";

export const AlarmLogPage: React.FC = () => {
  const [data, setData] = useState<AlarmLogResponseDTO | null>(null);
  const [onlyUnnecessary, setOnlyUnnecessary] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadLog = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/alarms/log", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLog();
  }, [loadLog]);

  const entries = (data?.entries || []).filter(e => !onlyUnnecessary || e.isUnnecessary);

  return (
    <div className="p-4 md:p-6 max-w-7xl mx-auto space-y-5 text-slate-900">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div>
          <h1 className="text-lg font-black flex items-center gap-2">
            <Bell className="text-indigo-700" size={20} />
            Alarm Log & Unnecessary Alarm Audit
          </h1>
          <p className="text-xs text-slate-500">
            Every alarm with allowing rule, recipient, job state when triggered, duration, outcome, and automated unnecessary flags.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyUnnecessary(!onlyUnnecessary)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer ${
              onlyUnnecessary
                ? "bg-red-600 text-white border-red-600"
                : "bg-white text-slate-700 border-slate-300"
            }`}
          >
            {onlyUnnecessary ? "Showing Flagged Unnecessary" : "Filter: Flagged Unnecessary"}
          </button>
          <button
            type="button"
            onClick={loadLog}
            className="px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>
      </div>

      {data && (
        <>
          {/* Summary Metrics & Top Causes */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <div className="text-xs text-slate-500 font-semibold">Total Alarms</div>
              <div className="text-2xl font-black mt-1">{data.summary.total}</div>
            </div>
            <div className="bg-white border border-red-200 rounded-2xl p-4 shadow-xs">
              <div className="text-xs text-red-600 font-semibold">Flagged Unnecessary</div>
              <div className="text-2xl font-black text-red-700 mt-1">{data.summary.unnecessaryCount}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <div className="text-xs text-slate-500 font-semibold mb-1.5">By Type</div>
              <div className="space-y-1 text-xs">
                {data.summary.countsPerType.slice(0, 5).map(t => (
                  <div key={t.type} className="flex justify-between">
                    <span className="font-semibold text-slate-700">{t.type}</span>
                    <span>
                      {t.total} {t.unnecessary > 0 ? <b className="text-red-600">({t.unnecessary} flag)</b> : ""}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <div className="text-xs text-slate-500 font-semibold mb-1.5">Top Unnecessary Causes</div>
              {data.summary.topCauses.length === 0 ? (
                <div className="text-xs text-emerald-700 font-bold flex items-center gap-1">
                  <CheckCircle2 size={14} /> None flagged
                </div>
              ) : (
                <div className="space-y-1 text-xs">
                  {data.summary.topCauses.map(c => (
                    <div key={c.cause} className="flex justify-between text-red-800 font-semibold">
                      <span>{c.cause}</span>
                      <span>{c.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Daily Counts */}
          {data.summary.countsPerDay.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs">
              <h2 className="text-xs font-black uppercase tracking-wide text-slate-600 mb-2">
                Counts Per Day (IST)
              </h2>
              <div className="flex flex-wrap gap-2">
                {data.summary.countsPerDay.map(d => (
                  <div key={d.date} className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <b>{d.date}</b>: {d.total} total ({d.unnecessary} unnecessary)
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Alarm Log Table */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 uppercase">
                  <th className="py-2 pr-3">Alarm / Rule Reason</th>
                  <th className="py-2 pr-3">Recipient</th>
                  <th className="py-2 pr-3">Job State</th>
                  <th className="py-2 pr-3">Duration</th>
                  <th className="py-2 pr-3">Outcome</th>
                  <th className="py-2">Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map(e => (
                  <tr key={e.id} className={e.isUnnecessary ? "bg-red-50/60" : ""}>
                    <td className="py-2.5 pr-3 align-top">
                      <div className="font-bold text-slate-900">{e.title}</div>
                      <div className="text-[11px] text-slate-500">
                        Rule: <span className="font-mono">{e.decisionReason}</span> · {new Date(e.createdAt).toLocaleString()}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 align-top font-semibold">{e.recipientLabel || "—"}</td>
                    <td className="py-2.5 pr-3 align-top font-mono text-[11px]">{e.jobStateAtTrigger}</td>
                    <td className="py-2.5 pr-3 align-top">{e.durationSec}s</td>
                    <td className="py-2.5 pr-3 align-top">
                      <span className="px-2 py-0.5 rounded bg-slate-100 font-bold uppercase text-[10px]">
                        {e.outcome}
                      </span>
                    </td>
                    <td className="py-2.5 align-top">
                      {e.unnecessaryFlags.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {e.unnecessaryFlags.map(f => (
                            <span
                              key={f}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-600 text-white font-bold text-[10px]"
                            >
                              <AlertTriangle size={10} />
                              {f}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-emerald-700 font-semibold">Valid</span>
                      )}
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
