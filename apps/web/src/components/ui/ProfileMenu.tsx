import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { KeyRound, LogOut, ShieldCheck, Users, ChevronDown, CheckCircle2, AlertCircle, RefreshCw } from "lucide-react";
import { Dialog } from "./Dialog";
import { Button } from "./Button";

export const ProfileMenu: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [menuOpen, setMenuOpen] = useState(false);
  const [changePasswordOpen, setChangePasswordOpen] = useState(false);

  // Change Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changeMsg, setChangeMsg] = useState("");
  const [changeErr, setChangeErr] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);

  if (!user) return null;

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout();
    navigate("/login");
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangeErr("");
    setChangeMsg("");

    if (newPassword !== confirmPassword) {
      setChangeErr("New passwords do not match.");
      return;
    }

    try {
      setSavingPassword(true);
      const res = await fetch("/api/v1/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword })
      });

      const data = await res.json();
      if (!res.ok) {
        setChangeErr(data.error || "Failed to update password.");
        return;
      }

      setChangeMsg("Password changed successfully!");
      setTimeout(() => {
        setChangePasswordOpen(false);
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        setChangeMsg("");
      }, 1200);
    } catch {
      setChangeErr("Network error while updating password.");
    } finally {
      setSavingPassword(false);
    }
  };

  const isManagement = user.role === "owner" || user.role === "manager";

  return (
    <div className="relative">
      <button
        onClick={() => setMenuOpen(!menuOpen)}
        className="flex items-center gap-2 bg-[#f3ece0] hover:bg-[#eae1d0] border border-[#e1d8c6] px-2.5 py-1.5 rounded-md text-xs font-semibold text-[#1b2a22] transition-colors cursor-pointer min-h-[36px]"
      >
        <div className="w-5 h-5 rounded-full bg-[#14307a] text-white flex items-center justify-center text-[10px] font-bold">
          {user.fullName ? user.fullName[0].toUpperCase() : "U"}
        </div>
        <div className="text-left hidden md:block">
          <div className="leading-tight text-[#14307a] font-bold">{user.fullName || "Staff"}</div>
          <div className="text-[10px] text-[#6b7468] capitalize font-medium">{user.role}</div>
        </div>
        <ChevronDown size={14} className="text-[#6b7468]" />
      </button>

      {menuOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
          <div className="absolute right-0 mt-1.5 w-60 bg-white border border-[#e1d8c6] rounded-xl shadow-lg z-50 py-1.5 text-xs">
            {/* Header / Identity */}
            <div className="px-3.5 py-2.5 border-b border-[#e1d8c6]/60">
              <div className="font-bold text-[#14307a] text-sm">{user.fullName}</div>
              <div className="text-[#6b7468] text-[11px] truncate">{user.email}</div>
              <div className="mt-1.5 inline-flex items-center gap-1 bg-[#14307a]/10 text-[#14307a] px-2 py-0.5 rounded-full text-[10px] font-bold capitalize">
                <ShieldCheck size={12} /> {user.role}
              </div>
            </div>

            {/* Links */}
            <div className="py-1">
              {isManagement && (
                <Link
                  to="/settings/users"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2.5 px-3.5 py-2 text-[#1b2a22] hover:bg-[#f3ece0] transition-colors"
                >
                  <Users size={14} className="text-[#14307a]" />
                  <span>Staff & Device Management</span>
                </Link>
              )}

              <button
                onClick={() => {
                  setMenuOpen(false);
                  setChangePasswordOpen(true);
                }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[#1b2a22] hover:bg-[#f3ece0] transition-colors text-left"
              >
                <KeyRound size={14} className="text-[#14307a]" />
                <span>Change Password</span>
              </button>

              <button
                onClick={() => {
                  setMenuOpen(false);
                  const native = (window as any).CoastalStaffNative;
                  if (native?.checkForAppUpdate) {
                    native.checkForAppUpdate();
                  } else {
                    window.location.href = "/download/staff.apk";
                  }
                }}
                className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-[#1b2a22] hover:bg-[#f3ece0] transition-colors text-left"
              >
                <span className="flex items-center gap-2.5">
                  <RefreshCw size={14} className="text-[#14307a]" />
                  <span>Check for App Update</span>
                </span>
                {(window as any).CoastalStaffNative?.getAppVersionName && (
                  <span className="text-[10px] font-semibold text-[#6b7468]">
                    v{(window as any).CoastalStaffNative.getAppVersionName()}
                  </span>
                )}
              </button>
            </div>

            {/* Logout */}
            <div className="border-t border-[#e1d8c6]/60 pt-1">
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-2.5 px-3.5 py-2 text-red-600 hover:bg-red-50 transition-colors text-left font-semibold"
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Change Password Modal */}
      <Dialog
        isOpen={changePasswordOpen}
        onClose={() => setChangePasswordOpen(false)}
        title="Change Your Password"
        maxWidth="sm"
      >
        <form onSubmit={handleChangePassword} className="space-y-3.5 text-xs">
          {changeErr && (
            <div className="bg-red-50 text-red-700 p-2.5 rounded-lg border border-red-200 flex items-center gap-2">
              <AlertCircle size={14} />
              <span>{changeErr}</span>
            </div>
          )}

          {changeMsg && (
            <div className="bg-emerald-50 text-emerald-700 p-2.5 rounded-lg border border-emerald-200 flex items-center gap-2">
              <CheckCircle2 size={14} />
              <span>{changeMsg}</span>
            </div>
          )}

          <div>
            <label className="block font-semibold text-[#1b2a22] mb-1">Current Password</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
            />
          </div>

          <div>
            <label className="block font-semibold text-[#1b2a22] mb-1">New Strong Password</label>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min 10 chars, uppercase, lowercase, number, symbol"
              className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
            />
          </div>

          <div>
            <label className="block font-semibold text-[#1b2a22] mb-1">Confirm New Password</label>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
            />
          </div>

          <div className="pt-2 flex justify-end gap-2">
            <Button variant="muted" type="button" onClick={() => setChangePasswordOpen(false)}>
              Cancel
            </Button>
            <Button variant="navy" type="submit" disabled={savingPassword}>
              {savingPassword ? "Updating..." : "Update Password"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
};
