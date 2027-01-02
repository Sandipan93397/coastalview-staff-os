import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import {
  CancelGroupBookingModal,
  CancelGroupTarget,
  GROUP_CANCEL_REASON_OPTIONS
} from "../components/CancelGroupBookingModal";
import {
  DeleteBookingConfirmModal,
  DeleteBookingTarget
} from "../components/DeleteBookingConfirmModal";
import {
  ExcludeFromReportModal,
  ExcludeFromReportTarget
} from "../components/ExcludeFromReportModal";
import {
  formatPaiseToINR,
  getSpecialCalendarDay,
  GstRateMode,
  parseGstOverridePercent,
  resolveAccommodationGstRateFromTariff,
  DEFAULT_GOOGLE_REVIEW_URL
} from "@coastal-view/shared";
import { GstToggleControl } from "../components/ui/GstToggleControl";
import {
  LongWeekends2027Panel,
  getSpecialDayVisuals,
  formatSpecialDayTooltip
} from "../components/ui/LongWeekends2027Panel";
import {
  Calendar,
  List,
  Search,
  Plus,
  Edit2,
  CalendarDays,
  DoorOpen,
  XCircle,
  Phone,
  CheckCircle2,
  Trash2,
  Download,
  MessageCircle,
  EyeOff,
  RotateCcw
} from "lucide-react";
import { dispatchClickToWhatsApp } from "../lib/whatsapp";

interface ReservationItem {
  id: string;
  recordKind?: "reservation" | "walkin_checkout";
  stayId?: string | null;
  stayType?: "overnight" | "hourly";
  guestId: string;
  guestName: string;
  guestMobile: string;
  guestEmail: string;
  status: string;
  source: string;
  bookingReference: string | null;
  createdAt: string;
  checkInDate?: string;
  checkOutDate?: string;
  assignedRoomNumber?: string;
  roomTypeId?: string;
  cancelReason?: string | null;
  cancellationFeePaise?: number;
  gstRateMode?: GstRateMode;
  gstRatePercent?: number;
  invoiceId?: string | null;
  invoiceNumber?: string | null;
  invoiceTotalPaise?: number | null;
  excludedFromReport?: boolean;
  excludeReportReason?: string | null;
  rooms: {
    id: string;
    roomId: string;
    roomNumber: string;
    roomTypeId?: string;
    roomTypeName?: string;
    checkInDate: string;
    checkOutDate: string;
    ratePerNightPaise: number;
    gstRatePercent?: number;
    gstRateMode?: GstRateMode;
    status: string;
  }[];
}

interface CalendarRoomData {
  id: string;
  roomNumber: string;
  floor: number;
  roomTypeId: string;
  status: string;
  dayStatuses: Record<string, {
    status: "available" | "occupied" | "reserved" | "blocked";
    kind?: "checkin" | "reservation" | "blocked";
    guestName?: string;
    guestMobile?: string;
    bookingReference?: string;
    checkInDate?: string;
    checkOutDate?: string;
    ratePerNightPaise?: number;
    advancePaidPaise?: number;
    reservationId?: string;
    stayId?: string;
    groupCode?: string;
    groupBookingId?: string;
  }>;
}

