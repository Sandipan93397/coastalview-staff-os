import React, { useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import {
  Users,
  Tablet,
  Plus,
  CheckCircle2,
  AlertCircle,
  Smartphone
} from "lucide-react";

interface UserItem {
  id: string;
  username: string;
  email: string;
  mobile: string | null;
  fullName: string;
  role: string;
  isActive: boolean;
  mustChangePassword: boolean;
  hasPin: boolean;
  activeSessionsCount: number;
  lastLoginAt: string | null;
  createdAt: string;
}

interface DeviceItem {
  id: string;
  name: string;
  registeredBy: string;
  allowedRoles: string[];
  isRevoked: boolean;
  lastSeenAt: string;
  createdAt: string;
}

interface PushDeviceItem {
  id: string;
  userId: string;
  role: string;
  platform: string;
  deviceName: string;
  appVersion: string;
  status: "online" | "idle" | "offline";
  batteryLevel?: number;
  isCharging?: boolean;
  alarmVolume?: number;
  createdAt: string;
  lastHeartbeatAt: string;
}

export const StaffManagementPage: React.FC = () => {
  const { user } = useAuth();

  const [activeTab, setActiveTab] = useState<"users" | "devices">("users");
  const [usersList, setUsersList] = useState<UserItem[]>([]);
  const [devicesList, setDevicesList] = useState<DeviceItem[]>([]);
  const [pushDevicesList, setPushDevicesList] = useState<PushDeviceItem[]>([]);
  const [feedbackMsg, setFeedbackMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Modals
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [resetPassUser, setResetPassUser] = useState<UserItem | null>(null);
  const [setPinUser, setSetPinUser] = useState<UserItem | null>(null);
  const [registerDeviceOpen, setRegisterDeviceOpen] = useState(false);
  const [newDeviceKey, setNewDeviceKey] = useState<string | null>(null);

  // Create User form state
  const [newUsername, setNewUsername] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newMobile, setNewMobile] = useState("");
  const [newFullName, setNewFullName] = useState("");
  const [newRole, setNewRole] = useState("reception");
  const [newPassword, setNewPassword] = useState("");
  const [newPin, setNewPin] = useState("");
  const [forcePasswordChange, setForcePasswordChange] = useState(true);

  // Reset Password form state
  const [resetPasswordVal, setResetPasswordVal] = useState("");

  // Set PIN form state
  const [pinVal, setPinVal] = useState("");

  // Device registration state
  const [deviceName, setDeviceName] = useState("");
  const [deviceRoles, setDeviceRoles] = useState<string[]>(["cook"]);

  const loadData = async () => {
    try {
      const [uRes, dRes, pRes] = await Promise.all([
        fetch("/api/v1/users"),
        fetch("/api/v1/auth/devices"),
        fetch("/api/v1/devices/push")
      ]);

      if (uRes.ok) {
        const uData = await uRes.json();
        setUsersList(uData.users || []);
      }
      if (dRes.ok) {
        const dData = await dRes.json();
        setDevicesList(dData.devices || []);
      }
      if (pRes.ok) {
        const pData = await pRes.json();
        setPushDevicesList(pData.devices || []);
      }
    } catch {
      setErrorMsg("Failed to load user and device data.");
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const showFeedback = (msg: string) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(""), 4000);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    try {
      const res = await fetch("/api/v1/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: newUsername,
          email: newEmail,
          mobile: newMobile,
          fullName: newFullName,
          role: newRole,
          password: newPassword,
          pin: newPin || undefined,
          forcePasswordChange
        })
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to create user");
        return;
      }

      setCreateUserOpen(false);
      setNewUsername("");
      setNewEmail("");
      setNewMobile("");
      setNewFullName("");
      setNewPassword("");
      setNewPin("");
      showFeedback(`Staff account created for ${data.user.fullName}!`);
      loadData();
    } catch {
      setErrorMsg("Network error creating user.");
    }
  };

  const handleToggleStatus = async (targetUser: UserItem) => {
    try {
      const res = await fetch(`/api/v1/users/${targetUser.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !targetUser.isActive })
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to update status");
        return;
      }
      showFeedback(data.message);
      loadData();
    } catch {
      setErrorMsg("Network error updating status.");
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPassUser) return;

    try {
      const res = await fetch(`/api/v1/users/${resetPassUser.id}/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: resetPasswordVal })
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to reset password");
        return;
      }
      setResetPassUser(null);
      setResetPasswordVal("");
      showFeedback("Password reset successfully! Active sessions terminated.");
      loadData();
    } catch {
      setErrorMsg("Network error resetting password.");
    }
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setPinUser) return;

    try {
      const res = await fetch(`/api/v1/users/${setPinUser.id}/pin`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: pinVal })
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to set PIN");
        return;
      }
      setSetPinUser(null);
      setPinVal("");
      showFeedback("Staff PIN set successfully!");
      loadData();
    } catch {
      setErrorMsg("Network error setting PIN.");
    }
  };

  const handleRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    try {
      const res = await fetch("/api/v1/auth/devices/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: deviceName, allowedRoles: deviceRoles })
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to register device");
        return;
      }
      setNewDeviceKey(data.deviceToken);
      setDeviceName("");
      loadData();
    } catch {
      setErrorMsg("Network error registering device.");
    }
  };

  const handleRevokeDevice = async (deviceId: string) => {
    try {
      const res = await fetch(`/api/v1/auth/devices/${deviceId}`, {
        method: "DELETE"
      });
      if (res.ok) {
        showFeedback("Device revoked successfully.");
        loadData();
      }
    } catch {
      setErrorMsg("Network error revoking device.");
    }
  };

  const handleRevokePushDevice = async (deviceId: string) => {
    try {
      const res = await fetch(`/api/v1/devices/push/${deviceId}`, {
        method: "DELETE"
      });
      if (res.ok) {
        showFeedback("Staff phone push registration revoked.");
        loadData();
      } else {
        setErrorMsg("Failed to unregister staff device.");
      }
    } catch {
      setErrorMsg("Network error revoking staff phone.");
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#14307a]">Staff Accounts & Registered Devices</h1>
          <p className="text-xs text-[#6b7468]">
            Manage individual staff credentials, roles, device PINs, and shared tablet security.
          </p>
        </div>

        <div className="flex gap-2">
          {activeTab === "users" ? (
            <Button variant="navy" size="sm" onClick={() => setCreateUserOpen(true)} className="flex items-center gap-1.5">
              <Plus size={14} /> Add Staff Account
            </Button>
          ) : (
            <Button variant="navy" size="sm" onClick={() => { setRegisterDeviceOpen(true); setNewDeviceKey(null); }} className="flex items-center gap-1.5">
              <Plus size={14} /> Register Shared Device
            </Button>
          )}
        </div>
      </div>

      {/* Messages */}
      {feedbackMsg && (
        <div className="bg-emerald-50 text-emerald-700 p-3 rounded-lg border border-emerald-200 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 size={16} />
          <span>{feedbackMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="bg-red-50 text-red-700 p-3 rounded-lg border border-red-200 text-xs font-semibold flex items-center gap-2">
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-2 border-b border-[#e1d8c6] text-xs font-semibold">
        <button
          onClick={() => setActiveTab("users")}
          className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-all cursor-pointer ${
            activeTab === "users"
              ? "border-[#14307a] text-[#14307a]"
              : "border-transparent text-[#6b7468] hover:text-[#1b2a22]"
          }`}
        >
          <Users size={16} />
          <span>Staff Accounts ({usersList.length})</span>
        </button>
        <button
          onClick={() => setActiveTab("devices")}
          className={`flex items-center gap-2 px-4 py-2.5 border-b-2 transition-all cursor-pointer ${
            activeTab === "devices"
              ? "border-[#14307a] text-[#14307a]"
              : "border-transparent text-[#6b7468] hover:text-[#1b2a22]"
          }`}
        >
          <Tablet size={16} />
          <span>Registered Shared Devices ({devicesList.filter(d => !d.isRevoked).length})</span>
        </button>
      </div>

      {/* Tab 1: Staff Accounts */}
      {activeTab === "users" && (
        <Card className="p-0 overflow-hidden border-[#e1d8c6]">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#f3ece0] text-[#14307a] font-bold border-b border-[#e1d8c6]">
                <tr>
                  <th className="p-3">Staff Member</th>
                  <th className="p-3">Username / Mobile</th>
                  <th className="p-3">Role</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Active Sessions</th>
                  <th className="p-3">Last Login (IST)</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e1d8c6]/50">
                {usersList.map((u) => (
                  <tr key={u.id} className="hover:bg-[#f3ece0]/30 transition-colors">
                    <td className="p-3">
                      <div className="font-bold text-[#14307a]">{u.fullName}</div>
                      <div className="text-[10px] text-[#6b7468]">{u.email}</div>
                    </td>
                    <td className="p-3 font-mono">
                      <div>{u.username}</div>
                      {u.mobile && <div className="text-[10px] text-[#6b7468]">{u.mobile}</div>}
                    </td>
                    <td className="p-3">
                      <span className="capitalize font-semibold bg-[#14307a]/10 text-[#14307a] px-2 py-0.5 rounded-full text-[10px]">
                        {u.role}
                      </span>
                    </td>
                    <td className="p-3">
                      {u.isActive ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-full text-[10px]">
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-red-700 font-semibold bg-red-50 px-2 py-0.5 rounded-full text-[10px]">
                          Disabled
                        </span>
                      )}
                      {u.mustChangePassword && (
                        <span className="block mt-1 text-[9px] text-amber-700 font-medium">Must Change Pass</span>
                      )}
                    </td>
                    <td className="p-3 font-semibold">
                      {u.activeSessionsCount > 0 ? (
                        <span className="text-emerald-700">{u.activeSessionsCount} active</span>
                      ) : (
                        <span className="text-gray-400">Offline</span>
                      )}
                    </td>
                    <td className="p-3 text-[#6b7468]">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString("en-IN") : "Never"}
                    </td>
                    <td className="p-3 text-right space-x-1 whitespace-nowrap">
                      {["waiter", "cook", "housekeeping"].includes(u.role) && (
                        <Button
                          variant="muted"
                          size="sm"
                          onClick={() => { setSetPinUser(u); setPinVal(""); }}
                          title="Set or update device PIN"
                        >
                          PIN
                        </Button>
                      )}
                      <Button
                        variant="muted"
                        size="sm"
                        onClick={() => { setResetPassUser(u); setResetPasswordVal(""); }}
                        title="Reset staff password"
                      >
                        Reset Pass
                      </Button>
                      {u.id !== user?.id && (
                        <Button
                          variant={u.isActive ? "destructive" : "navy"}
                          size="sm"
                          onClick={() => handleToggleStatus(u)}
                          title={u.isActive ? "Deactivate account (ends sessions immediately)" : "Activate account"}
                        >
                          {u.isActive ? "Disable" : "Enable"}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Tab 2: Registered Shared Devices */}
      {activeTab === "devices" && (
        <>
          <Card className="p-0 overflow-hidden border-[#e1d8c6]">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#f3ece0] text-[#14307a] font-bold border-b border-[#e1d8c6]">
                <tr>
                  <th className="p-3">Device Name</th>
                  <th className="p-3">Allowed Roles for PIN Login</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Registered At</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e1d8c6]/50">
                {devicesList.map((d) => (
                  <tr key={d.id} className="hover:bg-[#f3ece0]/30 transition-colors">
                    <td className="p-3 font-bold text-[#14307a] flex items-center gap-2">
                      <Smartphone size={16} className="text-[#6b7468]" />
                      <span>{d.name}</span>
                    </td>
                    <td className="p-3 space-x-1">
                      {d.allowedRoles.map((r) => (
                        <span key={r} className="bg-gray-100 text-gray-800 text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize">
                          {r}
                        </span>
                      ))}
                    </td>
                    <td className="p-3">
                      {!d.isRevoked ? (
                        <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-semibold text-[10px]">
                          Authorized
                        </span>
                      ) : (
                        <span className="text-red-700 bg-red-50 px-2 py-0.5 rounded-full font-semibold text-[10px]">
                          Revoked
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-[#6b7468]">
                      {new Date(d.createdAt).toLocaleDateString("en-IN")}
                    </td>
                    <td className="p-3 text-right">
                      {!d.isRevoked && (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => handleRevokeDevice(d.id)}
                        >
                          Revoke Device
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
                {devicesList.length === 0 && (
                  <tr>
                    <td colSpan={5} className="p-6 text-center text-[#6b7468]">
                      No shared devices registered yet. Click "Register Shared Device" to pair a kitchen tablet or waiter terminal.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        {/* Section 2: Registered Staff Mobile Phones (FCM Alarm Devices) */}
        <div className="mt-8 space-y-3">
          <div>
            <h2 className="text-lg font-bold text-[#14307a]">Registered Staff Mobile Phones</h2>
            <p className="text-xs text-[#6b7468]">
              Android phones receiving high-priority full-screen wake-up alarms and order pushes.
            </p>
          </div>

          <Card className="p-0 overflow-hidden border-[#e1d8c6]">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#f3ece0] text-[#14307a] font-bold border-b border-[#e1d8c6]">
                  <tr>
                    <th className="p-3">Device Name & Model</th>
                    <th className="p-3">Live Status</th>
                    <th className="p-3">Staff Role</th>
                    <th className="p-3">Battery / Volume</th>
                    <th className="p-3">Platform</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e1d8c6]/50">
                  {pushDevicesList.map((pd) => (
                    <tr key={pd.id} className="hover:bg-[#f3ece0]/30 transition-colors">
                      <td className="p-3 font-bold text-[#14307a] flex items-center gap-2">
                        <Smartphone size={16} className="text-[#1f7a4d]" />
                        <span>{pd.deviceName || "Staff Android Phone"}</span>
                      </td>
                      <td className="p-3">
                        {pd.status === "online" ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse"></span>
                            Online
                          </span>
                        ) : pd.status === "idle" ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-600"></span>
                            Idle (Background)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-600">
                            <span className="w-1.5 h-1.5 rounded-full bg-gray-400"></span>
                            Offline
                          </span>
                        )}
                      </td>
                      <td className="p-3">
                        <span className="bg-emerald-50 text-emerald-800 text-[10px] font-semibold px-2 py-0.5 rounded-full capitalize">
                          {pd.role}
                        </span>
                      </td>
                      <td className="p-3 text-[#6b7468]">
                        <span className="font-medium">
                          {pd.batteryLevel !== undefined ? `🔋 ${pd.batteryLevel}%` : "—"}
                        </span>
                        {pd.alarmVolume !== undefined && (
                          <span className="ml-2 text-[10px]">
                            {pd.alarmVolume === 0 ? "🔇 Muted" : `🔊 ${pd.alarmVolume}%`}
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-[#6b7468]">
                        Android {pd.appVersion ? `v${pd.appVersion}` : "v1.0.0"}
                      </td>
                      <td className="p-3 text-right">
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => handleRevokePushDevice(pd.id)}
                        >
                          Revoke Push Access
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {pushDevicesList.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[#6b7468]">
                        No staff Android phones registered yet. Phones register automatically upon installing the app and granting notification permissions.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </>
      )}

      {/* Modal: Create Staff Account */}
      <Dialog
        isOpen={createUserOpen}
        onClose={() => setCreateUserOpen(false)}
        title="Create New Staff Account"
        maxWidth="md"
      >
        <form onSubmit={handleCreateUser} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold mb-1">Full Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Rahul Sen"
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Username (unique)</label>
              <input
                type="text"
                required
                placeholder="e.g. rahul.sen"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Email Address</label>
              <input
                type="email"
                required
                placeholder="e.g. rahul@coastalview.local"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Mobile Number</label>
              <input
                type="tel"
                placeholder="e.g. 9830012345"
                value={newMobile}
                onChange={(e) => setNewMobile(e.target.value)}
                className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Assigned Role</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value)}
                className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden bg-white"
              >
                <option value="reception">Reception (Front Desk)</option>
                <option value="waiter">Waiter (POS & Orders)</option>
                <option value="cook">Cook (Kitchen KDS)</option>
                <option value="housekeeping">Housekeeping</option>
                <option value="manager">Manager</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Temporary Password</label>
              <input
                type="password"
                required
                placeholder="Min 10 chars, mixed case, numbers"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden"
              />
            </div>
          </div>

          {["waiter", "cook", "housekeeping"].includes(newRole) && (
            <div>
              <label className="block font-semibold mb-1">Optional 4-6 Digit Device PIN</label>
              <input
                type="password"
                maxLength={6}
                placeholder="e.g. 1234"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden"
              />
            </div>
          )}

          <div className="flex items-center gap-2 pt-2">
            <input
              type="checkbox"
              id="forceChange"
              checked={forcePasswordChange}
              onChange={(e) => setForcePasswordChange(e.target.checked)}
            />
            <label htmlFor="forceChange" className="font-medium cursor-pointer">
              Force password change on first login
            </label>
          </div>

          <div className="pt-3 flex justify-end gap-2 border-t border-[#e1d8c6]">
            <Button variant="muted" type="button" onClick={() => setCreateUserOpen(false)}>
              Cancel
            </Button>
            <Button variant="navy" type="submit">
              Create Staff Account
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal: Reset Password */}
      <Dialog
        isOpen={Boolean(resetPassUser)}
        onClose={() => setResetPassUser(null)}
        title={`Reset Password for ${resetPassUser?.fullName}`}
        maxWidth="sm"
      >
        <form onSubmit={handleResetPassword} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">New Temporary Password</label>
            <input
              type="password"
              required
              placeholder="Min 10 chars, upper, lower, number, symbol"
              value={resetPasswordVal}
              onChange={(e) => setResetPasswordVal(e.target.value)}
              className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden"
            />
            <p className="text-[11px] text-[#6b7468] mt-1">
              User will be forced to change password on their next login. All current sessions will be terminated immediately.
            </p>
          </div>

          <div className="pt-2 flex justify-end gap-2 border-t border-[#e1d8c6]">
            <Button variant="muted" type="button" onClick={() => setResetPassUser(null)}>
              Cancel
            </Button>
            <Button variant="navy" type="submit">
              Reset Password & Invalidate Sessions
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal: Set PIN */}
      <Dialog
        isOpen={Boolean(setPinUser)}
        onClose={() => setSetPinUser(null)}
        title={`Configure Device PIN for ${setPinUser?.fullName}`}
        maxWidth="sm"
      >
        <form onSubmit={handleSetPin} className="space-y-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">4-6 Digit Security PIN</label>
            <input
              type="password"
              required
              maxLength={6}
              placeholder="••••"
              value={pinVal}
              onChange={(e) => setPinVal(e.target.value)}
              className="w-full px-3 py-2 text-center text-lg font-mono tracking-widest border border-[#e1d8c6] rounded-lg focus:outline-hidden"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2 border-t border-[#e1d8c6]">
            <Button variant="muted" type="button" onClick={() => setSetPinUser(null)}>
              Cancel
            </Button>
            <Button variant="navy" type="submit">
              Save PIN
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal: Register Device */}
      <Dialog
        isOpen={registerDeviceOpen}
        onClose={() => setRegisterDeviceOpen(false)}
        title="Register Shared Tablet / Terminal"
        maxWidth="sm"
      >
        {newDeviceKey ? (
          <div className="space-y-3 text-xs">
            <div className="bg-emerald-50 text-emerald-800 p-3 rounded-lg border border-emerald-200">
              <div className="font-bold flex items-center gap-1.5 mb-1">
                <CheckCircle2 size={16} /> Device Registered Successfully!
              </div>
              <p className="text-[11px]">
                Copy this Device Token and paste it into the tablet's login screen once. This key will never be shown again:
              </p>
              <div className="mt-2 p-2 bg-white rounded border border-emerald-300 font-mono text-[11px] select-all break-all">
                {newDeviceKey}
              </div>
            </div>

            <Button
              variant="navy"
              className="w-full"
              onClick={() => { setRegisterDeviceOpen(false); setNewDeviceKey(null); }}
            >
              Done
            </Button>
          </div>
        ) : (
          <form onSubmit={handleRegisterDevice} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">Device Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Kitchen Tablet 1, Waiter Terminal A"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden"
              />
            </div>

            <div>
              <label className="block font-semibold mb-1">Allowed Roles on this Device</label>
              <div className="space-y-1.5 pt-1">
                {[
                  { id: "cook", label: "Cook (Kitchen Display)" },
                  { id: "waiter", label: "Waiter (Restaurant POS)" },
                  { id: "housekeeping", label: "Housekeeping" }
                ].map((item) => (
                  <label key={item.id} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deviceRoles.includes(item.id)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setDeviceRoles([...deviceRoles, item.id]);
                        } else {
                          setDeviceRoles(deviceRoles.filter(r => r !== item.id));
                        }
                      }}
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="pt-2 flex justify-end gap-2 border-t border-[#e1d8c6]">
              <Button variant="muted" type="button" onClick={() => setRegisterDeviceOpen(false)}>
                Cancel
              </Button>
              <Button variant="navy" type="submit" disabled={deviceRoles.length === 0}>
                Register & Generate Token
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
};
