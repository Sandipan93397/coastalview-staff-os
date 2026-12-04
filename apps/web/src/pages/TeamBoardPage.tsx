import React, { useEffect, useState } from "react";
import { TeamBoardResponseDTO, TeamBoardMemberDTO, JobAssignmentDTO } from "@coastal-view/shared";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import {
  CheckCircle2,
  Ban,
  Coffee,
  PowerOff,
  AlertTriangle,
  RefreshCw,
  Clock,
  ArrowRightLeft,
  RotateCcw,
  Users
} from "lucide-react";

function formatElapsed(iso: string, nowMs: number): string {
  const sec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export const TeamBoardPage: React.FC = () => {
  const [board, setBoard] = useState<TeamBoardResponseDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());
  const [reassignJob, setReassignJob] = useState<JobAssignmentDTO | null>(null);
  const [targetUserId, setTargetUserId] = useState("");
  const [reassignReason, setReassignReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  const loadBoard = async () => {
    try {
      const res = await fetch("/api/v1/routing/board");
      if (res.ok) {
        const data = await res.json();
        setBoard(data);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBoard();
    const poll = setInterval(loadBoard, 4000);
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, []);

  const handleSetMemberStatus = async (userId: string, status: "AVAILABLE" | "BUSY") => {
    await fetch("/api/v1/routing/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, status })
    });
    loadBoard();
  };

  const handleReleaseJob = async (assignmentId: string) => {
    await fetch(`/api/v1/routing/assignments/${assignmentId}/release`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Released from Team Board" })
    });
    loadBoard();
  };

  const handleConfirmReassign = async () => {
    if (!reassignJob || !targetUserId || !reassignReason.trim()) {
      setActionError("Target staff member and reason are required.");
      return;
    }
    setActionError(null);
    const res = await fetch(`/api/v1/routing/assignments/${reassignJob.id}/reassign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetUserId, reason: reassignReason })
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      setActionError(err.error || "Reassignment failed");
      return;
    }
    setReassignJob(null);
    setTargetUserId("");
    setReassignReason("");
    loadBoard();
  };

  const handleResolveQueueJob = async (jobId: string) => {
    const res = await fetch(`/api/v1/routing/queue/${jobId}/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Resolved from Team Board" })
    });
    if (res.ok) {
      loadBoard();
    }
  };

  const renderStatusChip = (m: TeamBoardMemberDTO) => {
    if (!m.onDuty || m.status === "OFF_DUTY") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-300">
          <PowerOff className="w-3.5 h-3.5" /> Off Duty
        </span>
      );
    }
    if (m.status === "AVAILABLE") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
          <CheckCircle2 className="w-3.5 h-3.5" /> Available
        </span>
      );
    }
    if (m.status === "ON_BREAK") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-sky-100 text-sky-800 border border-sky-300">
          <Coffee className="w-3.5 h-3.5" /> On Break
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
        <Ban className="w-3.5 h-3.5" /> Busy
      </span>
    );
  };

  if (loading && !board) {
    return <div className="p-6 text-sm text-slate-600">Loading Team Board...</div>;
  }

  const members = board?.members || [];
  const queue = board?.queue || [];
  const waitingRoles = Array.from(new Set(queue.filter(q => q.status === "queued").map(q => q.targetRole)));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#14307a] flex items-center gap-2">
            <Users className="w-6 h-6" /> Team Live Board
          </h1>
          <p className="text-xs text-slate-500">
            Live staff availability, workload capacity, active jobs, and queued work.
          </p>
        </div>
        <Button onClick={loadBoard} variant="secondary" size="sm">
          <RefreshCw className="w-4 h-4 mr-1.5" /> Refresh
        </Button>
      </div>

      {/* Waiting Banner */}
      {waitingRoles.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex items-center gap-2 text-amber-900 text-sm font-semibold">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
          <span>Waiting for a free {waitingRoles.join(", ")} ({queue.filter(q => q.status === "queued").length} queued)</span>
        </div>
      )}

      {/* Staff Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {members.map(m => {
          const pct = m.capacity > 0 ? Math.min(100, Math.round((m.currentLoad / m.capacity) * 100)) : 0;
          return (
            <Card key={m.userId} className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900">{m.fullName}</div>
                  <div className="text-xs uppercase tracking-wide font-semibold text-slate-500">{m.role}</div>
                </div>
                {renderStatusChip(m)}
              </div>

              {/* Warnings */}
              <div className="flex flex-wrap gap-1.5">
                {m.unreachable && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-red-100 text-red-800 px-2 py-0.5 rounded-md">
                    <AlertTriangle className="w-3 h-3" /> Not alarm-ready / Unreachable
                  </span>
                )}
                {m.repeatedRejectsWarning && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-rose-100 text-rose-800 px-2 py-0.5 rounded-md">
                    Repeated rejects ({m.rejectsToday})
                  </span>
                )}
                {m.manualFlag && (
                  <span className="text-[11px] text-amber-800 bg-amber-50 px-2 py-0.5 rounded-md">
                    Manual by {m.setByName || m.setBy} since {new Date(m.since).toLocaleTimeString()}
                  </span>
                )}
              </div>

              {/* Load Bar */}
              {m.capacity > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-medium text-slate-600">
                    <span>Load {m.isCarryingOrder ? "(Carrying)" : ""}</span>
                    <span>{m.currentLoad} / {m.capacity}</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${pct >= 100 ? "bg-amber-500" : "bg-emerald-500"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Active Jobs */}
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-500 uppercase">Active Jobs ({m.activeJobs.length})</div>
                {m.activeJobs.length === 0 ? (
                  <div className="text-xs text-slate-400 italic">No active jobs</div>
                ) : (
                  m.activeJobs.map(job => (
                    <div key={job.id} className="bg-slate-50 border border-slate-200 rounded-lg p-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate">{job.title || job.jobType}</div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {formatElapsed(job.acceptedAt, nowMs)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setReassignJob(job)}
                          title="Reassign"
                          className="p-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReleaseJob(job.id)}
                          title="Release to queue"
                          className="p-1 rounded bg-white border border-slate-200 hover:bg-amber-50 text-amber-700"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Metrics */}
              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-slate-100 text-center text-[11px]">
                <div>
                  <div className="font-bold text-slate-800">{m.jobsDoneToday}</div>
                  <div className="text-slate-500">Done today</div>
                </div>
                <div>
                  <div className="font-bold text-slate-800">{m.avgAcceptSeconds !== null ? `${m.avgAcceptSeconds}s` : "—"}</div>
                  <div className="text-slate-500">Avg accept</div>
                </div>
                <div>
                  <div className="font-bold text-slate-800">
                    {m.lastHeartbeatAt ? formatElapsed(m.lastHeartbeatAt, nowMs) : "—"}
                  </div>
                  <div className="text-slate-500">Heartbeat</div>
                </div>
              </div>

              {/* Manager Controls */}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleSetMemberStatus(m.userId, "AVAILABLE")}
                  className="flex-1 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold hover:bg-emerald-100"
                >
                  Set Available
                </button>
                <button
                  type="button"
                  onClick={() => handleSetMemberStatus(m.userId, "BUSY")}
                  className="flex-1 py-1.5 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 text-xs font-bold hover:bg-amber-100"
                >
                  Set Busy
                </button>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Work Queue Panel */}
      <Card className="p-4 space-y-3">
        <h2 className="font-bold text-slate-900 text-sm">Work Queue ({queue.length})</h2>
        {queue.length === 0 ? (
          <div className="text-xs text-slate-400">No jobs waiting in queue.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {queue.map(q => (
              <div key={q.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-bold text-slate-800">{q.metadata?.title || q.jobType}</span>
                  <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase text-[10px] font-bold">
                    {q.targetRole}
                  </span>
                  <span className={`ml-2 px-1.5 py-0.5 rounded uppercase text-[10px] font-bold ${
                    q.priority === "emergency" ? "bg-red-100 text-red-800" :
                    q.priority === "priority" || q.priority === "high" ? "bg-amber-100 text-amber-800" :
                    "bg-slate-100 text-slate-600"
                  }`}>
                    {q.priority}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-slate-500 font-mono">
                    Age: {formatElapsed(q.createdAt, nowMs)} · {q.status}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleResolveQueueJob(q.id)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold cursor-pointer"
                  >
                    Resolve
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Reassign Modal */}
      {reassignJob && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 shadow-xl">
            <h3 className="font-bold text-slate-900">Reassign Job: {reassignJob.title || reassignJob.jobType}</h3>
            {actionError && <div className="text-xs text-red-600 font-semibold">{actionError}</div>}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">New Assignee</label>
              <select
                value={targetUserId}
                onChange={e => setTargetUserId(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              >
                <option value="">Select staff member...</option>
                {members
                  .filter(m => m.userId !== reassignJob.userId)
                  .map(m => (
                    <option key={m.userId} value={m.userId}>
                      {m.fullName} ({m.role} — {m.status})
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-slate-700">Reason (Required)</label>
              <input
                type="text"
                value={reassignReason}
                onChange={e => setReassignReason(e.target.value)}
                placeholder="e.g. Balancing load / Staff busy with guest"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={() => setReassignJob(null)}>Cancel</Button>
              <Button size="sm" onClick={handleConfirmReassign}>Reassign</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
