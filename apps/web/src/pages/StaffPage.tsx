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
  X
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
  const [activeTab, setActiveTab] = useState<"roster" | "attendance" | "devices">("roster");
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [devices, setDevices] = useState<DeviceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  // Filters
  const [attendanceDate, setAttendanceDate] = useState("");
  const [attendanceStaffId, setAttendanceStaffId] = useState("");

  // Add Staff Modal
  const [addModalOpen, setAddModalOpen] = useState(false);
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

      const [rRes, aRes, dRes] = await Promise.all([
        fetch("/api/v1/staff/roster"),
        fetch(`/api/v1/staff/attendance?${attParams.toString()}`),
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
    return {
      totalStaff: staff.filter(s => s.isActive).length,
      onDuty: staff.filter(s => s.onDuty).length,
      todayPunches: attendance.filter(a => a.date === new Date().toISOString().slice(0, 10)).length,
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

  const handleRoleChange = async (member: StaffMember, roleId: string) => {
    try {
      const res = await fetch(`/api/v1/users/${member.id}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roleId })
      });
      const data = await res.json();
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
    try {
      const res = await fetch("/api/v1/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: newName.trim(),
          email: newEmail.trim(),
          mobile: newMobile.trim() || undefined,
          roleId: newRoleId,
          password: newPassword,
          pin: newPin.trim() || undefined
        })
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner("err", data.error || "Failed to create staff account.");
      } else {
        showBanner("ok", `Staff account created for ${newName}.`);
        setAddModalOpen(false);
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
                        </div>
                        <div className="text-[11px] text-neutral-500 mt-0.5">
                          In: {new Date(rec.punch_in_at).toLocaleString()}
                          {rec.punch_out_at
                            ? ` • Out: ${new Date(rec.punch_out_at).toLocaleString()}`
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
