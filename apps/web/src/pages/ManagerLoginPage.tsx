import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { AlertCircle, Lock, User } from "lucide-react";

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
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, password, portal: "manager" })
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
            Restricted strictly to Property Owners and General Managers
          </p>
        </div>

        {error && (
          <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs font-semibold mb-4 border border-red-200 flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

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
                placeholder="e.g. pooja.sharma or manager@coastalview.local"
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
        </form>

        <div className="mt-6 pt-4 border-t border-[#e1d8c6] flex justify-between items-center text-xs text-[#6b7468]">
          <Link to="/staff" className="hover:text-[#14307a] transition-colors">
            Staff Login →
          </Link>
          <Link to="/kitchen" className="hover:text-[#14307a] transition-colors">
            Kitchen Login →
          </Link>
        </div>
      </Card>
    </div>
  );
};
