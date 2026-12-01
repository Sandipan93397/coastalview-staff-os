import React, { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { AlertCircle, Lock, User } from "lucide-react";
import { getWebDeviceId } from "../utils/deviceId";

export const KitchenLoginPage: React.FC = () => {
  const { user, login } = useAuth();
  const navigate = useNavigate();

  React.useEffect(() => {
    if (user) {
      if (user.role === "cook") navigate("/kitchen-kds");
    }
  }, [user, navigate]);

  const [mode, setMode] = useState<"pin" | "password">("pin");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [deviceToken, setDeviceToken] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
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
        body: JSON.stringify({ identifier, password, portal: "kitchen", deviceId: getWebDeviceId() })
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Login failed");
        return;
      }

      if (data.success && data.user) {
        login(data.user);
        navigate(data.redirectUrl || "/kitchen-kds");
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
        navigate(data.redirectUrl || "/kitchen-kds");
      }
    } catch {
      setError("Network or server connection failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-gray-950 text-white font-sans">
      <div className="w-full max-w-md p-6 sm:p-8 bg-gray-900 border border-gray-800 rounded-3xl shadow-2xl">
        <div className="text-center mb-6">
          <img src="/logo.png" alt="Coastal View Logo" className="w-20 h-20 mx-auto rounded-full object-cover shadow-lg border-2 border-orange-500/30 mb-2" />
          <h1 className="text-2xl font-bold tracking-tight text-white">Kitchen Display System</h1>
          <div className="mt-2 inline-block bg-orange-600 text-white px-3 py-0.5 rounded-full text-xs font-bold uppercase tracking-widest">
            KDS Chef Station
          </div>
          <p className="text-xs text-gray-400 mt-2">
            Restricted strictly to Kitchen Chefs & Cook Staff
          </p>
        </div>

        {/* Tab Toggle */}
        <div className="flex bg-gray-800 p-1 rounded-xl mb-5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => { setMode("pin"); setError(""); }}
            className={`flex-1 py-2 rounded-lg transition-all ${
              mode === "pin" ? "bg-orange-600 text-white shadow-md font-bold" : "text-gray-400 hover:text-white"
            }`}
          >
            Chef PIN Sign In
          </button>
          <button
            type="button"
            onClick={() => { setMode("password"); setError(""); }}
            className={`flex-1 py-2 rounded-lg transition-all ${
              mode === "password" ? "bg-orange-600 text-white shadow-md font-bold" : "text-gray-400 hover:text-white"
            }`}
          >
            Password Login
          </button>
        </div>

        {error && (
          <div className="bg-red-950/80 text-red-200 p-3 rounded-xl text-xs font-semibold mb-4 border border-red-800 flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        {mode === "pin" ? (
          <form onSubmit={handlePinLogin} className="space-y-4">
            {!deviceToken && (
              <div className="bg-amber-950/80 text-amber-200 p-3 rounded-xl text-xs border border-amber-800/60 mb-2">
                <b>Tablet Pairing Required:</b> Enter pairing key provided by manager:
                <input
                  type="text"
                  placeholder="Enter device token"
                  value={deviceToken}
                  onChange={(e) => {
                    setDeviceToken(e.target.value);
                    localStorage.setItem("coastal_device_token", e.target.value);
                  }}
                  className="mt-2 w-full px-3 py-2 text-xs bg-gray-950 border border-gray-700 rounded-lg text-white"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                Cook Username or Mobile
              </label>
              <input
                type="text"
                required
                placeholder="e.g. cook or 9830055555"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full px-3.5 py-3 text-sm bg-gray-950 border border-gray-800 rounded-xl focus:outline-hidden focus:border-orange-500 text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                4-6 Digit Chef PIN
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
                className="w-full px-3.5 py-3 text-center tracking-widest text-2xl font-mono bg-gray-950 border border-gray-800 rounded-xl focus:outline-hidden focus:border-orange-500 text-orange-400"
              />
            </div>

            <button
              type="submit"
              disabled={loading || !deviceToken}
              className="w-full min-h-[48px] bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white rounded-xl font-bold text-sm tracking-wide transition-colors cursor-pointer shadow-lg shadow-orange-600/30"
            >
              {loading ? "Checking Station..." : "Enter Kitchen Display"}
            </button>
          </form>
        ) : (
          <form onSubmit={handlePasswordLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                Cook Username or Email
              </label>
              <div className="relative">
                <User size={16} className="absolute left-3.5 top-3.5 text-gray-500" />
                <input
                  type="text"
                  required
                  placeholder="e.g. cook@coastalview.local"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-3 text-sm bg-gray-950 border border-gray-800 rounded-xl focus:outline-hidden focus:border-orange-500 text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-300 mb-1">
                Password
              </label>
              <div className="relative">
                <Lock size={16} className="absolute left-3.5 top-3.5 text-gray-500" />
                <input
                  type="password"
                  required
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-3.5 py-3 text-sm bg-gray-950 border border-gray-800 rounded-xl focus:outline-hidden focus:border-orange-500 text-white"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] bg-orange-600 hover:bg-orange-500 disabled:opacity-50 text-white rounded-xl font-bold text-sm tracking-wide transition-colors cursor-pointer shadow-lg shadow-orange-600/30"
            >
              {loading ? "Signing In..." : "Sign In to Kitchen Terminal"}
            </button>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-gray-800 flex justify-between items-center text-xs text-gray-500">
          <Link to="/staff" className="hover:text-gray-300 transition-colors">
            ← Staff Login
          </Link>
          <Link to="/manager" className="hover:text-gray-300 transition-colors">
            Manager Login →
          </Link>
        </div>
      </div>
    </div>
  );
};
