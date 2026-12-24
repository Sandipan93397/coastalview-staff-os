import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  TeamBoardResponseDTO,
  TeamBoardMemberDTO,
  JobAssignmentDTO,
  RoutingSettingsDTO
} from "@coastal-view/shared";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { startVisibilityPoll } from "../utils/visibilityPoll";
import { StatTile } from "../components/ui/Tiles";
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
  Users,
  Sliders,
  Zap,
  Search,
  UserCog,
  BellRing
} from "lucide-react";
import { useAuth } from "../context/AuthContext";

function formatElapsed(iso: string, nowMs: number): string {
  const sec = Math.max(0, Math.floor((nowMs - new Date(iso).getTime()) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

type StatusFilter = "ALL" | "AVAILABLE" | "BUSY" | "ON_BREAK" | "OFF_DUTY" | "ALERTS";

const QUICK_REASSIGN_REASONS = [
  "Load balancing across team",
  "Assignee busy with guest",
  "Priority request",
  "Shift / break handover"
];

export const TeamBoardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [board, setBoard] = useState<TeamBoardResponseDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [nowMs, setNowMs] = useState(Date.now());
  const [boardError, setBoardError] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [calledMemberId, setCalledMemberId] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("ALL");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");

  // Reassign modal
  const [reassignJob, setReassignJob] = useState<JobAssignmentDTO | null>(null);
  const [targetUserId, setTargetUserId] = useState("");
  const [reassignReason, setReassignReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);

  // Routing settings modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [routingSettings, setRoutingSettings] = useState<RoutingSettingsDTO | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const loadBoard = async (manual = false) => {
    if (manual) setRefreshing(true);
    try {
      const res = await fetch("/api/v1/routing/board");
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Failed to load Team Board (HTTP ${res.status})`);
      }
      const data = await res.json();
      setBoard(data);
      setBoardError(null);
    } catch (err: any) {
      setBoardError(err?.message || "Failed to load Team Board");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadBoard();
  }, []);

  useEffect(() => {
    if (!autoRefresh) return;
    return startVisibilityPoll(() => loadBoard(false), 4000, { runImmediately: false });
  }, [autoRefresh]);

  useEffect(() => {
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const postAction = async (key: string, url: string, body?: Record<string, unknown>) => {
    setBusyActionId(key);
    setBoardError(null);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Action failed (HTTP ${res.status})`);
      }
      await loadBoard(false);
      return true;
    } catch (err: any) {
      setBoardError(err?.message || "Action failed");
      return false;
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSetMemberStatus = (userId: string, status: "AVAILABLE" | "BUSY" | "ON_BREAK") =>
    postAction(`status-${userId}`, "/api/v1/routing/status", { userId, status });

  const handleToggleShift = (userId: string, onDuty: boolean) =>
    postAction(`shift-${userId}`, "/api/v1/routing/status", { userId, onDuty });

  const handleCallStaff = async (memberId: string, fullName: string) => {
    setBusyActionId(`call-${memberId}`);
    setActionError(null);
    try {
      const res = await fetch("/api/v1/alarms/call-staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId: memberId })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Failed to call ${fullName}`);
      }
      setCalledMemberId(memberId);
      setTimeout(() => {
        setCalledMemberId(prev => (prev === memberId ? null : prev));
      }, 3000);
    } catch (err: any) {
      setActionError(err?.message || `Failed to call ${fullName}`);
    } finally {
      setBusyActionId(null);
    }
  };

  const handleReleaseJob = (assignmentId: string) =>
    postAction(`release-${assignmentId}`, `/api/v1/routing/assignments/${assignmentId}/release`, {
      reason: "Released from Team Board"
    });

  const handleResolveQueueJob = (jobId: string) =>
    postAction(`resolve-${jobId}`, `/api/v1/routing/queue/${jobId}/resolve`, {
      reason: "Resolved from Team Board"
    });

  const handleDispatchTick = () => postAction("tick", "/api/v1/routing/tick");

  const openReassignModal = (job: JobAssignmentDTO) => {
    setReassignJob(job);
    setTargetUserId("");
    setReassignReason("");
    setActionError(null);
  };

  const closeReassignModal = () => {
    setReassignJob(null);
    setTargetUserId("");
    setReassignReason("");
    setActionError(null);
  };

  const handleConfirmReassign = async () => {
    if (!reassignJob || !targetUserId || !reassignReason.trim()) {
      setActionError("Target staff member and reason are required.");
      return;
    }
    setActionError(null);
    setBusyActionId("reassign");
    try {
      const res = await fetch(`/api/v1/routing/assignments/${reassignJob.id}/reassign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId, reason: reassignReason.trim() })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setActionError(err.error || "Reassignment failed");
        return;
      }
      closeReassignModal();
      await loadBoard(false);
    } finally {
      setBusyActionId(null);
    }
  };

  const openSettingsModal = async () => {
    setSettingsOpen(true);
    setSettingsError(null);
    try {
      const res = await fetch("/api/v1/routing/settings");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setRoutingSettings(data.settings);
    } catch (err: any) {
      setSettingsError(err?.message || "Failed to load routing settings");
    }
  };

  const saveSettings = async () => {
    if (!routingSettings) return;
    setSettingsSaving(true);
    setSettingsError(null);
    try {
      const res = await fetch("/api/v1/routing/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          housekeepingDispatchMode: routingSettings.housekeepingDispatchMode,
          busyStaffBehavior: routingSettings.busyStaffBehavior,
          staggerFewerJobsSec: Number(routingSettings.staggerFewerJobsSec) || 0,
          capacities: routingSettings.capacities
        })
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to save settings");
      }
      setSettingsOpen(false);
      await loadBoard(false);
    } catch (err: any) {
      setSettingsError(err?.message || "Failed to save settings");
    } finally {
      setSettingsSaving(false);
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

  const members = board?.members || [];
  const queue = board?.queue || [];

  const availableRoles = useMemo(
    () => Array.from(new Set(members.map((m) => m.role))).sort(),
    [members]
  );

  const stats = useMemo(() => {
    const onDutyCount = members.filter((m) => m.onDuty && m.status !== "OFF_DUTY").length;
    const availableCount = members.filter((m) => m.onDuty && m.status === "AVAILABLE").length;
    const activeJobsCount = members.reduce((acc, m) => acc + (m.activeJobs?.length || 0), 0);
    const queuedCount = queue.filter((q) => q.status === "queued").length;
    const alertCount = members.filter((m) => m.unreachable || m.repeatedRejectsWarning).length;
    const completedToday = members.reduce((acc, m) => acc + (m.jobsDoneToday || 0), 0);
    return { onDutyCount, availableCount, activeJobsCount, queuedCount, alertCount, completedToday };
  }, [members, queue]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((m) => {
      if (roleFilter !== "ALL" && m.role !== roleFilter) return false;
      if (statusFilter === "AVAILABLE" && (!m.onDuty || m.status !== "AVAILABLE")) return false;
      if (statusFilter === "BUSY" && (!m.onDuty || m.status !== "BUSY")) return false;
      if (statusFilter === "ON_BREAK" && (!m.onDuty || m.status !== "ON_BREAK")) return false;
      if (statusFilter === "OFF_DUTY" && m.onDuty && m.status !== "OFF_DUTY") return false;
      if (statusFilter === "ALERTS" && !m.unreachable && !m.repeatedRejectsWarning) return false;
      if (q && !m.fullName.toLowerCase().includes(q) && !m.role.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [members, roleFilter, statusFilter, searchQuery]);

  const filteredQueue = useMemo(() => {
    if (roleFilter === "ALL") return queue;
    return queue.filter((q) => q.targetRole === roleFilter);
  }, [queue, roleFilter]);

  if (loading && !board) {
    return <div className="p-6 text-sm text-slate-600">Loading Team Board...</div>;
  }

  const waitingRoles = Array.from(
    new Set(queue.filter((q) => q.status === "queued").map((q) => q.targetRole))
  );

  return (
    <div className="space-y-5">
      {/* Header & Top Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <button
            onClick={() => navigate("/")}
            className="text-xs text-[#14307a] hover:underline cursor-pointer font-bold"
          >
            ← Back to Dashboard
          </button>
          <h1 className="text-2xl font-black text-[#14307a] flex items-center gap-2 mt-1">
            <Users className="w-6 h-6" /> Team Live Board
          </h1>
          <p className="text-xs text-slate-500">
            Live staff availability, shift control, workload capacity, active jobs, and queued dispatch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-[#14307a]"
            />
            <span className={`w-2 h-2 rounded-full ${autoRefresh ? "bg-emerald-500 animate-pulse" : "bg-slate-300"}`} />
            Live (4s)
          </label>
          <Button
            onClick={handleDispatchTick}
            variant="secondary"
            size="sm"
            disabled={busyActionId === "tick"}
          >
            <Zap className="w-3.5 h-3.5 mr-1" /> Dispatch Tick
          </Button>
          <Button onClick={openSettingsModal} variant="secondary" size="sm">
            <Sliders className="w-3.5 h-3.5 mr-1" /> Routing Rules
          </Button>
          <Button onClick={() => navigate("/staff-management")} variant="secondary" size="sm">
            <UserCog className="w-3.5 h-3.5 mr-1" /> Accounts &amp; Devices
          </Button>
          <Button onClick={() => loadBoard(true)} variant="secondary" size="sm" disabled={refreshing}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1 ${refreshing ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      {/* Error Banner */}
      {boardError && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-2.5 text-xs flex items-center justify-between gap-2">
          <span>
            <b>Team Board Notice:</b> {boardError}
          </span>
          <Button size="sm" variant="secondary" onClick={() => loadBoard(true)}>
            Retry
          </Button>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatTile
          label="On Duty / Available"
          value={`${stats.availableCount} / ${stats.onDutyCount}`}
          subtext={`${members.length} total team members`}
        />
        <StatTile
          label="Active Jobs"
          value={stats.activeJobsCount}
          subtext={`${stats.completedToday} completed today`}
        />
        <StatTile
          label="Work Queue"
          value={stats.queuedCount}
          subtext={waitingRoles.length > 0 ? `Waiting: ${waitingRoles.join(", ")}` : "All clear"}
          highlight={stats.queuedCount > 0}
        />
        <StatTile
          label="Attention Needed"
          value={stats.alertCount}
          subtext="Unreachable or repeated rejects"
        />
      </div>

      {/* Waiting Banner */}
      {waitingRoles.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 flex items-center justify-between gap-2 text-amber-900 text-sm font-semibold">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <span>
              Waiting for a free {waitingRoles.join(", ")} ({stats.queuedCount} queued)
            </span>
          </div>
          <Button size="sm" variant="secondary" onClick={handleDispatchTick}>
            Try Dispatch Now
          </Button>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="bg-[#f3ece0] border border-[#e1d8c6] rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search staff name or role..."
            className="w-full bg-white border border-[#e1d8c6] rounded-lg pl-8 pr-3 py-1.5 text-xs focus:outline-hidden"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-[#14307a] mr-1">Role:</span>
          {["ALL", ...availableRoles].map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => setRoleFilter(role)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase cursor-pointer transition-colors ${
                roleFilter === role
                  ? "bg-[#14307a] text-white"
                  : "bg-white text-[#14307a] hover:bg-white/80 border border-[#e1d8c6]"
              }`}
            >
              {role}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-[#14307a] mr-1">Status:</span>
          {(
            [
              { id: "ALL", label: "All" },
              { id: "AVAILABLE", label: "Available" },
              { id: "BUSY", label: "Busy" },
              { id: "ON_BREAK", label: "Break" },
              { id: "OFF_DUTY", label: "Off Duty" },
              { id: "ALERTS", label: `Alerts (${stats.alertCount})` }
            ] as { id: StatusFilter; label: string }[]
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStatusFilter(s.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                statusFilter === s.id
                  ? "bg-[#14307a] text-white"
                  : "bg-white text-[#14307a] hover:bg-white/80 border border-[#e1d8c6]"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Staff Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filteredMembers.map((m) => {
          const pct = m.capacity > 0 ? Math.min(100, Math.round((m.currentLoad / m.capacity) * 100)) : 0;
          const isUpdating =
            busyActionId === `status-${m.userId}` || busyActionId === `shift-${m.userId}`;
          return (
            <Card key={m.userId} className={`p-4 space-y-3 ${!m.onDuty ? "opacity-80" : ""}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-900">{m.fullName}</div>
                  <div className="text-xs uppercase tracking-wide font-semibold text-slate-500">
                    {m.role}
                  </div>
                </div>
                {renderStatusChip(m)}
              </div>

              {/* Warnings */}
              {(m.unreachable || m.repeatedRejectsWarning || m.manualFlag) && (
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
                      Manual by {m.setByName || m.setBy} since{" "}
                      {new Date(m.since).toLocaleTimeString()}
                    </span>
                  )}
                </div>
              )}

              {/* Load Bar */}
              {m.capacity > 0 && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs font-medium text-slate-600">
                    <span>Load {m.isCarryingOrder ? "(Carrying)" : ""}</span>
                    <span>
                      {m.currentLoad} / {m.capacity}
                    </span>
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
                <div className="text-xs font-bold text-slate-500 uppercase">
                  Active Jobs ({m.activeJobs.length})
                </div>
                {m.activeJobs.length === 0 ? (
                  <div className="text-xs text-slate-400 italic">No active jobs</div>
                ) : (
                  m.activeJobs.map((job) => (
                    <div
                      key={job.id}
                      className="bg-slate-50 border border-slate-200 rounded-lg p-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate">
                          {job.title || job.jobType}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {formatElapsed(job.acceptedAt, nowMs)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openReassignModal(job)}
                          title="Reassign"
                          className="p-1 rounded bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyActionId === `release-${job.id}`}
                          onClick={() => handleReleaseJob(job.id)}
                          title="Release to queue"
                          className="p-1 rounded bg-white border border-slate-200 hover:bg-amber-50 text-amber-700 cursor-pointer disabled:opacity-50"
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
                  <div className="font-bold text-slate-800">
                    {m.avgAcceptSeconds !== null ? `${m.avgAcceptSeconds}s` : "—"}
                  </div>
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
              <div className="grid grid-cols-4 gap-1.5 pt-1">
                <button
                  type="button"
                  disabled={isUpdating || (m.onDuty && m.status === "AVAILABLE")}
                  onClick={() => handleSetMemberStatus(m.userId, "AVAILABLE")}
                  className="py-1.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-bold hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                >
                  Available
                </button>
                <button
                  type="button"
                  disabled={isUpdating || (m.onDuty && m.status === "BUSY")}
                  onClick={() => handleSetMemberStatus(m.userId, "BUSY")}
                  className="py-1.5 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 text-[11px] font-bold hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                >
                  Busy
                </button>
                <button
                  type="button"
                  disabled={isUpdating || (m.onDuty && m.status === "ON_BREAK")}
                  onClick={() => handleSetMemberStatus(m.userId, "ON_BREAK")}
                  className="py-1.5 rounded-lg bg-sky-50 text-sky-800 border border-sky-200 text-[11px] font-bold hover:bg-sky-100 cursor-pointer disabled:opacity-50"
                >
                  Break
                </button>
                <button
                  type="button"
                  disabled={isUpdating}
                  onClick={() => handleToggleShift(m.userId, !m.onDuty)}
                  className={`py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                    m.onDuty
                      ? "bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200"
                      : "bg-[#14307a] text-white border-[#14307a] hover:bg-[#0f245c]"
                  }`}
                >
                  {m.onDuty ? "End Shift" : "Start Shift"}
                </button>
              </div>

              {user && ["owner", "manager"].includes(user.role) && m.userId !== user.id && m.role !== "owner" && (
                <button
                  type="button"
                  disabled={busyActionId === `call-${m.userId}`}
                  onClick={() => handleCallStaff(m.userId, m.fullName)}
                  className={`w-full py-1.5 px-3 rounded-lg text-[11px] font-extrabold flex items-center justify-center gap-1.5 border transition cursor-pointer disabled:opacity-60 ${
                    calledMemberId === m.userId
                      ? "bg-emerald-600 text-white border-emerald-700"
                      : "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-600 hover:text-white hover:border-rose-600"
                  }`}
                >
                  <BellRing className="w-3.5 h-3.5" />
                  {busyActionId === `call-${m.userId}`
                    ? "Sending Alert Alarm..."
                    : calledMemberId === m.userId
                    ? `✓ Alarm Sent to ${m.fullName}`
                    : `Call ${m.fullName} (Alert Alarm)`}
                </button>
              )}
            </Card>
          );
        })}

        {filteredMembers.length === 0 && (
          <Card className="p-8 text-center text-xs text-slate-500 md:col-span-2 xl:col-span-3">
            No team members match the selected filters.
          </Card>
        )}
      </div>

      {/* Work Queue Panel */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-bold text-slate-900 text-sm">
            Work Queue ({filteredQueue.length}
            {roleFilter !== "ALL" ? ` in ${roleFilter}` : ""})
          </h2>
        </div>
        {filteredQueue.length === 0 ? (
          <div className="text-xs text-slate-400">No jobs waiting in queue.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredQueue.map((q) => (
              <div key={q.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-bold text-slate-800">
                    {q.metadata?.title || q.jobType}
                  </span>
                  <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase text-[10px] font-bold">
                    {q.targetRole}
                  </span>
                  <span
                    className={`ml-2 px-1.5 py-0.5 rounded uppercase text-[10px] font-bold ${
                      q.priority === "emergency"
                        ? "bg-red-100 text-red-800"
                        : q.priority === "priority" || q.priority === "high"
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {q.priority}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-slate-500 font-mono">
                    Age: {formatElapsed(q.createdAt, nowMs)} · {q.status}
                  </div>
                  <button
                    type="button"
                    disabled={busyActionId === `resolve-${q.id}`}
                    onClick={() => handleResolveQueueJob(q.id)}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold cursor-pointer disabled:opacity-50"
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
            <h3 className="font-bold text-slate-900">
              Reassign Job: {reassignJob.title || reassignJob.jobType}
            </h3>
            {actionError && <div className="text-xs text-red-600 font-semibold">{actionError}</div>}
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">New Assignee</label>
              <select
                value={targetUserId}
                onChange={(e) => setTargetUserId(e.target.value)}
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              >
                <option value="">Select staff member...</option>
                {members
                  .filter((m) => m.userId !== reassignJob.userId)
                  .map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.fullName} ({m.role} · {m.onDuty ? m.status : "OFF_DUTY"} · Load{" "}
                      {m.currentLoad}/{m.capacity})
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">Reason (Required)</label>
              <input
                type="text"
                value={reassignReason}
                onChange={(e) => setReassignReason(e.target.value)}
                placeholder="e.g. Balancing load / Staff busy with guest"
                className="w-full border border-slate-300 rounded-lg px-3 py-2 text-sm"
              />
              <div className="flex flex-wrap gap-1">
                {QUICK_REASSIGN_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReassignReason(r)}
                    className="text-[10px] px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="sm" onClick={closeReassignModal}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleConfirmReassign}
                disabled={busyActionId === "reassign"}
              >
                Reassign
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Routing Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-[#14307a] text-base">⚙️ Team Routing &amp; Capacity Rules</h3>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="text-slate-400 hover:text-slate-700 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {settingsError && (
              <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2">
                {settingsError}
              </div>
            )}

            {routingSettings ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Housekeeping Dispatch Mode
                    </label>
                    <select
                      value={routingSettings.housekeepingDispatchMode}
                      onChange={(e) =>
                        setRoutingSettings({
                          ...routingSettings,
                          housekeepingDispatchMode: e.target.value as any
                        })
                      }
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5"
                    >
                      <option value="ring_both">Ring All Available Together</option>
                      <option value="one_at_a_time">One at a Time (Staggered)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Busy Staff Behavior
                    </label>
                    <select
                      value={routingSettings.busyStaffBehavior}
                      onChange={(e) =>
                        setRoutingSettings({
                          ...routingSettings,
                          busyStaffBehavior: e.target.value as any
                        })
                      }
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5"
                    >
                      <option value="queue">Queue Until Free</option>
                      <option value="fallback">Fallback to Next Role</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Stagger Delay for Busier Staff (seconds)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={300}
                    value={routingSettings.staggerFewerJobsSec}
                    onChange={(e) =>
                      setRoutingSettings({
                        ...routingSettings,
                        staggerFewerJobsSec: Number(e.target.value)
                      })
                    }
                    className="w-32 border border-slate-300 rounded-lg px-2.5 py-1.5"
                  />
                </div>

                <div className="border-t border-slate-200 pt-3">
                  <div className="font-bold text-slate-700 mb-2">Role Max Concurrent Capacity</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {Object.entries(routingSettings.capacities || {}).map(([role, cap]) => (
                      <div key={role} className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                        <span className="uppercase font-semibold text-slate-700">{role}</span>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={cap}
                          onChange={(e) =>
                            setRoutingSettings({
                              ...routingSettings,
                              capacities: {
                                ...routingSettings.capacities,
                                [role]: Math.max(1, Number(e.target.value) || 1)
                              }
                            })
                          }
                          className="w-14 border border-slate-300 rounded px-1.5 py-0.5 text-right bg-white"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              !settingsError && <div className="text-xs text-slate-500 py-4">Loading routing rules...</div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button variant="secondary" size="sm" onClick={() => setSettingsOpen(false)}>
                Close
              </Button>
              <Button size="sm" onClick={saveSettings} disabled={settingsSaving || !routingSettings}>
                {settingsSaving ? "Saving..." : "Save Rules"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
