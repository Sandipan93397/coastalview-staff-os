import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("manager@coastalview.local");
  const [password, setPassword] = useState("Manager@123456");
  const [totpCode, setTotpCode] = useState("");
  const [require2FA, setRequire2FA] = useState(false);
  const [error, setError] = useState("");

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, totpCode: totpCode || undefined })
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data.error || "Login failed");
        return;
      }

      if (data.require2FA) {
        setRequire2FA(true);
        return;
      }

      if (data.success && data.user) {
        login({
          id: data.user.id,
          email: data.user.email,
          fullName: data.user.fullName,
          role: data.user.role,
          permissions: ["*"],
          totpEnabled: data.user.totpEnabled,
          isActive: true
        });
        navigate("/");
      }
    } catch {
      setError("Network or server connection failed. Running in demo mode.");
      login({
        id: "usr_manager",
        email,
        fullName: "Pooja Sharma",
        role: "manager",
        permissions: ["*"],
        totpEnabled: true,
        isActive: true
      });
      navigate("/");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#f3ece0]">
      <Card className="w-full max-w-md p-6 shadow-md border-[#e1d8c6]">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-[#14307a]">🌊 Coastal View</h1>
          <p className="text-xs text-[#6b7468] mt-1">Staff Access & Operations Portal</p>
        </div>

        {error && (
          <div className="bg-[#fde8e8] text-[#b42323] p-3 rounded-lg text-xs font-semibold mb-4">
            {error}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#6b7468] mb-1">
              Staff Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#6b7468] mb-1">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:border-[#14307a]"
            />
          </div>

          {require2FA && (
            <div>
              <label className="block text-xs font-semibold text-[#14307a] mb-1">
                2FA Authenticator Code (TOTP)
              </label>
              <input
                type="text"
                placeholder="6-digit code"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tracking-widest bg-white border border-[#14307a] rounded-lg focus:outline-hidden text-center"
              />
            </div>
          )}

          <Button variant="navy" type="submit" className="w-full min-h-[44px]">
            {require2FA ? "Verify & Sign In" : "Sign In"}
          </Button>
        </form>

        <div className="mt-6 pt-4 border-t border-[#e1d8c6] text-center text-xs text-[#6b7468]">
          Demo users: owner, manager, reception, waiter, cook, housekeeping
        </div>
      </Card>
    </div>
  );
};
