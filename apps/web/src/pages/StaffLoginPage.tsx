import React, { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { AlertCircle, Lock, User } from "lucide-react";
import { getWebDeviceId } from "../utils/deviceId";

export const StaffLoginPage: React.FC = () => {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  React.useEffect(() => {
    if (user) {
      if (user.role === "waiter") navigate("/pos");
      else if (user.role === "housekeeping") navigate("/housekeeping");
      else if (user.role === "reception") navigate("/");
    }
  }, [user, navigate]);

  const [mode, setMode] = useState<"password" | "pin">("password");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [deviceToken, setDeviceToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Check if this device has a registered device token in localStorage
    const savedToken = localStorage.getItem("coastal_device_token");
    if (savedToken) {
      setDeviceToken(savedToken);
    }
  }, []);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-device-id": getWebDeviceId() },
        body: JSON.stringify({ identifier, password, portal: "staff", deviceId: getWebDeviceId() })
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Login failed");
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

  const handlePinLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/v1/auth/pin-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceToken, identifier, pin })
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "PIN Login failed");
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
          <img src="/logo.png" alt="Coastal View Logo" className="w-20 h-20 mx-auto rounded-full object-cover shadow-md border-2 border-[#1f7a4d]/20 mb-2" />
          <h1 className="text-2xl font-bold text-[#14307a]">Coastal View</h1>
          <div className="mt-1.5 inline-block bg-[#1f7a4d] text-white px-3 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wider">
            Front Desk & Floor Staff Login
          </div>
          <p className="text-xs text-[#6b7468] mt-2">
            Reception Desk · Restaurant Waitstaff · Housekeeping
          </p>
        </div>

        {/* Tab Toggle: Password vs Device PIN */}
        <div className="flex bg-[#f3ece0] p-1 rounded-lg mb-5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => { setMode("password"); setError(""); }}
            className={`flex-1 py-1.5 rounded-md transition-all ${
              mode === "password" ? "bg-white text-[#14307a] shadow-xs" : "text-[#6b7468]"
            }`}
          >
            Password Login
          </button>
          <button
            type="button"
            onClick={() => { setMode("pin"); setError(""); }}
            className={`flex-1 py-1.5 rounded-md transition-all ${
              mode === "pin" ? "bg-white text-[#14307a] shadow-xs" : "text-[#6b7468]"
            }`}
          >
            Quick Device PIN
          </button>
        </div>

        {error && (
          <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs font-semibold mb-4 border border-red-200 flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {mode === "password" ? (
          <form onSubmit={handlePasswordLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#1b2a22] mb-1">
                Staff Username, Mobile or Email
              </label>
              <div className="relative">
                <User size={16} className="absolute left-3 top-3 text-[#6b7468]" />
                <input
                  type="text"
                  required
                  placeholder="e.g. siddharth or reception@coastalview.local"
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
              {loading ? "Signing In..." : "Sign In to Staff Shift"}
            </Button>
          </form>
        ) : (
          <form onSubmit={handlePinLogin} className="space-y-4">
            {!deviceToken && (
              <div className="bg-amber-50 text-amber-800 p-2.5 rounded-lg text-xs border border-amber-200 mb-2">
                <b>Notice:</b> This device has not been registered yet. Enter the device pairing token provided by management, or log in with your password.
                <input
                  type="text"
                  placeholder="Enter device pairing key"
                  value={deviceToken}
                  onChange={(e) => {
                    setDeviceToken(e.target.value);
                    localStorage.setItem("coastal_device_token", e.target.value);
                  }}
                  className="mt-2 w-full px-2.5 py-1.5 text-xs bg-white border border-amber-300 rounded-md"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-[#1b2a22] mb-1">
                Staff Username or Mobile
              </label>
              <input
                type="text"
                required
                placeholder="e.g. amit or 9830044444"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1b2a22] mb-1">
                4-6 Digit Security PIN
              </label>
              <input
                type="password"
                required
                maxLength={6}
                pattern="[0-9]*"
                inputMode="numeric"
                placeholder="••••"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                className="w-full px-3 py-2.5 text-center tracking-widest text-lg font-mono bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
              />
            </div>

            <Button variant="navy" type="submit" disabled={loading || !deviceToken} className="w-full min-h-[44px] text-sm font-semibold">
              {loading ? "Verifying PIN..." : "Quick Sign In with PIN"}
            </Button>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-[#e1d8c6] flex justify-between items-center text-xs text-[#6b7468]">
          <Link to="/manager" className="hover:text-[#14307a] transition-colors">
            ← Manager Login
          </Link>
          <Link to="/kitchen" className="hover:text-[#14307a] transition-colors">
            Kitchen Login →
          </Link>
        </div>
      </Card>
    </div>
  );
};
