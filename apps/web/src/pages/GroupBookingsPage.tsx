import React, { useEffect, useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import {
  GroupBillToType,
  GroupDiscountType,
  GroupPriceSummary,
  GroupPurpose,
  GroupSource,
  GstRateMode,
  INDIAN_GST_STATES,
  parseGstOverridePercent,
  validateGstin
} from "@coastal-view/shared";
import { Users, Plus, Search, Download, Sparkles, Check, ChevronRight, ChevronLeft, AlertTriangle, XCircle, Trash2, EyeOff, RotateCcw } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { CancelGroupBookingModal, CancelGroupTarget } from "../components/CancelGroupBookingModal";
import { DeleteBookingConfirmModal, DeleteBookingTarget } from "../components/DeleteBookingConfirmModal";
import { ExcludeFromReportModal, ExcludeFromReportTarget } from "../components/ExcludeFromReportModal";
import { GstToggleControl } from "../components/ui/GstToggleControl";

function fmtRs(paise: number): string {
  return `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface WizardRoomLine {
  roomId: string;
  roomNumber: string;
  roomTypeId: string;
  roomTypeName: string;
  isDriverRoom: boolean;
  checkInAt: string;
  checkOutAt: string;
  adultsCount: number;
  childrenCount: number;
  extraBed: boolean;
  extraBedChargePaise: number;
  mealPlan: "none" | "breakfast" | "half_board" | "full_board";
  appliedRatePaise: number;
  standardRatePaise: number;
  discountPaise: number;
  roomNote: string;
}

interface WizardGuestLine {
  roomId: string;
  fullName: string;
  age?: number;
  guestCategory: "adult" | "child" | "infant";
  relation: string;
  idType: string;
  idNumber: string;
  isForeignNational: boolean;
}

export const GroupBookingsPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManageReportExclusions = user?.role === "owner" || user?.role === "manager";
  const [groups, setGroups] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [cancelGroupTarget, setCancelGroupTarget] = useState<CancelGroupTarget | null>(null);
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<DeleteBookingTarget | null>(null);
  const [excludeReportTarget, setExcludeReportTarget] = useState<ExcludeFromReportTarget | null>(null);
  const [cancelBanner, setCancelBanner] = useState<string | null>(null);

  // Reference data
  const [roomTypes, setRoomTypes] = useState<any[]>([]);
  const [companies, setCompanies] = useState<any[]>([]);
  const [availabilityRooms, setAvailabilityRooms] = useState<any[]>([]);

  // Wizard Step 1-6 State
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Step 1: Lead Guest & Billing
  const [leadName, setLeadName] = useState("");
  const [leadMobile, setLeadMobile] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [leadAddress, setLeadAddress] = useState("");
  const [leadIdType, setLeadIdType] = useState("Aadhaar");
  const [leadIdNumber, setLeadIdNumber] = useState("");
  const [billToType, setBillToType] = useState<GroupBillToType>("lead_guest");
  const [companyId, setCompanyId] = useState("");
  const [newCompanyMode, setNewCompanyMode] = useState(false);
  const [compName, setCompName] = useState("");
  const [compGstin, setCompGstin] = useState("");
  const [compStateCode, setCompStateCode] = useState("19");
  const [compAddress, setCompAddress] = useState("");
  const [compContact, setCompContact] = useState("");
  const [compPhone, setCompPhone] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [creditTermsDays, setCreditTermsDays] = useState(0);
  const [groupName, setGroupName] = useState("");
  const [purpose, setPurpose] = useState<GroupPurpose>("family");
  const [source, setSource] = useState<GroupSource>("phone");
  const [agentName, setAgentName] = useState("");

  // Step 2: Dates & Rooms
  const todayStr = new Date().toISOString().slice(0, 10);
  const tomorrowStr = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const [checkInDate, setCheckInDate] = useState(todayStr);
  const [checkOutDate, setCheckOutDate] = useState(tomorrowStr);
  const [sameDatesForAll, setSameDatesForAll] = useState(true);
  const [selectedRooms, setSelectedRooms] = useState<WizardRoomLine[]>([]);
  const [autoPickTypeId, setAutoPickTypeId] = useState("");
  const [autoPickCount, setAutoPickCount] = useState(2);
  const [shortageInfo, setShortageInfo] = useState<any>(null);

  // Step 3: Pricing
  const [discountType, setDiscountType] = useState<GroupDiscountType>("none");
  const [discountValue, setDiscountValue] = useState(0);
  const [discountReason, setDiscountReason] = useState("");
  const [earlyCheckInFeeRs, setEarlyCheckInFeeRs] = useState(0);
  const [lateCheckOutFeeRs, setLateCheckOutFeeRs] = useState(0);
  const [gstRateMode, setGstRateMode] = useState<GstRateMode>("auto");
  const [showTaxExplain, setShowTaxExplain] = useState(false);
  const [livePricing, setLivePricing] = useState<GroupPriceSummary | null>(null);

  // Step 4: Guests
  const [guestLines, setGuestLines] = useState<WizardGuestLine[]>([]);

  // Step 5: Payment & Hold
  const [advanceRs, setAdvanceRs] = useState(0);
  const [paymentMode, setPaymentMode] = useState("Cash");
  const [paymentRef, setPaymentRef] = useState("");
  const [holdUntilDate, setHoldUntilDate] = useState(todayStr);
  const [notes, setNotes] = useState("");

  const fetchGroups = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set("search", search.trim());
      if (statusFilter !== "all") qs.set("status", statusFilter);
      const res = await fetch(`/api/v1/group-bookings?${qs.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setGroups(data.groups || []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGroups();
  }, [statusFilter]);

  const loadReferenceData = async () => {
    const [rtRes, cmpRes] = await Promise.all([
      fetch("/api/v1/rooms/types"),
      fetch("/api/v1/companies")
    ]);
    if (rtRes.ok) {
      const rtData = await rtRes.json();
      setRoomTypes(rtData.roomTypes || rtData || []);
    }
    if (cmpRes.ok) {
      const cmpData = await cmpRes.json();
      setCompanies(cmpData.companies || []);
    }
  };

  const loadAvailability = async () => {
    const res = await fetch(`/api/v1/group-bookings/availability?checkInDate=${checkInDate}&checkOutDate=${checkOutDate}`);
    if (res.ok) {
      const data = await res.json();
      setAvailabilityRooms(data.rooms || []);
    }
  };

  useEffect(() => {
    if (wizardOpen) {
      loadReferenceData();
      loadAvailability();
    }
  }, [wizardOpen, checkInDate, checkOutDate]);

  // Live Price Preview
  useEffect(() => {
    if (!wizardOpen || selectedRooms.length === 0) {
      setLivePricing(null);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/v1/group-bookings/price-preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rooms: selectedRooms.map(r => ({
              roomId: r.roomId,
              roomNumber: r.roomNumber,
              roomTypeId: r.roomTypeId,
              roomTypeName: r.roomTypeName,
              isDriverRoom: r.isDriverRoom,
              checkInAt: sameDatesForAll ? `${checkInDate}T12:00:00+05:30` : r.checkInAt,
              checkOutAt: sameDatesForAll ? `${checkOutDate}T09:30:00+05:30` : r.checkOutAt,
              adultsCount: r.adultsCount,
              childrenCount: r.childrenCount,
              extraBed: r.extraBed,
              extraBedChargePaise: r.extraBedChargePaise,
              mealPlan: r.mealPlan,
              standardRatePaise: r.standardRatePaise,
              appliedRatePaise: r.appliedRatePaise,
              discountPaise: r.discountPaise
            })),
            groupDiscountType: discountType,
            groupDiscountValue: discountType === "percent" ? discountValue : Math.round(discountValue * 100),
            billToType,
            companyPlaceOfSupplyCode: newCompanyMode
              ? compStateCode
              : companies.find(c => c.id === companyId)?.place_of_supply_state_code || "19",
            advancePaidPaise: Math.round(advanceRs * 100),
            earlyCheckInFeePaise: Math.round(earlyCheckInFeeRs * 100),
            lateCheckOutFeePaise: Math.round(lateCheckOutFeeRs * 100),
            gstRateMode,
            gstOverridePercent: parseGstOverridePercent(gstRateMode)
          })
        });
        if (res.ok) {
          const data = await res.json();
          setLivePricing(data.summary);
        }
      } catch { }
    }, 200);
    return () => clearTimeout(timer);
  }, [
    wizardOpen,
    selectedRooms,
    checkInDate,
    checkOutDate,
    sameDatesForAll,
    discountType,
    discountValue,
    billToType,
    companyId,
    newCompanyMode,
    compStateCode,
    advanceRs,
    earlyCheckInFeeRs,
    lateCheckOutFeeRs,
    gstRateMode
  ]);

  const gstinCheck = useMemo(() => {
    if (billToType !== "company" || !newCompanyMode || !compGstin.trim()) return { valid: true };
    return validateGstin(compGstin);
  }, [billToType, newCompanyMode, compGstin]);

  const toggleRoomPick = (rm: any) => {
    if (!rm.available) return;
    const exists = selectedRooms.some(r => r.roomId === rm.roomId);
    if (exists) {
      setSelectedRooms(prev => prev.filter(r => r.roomId !== rm.roomId));
    } else {
      setSelectedRooms(prev => [
        ...prev,
        {
          roomId: rm.roomId,
          roomNumber: rm.roomNumber,
          roomTypeId: rm.roomTypeId,
          roomTypeName: rm.roomTypeName,
          isDriverRoom: false,
          checkInAt: `${checkInDate}T12:00:00+05:30`,
          checkOutAt: `${checkOutDate}T09:30:00+05:30`,
          adultsCount: 2,
          childrenCount: 0,
          extraBed: false,
          extraBedChargePaise: 50000,
          mealPlan: "none",
          appliedRatePaise: rm.baseRatePaise,
          standardRatePaise: rm.baseRatePaise,
          discountPaise: 0,
          roomNote: ""
        }
      ]);
    }
  };

  const handleAutoPick = async () => {
    setShortageInfo(null);
    const res = await fetch("/api/v1/group-bookings/auto-pick", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        checkInDate,
        checkOutDate,
        roomTypeId: autoPickTypeId || undefined,
        count: autoPickCount,
        excludeRoomIds: selectedRooms.map(r => r.roomId),
        preferAdjacent: true
      })
    });
    if (res.ok) {
      const data = await res.json();
      const added: WizardRoomLine[] = (data.picked || []).map((rm: any) => ({
        roomId: rm.roomId,
        roomNumber: rm.roomNumber,
        roomTypeId: rm.roomTypeId,
        roomTypeName: rm.roomTypeName,
        isDriverRoom: false,
        checkInAt: `${checkInDate}T12:00:00+05:30`,
        checkOutAt: `${checkOutDate}T09:30:00+05:30`,
        adultsCount: 2,
        childrenCount: 0,
        extraBed: false,
        extraBedChargePaise: 50000,
        mealPlan: "none",
        appliedRatePaise: rm.baseRatePaise,
        standardRatePaise: rm.baseRatePaise,
        discountPaise: 0,
        roomNote: ""
      }));
      setSelectedRooms(prev => [...prev, ...added]);
      if (data.shortageCount > 0) {
        setShortageInfo(data);
      }
    }
  };

  const handleSaveGroup = async (saveMode: "quotation" | "tentative" | "confirmed") => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const payload: any = {
        saveMode,
        holdUntilAt: saveMode === "tentative" ? `${holdUntilDate}T18:00:00+05:30` : undefined,
        leadGuest: {
          fullName: leadName,
          mobile: leadMobile,
          email: leadEmail || undefined,
          address: leadAddress || undefined,
          idType: leadIdType,
          idNumber: leadIdNumber || undefined
        },
        billToType,
        companyId: billToType === "company" && !newCompanyMode ? companyId : undefined,
        companyPayload:
          billToType === "company" && newCompanyMode
            ? {
                name: compName,
                gstin: compGstin || undefined,
                place_of_supply_state_code: compStateCode,
                place_of_supply_state_name: INDIAN_GST_STATES[compStateCode] || "West Bengal",
                billing_address: compAddress || undefined,
                contact_person: compContact || undefined,
                phone: compPhone || undefined,
                default_credit_terms_days: creditTermsDays
              }
            : undefined,
        poNumber: poNumber || undefined,
        creditTermsDays,
        groupName: groupName || undefined,
        purpose,
        source,
        agentName: agentName || undefined,
        sameDatesForAll,
        checkInAt: `${checkInDate}T12:00:00+05:30`,
        checkOutAt: `${checkOutDate}T09:30:00+05:30`,
        rooms: selectedRooms.map(r => ({
          roomId: r.roomId,
          isDriverRoom: r.isDriverRoom,
          checkInAt: sameDatesForAll ? undefined : r.checkInAt,
          checkOutAt: sameDatesForAll ? undefined : r.checkOutAt,
          adultsCount: r.adultsCount,
          childrenCount: r.childrenCount,
          extraBed: r.extraBed,
          extraBedChargePaise: r.extraBedChargePaise,
          mealPlan: r.mealPlan,
          appliedRatePaise: r.appliedRatePaise,
          discountPaise: r.discountPaise,
          roomNote: r.roomNote || undefined
        })),
        groupDiscountType: discountType,
        groupDiscountValue: discountType === "percent" ? discountValue : Math.round(discountValue * 100),
        groupDiscountReason: discountReason || undefined,
        earlyCheckInFeePaise: Math.round(earlyCheckInFeeRs * 100),
        lateCheckOutFeePaise: Math.round(lateCheckOutFeeRs * 100),
        gstRateMode,
        gstOverridePercent: parseGstOverridePercent(gstRateMode),
        guests: guestLines.length > 0 ? guestLines : undefined,
        advancePaidPaise: Math.round(advanceRs * 100),
        paymentMode,
        paymentReference: paymentRef || undefined,
        notes: notes || undefined
      };

      const res = await fetch("/api/v1/group-bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to save group booking");
        return;
      }
      setWizardOpen(false);
      navigate(`/group-bookings/${data.group.id}`);
    } catch (err: any) {
      setErrorMsg(err.message || "Network error");
    } finally {
      setSubmitting(false);
    }
  };

  const exportCsv = () => {
    const headers = ["Group Code", "Lead / Company", "Check-In", "Check-Out", "Rooms", "Guests", "Total", "Paid", "Balance", "Status"];
    const rows = groups.map(g => [
      g.groupCode,
      g.companyName || g.leadGuestName,
      (g.checkInAt || "").slice(0, 10),
      (g.checkOutAt || "").slice(0, 10),
      g.roomsCount,
      g.guestsCount,
      (g.totalPaise / 100).toFixed(2),
      (g.paidPaise / 100).toFixed(2),
      (g.balancePaise / 100).toFixed(2),
      g.status
    ]);
    const csv = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `group-bookings-${todayStr}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-xl border border-[#e1d8c6] shadow-xs">
        <div>
          <h1 className="text-xl font-bold text-[#14307a] flex items-center gap-2">
            <Users size={22} /> Group Bookings
          </h1>
          <p className="text-xs text-[#6b7468]">Manage tour parties, weddings, family groups & corporate B2B stays</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={exportCsv}
            className="px-3 py-2 text-xs font-semibold rounded-lg border border-[#e1d8c6] bg-white hover:bg-[#f3ece0] flex items-center gap-1.5"
          >
            <Download size={14} /> Export CSV
          </button>
          <button
            onClick={() => {
              setStep(1);
              setErrorMsg(null);
              setWizardOpen(true);
            }}
            data-testid="new-group-booking-btn"
            className="px-3.5 py-2 text-xs font-bold rounded-lg bg-[#14307a] text-white hover:bg-[#0f245c] flex items-center gap-1.5"
          >
            <Plus size={15} /> New Group Booking
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white p-3 rounded-xl border border-[#e1d8c6] flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search size={15} className="absolute left-3 top-2.5 text-[#6b7468]" />
          <input
            type="text"
            placeholder="Search group code, lead guest, mobile, company, GSTIN..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={e => e.key === "Enter" && fetchGroups()}
            className="w-full pl-9 pr-3 py-2 text-xs border border-[#e1d8c6] rounded-lg"
          />
        </div>
        <select
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-[#e1d8c6] rounded-lg bg-white"
        >
          <option value="all">All Statuses</option>
          <option value="quotation">Quotation</option>
          <option value="tentative">Tentative</option>
          <option value="confirmed">Confirmed</option>
          <option value="partly_checked_in">Partly Checked In</option>
          <option value="checked_in">Checked In</option>
          <option value="checked_out">Checked Out</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <button onClick={fetchGroups} className="px-4 py-2 text-xs font-semibold bg-[#f3ece0] rounded-lg hover:bg-[#e1d8c6]">
          Search
        </button>
      </div>

      {cancelBanner && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
          {cancelBanner}
        </div>
      )}

      {/* Group List */}
      <div className="bg-white rounded-xl border border-[#e1d8c6] overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs text-[#6b7468]">Loading group bookings...</div>
        ) : groups.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#6b7468]">No group bookings found. Click "New Group Booking" to create one.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#f3ece0]/70 text-[#14307a] font-bold border-b border-[#e1d8c6]">
                <tr>
                  <th className="p-3">Group Code</th>
                  <th className="p-3">Lead / Company</th>
                  <th className="p-3">Dates</th>
                  <th className="p-3">Rooms / Guests</th>
                  <th className="p-3">Total</th>
                  <th className="p-3">Balance</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e1d8c6]/60">
                {groups.map(g => (
                  <tr
                    key={g.id}
                    onClick={() => navigate(`/group-bookings/${g.id}`)}
                    className="hover:bg-[#f3ece0]/40 cursor-pointer transition-colors"
                  >
                    <td className="p-3 font-mono font-bold text-[#14307a]">{g.groupCode}</td>
                    <td className="p-3">
                      <div className="font-semibold">{g.companyName || g.leadGuestName}</div>
                      <div className="text-[11px] text-[#6b7468]">
                        {g.companyName ? `Lead: ${g.leadGuestName}` : g.leadGuestMobile}
                      </div>
                    </td>
                    <td className="p-3">
                      {(g.checkInAt || "").slice(0, 10)} → {(g.checkOutAt || "").slice(0, 10)}
                    </td>
                    <td className="p-3">{g.roomsCount} Rooms · {g.guestsCount} Pax</td>
                    <td className={`p-3 font-semibold ${g.excludedFromReport ? "line-through text-gray-400" : ""}`}>
                      {fmtRs(g.totalPaise)}
                    </td>
                    <td className="p-3 font-semibold text-amber-700">{fmtRs(g.balancePaise)}</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        g.status === "cancelled" ? "bg-rose-100 text-rose-800" :
                        g.status === "checked_out" ? "bg-slate-200 text-slate-800" :
                        ["checked_in", "partly_checked_in"].includes(g.status) ? "bg-emerald-100 text-emerald-800" :
                        "bg-blue-100 text-blue-800"
                      }`}>
                        {String(g.status).replace(/_/g, " ")}
                      </span>
                      {g.excludedFromReport && (
                        <div className="mt-1">
                          <span className="inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[9px] font-bold uppercase">
                            Excluded from Report
                          </span>
                          {g.excludeReportReason && (
                            <div className="text-[10px] text-amber-800 mt-0.5 max-w-[180px] truncate" title={g.excludeReportReason}>
                              {g.excludeReportReason}
                            </div>
                          )}
                        </div>
                      )}
                      {g.status === "cancelled" && g.cancelReason && (
                        <div className="text-[10px] text-rose-600 mt-0.5 max-w-[180px] truncate" title={g.cancelReason}>
                          {g.cancelReason}
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-right" onClick={e => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        {!["checked_in", "partly_checked_in", "checked_out", "cancelled"].includes(g.status) && (
                          <button
                            type="button"
                            onClick={() =>
                              setCancelGroupTarget({
                                id: g.id,
                                groupCode: g.groupCode,
                                groupName: g.groupName,
                                companyName: g.companyName,
                                leadGuestName: g.leadGuestName,
                                roomsCount: g.roomsCount
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold text-[11px]"
                          >
                            <XCircle size={12} /> Cancel
                          </button>
                        )}
                        {g.status === "checked_out" && canManageReportExclusions && (
                          g.excludedFromReport ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExcludeReportTarget({
                                  mode: "restore",
                                  targetKind: "group_booking",
                                  targetId: g.id,
                                  partyName: g.companyName || g.leadGuestName,
                                  referenceLabel: g.groupCode,
                                  amountPaise: g.totalPaise,
                                  existingReason: g.excludeReportReason
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold text-[11px]"
                            >
                              <RotateCcw size={12} /> Restore Report
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                setExcludeReportTarget({
                                  mode: "exclude",
                                  targetKind: "group_booking",
                                  targetId: g.id,
                                  partyName: g.companyName || g.leadGuestName,
                                  referenceLabel: g.groupCode,
                                  amountPaise: g.totalPaise
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold text-[11px]"
                              title="Not include this checkout bill in Total Sales & reports"
                            >
                              <EyeOff size={12} /> Exclude Report
                            </button>
                          )
                        )}
                        {!["checked_in", "partly_checked_in", "checked_out"].includes(g.status) && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteGroupTarget({
                                kind: "group",
                                id: g.id,
                                label: `${g.groupCode} (${g.companyName || g.leadGuestName})`,
                                advancePaise: Number(g.paidPaise || 0)
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-[11px]"
                            title="Permanently delete group reservation"
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 6-Step Wizard Modal */}
      {wizardOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="bg-[#f3ece0] w-full max-w-6xl rounded-2xl shadow-2xl border border-[#e1d8c6] max-h-[95vh] flex flex-col overflow-hidden">
            {/* Wizard Header + Progress Bar */}
            <div className="bg-white p-4 border-b border-[#e1d8c6]">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-bold text-base text-[#14307a]">New Group Booking — Step {step} of 6</h2>
                <button onClick={() => setWizardOpen(false)} className="text-xs px-2.5 py-1 rounded bg-gray-100 hover:bg-gray-200 font-semibold">
                  Close ✕
                </button>
              </div>
              <div className="grid grid-cols-6 gap-1.5 text-[10px] font-bold">
                {["1. Lead & Bill", "2. Dates & Rooms", "3. Prices & GST", "4. Guests", "5. Payment", "6. Review"].map((lbl, idx) => (
                  <button
                    key={lbl}
                    onClick={() => setStep(idx + 1)}
                    className={`py-1.5 px-1 rounded text-center truncate ${
                      step === idx + 1
                        ? "bg-[#14307a] text-white"
                        : step > idx + 1
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-gray-100 text-gray-500"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            {errorMsg && (
              <div className="mx-4 mt-3 p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
                <AlertTriangle size={15} /> {errorMsg}
              </div>
            )}

            {/* Wizard Body + Sticky Live Price Summary */}
            <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 bg-white p-4 rounded-xl border border-[#e1d8c6] space-y-4">
                {step === 1 && (
                  <div className="space-y-4 text-xs">
                    <h3 className="font-bold text-sm text-[#14307a]">Lead Guest Details</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input placeholder="Lead Guest Full Name *" value={leadName} onChange={e => setLeadName(e.target.value)} className="p-2 border rounded-lg" />
                      <input placeholder="Mobile Number *" value={leadMobile} onChange={e => setLeadMobile(e.target.value)} className="p-2 border rounded-lg" />
                      <input placeholder="Email" value={leadEmail} onChange={e => setLeadEmail(e.target.value)} className="p-2 border rounded-lg" />
                      <input placeholder="Address" value={leadAddress} onChange={e => setLeadAddress(e.target.value)} className="p-2 border rounded-lg" />
                      <select value={leadIdType} onChange={e => setLeadIdType(e.target.value)} className="p-2 border rounded-lg">
                        <option value="Aadhaar">Aadhaar</option>
                        <option value="PAN Card">PAN Card</option>
                        <option value="Passport">Passport</option>
                        <option value="Driving License">Driving License</option>
                        <option value="Voter ID">Voter ID</option>
                      </select>
                      <input placeholder="ID Number (optional, masked)" value={leadIdNumber} onChange={e => setLeadIdNumber(e.target.value)} className="p-2 border rounded-lg" />
                    </div>

                    <hr />
                    <h3 className="font-bold text-sm text-[#14307a]">Bill To</h3>
                    <div className="flex gap-3">
                      <label className="flex items-center gap-1.5 font-semibold">
                        <input type="radio" checked={billToType === "lead_guest"} onChange={() => setBillToType("lead_guest")} /> Individual (Lead Guest)
                      </label>
                      <label className="flex items-center gap-1.5 font-semibold">
                        <input type="radio" checked={billToType === "company"} onChange={() => setBillToType("company")} /> Company (B2B GST)
                      </label>
                    </div>

                    {billToType === "company" && (
                      <div className="p-3 bg-[#f3ece0]/50 rounded-lg border border-[#e1d8c6] space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-bold">Company Account</span>
                          <button type="button" onClick={() => setNewCompanyMode(!newCompanyMode)} className="text-[#14307a] underline font-semibold">
                            {newCompanyMode ? "Select Existing Company" : "+ New Company"}
                          </button>
                        </div>
                        {!newCompanyMode ? (
                          <select value={companyId} onChange={e => setCompanyId(e.target.value)} className="w-full p-2 border rounded-lg bg-white">
                            <option value="">Select Company...</option>
                            {companies.map(c => (
                              <option key={c.id} value={c.id}>{c.name} ({c.gstin || "No GSTIN"})</option>
                            ))}
                          </select>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input placeholder="Company Name *" value={compName} onChange={e => setCompName(e.target.value)} className="p-2 border rounded-lg bg-white" />
                            <div>
                              <input placeholder="15-char GSTIN" value={compGstin} onChange={e => setCompGstin(e.target.value.toUpperCase())} className="w-full p-2 border rounded-lg bg-white font-mono" />
                              {!gstinCheck.valid && <p className="text-[10px] text-red-600 mt-0.5">{(gstinCheck as any).error}</p>}
                            </div>
                            <select value={compStateCode} onChange={e => setCompStateCode(e.target.value)} className="p-2 border rounded-lg bg-white">
                              {Object.entries(INDIAN_GST_STATES).map(([code, name]) => (
                                <option key={code} value={code}>{code} — {name}</option>
                              ))}
                            </select>
                            <input placeholder="Contact Person" value={compContact} onChange={e => setCompContact(e.target.value)} className="p-2 border rounded-lg bg-white" />
                            <input placeholder="Company Phone" value={compPhone} onChange={e => setCompPhone(e.target.value)} className="p-2 border rounded-lg bg-white" />
                            <input placeholder="Billing Address" value={compAddress} onChange={e => setCompAddress(e.target.value)} className="p-2 border rounded-lg bg-white" />
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2">
                          <input placeholder="PO / Reference #" value={poNumber} onChange={e => setPoNumber(e.target.value)} className="p-2 border rounded-lg bg-white" />
                          <input type="number" placeholder="Credit Terms (days)" value={creditTermsDays} onChange={e => setCreditTermsDays(Number(e.target.value))} className="p-2 border rounded-lg bg-white" />
                        </div>
                      </div>
                    )}

                    <hr />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input placeholder="Group Name (e.g. Sharma Wedding)" value={groupName} onChange={e => setGroupName(e.target.value)} className="p-2 border rounded-lg" />
                      <select value={purpose} onChange={e => setPurpose(e.target.value as GroupPurpose)} className="p-2 border rounded-lg">
                        <option value="family">Family</option>
                        <option value="tour">Tour</option>
                        <option value="wedding">Wedding</option>
                        <option value="corporate">Corporate Event</option>
                        <option value="other">Other</option>
                      </select>
                      <select value={source} onChange={e => setSource(e.target.value as GroupSource)} className="p-2 border rounded-lg">
                        <option value="phone">Phone</option>
                        <option value="walk_in">Walk-in</option>
                        <option value="website">Website</option>
                        <option value="agent">Travel Agent</option>
                      </select>
                      <input placeholder="Agent Name (optional)" value={agentName} onChange={e => setAgentName(e.target.value)} className="p-2 border rounded-lg" />
                    </div>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-4 text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <div>
                        <label className="font-bold block mb-1">Check-in Date</label>
                        <input type="date" value={checkInDate} onChange={e => setCheckInDate(e.target.value)} className="w-full p-2 border rounded-lg" />
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Check-out Date</label>
                        <input type="date" value={checkOutDate} onChange={e => setCheckOutDate(e.target.value)} className="w-full p-2 border rounded-lg" />
                      </div>
                      <label className="flex items-center gap-2 font-semibold p-2 border rounded-lg bg-[#f3ece0]/40">
                        <input type="checkbox" checked={sameDatesForAll} onChange={e => setSameDatesForAll(e.target.checked)} />
                        Same dates for all rooms
                      </label>
                    </div>

                    {/* Auto-Pick Bar */}
                    <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg flex flex-wrap items-center gap-2">
                      <Sparkles size={15} className="text-[#14307a]" />
                      <span className="font-bold text-[#14307a]">Auto-Pick:</span>
                      <span>I need</span>
                      <input type="number" min={1} max={16} value={autoPickCount} onChange={e => setAutoPickCount(Number(e.target.value))} className="w-14 p-1 border rounded bg-white text-center font-bold" />
                      <select value={autoPickTypeId} onChange={e => setAutoPickTypeId(e.target.value)} className="p-1.5 border rounded bg-white">
                        <option value="">Any Room Type</option>
                        {roomTypes.map(rt => (
                          <option key={rt.id} value={rt.id}>{rt.name}</option>
                        ))}
                      </select>
                      <button type="button" onClick={handleAutoPick} className="px-3 py-1.5 bg-[#14307a] text-white rounded font-bold">
                        Auto-Pick Rooms
                      </button>
                    </div>

                    {shortageInfo && shortageInfo.shortageCount > 0 && (
                      <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900">
                        Only {shortageInfo.availableCount} of {shortageInfo.requestedCount} rooms free. Alternatives:{" "}
                        {(shortageInfo.alternativeRoomTypes || []).map((a: any) => `${a.roomTypeName} (${a.freeCount} free)`).join(", ") || "Try different dates."}
                      </div>
                    )}

                    {/* Visual Room Picker */}
                    <div>
                      <div className="font-bold mb-2">Visual Room Picker (tap to select/deselect)</div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {availabilityRooms.map(rm => {
                          const isSelected = selectedRooms.some(s => s.roomId === rm.roomId);
                          return (
                            <button
                              type="button"
                              key={rm.roomId}
                              disabled={!rm.available}
                              onClick={() => toggleRoomPick(rm)}
                              className={`p-2 rounded-lg border text-left transition-all ${
                                !rm.available
                                  ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed"
                                  : isSelected
                                  ? "bg-[#14307a] text-white border-[#14307a] shadow-sm"
                                  : "bg-white hover:border-[#14307a] border-[#e1d8c6]"
                              }`}
                            >
                              <div className="font-bold flex justify-between">
                                <span>Room {rm.roomNumber}</span>
                                {isSelected && <Check size={14} />}
                              </div>
                              <div className="text-[10px] opacity-80 truncate">{rm.roomTypeName}</div>
                              {!rm.available && <div className="text-[10px] text-red-500 truncate">{rm.reason}</div>}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Selected Room Lines */}
                    {selectedRooms.length > 0 && (
                      <div className="space-y-2">
                        <div className="font-bold text-[#14307a]">Selected Rooms ({selectedRooms.length})</div>
                        {selectedRooms.map((r, idx) => (
                          <div key={r.roomId} className="p-2.5 border rounded-lg bg-[#f3ece0]/30 grid grid-cols-2 sm:grid-cols-6 gap-2 items-center">
                            <div className="font-bold">Room {r.roomNumber}</div>
                            <label className="flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={r.isDriverRoom}
                                onChange={e => {
                                  const isDriver = e.target.checked;
                                  setSelectedRooms(prev =>
                                    prev.map((item, i) =>
                                      i === idx
                                        ? {
                                            ...item,
                                            isDriverRoom: isDriver,
                                            appliedRatePaise: isDriver ? 70000 : item.standardRatePaise
                                          }
                                        : item
                                    )
                                  );
                                }}
                              />{" "}
                              Driver Room
                            </label>
                            <label className="flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={r.extraBed}
                                onChange={e =>
                                  setSelectedRooms(prev =>
                                    prev.map((item, i) => (i === idx ? { ...item, extraBed: e.target.checked } : item))
                                  )
                                }
                              />{" "}
                              Extra Bed
                            </label>
                            <select
                              value={r.mealPlan}
                              onChange={e =>
                                setSelectedRooms(prev =>
                                  prev.map((item, i) => (i === idx ? { ...item, mealPlan: e.target.value as any } : item))
                                )
                              }
                              className="p-1 border rounded bg-white"
                            >
                              <option value="none">No Meal</option>
                              <option value="breakfast">Breakfast</option>
                              <option value="half_board">Half Board</option>
                              <option value="full_board">Full Board</option>
                            </select>
                            <input
                              type="number"
                              value={r.adultsCount}
                              min={1}
                              onChange={e =>
                                setSelectedRooms(prev =>
                                  prev.map((item, i) => (i === idx ? { ...item, adultsCount: Number(e.target.value) } : item))
                                )
                              }
                              className="p-1 border rounded bg-white"
                              title="Adults"
                            />
                            <input
                              placeholder="Room note"
                              value={r.roomNote}
                              onChange={e =>
                                setSelectedRooms(prev =>
                                  prev.map((item, i) => (i === idx ? { ...item, roomNote: e.target.value } : item))
                                )
                              }
                              className="p-1 border rounded bg-white"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-4 text-xs">
                    <h3 className="font-bold text-sm text-[#14307a]">Editable Room Rates & Group Discounts</h3>
                    {selectedRooms.map((r, idx) => (
                      <div key={r.roomId} className="p-2.5 border rounded-lg flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-bold">Room {r.roomNumber}</span> ({r.isDriverRoom ? "Driver Room" : r.roomTypeName}) · Standard:{" "}
                          {fmtRs(r.standardRatePaise)}/night
                        </div>
                        <div className="flex items-center gap-2">
                          <span>Rate ₹:</span>
                          <input
                            type="number"
                            value={Math.round(r.appliedRatePaise / 100)}
                            onChange={e =>
                              setSelectedRooms(prev =>
                                prev.map((item, i) => (i === idx ? { ...item, appliedRatePaise: Number(e.target.value) * 100 } : item))
                              )
                            }
                            className="w-24 p-1.5 border rounded font-bold"
                          />
                        </div>
                      </div>
                    ))}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 bg-[#f3ece0]/40 rounded-lg border">
                      <div>
                        <label className="font-bold block mb-1">Group Discount Type</label>
                        <select value={discountType} onChange={e => setDiscountType(e.target.value as GroupDiscountType)} className="w-full p-2 border rounded bg-white">
                          <option value="none">None</option>
                          <option value="percent">Percent (%)</option>
                          <option value="amount">Flat Discount (₹)</option>
                          <option value="flat_total">Flat Group Total (₹)</option>
                        </select>
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Value</label>
                        <input type="number" value={discountValue} onChange={e => setDiscountValue(Number(e.target.value))} className="w-full p-2 border rounded bg-white" />
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Reason (Required if &gt; 0)</label>
                        <input placeholder="e.g. Corporate negotiated rate" value={discountReason} onChange={e => setDiscountReason(e.target.value)} className="w-full p-2 border rounded bg-white" />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="font-bold block mb-1">Early Check-in Fee (₹)</label>
                        <input type="number" value={earlyCheckInFeeRs} onChange={e => setEarlyCheckInFeeRs(Number(e.target.value))} className="w-full p-2 border rounded" />
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Late Check-out Fee (₹)</label>
                        <input type="number" value={lateCheckOutFeeRs} onChange={e => setLateCheckOutFeeRs(Number(e.target.value))} className="w-full p-2 border rounded" />
                      </div>
                    </div>

                    <GstToggleControl
                      value={gstRateMode}
                      onChange={setGstRateMode}
                      label="Group Billing GST Option (With GST / Without GST)"
                      compact
                    />

                    {livePricing && (
                      <div>
                        <button type="button" onClick={() => setShowTaxExplain(!showTaxExplain)} className="text-[#14307a] font-bold underline">
                          {showTaxExplain ? "Hide" : "How tax was calculated"}
                        </button>
                        {showTaxExplain && (
                          <div className="mt-2 p-2.5 bg-slate-50 border rounded-lg space-y-1">
                            {livePricing.explanationLines.map((l, i) => (
                              <div key={i} className="flex justify-between text-[11px]">
                                <span>{l.description} ({l.slabLabel})</span>
                                <span>Taxable {fmtRs(l.taxablePaise)} + {l.taxRatePercent}% GST</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {step === 4 && (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <h3 className="font-bold text-sm text-[#14307a]">Rooming List (or collect later via link/QR)</h3>
                      <button
                        type="button"
                        onClick={() =>
                          setGuestLines(prev => [
                            ...prev,
                            {
                              roomId: selectedRooms[0]?.roomId || "",
                              fullName: "",
                              guestCategory: "adult",
                              relation: "Member",
                              idType: "Aadhaar",
                              idNumber: "",
                              isForeignNational: false
                            }
                          ])
                        }
                        className="px-2.5 py-1.5 bg-[#14307a] text-white rounded font-bold"
                      >
                        + Add Guest
                      </button>
                    </div>
                    {guestLines.map((g, idx) => (
                      <div key={idx} className="p-2.5 border rounded-lg grid grid-cols-1 sm:grid-cols-5 gap-2">
                        <input
                          placeholder="Full Name"
                          value={g.fullName}
                          onChange={e => setGuestLines(prev => prev.map((x, i) => (i === idx ? { ...x, fullName: e.target.value } : x)))}
                          className="p-1.5 border rounded"
                        />
                        <select
                          value={g.roomId}
                          onChange={e => setGuestLines(prev => prev.map((x, i) => (i === idx ? { ...x, roomId: e.target.value } : x)))}
                          className="p-1.5 border rounded"
                        >
                          {selectedRooms.map(r => (
                            <option key={r.roomId} value={r.roomId}>Room {r.roomNumber}</option>
                          ))}
                        </select>
                        <select
                          value={g.guestCategory}
                          onChange={e => setGuestLines(prev => prev.map((x, i) => (i === idx ? { ...x, guestCategory: e.target.value as any } : x)))}
                          className="p-1.5 border rounded"
                        >
                          <option value="adult">Adult</option>
                          <option value="child">Child</option>
                          <option value="infant">Infant</option>
                        </select>
                        <input
                          placeholder="Age"
                          type="number"
                          value={g.age || ""}
                          onChange={e => setGuestLines(prev => prev.map((x, i) => (i === idx ? { ...x, age: Number(e.target.value) } : x)))}
                          className="p-1.5 border rounded"
                        />
                        <input
                          placeholder="ID Number (optional)"
                          value={g.idNumber}
                          onChange={e => setGuestLines(prev => prev.map((x, i) => (i === idx ? { ...x, idNumber: e.target.value } : x)))}
                          className="p-1.5 border rounded"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {step === 5 && (
                  <div className="space-y-4 text-xs">
                    <h3 className="font-bold text-sm text-[#14307a]">Advance Payment & Hold Policies</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="font-bold block mb-1">Advance Paid Now (₹)</label>
                        <input type="number" value={advanceRs} onChange={e => setAdvanceRs(Number(e.target.value))} className="w-full p-2 border rounded" />
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Payment Mode</label>
                        <select value={paymentMode} onChange={e => setPaymentMode(e.target.value)} className="w-full p-2 border rounded">
                          <option value="Cash">Cash</option>
                          <option value="UPI">UPI</option>
                          <option value="Card">Card</option>
                          <option value="Bank Transfer">Bank Transfer</option>
                          <option value="Cheque">Cheque</option>
                        </select>
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Reference</label>
                        <input value={paymentRef} onChange={e => setPaymentRef(e.target.value)} className="w-full p-2 border rounded" />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="font-bold block mb-1">Hold Tentative Rooms Until</label>
                        <input type="date" value={holdUntilDate} onChange={e => setHoldUntilDate(e.target.value)} className="w-full p-2 border rounded" />
                      </div>
                      <div>
                        <label className="font-bold block mb-1">Internal Notes</label>
                        <input value={notes} onChange={e => setNotes(e.target.value)} className="w-full p-2 border rounded" />
                      </div>
                    </div>
                  </div>
                )}

                {step === 6 && (
                  <div className="space-y-4 text-xs">
                    <h3 className="font-bold text-sm text-[#14307a]">Review & Save Group Booking</h3>
                    <div className="p-3 bg-[#f3ece0]/50 rounded-lg space-y-1">
                      <div><strong>Lead Guest:</strong> {leadName} ({leadMobile})</div>
                      <div><strong>Bill To:</strong> {billToType === "company" ? (newCompanyMode ? compName : companies.find(c => c.id === companyId)?.name) : leadName}</div>
                      <div><strong>Dates:</strong> {checkInDate} → {checkOutDate}</div>
                      <div><strong>Rooms:</strong> {selectedRooms.map(r => r.roomNumber).join(", ")}</div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        disabled={submitting}
                        onClick={() => handleSaveGroup("quotation")}
                        className="px-4 py-2.5 rounded-lg border border-[#14307a] text-[#14307a] font-bold hover:bg-[#14307a]/5"
                      >
                        Save as Quotation (Holds Nothing)
                      </button>
                      <button
                        disabled={submitting}
                        onClick={() => handleSaveGroup("tentative")}
                        className="px-4 py-2.5 rounded-lg bg-amber-600 text-white font-bold hover:bg-amber-700"
                      >
                        Hold Rooms Until {holdUntilDate}
                      </button>
                      <button
                        disabled={submitting}
                        onClick={() => handleSaveGroup("confirmed")}
                        data-testid="confirm-group-booking-btn"
                        className="px-4 py-2.5 rounded-lg bg-emerald-700 text-white font-bold hover:bg-emerald-800"
                      >
                        Confirm Booking (Atomic Reserve)
                      </button>
                    </div>
                  </div>
                )}

                {/* Navigation Footer */}
                <div className="pt-4 border-t flex justify-between">
                  <button
                    disabled={step === 1}
                    onClick={() => setStep(s => Math.max(1, s - 1))}
                    className="px-3 py-1.5 rounded-lg border text-xs font-semibold disabled:opacity-40 flex items-center gap-1"
                  >
                    <ChevronLeft size={14} /> Back
                  </button>
                  {step < 6 && (
                    <button
                      onClick={() => setStep(s => Math.min(6, s + 1))}
                      className="px-4 py-1.5 rounded-lg bg-[#14307a] text-white text-xs font-bold flex items-center gap-1"
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  )}
                </div>
              </div>

              {/* Always-visible Live Price Summary */}
              <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] h-fit sticky top-0 text-xs space-y-2">
                <h3 className="font-bold text-sm text-[#14307a] border-b pb-2">Live Price Summary</h3>
                {!livePricing ? (
                  <p className="text-[#6b7468]">Select rooms to calculate live room revenue, discounts, and per-slab GST.</p>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex justify-between"><span>Rooms × Nights:</span><strong>{livePricing.roomsCount} × {livePricing.nightsCount}</strong></div>
                    <div className="flex justify-between"><span>Room Revenue:</span><span>{fmtRs(livePricing.roomRevenuePaise)}</span></div>
                    <div className="flex justify-between"><span>Extras / Meals:</span><span>{fmtRs(livePricing.extrasRevenuePaise)}</span></div>
                    {livePricing.discountPaise > 0 && (
                      <div className="flex justify-between text-emerald-700"><span>Discount:</span><span>-{fmtRs(livePricing.discountPaise)}</span></div>
                    )}
                    <div className="flex justify-between border-t pt-1"><span>Taxable Value:</span><strong>{fmtRs(livePricing.taxableValuePaise)}</strong></div>
                    {livePricing.rateSummaries.map(rs => (
                      <div key={rs.ratePercent} className="text-[11px] text-[#6b7468] flex justify-between">
                        <span>GST @ {rs.ratePercent}%:</span>
                        <span>{fmtRs(rs.totalTaxPaise)}</span>
                      </div>
                    ))}
                    <div className="flex justify-between text-sm font-bold text-[#14307a] border-t pt-2">
                      <span>Grand Total:</span>
                      <span>{fmtRs(livePricing.grandTotalPaise)}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700"><span>Advance Paid:</span><span>{fmtRs(livePricing.advancePaidPaise)}</span></div>
                    <div className="flex justify-between font-bold text-amber-700"><span>Balance Due:</span><span>{fmtRs(livePricing.balanceDuePaise)}</span></div>
                    <div className="text-[11px] text-[#6b7468] pt-1">Avg per room: {fmtRs(livePricing.perRoomAveragePaise)}</div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Group Booking Modal */}
      <CancelGroupBookingModal
        group={cancelGroupTarget}
        onClose={() => setCancelGroupTarget(null)}
        onCancelled={async (_data, cancelledReason) => {
          const code = cancelGroupTarget?.groupCode || "";
          setCancelBanner(`Group booking ${code} cancelled (${cancelledReason}). Rooms released to inventory.`);
          setTimeout(() => setCancelBanner(null), 5000);
          await fetchGroups();
        }}
      />

      {/* Delete Group Booking Modal */}
      <DeleteBookingConfirmModal
        target={deleteGroupTarget}
        onClose={() => setDeleteGroupTarget(null)}
        onDeleted={async (_data, deletedTarget) => {
          setCancelBanner(`Group booking "${deletedTarget.label}" deleted cleanly.`);
          setTimeout(() => setCancelBanner(null), 5000);
          await fetchGroups();
        }}
      />

      {/* Exclude / Restore from Report Total Modal */}
      <ExcludeFromReportModal
        target={excludeReportTarget}
        onClose={() => setExcludeReportTarget(null)}
        onCompleted={async (data, completedTarget) => {
          setCancelBanner(
            data.message ||
              `${completedTarget.mode === "exclude" ? "Excluded" : "Restored"} ${completedTarget.partyName} from reports.`
          );
          setTimeout(() => setCancelBanner(null), 5000);
          await fetchGroups();
        }}
      />
    </div>
  );
};
