import React, { useEffect, useState } from "react";
import { AuthUser } from "@coastal-view/shared";
import { useAuth } from "../../context/AuthContext";
import { Card } from "../ui/Card";
import { Button } from "../ui/Button";
import { AlertCircle, CheckCircle2, Copy, Download, KeyRound, LogOut, ShieldCheck } from "lucide-react";

interface Setup2faState {
  qrDataUrl: string;
  manualKey: string;
}

export const OnboardingGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, login, logout } = useAuth();

  // Step 1: Change Temporary Password
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwError, setPwError] = useState("");
  const [pwLoading, setPwLoading] = useState(false);

  // Step 2: 2FA Enrollment (Owner & Manager)
  const [setupData, setSetupData] = useState<Setup2faState | null>(null);
  const [setupLoading, setSetupLoading] = useState(false);
  const [totpCode, setTotpCode] = useState("");
  const [twoFaError, setTwoFaError] = useState("");
  const [twoFaVerifying, setTwoFaVerifying] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [pendingUserAfter2fa, setPendingUserAfter2fa] = useState<AuthUser | null>(null);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  const needsPasswordChange = Boolean(user?.mustChangePassword);
  const needs2FA = Boolean(
    user &&
      !needsPasswordChange &&
      (user.role === "owner" || user.role === "manager") &&
      (user.mustEnroll2FA || !user.totpEnabled)
  );

  useEffect(() => {
    if (!needs2FA || setupData || recoveryCodes) return;
    let cancelled = false;
    setSetupLoading(true);
    setTwoFaError("");
    fetch("/api/v1/auth/2fa/setup", { method: "POST" })
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to initialize 2FA setup");
        if (!cancelled) {
          setSetupData({ qrDataUrl: data.qrDataUrl, manualKey: data.manualKey });
        }
      })
      .catch(err => {
        if (!cancelled) setTwoFaError(err.message || "Could not start 2FA enrollment");
      })
      .finally(() => {
        if (!cancelled) setSetupLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [needs2FA, setupData, recoveryCodes]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError("");

    if (newPassword !== confirmPassword) {
      setPwError("New passwords do not match.");
      return;
    }

    setPwLoading(true);
    try {
      const res = await fetch("/api/v1/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      const data = await res.json();
      if (!res.ok) {
        setPwError(data.error || "Failed to update password.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      if (data.user) {
        login(data.user);
      }
    } catch {
      setPwError("Network error while updating password.");
    } finally {
      setPwLoading(false);
    }
  };

  const handleVerify2faSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaError("");
    setTwoFaVerifying(true);
    try {
      const res = await fetch("/api/v1/auth/2fa/verify-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: totpCode.trim() })
      });
      const data = await res.json();
      if (!res.ok) {
        setTwoFaError(data.error || "Verification failed.");
        return;
      }
      setRecoveryCodes(data.recoveryCodes || []);
      setPendingUserAfter2fa(data.user || null);
      setTotpCode("");
    } catch {
      setTwoFaError("Network error verifying authenticator code.");
    } finally {
      setTwoFaVerifying(false);
    }
  };

  const handleCopyManualKey = () => {
    if (!setupData?.manualKey) return;
    navigator.clipboard?.writeText(setupData.manualKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  const handleCopyRecoveryCodes = () => {
    if (!recoveryCodes) return;
    navigator.clipboard?.writeText(recoveryCodes.join("\n"));
    setCopiedCodes(true);
    setTimeout(() => setCopiedCodes(false), 2000);
  };

  const handleDownloadRecoveryCodes = () => {
    if (!recoveryCodes || !user) return;
    const text = [
      "Hotel Coastal View — One-Time 2FA Recovery Codes",
      `Account: ${user.fullName} (@${user.username || user.email})`,
      `Generated: ${new Date().toLocaleString()}`,
      "",
      "Keep these codes offline in a safe place. Each code works ONCE.",
      "",
      ...recoveryCodes.map((c, idx) => `${String(idx + 1).padStart(2, "0")}. ${c}`)
    ].join("\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `coastal-view-recovery-codes-${user.username || "account"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCompleteOnboarding = () => {
    if (pendingUserAfter2fa) {
      login(pendingUserAfter2fa);
    }
    setRecoveryCodes(null);
    setPendingUserAfter2fa(null);
    setSetupData(null);
  };

  if (!user) return <>{children}</>;

  // Priority 0: Show one-time recovery codes before releasing user into app
  if (recoveryCodes) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3ece0]">
        <Card className="w-full max-w-lg p-6 sm:p-8 shadow-xl border-[#e1d8c6] bg-white rounded-2xl space-y-4">
          <div className="flex items-center gap-3 text-[#14307a]">
            <ShieldCheck size={28} className="text-emerald-600 shrink-0" />
            <div>
              <h1 className="text-lg font-bold">2FA Enabled — Save Your Recovery Codes</h1>
              <p className="text-xs text-[#6b7468]">
                These 10 one-time backup codes are shown <b>only once</b>. Print, download, or copy them safely before continuing.
              </p>
            </div>
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900">
            If you lose access to your authenticator app, these single-use recovery codes are the only way to sign in or complete Owner Recovery.
          </div>

          <div className="grid grid-cols-2 gap-2 bg-[#f3ece0]/70 p-4 rounded-xl border border-[#e1d8c6] font-mono text-sm font-bold text-[#14307a]">
            {recoveryCodes.map((code, i) => (
              <div key={i} className="bg-white px-2.5 py-1.5 rounded border border-[#e1d8c6]/70 text-center">
                {code}
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            <Button variant="muted" size="sm" type="button" onClick={handleCopyRecoveryCodes} className="flex-1 flex items-center justify-center gap-1.5">
              <Copy size={14} />
              <span>{copiedCodes ? "Copied!" : "Copy All"}</span>
            </Button>
            <Button variant="muted" size="sm" type="button" onClick={handleDownloadRecoveryCodes} className="flex-1 flex items-center justify-center gap-1.5">
              <Download size={14} />
              <span>Download .txt</span>
            </Button>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#1b2a22] font-medium pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={savedConfirmed}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
            />
            <span>I have stored my recovery codes securely and understand they will not be shown again.</span>
          </label>

          <Button
            variant="navy"
            type="button"
            disabled={!savedConfirmed}
            onClick={handleCompleteOnboarding}
            className="w-full min-h-[44px] font-semibold"
          >
            Continue to Coastal View OS
          </Button>
        </Card>
      </div>
    );
  }

  // Priority 1: Forced Change Password screen
  if (needsPasswordChange) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3ece0]">
        <Card className="w-full max-w-md p-6 sm:p-8 shadow-xl border-[#e1d8c6] bg-white rounded-2xl">
          <div className="flex items-start justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-full bg-[#14307a]/10 text-[#14307a] flex items-center justify-center">
                <KeyRound size={20} />
              </div>
              <div>
                <h1 className="text-lg font-bold text-[#14307a]">Set Your Permanent Password</h1>
                <p className="text-xs text-[#6b7468]">
                  Signed in as <b>{user.fullName}</b> (@{user.username || user.email})
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => logout()}
              className="text-xs text-[#6b7468] hover:text-red-700 flex items-center gap-1 cursor-pointer"
              title="Sign Out"
            >
              <LogOut size={14} /> Sign Out
            </button>
          </div>

          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 mb-4 space-y-1">
            <div className="font-bold">Password Change Required</div>
            <p>
              You cannot access any other screen until you replace your temporary password.
              {user.role === "owner" || user.role === "manager" ? " You will also set up Two-Factor Authentication next." : ""}
            </p>
          </div>

          {pwError && (
            <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs font-semibold mb-4 border border-red-200 flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" />
              <span>{pwError}</span>
            </div>
          )}

          <form onSubmit={handlePasswordChange} className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-[#1b2a22] mb-1">Temporary / Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter your temporary password"
                className="w-full px-3 py-2 text-sm border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#1b2a22] mb-1">New Password</label>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 10 characters"
                className="w-full px-3 py-2 text-sm border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#1b2a22] mb-1">Confirm New Password</label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full px-3 py-2 text-sm border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
              />
            </div>

            <div className="bg-[#f3ece0]/60 p-2.5 rounded-lg text-[11px] text-[#6b7468] space-y-0.5">
              <div>• At least 10 characters with uppercase, lowercase, number, and symbol</div>
              <div>• Must NOT contain your name, username, &quot;coastal&quot;, &quot;hotel&quot;, or common words</div>
              <div>• Must be different from your current or previous password</div>
            </div>

            <Button variant="navy" type="submit" disabled={pwLoading} className="w-full min-h-[44px] text-sm font-semibold">
              {pwLoading ? "Updating..." : "Save Permanent Password"}
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  // Priority 2: Mandatory 2FA TOTP Enrollment for Owner / Manager
  if (needs2FA) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3ece0]">
        <Card className="w-full max-w-md p-6 sm:p-8 shadow-xl border-[#e1d8c6] bg-white rounded-2xl space-y-4">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <ShieldCheck size={20} />
              </div>
              <div>
                <h1 className="text-lg font-bold text-[#14307a]">Enroll Two-Factor Authentication</h1>
                <p className="text-xs text-[#6b7468]">
                  Required for <b>{user.role.toUpperCase()}</b> accounts ({user.fullName})
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => logout()}
              className="text-xs text-[#6b7468] hover:text-red-700 flex items-center gap-1 cursor-pointer"
            >
              <LogOut size={14} /> Sign Out
            </button>
          </div>

          {twoFaError && (
            <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs font-semibold border border-red-200 flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0" />
              <span>{twoFaError}</span>
            </div>
          )}

          {setupLoading || !setupData ? (
            <div className="text-xs text-center text-[#6b7468] py-8">Generating your authenticator key...</div>
          ) : (
            <form onSubmit={handleVerify2faSetup} className="space-y-4 text-xs">
              <p className="text-[#1b2a22]">
                Scan this QR code in Google Authenticator, Microsoft Authenticator, or Authy — or enter the manual key below.
              </p>

              <div className="flex justify-center bg-[#f3ece0]/50 p-4 rounded-xl border border-[#e1d8c6]">
                <img src={setupData.qrDataUrl} alt="2FA Authenticator QR Code" className="w-44 h-44 rounded-lg bg-white p-1" />
              </div>

              <div className="bg-[#f3ece0]/70 border border-[#e1d8c6] rounded-lg p-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] uppercase tracking-wider text-[#6b7468] font-semibold">Manual Setup Key</div>
                  <code className="text-xs font-mono font-bold text-[#14307a] break-all">{setupData.manualKey}</code>
                </div>
                <button
                  type="button"
                  onClick={handleCopyManualKey}
                  className="px-2.5 py-1.5 rounded bg-white border border-[#e1d8c6] text-[#14307a] font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copiedKey ? <CheckCircle2 size={13} className="text-emerald-600" /> : <Copy size={13} />}
                  <span>{copiedKey ? "Copied" : "Copy"}</span>
                </button>
              </div>

              <div>
                <label className="block font-semibold text-[#1b2a22] mb-1">6-Digit Code from Authenticator App</label>
                <input
                  type="text"
                  required
                  maxLength={6}
                  inputMode="numeric"
                  pattern="\d{6}"
                  placeholder="000000"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ""))}
                  className="w-full px-3 py-2.5 text-center text-xl font-mono tracking-widest border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
                />
              </div>

              <Button variant="navy" type="submit" disabled={twoFaVerifying || totpCode.length !== 6} className="w-full min-h-[44px] text-sm font-semibold">
                {twoFaVerifying ? "Verifying..." : "Verify & Activate 2FA"}
              </Button>
            </form>
          )}
        </Card>
      </div>
    );
  }

  return <>{children}</>;
};
