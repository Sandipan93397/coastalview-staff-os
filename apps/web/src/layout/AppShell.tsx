import React, { useState, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useAlarm } from "../context/AlarmContext";
import { useSearch } from "../context/SearchContext";
import { useSettings } from "../context/SettingsContext";
import { AlarmBanner } from "../components/ui/AlarmBanner";
import { StationModeModal } from "../components/ui/StationModeModal";
import { ProfileMenu } from "../components/ui/ProfileMenu";
import { Bell, Search, Sparkles, Monitor, LayoutGrid, Inbox, Calendar, Clock } from "lucide-react";
import { startVisibilityPoll } from "../utils/visibilityPoll";

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, switchRoleDemo } = useAuth();
  const { activeAlarms, toggleStationMode } = useAlarm();
  const { searchQuery, setSearchQuery } = useSearch();
  const { displayName, logoUrl, settings: currentSettings } = useSettings();
  const location = useLocation();

  const [timeIST, setTimeIST] = useState("");
  const [onlineNewCount, setOnlineNewCount] = useState<number>(0);
  const [guestOrderCounts, setGuestOrderCounts] = useState<{ new: number; on_hold: number }>({ new: 0, on_hold: 0 });

  useEffect(() => {
    if (user && ["owner", "manager", "reception"].includes(user.role)) {
      const fetchCounts = async () => {
        try {
          const [obRes, goRes] = await Promise.all([
            fetch("/api/v1/online-bookings/counts"),
            fetch("/api/v1/orders/guest-orders")
          ]);
          if (obRes.ok) {
            const data = await obRes.json();
            setOnlineNewCount(data.newCount || 0);
          }
          if (goRes.ok) {
            const goData = await goRes.json();
            setGuestOrderCounts(
              goData.counts || {
                new: Number(goData.summary?.newCount ?? (goData.new || []).length ?? 0),
                on_hold: Number(goData.summary?.heldCount ?? (goData.on_hold || []).length ?? 0)
              }
            );
          }
        } catch { }
      };
      return startVisibilityPoll(fetchCounts, 10000);
    }
  }, [user]);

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

  return (
    <div className="min-h-screen flex flex-col bg-[#f3ece0] text-[#1b2a22]">
      {/* Top Header */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#e1d8c6] px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap shadow-xs">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <Link to="/" className="font-bold text-base md:text-lg flex items-center gap-2 text-[#14307a]">
            <img src={logoUrl || "/logo.png"} alt="Coastal View Logo" className="w-8 h-8 rounded-full object-cover shadow-xs border border-[#14307a]/20" />
            <span>{displayName || "Coastal View"}</span>
          </Link>
          <span className="text-[11px] bg-[#fbe9a3] text-[#78350f] px-2 py-0.5 rounded-full font-semibold hidden sm:inline-block">
            {currentSettings.total_rooms || 16} Rooms · {currentSettings.total_floors || 2} Floors
          </span>
        </div>

        {/* Global Search Bar */}
        <div className="flex-1 max-w-md hidden md:flex items-center relative">
          <Search size={16} className="absolute left-3 text-[#6b7468]" />
          <input
            type="text"
            placeholder="Search rooms (e.g. 101, 204), guests, reservations…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-8 py-1.5 text-xs bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-lg focus:outline-hidden focus:bg-white text-[#1b2a22] transition-colors"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery("")}
              className="absolute right-2.5 text-gray-400 hover:text-gray-700 text-xs font-bold"
              title="Clear search"
            >
              ✕
            </button>
          )}
        </div>

        {/* IST Clock & Controls */}
        <div className="flex items-center gap-2 flex-wrap text-xs">
          <span className="text-[#6b7468] font-mono font-medium hidden lg:inline-block bg-[#f3ece0] px-2 py-1 rounded-md border border-[#e1d8c6]/50">
            🕒 {timeIST || "Loading IST..."}
          </span>

          {/* Dev Role Switcher: ONLY behind development flag, never in production */}
          {(import.meta as any).env?.VITE_ENABLE_DEV_ROLE_SWITCHER === "true" && (
            <select
              value={user?.role || "manager"}
              onChange={(e) => switchRoleDemo(e.target.value)}
              className="bg-amber-100 border border-amber-300 text-amber-900 font-semibold text-xs rounded-md px-2 py-1.5 cursor-pointer focus:outline-hidden"
              title="DEV ONLY: Fast switch role"
            >
              <option value="owner">[DEV] Owner</option>
              <option value="manager">[DEV] Manager</option>
              <option value="reception">[DEV] Reception</option>
              <option value="waiter">[DEV] Waiter</option>
              <option value="cook">[DEV] Cook (KDS)</option>
              <option value="housekeeping">[DEV] Housekeeping</option>
            </select>
          )}

          {/* Quick Links */}
          {user && ["owner", "manager", "reception"].includes(user.role) && (
            <>
              <Link
                to="/guest-orders"
                data-testid="nav-guest-orders"
                className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1.5 min-h-[36px] relative"
              >
                <span>🛎️</span>
                <span>Guest Orders</span>
                {guestOrderCounts.new > 0 && (
                  <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full animate-pulse">
                    {guestOrderCounts.new}
                  </span>
                )}
                {guestOrderCounts.on_hold > 0 && (
                  <span className="bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full">
                    {guestOrderCounts.on_hold}h
                  </span>
                )}
              </Link>

              <Link
                to="/hourly-checkin"
                data-testid="nav-hourly-stay"
                className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1.5 min-h-[36px] relative"
              >
                <Clock size={14} />
                <span>Hourly Stay</span>
              </Link>

              <Link
                to="/calendar"
                data-testid="nav-calendar"
                className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1.5 min-h-[36px] relative"
              >
                <Calendar size={14} />
                <span>Calendar</span>
              </Link>

              <Link
                to="/group-bookings"
                data-testid="nav-group-bookings"
                className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1.5 min-h-[36px] relative"
              >
                <span>👥</span>
                <span>Group Bookings</span>
              </Link>

              <Link
                to="/checked-in-guests"
                data-testid="nav-checked-in-guests"
                className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1.5 min-h-[36px] relative"
              >
                <span>🪪</span>
                <span>Checked-In Guests</span>
              </Link>

              <Link
                to="/online-bookings"
                className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1.5 min-h-[36px] relative"
              >
                <Inbox size={14} />
                <span>Online Bookings</span>
                {onlineNewCount > 0 && (
                  <span className="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full animate-pulse">
                    {onlineNewCount}
                  </span>
                )}
              </Link>
            </>
          )}

          {user && ["owner", "manager", "cook"].includes(user.role) && (
            <Link
              to="/inventory"
              data-testid="nav-inventory"
              className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1 min-h-[36px]"
            >
              <span>📦</span>
              <span>Inventory</span>
            </Link>
          )}
          {user && ["owner", "manager", "reception"].includes(user.role) && (
            <Link
              to="/invoice-generator"
              className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1 min-h-[36px]"
            >
              <span>🧾</span>
              <span>Invoice Gen</span>
            </Link>
          )}
          {user && ["owner", "manager"].includes(user.role) && (
            <Link
              to="/reports"
              className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1 min-h-[36px]"
            >
              <span>📊</span>
              <span>Reports</span>
            </Link>
          )}
          {user && ["owner", "manager"].includes(user.role) && (
            <Link
              to="/alarm-log"
              data-testid="nav-alarm-log"
              className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1 min-h-[36px]"
            >
              <Bell size={14} />
              <span>Alarm Log</span>
            </Link>
          )}
          <Link
            to="/design-preview"
            className="bg-white border border-[#14307a] text-[#14307a] hover:bg-[#14307a]/5 px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1 min-h-[36px]"
          >
            <Sparkles size={14} />
            <span>Design</span>
          </Link>

          {/* Notification Bell & Station Mode Trigger (hidden for Owner) */}
          {user?.role !== "owner" && (
            <button
              onClick={toggleStationMode}
              className={`${activeAlarms.length > 0
                ? "bg-[#d4343a] hover:bg-[#b0252b] animate-bounce"
                : "bg-[#14307a] hover:bg-[#0f245c]"
                } text-white px-2.5 py-1.5 rounded-md font-semibold text-xs flex items-center gap-1.5 min-h-[36px] transition-colors cursor-pointer`}
              title={activeAlarms.length > 0 ? "Active Alarms Ringing! Click for Station Mode" : "Station Tablet Mode"}
            >
              <Bell size={14} />
              <span>{activeAlarms.length}</span>
              <span className="hidden sm:inline border-l border-white/30 pl-1.5 flex items-center gap-1">
                <Monitor size={12} /> Station
              </span>
            </button>
          )}

          {/* Profile Menu Dropdown */}
          <ProfileMenu />
        </div>
      </header>

      {/* Real-time Web Alarm Persistent Banner */}
      <AlarmBanner />

      {/* Fullscreen Tablet Station Mode Modal */}
      <StationModeModal />

      {/* Main Content Area */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto p-3 md:p-6 pb-20 md:pb-6">
        {children}
      </main>

      {/* Mobile Bottom Tab Bar (<768px) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-[#e1d8c6] px-4 py-2 flex justify-around items-center z-40 shadow-lg">
        <Link
          to="/"
          className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${location.pathname === "/" ? "text-[#14307a]" : "text-[#6b7468]"
            }`}
        >
          <LayoutGrid size={20} />
          <span>Home</span>
        </Link>
        {user && ["owner", "manager", "reception"].includes(user.role) && (
          <>
            <Link
              to="/calendar"
              className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold relative ${location.pathname.startsWith("/calendar") ? "text-[#14307a]" : "text-[#6b7468]"
                }`}
            >
              <Calendar size={20} />
              <span>Calendar</span>
            </Link>
            <Link
              to="/online-bookings"
              className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold relative ${location.pathname.startsWith("/online-bookings") ? "text-[#14307a]" : "text-[#6b7468]"
                }`}
            >
              <Inbox size={20} />
              <span>Online</span>
              {onlineNewCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[9px] font-bold px-1 rounded-full">
                  {onlineNewCount}
                </span>
              )}
            </Link>
          </>
        )}
        <Link
          to="/design-preview"
          className={`flex flex-col items-center gap-0.5 text-[10px] font-semibold ${location.pathname === "/design-preview" ? "text-[#14307a]" : "text-[#6b7468]"
            }`}
        >
          <Sparkles size={20} />
          <span>Components</span>
        </Link>
      </nav>
    </div>
  );
};
