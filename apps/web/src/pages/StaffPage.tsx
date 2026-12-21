import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Users,
  UserPlus,
  Clock,
  Smartphone,
  ShieldCheck,
  KeyRound,
  RefreshCw,
  Trash2,
  CheckCircle2,
  XCircle,
  X,
  BarChart3,
  Download
} from "lucide-react";

interface StaffMember {
  id: string;
  fullName: string;
  email: string;
  mobile: string | null;
  role: string;
  roleId: string;
  isActive: boolean;
  hasPin: boolean;
  onDuty: boolean;
  shiftStart: string | null;
  shiftEnd: string | null;
  deviceCount: number;
}

interface RoleItem {
  id: string;
  name: string;
}

interface AttendanceRecord {
  id: string;
  staff_id: string;
  staff_name: string;
  role: string;
  date: string;
  punch_in_at: string;
  punch_out_at: string | null;
  duration_minutes: number | null;
  source: string;
}

interface WorkloadRecord {
  staffId: string;
  fullName: string;
  role: string;
  onDuty: boolean;
  punchCount: number;
  totalDutyMinutes: number;
  completedWork: number;
  inProgressWork: number;
  rejectedOrMissed: number;
  ringingCount?: number;
  acceptedCount?: number;
  takenByOtherCount?: number;
  rejectedCount?: number;
  timedOutCount?: number;
  avgAcceptTimeSec?: number | null;
  ordersTaken?: number;
  ordersDelivered?: number;
  ordersApproved?: number;
  kotsPrepared?: number;
  totalOrderRevenuePaise?: number;
  workSummary: string;
  rank: number;
  activityStatus: "top" | "active" | "idle";
}

interface StaffOrderRecord {
  id: string;
  orderNumber: string;
  createdAt: string;
  location: string;
  itemsSummary: string;
  totalPaise: number;
  status: string;
  source: string;
  takenByUserId: string | null;
  takenByName: string;
  takenByRole: string;
  approvedBy: string | null;
  assignedWaiterId: string | null;
  assignedWaiterName: string | null;
  cookId: string | null;
  cookName: string | null;
}

interface DeviceItem {
  id: string;
  userId: string;
  userName: string;
  role: string;
  platform: string;
  deviceName?: string;
  appVersion?: string;
  status: string;
  approved: boolean;
  batteryLevel?: number;
  isCharging?: boolean;
  lastHeartbeatAt?: string;
}

