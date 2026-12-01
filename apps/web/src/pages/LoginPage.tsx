import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { AlertCircle, Lock, ShieldCheck, User } from "lucide-react";
import { getWebDeviceId } from "../utils/deviceId";

export const LoginPage: React.FC = () => {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  React.useEffect(() => {
    if (user) {
      switch (user.role) {
        case "waiter":
          navigate("/pos");
          break;
        case "cook":
          navigate("/kitchen-kds");
          break;
        case "housekeeping":
          navigate("/housekeeping");
          break;
        default:
          navigate("/");
          break;
      }
    }
  }, [user, navigate]);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-device-id": getWebDeviceId() },
        body: JSON.stringify({ identifier, password, portal: "all", deviceId: getWebDeviceId() })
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
        body: JSON.stringify({ twoFactorToken, code: twoFactorCode.trim() })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Invalid authenticator or recovery code");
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

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3ece0]">
      <Card className="w-full max-w-md p-6 sm:p-8 shadow-xl border-[#e1d8c6] bg-white rounded-2xl">
        <div className="text-center mb-6">
          <img src="/logo.png" alt="Coastal View Logo" className="w-20 h-20 mx-auto rounded-full object-cover shadow-md border-2 border-[#14307a]/20 mb-3" />
          <h1 className="text-2xl font-bold text-[#14307a]">Coastal View</h1>
          <p className="text-xs text-[#6b7468] mt-1">Universal Staff &amp; Management Sign In</p>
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
              <span>Enter the 6-digit code from your authenticator app or a recovery code.</span>
            </div>
            <input
              type="text"
              required
              autoFocus
              placeholder="123456 or ABCD-EFGH"
              value={twoFactorCode}
              onChange={(e) => setTwoFactorCode(e.target.value)}
              className="w-full px-3 py-2.5 text-center text-base font-mono bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
            />
            <Button variant="navy" type="submit" disabled={loading} className="w-full min-h-[44px] text-sm font-semibold">
              {loading ? "Verifying 2FA..." : "Verify & Sign In"}
            </Button>
            <button
              type="button"
              onClick={() => { setTwoFactorToken(null); setTwoFactorCode(""); setError(""); }}
              className="w-full text-center text-xs text-[#6b7468] hover:text-[#14307a] cursor-pointer"
            >
              ← Back to sign in
            </button>
          </form>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#1b2a22] mb-1">
                Username, Mobile Number or Email
              </label>
              <div className="relative">
                <User size={16} className="absolute left-3 top-3 text-[#6b7468]" />
                <input
                  type="text"
                  required
                  placeholder="Enter your username, mobile or email"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1b2a22] mb-1">
                Password
              </label>
              <div className="relative">
                <Lock size={16} className="absolute left-3 top-3 text-[#6b7468]" />
                <input
                  type="password"
                  required
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
                />
              </div>
            </div>

            <Button variant="navy" type="submit" disabled={loading} className="w-full min-h-[44px] text-sm font-semibold">
              {loading ? "Authenticating..." : "Sign In"}
            </Button>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-[#e1d8c6] text-center space-y-2">
          <div className="text-[11px] text-[#6b7468] font-medium">Or enter via your dedicated station portal:</div>
          <div className="flex justify-center gap-4 text-xs font-semibold text-[#14307a]">
            <Link to="/manager" className="hover:underline">Manager Portal</Link>
            <span>·</span>
            <Link to="/staff" className="hover:underline">Staff Portal</Link>
            <span>·</span>
            <Link to="/kitchen" className="hover:underline">Kitchen Display</Link>
          </div>
        </div>
      </Card>
    </div>
  );
};