const toLocalIso = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export const ReservationsPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canManageReportExclusions = user?.role === "owner" || user?.role === "manager";
  const [bookingSection, setBookingSection] = useState<"individual" | "group">("individual");
  const [groupBookingsList, setGroupBookingsList] = useState<any[]>([]);
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [loading, setLoading] = useState(false);
  void loading;
  const [excludedOnlyFilter, setExcludedOnlyFilter] = useState(false);
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<string | null>(null);
  const [reservations, setReservations] = useState<ReservationItem[]>([]);
  const [calendarRooms, setCalendarRooms] = useState<CalendarRoomData[]>([]);
  const [calendarDates, setCalendarDates] = useState<string[]>([]);
  const [calStartDate, setCalStartDate] = useState<string>(() => toLocalIso(new Date()));
  const [calDays, setCalDays] = useState<14 | 30>(14);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [roomTypeFilter, setRoomTypeFilter] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [hideTestData, setHideTestData] = useState(true);

  // Modals
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalRes, setEditModalRes] = useState<ReservationItem | null>(null);
  const [editGroupModal, setEditGroupModal] = useState<{
    id: string;
    groupCode: string;
    status: string;
    groupName: string;
    purpose: string;
    source: string;
    billToType: "lead_guest" | "company";
    companyName: string;
    companyGstin: string;
    companyAddress: string;
    poNumber: string;
    creditTermsDays: number;
    leadName: string;
    leadMobile: string;
    leadEmail: string;
    leadAddress: string;
    checkInDate: string;
    checkOutDate: string;
    notes: string;
    advancePaidPaise: number;
    paymentMode: string;
    gstRateMode: GstRateMode;
    rooms: Array<{
      roomLineId: string;
      roomId: string;
      roomNumber: string;
      roomTypeName: string;
      appliedRateRupees: number;
      adultsCount: number;
      childrenCount: number;
      extraBed: boolean;
      extraBedChargeRupees: number;
      isDriverRoom: boolean;
      status: string;
    }>;
  } | null>(null);
  const [editGroupSaving, setEditGroupSaving] = useState(false);
  const [extendModalRes, setExtendModalRes] = useState<ReservationItem | null>(null);
  const [changeRoomModalRes, setChangeRoomModalRes] = useState<ReservationItem | null>(null);
  const [cancelModalRes, setCancelModalRes] = useState<ReservationItem | null>(null);
  const [cancelGroupTarget, setCancelGroupTarget] = useState<CancelGroupTarget | null>(null);
  const [deleteBookingTarget, setDeleteBookingTarget] = useState<DeleteBookingTarget | null>(null);
  const [excludeReportTarget, setExcludeReportTarget] = useState<ExcludeFromReportTarget | null>(null);

  // Form states
  const [availableRoomsList, setAvailableRoomsList] = useState<any[]>([]);
  const [allRoomsAvailability, setAllRoomsAvailability] = useState<any[]>([]);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const availReqSeqRef = useRef(0);
  const [createBookingKind, setCreateBookingKind] = useState<"individual" | "group">("individual");
  const [selectedGroupRoomIds, setSelectedGroupRoomIds] = useState<string[]>([]);
  const [groupRoomConfigs, setGroupRoomConfigs] = useState<Record<string, { ratePerNightPaise: number; isDriverRoom: boolean }>>({});
  const [selectedCalCell, setSelectedCalCell] = useState<{ roomNumber: string; date: string; st: any } | null>(null);
  const [groupExtraForm, setGroupExtraForm] = useState({
    groupName: "",
    purpose: "family",
    billToType: "lead_guest",
    companyName: "",
    companyGstin: "",
    saveMode: "confirmed" as "quotation" | "tentative" | "confirmed"
  });
  const [createForm, setCreateForm] = useState({
    guestName: "",
    mobile: "",
    email: "",
    roomId: "",
    checkInDate: toLocalIso(new Date()),
    checkOutDate: toLocalIso(new Date(Date.now() + 86400000)),
    checkInTime: "12:00",
    checkOutTime: "09:30",
    advancePaidPaise: 0,
    paymentMode: "Cash",
    source: "reception",
    adultsCount: 2,
    childrenCount: 0,
    ratePerNightPaise: 0,
    gstRateMode: "auto" as GstRateMode,
    specialRequests: ""
  });
  const [editForm, setEditForm] = useState({
    guestName: "",
    mobile: "",
    email: "",
    roomId: "",
    checkInDate: "",
    checkOutDate: "",
    checkInTime: "12:00",
    checkOutTime: "09:30",
    ratePerNightPaise: 250000,
    gstRateMode: "auto" as GstRateMode,
    adultsCount: 2,
    childrenCount: 0,
    source: "reception",
    advancePaidPaise: 0,
    paymentMode: "Cash",
    specialRequests: "",
    notes: ""
  });
  const [extendDate, setExtendDate] = useState("");
  const [targetRoomId, setTargetRoomId] = useState("");
  const [changeRoomReason, setChangeRoomReason] = useState("");
  const [cancelReasonOption, setCancelReasonOption] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const fetchReservations = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("includeWalkInCheckouts", "true");
      if (search) params.set("search", search);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (roomTypeFilter !== "all") params.set("roomTypeId", roomTypeFilter);
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);

      const res = await fetch(`/api/v1/reservations?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setReservations(data.reservations || []);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const fetchCalendar = async (start = calStartDate, days = calDays) => {
    try {
      const params = new URLSearchParams();
      if (start) params.set("startDate", start);
      params.set("days", String(days));
      const res = await fetch(`/api/v1/reservations/calendar?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setCalendarDates(data.dates || []);
        setCalendarRooms(data.rooms || []);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const fetchAvailableRooms = async (
    inDate: string,
    outDate: string,
    opts?: {
      checkInTime?: string;
      checkOutTime?: string;
      excludeReservationId?: string;
      excludeGroupBookingId?: string;
    }
  ) => {
    const seq = ++availReqSeqRef.current;
    if (!inDate || !outDate || outDate < inDate || (outDate === inDate && (!opts?.checkInTime || !opts?.checkOutTime || opts.checkOutTime <= opts.checkInTime))) {
      setAvailableRoomsList([]);
      setAllRoomsAvailability([]);
      setSelectedGroupRoomIds([]);
      setCreateForm(prev => ({ ...prev, roomId: "" }));
      return;
    }
    setAvailabilityLoading(true);
    try {
      const res = await fetch("/api/v1/reservations/search-availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          checkInDate: inDate,
          checkOutDate: outDate,
          checkInTime: opts?.checkInTime || undefined,
          checkOutTime: opts?.checkOutTime || undefined,
          excludeReservationId: opts?.excludeReservationId || undefined,
          excludeGroupBookingId: opts?.excludeGroupBookingId || undefined
        })
      });
      if (seq !== availReqSeqRef.current) return;
      if (res.ok) {
        const data = await res.json();
        const avail = data.availableRooms || [];
        const all = data.allRooms || avail.map((r: any) => ({ ...r, available: true, lockReason: null }));
        setAvailableRoomsList(avail);
        setAllRoomsAvailability(all);
        const availIds = new Set(avail.map((x: any) => x.id));
        setSelectedGroupRoomIds(prev => prev.filter(id => availIds.has(id)));
        setCreateForm(prev => {
          if (avail.length === 0) {
            return { ...prev, roomId: "" };
          }
          if (!prev.roomId || !availIds.has(prev.roomId)) {
            const first = avail[0];
            return {
              ...prev,
              roomId: first.id,
              ratePerNightPaise: prev.ratePerNightPaise || first.baseRatePaise || 250000
            };
          }
          return prev;
        });
      }
    } catch {} finally {
      if (seq === availReqSeqRef.current) {
        setAvailabilityLoading(false);
      }
    }
  };

  const fetchGroupBookings = async () => {
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (startDate) params.set("startDate", startDate);
      if (endDate) params.set("endDate", endDate);
      const res = await fetch(`/api/v1/group-bookings?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setGroupBookingsList(data.groups || []);
      }
    } catch {}
  };

  useEffect(() => {
    fetchReservations();
    fetchGroupBookings();
  }, [search, statusFilter, roomTypeFilter, startDate, endDate]);

  useEffect(() => {
    fetchCalendar();
  }, [calStartDate, calDays]);

  useEffect(() => {
    if (createModalOpen) {
      fetchAvailableRooms(createForm.checkInDate, createForm.checkOutDate, {
        checkInTime: createForm.checkInTime,
        checkOutTime: createForm.checkOutTime
      });
    }
  }, [createModalOpen, createForm.checkInDate, createForm.checkOutDate, createForm.checkInTime, createForm.checkOutTime]);

  useEffect(() => {
    if (editModalRes && editForm.checkInDate && editForm.checkOutDate) {
      fetchAvailableRooms(editForm.checkInDate, editForm.checkOutDate, {
        checkInTime: editForm.checkInTime,
        checkOutTime: editForm.checkOutTime,
        excludeReservationId: editModalRes.id
      });
    }
  }, [editModalRes?.id, editForm.checkInDate, editForm.checkOutDate, editForm.checkInTime, editForm.checkOutTime]);

  useEffect(() => {
    if (editGroupModal && editGroupModal.checkInDate && editGroupModal.checkOutDate) {
      fetchAvailableRooms(editGroupModal.checkInDate, editGroupModal.checkOutDate, {
        excludeGroupBookingId: editGroupModal.id
      });
    }
  }, [editGroupModal?.id, editGroupModal?.checkInDate, editGroupModal?.checkOutDate]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    try {
      if (createBookingKind === "group") {
        if (selectedGroupRoomIds.length === 0) {
          setActionError("Select at least one room for the Group Registration.");
          return;
        }
        const res = await fetch("/api/v1/group-bookings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            saveMode: groupExtraForm.saveMode,
            leadGuest: {
              fullName: createForm.guestName,
              mobile: createForm.mobile,
              email: createForm.email || undefined
            },
            billToType: groupExtraForm.billToType,
            companyPayload:
              groupExtraForm.billToType === "company"
                ? {
                    name: groupExtraForm.companyName,
                    gstin: groupExtraForm.companyGstin || undefined
                  }
                : undefined,
            groupName: groupExtraForm.groupName || undefined,
            purpose: groupExtraForm.purpose,
            source: createForm.source === "reception" ? "walk_in" : createForm.source,
            checkInAt: `${createForm.checkInDate}T${createForm.checkInTime || "12:00"}:00+05:30`,
            checkOutAt: `${createForm.checkOutDate}T${createForm.checkOutTime || "09:30"}:00+05:30`,
            rooms: selectedGroupRoomIds.map(rid => {
              const cfg = groupRoomConfigs[rid];
              const rm = availableRoomsList.find(x => x.id === rid);
              return {
                roomId: rid,
                isDriverRoom: Boolean(cfg?.isDriverRoom),
                appliedRatePaise: cfg?.ratePerNightPaise ?? rm?.baseRatePaise ?? 250000
              };
            }),
            advancePaidPaise: createForm.advancePaidPaise,
            paymentMode: createForm.paymentMode,
            gstRateMode: createForm.gstRateMode,
            gstOverridePercent: parseGstOverridePercent(createForm.gstRateMode),
            notes: createForm.specialRequests || undefined
          })
        });
        const data = await res.json();
        if (res.ok) {
          setCreateModalOpen(false);
          setActionSuccess(`Group ${data.group.group_code} created!`);
          setTimeout(() => setActionSuccess(null), 3000);
          fetchGroupBookings();
          fetchReservations();
          fetchCalendar();
          navigate(`/group-bookings/${data.group.id}`);
        } else {
          setActionError(data.error || "Failed to create group registration");
        }
        return;
      }

      const res = await fetch("/api/v1/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...createForm,
          gstOverridePercent: parseGstOverridePercent(createForm.gstRateMode)
        })
      });
      const data = await res.json();
      if (res.ok) {
        setCreateModalOpen(false);
        setActionSuccess("Reservation created successfully!");
        setTimeout(() => setActionSuccess(null), 3000);
        fetchReservations();
        fetchCalendar();
      } else {
        setActionError(data.error || "Failed to create reservation");
      }
    } catch (err: any) {
      setActionError(err.message || "Failed to create reservation");
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalRes) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/reservations/${editModalRes.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...editForm,
          gstOverridePercent: parseGstOverridePercent(editForm.gstRateMode)
        })
      });
      if (res.ok) {
        setEditModalRes(null);
        setActionSuccess("Reservation updated successfully!");
        setTimeout(() => setActionSuccess(null), 3000);
        fetchReservations();
        fetchCalendar();
      } else {
        const data = await res.json();
        setActionError(data.error || "Failed to update reservation");
      }
    } catch (err: any) {
      setActionError(err.message || "Failed to update reservation");
    }
  };

  const openEditGroupModal = async (groupId: string) => {
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/group-bookings/${groupId}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setActionError(err.error || "Failed to load group details for editing");
        return;
      }
      const data = await res.json();
      const g = data.group;
      const lg = data.leadGuest;
      const comp = data.company;
      const roomLines = (data.rooms || []).filter((r: any) => r.status !== "cancelled");
      const cIn = (g.check_in_at || "").slice(0, 10);
      const cOut = (g.check_out_at || "").slice(0, 10);
      if (cIn && cOut) {
        fetchAvailableRooms(cIn, cOut, { excludeGroupBookingId: g.id });
      }
      setEditGroupModal({
        id: g.id,
        groupCode: g.group_code,
        status: g.status,
        groupName: g.group_name || "",
        purpose: g.purpose || "family",
        source: g.source || "phone",
        billToType: g.bill_to_type === "company" ? "company" : "lead_guest",
        companyName: comp?.name || "",
        companyGstin: comp?.gstin || "",
        companyAddress: comp?.billing_address || comp?.address || "",
        poNumber: g.po_number || "",
        creditTermsDays: Number(g.credit_terms_days || 0),
        leadName: lg?.fullName || "",
        leadMobile: lg?.mobile || "",
        leadEmail: lg?.email || "",
        leadAddress: lg?.address || "",
        checkInDate: cIn,
        checkOutDate: cOut,
        notes: g.notes || "",
        advancePaidPaise: Number(g.advance_paid_paise || 0),
        paymentMode: g.advance_payment_mode || "Cash",
        gstRateMode: ((g as any).gst_rate_mode as GstRateMode) || "auto",
        rooms: roomLines.map((r: any) => ({
          roomLineId: r.id,
          roomId: r.room_id,
          roomNumber: r.room_number,
          roomTypeName: r.room_type_name,
          appliedRateRupees: Math.round((r.applied_rate_paise || 0) / 100),
          adultsCount: Number(r.adults_count || 2),
          childrenCount: Number(r.children_count || 0),
          extraBed: Boolean(r.extra_bed),
          extraBedChargeRupees: Math.round((r.extra_bed_charge_paise || 0) / 100),
          isDriverRoom: Boolean(r.is_driver_room),
          status: r.status
        }))
      });
    } catch (err: any) {
      setActionError(err.message || "Failed to load group details");
    }
  };

  const handleEditGroupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editGroupModal) return;
    setEditGroupSaving(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/group-bookings/${editGroupModal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupName: editGroupModal.groupName,
          purpose: editGroupModal.purpose,
          source: editGroupModal.source,
          status: ["quotation", "tentative", "confirmed"].includes(editGroupModal.status)
            ? editGroupModal.status
            : undefined,
          billToType: editGroupModal.billToType,
          company:
            editGroupModal.billToType === "company"
              ? {
                  name: editGroupModal.companyName,
                  gstin: editGroupModal.companyGstin,
                  address: editGroupModal.companyAddress
                }
              : undefined,
          poNumber: editGroupModal.poNumber,
          creditTermsDays: editGroupModal.creditTermsDays,
          notes: editGroupModal.notes,
          advancePaidPaise: editGroupModal.advancePaidPaise,
          advancePaymentMode: editGroupModal.paymentMode,
          gstRateMode: editGroupModal.gstRateMode,
          gstOverridePercent: parseGstOverridePercent(editGroupModal.gstRateMode),
          checkInAt: `${editGroupModal.checkInDate}T12:00:00+05:30`,
          checkOutAt: `${editGroupModal.checkOutDate}T09:30:00+05:30`,
          leadGuest: {
            fullName: editGroupModal.leadName,
            mobile: editGroupModal.leadMobile,
            email: editGroupModal.leadEmail,
            address: editGroupModal.leadAddress
          },
          roomRates: editGroupModal.rooms.map(r => ({
            roomLineId: r.roomLineId,
            roomId: r.roomId,
            appliedRatePaise: Math.max(0, Math.round(r.appliedRateRupees * 100)),
            adultsCount: r.adultsCount,
            childrenCount: r.childrenCount,
            extraBed: r.extraBed,
            extraBedChargePaise: Math.max(0, Math.round(r.extraBedChargeRupees * 100)),
            isDriverRoom: r.isDriverRoom
          }))
        })
      });
      if (res.ok) {
        setEditGroupModal(null);
        setActionSuccess("Group reservation updated successfully!");
        setTimeout(() => setActionSuccess(null), 3000);
        fetchGroupBookings();
        fetchCalendar();
      } else {
        const data = await res.json().catch(() => ({}));
        setActionError(data.error || "Failed to update group reservation");
      }
    } catch (err: any) {
      setActionError(err.message || "Failed to update group reservation");
    } finally {
      setEditGroupSaving(false);
    }
  };

  const handleExtendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendModalRes || !extendDate) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/reservations/${extendModalRes.id}/extend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newCheckOutDate: extendDate })
      });
      const data = await res.json();
      if (res.ok) {
        setExtendModalRes(null);
        setActionSuccess(`Reservation extended to ${extendDate}! Additional charge: ${formatPaiseToINR(data.additionalPaise || 0)}`);
        setTimeout(() => setActionSuccess(null), 4000);
        fetchReservations();
        fetchCalendar();
      } else {
        setActionError(data.error || "Failed to extend reservation");
      }
    } catch (err: any) {
      setActionError(err.message || "Failed to extend reservation");
    }
  };

  const handleDownloadIndividualInvoice = async (resItem: ReservationItem) => {
    setDownloadingInvoiceId(resItem.id);
    setActionError(null);
    try {
      const urlPath =
        resItem.recordKind === "walkin_checkout" && resItem.invoiceId
          ? `/api/v1/printing/pdf/${encodeURIComponent(resItem.invoiceId)}?format=a4`
          : `/api/v1/reservations/${encodeURIComponent(resItem.id)}/invoice/pdf?format=a4`;
      const resp = await fetch(urlPath, {
        credentials: "include"
      });
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to download invoice PDF");
      }
      const blob = await resp.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const refPart = (resItem.invoiceNumber || resItem.bookingReference || resItem.id.slice(-8)).replace(/[^a-zA-Z0-9-_]/g, "_");
      a.download = `Invoice-${refPart}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      setActionError(err?.message || "Failed to download invoice PDF");
    } finally {
      setDownloadingInvoiceId(null);
    }
  };

  const handleChangeRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeRoomModalRes || !targetRoomId) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/reservations/${changeRoomModalRes.id}/change-room`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newRoomId: targetRoomId, reason: changeRoomReason })
      });
      const data = await res.json();
      if (res.ok) {
        setChangeRoomModalRes(null);
        setActionSuccess(`Reassigned to room ${data.newRoomNumber}!`);
        setTimeout(() => setActionSuccess(null), 3000);
        fetchReservations();
        fetchCalendar();
      } else {
        setActionError(data.error || "Failed to change room");
      }
    } catch (err: any) {
      setActionError(err.message || "Failed to change room");
    }
  };

  const handleCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModalRes || !cancelReason.trim()) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/reservations/${cancelModalRes.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: cancelReason })
      });
      const data = await res.json();
      if (res.ok) {
        setCancelModalRes(null);
        setActionSuccess(`Reservation cancelled. Fee applied: ${formatPaiseToINR(data.cancellationFeePaise || 0)}`);
        setTimeout(() => setActionSuccess(null), 4000);
        fetchReservations();
        fetchCalendar();
      } else {
        setActionError(data.error || "Failed to cancel reservation");
      }
    } catch (err: any) {
      setActionError(err.message || "Failed to cancel reservation");
    }
  };

  const handleDirectCheckin = (resItem: ReservationItem) => {
    const firstRoom = resItem.rooms?.[0];
    navigate("/checkin", {
      state: {
        reservation: {
          id: resItem.id,
          guestName: resItem.guestName,
          mobile: resItem.guestMobile,
          checkInDate: firstRoom?.checkInDate,
          checkOutDate: firstRoom?.checkOutDate,
          checkInTime: (firstRoom as any)?.checkInTime || (resItem as any).checkInTime,
          checkOutTime: (firstRoom as any)?.checkOutTime || (resItem as any).checkOutTime,
          adultsCount: (resItem as any).adultsCount,
          childrenCount: (resItem as any).childrenCount,
          email: resItem.guestEmail,
          roomTypeId: firstRoom?.roomTypeId || "rt_deluxe",
          assignedRoomId: firstRoom?.roomId,
          assignedRoomNumber: firstRoom?.roomNumber,
          ratePerNightPaise: firstRoom?.ratePerNightPaise,
          gstRatePercent: firstRoom?.gstRatePercent,
          gstRateMode: (firstRoom as any)?.gstRateMode || (resItem as any).gstRateMode || (firstRoom?.gstRatePercent === 0 ? "0" : "auto"),
          advancePaise: (resItem as any).advancePaidPaise || 0
        }
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-white p-5 rounded-2xl border border-gray-200 shadow-xs">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-black text-gray-900 tracking-tight">📅 Reservations</h1>
            <span className="bg-blue-100 text-blue-800 text-xs font-bold px-2.5 py-0.5 rounded-full">
              {reservations.length} Bookings
            </span>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Mandarmani Property Inventory (16 Rooms across 2 Floors) · Direct Reception & Automated Online Inflow
          </p>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto flex-wrap">
          <button
            onClick={() => {
              const headers = ["Ref", "Guest", "Mobile", "Room", "Check-In", "Check-Out", "Rate", "Status"];
              const rows = reservations.map(r => [
                r.bookingReference || r.id,
                r.guestName,
                r.guestMobile,
                r.rooms?.[0]?.roomNumber || "Unassigned",
                r.rooms?.[0]?.checkInDate || "",
                r.rooms?.[0]?.checkOutDate || "",
                ((r.rooms?.[0]?.ratePerNightPaise || 0) / 100).toFixed(2),
                r.status
              ]);
              const csv = [headers, ...rows].map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
              const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `reservations-${new Date().toISOString().slice(0, 10)}.csv`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="px-3 py-1.5 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700"
          >
            Export CSV
          </button>
          <button
            onClick={() => navigate("/group-bookings")}
            className="px-3 py-1.5 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-xs font-bold text-indigo-800"
          >
            👥 Group Bookings
          </button>
          {/* View mode toggle */}
          <div className="flex bg-gray-100 p-1 rounded-xl border border-gray-200 text-xs font-bold">
            <button
              onClick={() => setViewMode("list")}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${
                viewMode === "list" ? "bg-white text-gray-900 shadow-xs" : "text-gray-500 hover:text-gray-900"
              }`}
            >
              <List className="w-3.5 h-3.5" /> List View
            </button>
            <button
              onClick={() => setViewMode("calendar")}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${
                viewMode === "calendar" ? "bg-white text-gray-900 shadow-xs" : "text-gray-500 hover:text-gray-900"
              }`}
            >
              <Calendar className="w-3.5 h-3.5" /> Calendar View
            </button>
          </div>

          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setActionError(null);
              setCreateBookingKind(bookingSection);
              setSelectedGroupRoomIds([]);
              setCreateForm({
                guestName: "",
                mobile: "",
                email: "",
                roomId: "",
                checkInDate: toLocalIso(new Date()),
                checkOutDate: toLocalIso(new Date(Date.now() + 86400000)),
                checkInTime: "12:00",
                checkOutTime: "09:30",
                advancePaidPaise: 0,
                paymentMode: "Cash",
                source: "reception",
                adultsCount: 2,
                childrenCount: 0,
                ratePerNightPaise: 250000,
                gstRateMode: "auto",
                specialRequests: ""
              });
              setCreateModalOpen(true);
            }}
            className="flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> New {bookingSection === "group" ? "Group" : "Individual"} Booking
          </Button>
        </div>
      </div>

      {/* 2-Section Switcher: Individual vs Group Reservations */}
      <div className="flex flex-wrap items-center gap-2 bg-white p-2 rounded-2xl border border-gray-200 shadow-xs">
        <button
          onClick={() => setBookingSection("individual")}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-bold transition-all ${
            bookingSection === "individual"
              ? "bg-[#14307a] text-white shadow-xs"
              : "bg-gray-50 text-gray-700 hover:bg-gray-100"
          }`}
        >
          🛏️ Individual Reservations ({reservations.length})
        </button>
        <button
          onClick={() => setBookingSection("group")}
          className={`flex-1 sm:flex-none px-4 py-2 rounded-xl text-xs font-bold transition-all ${
            bookingSection === "group"
              ? "bg-[#14307a] text-white shadow-xs"
              : "bg-gray-50 text-gray-700 hover:bg-gray-100"
          }`}
        >
          👥 Group Reservations ({groupBookingsList.length})
        </button>
        <div className="flex flex-wrap items-center gap-1.5 sm:ml-auto">
          <button
            type="button"
            onClick={() => {
              setStatusFilter("all");
              setExcludedOnlyFilter(false);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
              statusFilter === "all" && !excludedOnlyFilter
                ? "bg-slate-800 text-white"
                : "bg-gray-100 text-gray-700 hover:bg-gray-200"
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => {
              setStatusFilter("checked_out");
              setExcludedOnlyFilter(false);
            }}
            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
              statusFilter === "checked_out" && !excludedOnlyFilter
                ? "bg-amber-600 text-white"
                : "bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100"
            }`}
          >
            Checked Out Only
          </button>
          {canManageReportExclusions && (
            <button
              type="button"
              onClick={() => {
                setStatusFilter("checked_out");
                setExcludedOnlyFilter(true);
              }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                excludedOnlyFilter
                  ? "bg-rose-700 text-white"
                  : "bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100"
              }`}
            >
              Excluded from Report
            </button>
          )}
        </div>
      </div>

      {viewMode === "list" && bookingSection === "group" && (
        <div className="space-y-3">
          {groupBookingsList.filter(gb => !excludedOnlyFilter || gb.excludedFromReport).length === 0 ? (
            <Card className="p-8 text-center text-xs text-gray-500">
              {excludedOnlyFilter
                ? "No checked-out group bills are currently excluded from reports."
                : <>No group reservations match this filter. Click <strong>New Group Booking</strong> above to register a group.</>}
            </Card>
          ) : (
            groupBookingsList
              .filter(gb => !excludedOnlyFilter || gb.excludedFromReport)
              .map(gb => (
              <Card key={gb.id} className="p-4 hover:border-indigo-300 transition-all">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-extrabold px-2 py-0.5 rounded bg-indigo-100 text-indigo-900">
                        {gb.groupCode}
                      </span>
                      <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        gb.status === "checked_out" ? "bg-slate-200 text-slate-800" :
                        gb.status === "checked_in" || gb.status === "partly_checked_in" ? "bg-emerald-100 text-emerald-800" :
                        gb.status === "cancelled" ? "bg-rose-100 text-rose-800" :
                        "bg-blue-100 text-blue-800"
                      }`}>
                        {String(gb.status).replace(/_/g, " ")}
                      </span>
                      {gb.excludedFromReport && (
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                          Excluded from Report
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-bold text-gray-900">
                      {gb.companyName || gb.leadGuestName}{" "}
                      <span className="text-xs font-normal text-gray-500">
                        {gb.companyName ? `(Lead: ${gb.leadGuestName})` : gb.leadGuestMobile}
                      </span>
                    </div>
                    <div className="text-xs text-gray-600 flex flex-wrap gap-x-4 gap-y-1">
                      <span>{(gb.checkInAt || "").slice(0, 10)} → {(gb.checkOutAt || "").slice(0, 10)}</span>
                      <span><strong>{gb.roomsCount} Rooms</strong> · {gb.guestsCount} Pax</span>
                      <span className={gb.excludedFromReport ? "line-through text-gray-400" : ""}>
                        Total: <strong>{formatPaiseToINR(gb.totalPaise)}</strong>
                      </span>
                      <span className="text-amber-700 font-semibold">Balance: {formatPaiseToINR(gb.balancePaise)}</span>
                    </div>
                    {gb.excludedFromReport && gb.excludeReportReason && (
                      <div className="text-[11px] text-amber-800 font-medium bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 inline-block">
                        Removed from Total Sales: {gb.excludeReportReason}
                      </div>
                    )}
                    {gb.status === "cancelled" && gb.cancelReason && (
                      <div className="text-[11px] text-rose-600 font-medium">
                        Cancellation reason: {gb.cancelReason}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {!["checked_out", "cancelled"].includes(gb.status) && (
                      <Button size="sm" variant="secondary" onClick={() => openEditGroupModal(gb.id)}>
                        <Edit2 className="w-3.5 h-3.5 mr-1" /> Edit
                      </Button>
                    )}
                    {gb.status === "checked_out" && canManageReportExclusions && (
                      gb.excludedFromReport ? (
                        <Button
                          size="sm"
                          variant="muted"
                          onClick={() =>
                            setExcludeReportTarget({
                              mode: "restore",
                              targetKind: "group_booking",
                              targetId: gb.id,
                              partyName: gb.companyName || gb.leadGuestName,
                              referenceLabel: gb.groupCode,
                              amountPaise: gb.totalPaise,
                              existingReason: gb.excludeReportReason
                            })
                          }
                          className="text-xs flex items-center gap-1 border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold"
                        >
                          <RotateCcw className="w-3.5 h-3.5" /> Restore to Report
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="muted"
                          onClick={() =>
                            setExcludeReportTarget({
                              mode: "exclude",
                              targetKind: "group_booking",
                              targetId: gb.id,
                              partyName: gb.companyName || gb.leadGuestName,
                              referenceLabel: gb.groupCode,
                              amountPaise: gb.totalPaise
                            })
                          }
                          className="text-xs flex items-center gap-1 border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold"
                          title="Exclude this checkout bill from Total Sales & reports"
                        >
                          <EyeOff className="w-3.5 h-3.5" /> Not Include in Report
                        </Button>
                      )
                    )}
                    {!["checked_in", "partly_checked_in", "checked_out", "cancelled"].includes(gb.status) && (
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          setCancelGroupTarget({
                            id: gb.id,
                            groupCode: gb.groupCode,
                            groupName: gb.groupName,
                            companyName: gb.companyName,
                            leadGuestName: gb.leadGuestName,
                            roomsCount: gb.roomsCount
                          })
                        }
                        className="text-xs flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Cancel
                      </Button>
                    )}
                    {!["checked_in", "partly_checked_in", "checked_out"].includes(gb.status) && (
                      <Button
                        size="sm"
                        variant="muted"
                        onClick={() =>
                          setDeleteBookingTarget({
                            kind: "group",
                            id: gb.id,
                            label: `${gb.groupCode} (${gb.companyName || gb.leadGuestName})`,
                            advancePaise: Number(gb.paidPaise || 0)
                          })
                        }
                        className="text-xs flex items-center gap-1 text-rose-700 border border-rose-300 bg-rose-50 hover:bg-rose-100"
                        title="Permanently delete group reservation"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Delete
                      </Button>
                    )}
                    <Button size="sm" variant="primary" onClick={() => navigate(`/group-bookings/${gb.id}`)}>
                      Open Group Details
                    </Button>
                  </div>
                </div>
              </Card>
            ))
          )}
        </div>
      )}

      {/* Success / Error Alerts */}
      {actionSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          {actionSuccess}
        </div>
      )}
      {actionError && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2">
          <XCircle className="w-4 h-4 text-rose-600 flex-shrink-0" />
          {actionError}
        </div>
      )}

      {/* Filter Toolbar */}
      {viewMode === "list" && (
      <Card className="p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Search */}
          <div className="relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search guest, mobile, room..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
            />
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-medium bg-white"
          >
            <option value="all">All Statuses</option>
            <option value="confirmed">Confirmed</option>
            <option value="pending">Pending</option>
            <option value="checked_in">Checked In</option>
            <option value="checked_out">Checked Out</option>
            <option value="cancelled">Cancelled</option>
          </select>

          {/* Room Type Filter */}
          <select
            value={roomTypeFilter}
            onChange={e => setRoomTypeFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-medium bg-white"
          >
            <option value="all">All Room Types</option>
            <option value="rt_sea_view">Sea View Room</option>
            <option value="rt_deluxe">Deluxe Room</option>
            <option value="rt_driver">Driver Room</option>
          </select>

          {/* Date from */}
          <input
            type="date"
            value={startDate}
            onChange={e => setStartDate(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-white"
            title="Check-in from date"
          />

          {/* Date to */}
          <input
            type="date"
            value={endDate}
            onChange={e => setEndDate(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-white"
            title="Check-in to date"
          />
        </div>
        <div className="mt-2 flex items-center justify-end">
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              checked={hideTestData}
              onChange={e => setHideTestData(e.target.checked)}
            />
            Hide test data
          </label>
        </div>
      </Card>
      )}

      {/* Main View: List (Individual) or Calendar (All Bookings) */}
      {viewMode === "list" && bookingSection === "individual" && (
        <div className="space-y-3">
          {reservations.length === 0 ? (
            <Card className="p-12 text-center text-gray-500">
              <Calendar className="w-12 h-12 text-gray-300 mx-auto mb-3" />
              <b className="text-base text-gray-800 block">No reservations found</b>
              <p className="text-xs text-gray-500 mt-1">Try adjusting your search criteria or create a new booking.</p>
              <div className="mt-2 flex items-center justify-end">
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              checked={hideTestData}
              onChange={e => setHideTestData(e.target.checked)}
            />
            Hide test data
          </label>
        </div>
      </Card>
          ) : (
            reservations
              .filter(res => !hideTestData || !(res as any).isTest)
              .filter(res => !excludedOnlyFilter || res.excludedFromReport)
              .map(res => {
              const firstRoom = res.rooms?.[0];
              const isWalkInCheckout = res.recordKind === "walkin_checkout";
              const isConfirmed = res.status === "confirmed";
              const isPending = res.status === "pending" || res.status === "held" || res.status === "pending_confirmation";
              const isCheckedIn = res.status === "checked_in";
              const isCheckedOut = res.status === "checked_out";
              const exclTargetKind = isWalkInCheckout ? (res.invoiceId ? "invoice" : "stay") : "reservation";
              const exclTargetId = isWalkInCheckout ? (res.invoiceId || res.stayId || res.id) : res.id;

              return (
                <Card key={`${res.recordKind || "res"}_${res.id}`} className="p-4 transition-all hover:border-blue-300 shadow-xs">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    {/* Guest & Room Details */}
                    <div className="space-y-1.5 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full uppercase tracking-wider ${
                          isConfirmed ? "bg-blue-100 text-blue-800" :
                          isPending ? "bg-amber-100 text-amber-800" :
                          isCheckedIn ? "bg-emerald-100 text-emerald-800" :
                          isCheckedOut ? "bg-slate-200 text-slate-800" :
                          "bg-rose-100 text-rose-800"
                        }`}>
                          {String(res.status).replace(/_/g, " ")}
                        </span>
                        {(res.invoiceNumber || res.bookingReference) && (
                          <span className="font-mono text-xs font-bold text-indigo-900 bg-indigo-50 px-2 py-0.5 rounded">
                            {res.invoiceNumber || res.bookingReference}
                          </span>
                        )}
                        {res.source && (
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            {res.source === "walk_in" ? "WALK-IN" : res.source === "hourly" ? "HOURLY STAY" : res.source}
                          </span>
                        )}
                        <span className="text-xs text-gray-400 font-mono">ID: {res.id.slice(-8)}</span>
                        {res.excludedFromReport && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase bg-amber-100 text-amber-900 border border-amber-300">
                            Excluded from Report
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <b className="text-base text-gray-900 font-bold">{res.guestName}</b>
                        {res.guestMobile && (
                          <span className="text-xs text-gray-500 flex items-center gap-1">
                            <Phone className="w-3 h-3" /> {res.guestMobile}
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-gray-600 flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span>
                          Room: <strong className="text-blue-900">{firstRoom?.roomNumber || "Unassigned"}</strong>
                        </span>
                        <span>
                          Stay: <strong>{firstRoom?.checkInDate}</strong> to <strong>{firstRoom?.checkOutDate}</strong>
                        </span>
                        {res.invoiceTotalPaise !== undefined && res.invoiceTotalPaise !== null && (
                          <span className={res.excludedFromReport ? "line-through text-gray-400" : ""}>
                            Total: <strong className="text-[#14307a]">{formatPaiseToINR(res.invoiceTotalPaise)}</strong>
                          </span>
                        )}
                        {firstRoom?.ratePerNightPaise ? (
                          <span>
                            {res.stayType === "hourly" ? "Tariff:" : "Rate:"}{" "}
                            <strong>
                              {formatPaiseToINR(firstRoom.ratePerNightPaise)}
                              {res.stayType === "hourly" ? "" : "/night"}
                            </strong>
                          </span>
                        ) : null}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            ((firstRoom as any)?.gstRateMode === "0" || firstRoom?.gstRatePercent === 0)
                              ? "bg-amber-100 text-amber-900 border border-amber-300"
                              : "bg-blue-50 text-[#14307a] border border-blue-200"
                          }`}
                        >
                          {((firstRoom as any)?.gstRateMode === "0" || firstRoom?.gstRatePercent === 0)
                            ? "Without GST (0%)"
                            : `With GST (${firstRoom?.gstRatePercent ?? resolveAccommodationGstRateFromTariff(firstRoom?.ratePerNightPaise || 250000)}%)`}
                        </span>
                        {(res as any).advancePaidPaise > 0 && (
                          <span className="text-emerald-700 font-semibold">
                            Advance: {formatPaiseToINR((res as any).advancePaidPaise)}
                          </span>
                        )}
                      </div>

                      {res.excludedFromReport && res.excludeReportReason && (
                        <div className="text-[11px] text-amber-800 font-medium bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 inline-block">
                          Removed from Total Sales: {res.excludeReportReason}
                        </div>
                      )}

                      {(res as any).special_requests && (
                        <div className="text-xs text-amber-800 bg-amber-50 px-2 py-1 rounded border border-amber-200 inline-block">
                          Note: {(res as any).special_requests}
                        </div>
                      )}
                      {res.cancelReason && (
                        <div className="text-xs text-rose-600 italic">
                          Cancellation note: {res.cancelReason} · Fee: {formatPaiseToINR(res.cancellationFeePaise || 0)}
                        </div>
                      )}
                    </div>

                    {/* Operational Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 justify-end">
                      {isConfirmed && (
                        <Button
                          size="sm"
                          variant="primary"
                          onClick={() => handleDirectCheckin(res)}
                          className="bg-emerald-700 hover:bg-emerald-800 text-white flex items-center gap-1 font-bold text-xs"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Check In
                        </Button>
                      )}

                      {isConfirmed && (
                        <>
                          <Button
                            size="sm"
                            variant="muted"
                            onClick={() => {
                              setExtendDate(firstRoom?.checkOutDate || "");
                              setExtendModalRes(res);
                            }}
                            className="text-xs flex items-center gap-1"
                            title="Extend check-out date"
                          >
                            <CalendarDays className="w-3.5 h-3.5" /> Extend
                          </Button>

                          <Button
                            size="sm"
                            variant="muted"
                            onClick={() => {
                              if (firstRoom) {
                                fetchAvailableRooms(firstRoom.checkInDate, firstRoom.checkOutDate, {
                                  checkInTime: (firstRoom as any).checkInTime || undefined,
                                  checkOutTime: (firstRoom as any).checkOutTime || undefined,
                                  excludeReservationId: res.id
                                });
                              }
                              setTargetRoomId("");
                              setChangeRoomReason("");
                              setChangeRoomModalRes(res);
                            }}
                            className="text-xs flex items-center gap-1"
                            title="Reassign to another room"
                          >
                            <DoorOpen className="w-3.5 h-3.5" /> Move Room
                          </Button>
                        </>
                      )}

                      {!isCheckedOut && res.status !== "cancelled" && (
                        <Button
                          size="sm"
                          variant="muted"
                          onClick={() => {
                            const cIn = firstRoom?.checkInDate || toLocalIso(new Date());
                            const cOut = firstRoom?.checkOutDate || toLocalIso(new Date(Date.now() + 86400000));
                            const cInTime = (firstRoom as any)?.checkInTime || (res as any).checkInTime || "12:00";
                            const cOutTime = (firstRoom as any)?.checkOutTime || (res as any).checkOutTime || "09:30";
                            setEditForm({
                              guestName: res.guestName,
                              mobile: res.guestMobile,
                              email: res.guestEmail || "",
                              roomId: firstRoom?.roomId || "",
                              checkInDate: cIn,
                              checkOutDate: cOut,
                              checkInTime: cInTime,
                              checkOutTime: cOutTime,
                              ratePerNightPaise: firstRoom?.ratePerNightPaise || 250000,
                              gstRateMode: (firstRoom as any)?.gstRateMode || ((res as any).gstRateMode as GstRateMode) || (firstRoom?.gstRatePercent === 0 ? "0" : "auto"),
                              adultsCount: (res as any).adultsCount || 2,
                              childrenCount: (res as any).childrenCount || 0,
                              source: res.source || "reception",
                              advancePaidPaise: (res as any).advancePaidPaise || 0,
                              paymentMode: (res as any).paymentMode || "Cash",
                              specialRequests: (res as any).specialRequests || (res as any).special_requests || "",
                              notes: (res as any).notes || ""
                            });
                            fetchAvailableRooms(cIn, cOut, {
                              checkInTime: cInTime,
                              checkOutTime: cOutTime,
                              excludeReservationId: res.id
                            });
                            setEditModalRes(res);
                          }}
                          className="text-xs flex items-center gap-1"
                        >
                          <Edit2 className="w-3.5 h-3.5" /> Edit
                        </Button>
                      )}

                      {res.status !== "cancelled" && (!isWalkInCheckout || Boolean(res.invoiceId) || Boolean(res.guestMobile)) && (
                        <>
                          {(!isWalkInCheckout || Boolean(res.invoiceId)) && (
                            <Button
                              size="sm"
                              variant="muted"
                              disabled={downloadingInvoiceId === res.id}
                              onClick={() => handleDownloadIndividualInvoice(res)}
                              className="text-xs flex items-center gap-1"
                              title={res.invoiceNumber ? `Download Invoice (${res.invoiceNumber})` : "Download Invoice PDF"}
                            >
                              <Download className="w-3.5 h-3.5" />
                              {downloadingInvoiceId === res.id ? "Downloading..." : "Download Invoice"}
                            </Button>
                          )}
                          {res.guestMobile && (
                            <Button
                              size="sm"
                              variant="muted"
                              onClick={() => {
                              const refCode = res.bookingReference || res.id.slice(-8);
                              const cIn = firstRoom?.checkInDate || res.checkInDate || "";
                              const cOut = firstRoom?.checkOutDate || res.checkOutDate || "";
                              const rNum = firstRoom?.roomNumber || res.assignedRoomNumber || "";
                              const rType = firstRoom?.roomTypeName || "Room";
                              const roomLabel = rNum ? `Room ${rNum} (${rType})` : rType;
                              const msg = isCheckedOut
                                ? `🌊 *Thank You for Staying With Us!*\nSafe travels, *${res.guestName}*! 🙏✨\n\nWe loved hosting you${rNum ? ` in *Room ${rNum}*` : ""} at *Hotel Coastal View*.${res.invoiceNumber ? `\n🧾 *Invoice:* #${res.invoiceNumber}` : ""}\n\n⭐ Enjoyed your stay? Please rate us on Google:\n${DEFAULT_GOOGLE_REVIEW_URL}\n\nHope to see you again soon! 💙`
                                : isCheckedIn
                                  ? `🙏 Namaste *${res.guestName}*!\nWelcome to *Hotel Coastal View* 🏨✨\n\n🚪 *Room:* ${roomLabel}\n📅 *Stay:* ${cIn} to ${cOut}\n\nNeed room service or any assistance? Message us here anytime! 😊`
                                  : `✅ *Booking Confirmed!*\nHello *${res.guestName}*, thank you for choosing *Hotel Coastal View* 🌴\n\n📋 *Booking Ref:* ${refCode}\n📅 *Check-in:* ${cIn}\n📅 *Check-out:* ${cOut}\n🏨 *Room:* ${roomLabel}\n\nWe look forward to hosting you! ✨`;
                              void dispatchClickToWhatsApp({
                                recipientMobile: res.guestMobile,
                                recipientName: res.guestName,
                                guestId: res.guestId,
                                templateKey: isCheckedOut ? "checkout_thanks" : isCheckedIn ? "welcome" : "booking_confirmation",
                                placeholders: {
                                  booking_ref: refCode,
                                  check_in_date: cIn,
                                  check_out_date: cOut,
                                  room_number: rNum,
                                  room_type: rType,
                                  review_link: DEFAULT_GOOGLE_REVIEW_URL
                                },
                                messageText: msg
                              });
                            }}
                            className="text-xs flex items-center gap-1 border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold"
                            title="Send 1-Click WhatsApp message to guest"
                          >
                            <MessageCircle className="w-3.5 h-3.5 text-[#25D366]" /> WhatsApp
                          </Button>
                          )}
                        </>
                      )}

                      {isConfirmed && (
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => {
                            setCancelReasonOption("");
                            setCancelReason("");
                            setCancelModalRes(res);
                          }}
                          className="text-xs flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Cancel
                        </Button>
                      )}

                      {isCheckedOut && canManageReportExclusions && (
                        res.excludedFromReport ? (
                          <Button
                            size="sm"
                            variant="muted"
                            onClick={() =>
                              setExcludeReportTarget({
                                mode: "restore",
                                targetKind: exclTargetKind,
                                targetId: exclTargetId,
                                partyName: res.guestName,
                                referenceLabel: res.invoiceNumber || res.bookingReference || res.id.slice(-8),
                                amountPaise: res.invoiceTotalPaise ?? null,
                                existingReason: res.excludeReportReason || null
                              })
                            }
                            className="text-xs flex items-center gap-1 border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-semibold"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Restore to Report
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="muted"
                            onClick={() =>
                              setExcludeReportTarget({
                                mode: "exclude",
                                targetKind: exclTargetKind,
                                targetId: exclTargetId,
                                partyName: res.guestName,
                                referenceLabel: res.invoiceNumber || res.bookingReference || res.id.slice(-8),
                                amountPaise: res.invoiceTotalPaise ?? null
                              })
                            }
                            className="text-xs flex items-center gap-1 border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 font-semibold"
                            title="Exclude this checkout bill from Total Sales & reports"
                          >
                            <EyeOff className="w-3.5 h-3.5" /> Not Include in Report
                          </Button>
                        )
                      )}

                      {!isCheckedIn && !isCheckedOut && !isWalkInCheckout && (
                        <Button
                          size="sm"
                          variant="muted"
                          onClick={() =>
                            setDeleteBookingTarget({
                              kind: "individual",
                              id: res.id,
                              label: `${res.guestName} (${firstRoom?.roomNumber ? `Room ${firstRoom.roomNumber}` : res.bookingReference || res.id.slice(-8)})`,
                              advancePaise: Number((res as any).advancePaidPaise || 0)
                            })
                          }
                          className="text-xs flex items-center gap-1 text-rose-700 border border-rose-300 bg-rose-50 hover:bg-rose-100"
                          title="Permanently delete reservation"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </Button>
                      )}
                    </div>
                  </div>
                  <div className="mt-2 flex items-center justify-end">
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              checked={hideTestData}
              onChange={e => setHideTestData(e.target.checked)}
            />
            Hide test data
          </label>
        </div>
      </Card>
              );
            })
          )}
        </div>
      )}

      {viewMode === "calendar" && (
        /* Calendar / Room Timeline Matrix */
        <Card className="p-4 overflow-x-auto">
          <div className="min-w-[800px]">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex flex-wrap items-center gap-2">
                <b className="text-sm font-bold text-gray-900 mr-2">Room Timeline & Availability Matrix</b>
                <button
                  type="button"
                  onClick={() => setCalStartDate(toLocalIso(new Date()))}
                  className="px-2.5 py-1 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700"
                >
                  Today
                </button>
                <input
                  type="date"
                  value={calStartDate}
                  onChange={e => e.target.value && setCalStartDate(e.target.value)}
                  className="px-2 py-1 text-xs border border-gray-300 rounded-lg bg-white font-semibold"
                  title="Calendar start date"
                />
                <div className="flex bg-gray-100 p-0.5 rounded-lg border border-gray-200 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setCalDays(14)}
                    className={`px-2 py-1 rounded-md ${calDays === 14 ? "bg-white text-gray-900 shadow-xs" : "text-gray-500"}`}
                  >
                    14d
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalDays(30)}
                    className={`px-2 py-1 rounded-md ${calDays === 30 ? "bg-white text-gray-900 shadow-xs" : "text-gray-500"}`}
                  >
                    30d
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 bg-emerald-500 rounded-sm"></span> Available</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 bg-blue-500 rounded-sm"></span> Reserved</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 bg-violet-500 rounded-sm"></span> Group Reserved</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 bg-indigo-600 rounded-sm"></span> Occupied (Stay)</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 bg-gray-400 rounded-sm"></span> Blocked</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 bg-rose-600 rounded-sm"></span> 2027 Holiday</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 bg-sky-600 rounded-sm"></span> Take Leave</span>
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 bg-amber-600 rounded-sm"></span> 2027 Long Wknd</span>
              </div>
            </div>

            <div className="mb-3">
              <LongWeekends2027Panel
                activeStartDate={calStartDate}
                activeDaysCount={calDays}
                onJumpToDate={jumpDate => setCalStartDate(jumpDate)}
                compact
              />
            </div>

            <table className="w-full text-xs border border-gray-200">
              <thead>
                <tr className="bg-gray-100">
                  <th className="p-2 border border-gray-200 text-left w-24 sticky left-0 bg-gray-100 z-10">Room</th>
                  {calendarDates.map(d => {
                    const freeLeft = calendarRooms.filter(
                      rm => (rm.dayStatuses?.[d]?.status || "available") === "available"
                    ).length;
                    const special = getSpecialCalendarDay(d);
                    const specialVis = getSpecialDayVisuals(special);
                    return (
                      <th
                        key={d}
                        title={special ? formatSpecialDayTooltip(special) : undefined}
                        className={`p-2 border border-gray-200 text-center text-[10px] font-mono ${
                          specialVis ? specialVis.headerClass : ""
                        }`}
                      >
                        <div>{d.slice(5)}</div>
                        {special && specialVis && (
                          <div className={`mt-0.5 text-[8px] font-sans font-extrabold px-1 rounded truncate max-w-[64px] mx-auto ${specialVis.badgeClass}`}>
                            {specialVis.tagText}
                          </div>
                        )}
                        <div
                          className={`mt-0.5 text-[9px] font-extrabold px-1 rounded-full inline-block ${
                            freeLeft === 0
                              ? "bg-rose-100 text-rose-800"
                              : freeLeft <= 3
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {freeLeft} left
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {calendarRooms.map(rm => (
                  <tr key={rm.id} className="hover:bg-gray-50">
                    <td className="p-2 border border-gray-200 font-bold sticky left-0 bg-white z-10">
                      Room {rm.roomNumber}
                      <span className="block text-[9px] text-gray-400 font-normal">Fl. {rm.floor}</span>
                    </td>
                    {calendarDates.map(d => {
                      const st = rm.dayStatuses?.[d];
                      const status = st?.status || "available";
                      const isGroup = Boolean(st?.groupCode || st?.groupBookingId);
                      const special = getSpecialCalendarDay(d);
                      const specialVis = getSpecialDayVisuals(special);
                      let bgClass = specialVis
                        ? `${specialVis.cellClass} hover:opacity-90 text-gray-900`
                        : "bg-emerald-50 hover:bg-emerald-100 text-emerald-800";
                      if (status === "reserved") {
                        bgClass = isGroup
                          ? "bg-violet-100 hover:bg-violet-200 text-violet-900 font-bold cursor-pointer"
                          : "bg-blue-100 hover:bg-blue-200 text-blue-900 font-bold cursor-pointer";
                      } else if (status === "occupied") {
                        bgClass = isGroup
                          ? "bg-violet-700 hover:bg-violet-800 text-white font-bold cursor-pointer"
                          : "bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer";
                      } else if (status === "blocked") {
                        bgClass = "bg-gray-300 text-gray-700 cursor-pointer";
                      }

                      return (
                        <td
                          key={d}
                          onClick={() => status !== "available" && setSelectedCalCell({ roomNumber: rm.roomNumber, date: d, st })}
                          title={`${rm.roomNumber} on ${d}: ${status}${special ? ` · ${special.label} (${special.clusterTitle})` : ""}${st?.groupCode ? ` [${st.groupCode}]` : ""}${st?.guestName ? ` (${st.guestName})` : ""}${st?.bookingReference ? ` · ${st.bookingReference}` : ""}`}
                          className={`p-1 border border-gray-200 text-center text-[10px] transition-colors ${bgClass}`}
                        >
                          {status === "reserved" ? (
                            <div className="leading-tight truncate max-w-[76px] mx-auto">
                              <div>{isGroup ? "👥 Grp" : "Res"}</div>
                              <div className="text-[8px] font-normal truncate">{st?.guestName}</div>
                            </div>
                          ) : status === "occupied" ? (
                            <div className="leading-tight truncate max-w-[76px] mx-auto">
                              <div>{isGroup ? "👥 In" : "In"}</div>
                              <div className="text-[8px] font-normal truncate">{st?.guestName}</div>
                            </div>
                          ) : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex items-center justify-end">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={hideTestData}
                onChange={e => setHideTestData(e.target.checked)}
              />
              Hide test data
            </label>
          </div>
        </Card>
      )}

      {/* CREATE DIRECT RESERVATION / GROUP REGISTRATION MODAL */}
      <Dialog
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title={createBookingKind === "group" ? "👥 New Group Registration" : "📅 New Individual Reservation"}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {actionError && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {actionError}
            </div>
          )}
          {/* Individual vs Group Toggle from Initial Info */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 rounded-xl text-xs font-bold">
            <button
              type="button"
              onClick={() => setCreateBookingKind("individual")}
              className={`py-2 rounded-lg transition-all ${
                createBookingKind === "individual" ? "bg-white text-[#14307a] shadow-xs" : "text-gray-600"
              }`}
            >
              🛏️ Individual (1 Room)
            </button>
            <button
              type="button"
              onClick={() => setCreateBookingKind("group")}
              className={`py-2 rounded-lg transition-all ${
                createBookingKind === "group" ? "bg-white text-[#14307a] shadow-xs" : "text-gray-600"
              }`}
            >
              👥 Group (Multiple Rooms)
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">
                {createBookingKind === "group" ? "Lead Guest Full Name *" : "Guest Full Name *"}
              </label>
              <input
                type="text"
                required
                value={createForm.guestName}
                onChange={e => setCreateForm({ ...createForm, guestName: e.target.value })}
                className="w-full p-2.5 text-xs border border-gray-300 rounded-xl"
                placeholder="e.g. Suman Chatterjee"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Mobile Number *</label>
              <input
                type="tel"
                required
                value={createForm.mobile}
                onChange={e => setCreateForm({ ...createForm, mobile: e.target.value })}
                className="w-full p-2.5 text-xs border border-gray-300 rounded-xl"
                placeholder="10-digit mobile"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Check-In Date *</label>
              <input
                type="date"
                required
                value={createForm.checkInDate}
                onChange={e => setCreateForm({ ...createForm, checkInDate: e.target.value })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Check-In Time</label>
              <input
                type="time"
                value={createForm.checkInTime}
                onChange={e => setCreateForm({ ...createForm, checkInTime: e.target.value || "12:00" })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Check-Out Date *</label>
              <input
                type="date"
                required
                value={createForm.checkOutDate}
                onChange={e => setCreateForm({ ...createForm, checkOutDate: e.target.value })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Check-Out Time</label>
              <input
                type="time"
                value={createForm.checkOutTime}
                onChange={e => setCreateForm({ ...createForm, checkOutTime: e.target.value || "09:30" })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              />
            </div>
          </div>

          {(createForm.checkOutDate < createForm.checkInDate ||
            (createForm.checkOutDate === createForm.checkInDate && createForm.checkOutTime <= createForm.checkInTime)) && (
            <div className="p-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold">
              Check-out date/time must be after check-in date/time to check room availability.
            </div>
          )}

          {createBookingKind === "individual" ? (
            <>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-gray-700">Assign Room *</label>
                  <span className="text-[11px] font-semibold">
                    {availabilityLoading ? (
                      <span className="text-gray-500">Checking rooms…</span>
                    ) : (
                      <>
                        <span className="text-emerald-700">✅ {availableRoomsList.length} Free</span>
                        {" · "}
                        <span className="text-rose-700">
                          🔒 {allRoomsAvailability.filter(r => !r.available).length} Locked
                        </span>
                      </>
                    )}
                  </span>
                </div>
                <select
                  required
                  value={createForm.roomId}
                  onChange={e => {
                    const rm = availableRoomsList.find(x => x.id === e.target.value);
                    setCreateForm({
                      ...createForm,
                      roomId: e.target.value,
                      ratePerNightPaise: rm?.baseRatePaise || createForm.ratePerNightPaise
                    });
                  }}
                  className="w-full p-2.5 text-xs border border-gray-300 rounded-xl bg-white"
                >
                  {availableRoomsList.length === 0 ? (
                    <option value="">No available rooms for selected date/time</option>
                  ) : (
                    <optgroup label={`✅ Available Rooms (${availableRoomsList.length})`}>
                      {availableRoomsList.map(r => (
                        <option key={r.id} value={r.id}>
                          Room {r.roomNumber || r.room_number} ({r.roomTypeName || (r.room_type_id === "rt_sea_view" ? "Sea View" : "Deluxe")}) — {formatPaiseToINR(r.baseRatePaise || 250000)}/night
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {allRoomsAvailability.some(r => !r.available) && (
                    <optgroup label={`🔒 Locked / Unavailable Rooms (${allRoomsAvailability.filter(r => !r.available).length})`}>
                      {allRoomsAvailability
                        .filter(r => !r.available)
                        .map(r => (
                          <option key={r.id} value={r.id} disabled>
                            🔒 Room {r.roomNumber || r.room_number} — {r.lockReason || "Unavailable"}
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
                {allRoomsAvailability.some(r => !r.available) && (
                  <div className="p-2 bg-rose-50/70 border border-rose-200 rounded-xl space-y-1 max-h-24 overflow-y-auto">
                    <div className="text-[10px] font-bold text-rose-900 uppercase">
                      🔒 Locked Rooms for {createForm.checkInDate} ({createForm.checkInTime}) → {createForm.checkOutDate} ({createForm.checkOutTime})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {allRoomsAvailability
                        .filter(r => !r.available)
                        .map(r => (
                          <span
                            key={r.id}
                            title={r.lockReason || "Unavailable"}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-rose-300 text-[10px] font-semibold text-rose-800"
                          >
                            🔒 {r.roomNumber}: {r.lockReason || "Locked"}
                          </span>
                        ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Rate / Night (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={Math.round((createForm.ratePerNightPaise || 0) / 100)}
                    onChange={e => setCreateForm({ ...createForm, ratePerNightPaise: Math.round(Number(e.target.value) * 100) })}
                    className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Adults</label>
                  <input
                    type="number"
                    min="1"
                    value={createForm.adultsCount}
                    onChange={e => setCreateForm({ ...createForm, adultsCount: Number(e.target.value) })}
                    className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Children</label>
                  <input
                    type="number"
                    min="0"
                    value={createForm.childrenCount}
                    onChange={e => setCreateForm({ ...createForm, childrenCount: Number(e.target.value) })}
                    className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-700 block mb-1">Source</label>
                  <select
                    value={createForm.source}
                    onChange={e => setCreateForm({ ...createForm, source: e.target.value })}
                    className="w-full p-2 text-xs border border-gray-300 rounded-xl bg-white"
                  >
                    <option value="reception">Reception</option>
                    <option value="phone">Phone</option>
                    <option value="walk_in">Walk-in</option>
                    <option value="agent">Agent</option>
                  </select>
                </div>
              </div>
              <GstToggleControl
                value={createForm.gstRateMode}
                onChange={val => setCreateForm({ ...createForm, gstRateMode: val })}
                perNightPaise={createForm.ratePerNightPaise}
                label="GST Option (With GST / Without GST)"
                compact
              />
            </>
          ) : (
            <div className="space-y-3 p-3 bg-indigo-50/50 rounded-xl border border-indigo-200">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  placeholder="Group Name (e.g. Sharma Tour)"
                  value={groupExtraForm.groupName}
                  onChange={e => setGroupExtraForm({ ...groupExtraForm, groupName: e.target.value })}
                  className="p-2 text-xs border rounded-lg bg-white"
                />
                <select
                  value={groupExtraForm.purpose}
                  onChange={e => setGroupExtraForm({ ...groupExtraForm, purpose: e.target.value })}
                  className="p-2 text-xs border rounded-lg bg-white"
                >
                  <option value="family">Family</option>
                  <option value="tour">Tour</option>
                  <option value="wedding">Wedding</option>
                  <option value="corporate">Corporate</option>
                </select>
                <select
                  value={groupExtraForm.billToType}
                  onChange={e => setGroupExtraForm({ ...groupExtraForm, billToType: e.target.value })}
                  className="p-2 text-xs border rounded-lg bg-white"
                >
                  <option value="lead_guest">Bill to Lead Guest</option>
                  <option value="company">Bill to Company (B2B)</option>
                </select>
              </div>
              {groupExtraForm.billToType === "company" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    placeholder="Company Name *"
                    value={groupExtraForm.companyName}
                    onChange={e => setGroupExtraForm({ ...groupExtraForm, companyName: e.target.value })}
                    className="p-2 text-xs border rounded-lg bg-white"
                  />
                  <input
                    placeholder="Company GSTIN (15 chars)"
                    value={groupExtraForm.companyGstin}
                    onChange={e => setGroupExtraForm({ ...groupExtraForm, companyGstin: e.target.value.toUpperCase() })}
                    className="p-2 text-xs border rounded-lg bg-white font-mono"
                  />
                </div>
              )}
              <div>
                <div className="flex items-center justify-between text-xs font-bold text-indigo-900 mb-1.5">
                  <span>Select Group Rooms ({selectedGroupRoomIds.length} selected)</span>
                  <span className="text-[11px] font-semibold">
                    <span className="text-emerald-700">✅ {availableRoomsList.length} Free</span>
                    {" · "}
                    <span className="text-rose-700">
                      🔒 {allRoomsAvailability.filter(r => !r.available).length} Locked
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 max-h-44 overflow-y-auto">
                  {(allRoomsAvailability.length > 0 ? allRoomsAvailability : availableRoomsList).map(r => {
                    const isAvail = r.available !== false;
                    const checked = isAvail && selectedGroupRoomIds.includes(r.id);
                    return (
                      <button
                        type="button"
                        key={r.id}
                        disabled={!isAvail}
                        title={isAvail ? `Available (${formatPaiseToINR(r.baseRatePaise || 250000)}/nt)` : (r.lockReason || "Locked")}
                        onClick={() => {
                          if (!isAvail) return;
                          if (checked) {
                            setSelectedGroupRoomIds(prev => prev.filter(x => x !== r.id));
                          } else {
                            setSelectedGroupRoomIds(prev => [...prev, r.id]);
                            setGroupRoomConfigs(prev => ({
                              ...prev,
                              [r.id]: prev[r.id] || { ratePerNightPaise: r.baseRatePaise || 250000, isDriverRoom: false }
                            }));
                          }
                        }}
                        className={`p-1.5 rounded-lg border text-[11px] font-bold text-left transition-all ${
                          !isAvail
                            ? "bg-rose-50/70 text-gray-500 border-rose-200 cursor-not-allowed opacity-85"
                            : checked
                            ? "bg-[#14307a] text-white border-[#14307a]"
                            : "bg-white text-gray-800 border-gray-300 hover:border-indigo-400"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span>{!isAvail ? "🔒 " : ""}Room {r.roomNumber || r.room_number}</span>
                        </div>
                        <span className={`block text-[9px] font-normal truncate ${!isAvail ? "text-rose-700 font-semibold" : "opacity-80"}`}>
                          {!isAvail ? (r.lockReason || "Locked / Unavailable") : `${formatPaiseToINR(r.baseRatePaise || 250000)}/nt`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Room Rents Section & Calculated Prices */}
              {selectedGroupRoomIds.length > 0 && (() => {
                const nights = Math.max(
                  1,
                  Math.round(
                    (new Date(createForm.checkOutDate).getTime() - new Date(createForm.checkInDate).getTime()) / 86400000
                  ) || 1
                );
                const subtotalPaise = selectedGroupRoomIds.reduce((sum, rid) => {
                  const rm = availableRoomsList.find(x => x.id === rid);
                  const rate = groupRoomConfigs[rid]?.ratePerNightPaise ?? rm?.baseRatePaise ?? 250000;
                  return sum + rate * nights;
                }, 0);
                const estGstPaise = selectedGroupRoomIds.reduce((sum, rid) => {
                  const rm = availableRoomsList.find(x => x.id === rid);
                  const rate = groupRoomConfigs[rid]?.ratePerNightPaise ?? rm?.baseRatePaise ?? 250000;
                  const roomGstRate = resolveAccommodationGstRateFromTariff(rate, createForm.gstRateMode) / 100;
                  return sum + Math.round(rate * nights * roomGstRate);
                }, 0);
                const grandTotalPaise = subtotalPaise + estGstPaise;
                const balancePaise = Math.max(0, grandTotalPaise - (createForm.advancePaidPaise || 0));

                return (
                  <div className="p-2.5 bg-white rounded-xl border border-indigo-200 space-y-2">
                    <GstToggleControl
                      value={createForm.gstRateMode}
                      onChange={val => setCreateForm({ ...createForm, gstRateMode: val })}
                      label="Group GST Option (With GST / Without GST)"
                      compact
                    />
                    <div className="text-xs font-bold text-[#14307a] flex justify-between">
                      <span>Room Rents ({selectedGroupRoomIds.length} Rooms × {nights} Night{nights > 1 ? "s" : ""})</span>
                      <span>Sub-total: {formatPaiseToINR(subtotalPaise)}</span>
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {selectedGroupRoomIds.map(rid => {
                        const rm = availableRoomsList.find(x => x.id === rid);
                        const cfg = groupRoomConfigs[rid] || { ratePerNightPaise: rm?.baseRatePaise || 250000, isDriverRoom: false };
                        const lineTotal = cfg.ratePerNightPaise * nights;
                        return (
                          <div key={rid} className="flex flex-wrap items-center justify-between gap-2 text-[11px] p-1.5 bg-slate-50 rounded border">
                            <span className="font-bold">Room {rm?.roomNumber || rm?.room_number}</span>
                            <label className="flex items-center gap-1">
                              <input
                                type="checkbox"
                                checked={cfg.isDriverRoom}
                                onChange={e => {
                                  const isDrv = e.target.checked;
                                  setGroupRoomConfigs(prev => ({
                                    ...prev,
                                    [rid]: {
                                      isDriverRoom: isDrv,
                                      ratePerNightPaise: isDrv ? 70000 : (rm?.baseRatePaise || 250000)
                                    }
                                  }));
                                }}
                              />
                              Driver
                            </label>
                            <div className="flex items-center gap-1">
                              <span>₹</span>
                              <input
                                type="number"
                                min="0"
                                value={Math.round(cfg.ratePerNightPaise / 100)}
                                onChange={e =>
                                  setGroupRoomConfigs(prev => ({
                                    ...prev,
                                    [rid]: { ...cfg, ratePerNightPaise: Math.max(0, Math.round(Number(e.target.value) * 100)) }
                                  }))
                                }
                                className="w-20 p-1 border rounded bg-white font-bold text-right"
                              />
                              <span>/nt</span>
                            </div>
                            <span className="font-bold text-[#14307a]">= {formatPaiseToINR(lineTotal)}</span>
                          </div>
                        );
                      })}
                    </div>
                    <div className="pt-1.5 border-t text-[11px] space-y-0.5 bg-indigo-50/70 p-2 rounded">
                      <div className="flex justify-between"><span>Room Rent Sub-total:</span><span>{formatPaiseToINR(subtotalPaise)}</span></div>
                      <div className="flex justify-between">
                        <span>{createForm.gstRateMode === "0" ? "GST (Without GST — 0%):" : "Est. GST:"}</span>
                        <span>{formatPaiseToINR(estGstPaise)}</span>
                      </div>
                      <div className="flex justify-between font-extrabold text-[#14307a] text-xs">
                        <span>Calculated Total:</span>
                        <span>{formatPaiseToINR(grandTotalPaise)}</span>
                      </div>
                      <div className="flex justify-between font-bold text-amber-800">
                        <span>Balance After Advance:</span>
                        <span>{formatPaiseToINR(balancePaise)}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}
              <div>
                <label className="text-[11px] font-bold text-gray-700 mr-2">Registration Status:</label>
                <select
                  value={groupExtraForm.saveMode}
                  onChange={e => setGroupExtraForm({ ...groupExtraForm, saveMode: e.target.value as any })}
                  className="p-1.5 text-xs border rounded-lg bg-white"
                >
                  <option value="confirmed">Confirm Booking (Reserve Rooms)</option>
                  <option value="tentative">Hold Rooms (Tentative)</option>
                  <option value="quotation">Save as Quotation</option>
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="text-xs font-bold text-gray-700 block mb-1">Special Requests / Notes</label>
            <input
              type="text"
              value={createForm.specialRequests}
              onChange={e => setCreateForm({ ...createForm, specialRequests: e.target.value })}
              className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              placeholder="e.g. Early check-in, extra pillow, sea-facing"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Advance Payment (₹)</label>
              <input
                type="number"
                min="0"
                value={createForm.advancePaidPaise ? String(Math.round(createForm.advancePaidPaise / 100)) : ""}
                onChange={e => setCreateForm({ ...createForm, advancePaidPaise: Math.max(0, Math.round((Number(e.target.value) || 0) * 100)) })}
                className="w-full p-2.5 text-xs border border-gray-300 rounded-xl"
                placeholder="0"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Payment Mode</label>
              <select
                value={createForm.paymentMode}
                onChange={e => setCreateForm({ ...createForm, paymentMode: e.target.value })}
                className="w-full p-2.5 text-xs border border-gray-300 rounded-xl bg-white"
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Card">Card</option>
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="muted" onClick={() => setCreateModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              {createBookingKind === "group" ? "Create Group Registration" : "Confirm Reservation"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* CALENDAR CHECK-IN & RESERVATION DETAILS MODAL */}
      <Dialog
        isOpen={Boolean(selectedCalCell)}
        onClose={() => setSelectedCalCell(null)}
        title={`Room ${selectedCalCell?.roomNumber || ""} · ${selectedCalCell?.date || ""}`}
      >
        {selectedCalCell && (
          <div className="space-y-3 text-xs">
            <div className="p-3 bg-slate-50 rounded-xl border space-y-1.5">
              <div className="flex justify-between">
                <span className="font-bold text-gray-500 uppercase">Type</span>
                <span className="font-extrabold text-[#14307a] uppercase">
                  {selectedCalCell.st?.groupCode || selectedCalCell.st?.groupBookingId
                    ? selectedCalCell.st?.status === "occupied"
                      ? "Group Stay (Checked In)"
                      : "Group Reservation"
                    : selectedCalCell.st?.status === "occupied"
                    ? "Checked-In Stay"
                    : selectedCalCell.st?.status === "reserved"
                    ? "Confirmed Reservation"
                    : "Blocked"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-bold text-gray-500 uppercase">Guest</span>
                <span className="font-bold">{selectedCalCell.st?.guestName || "N/A"}</span>
              </div>
              {selectedCalCell.st?.guestMobile && (
                <div className="flex justify-between">
                  <span className="font-bold text-gray-500 uppercase">Mobile</span>
                  <span>{selectedCalCell.st.guestMobile}</span>
                </div>
              )}
              {selectedCalCell.st?.bookingReference && (
                <div className="flex justify-between">
                  <span className="font-bold text-gray-500 uppercase">Ref / ID</span>
                  <span className="font-mono font-bold">{selectedCalCell.st.bookingReference}</span>
                </div>
              )}
              {selectedCalCell.st?.checkInDate && (
                <div className="flex justify-between">
                  <span className="font-bold text-gray-500 uppercase">Dates</span>
                  <span>{selectedCalCell.st.checkInDate} → {selectedCalCell.st.checkOutDate}</span>
                </div>
              )}
              {selectedCalCell.st?.ratePerNightPaise > 0 && (
                <div className="flex justify-between">
                  <span className="font-bold text-gray-500 uppercase">Rate / Night</span>
                  <span className="font-bold">{formatPaiseToINR(selectedCalCell.st.ratePerNightPaise)}</span>
                </div>
              )}
              {selectedCalCell.st?.advancePaidPaise > 0 && (
                <div className="flex justify-between">
                  <span className="font-bold text-gray-500 uppercase">Advance Paid</span>
                  <span className="font-bold text-emerald-700">{formatPaiseToINR(selectedCalCell.st.advancePaidPaise)}</span>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2">
              {selectedCalCell.st?.status === "reserved" && selectedCalCell.st?.reservationId && !selectedCalCell.st?.groupCode && (
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const st = selectedCalCell.st;
                    const calRoom = calendarRooms.find(rm => rm.roomNumber === selectedCalCell.roomNumber);
                    setSelectedCalCell(null);
                    navigate("/checkin", {
                      state: {
                        reservation: {
                          id: st.reservationId,
                          guestName: st.guestName,
                          mobile: st.guestMobile,
                          checkInDate: st.checkInDate,
                          checkOutDate: st.checkOutDate,
                          checkInTime: st.checkInTime,
                          checkOutTime: st.checkOutTime,
                          roomTypeId: calRoom?.roomTypeId || "rt_deluxe",
                          assignedRoomId: calRoom?.id,
                          assignedRoomNumber: selectedCalCell.roomNumber,
                          ratePerNightPaise: st.ratePerNightPaise,
                          gstRateMode: st.gstRateMode || (st.gstRatePercent === 0 ? "0" : "auto"),
                          gstRatePercent: st.gstRatePercent,
                          advancePaise: st.advancePaidPaise || 0
                        }
                      }
                    });
                  }}
                >
                  Check In
                </Button>
              )}
              {(selectedCalCell.st?.groupCode || selectedCalCell.st?.groupBookingId) && (
                <Button size="sm" variant="primary" onClick={() => navigate(`/group-bookings/${selectedCalCell.st.groupBookingId || selectedCalCell.st.groupCode}`)}>
                  Open Group ({selectedCalCell.st.groupCode || "View"})
                </Button>
              )}
              <Button size="sm" variant="muted" onClick={() => setSelectedCalCell(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* EXTEND STAY MODAL */}
      <Dialog
        isOpen={Boolean(extendModalRes)}
        onClose={() => setExtendModalRes(null)}
        title="📅 Extend Stay Dates"
      >
        <form onSubmit={handleExtendSubmit} className="space-y-4">
          <p className="text-xs text-gray-600">
            Extend booking for <strong>{extendModalRes?.guestName}</strong> in room <strong>{extendModalRes?.assignedRoomNumber}</strong>.
          </p>

          <div>
            <label className="text-xs font-bold text-gray-700 block mb-1">New Check-Out Date *</label>
            <input
              type="date"
              required
              min={extendModalRes?.checkOutDate}
              value={extendDate}
              onChange={e => setExtendDate(e.target.value)}
              className="w-full p-2.5 text-xs border border-gray-300 rounded-xl"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="muted" onClick={() => setExtendModalRes(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Extend Stay
            </Button>
          </div>
        </form>
      </Dialog>

      {/* CHANGE ROOM MODAL */}
      <Dialog
        isOpen={Boolean(changeRoomModalRes)}
        onClose={() => setChangeRoomModalRes(null)}
        title="🚪 Change Assigned Room"
      >
        <form onSubmit={handleChangeRoomSubmit} className="space-y-4">
          <p className="text-xs text-gray-600">
            Move <strong>{changeRoomModalRes?.guestName}</strong> from room <strong>{changeRoomModalRes?.assignedRoomNumber}</strong> to an available room for stay span.
          </p>

          <div>
            <label className="text-xs font-bold text-gray-700 block mb-1">Select Target Room *</label>
            <select
              required
              value={targetRoomId}
              onChange={e => setTargetRoomId(e.target.value)}
              className="w-full p-2.5 text-xs border border-gray-300 rounded-xl bg-white"
            >
              <option value="">-- Choose available room --</option>
              <optgroup label="✅ Available Rooms">
                {availableRoomsList.filter(r => r.id !== changeRoomModalRes?.rooms?.[0]?.roomId).map(r => (
                  <option key={r.id} value={r.id}>
                    Room {r.roomNumber || r.room_number} ({r.roomTypeName || (r.room_type_id === "rt_sea_view" ? "Sea View" : "Deluxe")})
                  </option>
                ))}
              </optgroup>
              {allRoomsAvailability.some(r => !r.available && r.id !== changeRoomModalRes?.rooms?.[0]?.roomId) && (
                <optgroup label="🔒 Locked / Unavailable Rooms">
                  {allRoomsAvailability
                    .filter(r => !r.available && r.id !== changeRoomModalRes?.rooms?.[0]?.roomId)
                    .map(r => (
                      <option key={r.id} value={r.id} disabled>
                        🔒 Room {r.roomNumber || r.room_number} — {r.lockReason || "Unavailable"}
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-gray-700 block mb-1">Reason for Reassignment</label>
            <input
              type="text"
              value={changeRoomReason}
              onChange={e => setChangeRoomReason(e.target.value)}
              className="w-full p-2.5 text-xs border border-gray-300 rounded-xl"
              placeholder="e.g. Guest requested sea view, AC repair"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="muted" onClick={() => setChangeRoomModalRes(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Confirm Move
            </Button>
          </div>
        </form>
      </Dialog>

      {/* CANCEL MODAL */}
      <Dialog
        isOpen={Boolean(cancelModalRes)}
        onClose={() => setCancelModalRes(null)}
        title="❌ Cancel Reservation"
      >
        <form onSubmit={handleCancelSubmit} className="space-y-4">
          <p className="text-xs text-gray-600">
            Are you sure you want to cancel the reservation for <strong>{cancelModalRes?.guestName}</strong>?
            The assigned room will be immediately released back to available inventory.
          </p>

          <div>
            <label className="text-xs font-bold text-gray-700 block mb-1">Reason Option</label>
            <select
              value={cancelReasonOption}
              onChange={e => {
                const val = e.target.value;
                setCancelReasonOption(val);
                if (val && val !== "__other__") setCancelReason(val);
                else if (val === "__other__") setCancelReason("");
              }}
              className="w-full p-2 text-xs border border-gray-300 rounded-xl bg-white"
            >
              <option value="">-- Choose a reason option --</option>
              {GROUP_CANCEL_REASON_OPTIONS.map(opt => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
              <option value="__other__">Other (write custom reason)</option>
            </select>
          </div>

          <div>
            <label className="text-xs font-bold text-gray-700 block mb-1">Cancellation Reason *</label>
            <textarea
              required
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              className="w-full p-2.5 text-xs border border-gray-300 rounded-xl"
              placeholder="e.g. Guest travel plan cancelled, emergency"
              rows={3}
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="muted" onClick={() => setCancelModalRes(null)}>
              Back
            </Button>
            <Button type="submit" variant="destructive">
              Confirm Cancellation
            </Button>
          </div>
        </form>
      </Dialog>

      {/* CANCEL GROUP MODAL */}
      <CancelGroupBookingModal
        group={cancelGroupTarget}
        onClose={() => setCancelGroupTarget(null)}
        onCancelled={async (_data, cancelledReason) => {
          const code = cancelGroupTarget?.groupCode || "";
          setActionSuccess(`Group booking ${code} cancelled (${cancelledReason}). Rooms released to inventory.`);
          setTimeout(() => setActionSuccess(null), 5000);
          await Promise.all([fetchGroupBookings(), fetchReservations(), fetchCalendar()]);
        }}
      />

      {/* DELETE BOOKING MODAL (INDIVIDUAL & GROUP) */}
      <DeleteBookingConfirmModal
        target={deleteBookingTarget}
        onClose={() => setDeleteBookingTarget(null)}
        onDeleted={async (_data, deletedTarget) => {
          setActionSuccess(
            `${deletedTarget.kind === "group" ? "Group reservation" : "Reservation"} "${deletedTarget.label}" deleted cleanly.`
          );
          setTimeout(() => setActionSuccess(null), 5000);
          await Promise.all([fetchGroupBookings(), fetchReservations(), fetchCalendar()]);
        }}
      />

      {/* EXCLUDE / RESTORE FROM REPORT TOTAL MODAL */}
      <ExcludeFromReportModal
        target={excludeReportTarget}
        onClose={() => setExcludeReportTarget(null)}
        onCompleted={async (data, completedTarget) => {
          setActionSuccess(
            data.message ||
              `${completedTarget.mode === "exclude" ? "Excluded" : "Restored"} ${completedTarget.partyName} ${
                completedTarget.mode === "exclude" ? "from Total Sales & reports." : "to Total Sales & reports."
              }`
          );
          setTimeout(() => setActionSuccess(null), 5000);
          await Promise.all([fetchGroupBookings(), fetchReservations()]);
        }}
      />

      {/* EDIT MODAL — ALL RESERVATION INFORMATION EDITABLE */}
      <Dialog
        isOpen={Boolean(editModalRes)}
        onClose={() => setEditModalRes(null)}
        title={`✏️ Edit Reservation (${editModalRes?.bookingReference || editModalRes?.id.slice(-8) || ""})`}
      >
        <form onSubmit={handleEditSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Guest Name *</label>
              <input
                type="text"
                required
                value={editForm.guestName}
                onChange={e => setEditForm({ ...editForm, guestName: e.target.value })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Mobile *</label>
              <input
                type="tel"
                required
                value={editForm.mobile}
                onChange={e => setEditForm({ ...editForm, mobile: e.target.value })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Email</label>
              <input
                type="email"
                value={editForm.email}
                onChange={e => setEditForm({ ...editForm, email: e.target.value })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Source</label>
              <select
                value={editForm.source}
                onChange={e => setEditForm({ ...editForm, source: e.target.value })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl bg-white"
              >
                <option value="reception">Reception</option>
                <option value="phone">Phone</option>
                <option value="walk_in">Walk-in</option>
                <option value="website">Website</option>
                <option value="agent">Agent</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Check-In Date *</label>
              <input
                type="date"
                required
                disabled={editModalRes?.status === "checked_in"}
                value={editForm.checkInDate}
                onChange={e => setEditForm({ ...editForm, checkInDate: e.target.value })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl disabled:bg-gray-100 disabled:text-gray-500"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Check-In Time</label>
              <input
                type="time"
                disabled={editModalRes?.status === "checked_in"}
                value={editForm.checkInTime}
                onChange={e => setEditForm({ ...editForm, checkInTime: e.target.value || "12:00" })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl disabled:bg-gray-100 disabled:text-gray-500"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Check-Out Date *</label>
              <input
                type="date"
                required
                disabled={editModalRes?.status === "checked_in"}
                value={editForm.checkOutDate}
                onChange={e => setEditForm({ ...editForm, checkOutDate: e.target.value })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl disabled:bg-gray-100 disabled:text-gray-500"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Check-Out Time</label>
              <input
                type="time"
                disabled={editModalRes?.status === "checked_in"}
                value={editForm.checkOutTime}
                onChange={e => setEditForm({ ...editForm, checkOutTime: e.target.value || "09:30" })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl disabled:bg-gray-100 disabled:text-gray-500"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-gray-700 block mb-1">Assigned Room *</label>
            <select
              disabled={editModalRes?.status === "checked_in"}
              value={editForm.roomId}
              onChange={e => {
                const rm = availableRoomsList.find(x => x.id === e.target.value);
                setEditForm({
                  ...editForm,
                  roomId: e.target.value,
                  ratePerNightPaise: rm?.baseRatePaise || editForm.ratePerNightPaise
                });
              }}
              className="w-full p-2 text-xs border border-gray-300 rounded-xl bg-white disabled:bg-gray-100 disabled:text-gray-500"
            >
              {editForm.roomId && !availableRoomsList.some(r => r.id === editForm.roomId) && (
                <option value={editForm.roomId}>
                  Room {editModalRes?.rooms?.[0]?.roomNumber || editModalRes?.assignedRoomNumber || editForm.roomId} (Current)
                </option>
              )}
              <optgroup label="✅ Available Rooms">
                {availableRoomsList.map(r => (
                  <option key={r.id} value={r.id}>
                    Room {r.roomNumber || r.room_number} ({r.roomTypeName || (r.room_type_id === "rt_sea_view" ? "Sea View" : "Deluxe")}) — {formatPaiseToINR(r.baseRatePaise || 250000)}/night
                  </option>
                ))}
              </optgroup>
              {allRoomsAvailability.some(r => !r.available && r.id !== editForm.roomId) && (
                <optgroup label="🔒 Locked / Unavailable Rooms">
                  {allRoomsAvailability
                    .filter(r => !r.available && r.id !== editForm.roomId)
                    .map(r => (
                      <option key={r.id} value={r.id} disabled>
                        🔒 Room {r.roomNumber || r.room_number} — {r.lockReason || "Unavailable"}
                      </option>
                    ))}
                </optgroup>
              )}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Rate / Night (₹)</label>
              <input
                type="number"
                min="0"
                value={Math.round((editForm.ratePerNightPaise || 0) / 100)}
                onChange={e => setEditForm({ ...editForm, ratePerNightPaise: Math.max(0, Math.round(Number(e.target.value) * 100)) })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl font-bold"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Adults</label>
              <input
                type="number"
                min="1"
                value={editForm.adultsCount}
                onChange={e => setEditForm({ ...editForm, adultsCount: Math.max(1, Number(e.target.value)) })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Children</label>
              <input
                type="number"
                min="0"
                value={editForm.childrenCount}
                onChange={e => setEditForm({ ...editForm, childrenCount: Math.max(0, Number(e.target.value)) })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Advance Paid (₹)</label>
              <input
                type="number"
                min="0"
                placeholder="0"
                value={editForm.advancePaidPaise ? String(Math.round(editForm.advancePaidPaise / 100)) : ""}
                onChange={e => setEditForm({ ...editForm, advancePaidPaise: Math.max(0, Math.round((Number(e.target.value) || 0) * 100)) })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Payment Mode</label>
              <select
                value={editForm.paymentMode}
                onChange={e => setEditForm({ ...editForm, paymentMode: e.target.value })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl bg-white"
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
                <option value="Card">Card</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-gray-700 block mb-1">Special Requests</label>
            <input
              type="text"
              value={editForm.specialRequests}
              onChange={e => setEditForm({ ...editForm, specialRequests: e.target.value })}
              className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              placeholder="e.g. Early check-in, extra bed"
            />
          </div>

          <GstToggleControl
            value={editForm.gstRateMode}
            onChange={val => setEditForm({ ...editForm, gstRateMode: val })}
            perNightPaise={editForm.ratePerNightPaise}
            label="GST Option (With GST / Without GST)"
            compact
          />

          <div>
            <label className="text-xs font-bold text-gray-700 block mb-1">Internal Notes</label>
            <input
              type="text"
              value={editForm.notes}
              onChange={e => setEditForm({ ...editForm, notes: e.target.value })}
              className="w-full p-2 text-xs border border-gray-300 rounded-xl"
              placeholder="Arrival notes, preferences"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="muted" onClick={() => setEditModalRes(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary">
              Save All Changes
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Edit Group Reservation Modal (All Info Editable) */}
      <Dialog
        isOpen={Boolean(editGroupModal)}
        onClose={() => setEditGroupModal(null)}
        title={`✏️ Edit Group Reservation (${editGroupModal?.groupCode || ""})`}
      >
        {editGroupModal && (
          <form onSubmit={handleEditGroupSubmit} className="space-y-3 max-h-[75vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Group Name</label>
                <input
                  type="text"
                  value={editGroupModal.groupName}
                  onChange={e => setEditGroupModal({ ...editGroupModal, groupName: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                  placeholder="e.g. Sharma Wedding / Tech Tour"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Status</label>
                <select
                  value={editGroupModal.status}
                  disabled={!["quotation", "tentative", "confirmed"].includes(editGroupModal.status)}
                  onChange={e => setEditGroupModal({ ...editGroupModal, status: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl bg-white disabled:bg-gray-100"
                >
                  <option value="quotation">Quotation</option>
                  <option value="tentative">Tentative Hold</option>
                  <option value="confirmed">Confirmed</option>
                  {!["quotation", "tentative", "confirmed"].includes(editGroupModal.status) && (
                    <option value={editGroupModal.status}>{editGroupModal.status.replace(/_/g, " ")}</option>
                  )}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Purpose</label>
                <select
                  value={editGroupModal.purpose}
                  onChange={e => setEditGroupModal({ ...editGroupModal, purpose: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl bg-white"
                >
                  <option value="family">Family</option>
                  <option value="tour">Tour</option>
                  <option value="wedding">Wedding</option>
                  <option value="corporate">Corporate</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Source</label>
                <select
                  value={editGroupModal.source}
                  onChange={e => setEditGroupModal({ ...editGroupModal, source: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl bg-white"
                >
                  <option value="reception">Reception</option>
                  <option value="phone">Phone</option>
                  <option value="walk_in">Walk-in</option>
                  <option value="website">Website</option>
                  <option value="agent">Agent</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Lead Guest Name *</label>
                <input
                  type="text"
                  required
                  value={editGroupModal.leadName}
                  onChange={e => setEditGroupModal({ ...editGroupModal, leadName: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Lead Mobile *</label>
                <input
                  type="tel"
                  required
                  value={editGroupModal.leadMobile}
                  onChange={e => setEditGroupModal({ ...editGroupModal, leadMobile: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Lead Email</label>
                <input
                  type="email"
                  value={editGroupModal.leadEmail}
                  onChange={e => setEditGroupModal({ ...editGroupModal, leadEmail: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Lead Address</label>
                <input
                  type="text"
                  value={editGroupModal.leadAddress}
                  onChange={e => setEditGroupModal({ ...editGroupModal, leadAddress: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Check-In Date *</label>
                <input
                  type="date"
                  required
                  value={editGroupModal.checkInDate}
                  onChange={e => setEditGroupModal({ ...editGroupModal, checkInDate: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Check-Out Date *</label>
                <input
                  type="date"
                  required
                  value={editGroupModal.checkOutDate}
                  onChange={e => setEditGroupModal({ ...editGroupModal, checkOutDate: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                />
              </div>
            </div>

            <div className="p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl space-y-2">
              <div className="text-xs font-bold text-indigo-950">Billing & Company Details</div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={editGroupModal.billToType}
                  onChange={e =>
                    setEditGroupModal({
                      ...editGroupModal,
                      billToType: e.target.value === "company" ? "company" : "lead_guest"
                    })
                  }
                  className="p-2 text-xs border border-gray-300 rounded-xl bg-white"
                >
                  <option value="lead_guest">Bill to Lead Guest</option>
                  <option value="company">Bill to Company</option>
                </select>
                <input
                  type="text"
                  placeholder="PO Number"
                  value={editGroupModal.poNumber}
                  onChange={e => setEditGroupModal({ ...editGroupModal, poNumber: e.target.value })}
                  className="p-2 text-xs border border-gray-300 rounded-xl bg-white"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Credit Days"
                  value={editGroupModal.creditTermsDays}
                  onChange={e =>
                    setEditGroupModal({ ...editGroupModal, creditTermsDays: Number(e.target.value) || 0 })
                  }
                  className="p-2 text-xs border border-gray-300 rounded-xl bg-white"
                />
              </div>
              {editGroupModal.billToType === "company" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Company Name *"
                    value={editGroupModal.companyName}
                    onChange={e => setEditGroupModal({ ...editGroupModal, companyName: e.target.value })}
                    className="p-2 text-xs border border-gray-300 rounded-xl bg-white"
                  />
                  <input
                    type="text"
                    placeholder="Company GSTIN"
                    value={editGroupModal.companyGstin}
                    onChange={e => setEditGroupModal({ ...editGroupModal, companyGstin: e.target.value })}
                    className="p-2 text-xs border border-gray-300 rounded-xl bg-white"
                  />
                  <input
                    type="text"
                    placeholder="Company Address"
                    value={editGroupModal.companyAddress}
                    onChange={e => setEditGroupModal({ ...editGroupModal, companyAddress: e.target.value })}
                    className="p-2 text-xs border border-gray-300 rounded-xl bg-white"
                  />
                </div>
              )}
            </div>

            {editGroupModal.rooms.length > 0 && (
              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-2">
                <div className="text-xs font-bold text-emerald-950">
                  Room Rents & Guests ({editGroupModal.rooms.length} Rooms)
                </div>
                <div className="space-y-2">
                  {editGroupModal.rooms.map((rm, idx) => (
                    <div
                      key={rm.roomLineId}
                      className="p-2 bg-white border border-emerald-200 rounded-lg grid grid-cols-2 sm:grid-cols-5 gap-2 items-center text-xs"
                    >
                      <div>
                        <label className="text-[10px] text-gray-600 block">Room</label>
                        <select
                          value={rm.roomId}
                          onChange={e => {
                            const newId = e.target.value;
                            const chosen = availableRoomsList.find(ar => ar.id === newId);
                            const updated = [...editGroupModal.rooms];
                            updated[idx] = {
                              ...rm,
                              roomId: newId,
                              roomNumber: chosen?.roomNumber || rm.roomNumber,
                              roomTypeName: chosen?.roomTypeName || rm.roomTypeName
                            };
                            setEditGroupModal({ ...editGroupModal, rooms: updated });
                          }}
                          className="w-full p-1.5 border border-gray-300 rounded-lg font-bold bg-white"
                        >
                          <option value={rm.roomId}>
                            Room {rm.roomNumber} ({rm.roomTypeName})
                          </option>
                          {availableRoomsList
                            .filter(ar => ar.id !== rm.roomId)
                            .map(ar => (
                              <option key={ar.id} value={ar.id}>
                                Room {ar.roomNumber} ({ar.roomTypeName})
                              </option>
                            ))}
                          {allRoomsAvailability
                            .filter(ar => !ar.available && ar.id !== rm.roomId)
                            .map(ar => (
                              <option key={ar.id} value={ar.id} disabled>
                                🔒 Room {ar.roomNumber} — {ar.lockReason || "Unavailable"}
                              </option>
                            ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-600 block">Rent/Night (₹)</label>
                        <input
                          type="number"
                          min={0}
                          value={rm.appliedRateRupees}
                          onChange={e => {
                            const updated = [...editGroupModal.rooms];
                            updated[idx] = { ...rm, appliedRateRupees: Math.max(0, Number(e.target.value) || 0) };
                            setEditGroupModal({ ...editGroupModal, rooms: updated });
                          }}
                          className="w-full p-1.5 border border-gray-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-600 block">Adults</label>
                        <input
                          type="number"
                          min={1}
                          value={rm.adultsCount}
                          onChange={e => {
                            const updated = [...editGroupModal.rooms];
                            updated[idx] = { ...rm, adultsCount: Math.max(1, Number(e.target.value) || 1) };
                            setEditGroupModal({ ...editGroupModal, rooms: updated });
                          }}
                          className="w-full p-1.5 border border-gray-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-gray-600 block">Children</label>
                        <input
                          type="number"
                          min={0}
                          value={rm.childrenCount}
                          onChange={e => {
                            const updated = [...editGroupModal.rooms];
                            updated[idx] = { ...rm, childrenCount: Math.max(0, Number(e.target.value) || 0) };
                            setEditGroupModal({ ...editGroupModal, rooms: updated });
                          }}
                          className="w-full p-1.5 border border-gray-300 rounded-lg"
                        />
                      </div>
                      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-700 pt-3">
                        <input
                          type="checkbox"
                          checked={rm.extraBed}
                          onChange={e => {
                            const updated = [...editGroupModal.rooms];
                            updated[idx] = {
                              ...rm,
                              extraBed: e.target.checked,
                              extraBedChargeRupees: e.target.checked ? rm.extraBedChargeRupees || 500 : 0
                            };
                            setEditGroupModal({ ...editGroupModal, rooms: updated });
                          }}
                        />
                        Extra Bed
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Advance Paid (₹)</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={editGroupModal.advancePaidPaise ? String(Math.round(editGroupModal.advancePaidPaise / 100)) : ""}
                  onChange={e => setEditGroupModal({ ...editGroupModal, advancePaidPaise: Math.max(0, Math.round((Number(e.target.value) || 0) * 100)) })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-gray-700 block mb-1">Payment Mode</label>
                <select
                  value={editGroupModal.paymentMode}
                  onChange={e => setEditGroupModal({ ...editGroupModal, paymentMode: e.target.value })}
                  className="w-full p-2 text-xs border border-gray-300 rounded-xl bg-white"
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Card">Card</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>
            </div>

            <GstToggleControl
              value={editGroupModal.gstRateMode}
              onChange={val => setEditGroupModal({ ...editGroupModal, gstRateMode: val })}
              label="Group GST Option (With GST / Without GST)"
              compact
            />

            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">Notes</label>
              <input
                type="text"
                value={editGroupModal.notes}
                onChange={e => setEditGroupModal({ ...editGroupModal, notes: e.target.value })}
                className="w-full p-2 text-xs border border-gray-300 rounded-xl"
                placeholder="Group arrival notes, requests"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <Button type="button" variant="muted" onClick={() => setEditGroupModal(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={editGroupSaving}>
                {editGroupSaving ? "Saving..." : "Save All Changes"}
              </Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
};