function formatDuration(mins: number | null): string {
  if (mins === null || mins === undefined) return "Active Shift";
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function StaffPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<"roster" | "attendance" | "workload" | "devices">("roster");
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [workload, setWorkload] = useState<WorkloadRecord[]>([]);
  const [orderRecords, setOrderRecords] = useState<StaffOrderRecord[]>([]);
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Filters
  const istNowIso = () => new Date(Date.now() + 330 * 60 * 1000).toISOString();
  const [attendanceDate, setAttendanceDate] = useState("");
  const [attendanceStaffId, setAttendanceStaffId] = useState("");
  const [workloadPeriod, setWorkloadPeriod] = useState<"day" | "month" | "all">("day");
  const [workloadDate, setWorkloadDate] = useState(() => istNowIso().slice(0, 10));
  const [workloadMonth, setWorkloadMonth] = useState(() => istNowIso().slice(0, 7));
  const [workloadStaffId, setWorkloadStaffId] = useState("");

  // Add Staff Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newMobile, setNewMobile] = useState("");
  const [newRoleId, setNewRoleId] = useState("");
  const [newPassword, setNewPassword] = useState("Staff@123456");
  const [newPin, setNewPin] = useState("");

  // PIN Modal
  const [pinModalStaff, setPinModalStaff] = useState<StaffMember | null>(null);
  const [pinInput, setPinInput] = useState("");

  const showBanner = (type: "ok" | "err", text: string) => {
    setBanner({ type, text });
    setTimeout(() => setBanner(null), 5000);
  };

  const fetchAll = async () => {
    setLoading(true);
    try {
      const attParams = new URLSearchParams();
      if (attendanceDate) attParams.set("date", attendanceDate);
      if (attendanceStaffId) attParams.set("staffId", attendanceStaffId);

      const wlParams = new URLSearchParams();
      if (workloadPeriod === "day" && workloadDate) wlParams.set("date", workloadDate);
      if (workloadPeriod === "month" && workloadMonth) wlParams.set("month", workloadMonth);
      if (workloadStaffId) wlParams.set("staffId", workloadStaffId);

      const [rRes, aRes, wRes, dRes] = await Promise.all([
        fetch("/api/v1/staff/roster"),
        fetch(`/api/v1/staff/attendance?${attParams.toString()}`),
        fetch(`/api/v1/staff/workload?${wlParams.toString()}`),
        fetch("/api/v1/devices")
      ]);

      if (rRes.ok) {
        const rData = await rRes.json();
        setStaff(rData.staff || []);
        setRoles(rData.roles || []);
        if (!newRoleId && rData.roles?.length > 0) {
          const def = rData.roles.find((x: RoleItem) => x.name === "reception") || rData.roles[0];
          setNewRoleId(def.id);
        }
      }
      if (aRes.ok) {
        const aData = await aRes.json();
        setAttendance(aData.attendance || []);
      }
      if (wRes.ok) {
        const wData = await wRes.json();
        setWorkload(wData.workload || []);
        setOrderRecords(wData.orderRecords || []);
      }
      if (dRes.ok) {
        const dData = await dRes.json();
        setDevices(dData.devices || []);
      }
    } catch {
      showBanner("err", "Failed to load staff data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, [attendanceDate, attendanceStaffId]);

  const kpis = useMemo(() => {
    const todayIst = istNowIso().slice(0, 10);
    return {
      totalStaff: staff.filter(s => s.isActive).length,
      onDuty: staff.filter(s => s.onDuty).length,
      todayPunches: attendance.filter(a => a.date === todayIst).length,
      devices: devices.length
    };
  }, [staff, attendance, devices]);

  const handleToggleShift = async (member: StaffMember) => {
    try {
      const res = await fetch(`/api/v1/staff/${member.id}/shift/toggle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onDuty: !member.onDuty })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to toggle shift.");
      } else {
        showBanner("ok", `${member.fullName} is now ${data.shift.on_duty ? "ON DUTY" : "OFF DUTY"}.`);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error toggling shift.");
    }
  };

  const handleRoleChange = async (member: StaffMember, roleIdOrName: string) => {
    const matchedRole = roles.find(r => r.id === roleIdOrName || r.name === roleIdOrName);
    const roleName = matchedRole?.name || roleIdOrName;
    try {
      const res = await fetch(`/api/v1/users/${member.id}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: roleName })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBanner("err", data.error || "Could not update role.");
      } else {
        showBanner("ok", `Updated role for ${member.fullName}.`);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error updating role.");
    }
  };

  const handleToggleAccountStatus = async (member: StaffMember) => {
    try {
      const res = await fetch(`/api/v1/users/${member.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !member.isActive })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Could not update account status.");
      } else {
        showBanner("ok", `${member.fullName} account ${!member.isActive ? "enabled" : "disabled"}.`);
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error updating status.");
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const matchedRole = roles.find(r => r.id === newRoleId || r.name === newRoleId);
    const roleName = matchedRole?.name || newRoleId;
    const derivedUsername =
      newUsername.trim().toLowerCase() ||
      newEmail.trim().split("@")[0]?.toLowerCase().replace(/[^a-z0-9._-]/g, "") ||
      newName.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, ".").replace(/^\.|\.$/g, "");
    try {
      const res = await fetch("/api/v1/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: derivedUsername,
          fullName: newName.trim(),
          email: newEmail.trim() || undefined,
          mobile: newMobile.trim() || undefined,
          role: roleName,
          password: newPassword,
          pin: newPin.trim() || undefined
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBanner("err", data.error || "Failed to create staff account.");
      } else {
        showBanner("ok", `Staff account created for ${newName}.`);
        setAddModalOpen(false);
        setNewUsername("");
        setNewName("");
        setNewEmail("");
        setNewMobile("");
        setNewPin("");
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error creating staff.");
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinModalStaff) return;
    try {
      const res = await fetch(`/api/v1/users/${pinModalStaff.id}/pin`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pinInput.trim() })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to update PIN.");
      } else {
        showBanner("ok", `Updated PIN for ${pinModalStaff.fullName}.`);
        setPinModalStaff(null);
        setPinInput("");
        fetchAll();
      }
    } catch {
      showBanner("err", "Network error updating PIN.");
    }
  };

  const handleToggleDeviceApprove = async (dev: DeviceItem) => {
    try {
      const res = await fetch(`/api/v1/devices/${dev.id}/approve`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ approved: !dev.approved })
      });
      if (res.ok) {
        showBanner("ok", `Device ${dev.deviceName || dev.id} ${!dev.approved ? "approved" : "revoked"}.`);
        fetchAll();
      } else {
        const d = await res.json();
        showBanner("err", d.error || "Failed to update device.");
      }
    } catch {
      showBanner("err", "Network error updating device.");
    }
  };

  const handleUnbindDevice = async (dev: DeviceItem) => {
    try {
      const res = await fetch(`/api/v1/devices/${dev.id}`, { method: "DELETE" });
      if (res.ok) {
        showBanner("ok", `Device ${dev.deviceName || dev.id} unbound.`);
        fetchAll();
      } else {
        showBanner("err", "Failed to unbind device.");
      }
    } catch {
      showBanner("err", "Network error unbinding device.");
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f9fa] pb-12 font-sans text-neutral-800">
      {/* Header */}
      <div className="bg-[#14307a] text-white px-4 py-4 shadow-md">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/dashboard")}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20 transition-all"
              title="Back to Dashboard"
            >
              <ArrowLeft size={18} />
            </button>
            <div>
              <h1 className="text-lg md:text-2xl font-bold flex items-center gap-2">
                <Users size={22} className="text-[#4f8fe0]" />
                Staff, Shifts &amp; Devices
              </h1>
              <p className="text-xs text-white/75">
                Accounts, roles, live on-duty switches, attendance &amp; hardware devices
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setAddModalOpen(true)}
              className="px-3.5 py-2 bg-[#4f8fe0] hover:bg-[#3d7bc9] text-white text-xs font-bold rounded-lg shadow-xs flex items-center gap-1.5"
            >
              <UserPlus size={15} />
              Add Staff
            </button>
            <button
              onClick={fetchAll}
              className="p-2 rounded-lg bg-white/10 hover:bg-white/20"
              title="Refresh"
            >
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>
      </div>

      {/* Banner */}
      {banner && (
        <div
          className={`px-4 py-2.5 text-xs font-semibold border-b ${
            banner.type === "ok"
              ? "bg-emerald-50 border-emerald-300 text-emerald-800"
              : "bg-rose-50 border-rose-300 text-rose-800"
          }`}
        >
          <div className="max-w-6xl mx-auto flex items-center justify-between">
            <span>{banner.text}</span>
            <button onClick={() => setBanner(null)} className="underline ml-4">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="max-w-6xl mx-auto px-4 mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Active Accounts</div>
          <div className="text-xl font-bold text-[#14307a] mt-0.5">{kpis.totalStaff}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">On Duty Now</div>
          <div className="text-xl font-bold text-emerald-700 mt-0.5">{kpis.onDuty}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Punches Today</div>
          <div className="text-xl font-bold text-neutral-800 mt-0.5">{kpis.todayPunches}</div>
        </div>
        <div className="bg-white rounded-xl border border-neutral-200 p-3 shadow-xs">
          <div className="text-[11px] text-neutral-500 font-semibold uppercase">Bound Devices</div>
          <div className="text-xl font-bold text-[#4f8fe0] mt-0.5">{kpis.devices}</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="max-w-6xl mx-auto px-4 mt-4">
        <div className="flex overflow-x-auto border-b border-neutral-200 bg-white rounded-t-xl px-2">
          {[
            { id: "roster", label: "Accounts & Shifts", icon: Users },
            { id: "attendance", label: "Attendance Log", icon: Clock },
            { id: "workload", label: "Work & Activity", icon: BarChart3 },
            { id: "devices", label: "Registered Devices", icon: Smartphone }
          ].map(tab => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-4 py-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 whitespace-nowrap transition-all ${
                  active
                    ? "border-[#14307a] text-[#14307a] bg-blue-50/40"
                    : "border-transparent text-neutral-500 hover:text-neutral-800"
                }`}
              >
                <Icon size={15} />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="bg-white rounded-b-xl border border-t-0 border-neutral-200 p-4 shadow-xs">
          {/* TAB 1: ACCOUNTS & SHIFTS */}
          {activeTab === "roster" && (
            <div className="space-y-3">
              {staff.map(member => (
                <div
                  key={member.id}
                  className={`border rounded-xl p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    member.isActive ? "bg-white border-neutral-200" : "bg-neutral-50 border-neutral-200 opacity-70"
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-neutral-900">{member.fullName}</span>
                      <span className="px-2 py-0.5 rounded bg-blue-100 text-[#14307a] text-[10px] font-bold uppercase">
                        {member.role}
                      </span>
                      {member.hasPin && (
                        <span className="px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-600 text-[10px] font-semibold">
                          PIN Set
                        </span>
                      )}
                      {!member.isActive && (
                        <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-bold uppercase">
                          Disabled
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-neutral-500">
                      {member.email} {member.mobile ? `• ${member.mobile}` : ""} • {member.deviceCount} device(s)
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Live On-Duty Switch */}
                    <button
                      onClick={() => handleToggleShift(member)}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 transition-all ${
                        member.onDuty
                          ? "bg-emerald-600 text-white shadow-2xs"
                          : "bg-neutral-200 text-neutral-700 hover:bg-neutral-300"
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          member.onDuty ? "bg-white animate-pulse" : "bg-neutral-500"
                        }`}
                      />
                      {member.onDuty ? "ON DUTY" : "OFF DUTY"}
                    </button>

                    {/* Role Selector */}
                    <select
                      value={member.roleId}
                      onChange={e => handleRoleChange(member, e.target.value)}
                      className="px-2 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                    >
                      {roles.map(r => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>

                    {/* Set PIN */}
                    <button
                      onClick={() => {
                        setPinModalStaff(member);
                        setPinInput("");
                      }}
                      className="px-2.5 py-1.5 text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 rounded-lg flex items-center gap-1"
                    >
                      <KeyRound size={12} />
                      PIN
                    </button>

                    {/* Enable / Disable */}
                    <button
                      onClick={() => handleToggleAccountStatus(member)}
                      className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border ${
                        member.isActive
                          ? "border-rose-300 text-rose-700 hover:bg-rose-50"
                          : "border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                      }`}
                    >
                      {member.isActive ? "Disable" : "Enable"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 2: ATTENDANCE LOG */}
          {activeTab === "attendance" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="date"
                  value={attendanceDate}
                  onChange={e => setAttendanceDate(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                />
                <select
                  value={attendanceStaffId}
                  onChange={e => setAttendanceStaffId(e.target.value)}
                  className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white"
                >
                  <option value="">All Staff Members</option>
                  {staff.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.role})
                    </option>
                  ))}
                </select>
                {(attendanceDate || attendanceStaffId) && (
                  <button
                    onClick={() => {
                      setAttendanceDate("");
                      setAttendanceStaffId("");
                    }}
                    className="text-xs text-[#14307a] underline font-semibold"
                  >
                    Clear Filters
                  </button>
                )}
                {attendance.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const csvRows = [
                        ["Staff", "Role", "Date", "On Duty (In)", "Off Duty (Out)", "Duration (min)", "Source"].join(","),
                        ...attendance.map(r =>
                          [
                            `"${r.staff_name}"`,
                            r.role,
                            r.date,
                            `"${new Date(r.punch_in_at).toLocaleString()}"`,
                            r.punch_out_at ? `"${new Date(r.punch_out_at).toLocaleString()}"` : `"Active"`,
                            r.duration_minutes ?? "",
                            r.source
                          ].join(",")
                        )
                      ];
                      const blob = new Blob([csvRows.join("\n")], { type: "text/csv" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `staff-attendance-${attendanceDate || "all"}.csv`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="ml-auto px-3 py-1.5 text-xs font-semibold rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 flex items-center gap-1.5"
                  >
                    <Download size={14} /> Export CSV
                  </button>
                )}
              </div>

              {attendance.length === 0 ? (
                <div className="py-10 text-center text-xs text-neutral-400">
                  No attendance punches recorded yet. Toggle a staff member&rsquo;s On-Duty switch to log a shift.
                </div>
              ) : (
                <div className="divide-y divide-neutral-200 border border-neutral-200 rounded-xl overflow-hidden">
                  {attendance.map(rec => (
                    <div
                      key={rec.id}
                      className="p-3 bg-white flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-bold text-neutral-900">
                          {rec.staff_name}{" "}
                          <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-600 ml-1">
                            {rec.role}
                          </span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-50 text-[#14307a] ml-1">
                            {rec.source === "manager" ? "By Manager" : "Self"}
                          </span>
                        </div>
                        <div className="text-[11px] text-neutral-500 mt-0.5">
                          On Duty: {new Date(rec.punch_in_at).toLocaleString()}
                          {rec.punch_out_at
                            ? ` • Off Duty: ${new Date(rec.punch_out_at).toLocaleString()}`
                            : " • Currently On Shift"}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                            rec.punch_out_at
                              ? "bg-neutral-100 text-neutral-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {formatDuration(rec.duration_minutes)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2b: WORK & ACTIVITY (Who does more work vs who does not + Daily/Monthly Order Records) */}
          {activeTab === "workload" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl border border-neutral-200 bg-neutral-50 text-xs">
                <div className="inline-flex rounded-lg border border-neutral-300 bg-white overflow-hidden">
                  {(["day", "month", "all"] as const).map(mode => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setWorkloadPeriod(mode)}
                      className={`px-3 py-1.5 font-semibold capitalize cursor-pointer ${
                        workloadPeriod === mode ? "bg-[#14307a] text-white" : "text-neutral-700 hover:bg-neutral-100"
                      }`}
                    >
                      {mode === "all" ? "All Time" : mode === "day" ? "By Day" : "By Month"}
                    </button>
                  ))}
                </div>
                {workloadPeriod === "day" && (
                  <input
                    type="date"
                    value={workloadDate}
                    onChange={e => setWorkloadDate(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white"
                  />
                )}
                {workloadPeriod === "month" && (
                  <input
                    type="month"
                    value={workloadMonth}
                    onChange={e => setWorkloadMonth(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white"
                  />
                )}
                <select
                  value={workloadStaffId}
                  onChange={e => setWorkloadStaffId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white"
                >
                  <option value="">All Staff Members</option>
                  {staff.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.role})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={fetchAll}
                  className="px-3 py-1.5 rounded-lg bg-[#14307a] text-white font-semibold cursor-pointer hover:bg-[#1e3d8f]"
                >
                  Apply
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/60">
                  <div className="text-[11px] font-bold uppercase text-emerald-800">Most Active Staff</div>
                  <div className="text-base font-extrabold text-neutral-900 mt-1">
                    {workload.find(w => w.completedWork > 0)?.fullName || "No completed work yet"}
                  </div>
                  <div className="text-xs text-emerald-700 mt-0.5">
                    {workload.find(w => w.completedWork > 0)?.workSummary || "0 tasks"}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-rose-200 bg-rose-50/60">
                  <div className="text-[11px] font-bold uppercase text-rose-800">Idle / No Work Recorded</div>
                  <div className="text-base font-extrabold text-neutral-900 mt-1">
                    {workload.filter(w => w.activityStatus === "idle").length} staff
                  </div>
                  <div className="text-xs text-rose-700 mt-0.5 truncate">
                    {workload.filter(w => w.activityStatus === "idle").map(w => w.fullName).join(", ") || "All staff active"}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl border border-neutral-200 bg-neutral-50">
                  <div className="text-[11px] font-bold uppercase text-neutral-600">Total Completed Work</div>
                  <div className="text-base font-extrabold text-[#14307a] mt-1">
                    {workload.reduce((s, w) => s + w.completedWork, 0)} tasks/orders
                  </div>
                  <div className="text-xs text-neutral-500 mt-0.5">Ranked highest to lowest</div>
                </div>
              </div>

              <div className="overflow-x-auto border border-neutral-200 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-neutral-50 border-b border-neutral-200 text-neutral-500 uppercase text-[11px]">
                      <th className="p-3">#</th>
                      <th className="p-3">Staff Member</th>
                      <th className="p-3">Role</th>
                      <th className="p-3">Duty Time</th>
                      <th className="p-3">Completed Work</th>
                      <th className="p-3">In Progress</th>
                      <th className="p-3">Accepted / Avg</th>
                      <th className="p-3">Taken by Other</th>
                      <th className="p-3">Rejected / Timed Out</th>
                      <th className="p-3">Activity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 bg-white">
                    {workload.map(w => {
                      const maxW = Math.max(1, workload[0]?.completedWork || 1);
                      const pct = Math.round((w.completedWork / maxW) * 100);
                      return (
                        <tr key={w.staffId} className="hover:bg-neutral-50">
                          <td className="p-3 font-bold text-neutral-500">#{w.rank}</td>
                          <td className="p-3">
                            <div className="font-bold text-neutral-900">{w.fullName}</div>
                            <div className="text-[11px] text-neutral-500">{w.workSummary}</div>
                          </td>
                          <td className="p-3 uppercase text-[11px] font-semibold text-neutral-600">{w.role}</td>
                          <td className="p-3 tabular-nums">
                            {formatDuration(w.totalDutyMinutes)}
                            <span className="text-[10px] text-neutral-400 ml-1">({w.punchCount} shifts)</span>
                          </td>
                          <td className="p-3 min-w-[140px]">
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-neutral-900 tabular-nums w-6">{w.completedWork}</span>
                              <div className="flex-1 h-2 rounded-full bg-neutral-100 overflow-hidden">
                                <div className="h-full bg-[#14307a]" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          </td>
                          <td className="p-3 tabular-nums font-semibold">{w.inProgressWork}</td>
                          <td className="p-3 tabular-nums font-semibold text-emerald-700">
                            {w.acceptedCount ?? 0}
                            {w.avgAcceptTimeSec !== null && w.avgAcceptTimeSec !== undefined ? (
                              <span className="text-[10px] text-neutral-500 ml-1">({w.avgAcceptTimeSec}s)</span>
                            ) : null}
                          </td>
                          <td className="p-3 tabular-nums font-semibold text-slate-600">
                            {w.takenByOtherCount ?? 0}
                          </td>
                          <td className="p-3 tabular-nums font-semibold text-rose-600">
                            {w.rejectedCount ?? 0} / {w.timedOutCount ?? 0}
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                w.activityStatus === "top"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : w.activityStatus === "active"
                                    ? "bg-blue-100 text-blue-800"
                                    : "bg-rose-100 text-rose-800"
                              }`}
                            >
                              {w.activityStatus === "top"
                                ? "Top Performer"
                                : w.activityStatus === "active"
                                  ? "Active"
                                  : "Idle / No Work"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="border border-neutral-200 rounded-xl overflow-hidden">
                <div className="px-3.5 py-2.5 bg-neutral-50 border-b border-neutral-200 flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-extrabold text-[#14307a] uppercase tracking-wide">
                      Orders Taken &amp; Handled by Staff ({orderRecords.length})
                    </h3>
                    <p className="text-[11px] text-neutral-500">
                      {workloadPeriod === "day"
                        ? `Showing orders for ${workloadDate}`
                        : workloadPeriod === "month"
                          ? `Showing orders for ${workloadMonth}`
                          : "Showing all recorded orders"}
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-white border-b border-neutral-200 text-neutral-500 uppercase text-[11px]">
                        <th className="p-2.5">Order #</th>
                        <th className="p-2.5">Date &amp; Time</th>
                        <th className="p-2.5">Room / Table</th>
                        <th className="p-2.5">Items</th>
                        <th className="p-2.5">Amount</th>
                        <th className="p-2.5">Taken By</th>
                        <th className="p-2.5">Waiter</th>
                        <th className="p-2.5">Cook</th>
                        <th className="p-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 bg-white">
                      {orderRecords.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="p-6 text-center text-neutral-400">
                            No orders recorded for this {workloadPeriod === "day" ? "day" : workloadPeriod === "month" ? "month" : "period"}.
                          </td>
                        </tr>
                      ) : (
                        orderRecords.map(ord => (
                          <tr key={ord.id} className="hover:bg-neutral-50">
                            <td className="p-2.5 font-mono font-bold text-[#14307a]">{ord.orderNumber}</td>
                            <td className="p-2.5 text-neutral-600 whitespace-nowrap">
                              {new Date(ord.createdAt).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}
                            </td>
                            <td className="p-2.5 font-semibold">{ord.location}</td>
                            <td className="p-2.5 max-w-[220px] truncate" title={ord.itemsSummary}>{ord.itemsSummary}</td>
                            <td className="p-2.5 font-bold tabular-nums">₹{(ord.totalPaise / 100).toFixed(2)}</td>
                            <td className="p-2.5 font-semibold text-neutral-900">
                              {ord.takenByName}
                              {ord.takenByRole ? (
                                <span className="ml-1 text-[10px] uppercase text-neutral-400">({ord.takenByRole})</span>
                              ) : null}
                            </td>
                            <td className="p-2.5 text-neutral-700">{ord.assignedWaiterName || "—"}</td>
                            <td className="p-2.5 text-neutral-700">{ord.cookName || "—"}</td>
                            <td className="p-2.5">
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-neutral-100 text-neutral-700">
                                {ord.status}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: REGISTERED DEVICES */}
          {activeTab === "devices" && (
            <div className="space-y-3">
              {devices.length === 0 ? (
                <div className="py-10 text-center text-xs text-neutral-400">
                  No staff hardware devices registered yet.
                </div>
              ) : (
                devices.map(dev => (
                  <div
                    key={dev.id}
                    className="border border-neutral-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-neutral-900">
                          {dev.deviceName || `${dev.platform} Device`}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-neutral-100 text-neutral-600 text-[10px] font-bold uppercase">
                          {dev.platform}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 ${
                            dev.approved ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"
                          }`}
                        >
                          {dev.approved ? <CheckCircle2 size={11} /> : <XCircle size={11} />}
                          {dev.approved ? "Approved" : "Revoked"}
                        </span>
                      </div>
                      <div className="text-xs text-neutral-500">
                        User: <b>{dev.userName}</b> ({dev.role})
                        {dev.batteryLevel !== undefined ? ` • Battery ${dev.batteryLevel}%` : ""}
                        {dev.lastHeartbeatAt
                          ? ` • Last seen ${new Date(dev.lastHeartbeatAt).toLocaleString()}`
                          : ""}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => handleToggleDeviceApprove(dev)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border flex items-center gap-1 ${
                          dev.approved
                            ? "border-amber-300 text-amber-800 hover:bg-amber-50"
                            : "border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                        }`}
                      >
                        <ShieldCheck size={13} />
                        {dev.approved ? "Revoke" : "Approve"}
                      </button>
                      <button
                        onClick={() => handleUnbindDevice(dev)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center gap-1"
                      >
                        <Trash2 size={13} />
                        Unbind
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Add Staff Modal */}
      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
              <b className="text-sm">Create Staff Account</b>
              <button onClick={() => setAddModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateStaff} className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Full Name *</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={e => setNewName(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Username</label>
                  <input
                    type="text"
                    value={newUsername}
                    onChange={e => setNewUsername(e.target.value)}
                    placeholder="auto from email/name"
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Email *</label>
                  <input
                    type="email"
                    value={newEmail}
                    onChange={e => setNewEmail(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Mobile</label>
                  <input
                    type="tel"
                    value={newMobile}
                    onChange={e => setNewMobile(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Role *</label>
                  <select
                    value={newRoleId}
                    onChange={e => setNewRoleId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                    required
                  >
                    {roles.map(r => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Quick PIN (4-6 digits)</label>
                  <input
                    type="text"
                    value={newPin}
                    onChange={e => setNewPin(e.target.value)}
                    placeholder="e.g. 1234"
                    className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Initial Password *</label>
                <input
                  type="text"
                  value={newPassword}
                  onChange={e => setNewPassword(e.target.value)}
                  className="w-full px-2.5 py-1.5 border border-neutral-300 rounded"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="px-3 py-1.5 border border-neutral-300 rounded font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#14307a] text-white rounded font-semibold"
                >
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Set PIN Modal */}
      {pinModalStaff && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/50 backdrop-blur-xs">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-xs overflow-hidden">
            <div className="bg-[#14307a] text-white px-4 py-3 flex items-center justify-between">
              <b className="text-sm">Set PIN: {pinModalStaff.fullName}</b>
              <button onClick={() => setPinModalStaff(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSavePin} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">New 4-6 Digit PIN *</label>
                <input
                  type="password"
                  value={pinInput}
                  onChange={e => setPinInput(e.target.value)}
                  placeholder="e.g. 4321"
                  className="w-full px-2.5 py-2 border border-neutral-300 rounded font-mono"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPinModalStaff(null)}
                  className="px-3 py-1.5 border border-neutral-300 rounded font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-[#14307a] text-white rounded font-semibold"
                >
                  Save PIN
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
