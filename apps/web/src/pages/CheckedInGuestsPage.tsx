import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CheckedInGroupItemDTO,
  CheckedInIndividualItemDTO,
  CheckedInListResponseDTO,
  InvoiceDTO,
  RoomDTO,
  TodayArrivalItemDTO,
  formatPaiseToINR
} from "@coastal-view/shared";
import { useAuth } from "../context/AuthContext";
import { useSearch } from "../context/SearchContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { StatTile } from "../components/ui/Tiles";
import { ExtendOrMoveModal } from "../components/ui/ExtendOrMoveModal";
import { CheckOutModal } from "../components/ui/CheckOutModal";
import { FinalInvoiceModal } from "../components/ui/FinalInvoiceModal";
import { EditCheckedInStayModal } from "../components/EditCheckedInStayModal";
import { EditCheckedInGroupModal } from "../components/EditCheckedInGroupModal";
import {
  ArrowLeft,
  ArrowRightLeft,
  BedDouble,
  CalendarCheck2,
  ChevronDown,
  ChevronUp,
  Edit2,
  LogIn,
  Receipt,
  RefreshCw,
  Search,
  UserCheck,
  Users
} from "lucide-react";

export const CheckedInGuestsPage: React.FC = () => {
  const { user } = useAuth();
  const { searchQuery } = useSearch();
  const navigate = useNavigate();

  const canEditTariff = user?.role === "owner" || user?.role === "manager";

  const [data, setData] = useState<CheckedInListResponseDTO | null>(null);
  const [rooms, setRooms] = useState<RoomDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<"all" | "today" | "individual" | "group">("all");
  const [localSearch, setLocalSearch] = useState("");
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [onlyWithoutGst, setOnlyWithoutGst] = useState(false);
  const [onlyHourly, setOnlyHourly] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  // Modals
  const [editingStay, setEditingStay] = useState<CheckedInIndividualItemDTO | null>(null);
  const [editingGroup, setEditingGroup] = useState<CheckedInGroupItemDTO | null>(null);
  const [extendRoom, setExtendRoom] = useState<RoomDTO | null>(null);
  const [checkoutRoomNumber, setCheckoutRoomNumber] = useState<string | null>(null);
  const [finalInvoice, setFinalInvoice] = useState<InvoiceDTO | null>(null);

  const fetchCheckedIn = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [listRes, roomsRes] = await Promise.all([
        fetch("/api/v1/checkin/checked-in", { credentials: "include" }),
        fetch("/api/v1/rooms", { credentials: "include" })
      ]);
      if (!listRes.ok) {
        const errBody = await listRes.json().catch(() => ({}));
        throw new Error(errBody.error || "Failed to load checked-in guest list.");
      }
      const listJson: CheckedInListResponseDTO = await listRes.json();
      setData(listJson);
      if (roomsRes.ok) {
        const roomsJson = await roomsRes.json();
        setRooms(roomsJson.rooms || []);
      }
    } catch (err: any) {
      setError(err.message || "Unable to fetch checked-in guests.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCheckedIn();
  }, [fetchCheckedIn]);

  const effectiveSearch = (localSearch || searchQuery || "").trim().toLowerCase();

  const filteredIndividual = useMemo(() => {
    if (!data || activeTab === "group") return [];
    return data.individual.filter(item => {
      if (activeTab === "today" && !item.isTodayCheckIn) return false;
      if (onlyOverdue && !item.overdue) return false;
      if (onlyWithoutGst && !item.isWithoutGst) return false;
      if (onlyHourly && item.stayType !== "hourly") return false;
      if (!effectiveSearch) return true;
      return (
        item.roomNumber.toLowerCase().includes(effectiveSearch) ||
        item.roomTypeName.toLowerCase().includes(effectiveSearch) ||
        (item.bookingReference || "").toLowerCase().includes(effectiveSearch) ||
        (item.remarks || "").toLowerCase().includes(effectiveSearch) ||
        item.occupants.some(
          o =>
            o.fullName.toLowerCase().includes(effectiveSearch) ||
            o.mobile.toLowerCase().includes(effectiveSearch) ||
            (o.email || "").toLowerCase().includes(effectiveSearch) ||
            (o.idNumberMasked || "").toLowerCase().includes(effectiveSearch)
        )
      );
    });
  }, [data, activeTab, onlyOverdue, onlyWithoutGst, onlyHourly, effectiveSearch]);

  const filteredGroups = useMemo(() => {
    if (!data || activeTab === "individual" || onlyHourly) return [];
    return data.groups.filter(grp => {
      if (activeTab === "today" && !grp.isTodayCheckIn) return false;
      if (onlyWithoutGst && !grp.isWithoutGst) return false;
      if (onlyOverdue) {
        const outMs = Date.parse(String(grp.checkOutAt || ""));
        if (Number.isNaN(outMs) || Date.now() <= outMs) return false;
      }
      if (!effectiveSearch) return true;
      return (
        grp.groupCode.toLowerCase().includes(effectiveSearch) ||
        grp.groupName.toLowerCase().includes(effectiveSearch) ||
        grp.leadGuest.fullName.toLowerCase().includes(effectiveSearch) ||
        grp.leadGuest.mobile.toLowerCase().includes(effectiveSearch) ||
        (grp.company?.name || "").toLowerCase().includes(effectiveSearch) ||
        (grp.notes || "").toLowerCase().includes(effectiveSearch) ||
        grp.rooms.some(r => r.roomNumber.toLowerCase().includes(effectiveSearch)) ||
        grp.guests.some(
          g =>
            g.fullName.toLowerCase().includes(effectiveSearch) ||
            (g.mobile || "").toLowerCase().includes(effectiveSearch) ||
            (g.idNumberMasked || "").toLowerCase().includes(effectiveSearch)
        )
      );
    });
  }, [data, activeTab, onlyOverdue, onlyWithoutGst, onlyHourly, effectiveSearch]);

  const filteredTodayArrivals = useMemo(() => {
    if (!data) return [];
    return (data.todayArrivals || []).filter(item => {
      if (!effectiveSearch) return true;
      return (
        item.guestName.toLowerCase().includes(effectiveSearch) ||
        item.mobile.toLowerCase().includes(effectiveSearch) ||
        (item.bookingReference || "").toLowerCase().includes(effectiveSearch) ||
        item.roomNumbers.some(rn => rn.toLowerCase().includes(effectiveSearch))
      );
    });
  }, [data, effectiveSearch]);

  const todayCheckInNamesSummary = useMemo(() => {
    if (!data) return [];
    const entries: Array<{ key: string; name: string; rooms: string; state: "Checked In" | "Expected (Calendar)" }> = [];
    for (const item of data.individual) {
      if (!item.isTodayCheckIn) continue;
      entries.push({
        key: `in_ind_${item.stayId}`,
        name: item.leadGuest?.fullName || "Guest",
        rooms: `Room ${item.roomNumber}`,
        state: "Checked In"
      });
    }
    for (const grp of data.groups) {
      if (!grp.isTodayCheckIn) continue;
      entries.push({
        key: `in_grp_${grp.groupBookingId}`,
        name: grp.groupName || grp.leadGuest.fullName,
        rooms: `Rooms ${grp.rooms.map(r => r.roomNumber).join(", ")}`,
        state: "Checked In"
      });
    }
    for (const arr of data.todayArrivals || []) {
      entries.push({
        key: `exp_${arr.id}`,
        name: arr.guestName,
        rooms: `Room ${arr.roomNumbers.join(", ")}`,
        state: "Expected (Calendar)"
      });
    }
    return entries;
  }, [data]);

  const handleOpenArrivalCheckin = (arr: TodayArrivalItemDTO) => {
    if (arr.kind === "group" && arr.groupBookingId) {
      navigate(`/group-bookings/${arr.groupBookingId}`);
      return;
    }
    if (arr.kind === "online" && arr.onlineBookingId && !arr.reservationId) {
      navigate(`/online-bookings/review/${arr.onlineBookingId}`);
      return;
    }
    navigate("/checkin", {
      state: {
        reservation: {
          id: arr.reservationId,
          assignedRoomId: arr.assignedRoomId || undefined,
          guestName: arr.guestName,
          mobile: arr.mobile,
          email: arr.email || "",
          checkInDate: arr.checkInDate,
          checkOutDate: arr.checkOutDate,
          checkInTime: arr.checkInTime || undefined,
          checkOutTime: arr.checkOutTime || undefined,
          advancePaise: arr.advancePaidPaise || 0,
          adultsCount: arr.adultsCount || 2,
          childrenCount: arr.childrenCount || 0,
          ratePerNightPaise: arr.ratePerNightPaise,
          gstRateMode: arr.gstRateMode || "auto",
          gstRatePercent: arr.gstRatePercent ?? 5,
          roomTypeId: arr.roomTypeId || undefined,
          roomTypeName: arr.roomTypeNames[0] || undefined
        }
      }
    });
  };

  const toggleGroupExpand = (id: string) => {
    setExpandedGroups(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const formatShortDate = (isoOrDate?: string | null) => {
    if (!isoOrDate) return "—";
    return String(isoOrDate).slice(0, 10);
  };

  const openExtendMoveForStay = (item: CheckedInIndividualItemDTO) => {
    const matchedRoom = rooms.find(r => r.id === item.roomId || r.roomNumber === item.roomNumber);
    if (matchedRoom) {
      setExtendRoom(matchedRoom);
      return;
    }
    setExtendRoom({
      id: item.roomId,
      roomNumber: item.roomNumber,
      floor: item.floor,
      roomTypeId: "",
      roomTypeName: item.roomTypeName,
      status: "occupied",
      baseRatePaise: item.rentPerNightPaise,
      currentStay: {
        stayId: item.stayId,
        id: item.stayId,
        guestName: item.leadGuest?.fullName || "Guest",
        mobile: item.leadGuest?.mobile || "",
        checkInDate: item.checkInDate,
        checkOutDate: item.checkOutDate,
        checkOutTime: item.lateCheckoutTime || "09:30",
        lateCheckOutTime: item.lateCheckoutTime || null,
        stayType: item.stayType,
        nights: item.nights,
        folioBalancePaise: item.folioBalancePaise
      }
    });
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="secondary" size="sm" onClick={() => navigate("/")} className="flex items-center gap-1">
            <ArrowLeft size={14} /> Dashboard
          </Button>
          <div>
            <h1 className="text-xl md:text-2xl font-extrabold text-[#14307a] flex items-center gap-2">
              <UserCheck size={22} />
              <span>Checked-In Guest List (Individual & Group)</span>
            </h1>
            <p className="text-xs text-[#6b7468]">
              View in-house guests currently checked in across all rooms and edit guest, ID, GST, or stay details live.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="secondary"
            size="sm"
            onClick={fetchCheckedIn}
            disabled={loading}
            className="flex items-center gap-1.5"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            <span>Refresh</span>
          </Button>
          <Button variant="primary" size="sm" onClick={() => navigate("/checkin")}>
            + New Check-In
          </Button>
        </div>
      </div>

      {banner && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-2">
          <span>{banner}</span>
          <button type="button" onClick={() => setBanner(null)} className="font-bold cursor-pointer">✕</button>
        </div>
      )}

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-xl text-xs font-semibold">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatTile label="Active Stays" value={data.summary.totalActiveStays} />
          <div
            role="button"
            tabIndex={0}
            onClick={() => setActiveTab("today")}
            onKeyDown={e => e.key === "Enter" && setActiveTab("today")}
            className="cursor-pointer transition-transform hover:scale-[1.01]"
            title="Click to view Today's Check-In list from database & calendar"
          >
            <StatTile
              label={`Today's Check-In (${data.summary.todayIstDate})`}
              value={data.summary.todayCheckedInCount + data.summary.todayPendingArrivalsCount}
              subtext={`${data.summary.todayCheckedInCount} checked in · ${data.summary.todayPendingArrivalsCount} pending`}
            />
          </div>
          <StatTile label="Individual Rooms" value={data.summary.individualCount} />
          <StatTile
            label="Group Bookings"
            value={data.summary.groupCount}
            subtext={`${data.summary.totalGroupRoomsCheckedIn} group rooms checked in`}
          />
          <StatTile label="In-House Pax" value={data.summary.totalGuestsInHouse} />
          <StatTile label="Without GST" value={data.summary.withoutGstCount} subtext={`${data.summary.overdueCount} overdue`} />
        </div>
      )}

      {/* Filter & Search Bar */}
      <Card className="p-3.5 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Tabs */}
          <div className="inline-flex flex-wrap rounded-xl border border-[#e1d8c6] bg-[#f8f5ef] p-1 gap-1 self-start">
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                activeTab === "all" ? "bg-[#14307a] text-white shadow-xs" : "text-[#6b7468] hover:text-[#14307a]"
              }`}
            >
              All ({data ? data.individual.length + data.groups.length : 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("today")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
                activeTab === "today"
                  ? "bg-emerald-700 text-white shadow-xs"
                  : "text-emerald-800 bg-emerald-50/70 hover:bg-emerald-100"
              }`}
            >
              <CalendarCheck2 size={13} />
              <span>
                Today's Check-In (
                {data
                  ? data.summary.todayCheckedInCount + data.summary.todayPendingArrivalsCount
                  : 0}
                )
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("individual")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                activeTab === "individual"
                  ? "bg-[#14307a] text-white shadow-xs"
                  : "text-[#6b7468] hover:text-[#14307a]"
              }`}
            >
              Individual ({data ? data.individual.length : 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("group")}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                activeTab === "group" ? "bg-[#14307a] text-white shadow-xs" : "text-[#6b7468] hover:text-[#14307a]"
              }`}
            >
              Group ({data ? data.groups.length : 0})
            </button>
          </div>

          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6b7468]" />
            <input
              type="text"
              placeholder="Search name, mobile, room # (e.g. 101), or GRP code..."
              value={localSearch}
              onChange={e => setLocalSearch(e.target.value)}
              className="w-full pl-9 pr-8 py-2 text-xs bg-[#faf8f4] border border-[#e1d8c6] rounded-xl focus:outline-hidden focus:bg-white focus:border-[#14307a]"
            />
            {localSearch && (
              <button
                type="button"
                onClick={() => setLocalSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Quick Toggle Filters */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setOnlyOverdue(v => !v)}
            className={`px-3 py-1 rounded-full font-semibold border cursor-pointer ${
              onlyOverdue
                ? "bg-red-600 text-white border-red-600"
                : "bg-white text-[#6b7468] border-[#e1d8c6] hover:border-red-400"
            }`}
          >
            Overdue Only
          </button>
          <button
            type="button"
            onClick={() => setOnlyWithoutGst(v => !v)}
            className={`px-3 py-1 rounded-full font-semibold border cursor-pointer ${
              onlyWithoutGst
                ? "bg-amber-600 text-white border-amber-600"
                : "bg-white text-[#6b7468] border-[#e1d8c6] hover:border-amber-400"
            }`}
          >
            Without GST Only
          </button>
          <button
            type="button"
            onClick={() => setOnlyHourly(v => !v)}
            className={`px-3 py-1 rounded-full font-semibold border cursor-pointer ${
              onlyHourly
                ? "bg-[#14307a] text-white border-[#14307a]"
                : "bg-white text-[#6b7468] border-[#e1d8c6] hover:border-[#14307a]"
            }`}
          >
            Hourly Stays Only
          </button>
        </div>
      </Card>

      {loading && !data ? (
        <Card className="p-8 text-center text-sm text-[#6b7468]">Loading checked-in guests...</Card>
      ) : (
        <div className="space-y-6">
          {/* TODAY'S CHECK-IN NAMES BANNER & CALENDAR/DATABASE ARRIVALS */}
          {activeTab === "today" && data && (
            <>
              <Card className="p-4 border border-emerald-300 bg-emerald-50/40 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-extrabold text-emerald-900 flex items-center gap-2">
                    <CalendarCheck2 size={16} />
                    <span>
                      Today&apos;s Check-In Guest Names ({data.summary.todayIstDate}) — Database &amp; Calendar
                    </span>
                  </h2>
                  <span className="text-[11px] font-semibold text-emerald-800">
                    {data.summary.todayCheckedInCount} Checked In · {data.summary.todayPendingArrivalsCount} Expected on Calendar
                  </span>
                </div>
                {todayCheckInNamesSummary.length === 0 ? (
                  <p className="text-xs text-[#6b7468]">No check-ins or arrivals scheduled for today ({data.summary.todayIstDate}).</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {todayCheckInNamesSummary.map(entry => (
                      <span
                        key={entry.key}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${
                          entry.state === "Checked In"
                            ? "bg-white border-emerald-300 text-[#14307a]"
                            : "bg-amber-50 border-amber-300 text-amber-900"
                        }`}
                      >
                        <span>{entry.name}</span>
                        <span className="text-[10px] font-normal text-[#6b7468]">({entry.rooms})</span>
                        <span
                          className={`text-[9px] uppercase px-1.5 py-0.5 rounded-full font-extrabold ${
                            entry.state === "Checked In"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-200/80 text-amber-900"
                          }`}
                        >
                          {entry.state === "Checked In" ? "Checked In" : "Pending"}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </Card>

              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold uppercase tracking-wider text-amber-900 flex items-center gap-2">
                    <LogIn size={16} />
                    <span>Expected Today from Calendar &amp; Reservations ({filteredTodayArrivals.length})</span>
                  </h2>
                </div>

                {filteredTodayArrivals.length === 0 ? (
                  <Card className="p-4 text-center text-xs text-[#6b7468]">
                    All scheduled check-ins from today&apos;s calendar have already checked in (or none pending).
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {filteredTodayArrivals.map(arr => (
                      <Card key={arr.id} className="p-4 space-y-2.5 border border-amber-200 bg-amber-50/20">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="bg-amber-600 text-white text-xs font-extrabold px-2.5 py-0.5 rounded-full">
                              Room {arr.roomNumbers.join(", ")}
                            </span>
                            <span className="text-[10px] font-bold bg-blue-100 text-[#14307a] px-2 py-0.5 rounded-full uppercase">
                              {arr.kind}
                            </span>
                            <span className="text-[10px] font-bold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full uppercase">
                              {arr.status.replace(/_/g, " ")}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-[#6b7468]">
                            {arr.bookingReference || arr.source.toUpperCase()}
                          </span>
                        </div>

                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="text-base font-extrabold text-[#14307a]">{arr.guestName}</h3>
                            <p className="text-xs text-[#6b7468]">
                              📞 <strong className="text-[#1b2a22]">{arr.mobile || "No mobile"}</strong>
                              {arr.email ? ` · ✉️ ${arr.email}` : ""}
                            </p>
                            <p className="text-[11px] text-[#6b7468] mt-0.5">
                              {arr.roomTypeNames.join(", ")} · {arr.checkInDate} → {arr.checkOutDate} ({arr.nights}N) ·{" "}
                              <strong>{arr.paxCount} Pax</strong>
                            </p>
                          </div>
                          <div className="text-right text-xs">
                            <div className="font-bold text-[#14307a]">
                              Est: {formatPaiseToINR(arr.estimatedTotalPaise)}
                            </div>
                            {arr.advancePaidPaise > 0 && (
                              <div className="text-[11px] text-emerald-700">
                                Adv: {formatPaiseToINR(arr.advancePaidPaise)}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="pt-2 border-t border-amber-200/70 flex justify-end">
                          <Button
                            variant="primary"
                            size="sm"
                            onClick={() => handleOpenArrivalCheckin(arr)}
                            className="flex items-center gap-1"
                          >
                            <LogIn size={13} />
                            <span>
                              {arr.kind === "group"
                                ? "Open / Check In Group"
                                : arr.kind === "online" && !arr.reservationId
                                  ? "Review / Assign Online Booking"
                                  : "Check In Now"}
                            </span>
                          </Button>
                        </div>
                      </Card>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {/* INDIVIDUAL CHECKED-IN SECTION */}
          {activeTab !== "group" && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#14307a] flex items-center gap-2">
                  <BedDouble size={16} />
                  <span>Individual Checked-In Guests ({filteredIndividual.length})</span>
                </h2>
              </div>

              {filteredIndividual.length === 0 ? (
                <Card className="p-6 text-center text-xs text-[#6b7468]">
                  No individual checked-in guests match your current filter.
                </Card>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                  {filteredIndividual.map(item => (
                    <Card
                      key={item.stayId}
                      className={`p-4 space-y-3 border ${
                        item.overdue ? "border-red-300 bg-red-50/20" : "border-[#e1d8c6]"
                      }`}
                    >
                      {/* Top row badges */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="bg-[#14307a] text-white text-xs font-extrabold px-2.5 py-0.5 rounded-full">
                            Room {item.roomNumber}
                          </span>
                          <span className="text-[10px] font-bold bg-blue-100 text-[#14307a] px-2 py-0.5 rounded-full">
                            INDIVIDUAL
                          </span>
                          <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full uppercase">
                            {item.stayType}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              item.isWithoutGst
                                ? "bg-amber-100 text-amber-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {item.isWithoutGst
                              ? "Without GST"
                              : `With GST (${item.gstPercent}%)`}
                          </span>
                          {item.overdue && (
                            <span className="text-[10px] font-extrabold bg-red-600 text-white px-2 py-0.5 rounded-full">
                              OVERDUE
                            </span>
                          )}
                          {item.siblingRoomNumbers && item.siblingRoomNumbers.length > 0 && (
                            <span className="text-[10px] font-semibold bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full">
                              Linked w/ Room {item.siblingRoomNumbers.join(", ")}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-[#6b7468]">
                          {item.bookingReference || item.stayType.toUpperCase()}
                        </span>
                      </div>

                      {/* Lead Guest Info */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-base font-extrabold text-[#14307a]">
                            {item.leadGuest?.fullName || "Guest"}
                          </h3>
                          <p className="text-xs text-[#6b7468]">
                            📞 <strong className="text-[#1b2a22]">{item.leadGuest?.mobile || "No mobile"}</strong>
                            {item.leadGuest?.email ? ` · ✉️ ${item.leadGuest.email}` : ""}
                            {item.leadGuest?.age ? ` · Age ${item.leadGuest.age}` : ""}
                          </p>
                          <p className="text-[11px] text-[#6b7468] mt-0.5">
                            {item.roomTypeName} (Floor {item.floor}) ·{" "}
                            {item.checkInDate} → {item.checkOutDate}{" "}
                            {item.stayType === "hourly"
                              ? `(${item.hoursBooked || 3}h)`
                              : `(${item.nights}N)`}
                          </p>
                        </div>

                        <div className="text-right text-xs">
                          <div className="font-bold text-[#14307a]">
                            Total: {formatPaiseToINR(item.folioTotalPaise)}
                          </div>
                          <div className="text-[11px] text-emerald-700">
                            Paid: {formatPaiseToINR(item.folioPaidPaise)}
                          </div>
                          <div className="text-[11px] font-bold text-amber-700">
                            Balance: {formatPaiseToINR(item.folioBalancePaise)}
                          </div>
                        </div>
                      </div>

                      {/* Occupants Chips */}
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {item.occupants.map(occ => (
                          <span
                            key={occ.occupantId}
                            className="inline-flex items-center gap-1 text-[11px] bg-[#faf8f4] border border-[#e1d8c6] px-2 py-0.5 rounded-lg"
                          >
                            <span className="font-semibold text-[#1b2a22]">{occ.fullName}</span>
                            <span className="text-[#6b7468]">({occ.role})</span>
                            {occ.idNumberMasked && (
                              <span className="text-emerald-700 font-mono text-[10px]">
                                {occ.idType ? `${occ.idType}: ` : ""}
                                {occ.idNumberMasked}
                              </span>
                            )}
                          </span>
                        ))}
                      </div>

                      {item.remarks && (
                        <p className="text-[11px] text-[#6b7468] bg-amber-50/50 border border-amber-200/70 rounded-lg px-2.5 py-1.5">
                          <strong>Note:</strong> {item.remarks}
                        </p>
                      )}

                      {/* Actions */}
                      <div className="pt-2 border-t border-[#e1d8c6]/70 flex flex-wrap gap-2">
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => setEditingStay(item)}
                          className="flex items-center gap-1"
                        >
                          <Edit2 size={13} /> Edit Guest & Stay
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openExtendMoveForStay(item)}
                          className="flex items-center gap-1"
                        >
                          <ArrowRightLeft size={13} /> Extend / Move
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setCheckoutRoomNumber(item.roomNumber)}
                          className="flex items-center gap-1"
                        >
                          <Receipt size={13} /> Check Out
                        </Button>
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* GROUP CHECKED-IN SECTION */}
          {activeTab !== "individual" && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold uppercase tracking-wider text-[#14307a] flex items-center gap-2">
                  <Users size={16} />
                  <span>Group Checked-In Bookings ({filteredGroups.length})</span>
                </h2>
              </div>

              {filteredGroups.length === 0 ? (
                <Card className="p-6 text-center text-xs text-[#6b7468]">
                  No group checked-in bookings match your current filter.
                </Card>
              ) : (
                <div className="space-y-3.5">
                  {filteredGroups.map(grp => {
                    const isExpanded = Boolean(expandedGroups[grp.groupBookingId]);
                    return (
                      <Card key={grp.groupBookingId} className="p-4 space-y-3 border border-[#e1d8c6]">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="bg-purple-100 text-purple-900 font-extrabold text-xs px-2.5 py-0.5 rounded-full">
                                {grp.groupCode}
                              </span>
                              <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                                {grp.status.replace("_", " ").toUpperCase()}
                              </span>
                              <span className="text-[10px] font-bold bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full">
                                GROUP · {grp.checkedInRoomsCount}/{grp.totalRoomLines} ROOMS
                              </span>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                  grp.isWithoutGst
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                {grp.isWithoutGst ? "Without GST" : "With GST"}
                              </span>
                            </div>

                            <h3 className="text-base font-extrabold text-[#14307a]">
                              {grp.groupName}
                            </h3>
                            <p className="text-xs text-[#6b7468]">
                              Lead: <strong className="text-[#1b2a22]">{grp.leadGuest.fullName}</strong> · 📞{" "}
                              {grp.leadGuest.mobile || "N/A"}
                              {grp.company?.name ? ` · 🏢 ${grp.company.name}` : ""}
                            </p>
                            <p className="text-[11px] text-[#6b7468]">
                              {formatShortDate(grp.checkInAt)} → {formatShortDate(grp.checkOutAt)} ·{" "}
                              <strong>{grp.totalPax} Pax</strong> · Rooms:{" "}
                              <strong className="text-[#14307a]">
                                {grp.rooms.map(r => r.roomNumber).join(", ")}
                              </strong>
                            </p>
                          </div>

                          <div className="text-right text-xs">
                            <div className="font-bold text-[#14307a]">
                              Total: {formatPaiseToINR(grp.grandTotalPaise)}
                            </div>
                            <div className="text-[11px] text-emerald-700">
                              Advance: {formatPaiseToINR(grp.advancePaidPaise)}
                            </div>
                            <div className="text-[11px] font-bold text-amber-700">
                              Balance: {formatPaiseToINR(grp.balanceDuePaise)}
                            </div>
                          </div>
                        </div>

                        {grp.notes && (
                          <p className="text-[11px] text-[#6b7468] bg-amber-50/50 border border-amber-200/70 rounded-lg px-2.5 py-1.5">
                            <strong>Group Note:</strong> {grp.notes}
                          </p>
                        )}

                        <div className="pt-2 border-t border-[#e1d8c6]/70 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() => setEditingGroup(grp)}
                              className="flex items-center gap-1"
                            >
                              <Edit2 size={13} /> Edit Group & Guests
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => navigate(`/group-bookings/${grp.groupBookingId}`)}
                            >
                              Open Group Details
                            </Button>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleGroupExpand(grp.groupBookingId)}
                            className="text-xs font-bold text-[#14307a] hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp size={14} /> Hide Rooms & Guests
                              </>
                            ) : (
                              <>
                                <ChevronDown size={14} /> Show Rooms & Guests ({grp.guests.length})
                              </>
                            )}
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="pt-2 border-t border-dashed border-[#e1d8c6] grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                            <div className="space-y-1.5">
                              <h4 className="font-bold text-[#14307a] uppercase text-[11px]">
                                Assigned Rooms ({grp.rooms.length})
                              </h4>
                              {grp.rooms.map(r => (
                                <div
                                  key={r.roomLineId}
                                  className="rounded-lg bg-[#faf8f4] border border-[#e1d8c6] px-2.5 py-1.5 flex items-center justify-between"
                                >
                                  <div>
                                    <span className="font-bold text-[#14307a]">Room {r.roomNumber}</span>{" "}
                                    <span className="text-[#6b7468]">({r.roomTypeName})</span>
                                    {r.roomNote && (
                                      <p className="text-[10px] text-[#6b7468]">{r.roomNote}</p>
                                    )}
                                  </div>
                                  <div className="text-right">
                                    <span className="font-semibold">
                                      {formatPaiseToINR(r.appliedRatePaise)}/N
                                    </span>
                                    <span className="block text-[10px] uppercase text-emerald-700 font-bold">
                                      {r.status.replace("_", " ")}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>

                            <div className="space-y-1.5">
                              <h4 className="font-bold text-[#14307a] uppercase text-[11px]">
                                Rooming List Guests ({grp.guests.length})
                              </h4>
                              {grp.guests.length === 0 ? (
                                <p className="text-[11px] text-[#6b7468]">No named guests recorded yet.</p>
                              ) : (
                                grp.guests.map(g => (
                                  <div
                                    key={g.id}
                                    className="rounded-lg bg-[#faf8f4] border border-[#e1d8c6] px-2.5 py-1.5 flex items-center justify-between gap-2"
                                  >
                                    <div>
                                      <span className="font-bold text-[#1b2a22]">{g.fullName}</span>
                                      {g.isLead && (
                                        <span className="ml-1.5 text-[9px] bg-[#14307a] text-white px-1.5 py-0.5 rounded-full font-bold">
                                          LEAD
                                        </span>
                                      )}
                                      {g.roomNumber && (
                                        <span className="ml-1.5 text-[10px] text-[#14307a] font-semibold">
                                          Room {g.roomNumber}
                                        </span>
                                      )}
                                      <p className="text-[10px] text-[#6b7468]">
                                        {g.mobile || "No mobile"}
                                        {g.idNumberMasked ? ` · ${g.idType || "ID"}: ${g.idNumberMasked}` : ""}
                                      </p>
                                    </div>
                                    <span className="text-[10px] uppercase font-bold text-[#6b7468]">
                                      {g.guestCategory}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          </div>
                        )}
                      </Card>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Edit Individual Modal */}
      <EditCheckedInStayModal
        isOpen={Boolean(editingStay)}
        stay={editingStay}
        canEditTariff={Boolean(canEditTariff)}
        onClose={() => setEditingStay(null)}
        onSaved={(_updated, msg) => {
          setEditingStay(null);
          setBanner(msg);
          fetchCheckedIn();
        }}
      />

      {/* Edit Group Modal */}
      <EditCheckedInGroupModal
        isOpen={Boolean(editingGroup)}
        group={editingGroup}
        onClose={() => setEditingGroup(null)}
        onSaved={(msg, keepOpen) => {
          if (!keepOpen) setEditingGroup(null);
          setBanner(msg);
          fetchCheckedIn();
        }}
      />

      {/* Extend / Move Room Modal */}
      <ExtendOrMoveModal
        isOpen={Boolean(extendRoom)}
        room={extendRoom}
        onClose={() => setExtendRoom(null)}
        onSuccess={msg => {
          setExtendRoom(null);
          setBanner(msg);
          fetchCheckedIn();
        }}
        onOpenCheckout={rn => {
          setExtendRoom(null);
          setCheckoutRoomNumber(rn);
        }}
      />

      {/* Check-Out Modal */}
      <CheckOutModal
        isOpen={Boolean(checkoutRoomNumber)}
        initialRoomNumber={checkoutRoomNumber || undefined}
        onClose={() => setCheckoutRoomNumber(null)}
        onBillSettled={inv => {
          setCheckoutRoomNumber(null);
          setFinalInvoice(inv);
          setBanner(`Checked out Room ${checkoutRoomNumber} (${inv.invoiceNumber}).`);
          fetchCheckedIn();
        }}
      />

      {/* Final Invoice Modal */}
      <FinalInvoiceModal
        isOpen={Boolean(finalInvoice)}
        invoice={finalInvoice}
        onClose={() => setFinalInvoice(null)}
      />
    </div>
  );
};
