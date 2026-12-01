import React, { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { AlertCircle, Lock, User } from "lucide-react";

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
        body: JSON.stringify({ identifier, password, portal: "all" })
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
          <img src="/logo.png" alt="Coastal View Logo" className="w-20 h-20 mx-auto rounded-full object-cover shadow-md border-2 border-[#14307a]/20 mb-3" />
          <h1 className="text-2xl font-bold text-[#14307a]">Coastal View</h1>
          <p className="text-xs text-[#6b7468] mt-1">Universal Staff & Management Sign In</p>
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
