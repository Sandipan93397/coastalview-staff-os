import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import { ConfirmBookingModal, PendingBookingForConfirm } from "../components/ui/ConfirmBookingModal";
import { CancelBookingModal } from "../components/ui/CancelBookingModal";
import { PostActionSummaryModal } from "../components/ui/PostActionSummaryModal";
import { DateAlertsDrawer } from "../components/ui/DateAlertsDrawer";
import {
  CalendarDataResponseDTO,
  TapeChartBookingBarDTO,
  TapeChartRoomDTO,
  MonthDaySummaryDTO,
  CalendarAlertDTO,
  getSpecialCalendarDay
} from "@coastal-view/shared";
import {
  LongWeekends2027Panel,
  getSpecialDayVisuals,
  formatSpecialDayTooltip
} from "../components/ui/LongWeekends2027Panel";
import {
  Calendar as CalendarIcon,
  Columns,
  Grid,
  AlertTriangle,
  Search,
  Plus,
  Lock,
  CheckCircle2,
  XCircle,
  ArrowRightLeft,
  Clock,
  Printer,
  DoorOpen,
  Wrench,
  UserCheck,
  Users,
  Globe,
  Phone,
  Building2,
  User
} from "lucide-react";

const toLocalIso = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export const CalendarPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const todayStr = toLocalIso(new Date());

  const [viewMode, setViewMode] = useState<"tape" | "month">("tape");
  const [startDate, setStartDate] = useState<string>(todayStr);
  const [daysCount, setDaysCount] = useState<14 | 30 | 60>(14);
  const [calendarData, setCalendarData] = useState<CalendarDataResponseDTO | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [showPending, setShowPending] = useState<boolean>(true);
  const [hideTestData, setHideTestData] = useState<boolean>(true);
  const [floorFilter, setFloorFilter] = useState<string>("all");
  const [roomTypeFilter, setRoomTypeFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Drawers & Modals
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);
  const [summaryModal, setSummaryModal] = useState<{ open: boolean; summary: string; alerts: CalendarAlertDTO[] }>({
    open: false,
    summary: "",
    alerts: []
  });

  // Cell click -> Create Manual Reservation or Manager Block
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createType, setCreateType] = useState<"reservation" | "block">("reservation");
  const [createForm, setCreateForm] = useState({
    roomId: "",
    roomNumber: "",
    checkInDate: todayStr,
    checkOutDate: toLocalIso(new Date(Date.now() + 86400000)),
    guestName: "",
    mobile: "",
    email: "",
    pricePaise: "",
    advancePaidPaise: "",
    notes: "",
    blockReason: "owner_use",
    blockNote: ""
  });
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [modalRoomsStatus, setModalRoomsStatus] = useState<Array<{ id: string; roomNumber: string; roomTypeName: string; selectable: boolean; reason: string | null }>>([]);

  useEffect(() => {
    if (!createModalOpen || !createForm.checkInDate || !createForm.checkOutDate) return;
    let active = true;
    fetch(`/api/v1/calendar/available-rooms?checkInDate=${encodeURIComponent(createForm.checkInDate)}&checkOutDate=${encodeURIComponent(createForm.checkOutDate)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!active || !data?.rooms) return;
        setModalRoomsStatus(data.rooms);
        const sel = data.rooms.find((x: any) => x.id === createForm.roomId);
        if (sel && !sel.selectable) {
          const firstAvail = data.rooms.find((x: any) => x.selectable);
          setCreateError(
            firstAvail
              ? `Room ${sel.roomNumber} is locked (${sel.reason || "Booked"}). Switched to available Room ${firstAvail.roomNumber} or adjust dates.`
              : `No rooms available for ${createForm.checkInDate} → ${createForm.checkOutDate}.`
          );
          if (firstAvail) {
            setCreateForm(prev => ({ ...prev, roomId: firstAvail.id, roomNumber: firstAvail.roomNumber }));
          }
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [createModalOpen, createForm.checkInDate, createForm.checkOutDate]);

  // Bar click -> Booking / Block Details & Actions
  const [selectedBar, setSelectedBar] = useState<{ bar: TapeChartBookingBarDTO; room: TapeChartRoomDTO } | null>(null);
  const [confirmBooking, setConfirmBooking] = useState<PendingBookingForConfirm | null>(null);
  const [cancelBooking, setCancelBooking] = useState<{
    id: string;
    reference: string;
    guestName: string;
    status: string;
    advancePaidPaise?: number;
  } | null>(null);

  // Move / Extend / Shorten modal
  const [moveModal, setMoveModal] = useState<{
    open: boolean;
    bar: TapeChartBookingBarDTO | null;
    targetRoomId: string;
    targetCheckInDate: string;
    targetCheckOutDate: string;
    reason: string;
    error: string | null;
    submitting: boolean;
  }>({
    open: false,
    bar: null,
    targetRoomId: "",
    targetCheckInDate: "",
    targetCheckOutDate: "",
    reason: "Guest request / room optimization",
    error: null,
    submitting: false
  });

  // Drag state for drag-and-drop move
  const [draggedBar, setDraggedBar] = useState<TapeChartBookingBarDTO | null>(null);

  // Month day detail modal
  const [selectedMonthDay, setSelectedMonthDay] = useState<MonthDaySummaryDTO | null>(null);

  const loadCalendar = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        startDate,
        days: String(daysCount),
        hideTestData: String(hideTestData),
        showPending: String(showPending)
      });
      const res = await fetch(`/api/v1/calendar?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to load availability calendar");
      const data = await res.json();
      setCalendarData(data);
    } catch (err: any) {
      setError(err.message || "Could not load calendar");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCalendar();
  }, [startDate, daysCount, hideTestData, showPending]);

  const dateColumns = useMemo(() => {
    const cols: string[] = [];
    const [yy, mm, dd] = String(startDate).split("-").map(Number);
    const baseMs = Date.UTC(yy || 2026, (mm || 1) - 1, dd || 1);
    for (let i = 0; i < daysCount; i++) {
      cols.push(new Date(baseMs + i * 86400_000).toISOString().split("T")[0]);
    }
    return cols;
  }, [startDate, daysCount]);

  const filteredRooms = useMemo(() => {
    if (!calendarData?.rooms) return [];
    return calendarData.rooms
      .filter(r => floorFilter === "all" || String(r.floor) === floorFilter)
      .filter(r => roomTypeFilter === "all" || r.roomTypeId === roomTypeFilter)
      .map(r => {
        const bars = (r.bars || []).filter(b => {
          if (!showPending && b.status === "pending") return false;
          if (sourceFilter !== "all" && b.source !== sourceFilter) return false;
          if (statusFilter !== "all" && b.status !== statusFilter) return false;
          if (searchQuery.trim()) {
            const q = searchQuery.toLowerCase();
            const matchName = (b.guestName || "").toLowerCase().includes(q);
            const matchRef = (b.bookingReference || "").toLowerCase().includes(q);
            const matchPhone = (b.guestMobile || "").toLowerCase().includes(q);
            const matchGroup = ((b as any).groupCode || "").toLowerCase().includes(q);
            if (!matchName && !matchRef && !matchPhone && !matchGroup) return false;
          }
          return true;
        });
        return { ...r, bars };
      });
  }, [calendarData, floorFilter, roomTypeFilter, sourceFilter, statusFilter, searchQuery, showPending]);

  const openAlerts = (calendarData?.alerts || []).filter(a => a.status === "open" || a.status === "acknowledged");
  const holdHours = calendarData?.holdPendingHours ?? calendarData?.settings?.holdPendingDatesHours ?? 0;

  const isWeekend = (iso: string) => {
    const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
    return day === 0 || day === 6;
  };

  const getSourceIcon = (source?: string) => {
    switch (source) {
      case "group":
        return <Users size={11} className="shrink-0" />;
      case "website":
        return <Globe size={11} className="shrink-0" />;
      case "phone":
        return <Phone size={11} className="shrink-0" />;
      case "corporate":
        return <Building2 size={11} className="shrink-0" />;
      default:
        return <User size={11} className="shrink-0" />;
    }
  };

  const getBarVisuals = (bar: TapeChartBookingBarDTO) => {
    const alertOutline = bar.hasConflict || bar.hasAlert ? "ring-2 ring-red-600 ring-offset-1" : "";
    const isGroup = bar.source === "group" || Boolean((bar as any).groupBookingId);
    switch (bar.status) {
      case "confirmed":
        return isGroup
          ? {
              className: `bg-indigo-600 hover:bg-indigo-700 text-white ${alertOutline}`,
              style: {},
              label: "Group Confirmed",
              icon: <Users size={11} className="shrink-0" />
            }
          : {
              className: `bg-blue-600 hover:bg-blue-700 text-white ${alertOutline}`,
              style: {},
              label: "Confirmed",
              icon: <CheckCircle2 size={11} className="shrink-0" />
            };
      case "checked_in":
        return isGroup
          ? {
              className: `bg-indigo-800 hover:bg-indigo-900 text-white ${alertOutline}`,
              style: {},
              label: "Group Stay",
              icon: <Users size={11} className="shrink-0" />
            }
          : {
              className: `bg-purple-600 hover:bg-purple-700 text-white ${alertOutline}`,
              style: {},
              label: "Checked In",
              icon: <UserCheck size={11} className="shrink-0" />
            };
      case "pending":
        return {
          className: `text-amber-950 border border-amber-500 ${alertOutline}`,
          style: {
            backgroundImage: "repeating-linear-gradient(45deg, #fcd34d, #fcd34d 6px, #fbbf24 6px, #fbbf24 12px)"
          },
          label: isGroup ? "Group Pending" : "Pending",
          icon: isGroup ? <Users size={11} className="shrink-0" /> : <Clock size={11} className="shrink-0" />
        };
      case "blocked":
        return {
          className: `bg-neutral-500 hover:bg-neutral-600 text-white ${alertOutline}`,
          style: {},
          label: "Blocked",
          icon: <Lock size={11} className="shrink-0" />
        };
      case "maintenance":
        return {
          className: `bg-orange-700 hover:bg-orange-800 text-white ${alertOutline}`,
          style: {},
          label: "Maint.",
          icon: <Wrench size={11} className="shrink-0" />
        };
      default:
        return {
          className: `bg-slate-600 text-white ${alertOutline}`,
          style: {},
          label: bar.status,
          icon: <CalendarIcon size={11} className="shrink-0" />
        };
    }
  };

  const handleEmptyCellClick = (room: TapeChartRoomDTO, dayDate: string) => {
    const nextDay = new Date(dayDate);
    nextDay.setDate(nextDay.getDate() + 1);
    setCreateType("reservation");
    setCreateError(null);
    setCreateForm({
      roomId: room.id,
      roomNumber: room.roomNumber,
      checkInDate: dayDate,
      checkOutDate: nextDay.toISOString().split("T")[0],
      guestName: "",
      mobile: "",
      email: "",
      pricePaise: "",
      advancePaidPaise: "",
      notes: "",
      blockReason: "owner_use",
      blockNote: ""
    });
    setCreateModalOpen(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreateSubmitting(true);
    try {
      if (createType === "block") {
        const res = await fetch("/api/v1/calendar/blocks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomId: createForm.roomId,
            checkInDate: createForm.checkInDate,
            checkOutDate: createForm.checkOutDate,
            reason: createForm.blockReason,
            note: createForm.blockNote
          })
        });
        const data = await res.json();
        if (!res.ok) {
          setCreateError(data.error || "Failed to block room");
          return;
        }
        setCreateModalOpen(false);
        await loadCalendar();
        setSummaryModal({
          open: true,
          summary: data.summary || `Room ${createForm.roomNumber} blocked`,
          alerts: data.alerts || []
        });
      } else {
        const res = await fetch("/api/v1/reservations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomId: createForm.roomId,
            checkInDate: createForm.checkInDate,
            checkOutDate: createForm.checkOutDate,
            guestName: createForm.guestName,
            mobile: createForm.mobile,
            email: createForm.email || undefined,
            advancePaidPaise: createForm.advancePaidPaise ? Math.round(Number(createForm.advancePaidPaise) * 100) : 0,
            notes: createForm.notes || undefined
          })
        });
        const data = await res.json();
        if (!res.ok) {
          setCreateError(data.error || "Failed to create reservation");
          return;
        }
        setCreateModalOpen(false);
        await loadCalendar();
        const alertsRes = await fetch("/api/v1/calendar/alerts?status=open");
        const alertsData = alertsRes.ok ? await alertsRes.json() : { alerts: [] };
        setSummaryModal({
          open: true,
          summary: `Room ${createForm.roomNumber} reserved for ${createForm.guestName} (${createForm.checkInDate} to ${createForm.checkOutDate})`,
          alerts: alertsData.alerts || []
        });
      }
    } catch (err: any) {
      setCreateError(err.message || "Action failed");
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleMoveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveModal.bar?.reservationId) return;
    setMoveModal(prev => ({ ...prev, submitting: true, error: null }));
    try {
      const res = await fetch("/api/v1/calendar/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reservationId: moveModal.bar.reservationId,
          newRoomId: moveModal.targetRoomId,
          targetRoomId: moveModal.targetRoomId,
          targetCheckInDate: moveModal.targetCheckInDate,
          targetCheckOutDate: moveModal.targetCheckOutDate,
          reason: moveModal.reason
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setMoveModal(prev => ({ ...prev, submitting: false, error: data.error || "Move blocked due to conflict" }));
        return;
      }
      setMoveModal(prev => ({ ...prev, open: false, submitting: false }));
      setSelectedBar(null);
      await loadCalendar();
      setSummaryModal({
        open: true,
        summary: data.summary || "Booking moved successfully",
        alerts: data.alerts || []
      });
    } catch (err: any) {
      setMoveModal(prev => ({ ...prev, submitting: false, error: err.message || "Move failed" }));
    }
  };

  const handleDropOnCell = (targetRoom: TapeChartRoomDTO, targetDay: string) => {
    if (!draggedBar || !draggedBar.reservationId) return;
    const origNights = Math.max(
      1,
      Math.round((new Date(draggedBar.checkOutDate).getTime() - new Date(draggedBar.checkInDate).getTime()) / 86400000)
    );
    const newOut = new Date(targetDay);
    newOut.setDate(newOut.getDate() + origNights);
    setMoveModal({
      open: true,
      bar: draggedBar,
      targetRoomId: targetRoom.id,
      targetCheckInDate: targetDay,
      targetCheckOutDate: newOut.toISOString().split("T")[0],
      reason: "Dragged on Availability Calendar",
      error: null,
      submitting: false
    });
    setDraggedBar(null);
  };

  const handleDeleteBlock = async (blockId: string) => {
    const res = await fetch(`/api/v1/calendar/blocks/${blockId}`, { method: "DELETE" });
    if (res.ok) {
      setSelectedBar(null);
      await loadCalendar();
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-[#14307a] flex items-center gap-2">
            <CalendarIcon size={24} /> Availability Calendar
          </h1>
          <p className="text-xs text-[#6b7468]">
            16-room live tape chart & occupancy calendar · Pending hold:{" "}
            <strong className={holdHours > 0 ? "text-amber-800" : "text-emerald-800"}>
              {holdHours > 0 ? `ON (${holdHours}h)` : "OFF (Pending requests do not block rooms)"}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setAlertsDrawerOpen(true)}
            className={`text-xs flex items-center gap-1.5 ${
              openAlerts.length > 0 ? "border-red-400 text-red-700 bg-red-50 hover:bg-red-100" : ""
            }`}
          >
            <AlertTriangle size={14} />
            Date Alerts ({openAlerts.length})
          </Button>

          <Button
            size="sm"
            onClick={() => {
              const firstRoom = calendarData?.rooms?.[0];
              if (firstRoom) handleEmptyCellClick(firstRoom, todayStr);
            }}
            className="bg-[#14307a] hover:bg-[#0f245c] text-white text-xs flex items-center gap-1.5"
          >
            <Plus size={14} /> Reserve / Block Room
          </Button>
        </div>
      </div>

      {/* Controls & Filters Bar */}
      <Card className="p-3 border-[#e1d8c6] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          {/* View & Date Range Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#e1d8c6] overflow-hidden bg-white">
              <button
                type="button"
                onClick={() => setViewMode("tape")}
                className={`px-3 py-1.5 font-bold flex items-center gap-1 cursor-pointer ${
                  viewMode === "tape" ? "bg-[#14307a] text-white" : "text-[#6b7468] hover:bg-[#f3ece0]/50"
                }`}
              >
                <Columns size={13} /> Tape Chart
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode("month");
                  if (daysCount < 30) setDaysCount(30);
                }}
                className={`px-3 py-1.5 font-bold flex items-center gap-1 cursor-pointer ${
                  viewMode === "month" ? "bg-[#14307a] text-white" : "text-[#6b7468] hover:bg-[#f3ece0]/50"
                }`}
              >
                <Grid size={13} /> Month View
              </button>
            </div>

            <Button size="sm" variant="secondary" onClick={() => setStartDate(todayStr)} className="text-xs">
              Today
            </Button>

            <input
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value || todayStr)}
              className="px-2 py-1 border border-[#e1d8c6] rounded-md bg-white text-xs font-semibold"
            />

            {viewMode === "tape" && (
              <div className="inline-flex rounded-lg border border-[#e1d8c6] overflow-hidden bg-white">
                {([14, 30, 60] as const).map(d => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDaysCount(d)}
                    className={`px-2.5 py-1 font-bold text-[11px] cursor-pointer ${
                      daysCount === d ? "bg-[#14307a] text-white" : "text-[#6b7468] hover:bg-[#f3ece0]/50"
                    }`}
                  >
                    {d}d
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Search & Toggles */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-2 text-[#6b7468]" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search guest, phone, ref…"
                className="pl-7 pr-2.5 py-1 border border-[#e1d8c6] rounded-md bg-white text-xs w-44"
              />
            </div>

            <select
              value={roomTypeFilter}
              onChange={e => setRoomTypeFilter(e.target.value)}
              className="px-2 py-1 border border-[#e1d8c6] rounded-md bg-white text-xs font-semibold"
            >
              <option value="all">All Room Types</option>
              <option value="rt_sea_view">Sea View Room</option>
              <option value="rt_deluxe">Deluxe Room</option>
              <option value="rt_driver">Driver Room</option>
            </select>

            <select
              value={floorFilter}
              onChange={e => setFloorFilter(e.target.value)}
              className="px-2 py-1 border border-[#e1d8c6] rounded-md bg-white text-xs font-semibold"
            >
              <option value="all">All Floors</option>
              <option value="1">Floor 1 (101–107)</option>
              <option value="2">Floor 2 (201–209)</option>
            </select>

            <select
              value={sourceFilter}
              onChange={e => setSourceFilter(e.target.value)}
              className="px-2 py-1 border border-[#e1d8c6] rounded-md bg-white text-xs font-semibold"
            >
              <option value="all">All Sources</option>
              <option value="website">Website</option>
              <option value="reception">Reception</option>
              <option value="phone">Phone</option>
              <option value="corporate">Corporate</option>
              <option value="group">Group Bookings</option>
              <option value="walk_in">Walk-in</option>
            </select>

            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="px-2 py-1 border border-[#e1d8c6] rounded-md bg-white text-xs font-semibold"
            >
              <option value="all">All Statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="checked_in">Checked In</option>
              <option value="pending">Pending</option>
              <option value="blocked">Blocked</option>
              <option value="maintenance">Maintenance</option>
            </select>

            <label className="inline-flex items-center gap-1.5 font-semibold text-[#1b2a22] cursor-pointer bg-[#f3ece0]/60 px-2 py-1 rounded border border-[#e1d8c6]">
              <input
                type="checkbox"
                checked={showPending}
                onChange={e => setShowPending(e.target.checked)}
              />
              Show pending requests
            </label>

            <label className="inline-flex items-center gap-1.5 font-semibold text-[#1b2a22] cursor-pointer bg-[#f3ece0]/60 px-2 py-1 rounded border border-[#e1d8c6]">
              <input
                type="checkbox"
                checked={hideTestData}
                onChange={e => setHideTestData(e.target.checked)}
              />
              Hide test data
            </label>
          </div>
        </div>

        {/* Legend (Color + Icon + Text) */}
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#e1d8c6] text-[11px] font-semibold">
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-emerald-200 border border-emerald-500 inline-block" /> Available
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-blue-600 inline-block" /> <CheckCircle2 size={11} /> Confirmed
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-indigo-600 inline-block" /> <Users size={11} /> Group Booking
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="w-3 h-3 rounded border border-amber-500 inline-block"
              style={{ backgroundImage: "repeating-linear-gradient(45deg, #fcd34d, #fcd34d 3px, #fbbf24 3px, #fbbf24 6px)" }}
            />{" "}
            <Clock size={11} /> Pending Request
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-purple-600 inline-block" /> <UserCheck size={11} /> Checked In
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-neutral-500 inline-block" /> <Lock size={11} /> Blocked by Manager
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-orange-700 inline-block" /> <Wrench size={11} /> Maintenance
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-white ring-2 ring-red-600 inline-block" /> <AlertTriangle size={11} className="text-red-600" /> Conflict / Alert
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-rose-600 inline-block" /> 2027 Holiday
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-sky-600 inline-block" /> Take Leave (Bridge)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-3 h-3 rounded bg-amber-600 inline-block" /> 2027 Long Wknd
          </span>
        </div>
      </Card>

      <LongWeekends2027Panel
        activeStartDate={startDate}
        activeDaysCount={daysCount}
        onJumpToDate={jumpDate => {
          setStartDate(jumpDate);
          if (viewMode === "month" && daysCount < 30) {
            setDaysCount(30);
          }
        }}
      />

      {error && (
        <div className="p-3 bg-red-50 border border-red-300 text-red-800 rounded-lg text-xs font-semibold">
          {error}
        </div>
      )}

      {/* TAPE CHART VIEW */}
      {viewMode === "tape" && (
        <Card className="overflow-hidden border-[#e1d8c6]">
          <div className="overflow-x-auto" data-testid="tape-chart-container">
            <table className="w-full border-collapse text-xs min-w-[900px]">
              <thead>
                <tr className="bg-[#f8fafc] border-b border-[#e1d8c6]">
                  <th className="sticky left-0 z-20 bg-[#f8fafc] py-2 px-3 text-left font-black text-[#14307a] border-r border-[#e1d8c6] w-36 min-w-[140px]">
                    Room (16)
                  </th>
                  {dateColumns.map(d => {
                    const isToday = d === todayStr;
                    const wknd = isWeekend(d);
                    const special = getSpecialCalendarDay(d);
                    const specialVis = getSpecialDayVisuals(special);
                    const dt = new Date(`${d}T00:00:00Z`);
                    const daySummary = calendarData?.monthSummary?.[d];
                    const freeCount = daySummary?.availableRooms ?? filteredRooms.filter(
                      rm => !rm.bars.some(b => (b.checkInDate <= d && b.checkOutDate > d) || ((b as any).stayType === "hourly" && b.checkInDate === d))
                    ).length;
                    return (
                      <th
                        key={d}
                        title={special ? formatSpecialDayTooltip(special) : undefined}
                        className={`py-1.5 px-1 text-center border-r border-[#e1d8c6]/60 min-w-[66px] ${
                          specialVis
                            ? `${specialVis.headerClass}${isToday ? " ring-2 ring-inset ring-[#14307a]" : ""}`
                            : isToday
                            ? "bg-blue-100 text-[#14307a] font-black"
                            : wknd
                            ? "bg-amber-50 text-amber-900 font-bold"
                            : "text-[#6b7468] font-semibold"
                        }`}
                      >
                        <div className="text-[10px] uppercase">{dt.toLocaleDateString("en-IN", { timeZone: "UTC", weekday: "short" })}</div>
                        <div className="text-[11px]">{dt.getUTCDate()} {dt.toLocaleDateString("en-IN", { timeZone: "UTC", month: "short" })}</div>
                        {special && specialVis && (
                          <div
                            className={`mt-0.5 text-[9px] font-extrabold px-1 py-0.2 rounded truncate max-w-[64px] mx-auto ${specialVis.badgeClass}`}
                          >
                            {specialVis.tagText}
                          </div>
                        )}
                        <div
                          className={`mt-0.5 text-[9px] font-extrabold px-1 py-0.2 rounded-full inline-block ${
                            freeCount === 0
                              ? "bg-rose-100 text-rose-800"
                              : freeCount <= 3
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                          title={`${freeCount} rooms free on ${d}`}
                        >
                          {freeCount} left
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {loading && !calendarData ? (
                  <tr>
                    <td colSpan={dateColumns.length + 1} className="p-8 text-center text-[#6b7468]">
                      Loading 16-room tape chart…
                    </td>
                  </tr>
                ) : (
                  filteredRooms.map(room => (
                    <tr key={room.id} data-testid={`room-row-${room.roomNumber}`} className="border-b border-[#e1d8c6]/60 hover:bg-amber-50/20">
                      <td className="sticky left-0 z-10 bg-white py-2 px-3 border-r border-[#e1d8c6]">
                        <div className="font-black text-[#14307a]">Room {room.roomNumber}</div>
                        <div className="text-[10px] text-[#6b7468] truncate">
                          Fl {room.floor} · {room.roomTypeName}
                        </div>
                      </td>
                      {dateColumns.map((dayDate, colIdx) => {
                        const isToday = dayDate === todayStr;
                        const wknd = isWeekend(dayDate);
                        const special = getSpecialCalendarDay(dayDate);
                        const specialVis = getSpecialDayVisuals(special);

                        // Find bar starting on this day OR spanning across the very first column
                        const barStartingHere = room.bars.find(b => {
                          if (b.checkInDate === dayDate) return true;
                          if (colIdx === 0 && b.checkInDate < dayDate && b.checkOutDate > dayDate) return true;
                          return false;
                        });

                        // Check if this cell is covered by an earlier bar (don't render overlapping td? Actually we render a relative cell and let the bar span cleanly)
                        const isCovered = room.bars.some(b => b.checkInDate < dayDate && b.checkOutDate > dayDate);

                        let spanCols = 1;
                        if (barStartingHere) {
                          const effectiveStart = barStartingHere.checkInDate < dayDate ? dayDate : barStartingHere.checkInDate;
                          const totalDays = Math.max(
                            1,
                            Math.round((new Date(barStartingHere.checkOutDate).getTime() - new Date(effectiveStart).getTime()) / 86400000)
                          );
                          spanCols = Math.min(totalDays, dateColumns.length - colIdx);
                        }

                        const visuals = barStartingHere ? getBarVisuals(barStartingHere) : null;

                        return (
                          <td
                            key={dayDate}
                            onDragOver={e => e.preventDefault()}
                            onDrop={() => handleDropOnCell(room, dayDate)}
                            onClick={() => {
                              if (!isCovered && !barStartingHere) {
                                handleEmptyCellClick(room, dayDate);
                              }
                            }}
                            className={`relative h-12 border-r border-[#e1d8c6]/50 p-0.5 align-middle ${
                              isToday
                                ? "bg-blue-50/50"
                                : specialVis
                                ? specialVis.cellClass
                                : wknd
                                ? "bg-amber-50/30"
                                : "bg-emerald-50/30"
                            } ${!isCovered && !barStartingHere ? "cursor-pointer hover:bg-emerald-100/50" : ""}`}
                            title={
                              !isCovered && !barStartingHere
                                ? `Click to reserve or block Room ${room.roomNumber} on ${dayDate}${special ? ` (${special.label} · ${special.clusterTitle})` : ""}`
                                : undefined
                            }
                          >
                            {barStartingHere && visuals && (
                              <div
                                draggable={Boolean(barStartingHere.reservationId)}
                                onDragStart={() => setDraggedBar(barStartingHere)}
                                onClick={e => {
                                  e.stopPropagation();
                                  setSelectedBar({ bar: barStartingHere, room });
                                }}
                                style={{
                                  width: `calc(${spanCols * 100}% - 4px)`,
                                  ...visuals.style
                                }}
                                className={`absolute top-1 bottom-1 left-0.5 z-10 rounded-md px-1.5 py-0.5 flex flex-col justify-center cursor-pointer shadow-xs overflow-hidden ${visuals.className}`}
                                title={`${barStartingHere.guestName} · ${barStartingHere.bookingReference || visuals.label} (${barStartingHere.checkInDate} → ${barStartingHere.checkOutDate})`}
                              >
                                <div className="flex items-center gap-1 text-[10px] font-bold truncate">
                                  {(barStartingHere as any).stayType === "hourly" ? <span>⏱️</span> : visuals.icon}
                                  <span className="truncate">{barStartingHere.guestName}</span>
                                </div>
                                <div className="flex items-center gap-1 text-[9px] opacity-90 truncate">
                                  {(barStartingHere as any).stayType === "hourly" ? (
                                    <span className="font-semibold">
                                      HOURLY {(barStartingHere as any).checkInTime}–{(barStartingHere as any).checkOutTime}
                                    </span>
                                  ) : (
                                    <>
                                      {(barStartingHere as any).groupBookingId ? getSourceIcon("group") : getSourceIcon(barStartingHere.source)}
                                      <span className="uppercase font-semibold">
                                        {(barStartingHere as any).groupBookingId ? "group" : barStartingHere.source}
                                      </span>
                                      {(barStartingHere.bookingReference || (barStartingHere as any).groupCode) && (
                                        <span className="font-mono">
                                          · {barStartingHere.bookingReference || (barStartingHere as any).groupCode}
                                        </span>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* MONTH VIEW */}
      {viewMode === "month" && (
        <Card className="p-4 border-[#e1d8c6]">
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
            {Object.values(calendarData?.monthSummary || {}).map((day: MonthDaySummaryDTO) => {
              const pct = Math.min(100, Math.round((day.occupiedRooms / Math.max(1, day.totalRooms)) * 100));
              const isToday = day.date === todayStr;
              const special = getSpecialCalendarDay(day.date);
              const specialVis = getSpecialDayVisuals(special);
              return (
                <button
                  key={day.date}
                  type="button"
                  onClick={() => setSelectedMonthDay(day)}
                  title={special ? formatSpecialDayTooltip(special) : undefined}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    specialVis
                      ? `${specialVis.monthCardClass}${isToday ? " ring-2 ring-[#14307a]" : ""}`
                      : isToday
                      ? "border-[#14307a] bg-blue-50/60"
                      : "border-[#e1d8c6] bg-white hover:border-[#14307a]"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-bold">
                    <span>
                      {new Date(`${day.date}T00:00:00+05:30`).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" })}
                    </span>
                    {((day as any).alertsCount ?? day.alertCount ?? 0) > 0 && (
                      <span className="bg-red-600 text-white text-[9px] px-1.5 rounded-full font-bold">
                        {(day as any).alertsCount ?? day.alertCount}!
                      </span>
                    )}
                  </div>
                  {special && specialVis && (
                    <div
                      className={`mt-1 inline-block text-[9px] font-extrabold px-1.5 py-0.2 rounded-full max-w-full truncate ${specialVis.badgeClass}`}
                    >
                      {special.kind === "weekend" ? `${special.label} · Long Wknd` : special.label}
                    </div>
                  )}
                  <div className="text-[11px] font-bold text-[#14307a] mt-1">
                    {day.occupiedRooms}/{day.totalRooms} occupied
                  </div>
                  <div className="w-full h-1.5 bg-neutral-200 rounded-full overflow-hidden mt-1">
                    <div
                      className={`h-full ${pct >= 100 ? "bg-red-600" : pct >= 80 ? "bg-amber-500" : "bg-emerald-600"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-[#6b7468] mt-1 flex justify-between">
                    <span>Arr: {day.arrivalsCount}</span>
                    <span>Dep: {day.departuresCount}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {/* Mobile Day-by-Day Feed (<768px) */}
      <div className="md:hidden space-y-2" data-testid="mobile-calendar-feed">
        <h2 className="text-sm font-black text-[#14307a]">Daily Arrivals, Departures & Free Rooms</h2>
        {Object.values(calendarData?.monthSummary || []).slice(0, 7).map((day: MonthDaySummaryDTO) => {
          const special = getSpecialCalendarDay(day.date);
          const specialVis = getSpecialDayVisuals(special);
          return (
            <Card key={day.date} className={`p-3 border-[#e1d8c6] text-xs flex items-center justify-between ${specialVis ? specialVis.cellClass : ""}`}>
              <div>
                <div className="font-bold text-[#14307a] flex flex-wrap items-center gap-1.5">
                  <span>{day.date}</span>
                  {special && specialVis && (
                    <span className={`text-[9px] font-extrabold px-1.5 py-0.2 rounded-full ${specialVis.badgeClass}`}>
                      {special.label}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#6b7468]">
                  Arrivals: {day.arrivalsCount} · Departures: {day.departuresCount} · Free: {day.totalRooms - day.occupiedRooms}
                </div>
              </div>
              <div className="text-right">
                <div className="font-black text-sm">{day.occupiedRooms}/{day.totalRooms}</div>
                {((day as any).alertsCount ?? day.alertCount ?? 0) > 0 && (
                  <span className="text-[10px] bg-red-100 text-red-700 px-1.5 py-0.5 rounded font-bold">
                    {(day as any).alertsCount ?? day.alertCount} alert(s)
                  </span>
                )}
              </div>
            </Card>
          );
        })}
      </div>

      {/* Month Day Details Modal */}
      <Dialog
        isOpen={Boolean(selectedMonthDay)}
        onClose={() => setSelectedMonthDay(null)}
        title={`Day Details · ${selectedMonthDay?.date || ""}`}
      >
        {selectedMonthDay && (() => {
          const special = getSpecialCalendarDay(selectedMonthDay.date);
          const specialVis = getSpecialDayVisuals(special);
          return (
            <div className="space-y-3 text-xs">
              {special && specialVis && (
                <div className={`p-2.5 rounded-lg border ${specialVis.monthCardClass}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${specialVis.badgeClass}`}>
                      {specialVis.kindLabel}
                    </span>
                    <span className="text-[11px] font-bold text-[#14307a]">
                      {special.clusterRangeLabel} ({special.clusterTotalDays}d break)
                    </span>
                  </div>
                  <div className="font-black text-sm text-[#1b2a22] mt-1">
                    {special.label}
                    {special.label !== special.clusterTitle ? ` · ${special.clusterTitle} Long Weekend` : ""}
                  </div>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2 bg-blue-50 rounded-lg border border-blue-200">
                  <div className="text-[10px] font-bold text-blue-800 uppercase">Occupied</div>
                  <div className="text-lg font-black text-blue-900">{selectedMonthDay.occupiedRooms}/{selectedMonthDay.totalRooms}</div>
                </div>
                <div className="p-2 bg-emerald-50 rounded-lg border border-emerald-200">
                  <div className="text-[10px] font-bold text-emerald-800 uppercase">Arrivals</div>
                  <div className="text-lg font-black text-emerald-900">{selectedMonthDay.arrivalsCount}</div>
                </div>
                <div className="p-2 bg-amber-50 rounded-lg border border-amber-200">
                  <div className="text-[10px] font-bold text-amber-800 uppercase">Departures</div>
                  <div className="text-lg font-black text-amber-900">{selectedMonthDay.departuresCount}</div>
                </div>
              </div>
              <div>
                <div className="font-bold text-[#14307a] mb-1">Free Rooms Available ({selectedMonthDay.totalRooms - selectedMonthDay.occupiedRooms})</div>
                <div className="text-[11px] text-[#6b7468]">
                  Click Tape Chart for {selectedMonthDay.date} to assign or block specific rooms.
                </div>
              </div>
            </div>
          );
        })()}
      </Dialog>

      {/* Create Manual Reservation / Manager Block Modal */}
      <Dialog
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title={createType === "block" ? `Block Room ${createForm.roomNumber}` : `New Manual Reservation · Room ${createForm.roomNumber}`}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-3 text-xs">
          <div className="flex gap-2 border-b border-[#e1d8c6] pb-2">
            <button
              type="button"
              onClick={() => setCreateType("reservation")}
              className={`px-3 py-1.5 rounded-md font-bold cursor-pointer ${
                createType === "reservation" ? "bg-[#14307a] text-white" : "bg-neutral-100 text-neutral-700"
              }`}
            >
              Manual Reservation
            </button>
            {["owner", "manager"].includes(user?.role || "") && (
              <button
                type="button"
                onClick={() => setCreateType("block")}
                className={`px-3 py-1.5 rounded-md font-bold cursor-pointer ${
                  createType === "block" ? "bg-neutral-700 text-white" : "bg-neutral-100 text-neutral-700"
                }`}
              >
                Manager Block
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-bold text-[#6b7468] mb-1">Room *</label>
              <select
                value={createForm.roomId}
                onChange={e => {
                  const r = calendarData?.rooms.find(rm => rm.id === e.target.value);
                  setCreateForm(prev => ({ ...prev, roomId: e.target.value, roomNumber: r?.roomNumber || "" }));
                }}
                className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
              >
                {(modalRoomsStatus.length > 0 ? modalRoomsStatus : (calendarData?.rooms || []).map(r => ({ ...r, selectable: true, reason: null }))).map(r => (
                  <option key={r.id} value={r.id} disabled={r.selectable === false}>
                    {r.selectable === false
                      ? `🔒 Room ${r.roomNumber} (${r.roomTypeName}) — ${r.reason || "Unavailable"}`
                      : `Room ${r.roomNumber} (${r.roomTypeName})`}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <div>
                <label className="block font-bold text-[#6b7468] mb-1">Check-in *</label>
                <input
                  type="date"
                  required
                  value={createForm.checkInDate}
                  onChange={e => setCreateForm(prev => ({ ...prev, checkInDate: e.target.value }))}
                  className="w-full px-1.5 py-1.5 border border-[#e1d8c6] rounded bg-white"
                />
              </div>
              <div>
                <label className="block font-bold text-[#6b7468] mb-1">Check-out *</label>
                <input
                  type="date"
                  required
                  value={createForm.checkOutDate}
                  onChange={e => setCreateForm(prev => ({ ...prev, checkOutDate: e.target.value }))}
                  className="w-full px-1.5 py-1.5 border border-[#e1d8c6] rounded bg-white"
                />
              </div>
            </div>
          </div>

          {createType === "reservation" ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-[#6b7468] mb-1">Guest Name *</label>
                  <input
                    type="text"
                    required
                    value={createForm.guestName}
                    onChange={e => setCreateForm(prev => ({ ...prev, guestName: e.target.value }))}
                    className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#6b7468] mb-1">Mobile *</label>
                  <input
                    type="text"
                    required
                    value={createForm.mobile}
                    onChange={e => setCreateForm(prev => ({ ...prev, mobile: e.target.value }))}
                    className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-[#6b7468] mb-1">Email</label>
                  <input
                    type="email"
                    value={createForm.email}
                    onChange={e => setCreateForm(prev => ({ ...prev, email: e.target.value }))}
                    className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#6b7468] mb-1">Advance Paid (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={createForm.advancePaidPaise}
                    onChange={e => setCreateForm(prev => ({ ...prev, advancePaidPaise: e.target.value }))}
                    className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-[#6b7468] mb-1">Notes</label>
                <input
                  type="text"
                  value={createForm.notes}
                  onChange={e => setCreateForm(prev => ({ ...prev, notes: e.target.value }))}
                  className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block font-bold text-[#6b7468] mb-1">Block Reason *</label>
                <select
                  value={createForm.blockReason}
                  onChange={e => setCreateForm(prev => ({ ...prev, blockReason: e.target.value }))}
                  className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
                >
                  <option value="owner_use">Owner Use</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="renovation">Renovation</option>
                  <option value="event">Event</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-[#6b7468] mb-1">Note</label>
                <input
                  type="text"
                  value={createForm.blockNote}
                  onChange={e => setCreateForm(prev => ({ ...prev, blockNote: e.target.value }))}
                  className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
                />
              </div>
            </>
          )}

          {createError && (
            <div className="p-2.5 bg-red-50 border border-red-300 text-red-800 rounded-lg font-semibold flex items-center gap-2">
              <AlertTriangle size={14} /> {createError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[#e1d8c6]">
            <Button type="button" variant="secondary" onClick={() => setCreateModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createSubmitting} className="bg-[#14307a] text-white">
              {createSubmitting ? "Saving…" : createType === "block" ? "Block Room" : "Create Reservation"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Booking Bar Click Detail Modal */}
      <Dialog
        isOpen={Boolean(selectedBar)}
        onClose={() => setSelectedBar(null)}
        title={`Room ${selectedBar?.room.roomNumber || ""} · ${selectedBar?.bar.bookingReference || selectedBar?.bar.status || ""}`}
      >
        {selectedBar && (
          <div className="space-y-4 text-xs">
            <div className="bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-lg p-3 grid grid-cols-2 gap-3">
              <div>
                <div className="text-[10px] font-bold text-[#6b7468] uppercase">Guest / Reason</div>
                <div className="font-bold text-sm text-[#14307a]">{selectedBar.bar.guestName}</div>
                {selectedBar.bar.guestMobile && <div className="text-[#6b7468]">📞 {selectedBar.bar.guestMobile}</div>}
                {(selectedBar.bar as any).groupCode && (
                  <div className="mt-1 inline-block px-2 py-0.5 rounded bg-indigo-100 text-indigo-900 font-mono text-[10px] font-bold">
                    GROUP: {(selectedBar.bar as any).groupCode}
                  </div>
                )}
              </div>
              <div>
                <div className="text-[10px] font-bold text-[#6b7468] uppercase">Check-In / Reservation Details</div>
                <div className="font-bold">{selectedBar.bar.checkInDate} → {selectedBar.bar.checkOutDate} ({selectedBar.bar.nights || 1} Night{(selectedBar.bar.nights || 1) === 1 ? "" : "s"})</div>
                <div className="uppercase font-bold text-[10px] text-[#14307a]">
                  {selectedBar.bar.stayId ? "CHECKED IN (ACTIVE STAY)" : selectedBar.bar.status}
                  {selectedBar.bar.source ? ` · ${selectedBar.bar.source}` : ""}
                </div>
                {((selectedBar.bar as any).ratePerNightPaise > 0 || (selectedBar.bar as any).totalPricePaise > 0) && (
                  <div className="text-[11px] text-[#1b2a22] mt-1 font-semibold">
                    Rate: ₹{(((selectedBar.bar as any).ratePerNightPaise || (selectedBar.bar as any).totalPricePaise || 0) / 100).toLocaleString("en-IN")}/night
                    {(selectedBar.bar as any).advancePaidPaise > 0 && (
                      <span className="text-emerald-700 ml-2">
                        · Adv: ₹{(((selectedBar.bar as any).advancePaidPaise) / 100).toLocaleString("en-IN")}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {(selectedBar.bar as any).groupBookingId && (
                <Button
                  size="sm"
                  onClick={() => navigate(`/group-bookings/${(selectedBar.bar as any).groupBookingId}`)}
                  className="bg-indigo-700 hover:bg-indigo-800 text-white text-xs"
                >
                  Open Group Booking ({(selectedBar.bar as any).groupCode || "Group"})
                </Button>
              )}
              {selectedBar.bar.status === "pending" && selectedBar.bar.onlineBookingId && (
                <>
                  <Button
                    size="sm"
                    onClick={() => {
                      const b = selectedBar.bar;
                      const nights = Math.max(1, Math.round((new Date(b.checkOutDate).getTime() - new Date(b.checkInDate).getTime()) / 86400000));
                      setConfirmBooking({
                        id: b.onlineBookingId!,
                        reference: b.bookingReference || b.id,
                        guestName: b.guestName,
                        guestMobile: b.guestMobile || "",
                        checkInDate: b.checkInDate,
                        checkOutDate: b.checkOutDate,
                        nights,
                        requestedRoomTypeId: selectedBar.room.roomTypeId,
                        requestedRoomTypeName: selectedBar.room.roomTypeName,
                        quotedTotalPaise: (b as any).totalPricePaise ?? b.totalAmountPaise ?? 0,
                        advancePaidPaise: b.advancePaidPaise || 0,
                        suggestedRoomNumber: selectedBar.room.roomNumber
                      });
                    }}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white text-xs flex items-center gap-1"
                  >
                    <CheckCircle2 size={13} /> Confirm
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      const b = selectedBar.bar;
                      setCancelBooking({
                        id: b.onlineBookingId!,
                        reference: b.bookingReference || b.id,
                        guestName: b.guestName,
                        status: b.status,
                        advancePaidPaise: b.advancePaidPaise || 0
                      });
                    }}
                    className="bg-red-600 hover:bg-red-700 text-white text-xs flex items-center gap-1"
                  >
                    <XCircle size={13} /> Cancel
                  </Button>
                </>
              )}

              {selectedBar.bar.reservationId && !(selectedBar.bar as any).groupBookingId && selectedBar.bar.status === "confirmed" && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setMoveModal({
                        open: true,
                        bar: selectedBar.bar,
                        targetRoomId: selectedBar.room.id,
                        targetCheckInDate: selectedBar.bar.checkInDate,
                        targetCheckOutDate: selectedBar.bar.checkOutDate,
                        reason: "Room / date adjustment",
                        error: null,
                        submitting: false
                      })
                    }
                    className="text-xs flex items-center gap-1"
                  >
                    <ArrowRightLeft size={13} /> Move / Extend / Shorten
                  </Button>

                  {selectedBar.bar.checkInDate === todayStr && (
                    <Button
                      size="sm"
                      onClick={() =>
                        navigate("/checkin", {
                          state: {
                            reservation: {
                              id: selectedBar.bar.reservationId,
                              assignedRoomId: selectedBar.room.id,
                              assignedRoomNumber: selectedBar.room.roomNumber,
                              roomTypeId: selectedBar.room.roomTypeId,
                              ratePerNightPaise: (selectedBar.room as any).baseRatePaise,
                              advancePaise: selectedBar.bar.advancePaidPaise || 0,
                              guestName: selectedBar.bar.guestName,
                              mobile: selectedBar.bar.guestMobile,
                              checkInDate: selectedBar.bar.checkInDate,
                              checkOutDate: selectedBar.bar.checkOutDate
                            }
                          }
                        })
                      }
                      className="bg-emerald-700 text-white text-xs flex items-center gap-1"
                    >
                      <DoorOpen size={13} /> Check-in Today
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => window.print()}
                    className="text-xs flex items-center gap-1"
                  >
                    <Printer size={13} /> Print Voucher
                  </Button>
                </>
              )}

              {selectedBar.bar.blockId && ["owner", "manager"].includes(user?.role || "") && (
                <Button
                  size="sm"
                  onClick={() => handleDeleteBlock(selectedBar.bar.blockId!)}
                  className="bg-red-600 text-white text-xs flex items-center gap-1"
                >
                  <XCircle size={13} /> Remove Block
                </Button>
              )}
            </div>
          </div>
        )}
      </Dialog>

      {/* Move / Resize Booking Preview & Confirmation Modal */}
      <Dialog
        isOpen={moveModal.open}
        onClose={() => setMoveModal(prev => ({ ...prev, open: false }))}
        title={`Move Booking · ${moveModal.bar?.bookingReference || ""}`}
      >
        <form onSubmit={handleMoveSubmit} className="space-y-3 text-xs">
          <div>
            <label className="block font-bold text-[#6b7468] mb-1">Target Room *</label>
            <select
              value={moveModal.targetRoomId}
              onChange={e => setMoveModal(prev => ({ ...prev, targetRoomId: e.target.value }))}
              className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
            >
              {(calendarData?.rooms || []).map(r => (
                <option key={r.id} value={r.id}>
                  Room {r.roomNumber} ({r.roomTypeName})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-bold text-[#6b7468] mb-1">New Check-in *</label>
              <input
                type="date"
                required
                value={moveModal.targetCheckInDate}
                onChange={e => setMoveModal(prev => ({ ...prev, targetCheckInDate: e.target.value }))}
                className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
              />
            </div>
            <div>
              <label className="block font-bold text-[#6b7468] mb-1">New Check-out *</label>
              <input
                type="date"
                required
                value={moveModal.targetCheckOutDate}
                onChange={e => setMoveModal(prev => ({ ...prev, targetCheckOutDate: e.target.value }))}
                className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
              />
            </div>
          </div>
          <div>
            <label className="block font-bold text-[#6b7468] mb-1">Audit Reason *</label>
            <input
              type="text"
              required
              value={moveModal.reason}
              onChange={e => setMoveModal(prev => ({ ...prev, reason: e.target.value }))}
              className="w-full px-2 py-1.5 border border-[#e1d8c6] rounded bg-white"
            />
          </div>
          {moveModal.error && (
            <div className="p-2.5 bg-red-50 border border-red-300 text-red-800 rounded-lg font-semibold">
              {moveModal.error}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-[#e1d8c6]">
            <Button type="button" variant="secondary" onClick={() => setMoveModal(prev => ({ ...prev, open: false }))}>
              Cancel
            </Button>
            <Button type="submit" disabled={moveModal.submitting} className="bg-[#14307a] text-white">
              {moveModal.submitting ? "Moving…" : "Confirm Move"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Confirm & Cancel Modals */}
      <ConfirmBookingModal
        open={Boolean(confirmBooking)}
        booking={confirmBooking}
        onClose={() => setConfirmBooking(null)}
        onConfirmed={async result => {
          setConfirmBooking(null);
          setSelectedBar(null);
          await loadCalendar();
          setSummaryModal({
            open: true,
            summary: result.summary,
            alerts: result.alerts || []
          });
        }}
      />

      <CancelBookingModal
        open={Boolean(cancelBooking)}
        booking={cancelBooking}
        onClose={() => setCancelBooking(null)}
        onCancelled={async result => {
          setCancelBooking(null);
          setSelectedBar(null);
          await loadCalendar();
          setSummaryModal({
            open: true,
            summary: result.summary,
            alerts: result.alerts || []
          });
        }}
      />

      <PostActionSummaryModal
        open={summaryModal.open}
        summary={summaryModal.summary}
        alerts={summaryModal.alerts}
        onClose={() => setSummaryModal(prev => ({ ...prev, open: false }))}
      />

      <DateAlertsDrawer
        open={alertsDrawerOpen}
        alerts={calendarData?.alerts || []}
        onClose={() => setAlertsDrawerOpen(false)}
        onRefresh={loadCalendar}
      />
    </div>
  );
};

export default CalendarPage;
