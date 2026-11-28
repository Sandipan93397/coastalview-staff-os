import React, { useState, useEffect } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Bell, Search, LogOut, LayoutGrid, Sparkles } from "lucide-react";

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, logout, switchRoleDemo } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [timeIST, setTimeIST] = useState("");

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeIST(
        now.toLocaleString("en-IN", {
          timeZone: "Asia/Kolkata",
          weekday: "short",
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit"
        })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f3ece0] text-[#1b2a22]">
      {/* Top Header */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#e1d8c6] px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap shadow-xs">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <Link to="/" className="font-bold text-base md:text-lg flex items-center gap-2 text-[#14307a]">
            <span>🌊 Coastal View</span>
          </Link>
          <span className="text-[11px] bg-[#fbe9a3] text-[#78350f] px-2 py-0.5 rounded-full font-semibold hidden sm:inline-block">
            16 Rooms · 2 Floors
          </span>
        </div>

        {/* Global Search Bar */}
        <div className="flex-1 max-w-md hidden md:flex items-center relative">
          <Search size={16} className="absolute left-3 text-[#6b7468]" />
          <input
            type="text"
            placeholder="Search rooms (e.g. 101, 204), guests, reservations…"
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:bg-white text-[#1b2a22] transition-colors"
          />
        </div>

        {/* IST Clock & Controls */}
        <div className="flex items-center gap-2 flex-wrap text-xs">
          <span className="text-[#6b7468] font-mono font-medium hidden lg:inline-block bg-[#f3ece0] px-2 py-1 rounded-md border border-[#e1d8c6]/50">
            🕒 {timeIST || "Loading IST..."}
          </span>

          {/* Role Switcher Demo */}
          <select
            value={user?.role || "manager"}
            onChange={(e) => switchRoleDemo(e.target.value)}
            className="bg-[#f3ece0] border border-[#e1d8c6] text-[#1b2a22] font-semibold text-xs rounded-md px-2 py-1.5 cursor-pointer focus:outline-hidden"
            title="Fast switch role"
          >
            <option value="owner">Role: Owner</option>
            <option value="manager">Role: Manager</option>
            <option value="reception">Role: Reception</option>
            <option value="waiter">Role: Waiter</option>
            <option value="cook">Role: Cook (KDS)</option>
            <option value="housekeeping">Role: Housekeeping</option>
          </select>

          {/* Quick Links */}
          <Link
            to="/design-preview"
            className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1 min-h-[36px]"
          >
            <Sparkles size={14} />
            <span>Design</span>
          </Link>

          {/* Notification Bell */}
          <button
            className="bg-[#7a808a] hover:bg-[#686e77] text-white px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1 min-h-[36px]"
            title="Notifications"
          >
            <Bell size={14} />
            <span>0</span>
          </button>

          {/* Logout */}
          <button
            onClick={handleLogout}
            className="bg-[#d4343a] hover:bg-[#b0252b] text-white px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1 min-h-[36px]"
          >
            <LogOut size={14} />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto p-3 md:p-6 pb-20 md:pb-6">
        {children}
      </main>

      {/* Mobile Bottom Tab Bar (<768px) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-[#e1d8c6] px-4 py-2 flex justify-around items-center z-40 shadow-lg">
        <Link
          to="/"
          className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${
            location.pathname === "/" ? "text-[#14307a]" : "text-[#6b7468]"
          }`}
        >
          <LayoutGrid size={20} />
          <span>Home</span>
        </Link>
        <Link
          to="/design-preview"
          className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${
            location.pathname === "/design-preview" ? "text-[#14307a]" : "text-[#6b7468]"
          }`}
        >
          <Sparkles size={20} />
          <span>Components</span>
        </Link>
      </nav>
    </div>
  );
};
