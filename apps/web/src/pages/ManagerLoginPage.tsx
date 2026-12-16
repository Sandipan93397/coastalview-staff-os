import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { AlertCircle, CheckCircle2, KeyRound, Lock, ShieldCheck, User } from "lucide-react";
import { getWebDeviceId } from "../utils/deviceId";

export const ManagerLoginPage: React.FC = () => {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  React.useEffect(() => {
    if (user) {
      if (user.role === "owner" || user.role === "manager" || user.role === "reception") {
        navigate("/");
      }
    }
  }, [user, navigate]);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Owner Recovery Process modal state
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recIdentifier, setRecIdentifier] = useState("anirban");
  const [recCode1, setRecCode1] = useState("");
  const [recReset2fa, setRecReset2fa] = useState(false);
  const [recCode2, setRecCode2] = useState("");
  const [recTotp, setRecTotp] = useState("");
  const [recNewPassword, setRecNewPassword] = useState("");
  const [recError, setRecError] = useState("");
  const [recSuccess, setRecSuccess] = useState("");
  const [recLoading, setRecLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-device-id": getWebDeviceId() },
        body: JSON.stringify({
          identifier,
          password,
          portal: "manager",
          deviceId: getWebDeviceId()
        })
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Login failed");
        return;
      }

      if (data.require2FA && data.twoFactorToken) {
        setTwoFactorToken(data.twoFactorToken);
        setTwoFactorCode("");
        return;
      }

      if (data.success && data.user) {
        login(data.user);
        navigate(data.redirectUrl || "/");
      }
    } catch {
      setError("Network or server connection failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerify2FA = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!twoFactorToken) return;
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/v1/auth/2fa/verify-login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-device-id": getWebDeviceId() },
        body: JSON.stringify({
          twoFactorToken,
          code: twoFactorCode.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Invalid authenticator or recovery code.");
        return;
      }
      if (data.success && data.user) {
        login(data.user);
        navigate(data.redirectUrl || "/");
      }
    } catch {
      setError("Network or server connection failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleOwnerRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecError("");
    setRecSuccess("");
    setRecLoading(true);
    try {
      const res = await fetch("/api/v1/auth/owner-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: recIdentifier,
          recoveryCode: recCode1,
          reset2FA: recReset2fa,
          secondRecoveryCode: recReset2fa ? recCode2 : undefined,
          totpCode: !recReset2fa && recTotp ? recTotp : undefined,
          newPassword: recNewPassword
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setRecError(data.error || "Owner recovery failed.");
        return;
      }
      setRecSuccess(data.message || "Owner account recovered. Sign in with your new password.");
      setRecCode1("");
      setRecCode2("");
      setRecTotp("");
      setRecNewPassword("");
    } catch {
      setRecError("Network error completing owner recovery.");
    } finally {
      setRecLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3ece0]">
      <Card className="w-full max-w-md p-6 sm:p-8 shadow-xl border-[#e1d8c6] bg-white rounded-2xl">
        <div className="text-center mb-6">
          <img src="/logo.png" alt="Coastal View Logo" className="w-20 h-20 mx-auto rounded-full object-cover shadow-md border-2 border-[#14307a]/20 mb-2" />
          <h1 className="text-2xl font-bold text-[#14307a]">Coastal View</h1>
          <div className="mt-1.5 inline-block bg-[#14307a] text-white px-3 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider">
            Command Center · Management Login
          </div>
          <p className="text-xs text-[#6b7468] mt-2">
            Restricted strictly to Property Owner and Manager
          </p>
        </div>

        {error && (
          <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs font-semibold mb-4 border border-red-200 flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {twoFactorToken ? (
          <form onSubmit={handleVerify2FA} className="space-y-4">
            <div className="bg-[#f3ece0]/70 border border-[#e1d8c6] rounded-xl p-3 text-xs text-[#14307a] flex items-center gap-2">
              <ShieldCheck size={18} className="shrink-0 text-emerald-700" />
              <span>Enter the 6-digit code from your authenticator app or a one-time recovery code.</span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1b2a22] mb-1">
                2FA Code or One-Time Recovery Code
              </label>
              <input
                type="text"
                required
                autoFocus
                placeholder="123456 or ABCD-EFGH"
                value={twoFactorCode}
                onChange={(e) => setTwoFactorCode(e.target.value)}
                className="w-full px-3 py-2.5 text-center text-base font-mono tracking-wider bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
              />
            </div>

            <Button variant="navy" type="submit" disabled={loading} className="w-full min-h-[44px] text-sm font-semibold">
              {loading ? "Verifying 2FA..." : "Verify & Enter Management Portal"}
            </Button>

            <button
              type="button"
              onClick={() => { setTwoFactorToken(null); setTwoFactorCode(""); setError(""); }}
              className="w-full text-center text-xs text-[#6b7468] hover:text-[#14307a] cursor-pointer"
            >
              ← Back to username &amp; password
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#1b2a22] mb-1">
                Username, Email or Mobile Number
              </label>
              <div className="relative">
                <User size={16} className="absolute left-3 top-3 text-[#6b7468]" />
                <input
                  type="text"
                  required
                  placeholder="e.g. anirban or susanta"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1b2a22] mb-1">
                Account Password
              </label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-3 text-[#6b7468]" />
                <input
                  type="password"
                  required
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
                />
              </div>
            </div>

            <Button variant="navy" type="submit" disabled={loading} className="w-full min-h-[44px] text-sm font-semibold">
              {loading ? "Authenticating..." : "Sign In to Management Portal"}
            </Button>

            <div className="text-center">
              <button
                type="button"
                onClick={() => { setRecoveryOpen(true); setRecError(""); setRecSuccess(""); }}
                className="text-xs text-[#14307a] hover:underline font-medium cursor-pointer inline-flex items-center gap-1"
              >
                <KeyRound size={12} /> Owner Account Recovery
              </button>
            </div>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-[#e1d8c6] flex justify-between items-center text-xs text-[#6b7468]">
          <Link to="/staff" className="hover:text-[#14307a] transition-colors">
            Staff Login →
          </Link>
          <Link to="/kitchen" className="hover:text-[#14307a] transition-colors">
            Kitchen Login →
          </Link>
        </div>
      </Card>

      {recoveryOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <Card className="w-full max-w-md p-6 bg-white rounded-2xl border border-[#e1d8c6] shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-[#e1d8c6] pb-2">
              <h2 className="text-base font-bold text-[#14307a]">Owner Recovery Process</h2>
              <button type="button" onClick={() => setRecoveryOpen(false)} className="text-xs text-[#6b7468] hover:text-black cursor-pointer">
                Close
              </button>
            </div>
            <p className="text-xs text-[#6b7468]">
              Only the Owner account can use one-time recovery codes here to reset their password (or re-enroll 2FA with 2 recovery codes).
            </p>
            {recError && (
              <div className="bg-red-50 text-red-700 p-2.5 rounded-lg text-xs font-semibold border border-red-200">{recError}</div>
            )}
            {recSuccess && (
              <div className="bg-emerald-50 text-emerald-700 p-2.5 rounded-lg text-xs font-semibold border border-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 size={15} />
                <span>{recSuccess}</span>
              </div>
            )}
            <form onSubmit={handleOwnerRecovery} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Owner Username</label>
                <input type="text" required value={recIdentifier} onChange={e => setRecIdentifier(e.target.value)} className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold mb-1">One-Time Recovery Code #1</label>
                <input type="text" required placeholder="ABCD-EFGH" value={recCode1} onChange={e => setRecCode1(e.target.value)} className="w-full px-3 py-2 font-mono border border-[#e1d8c6] rounded-lg" />
              </div>
              <label className="flex items-center gap-2 font-medium cursor-pointer">
                <input type="checkbox" checked={recReset2fa} onChange={e => setRecReset2fa(e.target.checked)} />
                <span>Lost authenticator phone too (reset 2FA with 2nd recovery code)</span>
              </label>
              {recReset2fa ? (
                <div>
                  <label className="block font-semibold mb-1">One-Time Recovery Code #2</label>
                  <input type="text" required placeholder="JKLM-NPQR" value={recCode2} onChange={e => setRecCode2(e.target.value)} className="w-full px-3 py-2 font-mono border border-[#e1d8c6] rounded-lg" />
                </div>
              ) : (
                <div>
                  <label className="block font-semibold mb-1">Current 6-Digit Authenticator Code (optional if recovering password)</label>
                  <input type="text" maxLength={6} placeholder="000000" value={recTotp} onChange={e => setRecTotp(e.target.value)} className="w-full px-3 py-2 font-mono border border-[#e1d8c6] rounded-lg" />
                </div>
              )}
              <div>
                <label className="block font-semibold mb-1">New Owner Password</label>
                <input type="password" required placeholder="Min 10 chars, upper, lower, digit, symbol" value={recNewPassword} onChange={e => setRecNewPassword(e.target.value)} className="w-full px-3 py-2 border border-[#e1d8c6] rounded-lg" />
              </div>
              <Button variant="navy" type="submit" disabled={recLoading} className="w-full font-semibold">
                {recLoading ? "Recovering..." : "Complete Owner Recovery"}
              </Button>
            </form>
          </Card>
        </div>
      )}
    </div>
  );
};
