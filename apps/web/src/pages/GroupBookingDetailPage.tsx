import React, { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { CancelGroupBookingModal, CancelGroupTarget } from "../components/CancelGroupBookingModal";
import { DeleteBookingConfirmModal, DeleteBookingTarget } from "../components/DeleteBookingConfirmModal";
import { ExcludeFromReportModal, ExcludeFromReportTarget } from "../components/ExcludeFromReportModal";
import { GstToggleControl } from "../components/ui/GstToggleControl";
import {
  SplitPaymentControl,
  SplitPaymentDraft,
  EMPTY_SPLIT_DRAFT,
  parseSplitDraftPaise,
  isSplitDraftMatchingDue
} from "../components/ui/SplitPaymentControl";
import { GstRateMode, parseGstOverridePercent, DEFAULT_GOOGLE_REVIEW_URL } from "@coastal-view/shared";
import { dispatchClickToWhatsApp } from "../lib/whatsapp";
import {
  ArrowLeft,
  BedDouble,
  Calendar,
  Check,
  Copy,
  CreditCard,
  Download,
  Edit2,
  Eye,
  FileText,
  KeyRound,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Utensils,
  X,
  EyeOff
} from "lucide-react";

function fmtRs(paise: number): string {
  return `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const GroupBookingDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<
    "overview" | "rooms" | "food" | "services" | "members" | "folio" | "payments" | "documents" | "history"
  >("overview");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // V2 Data States
  const [meals, setMeals] = useState<any[]>([]);
  const [setMenus, setSetMenus] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [services, setServices] = useState<any[]>([]);
  const [serviceCatalogue, setServiceCatalogue] = useState<any[]>([]);
  const [itinerary, setItinerary] = useState<any[]>([]);
  const [membersData, setMembersData] = useState<{ members: any[]; progress: any }>({
    members: [],
    progress: { total: 0, checkedIn: 0, verified: 0, arrived: 0 }
  });

  // Quick action states
  const [payAmountRs, setPayAmountRs] = useState(0);
  const [payMode, setPayMode] = useState("UPI");
  const [paySplitDraft, setPaySplitDraft] = useState<SplitPaymentDraft>(EMPTY_SPLIT_DRAFT);
  const [isCreditSale, setIsCreditSale] = useState(false);

  // Food Form State
  const [mealDate, setMealDate] = useState(new Date().toISOString().slice(0, 10));
  const [mealTime, setMealTime] = useState("13:00");
  const [mealPlace, setMealPlace] = useState<"restaurant" | "terrace" | "in_room" | "packed">("restaurant");
  const [mealAdults, setMealAdults] = useState(10);
  const [mealChildren, setMealChildren] = useState(1);
  const [mealMode, setMealMode] = useState<"set_menu" | "a_la_carte">("a_la_carte");
  const [selectedSetMenuId, setSelectedSetMenuId] = useState("");
  const [selectedMenuItemId, setSelectedMenuItemId] = useState("");
  const [selectedMenuItemQty, setSelectedMenuItemQty] = useState(11);
  const [mealCartItems, setMealCartItems] = useState<Array<{ menuItemId: string; menuItemName: string; unitPricePaise: number; quantity: number }>>([]);
  const [editingMealId, setEditingMealId] = useState<string | null>(null);
  const [dietVeg, setDietVeg] = useState(4);
  const [dietNonVeg, setDietNonVeg] = useState(7);
  const [dietJain, setDietJain] = useState(0);
  const [allergyNote, setAllergyNote] = useState("");

  // Service Form State
  const [svcCatId, setSvcCatId] = useState("svc_bonfire");
  const [svcQty, setSvcQty] = useState(1);
  const [svcDate, setSvcDate] = useState(new Date().toISOString().slice(0, 10));
  const [svcTime, setSvcTime] = useState("19:30");
  const [svcNote, setSvcNote] = useState("");

  // Member Form State
  const [memberSearch, setMemberSearch] = useState("");
  const [newMemberName, setNewMemberName] = useState("");
  const [newMemberRoomId, setNewMemberRoomId] = useState("");
  const [newMemberIdType, setNewMemberIdType] = useState("Passport");
  const [newMemberIdNumber, setNewMemberIdNumber] = useState("");
  const [scanQueueIdx, setScanQueueIdx] = useState<number | null>(null);
  const [memberLinkUrl, setMemberLinkUrl] = useState<string | null>(null);

  // Invoice Print Options & Document Preview
  const [invoiceMode, setInvoiceMode] = useState<"compact" | "detailed">("detailed");
  const [includeRoomingAnnexure, setIncludeRoomingAnnexure] = useState(false);
  const [includeStatementAnnexure, setIncludeStatementAnnexure] = useState(false);
  const [includeDuplicateCopy, setIncludeDuplicateCopy] = useState(false);
  const [unmaskReason, setUnmaskReason] = useState("");
  const [copiedVerifyLink, setCopiedVerifyLink] = useState(false);

  // Check-Out Modal State
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [checkoutPayMode, setCheckoutPayMode] = useState("UPI");
  const [checkoutPayRef, setCheckoutPayRef] = useState("");
  const [checkoutSplitDraft, setCheckoutSplitDraft] = useState<SplitPaymentDraft>(EMPTY_SPLIT_DRAFT);
  const checkoutSplitRef = useRef<HTMLDivElement>(null);
  const [checkoutIsCredit, setCheckoutIsCredit] = useState(false);
  const [checkoutDueDate, setCheckoutDueDate] = useState("");
  const [checkoutGstRateMode, setCheckoutGstRateMode] = useState<GstRateMode>("auto");
  const [checkoutPreviewPricing, setCheckoutPreviewPricing] = useState<any | null>(null);
  const [checkoutSubmitting, setCheckoutSubmitting] = useState(false);
  const [cancelModalGroup, setCancelModalGroup] = useState<CancelGroupTarget | null>(null);
  const [deleteTargetGroup, setDeleteTargetGroup] = useState<DeleteBookingTarget | null>(null);
  const [excludeReportTarget, setExcludeReportTarget] = useState<ExcludeFromReportTarget | null>(null);
  const canManageReportExclusions = user?.role === "owner" || user?.role === "manager";

  // Document / Invoice Preview Modal State
  const [previewDoc, setPreviewDoc] = useState<{
    type: string;
    title: string;
    invoiceId?: string;
    invoiceNumber?: string;
    unmask?: boolean;
    reason?: string;
  } | null>(null);
  const [previewFormat, setPreviewFormat] = useState<"a4" | "a5" | "80mm">("a4");
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [docBusyKey, setDocBusyKey] = useState<string | null>(null);
  const [downloadAllProgress, setDownloadAllProgress] = useState<string | null>(null);
  const previewIframeRef = useRef<HTMLIFrameElement>(null);

  const [allRooms, setAllRooms] = useState<any[]>([]);
  // Rooms tab Add / Edit / Guest Assignment state
  const [pickerAvailRooms, setPickerAvailRooms] = useState<Array<{
    roomId: string;
    roomNumber: string;
    roomTypeName: string;
    baseRatePaise: number;
    available: boolean;
    reason: string | null;
  }>>([]);
  const [pickerAvailLoading, setPickerAvailLoading] = useState(false);
  const [addRoomOpen, setAddRoomOpen] = useState(false);
  const [addRoomForm, setAddRoomForm] = useState({
    roomId: "",
    checkInDate: "",
    checkOutDate: "",
    adultsCount: 2,
    childrenCount: 0,
    appliedRateRupees: 2500,
    extraBed: false,
    extraBedChargeRupees: 500,
    isDriverRoom: false,
    roomNote: ""
  });
  const [editingRoomLineId, setEditingRoomLineId] = useState<string | null>(null);
  const [editRoomForm, setEditRoomForm] = useState({
    roomId: "",
    checkInDate: "",
    checkOutDate: "",
    adultsCount: 2,
    childrenCount: 0,
    appliedRateRupees: 2500,
    extraBed: false,
    extraBedChargeRupees: 500,
    isDriverRoom: false,
    roomNote: ""
  });
  const [addingGuestRoomLineId, setAddingGuestRoomLineId] = useState<string | null>(null);
  const [roomGuestForm, setRoomGuestForm] = useState({
    fullName: "",
    guestCategory: "adult" as "adult" | "child" | "infant",
    age: "",
    relation: "",
    idType: "Aadhaar",
    idNumber: ""
  });

  // Edit Group Info State
  const [editingGroup, setEditingGroup] = useState(false);
  const [editGroupForm, setEditGroupForm] = useState({
    groupName: "",
    purpose: "family",
    source: "phone",
    billToType: "lead_guest" as "lead_guest" | "company",
    companyName: "",
    companyGstin: "",
    companyAddress: "",
    creditTermsDays: 0,
    leadName: "",
    leadMobile: "",
    leadEmail: "",
    leadAddress: "",
    checkInDate: "",
    checkOutDate: "",
    poNumber: "",
    notes: "",
    advanceRupees: 0,
    advancePaymentMode: "Cash",
    roomRates: [] as Array<{
      roomLineId: string;
      roomId: string;
      roomNumber: string;
      roomTypeName: string;
      appliedRateRupees: number;
      adultsCount: number;
      childrenCount: number;
      extraBed: boolean;
      extraBedChargeRupees: number;
    }>
  });

  const loadDetail = async () => {
    if (!id) return;
    setLoading(true);
    try {
      const [detRes, mealsRes, smRes, menuRes, svcRes, catRes, itinRes, mbrRes, roomsRes] = await Promise.all([
        fetch(`/api/v1/group-bookings/${id}`),
        fetch(`/api/v1/group-bookings/${id}/meals`),
        fetch(`/api/v1/group-bookings/catalogue/set-menus`),
        fetch(`/api/v1/orders/menu`),
        fetch(`/api/v1/group-bookings/${id}/services`),
        fetch(`/api/v1/group-bookings/catalogue/services`),
        fetch(`/api/v1/group-bookings/${id}/itinerary`),
        fetch(`/api/v1/group-bookings/${id}/members`),
        fetch(`/api/v1/rooms`)
      ]);
      if (roomsRes.ok) {
        const rData = await roomsRes.json().catch(() => ({}));
        setAllRooms(rData.rooms || []);
      }

      if (detRes.ok) {
        const data = await detRes.json();
        setDetail(data);
        if (data.rooms?.[0]?.id && !newMemberRoomId) setNewMemberRoomId(data.rooms[0].id);
        if (data.group?.check_in_at) {
          const d = data.group.check_in_at.slice(0, 10);
          setMealDate(d);
          setSvcDate(d);
        }
      }
      if (mealsRes.ok) setMeals((await mealsRes.json()).meals || []);
      if (smRes.ok) setSetMenus((await smRes.json()).setMenus || []);
      if (menuRes.ok) {
        const md = await menuRes.json();
        const items = md.items || md.menuItems || [];
        setMenuItems(items);
        if (items[0]?.id && !selectedMenuItemId) setSelectedMenuItemId(items[0].id);
      }
      if (svcRes.ok) setServices((await svcRes.json()).services || []);
      if (catRes.ok) setServiceCatalogue((await catRes.json()).services || []);
      if (itinRes.ok) setItinerary((await itinRes.json()).itinerary || []);
      if (mbrRes.ok) {
        const mData = await mbrRes.json();
        setMembersData({ members: mData.members || [], progress: mData.progress || { total: 0, checkedIn: 0, verified: 0 } });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetail();
  }, [id]);

  const buildDocumentUrl = (
    docType: string,
    opts: {
      format?: "a4" | "a5" | "80mm";
      invoiceId?: string;
      unmask?: boolean;
      reason?: string;
    } = {}
  ) => {
    const params = new URLSearchParams();
    params.set("format", opts.format || "a4");
    if (docType === "gst_invoice") {
      params.set("mode", invoiceMode);
      params.set("roomingAnnexure", String(includeRoomingAnnexure));
      params.set("statementAnnexure", String(includeStatementAnnexure));
      params.set("duplicate", String(includeDuplicateCopy));
      if (opts.invoiceId) params.set("invoiceId", opts.invoiceId);
    }
    if (docType === "id_copy_sheet" && opts.unmask) {
      params.set("unmask", "true");
      if (opts.reason) params.set("reason", opts.reason);
    }
    return `/api/v1/group-bookings/${id}/documents/${docType}?${params.toString()}`;
  };

  useEffect(() => {
    if (!previewDoc || !id) return;
    let cancelled = false;
    let objectUrlToRevoke: string | null = null;

    const fetchPreview = async () => {
      setPreviewLoading(true);
      setPreviewError(null);
      try {
        const url = buildDocumentUrl(previewDoc.type, {
          format: previewFormat,
          invoiceId: previewDoc.invoiceId,
          unmask: previewDoc.unmask,
          reason: previewDoc.reason
        });
        const res = await fetch(url, { credentials: "include" });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || `Failed to load document (${res.status})`);
        }
        const blob = await res.blob();
        if (cancelled) return;
        const objUrl = URL.createObjectURL(blob);
        objectUrlToRevoke = objUrl;
        setPreviewBlobUrl(prev => {
          if (prev) URL.revokeObjectURL(prev);
          return objUrl;
        });
      } catch (e: any) {
        if (!cancelled) setPreviewError(e.message || "Unable to preview document");
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    };

    fetchPreview();
    return () => {
      cancelled = true;
      if (objectUrlToRevoke) URL.revokeObjectURL(objectUrlToRevoke);
    };
  }, [previewDoc, previewFormat, invoiceMode, includeRoomingAnnexure, includeStatementAnnexure, includeDuplicateCopy, id]);

  const downloadGroupDoc = async (
    docType: string,
    suggestedName: string,
    opts: { format?: "a4" | "a5" | "80mm"; invoiceId?: string; unmask?: boolean; reason?: string } = {}
  ) => {
    setErr(null);
    setDocBusyKey(`dl_${docType}_${opts.format || "a4"}`);
    try {
      const url = buildDocumentUrl(docType, opts);
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Download failed");
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = suggestedName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
    } catch (e: any) {
      setErr(e.message || "Failed to download document");
    } finally {
      setDocBusyKey(null);
    }
  };

  const printGroupDoc = async (
    docType: string,
    opts: { format?: "a4" | "a5" | "80mm"; invoiceId?: string; unmask?: boolean; reason?: string } = {}
  ) => {
    setErr(null);
    setDocBusyKey(`print_${docType}`);
    try {
      const url = buildDocumentUrl(docType, opts);
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Print failed");
      }
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.src = objUrl;
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {
          window.open(objUrl, "_blank", "noopener,noreferrer");
        }
        setTimeout(() => {
          iframe.remove();
          URL.revokeObjectURL(objUrl);
        }, 60_000);
      };
      document.body.appendChild(iframe);
    } catch (e: any) {
      setErr(e.message || "Failed to print document");
    } finally {
      setDocBusyKey(null);
    }
  };

  const downloadAllGroupDocs = async (format: "a4" | "a5" = "a4") => {
    if (!detail?.group) return;
    setErr(null);
    const docs: Array<{ type: string; fmt: "a4" | "a5" }> = [
      { type: "quotation", fmt: format },
      { type: "confirmation_voucher", fmt: format },
      { type: "advance_receipt", fmt: format },
      { type: "grc_sheet", fmt: "a4" }
    ];
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      setDownloadAllProgress(`${i + 1}/${docs.length}`);
      await downloadGroupDoc(d.type, `${detail.group.group_code}_${d.type}_${d.fmt}.pdf`, { format: d.fmt });
      if (i < docs.length - 1) {
        await new Promise(r => setTimeout(r, 300));
      }
    }
    setDownloadAllProgress(null);
  };

  const refreshCheckoutPreview = async (mode: GstRateMode) => {
    if (!detail?.group) return;
    setCheckoutGstRateMode(mode);
    try {
      const res = await fetch("/api/v1/group-bookings/price-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rooms: (detail.rooms || [])
            .filter((r: any) => !["cancelled", "checked_out"].includes(r.status))
            .map((r: any) => ({
              id: r.id,
              roomId: r.room_id,
              roomNumber: r.room_number,
              roomTypeId: r.room_type_id,
              roomTypeName: r.room_type_name,
              isDriverRoom: r.is_driver_room,
              checkInAt: r.check_in_at,
              checkOutAt: r.check_out_at,
              adultsCount: r.adults_count,
              childrenCount: r.children_count,
              extraBed: r.extra_bed,
              extraBedChargePaise: r.extra_bed_charge_paise,
              mealPlan: r.meal_plan,
              mealPlanChargePaise: r.meal_plan_charge_paise,
              standardRatePaise: r.standard_rate_paise,
              appliedRatePaise: r.applied_rate_paise,
              discountPaise: r.discount_paise
            })),
          extras: detail.group.extras_json || [],
          groupDiscountType: detail.group.group_discount_type,
          groupDiscountValue: detail.group.group_discount_value,
          groupDiscountScope: detail.group.group_discount_scope,
          billToType: detail.group.bill_to_type,
          companyPlaceOfSupplyCode: detail.company?.place_of_supply_state_code,
          advancePaidPaise: detail.group.advance_paid_paise || 0,
          earlyCheckInFeePaise: detail.group.early_check_in_fee_paise || 0,
          lateCheckOutFeePaise: detail.group.late_check_out_fee_paise || 0,
          gstRateMode: mode,
          gstOverridePercent: parseGstOverridePercent(mode)
        })
      });
      if (res.ok) {
        const data = await res.json();
        setCheckoutPreviewPricing(data.summary);
      }
    } catch { }
  };

  const handleCheckoutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail?.group?.id) return;
    const currentDuePaise = (checkoutPreviewPricing || detail.pricing).balanceDuePaise;
    const isSplitCheckout = !checkoutIsCredit && checkoutPayMode.toLowerCase() === "split";
    const parsedSplit = isSplitCheckout ? parseSplitDraftPaise(checkoutSplitDraft) : null;
    if (isSplitCheckout && (!parsedSplit?.validNumbers || parsedSplit.totalPaise !== currentDuePaise)) {
      setErr(`Split Cash + UPI + Card total must equal balance due (${fmtRs(currentDuePaise)}).`);
      return;
    }
    setCheckoutSubmitting(true);
    setErr(null);
    setMsg(null);
    try {
      const data = await runAction(
        `/api/v1/group-bookings/${detail.group.id}/check-out`,
        {
          paymentMode: checkoutPayMode,
          paymentReference: checkoutPayRef.trim() || undefined,
          splitPayment:
            isSplitCheckout && parsedSplit
              ? {
                  cashPaise: parsedSplit.cashPaise,
                  upiPaise: parsedSplit.upiPaise,
                  cardPaise: parsedSplit.cardPaise
                }
              : undefined,
          isCreditSale: checkoutIsCredit,
          creditDueDate: checkoutIsCredit && checkoutDueDate ? checkoutDueDate : undefined,
          gstRateMode: checkoutGstRateMode,
          gstOverridePercent: parseGstOverridePercent(checkoutGstRateMode)
        },
        checkoutGstRateMode === "0" ? "Group checked out & Invoice issued." : "Group checked out & GST Invoice issued."
      );
      if (data?.invoice) {
        setCheckoutModalOpen(false);
        setPreviewFormat("a4");
        const isNoGstInv = Boolean(data.invoice.is_without_gst || data.invoice.gst_rate_mode === "0" || checkoutGstRateMode === "0");
        setPreviewDoc({
          type: "gst_invoice",
          title: `${isNoGstInv ? "Invoice" : "GST Invoice"} — ${data.invoice.invoice_number}`,
          invoiceId: data.invoice.id,
          invoiceNumber: data.invoice.invoice_number
        });
      }
    } finally {
      setCheckoutSubmitting(false);
    }
  };

  const runAction = async (url: string, body: any, successText: string, method: "POST" | "PATCH" | "DELETE" = "POST") => {
    setErr(null);
    setMsg(null);
    const hasBody = body !== undefined && (method !== "DELETE" || Object.keys(body || {}).length > 0);
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: hasBody ? JSON.stringify(body) : undefined
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error || "Action failed");
      return null;
    }
    setMsg(successText);
    await loadDetail();
    return data;
  };

  const loadRoomPickerAvailability = async (inDate: string, outDate: string, excludeGroupId?: string) => {
    if (!inDate || !outDate || outDate <= inDate) {
      setPickerAvailRooms([]);
      return [];
    }
    setPickerAvailLoading(true);
    try {
      const params = new URLSearchParams({
        checkInDate: inDate,
        checkOutDate: outDate
      });
      if (excludeGroupId) params.set("excludeGroupBookingId", excludeGroupId);
      const res = await fetch(`/api/v1/group-bookings/availability?${params.toString()}`);
      if (!res.ok) return [];
      const data = await res.json();
      const list = data.rooms || [];
      setPickerAvailRooms(list);
      return list;
    } catch {
      return [];
    } finally {
      setPickerAvailLoading(false);
    }
  };

  useEffect(() => {
    if (addRoomOpen && detail?.group && addRoomForm.checkInDate && addRoomForm.checkOutDate) {
      loadRoomPickerAvailability(addRoomForm.checkInDate, addRoomForm.checkOutDate).then((list: any[]) => {
        const activeIds = new Set((detail?.rooms || []).filter((r: any) => r.status !== "cancelled").map((r: any) => r.room_id));
        const free = (list || []).filter(r => r.available && !activeIds.has(r.roomId));
        if (free.length > 0 && (!addRoomForm.roomId || !free.some(r => r.roomId === addRoomForm.roomId))) {
          setAddRoomForm(prev => ({
            ...prev,
            roomId: free[0].roomId,
            appliedRateRupees: prev.isDriverRoom ? 700 : Math.round((free[0].baseRatePaise || 250000) / 100)
          }));
        } else if (free.length === 0) {
          setAddRoomForm(prev => ({ ...prev, roomId: "" }));
        }
      });
    }
  }, [addRoomOpen, addRoomForm.checkInDate, addRoomForm.checkOutDate]);

  useEffect(() => {
    if (editingRoomLineId && detail?.group && editRoomForm.checkInDate && editRoomForm.checkOutDate) {
      loadRoomPickerAvailability(editRoomForm.checkInDate, editRoomForm.checkOutDate, detail.group.id);
    }
  }, [editingRoomLineId, editRoomForm.checkInDate, editRoomForm.checkOutDate]);

  if (loading) return <div className="p-8 text-center text-xs">Loading group booking...</div>;
  if (!detail) return <div className="p-8 text-center text-xs text-red-600">Group booking not found.</div>;

  const { group, leadGuest, company, rooms, paymentSchedule, folioRule, statusHistory, invoices, pricing } = detail;
  const groupGuestsList: any[] = detail.guests || [];
  const activeRoomLines = (rooms || []).filter((r: any) => r.status !== "cancelled");
  const totalAdults = activeRoomLines.reduce((s: number, r: any) => s + Number(r.adults_count || 0), 0);
  const totalChildren = activeRoomLines.reduce((s: number, r: any) => s + Number(r.children_count || 0), 0);
  const totalGuests = totalAdults + totalChildren;
  const calcNights = (inStr?: string, outStr?: string) => {
    const a = new Date(`${String(inStr || "").slice(0, 10)}T00:00:00Z`).getTime();
    const b = new Date(`${String(outStr || "").slice(0, 10)}T00:00:00Z`).getTime();
    if (isNaN(a) || isNaN(b) || b <= a) return 1;
    return Math.max(1, Math.round((b - a) / 86400000));
  };
  const groupNights = calcNights(group.check_in_at, group.check_out_at);
  const isGroupEditable = !["checked_out", "cancelled"].includes(group.status);

  const filteredMembers = membersData.members.filter(
    m =>
      !memberSearch.trim() ||
      m.full_name.toLowerCase().includes(memberSearch.toLowerCase()) ||
      String(m.room_number || "").includes(memberSearch)
  );

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <button onClick={() => navigate("/group-bookings")} className="text-xs text-[#14307a] font-semibold flex items-center gap-1 mb-1">
            <ArrowLeft size={14} /> Back to Group Bookings
          </button>
          <h1 className="text-xl font-bold text-[#14307a] flex items-center gap-2 flex-wrap">
            <span>{group.group_code}</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 uppercase">{String(group.status).replace(/_/g, " ")}</span>
          </h1>
          <p className="text-xs font-semibold text-[#1b2a22] mt-0.5">
            {company ? `${company.name} (GSTIN: ${company.gstin || "N/A"})` : leadGuest?.fullName}
            {leadGuest?.mobile ? <span className="text-[#6b7468] font-normal"> · {leadGuest.mobile}</span> : null}
          </p>

          {/* Summary Section Under Name: Rooms with Dates & Number of Guests */}
          <div className="mt-2 p-2.5 rounded-lg bg-[#f8f5ef] border border-[#e1d8c6] space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-[#14307a]">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#e1d8c6]">
                <BedDouble size={12} /> {activeRoomLines.length} Room{activeRoomLines.length === 1 ? "" : "s"}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#e1d8c6]">
                <Calendar size={12} /> {(group.check_in_at || "").slice(0, 10)} → {(group.check_out_at || "").slice(0, 10)} ({groupNights} Night{groupNights > 1 ? "s" : ""})
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#e1d8c6]">
                <Users size={12} /> {totalGuests} Guest{totalGuests === 1 ? "" : "s"} ({totalAdults} Adult{totalAdults === 1 ? "" : "s"} · {totalChildren} Child{totalChildren === 1 ? "" : "ren"})
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900">
                Total {fmtRs(pricing.grandTotalPaise)} · Bal {fmtRs(pricing.balanceDuePaise)}
              </span>
            </div>
            {activeRoomLines.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {activeRoomLines.map((rl: any) => {
                  const rAdults = Number(rl.adults_count || 0);
                  const rChildren = Number(rl.children_count || 0);
                  const rNights = Number(rl.nights) || calcNights(rl.check_in_at || group.check_in_at, rl.check_out_at || group.check_out_at);
                  return (
                    <button
                      type="button"
                      key={rl.id}
                      onClick={() => setTab("rooms")}
                      className="text-left px-2 py-1 rounded-md bg-white hover:bg-indigo-50 border border-[#e1d8c6] text-[11px] text-[#1b2a22] transition-colors"
                    >
                      <span className="font-bold text-[#14307a]">Room {rl.room_number}</span>
                      <span className="text-[#6b7468]"> · {(rl.check_in_at || group.check_in_at || "").slice(5, 10)} → {(rl.check_out_at || group.check_out_at || "").slice(5, 10)} ({rNights}n)</span>
                      <span className="font-semibold text-indigo-800"> · {rAdults + rChildren} Guests ({rAdults}A{rChildren > 0 ? `, ${rChildren}C` : ""})</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              const cIn = (group.check_in_at || "").slice(0, 10);
              const cOut = (group.check_out_at || "").slice(0, 10);
              const guestLabel = leadGuest?.fullName || company?.name || group.group_name;
              const msg =
                group.status === "checked_out"
                  ? `🌊 *Thank You for Staying With Us!*\nSafe travels, *${guestLabel}*! 🙏✨\n\nThank you for choosing *Hotel Coastal View* for Group *${group.group_code}* (${activeRoomLines.length} room(s), ${cIn} to ${cOut}).\n\n⭐ Enjoyed your stay? Please share a quick review on Google:\n${DEFAULT_GOOGLE_REVIEW_URL}\n\nHope to welcome your group again soon! 💙`
                  : `✅ *Group Booking Confirmed!*\nHello *${guestLabel}*, greetings from *Hotel Coastal View* 🌴\n\n📋 *Group Ref:* ${group.group_code}\n🏨 *Rooms:* ${activeRoomLines.length} Room(s)\n📅 *Stay:* ${cIn} to ${cOut}\n💰 *Total:* ${fmtRs(pricing.grandTotalPaise)} | *Balance Due:* ${fmtRs(pricing.balanceDuePaise)}\n\nWe look forward to hosting your group! ✨`;
              void dispatchClickToWhatsApp({
                recipientMobile: leadGuest?.mobile || "",
                recipientName: guestLabel,
                templateKey: group.status === "checked_out" ? "checkout_thanks" : "booking_confirmation",
                placeholders: {
                  booking_ref: group.group_code,
                  check_in_date: cIn,
                  check_out_date: cOut,
                  room_type: `${activeRoomLines.length} Rooms`,
                  review_link: DEFAULT_GOOGLE_REVIEW_URL
                },
                messageText: msg
              });
            }}
            className="px-3 py-2 text-xs font-bold rounded-lg bg-[#25D366] hover:bg-[#1fb857] text-white flex items-center gap-1"
            title="Send 1-Click WhatsApp update to Lead Guest"
          >
            <MessageCircle size={14} /> WhatsApp Guest
          </button>
          {["quotation", "tentative"].includes(group.status) && (
            <button onClick={() => runAction(`/api/v1/group-bookings/${group.id}/confirm`, {}, "Group booking confirmed.")} className="px-3 py-2 text-xs font-bold rounded-lg bg-emerald-700 text-white">
              Confirm Group
            </button>
          )}
          {["confirmed", "partly_checked_in", "tentative"].includes(group.status) && (
            <button onClick={() => runAction(`/api/v1/group-bookings/${group.id}/check-in`, { skipIdReason: "Pending verification at desk" }, "Group checked in.")} className="px-3 py-2 text-xs font-bold rounded-lg bg-[#14307a] text-white">
              Check-In Group
            </button>
          )}
          {!["checked_in", "partly_checked_in", "checked_out", "cancelled"].includes(group.status) && (
            <button
              onClick={() =>
                setCancelModalGroup({
                  id: group.id,
                  groupCode: group.group_code,
                  groupName: group.group_name,
                  companyName: company?.name || null,
                  leadGuestName: leadGuest?.fullName || null,
                  roomsCount: rooms.filter((r: any) => r.status !== "cancelled").length
                })
              }
              className="px-3 py-2 text-xs font-bold rounded-lg bg-rose-600 hover:bg-rose-700 text-white flex items-center gap-1"
            >
              <X size={14} /> Cancel Group
            </button>
          )}
          {!["checked_in", "partly_checked_in", "checked_out"].includes(group.status) && (
            <button
              onClick={() =>
                setDeleteTargetGroup({
                  kind: "group",
                  id: group.id,
                  label: `${group.group_code} (${company?.name || leadGuest?.fullName || group.group_name})`,
                  advancePaise: Number(pricing?.advancePaidPaise || group.advance_paid_paise || 0)
                })
              }
              className="px-3 py-2 text-xs font-bold rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center gap-1"
            >
              <Trash2 size={14} /> Delete Group
            </button>
          )}
          {["partly_checked_in", "checked_in"].includes(group.status) && (
            <button
              onClick={() => {
                setCheckoutPayMode(payMode);
                setCheckoutSplitDraft(EMPTY_SPLIT_DRAFT);
                setCheckoutIsCredit(isCreditSale);
                setCheckoutDueDate((group.check_out_at || "").slice(0, 10));
                setCheckoutGstRateMode(((group as any).gst_rate_mode as GstRateMode) || "auto");
                setCheckoutPreviewPricing(null);
                setCheckoutModalOpen(true);
              }}
              className="px-3 py-2 text-xs font-bold rounded-lg bg-amber-600 hover:bg-amber-700 text-white"
            >
              Check-Out & Issue Invoice
            </button>
          )}
          {group.status === "checked_out" && invoices.length > 0 && (
            <button
              onClick={() => {
                const latestInv = invoices[invoices.length - 1];
                const isNoGstInv = Boolean(latestInv.is_without_gst || latestInv.gst_rate_mode === "0");
                setPreviewFormat("a4");
                setPreviewDoc({
                  type: "gst_invoice",
                  title: `${isNoGstInv ? "Invoice" : "GST Invoice"} — ${latestInv.invoice_number}`,
                  invoiceId: latestInv.id,
                  invoiceNumber: latestInv.invoice_number
                });
              }}
              className="px-3 py-2 text-xs font-bold rounded-lg bg-[#14307a] hover:bg-[#0f255e] text-white flex items-center gap-1"
            >
              <Receipt size={14} /> View {Boolean(invoices[invoices.length - 1]?.is_without_gst || invoices[invoices.length - 1]?.gst_rate_mode === "0") ? "Invoice" : "GST Invoice"}
            </button>
          )}
          {group.status === "checked_out" && canManageReportExclusions && (
            detail.reportExclusion ? (
              <button
                type="button"
                onClick={() =>
                  setExcludeReportTarget({
                    mode: "restore",
                    targetKind: "group_booking",
                    targetId: group.id,
                    partyName: company?.name || leadGuest?.fullName || group.group_name,
                    referenceLabel: group.group_code,
                    amountPaise: pricing?.grandTotalPaise || detail.reportExclusion.excluded_amount_paise,
                    existingReason: detail.reportExclusion.reason
                  })
                }
                className="px-3 py-2 text-xs font-bold rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-emerald-800 flex items-center gap-1"
              >
                <RotateCcw size={14} /> Restore to Report
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  setExcludeReportTarget({
                    mode: "exclude",
                    targetKind: "group_booking",
                    targetId: group.id,
                    partyName: company?.name || leadGuest?.fullName || group.group_name,
                    referenceLabel: group.group_code,
                    amountPaise: pricing?.grandTotalPaise || 0
                  })
                }
                className="px-3 py-2 text-xs font-bold rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 flex items-center gap-1"
                title="Not include this checkout bill in Total Sales & reports"
              >
                <EyeOff size={14} /> Not Include in Report
              </button>
            )
          )}
        </div>
      </div>

      {msg && <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-lg">{msg}</div>}
      {err && <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg">{err}</div>}
      {detail.reportExclusion && (
        <div className="p-3 bg-amber-50 border border-amber-300 text-amber-950 text-xs rounded-lg flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong>Excluded from Total Sales &amp; Financial Reports:</strong>{" "}
            {fmtRs(detail.reportExclusion.excluded_amount_paise)} removed — Reason:{" "}
            <span className="font-semibold">{detail.reportExclusion.reason}</span>
          </div>
          {canManageReportExclusions && (
            <button
              type="button"
              onClick={() =>
                setExcludeReportTarget({
                  mode: "restore",
                  targetKind: "group_booking",
                  targetId: group.id,
                  partyName: company?.name || leadGuest?.fullName || group.group_name,
                  referenceLabel: group.group_code,
                  amountPaise: pricing?.grandTotalPaise || detail.reportExclusion.excluded_amount_paise,
                  existingReason: detail.reportExclusion.reason
                })
              }
              className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold"
            >
              Restore to Report
            </button>
          )}
        </div>
      )}
      {group.status === "cancelled" && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-lg font-semibold">
          Group booking cancelled{(group as any).cancel_reason ? ` — Reason: ${(group as any).cancel_reason}` : ""}.
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ["overview", "Overview"],
            ["rooms", `Rooms (${rooms.length})`],
            ["food", `Food & Dining (${meals.length})`],
            ["services", `Services (${services.length})`],
            ["members", `Members & Check-in (${membersData.members.length})`],
            ["folio", "Charges & Folio"],
            ["payments", "Payments"],
            ["documents", "Documents"],
            ["history", "History"]
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            data-testid={`tab-${key}`}
            onClick={() => setTab(key)}
            className={`px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap ${
              tab === key ? "bg-[#14307a] text-white" : "bg-white border border-[#e1d8c6] text-[#14307a]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="bg-white p-4 rounded-xl border border-[#e1d8c6] text-xs space-y-4">
        {tab === "overview" && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-sm text-[#14307a]">Group Summary</h3>
                  {!["checked_out", "cancelled"].includes(group.status) && (
                    <button
                      onClick={() => {
                        setEditGroupForm({
                          groupName: group.group_name || "",
                          purpose: group.purpose || "family",
                          source: group.source || "phone",
                          billToType: group.bill_to_type === "company" ? "company" : "lead_guest",
                          companyName: company?.name || "",
                          companyGstin: company?.gstin || "",
                          companyAddress: company?.billing_address || company?.address || "",
                          creditTermsDays: Number(group.credit_terms_days || 0),
                          leadName: leadGuest?.fullName || "",
                          leadMobile: leadGuest?.mobile || "",
                          leadEmail: leadGuest?.email || "",
                          leadAddress: leadGuest?.address || "",
                          checkInDate: (group.check_in_at || "").slice(0, 10),
                          checkOutDate: (group.check_out_at || "").slice(0, 10),
                          poNumber: group.po_number || "",
                          notes: group.notes || "",
                          advanceRupees: Math.round(Number(group.advance_paid_paise || 0) / 100),
                          advancePaymentMode: group.advance_payment_mode || "Cash",
                          roomRates: (rooms || [])
                            .filter((r: any) => r.status !== "cancelled")
                            .map((r: any) => ({
                              roomLineId: r.id,
                              roomId: r.room_id,
                              roomNumber: r.room_number,
                              roomTypeName: r.room_type_name,
                              appliedRateRupees: Math.round((r.applied_rate_paise || 0) / 100),
                              adultsCount: Number(r.adults_count || 2),
                              childrenCount: Number(r.children_count || 0),
                              extraBed: Boolean(r.extra_bed),
                              extraBedChargeRupees: Math.round((r.extra_bed_charge_paise || 0) / 100)
                            }))
                        });
                        setEditingGroup(!editingGroup);
                      }}
                      className="px-2.5 py-1 border border-[#14307a] text-[#14307a] rounded font-bold text-[11px]"
                    >
                      {editingGroup ? "Close Editor" : "✏️ Edit All Info"}
                    </button>
                  )}
                </div>
                <div><strong>Lead Guest:</strong> {leadGuest?.fullName} ({leadGuest?.mobile})</div>
                <div><strong>Purpose / Source:</strong> {group.purpose} · {group.source}</div>
                <div><strong>Grand Total:</strong> {fmtRs(pricing.grandTotalPaise)}</div>
                <div><strong>Advance Paid:</strong> {fmtRs(pricing.advancePaidPaise)}</div>
                <div><strong>Balance Due:</strong> {fmtRs(pricing.balanceDuePaise)}</div>
                {group.notes && <div className="text-[#6b7468]"><strong>Notes:</strong> {group.notes}</div>}
              </div>
              <div className="space-y-2">
                <h3 className="font-bold text-sm text-[#14307a]">Tax Breakdown</h3>
                {!["checked_out", "cancelled"].includes(group.status) && (
                  <GstToggleControl
                    value={((group as any).gst_rate_mode as GstRateMode) || "auto"}
                    onChange={(val) =>
                      runAction(
                        `/api/v1/group-bookings/${group.id}`,
                        { gstRateMode: val, gstOverridePercent: parseGstOverridePercent(val) },
                        "GST billing option updated.",
                        "PATCH"
                      )
                    }
                    label="Group GST Billing"
                    compact
                  />
                )}
                {pricing.rateSummaries.map((rs: any) => (
                  <div key={rs.ratePercent} className="flex justify-between border-b pb-1">
                    <span>GST @ {rs.ratePercent}% (Taxable {fmtRs(rs.taxablePaise)})</span>
                    <span className="font-semibold">{fmtRs(rs.totalTaxPaise)}</span>
                  </div>
                ))}
                {["owner", "manager"].includes(user?.role || "") && (
                  <label className="flex items-center gap-2 pt-2 font-semibold text-amber-800">
                    <input type="checkbox" checked={isCreditSale} onChange={e => setIsCreditSale(e.target.checked)} />
                    Check-out as Unpaid Company Credit Sale
                  </label>
                )}
              </div>
            </div>

            {editingGroup && (
              <div className="p-3 bg-[#f3ece0]/50 border border-[#e1d8c6] rounded-xl space-y-3">
                <div className="font-bold text-[#14307a]">Edit Group & Lead Guest Information</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input placeholder="Group Name" value={editGroupForm.groupName} onChange={e => setEditGroupForm({ ...editGroupForm, groupName: e.target.value })} className="p-2 border rounded bg-white" />
                  <select value={editGroupForm.purpose} onChange={e => setEditGroupForm({ ...editGroupForm, purpose: e.target.value })} className="p-2 border rounded bg-white">
                    <option value="family">Family</option>
                    <option value="tour">Tour</option>
                    <option value="wedding">Wedding</option>
                    <option value="corporate">Corporate</option>
                    <option value="other">Other</option>
                  </select>
                  <select value={editGroupForm.source} onChange={e => setEditGroupForm({ ...editGroupForm, source: e.target.value })} className="p-2 border rounded bg-white">
                    <option value="phone">Phone</option>
                    <option value="walk_in">Walk-in</option>
                    <option value="website">Website</option>
                    <option value="agent">Agent</option>
                  </select>
                  <input placeholder="Lead Name" value={editGroupForm.leadName} onChange={e => setEditGroupForm({ ...editGroupForm, leadName: e.target.value })} className="p-2 border rounded bg-white" />
                  <input placeholder="Lead Mobile" value={editGroupForm.leadMobile} onChange={e => setEditGroupForm({ ...editGroupForm, leadMobile: e.target.value })} className="p-2 border rounded bg-white" />
                  <input placeholder="Lead Email" value={editGroupForm.leadEmail} onChange={e => setEditGroupForm({ ...editGroupForm, leadEmail: e.target.value })} className="p-2 border rounded bg-white" />
                  <input type="date" value={editGroupForm.checkInDate} onChange={e => setEditGroupForm({ ...editGroupForm, checkInDate: e.target.value })} className="p-2 border rounded bg-white" />
                  <input type="date" value={editGroupForm.checkOutDate} onChange={e => setEditGroupForm({ ...editGroupForm, checkOutDate: e.target.value })} className="p-2 border rounded bg-white" />
                  <input placeholder="PO Number" value={editGroupForm.poNumber} onChange={e => setEditGroupForm({ ...editGroupForm, poNumber: e.target.value })} className="p-2 border rounded bg-white" />
                </div>
                <input placeholder="Address" value={editGroupForm.leadAddress} onChange={e => setEditGroupForm({ ...editGroupForm, leadAddress: e.target.value })} className="w-full p-2 border rounded bg-white" />
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                  <select
                    value={editGroupForm.billToType}
                    onChange={e => setEditGroupForm({ ...editGroupForm, billToType: e.target.value === "company" ? "company" : "lead_guest" })}
                    className="p-2 border rounded bg-white"
                  >
                    <option value="lead_guest">Bill to Lead Guest</option>
                    <option value="company">Bill to Company</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    placeholder="Credit Terms (Days)"
                    value={editGroupForm.creditTermsDays}
                    onChange={e => setEditGroupForm({ ...editGroupForm, creditTermsDays: Number(e.target.value) || 0 })}
                    className="p-2 border rounded bg-white"
                  />
                  {editGroupForm.billToType === "company" && (
                    <>
                      <input placeholder="Company Name" value={editGroupForm.companyName} onChange={e => setEditGroupForm({ ...editGroupForm, companyName: e.target.value })} className="p-2 border rounded bg-white" />
                      <input placeholder="Company GSTIN" value={editGroupForm.companyGstin} onChange={e => setEditGroupForm({ ...editGroupForm, companyGstin: e.target.value })} className="p-2 border rounded bg-white" />
                    </>
                  )}
                </div>
                {editGroupForm.billToType === "company" && (
                  <input placeholder="Company Address" value={editGroupForm.companyAddress} onChange={e => setEditGroupForm({ ...editGroupForm, companyAddress: e.target.value })} className="w-full p-2 border rounded bg-white" />
                )}
                {editGroupForm.roomRates.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="font-bold text-xs text-[#14307a]">Room Rents & Guests</div>
                    {editGroupForm.roomRates.map((rm, idx) => (
                      <div key={rm.roomLineId} className="grid grid-cols-2 sm:grid-cols-5 gap-2 p-2 bg-white border rounded items-center">
                        <select
                          value={rm.roomId}
                          onChange={e => {
                            const newId = e.target.value;
                            const chosen = allRooms.find(ar => ar.id === newId);
                            const updated = [...editGroupForm.roomRates];
                            updated[idx] = {
                              ...rm,
                              roomId: newId,
                              roomNumber: chosen?.roomNumber || chosen?.room_number || rm.roomNumber,
                              roomTypeName: chosen?.roomTypeName || chosen?.room_type_name || rm.roomTypeName
                            };
                            setEditGroupForm({ ...editGroupForm, roomRates: updated });
                          }}
                          className="p-1.5 border rounded font-semibold bg-white"
                          title="Room Number"
                        >
                          {allRooms.length === 0 ? (
                            <option value={rm.roomId}>Room {rm.roomNumber} ({rm.roomTypeName})</option>
                          ) : (
                            allRooms.map((ar: any) => {
                              const rNum = ar.roomNumber || ar.room_number;
                              const rType = ar.roomTypeName || ar.room_type_name || "Room";
                              const st = ar.status && ar.id !== rm.roomId ? ` · ${ar.status}` : "";
                              return (
                                <option key={ar.id} value={ar.id}>
                                  Room {rNum} ({rType}){st}
                                </option>
                              );
                            })
                          )}
                        </select>
                        <input
                          type="number"
                          min={0}
                          placeholder="Rent/night ₹"
                          value={rm.appliedRateRupees}
                          onChange={e => {
                            const updated = [...editGroupForm.roomRates];
                            updated[idx] = { ...rm, appliedRateRupees: Math.max(0, Number(e.target.value) || 0) };
                            setEditGroupForm({ ...editGroupForm, roomRates: updated });
                          }}
                          className="p-1.5 border rounded"
                          title="Rent per night (₹)"
                        />
                        <input
                          type="number"
                          min={1}
                          placeholder="Adults"
                          value={rm.adultsCount}
                          onChange={e => {
                            const updated = [...editGroupForm.roomRates];
                            updated[idx] = { ...rm, adultsCount: Math.max(1, Number(e.target.value) || 1) };
                            setEditGroupForm({ ...editGroupForm, roomRates: updated });
                          }}
                          className="p-1.5 border rounded"
                          title="Adults"
                        />
                        <input
                          type="number"
                          min={0}
                          placeholder="Children"
                          value={rm.childrenCount}
                          onChange={e => {
                            const updated = [...editGroupForm.roomRates];
                            updated[idx] = { ...rm, childrenCount: Math.max(0, Number(e.target.value) || 0) };
                            setEditGroupForm({ ...editGroupForm, roomRates: updated });
                          }}
                          className="p-1.5 border rounded"
                          title="Children"
                        />
                        <label className="flex items-center gap-1 text-xs font-semibold">
                          <input
                            type="checkbox"
                            checked={rm.extraBed}
                            onChange={e => {
                              const updated = [...editGroupForm.roomRates];
                              updated[idx] = {
                                ...rm,
                                extraBed: e.target.checked,
                                extraBedChargeRupees: e.target.checked ? rm.extraBedChargeRupees || 500 : 0
                              };
                              setEditGroupForm({ ...editGroupForm, roomRates: updated });
                            }}
                          />
                          Extra Bed
                        </label>
                      </div>
                    ))}
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-amber-900 block mb-1">Advance Paid (₹)</label>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={editGroupForm.advanceRupees ? String(editGroupForm.advanceRupees) : ""}
                      onChange={e => setEditGroupForm({ ...editGroupForm, advanceRupees: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-full p-2 border rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-amber-900 block mb-1">Advance Payment Mode</label>
                    <select
                      value={editGroupForm.advancePaymentMode}
                      onChange={e => setEditGroupForm({ ...editGroupForm, advancePaymentMode: e.target.value })}
                      className="w-full p-2 border rounded bg-white"
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                      <option value="Card">Card</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                    </select>
                  </div>
                </div>
                <input placeholder="Notes" value={editGroupForm.notes} onChange={e => setEditGroupForm({ ...editGroupForm, notes: e.target.value })} className="w-full p-2 border rounded bg-white" />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setEditingGroup(false)} className="px-3 py-1.5 border rounded bg-white font-bold">Cancel</button>
                  <button
                    onClick={async () => {
                      const ok = await runAction(
                        `/api/v1/group-bookings/${group.id}`,
                        {
                          groupName: editGroupForm.groupName,
                          purpose: editGroupForm.purpose,
                          source: editGroupForm.source,
                          billToType: editGroupForm.billToType,
                          company:
                            editGroupForm.billToType === "company"
                              ? {
                                  name: editGroupForm.companyName,
                                  gstin: editGroupForm.companyGstin,
                                  address: editGroupForm.companyAddress
                                }
                              : undefined,
                          creditTermsDays: editGroupForm.creditTermsDays,
                          poNumber: editGroupForm.poNumber,
                          notes: editGroupForm.notes,
                          advancePaidPaise: Math.max(0, Math.round((Number(editGroupForm.advanceRupees) || 0) * 100)),
                          advancePaymentMode: editGroupForm.advancePaymentMode,
                          checkInAt: `${editGroupForm.checkInDate}T12:00:00+05:30`,
                          checkOutAt: `${editGroupForm.checkOutDate}T09:30:00+05:30`,
                          leadGuest: {
                            fullName: editGroupForm.leadName,
                            mobile: editGroupForm.leadMobile,
                            email: editGroupForm.leadEmail,
                            address: editGroupForm.leadAddress
                          },
                          roomRates: editGroupForm.roomRates.map(r => ({
                            roomLineId: r.roomLineId,
                            roomId: r.roomId,
                            appliedRatePaise: Math.max(0, Math.round(r.appliedRateRupees * 100)),
                            adultsCount: r.adultsCount,
                            childrenCount: r.childrenCount,
                            extraBed: r.extraBed,
                            extraBedChargePaise: Math.max(0, Math.round(r.extraBedChargeRupees * 100))
                          }))
                        },
                        "All group booking details updated.",
                        "PATCH"
                      );
                      if (ok) setEditingGroup(false);
                    }}
                    className="px-4 py-1.5 bg-[#14307a] text-white rounded font-bold"
                  >
                    Save Group Changes
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "rooms" && (
          <div className="space-y-3">
            {/* Rooms Section Header with Guest Totals & Add Room */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#e1d8c6]">
              <div>
                <h3 className="font-bold text-sm text-[#14307a]">
                  Rooms, Stay Dates & Guest Allocation ({activeRoomLines.length} Active)
                </h3>
                <p className="text-[11px] text-[#6b7468]">
                  Total Guests: <strong>{totalGuests}</strong> ({totalAdults} Adult{totalAdults === 1 ? "" : "s"}, {totalChildren} Child{totalChildren === 1 ? "" : "ren"})
                  {groupGuestsList.length > 0 ? ` · ${groupGuestsList.length} Named Guest(s)` : ""}
                  {" · "}Room Total: <strong>{fmtRs(pricing.grandTotalPaise)}</strong>
                </p>
              </div>
              {isGroupEditable && (
                <button
                  type="button"
                  onClick={() => {
                    const nextOpen = !addRoomOpen;
                    if (nextOpen) {
                      setAddRoomForm({
                        roomId: "",
                        checkInDate: (group.check_in_at || "").slice(0, 10),
                        checkOutDate: (group.check_out_at || "").slice(0, 10),
                        adultsCount: 2,
                        childrenCount: 0,
                        appliedRateRupees: 2500,
                        extraBed: false,
                        extraBedChargeRupees: 500,
                        isDriverRoom: false,
                        roomNote: ""
                      });
                    }
                    setAddRoomOpen(nextOpen);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#14307a] hover:bg-[#0f255e] text-white font-bold text-xs inline-flex items-center gap-1"
                >
                  {addRoomOpen ? <X size={13} /> : <Plus size={13} />} {addRoomOpen ? "Close" : "Add Room"}
                </button>
              )}
            </div>

            {/* Add Room Inline Panel */}
            {addRoomOpen && isGroupEditable && (
              <div className="p-3 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-3">
                <div className="font-bold text-xs text-[#14307a]">Add Another Room with Dates & Guests</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Check-In Date *</label>
                    <input
                      type="date"
                      value={addRoomForm.checkInDate}
                      onChange={e => setAddRoomForm({ ...addRoomForm, checkInDate: e.target.value })}
                      className="w-full p-2 border rounded-lg bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Check-Out Date *</label>
                    <input
                      type="date"
                      value={addRoomForm.checkOutDate}
                      onChange={e => setAddRoomForm({ ...addRoomForm, checkOutDate: e.target.value })}
                      className="w-full p-2 border rounded-lg bg-white text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#6b7468] block mb-1">
                      Select Room * {pickerAvailLoading ? "(Checking…)" : ""}
                    </label>
                    <select
                      value={addRoomForm.roomId}
                      onChange={e => {
                        const chosen = pickerAvailRooms.find(r => r.roomId === e.target.value);
                        setAddRoomForm(prev => ({
                          ...prev,
                          roomId: e.target.value,
                          appliedRateRupees: prev.isDriverRoom ? 700 : Math.round((chosen?.baseRatePaise || 250000) / 100)
                        }));
                      }}
                      className="w-full p-2 border rounded-lg bg-white text-xs font-semibold"
                    >
                      {pickerAvailRooms.filter(r => r.available && !activeRoomLines.some((rl: any) => rl.room_id === r.roomId)).length === 0 ? (
                        <option value="">No available rooms for these dates</option>
                      ) : (
                        <optgroup label="✅ Available Rooms">
                          {pickerAvailRooms
                            .filter(r => r.available && !activeRoomLines.some((rl: any) => rl.room_id === r.roomId))
                            .map(r => (
                              <option key={r.roomId} value={r.roomId}>
                                Room {r.roomNumber} ({r.roomTypeName}) — {fmtRs(r.baseRatePaise)}/nt
                              </option>
                            ))}
                        </optgroup>
                      )}
                      {pickerAvailRooms.some(r => !r.available || activeRoomLines.some((rl: any) => rl.room_id === r.roomId)) && (
                        <optgroup label="🔒 Locked / Already in Group">
                          {pickerAvailRooms
                            .filter(r => !r.available || activeRoomLines.some((rl: any) => rl.room_id === r.roomId))
                            .map(r => (
                              <option key={r.roomId} value={r.roomId} disabled>
                                🔒 Room {r.roomNumber} — {activeRoomLines.some((rl: any) => rl.room_id === r.roomId) ? "Already in group" : (r.reason || "Locked")}
                              </option>
                            ))}
                        </optgroup>
                      )}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Adults *</label>
                    <input
                      type="number"
                      min={1}
                      value={addRoomForm.adultsCount}
                      onChange={e => setAddRoomForm({ ...addRoomForm, adultsCount: Math.max(1, Number(e.target.value) || 1) })}
                      className="w-full p-2 border rounded-lg bg-white text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Children</label>
                    <input
                      type="number"
                      min={0}
                      value={addRoomForm.childrenCount}
                      onChange={e => setAddRoomForm({ ...addRoomForm, childrenCount: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-full p-2 border rounded-lg bg-white text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Rent / Night (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={addRoomForm.appliedRateRupees}
                      onChange={e => setAddRoomForm({ ...addRoomForm, appliedRateRupees: Math.max(0, Number(e.target.value) || 0) })}
                      className="w-full p-2 border rounded-lg bg-white text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Guests Total</label>
                    <div className="p-2 border rounded-lg bg-white text-xs font-bold text-[#14307a]">
                      {addRoomForm.adultsCount + addRoomForm.childrenCount} Guest(s) · {calcNights(addRoomForm.checkInDate, addRoomForm.checkOutDate)} Night(s)
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={addRoomForm.isDriverRoom}
                      onChange={e => {
                        const drv = e.target.checked;
                        const chosen = pickerAvailRooms.find(r => r.roomId === addRoomForm.roomId);
                        setAddRoomForm(prev => ({
                          ...prev,
                          isDriverRoom: drv,
                          appliedRateRupees: drv ? 700 : Math.round((chosen?.baseRatePaise || 250000) / 100)
                        }));
                      }}
                    />
                    Driver Room
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold">
                    <input
                      type="checkbox"
                      checked={addRoomForm.extraBed}
                      onChange={e => setAddRoomForm({ ...addRoomForm, extraBed: e.target.checked })}
                    />
                    Extra Bed
                  </label>
                  {addRoomForm.extraBed && (
                    <div className="inline-flex items-center gap-1 text-xs">
                      <span>Bed Charge/nt ₹</span>
                      <input
                        type="number"
                        min={0}
                        value={addRoomForm.extraBedChargeRupees}
                        onChange={e => setAddRoomForm({ ...addRoomForm, extraBedChargeRupees: Math.max(0, Number(e.target.value) || 0) })}
                        className="w-20 p-1 border rounded bg-white font-bold"
                      />
                    </div>
                  )}
                  <input
                    placeholder="Room note (optional)"
                    value={addRoomForm.roomNote}
                    onChange={e => setAddRoomForm({ ...addRoomForm, roomNote: e.target.value })}
                    className="flex-1 min-w-[160px] p-1.5 border rounded-lg bg-white text-xs"
                  />
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAddRoomOpen(false)}
                    className="px-3 py-1.5 border rounded-lg bg-white text-xs font-bold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!addRoomForm.roomId}
                    onClick={async () => {
                      if (!addRoomForm.roomId) return;
                      const ok = await runAction(
                        `/api/v1/group-bookings/${group.id}/rooms`,
                        {
                          roomId: addRoomForm.roomId,
                          isDriverRoom: addRoomForm.isDriverRoom,
                          checkInAt: `${addRoomForm.checkInDate}T12:00:00+05:30`,
                          checkOutAt: `${addRoomForm.checkOutDate}T09:30:00+05:30`,
                          adultsCount: addRoomForm.adultsCount,
                          childrenCount: addRoomForm.childrenCount,
                          appliedRatePaise: Math.max(0, Math.round(addRoomForm.appliedRateRupees * 100)),
                          extraBed: addRoomForm.extraBed,
                          extraBedChargePaise: addRoomForm.extraBed ? Math.max(0, Math.round(addRoomForm.extraBedChargeRupees * 100)) : 0,
                          roomNote: addRoomForm.roomNote || undefined
                        },
                        "Room added to group booking.",
                        "POST"
                      );
                      if (ok) setAddRoomOpen(false);
                    }}
                    className="px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-bold text-xs"
                  >
                    Save & Add Room
                  </button>
                </div>
              </div>
            )}

            {/* Room Cards with Dates, Guests & Actions */}
            <div className="space-y-3">
              {rooms.map((r: any) => {
                const rIn = (r.check_in_at || group.check_in_at || "").slice(0, 10);
                const rOut = (r.check_out_at || group.check_out_at || "").slice(0, 10);
                const rNights = Number(r.nights) || calcNights(rIn, rOut);
                const rAdults = Number(r.adults_count || 0);
                const rChildren = Number(r.children_count || 0);
                const rTotalGuests = rAdults + rChildren;
                const extraBedTotal = r.extra_bed ? Number(r.extra_bed_charge_paise || 0) * rNights : 0;
                const lineSubtotal = Number(r.applied_rate_paise || 0) * rNights + extraBedTotal;
                const roomNamedGuests = groupGuestsList.filter(
                  (gg: any) => gg.group_room_id === r.id || (!gg.group_room_id && gg.room_id === r.room_id)
                );
                const isRoomEditable = isGroupEditable && !["cancelled", "checked_out"].includes(r.status);
                const isEditingThis = editingRoomLineId === r.id;
                const isAddingGuestHere = addingGuestRoomLineId === r.id;

                return (
                  <div
                    key={r.id}
                    className={`p-3 border rounded-xl space-y-2.5 ${
                      r.status === "cancelled" ? "bg-rose-50/40 border-rose-200 opacity-75" : "bg-white border-[#e1d8c6]"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-sm text-[#14307a]">Room {r.room_number}</span>
                          <span className="text-xs text-[#6b7468]">· {r.room_type_name}</span>
                          {r.is_driver_room && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold text-[10px]">
                              DRIVER ROOM
                            </span>
                          )}
                          {r.extra_bed && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-900 font-bold text-[10px]">
                              EXTRA BED ({fmtRs(r.extra_bed_charge_paise)}/nt)
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                          <span className="inline-flex items-center gap-1 text-[#1b2a22] font-medium">
                            <Calendar size={12} className="text-[#14307a]" />
                            {rIn} → {rOut} ({rNights} Night{rNights > 1 ? "s" : ""})
                          </span>
                          <span className="inline-flex items-center gap-1 font-bold text-[#14307a] bg-indigo-50 px-2 py-0.5 rounded">
                            <Users size={12} />
                            {rTotalGuests} Guest{rTotalGuests === 1 ? "" : "s"} ({rAdults} Adult{rAdults === 1 ? "" : "s"}, {rChildren} Child{rChildren === 1 ? "" : "ren"})
                          </span>
                        </div>
                        <div className="mt-1 text-[11px] text-[#6b7468]">
                          Rate: <strong>{fmtRs(r.applied_rate_paise)}/night</strong> · Line Total:{" "}
                          <strong className="text-[#14307a]">{fmtRs(lineSubtotal)}</strong>
                          {r.room_note ? ` · Note: ${r.room_note}` : ""}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                          r.status === "checked_in"
                            ? "bg-emerald-100 text-emerald-800"
                            : r.status === "cancelled"
                            ? "bg-rose-100 text-rose-800"
                            : r.status === "checked_out"
                            ? "bg-slate-200 text-slate-800"
                            : "bg-slate-100 text-slate-800"
                        }`}
                      >
                        {String(r.status).replace(/_/g, " ")}
                      </span>
                    </div>

                    {/* Assigned Guest Names under this Room */}
                    {(roomNamedGuests.length > 0 || isRoomEditable) && (
                      <div className="p-2 rounded-lg bg-[#f8f5ef] border border-[#e1d8c6]/80 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-[#14307a]">
                            Guests in Room {r.room_number} ({roomNamedGuests.length} named / {rTotalGuests} allotted)
                          </span>
                          {isRoomEditable && (
                            <button
                              type="button"
                              onClick={() => {
                                setRoomGuestForm({
                                  fullName: "",
                                  guestCategory: "adult",
                                  age: "",
                                  relation: "",
                                  idType: "Aadhaar",
                                  idNumber: ""
                                });
                                setAddingGuestRoomLineId(isAddingGuestHere ? null : r.id);
                              }}
                              className="px-2 py-0.5 rounded bg-white border border-[#14307a] text-[#14307a] font-bold text-[10px] inline-flex items-center gap-1"
                            >
                              <UserPlus size={11} /> {isAddingGuestHere ? "Close" : "+ Add Guest Name"}
                            </button>
                          )}
                        </div>
                        {roomNamedGuests.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {roomNamedGuests.map((gg: any) => (
                              <span
                                key={gg.id}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-[#e1d8c6] text-[11px]"
                              >
                                <strong>{gg.full_name}</strong>
                                <span className="text-[#6b7468] capitalize">
                                  ({gg.guest_category || "adult"}
                                  {gg.age !== null && gg.age !== undefined ? `, ${gg.age}y` : ""}
                                  {gg.is_lead ? ", Lead" : ""})
                                </span>
                                {isRoomEditable && (
                                  <button
                                    type="button"
                                    title="Remove guest from room"
                                    onClick={() =>
                                      runAction(
                                        `/api/v1/group-bookings/${group.id}/guests/${gg.id}`,
                                        {},
                                        `Removed guest ${gg.full_name} from Room ${r.room_number}.`,
                                        "DELETE"
                                      )
                                    }
                                    className="ml-0.5 text-rose-600 hover:text-rose-800 font-bold"
                                  >
                                    ×
                                  </button>
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-[#6b7468]">
                            {rTotalGuests} guest(s) reserved — tap "+ Add Guest Name" to record individual guest names or IDs.
                          </div>
                        )}

                        {isAddingGuestHere && isRoomEditable && (
                          <div className="pt-1.5 border-t border-[#e1d8c6] grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                            <input
                              placeholder="Guest Full Name *"
                              value={roomGuestForm.fullName}
                              onChange={e => setRoomGuestForm({ ...roomGuestForm, fullName: e.target.value })}
                              className="col-span-2 sm:col-span-2 p-1.5 border rounded bg-white text-xs"
                            />
                            <select
                              value={roomGuestForm.guestCategory}
                              onChange={e => setRoomGuestForm({ ...roomGuestForm, guestCategory: e.target.value as any })}
                              className="p-1.5 border rounded bg-white text-xs"
                            >
                              <option value="adult">Adult</option>
                              <option value="child">Child</option>
                              <option value="infant">Infant</option>
                            </select>
                            <input
                              type="number"
                              min={0}
                              max={120}
                              placeholder="Age"
                              value={roomGuestForm.age}
                              onChange={e => setRoomGuestForm({ ...roomGuestForm, age: e.target.value })}
                              className="p-1.5 border rounded bg-white text-xs"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                if (!roomGuestForm.fullName.trim()) {
                                  setErr("Please enter the guest full name.");
                                  return;
                                }
                                const ok = await runAction(
                                  `/api/v1/group-bookings/${group.id}/guests`,
                                  {
                                    group_room_id: r.id,
                                    full_name: roomGuestForm.fullName.trim(),
                                    guest_category: roomGuestForm.guestCategory,
                                    age: roomGuestForm.age ? Number(roomGuestForm.age) : undefined,
                                    relation: roomGuestForm.relation || undefined,
                                    id_type: roomGuestForm.idNumber ? roomGuestForm.idType : undefined,
                                    idNumber: roomGuestForm.idNumber || undefined
                                  },
                                  `Added ${roomGuestForm.fullName.trim()} to Room ${r.room_number}.`,
                                  "POST"
                                );
                                if (ok) setAddingGuestRoomLineId(null);
                              }}
                              className="p-1.5 rounded bg-[#14307a] text-white font-bold text-xs"
                            >
                              Save Guest
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Room Action Buttons */}
                    {isRoomEditable && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingThis) {
                              setEditingRoomLineId(null);
                              return;
                            }
                            setEditRoomForm({
                              roomId: r.room_id,
                              checkInDate: rIn,
                              checkOutDate: rOut,
                              adultsCount: Math.max(1, rAdults || 2),
                              childrenCount: Math.max(0, rChildren || 0),
                              appliedRateRupees: Math.round((r.applied_rate_paise || 0) / 100),
                              extraBed: Boolean(r.extra_bed),
                              extraBedChargeRupees: r.extra_bed ? Math.round((r.extra_bed_charge_paise || 0) / 100) : 500,
                              isDriverRoom: Boolean(r.is_driver_room),
                              roomNote: r.room_note || ""
                            });
                            setEditingRoomLineId(r.id);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-[#14307a] text-[#14307a] hover:bg-indigo-50 font-bold text-[11px] inline-flex items-center gap-1"
                        >
                          <Edit2 size={11} /> {isEditingThis ? "Close Edit" : "Edit Room / Dates / Guests"}
                        </button>
                        {["confirmed", "partly_checked_in", "tentative"].includes(group.status) && r.status !== "checked_in" && (
                          <button
                            type="button"
                            onClick={() =>
                              runAction(
                                `/api/v1/group-bookings/${group.id}/check-in`,
                                { roomLineIds: [r.id], skipIdReason: "Pending verification at desk" },
                                `Room ${r.room_number} checked in.`,
                                "POST"
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-[11px] inline-flex items-center gap-1"
                          >
                            <Check size={11} /> Check-In Room
                          </button>
                        )}
                        {r.status !== "checked_in" && activeRoomLines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!window.confirm(`Remove Room ${r.room_number} from this group booking?`)) return;
                              runAction(
                                `/api/v1/group-bookings/${group.id}/rooms/${r.id}`,
                                { reason: "Removed from group Rooms tab" },
                                `Removed Room ${r.room_number} from group.`,
                                "DELETE"
                              );
                            }}
                            className="px-2.5 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] inline-flex items-center gap-1"
                          >
                            <Trash2 size={11} /> Remove
                          </button>
                        )}
                      </div>
                    )}

                    {/* Per-Room Inline Editor */}
                    {isEditingThis && isRoomEditable && (
                      <div className="p-3 rounded-xl bg-[#f3ece0]/50 border border-[#e1d8c6] space-y-2.5">
                        <div className="font-bold text-xs text-[#14307a]">
                          Edit Room {r.room_number} · Dates, Guests & Tariff
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="text-[11px] font-bold text-[#6b7468] block mb-1">
                              Room {pickerAvailLoading ? "(Checking…)" : ""}
                            </label>
                            <select
                              value={editRoomForm.roomId}
                              onChange={e => setEditRoomForm({ ...editRoomForm, roomId: e.target.value })}
                              className="w-full p-2 border rounded-lg bg-white text-xs font-semibold"
                            >
                              <option value={r.room_id}>
                                Room {r.room_number} ({r.room_type_name}) — Current
                              </option>
                              {(pickerAvailRooms.length > 0 ? pickerAvailRooms : allRooms.map(ar => ({
                                roomId: ar.id,
                                roomNumber: ar.roomNumber || ar.room_number,
                                roomTypeName: ar.roomTypeName || ar.room_type_name || "Room",
                                available: true,
                                reason: null
                              })))
                                .filter(ar => ar.roomId !== r.room_id)
                                .map(ar => {
                                  const usedInGroup = activeRoomLines.some((other: any) => other.id !== r.id && other.room_id === ar.roomId);
                                  const locked = !ar.available || usedInGroup;
                                  return (
                                    <option key={ar.roomId} value={ar.roomId} disabled={locked}>
                                      {locked
                                        ? `🔒 Room ${ar.roomNumber} — ${usedInGroup ? "Already in group" : (ar.reason || "Locked")}`
                                        : `Room ${ar.roomNumber} (${ar.roomTypeName})`}
                                    </option>
                                  );
                                })}
                            </select>
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Check-In Date *</label>
                            <input
                              type="date"
                              value={editRoomForm.checkInDate}
                              onChange={e => setEditRoomForm({ ...editRoomForm, checkInDate: e.target.value })}
                              className="w-full p-2 border rounded-lg bg-white text-xs"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Check-Out Date *</label>
                            <input
                              type="date"
                              value={editRoomForm.checkOutDate}
                              onChange={e => setEditRoomForm({ ...editRoomForm, checkOutDate: e.target.value })}
                              className="w-full p-2 border rounded-lg bg-white text-xs"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          <div>
                            <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Adults *</label>
                            <input
                              type="number"
                              min={1}
                              value={editRoomForm.adultsCount}
                              onChange={e => setEditRoomForm({ ...editRoomForm, adultsCount: Math.max(1, Number(e.target.value) || 1) })}
                              className="w-full p-2 border rounded-lg bg-white text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Children</label>
                            <input
                              type="number"
                              min={0}
                              value={editRoomForm.childrenCount}
                              onChange={e => setEditRoomForm({ ...editRoomForm, childrenCount: Math.max(0, Number(e.target.value) || 0) })}
                              className="w-full p-2 border rounded-lg bg-white text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Rent / Night (₹)</label>
                            <input
                              type="number"
                              min={0}
                              value={editRoomForm.appliedRateRupees}
                              onChange={e => setEditRoomForm({ ...editRoomForm, appliedRateRupees: Math.max(0, Number(e.target.value) || 0) })}
                              className="w-full p-2 border rounded-lg bg-white text-xs font-bold"
                            />
                          </div>
                          <div>
                            <label className="text-[11px] font-bold text-[#6b7468] block mb-1">Summary</label>
                            <div className="p-2 border rounded-lg bg-white text-xs font-bold text-[#14307a]">
                              {editRoomForm.adultsCount + editRoomForm.childrenCount} Guests · {calcNights(editRoomForm.checkInDate, editRoomForm.checkOutDate)} Night(s)
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-1.5 text-xs font-semibold">
                            <input
                              type="checkbox"
                              checked={editRoomForm.isDriverRoom}
                              onChange={e => setEditRoomForm({ ...editRoomForm, isDriverRoom: e.target.checked })}
                            />
                            Driver Room
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-xs font-semibold">
                            <input
                              type="checkbox"
                              checked={editRoomForm.extraBed}
                              onChange={e =>
                                setEditRoomForm({
                                  ...editRoomForm,
                                  extraBed: e.target.checked,
                                  extraBedChargeRupees: e.target.checked ? editRoomForm.extraBedChargeRupees || 500 : 0
                                })
                              }
                            />
                            Extra Bed
                          </label>
                          {editRoomForm.extraBed && (
                            <div className="inline-flex items-center gap-1 text-xs">
                              <span>Bed/nt ₹</span>
                              <input
                                type="number"
                                min={0}
                                value={editRoomForm.extraBedChargeRupees}
                                onChange={e => setEditRoomForm({ ...editRoomForm, extraBedChargeRupees: Math.max(0, Number(e.target.value) || 0) })}
                                className="w-20 p-1 border rounded bg-white font-bold"
                              />
                            </div>
                          )}
                          <input
                            placeholder="Room note"
                            value={editRoomForm.roomNote}
                            onChange={e => setEditRoomForm({ ...editRoomForm, roomNote: e.target.value })}
                            className="flex-1 min-w-[150px] p-1.5 border rounded-lg bg-white text-xs"
                          />
                        </div>

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingRoomLineId(null)}
                            className="px-3 py-1.5 border rounded-lg bg-white text-xs font-bold"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await runAction(
                                `/api/v1/group-bookings/${group.id}`,
                                {
                                  roomRates: [
                                    {
                                      roomLineId: r.id,
                                      roomId: editRoomForm.roomId,
                                      checkInAt: `${editRoomForm.checkInDate}T12:00:00+05:30`,
                                      checkOutAt: `${editRoomForm.checkOutDate}T09:30:00+05:30`,
                                      adultsCount: editRoomForm.adultsCount,
                                      childrenCount: editRoomForm.childrenCount,
                                      appliedRatePaise: Math.max(0, Math.round(editRoomForm.appliedRateRupees * 100)),
                                      extraBed: editRoomForm.extraBed,
                                      extraBedChargePaise: editRoomForm.extraBed ? Math.max(0, Math.round(editRoomForm.extraBedChargeRupees * 100)) : 0,
                                      isDriverRoom: editRoomForm.isDriverRoom,
                                      roomNote: editRoomForm.roomNote || undefined
                                    }
                                  ]
                                },
                                `Updated Room ${r.room_number} dates, guests, and tariff.`,
                                "PATCH"
                              );
                              if (ok) setEditingRoomLineId(null);
                            }}
                            className="px-4 py-1.5 rounded-lg bg-[#14307a] hover:bg-[#0f255e] text-white font-bold text-xs"
                          >
                            Save Room Changes
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === "food" && (
          <div className="space-y-4">
            <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5">
              <Utensils size={15} /> Schedule Group Meal Pre-Order (No Kitchen Alarm Until Prep Time)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-3 bg-[#f3ece0]/40 rounded-lg border">
              <input type="date" value={mealDate} onChange={e => setMealDate(e.target.value)} className="p-1.5 border rounded bg-white" />
              <input type="time" value={mealTime} onChange={e => setMealTime(e.target.value)} className="p-1.5 border rounded bg-white" />
              <select value={mealPlace} onChange={e => setMealPlace(e.target.value as any)} className="p-1.5 border rounded bg-white">
                <option value="restaurant">Restaurant</option>
                <option value="terrace">Terrace</option>
                <option value="in_room">In-Room Delivery</option>
                <option value="packed">Packed</option>
              </select>
              <select value={mealMode} onChange={e => setMealMode(e.target.value as any)} className="p-1.5 border rounded bg-white">
                <option value="a_la_carte">A La Carte</option>
                <option value="set_menu">Set Menu Package</option>
              </select>
              <input type="number" placeholder="Adults" value={mealAdults} onChange={e => setMealAdults(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              <input type="number" placeholder="Children" value={mealChildren} onChange={e => setMealChildren(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              {mealMode === "set_menu" ? (
                <select value={selectedSetMenuId} onChange={e => setSelectedSetMenuId(e.target.value)} className="sm:col-span-2 p-1.5 border rounded bg-white">
                  <option value="">Select Set Menu...</option>
                  {setMenus.map(sm => (
                    <option key={sm.id} value={sm.id}>{sm.name} ({fmtRs(sm.price_per_adult_paise)}/adult)</option>
                  ))}
                </select>
              ) : (
                <div className="sm:col-span-2 flex gap-1.5">
                  <select value={selectedMenuItemId} onChange={e => setSelectedMenuItemId(e.target.value)} className="flex-1 p-1.5 border rounded bg-white">
                    {menuItems.map(mi => (
                      <option key={mi.id} value={mi.id}>{mi.name} ({fmtRs(mi.pricePaise ?? mi.price_paise ?? 0)})</option>
                    ))}
                  </select>
                  <input type="number" min={1} value={selectedMenuItemQty} onChange={e => setSelectedMenuItemQty(Number(e.target.value))} className="w-16 p-1.5 border rounded bg-white" placeholder="Qty" />
                  <button
                    type="button"
                    onClick={() => {
                      const mi = menuItems.find(x => x.id === selectedMenuItemId);
                      if (!mi) return;
                      const price = mi.pricePaise ?? mi.price_paise ?? 0;
                      setMealCartItems(prev => {
                        const existing = prev.find(p => p.menuItemId === mi.id);
                        if (existing) {
                          return prev.map(p => (p.menuItemId === mi.id ? { ...p, quantity: p.quantity + Math.max(1, selectedMenuItemQty) } : p));
                        }
                        return [...prev, { menuItemId: mi.id, menuItemName: mi.name, unitPricePaise: price, quantity: Math.max(1, selectedMenuItemQty) }];
                      });
                    }}
                    className="px-2.5 py-1.5 bg-emerald-700 text-white rounded font-bold whitespace-nowrap"
                  >
                    + Add Dish
                  </button>
                </div>
              )}
              {mealMode === "a_la_carte" && mealCartItems.length > 0 && (
                <div className="sm:col-span-4 p-2 bg-white border rounded space-y-1">
                  <div className="font-bold text-[#14307a]">Selected Menu Items ({mealCartItems.length})</div>
                  {mealCartItems.map(ci => (
                    <div key={ci.menuItemId} className="flex justify-between items-center text-[11px]">
                      <span>{ci.menuItemName} × {ci.quantity} ({fmtRs(ci.unitPricePaise * ci.quantity)})</span>
                      <button
                        type="button"
                        onClick={() => setMealCartItems(prev => prev.filter(x => x.menuItemId !== ci.menuItemId))}
                        className="text-red-600 font-bold"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <input type="number" placeholder="Veg Count" value={dietVeg} onChange={e => setDietVeg(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              <input type="number" placeholder="Non-Veg Count" value={dietNonVeg} onChange={e => setDietNonVeg(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              <input type="number" placeholder="Jain Count" value={dietJain} onChange={e => setDietJain(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              <input placeholder="Allergy Note (shown large on KOT)" value={allergyNote} onChange={e => setAllergyNote(e.target.value)} className="p-1.5 border rounded bg-white" />
              <div className="sm:col-span-4 flex flex-wrap gap-2">
                {editingMealId ? (
                  <>
                    <button
                      onClick={async () => {
                        const itemsPayload =
                          mealMode === "a_la_carte"
                            ? mealCartItems.length > 0
                              ? mealCartItems.map(c => ({ menuItemId: c.menuItemId, quantity: c.quantity }))
                              : selectedMenuItemId
                              ? [{ menuItemId: selectedMenuItemId, quantity: selectedMenuItemQty }]
                              : []
                            : undefined;
                        const ok = await runAction(
                          `/api/v1/group-bookings/${group.id}/meals/${editingMealId}`,
                          {
                            mealDate,
                            mealTime,
                            place: mealPlace,
                            adultsCount: mealAdults,
                            childrenCount: mealChildren,
                            items: itemsPayload,
                            dietVeg,
                            dietNonVeg,
                            dietJain,
                            allergyNote
                          },
                          "Group food order updated (folio & KOT synced).",
                          "PATCH"
                        );
                        if (ok) {
                          setEditingMealId(null);
                          setMealCartItems([]);
                        }
                      }}
                      className="flex-1 py-2 px-3 bg-amber-600 text-white font-bold rounded-lg"
                    >
                      Save Food Order Changes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMealId(null);
                        setMealCartItems([]);
                      }}
                      className="py-2 px-3 border rounded-lg font-bold bg-white"
                    >
                      Cancel Edit
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={async () => {
                        const itemsPayload =
                          mealMode === "a_la_carte"
                            ? mealCartItems.length > 0
                              ? mealCartItems.map(c => ({ menuItemId: c.menuItemId, quantity: c.quantity }))
                              : selectedMenuItemId
                              ? [{ menuItemId: selectedMenuItemId, quantity: selectedMenuItemQty }]
                              : []
                            : [];
                        const ok = await runAction(
                          `/api/v1/group-bookings/${group.id}/meals`,
                          {
                            mealDate,
                            mealTime,
                            place: mealPlace,
                            adultsCount: mealAdults,
                            childrenCount: mealChildren,
                            selectionMode: mealMode,
                            setMenuId: mealMode === "set_menu" ? selectedSetMenuId : undefined,
                            items: itemsPayload,
                            dietVeg,
                            dietNonVeg,
                            dietJain,
                            allergyNote,
                            shortageAction: "will_purchase"
                          },
                          "Group meal scheduled (posts to final invoice when served)."
                        );
                        if (ok) setMealCartItems([]);
                      }}
                      className="flex-1 py-2 px-3 bg-[#14307a] text-white font-bold rounded-lg"
                    >
                      + Schedule Group Meal
                    </button>
                    <button
                      onClick={async () => {
                        const itemsPayload =
                          mealMode === "a_la_carte"
                            ? mealCartItems.length > 0
                              ? mealCartItems.map(c => ({ menuItemId: c.menuItemId, quantity: c.quantity }))
                              : selectedMenuItemId
                              ? [{ menuItemId: selectedMenuItemId, quantity: selectedMenuItemQty }]
                              : []
                            : [];
                        const ok = await runAction(
                          `/api/v1/group-bookings/${group.id}/meals`,
                          {
                            mealDate,
                            mealTime,
                            place: mealPlace,
                            adultsCount: mealAdults,
                            childrenCount: mealChildren,
                            selectionMode: mealMode,
                            setMenuId: mealMode === "set_menu" ? selectedSetMenuId : undefined,
                            items: itemsPayload,
                            dietVeg,
                            dietNonVeg,
                            dietJain,
                            allergyNote,
                            shortageAction: "will_purchase",
                            serveImmediately: true
                          },
                          "Menu order added & posted to final invoice!"
                        );
                        if (ok) setMealCartItems([]);
                      }}
                      className="flex-1 py-2 px-3 bg-emerald-700 text-white font-bold rounded-lg"
                    >
                      + Add Menu Order & Post to Final Invoice
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="space-y-2">
              {meals.map(m => (
                <div key={m.id} className="p-3 border rounded-lg flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold">
                      {m.meal_date} @ {m.meal_time} · {m.place.toUpperCase()} ({m.adults_count + m.children_count} Pax)
                    </div>
                    <div className="text-[11px] text-[#6b7468]">
                      Diet: Veg {m.diet_veg}, Non-Veg {m.diet_non_veg}, Jain {m.diet_jain} {m.allergy_note ? `| Allergy: ${m.allergy_note}` : ""} · Total {fmtRs(m.total_paise)}
                      {m.folio_posted_at && <span className="ml-2 text-emerald-700 font-bold">✓ In Final Invoice</span>}
                    </div>
                    {(m.items || []).length > 0 && (
                      <div className="text-[11px] text-[#14307a] mt-0.5">
                        Menu: {m.items.map((it: any) => `${it.menu_item_name} × ${it.quantity}`).join(", ")}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 font-bold uppercase text-[10px]">{m.status}</span>
                    {m.status !== "served" && m.status !== "cancelled" && (
                      <button
                        onClick={() => runAction(`/api/v1/group-bookings/${group.id}/meals/${m.id}/serve`, {}, "Meal marked SERVED & posted to folio.")}
                        className="px-2.5 py-1 bg-emerald-700 text-white rounded font-bold"
                      >
                        Mark Served
                      </button>
                    )}
                    {group.status !== "checked_out" && m.status !== "cancelled" && (
                      <>
                        <button
                          onClick={() => {
                            setEditingMealId(m.id);
                            setMealDate(m.meal_date);
                            setMealTime(m.meal_time);
                            setMealPlace(m.place);
                            setMealAdults(m.adults_count);
                            setMealChildren(m.children_count || 0);
                            setDietVeg(m.diet_veg || 0);
                            setDietNonVeg(m.diet_non_veg || 0);
                            setDietJain(m.diet_jain || 0);
                            setAllergyNote(m.allergy_note || "");
                            setMealMode(m.selection_mode === "set_menu" ? "set_menu" : "a_la_carte");
                            setMealCartItems(
                              (m.items || []).map((it: any) => ({
                                menuItemId: it.menu_item_id,
                                menuItemName: it.menu_item_name,
                                unitPricePaise: it.override_price_paise ?? it.unit_price_paise ?? 0,
                                quantity: it.quantity
                              }))
                            );
                          }}
                          className="px-2.5 py-1 border border-[#14307a] text-[#14307a] rounded font-bold hover:bg-[#14307a]/5"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => {
                            if (window.confirm("Delete this group food order? This will also remove it from the final invoice if posted.")) {
                              runAction(`/api/v1/group-bookings/${group.id}/meals/${m.id}`, {}, "Group food order deleted.", "DELETE");
                            }
                          }}
                          className="px-2.5 py-1 border border-red-300 text-red-700 rounded font-bold hover:bg-red-50"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "services" && (
          <div className="space-y-4">
            <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5"><Sparkles size={15} /> Services & Extras</h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 p-3 bg-[#f3ece0]/40 rounded-lg border">
              <select value={svcCatId} onChange={e => setSvcCatId(e.target.value)} className="sm:col-span-2 p-1.5 border rounded bg-white">
                {serviceCatalogue.map(c => (
                  <option key={c.id} value={c.id}>{c.name} ({fmtRs(c.default_price_paise)})</option>
                ))}
              </select>
              <input type="number" min={1} value={svcQty} onChange={e => setSvcQty(Number(e.target.value))} className="p-1.5 border rounded bg-white" />
              <input type="date" value={svcDate} onChange={e => setSvcDate(e.target.value)} className="p-1.5 border rounded bg-white" />
              <input type="time" value={svcTime} onChange={e => setSvcTime(e.target.value)} className="p-1.5 border rounded bg-white" />
              <input placeholder="Place / Note" value={svcNote} onChange={e => setSvcNote(e.target.value)} className="sm:col-span-3 p-1.5 border rounded bg-white" />
              <button
                onClick={() =>
                  runAction(
                    `/api/v1/group-bookings/${group.id}/services`,
                    { catalogueId: svcCatId, quantity: svcQty, serviceDate: svcDate, serviceTime: svcTime, note: svcNote },
                    "Service added & single task created."
                  )
                }
                className="sm:col-span-2 py-1.5 bg-[#14307a] text-white font-bold rounded"
              >
                + Add Service
              </button>
            </div>

            <div className="space-y-2">
              {services.map(s => (
                <div key={s.id} className="p-3 border rounded-lg flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <div className="font-bold">{s.name} (×{s.quantity}) — {fmtRs(s.total_paise)}</div>
                    <div className="text-[11px] text-[#6b7468]">{s.service_date} {s.service_time} · SAC {s.sac_code} ({s.tax_rate_percent}% GST)</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-100 font-bold uppercase text-[10px]">{s.status}</span>
                    {s.status !== "done" && s.status !== "cancelled" && (
                      <button
                        onClick={() => runAction(`/api/v1/group-bookings/${group.id}/services/${s.id}/status`, { status: "done" }, "Service marked Done & posted.", "PATCH")}
                        className="px-2.5 py-1 bg-emerald-700 text-white rounded font-bold"
                      >
                        Mark Done
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="pt-3 border-t">
              <h4 className="font-bold text-[#14307a] mb-2">Group Day-by-Day Itinerary</h4>
              <div className="space-y-1">
                {itinerary.map((it, idx) => (
                  <div key={idx} className="flex justify-between p-2 bg-slate-50 rounded">
                    <span><strong>{it.date} {it.time}</strong> — {it.title}</span>
                    <span className="uppercase text-[10px] font-bold">{it.status}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "members" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5">
                  <Users size={15} /> All-Member Check-In Board ({membersData.progress.checkedIn} of {membersData.progress.total} checked in, {membersData.progress.verified} verified)
                </h3>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setScanQueueIdx(0)}
                  className="px-3 py-1.5 bg-[#14307a] text-white rounded font-bold"
                >
                  Scan Next Member
                </button>
                <button
                  onClick={() => runAction(`/api/v1/group-bookings/${group.id}/members/check-in`, { skipIdReason: "Desk batch check-in" }, "Checked in all arrived members.")}
                  className="px-3 py-1.5 bg-emerald-700 text-white rounded font-bold"
                >
                  Check In All Arrived
                </button>
              </div>
            </div>

            {scanQueueIdx !== null && membersData.members[scanQueueIdx] && (
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>Scanning Member {scanQueueIdx + 1} of {membersData.members.length}:</strong> {membersData.members[scanQueueIdx].full_name} (Aadhaar / PAN / Passport / DL / Voter ID)
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      const mbr = membersData.members[scanQueueIdx];
                      await runAction(`/api/v1/group-bookings/${group.id}/members/${mbr.id}/verify`, { decision: "verified" }, `Verified ${mbr.full_name}`);
                      if (scanQueueIdx + 1 < membersData.members.length) setScanQueueIdx(scanQueueIdx + 1);
                      else setScanQueueIdx(null);
                    }}
                    className="px-3 py-1 bg-emerald-700 text-white rounded font-bold"
                  >
                    Confirm & Next →
                  </button>
                  <button onClick={() => setScanQueueIdx(null)} className="px-2 py-1 border rounded bg-white">Close</button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 p-2.5 bg-[#f3ece0]/40 rounded-lg">
              <input placeholder="Member Full Name *" value={newMemberName} onChange={e => setNewMemberName(e.target.value)} className="p-1.5 border rounded bg-white" />
              <select value={newMemberRoomId} onChange={e => setNewMemberRoomId(e.target.value)} className="p-1.5 border rounded bg-white">
                {rooms.map((r: any) => (
                  <option key={r.id} value={r.id}>Room {r.room_number}</option>
                ))}
              </select>
              <select value={newMemberIdType} onChange={e => setNewMemberIdType(e.target.value)} className="p-1.5 border rounded bg-white">
                <option value="Aadhaar">Aadhaar</option>
                <option value="PAN Card">PAN Card</option>
                <option value="Passport">Passport</option>
                <option value="Driving License">Driving License</option>
                <option value="Voter ID">Voter ID</option>
              </select>
              <input placeholder="ID Number (optional, masked)" value={newMemberIdNumber} onChange={e => setNewMemberIdNumber(e.target.value)} className="p-1.5 border rounded bg-white" />
              <button
                onClick={() => {
                  if (!newMemberName.trim()) return;
                  runAction(`/api/v1/group-bookings/${group.id}/members`, {
                    full_name: newMemberName,
                    group_room_id: newMemberRoomId,
                    id_type: newMemberIdType,
                    idNumber: newMemberIdNumber || undefined
                  }, "Member added.");
                  setNewMemberName("");
                  setNewMemberIdNumber("");
                }}
                className="px-3 py-1.5 bg-[#14307a] text-white rounded font-bold"
              >
                + Add Member
              </button>
            </div>

            <input placeholder="Search member name or room..." value={memberSearch} onChange={e => setMemberSearch(e.target.value)} className="w-full p-2 border rounded-lg" />
            {memberLinkUrl && (
              <div className="p-2 bg-blue-50 border border-blue-200 rounded font-mono text-[11px] break-all">
                Member Self-Service Link: {memberLinkUrl}
              </div>
            )}

            <div className="space-y-1.5">
              {filteredMembers.map(m => (
                <div key={m.id} className="p-2.5 border rounded-lg flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <div className="font-bold">
                      {m.full_name} · Room {m.room_number || "Unassigned"} · {m.id_type || "No ID"} {m.id_number_masked || ""}
                    </div>
                    <div className="text-[11px] text-[#6b7468]">
                      Docs: {m.documents_count || 0} · Arrival: {m.arrival_status} · ID: {m.id_status}
                      {m.duplicate_warning && <span className="ml-2 text-red-600 font-bold">{m.duplicate_warning}</span>}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <label className="px-2 py-1 border rounded bg-white cursor-pointer flex items-center gap-1 font-semibold">
                      <Upload size={12} /> Upload
                      <input
                        type="file"
                        className="hidden"
                        accept=".jpg,.jpeg,.png,.pdf,.heic"
                        onChange={async e => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const buf = await file.arrayBuffer();
                          const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
                          await runAction(`/api/v1/group-bookings/${group.id}/members/${m.id}/documents`, {
                            docType: "id_front",
                            mimeType: file.type || "image/jpeg",
                            originalFilename: file.name,
                            contentBase64: b64
                          }, `Uploaded document for ${m.full_name}`);
                        }}
                      />
                    </label>
                    <button
                      onClick={async () => {
                        const res = await fetch(`/api/v1/group-bookings/${group.id}/members/${m.id}/upload-link`, { method: "POST" });
                        const d = await res.json();
                        if (res.ok) setMemberLinkUrl(`${window.location.origin}${d.urlPath}`);
                      }}
                      className="px-2 py-1 border rounded font-semibold flex items-center gap-1"
                    >
                      <KeyRound size={12} /> Link
                    </button>
                    {m.id_status !== "verified" && (
                      <button
                        onClick={() => runAction(`/api/v1/group-bookings/${group.id}/members/${m.id}/verify`, { decision: "verified" }, `Verified ${m.full_name}`)}
                        className="px-2 py-1 bg-emerald-700 text-white rounded font-bold"
                      >
                        Verify
                      </button>
                    )}
                    {m.arrival_status !== "checked_in" && (
                      <button
                        onClick={() => runAction(`/api/v1/group-bookings/${group.id}/members/check-in`, { memberIds: [m.id], skipIdReason: "Desk verification" }, `Checked in ${m.full_name}`)}
                        className="px-2 py-1 bg-[#14307a] text-white rounded font-bold"
                      >
                        Check In
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "folio" && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2 items-center">
              <span className="font-bold">Billing Mode:</span>
              <button onClick={() => runAction(`/api/v1/group-bookings/${group.id}/folio-rules`, { ruleMode: "master_all" }, "Updated to Master Folio.")} className={`px-3 py-1.5 rounded border font-bold ${folioRule?.rule_mode === "master_all" ? "bg-[#14307a] text-white" : "bg-white"}`}>
                Master Folio
              </button>
              <button onClick={() => runAction(`/api/v1/group-bookings/${group.id}/folio-rules`, { ruleMode: "split_rooms_master_extras_room" }, "Updated to Split Billing.")} className={`px-3 py-1.5 rounded border font-bold ${folioRule?.rule_mode === "split_rooms_master_extras_room" ? "bg-[#14307a] text-white" : "bg-white"}`}>
                Split Billing
              </button>
            </div>
            <div className="space-y-1">
              {pricing.explanationLines.map((l: any, i: number) => (
                <div key={i} className="flex justify-between p-2 border-b">
                  <span>{l.description}</span>
                  <span className="font-semibold">{fmtRs(l.totalPaise)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "payments" && (
          <div className="space-y-4">
            <div className="space-y-3 p-3 bg-[#f3ece0]/40 rounded-lg">
              <div className="flex flex-wrap gap-2 items-center">
                <CreditCard size={16} className="text-[#14307a]" />
                <input type="number" placeholder="Amount ₹" value={payAmountRs || ""} onChange={e => setPayAmountRs(Number(e.target.value))} className="p-1.5 border rounded bg-white w-28" />
                <select value={payMode} onChange={e => setPayMode(e.target.value)} className="p-1.5 border rounded bg-white">
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Card">Card</option>
                  <option value="Split">Split (Cash + UPI + Card)</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
                <button
                  onClick={async () => {
                    if (payAmountRs <= 0) return;
                    const amountPaise = Math.round(payAmountRs * 100);
                    const isSplitPay = payMode.toLowerCase() === "split";
                    const parsedSplit = isSplitPay ? parseSplitDraftPaise(paySplitDraft) : null;
                    if (isSplitPay && (!parsedSplit?.validNumbers || parsedSplit.totalPaise !== amountPaise)) {
                      setErr(`Split Cash + UPI + Card total must equal payment amount (${fmtRs(amountPaise)}).`);
                      return;
                    }
                    const ok = await runAction(
                      `/api/v1/group-bookings/${group.id}/payments`,
                      {
                        amountPaise,
                        paymentMode: payMode,
                        splitPayment:
                          isSplitPay && parsedSplit
                            ? {
                                cashPaise: parsedSplit.cashPaise,
                                upiPaise: parsedSplit.upiPaise,
                                cardPaise: parsedSplit.cardPaise
                              }
                            : undefined
                      },
                      "Payment recorded."
                    );
                    if (ok) {
                      setPayAmountRs(0);
                      setPaySplitDraft(EMPTY_SPLIT_DRAFT);
                    }
                  }}
                  className="px-3 py-1.5 bg-emerald-700 text-white rounded font-bold"
                >
                  Record Payment
                </button>
              </div>
              {payMode.toLowerCase() === "split" && (
                <SplitPaymentControl
                  balanceDuePaise={Math.max(0, Math.round((payAmountRs || 0) * 100))}
                  value={paySplitDraft}
                  onChange={setPaySplitDraft}
                  compact
                />
              )}
            </div>
            <div className="space-y-1.5">
              {paymentSchedule.map((s: any) => (
                <div key={s.id} className="p-2 border rounded flex justify-between">
                  <span>{s.label} (Due: {s.due_date})</span>
                  <span className="font-bold">{fmtRs(s.paid_amount_paise)} / {fmtRs(s.due_amount_paise)} ({s.status})</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "documents" && (
          <div className="space-y-5">
            {/* Issued GST Invoices Section */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5">
                  <Receipt size={16} /> Group Checkout GST Invoices
                </h3>
                <div className="flex flex-wrap items-center gap-3 text-xs bg-[#f3ece0]/60 px-3 py-2 rounded-lg border border-[#e1d8c6]">
                  <label className="flex items-center gap-1.5 font-semibold">
                    Mode:
                    <select
                      value={invoiceMode}
                      onChange={e => setInvoiceMode(e.target.value as any)}
                      className="p-1 border rounded bg-white"
                    >
                      <option value="detailed">Detailed (Itemized)</option>
                      <option value="compact">Compact (Summary)</option>
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeRoomingAnnexure}
                      onChange={e => setIncludeRoomingAnnexure(e.target.checked)}
                    />
                    Rooming List Annexure
                  </label>
                  <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeStatementAnnexure}
                      onChange={e => setIncludeStatementAnnexure(e.target.checked)}
                    />
                    Day-by-Day Statement
                  </label>
                  <label className="flex items-center gap-1.5 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeDuplicateCopy}
                      onChange={e => setIncludeDuplicateCopy(e.target.checked)}
                    />
                    Duplicate Copy
                  </label>
                </div>
              </div>

              {invoices.length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-[#cbd5e1] bg-slate-50/90 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="font-bold text-slate-800">No GST Invoice Issued Yet</div>
                    <p className="text-slate-600 mt-0.5">
                      The final GST Invoice is generated automatically when you check out the group. You can preview, print, or download a Proforma / Quotation before checkout.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewFormat("a4");
                        setPreviewDoc({ type: "quotation", title: `Proforma / Quotation — ${group.group_code}` });
                      }}
                      className="px-3 py-2 rounded-lg bg-[#14307a] hover:bg-[#0f255e] text-white font-bold flex items-center gap-1.5"
                    >
                      <Eye size={14} /> Preview Proforma
                    </button>
                    <button
                      type="button"
                      onClick={() => printGroupDoc("quotation", { format: "a4" })}
                      disabled={docBusyKey === "print_quotation"}
                      className="px-3 py-2 rounded-lg border border-[#14307a] bg-white hover:bg-blue-50 text-[#14307a] font-bold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Printer size={14} /> {docBusyKey === "print_quotation" ? "Printing..." : "Print"}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadGroupDoc("quotation", `${group.group_code}_quotation_a4.pdf`, { format: "a4" })}
                      className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold flex items-center gap-1.5"
                    >
                      <Download size={14} /> A4 PDF
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {invoices.map((inv: any) => {
                    const isUnpaid = inv.payment_status === "UNPAID";
                    const cleanNum = String(inv.invoice_number || "invoice").replace(/[^a-zA-Z0-9-_]/g, "_");
                    return (
                      <div
                        key={inv.id}
                        className="p-3.5 rounded-xl border border-[#e1d8c6] bg-[#faf7f2] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-sm text-[#14307a]">{inv.invoice_number}</span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isUnpaid ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {isUnpaid ? `UNPAID CREDIT${inv.credit_due_date ? ` (Due ${inv.credit_due_date})` : ""}` : "PAID & SETTLED"}
                            </span>
                            {(inv.reprint_count || 0) > 0 && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-700">
                                Reprints: {inv.reprint_count}
                              </span>
                            )}
                          </div>
                          <div className="text-[#475569]">
                            Date: <strong>{inv.invoice_date}</strong> · Billed To: <strong>{inv.customer_name}</strong> ·
                            Mode: <strong>{inv.payment_mode}</strong> · Total Receipt:{" "}
                            <strong className="text-[#14307a]">{fmtRs(inv.total_receipt_paise)}</strong>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const isNoGstInv = Boolean(inv.is_without_gst || inv.gst_rate_mode === "0");
                              setPreviewFormat("a4");
                              setPreviewDoc({
                                type: "gst_invoice",
                                title: `${isNoGstInv ? "Invoice" : "GST Invoice"} — ${inv.invoice_number}`,
                                invoiceId: inv.id,
                                invoiceNumber: inv.invoice_number
                              });
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#14307a] hover:bg-[#0f255e] text-white font-bold flex items-center gap-1"
                          >
                            <Eye size={13} /> Preview & Print
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadGroupDoc("gst_invoice", `${cleanNum}_a4.pdf`, { format: "a4", invoiceId: inv.id })}
                            className="px-2.5 py-1.5 rounded-lg border border-[#14307a] text-[#14307a] hover:bg-blue-50 font-bold flex items-center gap-1"
                          >
                            <Download size={13} /> A4 PDF
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadGroupDoc("gst_invoice", `${cleanNum}_a5.pdf`, { format: "a5", invoiceId: inv.id })}
                            className="px-2.5 py-1.5 rounded-lg border rounded-lg hover:bg-white font-bold"
                          >
                            A5
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadGroupDoc("gst_invoice", `${cleanNum}_80mm.pdf`, { format: "80mm", invoiceId: inv.id })}
                            className="px-2.5 py-1.5 rounded-lg border rounded-lg hover:bg-white font-bold"
                          >
                            80mm
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const tokenSuffix = inv.verifyToken ? `?t=${encodeURIComponent(inv.verifyToken)}` : "";
                              const verifyUrl = `${window.location.origin}/verify-invoice/${encodeURIComponent(inv.invoice_number)}${tokenSuffix}`;
                              navigator.clipboard?.writeText(verifyUrl);
                              setCopiedVerifyLink(true);
                              setTimeout(() => setCopiedVerifyLink(false), 2000);
                            }}
                            className="px-2.5 py-1.5 rounded-lg border hover:bg-white font-semibold flex items-center gap-1"
                            title="Copy original invoice & verification link"
                          >
                            {copiedVerifyLink ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
                            {copiedVerifyLink ? "Copied" : "Verify Link"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const tokenSuffix = inv.verifyToken ? `?t=${encodeURIComponent(inv.verifyToken)}` : "";
                              const verifyUrl = `${window.location.origin}/verify-invoice/${encodeURIComponent(inv.invoice_number)}${tokenSuffix}`;
                              const isNoGstInv = Boolean(inv.is_without_gst || inv.gst_rate_mode === "0");
                              const amtStr = (Number(inv.grand_total_paise || 0) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                              const guestLabel = leadGuest?.fullName || company?.name || group.group_name;
                              void dispatchClickToWhatsApp({
                                recipientMobile: leadGuest?.mobile || "",
                                recipientName: guestLabel,
                                templateKey: "invoice",
                                placeholders: {
                                  invoice_number: inv.invoice_number,
                                  amount: amtStr,
                                  invoice_link: verifyUrl,
                                  review_link: DEFAULT_GOOGLE_REVIEW_URL
                                },
                                messageText: `🧾 *Official ${isNoGstInv ? "Invoice" : "GST Tax Invoice"} — Hotel Coastal View*\nThank you for staying with us, *${guestLabel}*! 🙏\n\n📄 *Invoice No:* ${inv.invoice_number}\n💰 *Total Amount:* ₹${amtStr}\n🔗 *View / Verify Invoice:* ${verifyUrl}\n\n⭐ Please share your Google review:\n${DEFAULT_GOOGLE_REVIEW_URL}`
                              });
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100 font-bold flex items-center gap-1"
                            title="Send invoice summary via 1-Click WhatsApp"
                          >
                            <MessageCircle size={13} className="text-[#25D366]" /> WhatsApp
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Standard Group Documents Grid */}
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm text-[#14307a] flex items-center gap-1.5">
                    <FileText size={15} /> Pre-Arrival, Stay & Payment Documents
                  </h3>
                  <p className="text-[11px] text-[#6b7468] mt-0.5">
                    Preview, print directly, or download individual or all group documents as PDF.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadAllGroupDocs("a4")}
                    disabled={Boolean(downloadAllProgress)}
                    className="px-3 py-1.5 rounded-lg bg-[#14307a] hover:bg-[#0f255e] text-white font-bold flex items-center gap-1.5 shadow-sm disabled:opacity-50"
                  >
                    <Download size={13} />
                    {downloadAllProgress ? `Downloading ${downloadAllProgress}...` : "Download All (A4)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadAllGroupDocs("a5")}
                    disabled={Boolean(downloadAllProgress)}
                    className="px-3 py-1.5 rounded-lg border border-[#14307a] bg-white hover:bg-blue-50 text-[#14307a] font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <Download size={13} /> Download All (A5)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {[
                  {
                    docType: "quotation",
                    title: "Proforma / Quotation",
                    badge: "Estimate",
                    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
                    desc: "Pre-checkout cost estimate with room & meal breakdown (Not a Tax Invoice).",
                    supportsA5: true
                  },
                  {
                    docType: "confirmation_voucher",
                    title: "Confirmation Voucher",
                    badge: "Confirmed",
                    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
                    desc: "Official group reservation voucher with room block & check-in/out schedule.",
                    supportsA5: true
                  },
                  {
                    docType: "advance_receipt",
                    title: "Advance Payment Receipt",
                    badge: "Payment",
                    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
                    desc: `Receipt for advance payments collected (${fmtRs(pricing.advancePaidPaise)} paid).`,
                    supportsA5: true
                  },
                  {
                    docType: "grc_sheet",
                    title: "Group GRC Sheet",
                    badge: "Front Desk",
                    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
                    desc: "Group Guest Registration Card & rooming list for front-desk signature.",
                    supportsA5: false
                  }
                ].map(card => {
                  const isPrinting = docBusyKey === `print_${card.docType}`;
                  const isDownloadingA4 = docBusyKey === `dl_${card.docType}_a4`;
                  const isDownloadingA5 = docBusyKey === `dl_${card.docType}_a5`;
                  return (
                    <div
                      key={card.docType}
                      className="p-4 rounded-xl border border-[#e1d8c6] bg-white shadow-sm hover:border-[#c9bda3] transition-colors flex flex-col justify-between gap-3.5"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <FileText size={14} className="text-[#14307a] shrink-0" />
                            {card.title}
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${card.badgeClass}`}>
                            {card.badge}
                          </span>
                        </div>
                        <div className="text-[#6b7468] text-[12px] leading-relaxed">{card.desc}</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewFormat("a4");
                            setPreviewDoc({ type: card.docType, title: `${card.title} — ${group.group_code}` });
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#f3ece0] hover:bg-[#e7dcc9] text-[#14307a] font-bold flex items-center gap-1"
                        >
                          <Eye size={13} /> Preview
                        </button>
                        <button
                          type="button"
                          onClick={() => printGroupDoc(card.docType, { format: "a4" })}
                          disabled={isPrinting}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold flex items-center gap-1 disabled:opacity-50"
                        >
                          <Printer size={13} /> {isPrinting ? "Printing..." : "Print"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadGroupDoc(card.docType, `${group.group_code}_${card.docType}_a4.pdf`, { format: "a4" })
                          }
                          disabled={isDownloadingA4}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold flex items-center gap-1 disabled:opacity-50"
                        >
                          <Download size={13} /> {isDownloadingA4 ? "..." : "A4 PDF"}
                        </button>
                        {card.supportsA5 && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadGroupDoc(card.docType, `${group.group_code}_${card.docType}_a5.pdf`, { format: "a5" })
                            }
                            disabled={isDownloadingA5}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold disabled:opacity-50"
                          >
                            {isDownloadingA5 ? "..." : "A5"}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Restricted Internal ID Copy Sheet */}
            <div className="p-3.5 rounded-xl border border-amber-300 bg-amber-50/70 space-y-2.5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <div className="font-bold text-amber-900 flex items-center gap-1.5">
                    <ShieldAlert size={15} /> Internal ID Copy Sheet (Restricted — Never Emailed)
                  </div>
                  <p className="text-amber-800 text-[11px] mt-0.5">
                    Confidential guest register copy. Every print is recorded in the audit log.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewFormat("a4");
                      setPreviewDoc({
                        type: "id_copy_sheet",
                        title: `Internal ID Copy Sheet (Masked) — ${group.group_code}`
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg border border-amber-500 bg-white text-amber-900 font-bold flex items-center gap-1"
                  >
                    <Eye size={13} /> Preview Masked
                  </button>
                  <button
                    type="button"
                    onClick={() => printGroupDoc("id_copy_sheet", { format: "a4" })}
                    className="px-3 py-1.5 rounded-lg border border-amber-500 bg-white text-amber-900 font-bold flex items-center gap-1"
                  >
                    <Printer size={13} /> Print Masked
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadGroupDoc("id_copy_sheet", `${group.group_code}_id_copy_sheet.pdf`, { format: "a4" })
                    }
                    className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-bold flex items-center gap-1"
                  >
                    <Download size={13} /> Download Masked
                  </button>
                </div>
              </div>

              {["owner", "manager"].includes(String(user?.role || "").toLowerCase()) && (
                <div className="pt-2 border-t border-amber-200 flex flex-col sm:flex-row sm:items-center gap-2">
                  <input
                    type="text"
                    value={unmaskReason}
                    onChange={e => setUnmaskReason(e.target.value)}
                    placeholder="Mandatory audit reason for unmasked ID sheet (e.g. Police verification)..."
                    className="flex-1 p-1.5 border border-amber-300 rounded bg-white text-xs"
                  />
                  <button
                    type="button"
                    disabled={!unmaskReason.trim()}
                    onClick={() => {
                      setPreviewFormat("a4");
                      setPreviewDoc({
                        type: "id_copy_sheet",
                        title: `Internal ID Copy Sheet (UNMASKED) — ${group.group_code}`,
                        unmask: true,
                        reason: unmaskReason.trim()
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-red-700 text-white font-bold disabled:opacity-40 shrink-0"
                  >
                    Preview Unmasked (Owner/Manager)
                  </button>
                </div>
              )}
            </div>

            {/* Member Uploaded ID Documents Summary */}
            <div className="p-3.5 rounded-xl border border-[#e1d8c6] bg-white space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-[#14307a] flex items-center gap-1.5">
                    <Users size={15} /> Guest ID & Vault Documents ({membersData.members.length} Members)
                  </h4>
                  <p className="text-[11px] text-[#6b7468]">
                    Verified IDs: {membersData.progress?.verified || 0} / {membersData.members.length} · Checked-in:{" "}
                    {membersData.progress?.checkedIn || 0}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab("members")}
                  className="px-3 py-1.5 rounded-lg border border-[#14307a] text-[#14307a] font-bold hover:bg-blue-50"
                >
                  Manage in Members Tab
                </button>
              </div>
              {membersData.members.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b bg-slate-50 text-[#475569]">
                        <th className="p-2">Guest</th>
                        <th className="p-2">Room</th>
                        <th className="p-2">ID Type & Masked No</th>
                        <th className="p-2">Status</th>
                        <th className="p-2 text-right">Uploaded Docs</th>
                      </tr>
                    </thead>
                    <tbody>
                      {membersData.members.map((m: any) => (
                        <tr key={m.id} className="border-b last:border-0">
                          <td className="p-2 font-semibold">{m.full_name}</td>
                          <td className="p-2">{m.room_number || "Unassigned"}</td>
                          <td className="p-2">
                            {m.id_type ? `${m.id_type}: ${m.id_number_masked || "Pending"}` : "Not provided"}
                          </td>
                          <td className="p-2">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                m.id_status === "verified"
                                  ? "bg-emerald-100 text-emerald-800"
                                  : "bg-amber-100 text-amber-800"
                              }`}
                            >
                              {m.id_status || "pending"}
                            </span>
                          </td>
                          <td className="p-2 text-right font-bold">{m.documents_count || 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {tab === "history" && (
          <div className="space-y-2">
            {statusHistory.map((h: any) => (
              <div key={h.id} className="p-2 border-l-4 border-[#14307a] bg-slate-50 rounded">
                <div className="font-bold">{h.to_status} <span className="font-normal text-[#6b7468]">({new Date(h.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })})</span></div>
                <div>{h.reason}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Group Check-Out & Issue Invoice Modal */}
      {checkoutModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCheckoutSubmit}
            className="bg-white rounded-2xl shadow-2xl border border-[#e1d8c6] max-w-lg w-full overflow-hidden"
          >
            <div className="px-5 py-3.5 bg-[#14307a] text-white flex items-center justify-between">
              <div className="font-bold text-sm flex items-center gap-2">
                <Receipt size={16} /> {checkoutGstRateMode === "0" ? "Check-Out Group & Issue Invoice" : "Check-Out Group & Issue GST Invoice"}
              </div>
              <button
                type="button"
                onClick={() => setCheckoutModalOpen(false)}
                className="p-1 rounded hover:bg-white/15"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-[#f3ece0]/60 border border-[#e1d8c6] space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[#475569]">Rooms & Stay Revenue</span>
                  <span className="font-semibold">{fmtRs(pricing.roomRevenuePaise)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#475569]">Food, Dining & Services</span>
                  <span className="font-semibold">{fmtRs(pricing.extrasRevenuePaise)}</span>
                </div>
                {pricing.discountPaise > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Group Discount</span>
                    <span>-{fmtRs(pricing.discountPaise)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[#475569]">
                    GST ({(checkoutPreviewPricing || pricing).isInterState ? "IGST" : "CGST + SGST"})
                  </span>
                  <span className="font-semibold">
                    {fmtRs(((checkoutPreviewPricing || pricing).cgstPaise || 0) + ((checkoutPreviewPricing || pricing).sgstPaise || 0) + ((checkoutPreviewPricing || pricing).igstPaise || 0))}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#475569]">Less Advance Paid</span>
                  <span className="font-semibold">-{fmtRs((checkoutPreviewPricing || pricing).advancePaidPaise)}</span>
                </div>
                <div className="pt-1.5 border-t border-[#d4c8b2] flex justify-between text-sm font-bold text-[#14307a]">
                  <span>Balance Due at Check-Out</span>
                  <span>{fmtRs((checkoutPreviewPricing || pricing).balanceDuePaise)}</span>
                </div>
              </div>

              <GstToggleControl
                value={checkoutGstRateMode}
                onChange={(val) => refreshCheckoutPreview(val)}
                label="Final Invoice GST Option (With GST / Without GST)"
                compact
              />

              <div className="space-y-3">
                <div className="space-y-1">
                  <span className="font-bold text-slate-700 block">Payment Mode</span>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {["UPI", "Cash", "Card", "Split", "Bank Transfer", "Cheque"].map((pm) => {
                      const active = checkoutPayMode.toLowerCase() === pm.toLowerCase();
                      return (
                        <button
                          key={pm}
                          type="button"
                          disabled={checkoutIsCredit}
                          onClick={() => {
                            const nextMode = pm === "Split" ? "split" : pm;
                            setCheckoutPayMode(nextMode);
                            if (pm === "Split") {
                              setTimeout(() => checkoutSplitRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 40);
                            }
                          }}
                          className={`py-1.5 px-2 rounded-lg font-bold border text-[11px] transition-colors cursor-pointer disabled:opacity-50 ${
                            active
                              ? pm === "Split"
                                ? "bg-emerald-700 text-white border-emerald-700"
                                : "bg-[#14307a] text-white border-[#14307a]"
                              : pm === "Split"
                              ? "bg-emerald-50/70 text-emerald-800 border-emerald-400 hover:bg-emerald-100"
                              : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"
                          }`}
                        >
                          {pm === "Split" ? "Split (Cash+UPI)" : pm}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!checkoutIsCredit && checkoutPayMode.toLowerCase() === "split" && (
                  <div ref={checkoutSplitRef}>
                    <SplitPaymentControl
                      balanceDuePaise={(checkoutPreviewPricing || pricing).balanceDuePaise}
                      value={checkoutSplitDraft}
                      onChange={setCheckoutSplitDraft}
                      disabled={checkoutSubmitting}
                      compact
                    />
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">Payment Reference (Optional)</span>
                  <input
                    type="text"
                    value={checkoutPayRef}
                    onChange={e => setCheckoutPayRef(e.target.value)}
                    disabled={checkoutIsCredit}
                    placeholder="UTR / Txn / Card Last 4"
                    className="w-full p-2 border rounded-lg bg-white disabled:bg-slate-100"
                  />
                </label>
              </div>

              {["owner", "manager"].includes(String(user?.role || "").toLowerCase()) && (
                <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 space-y-2">
                  <label className="flex items-center gap-2 font-bold text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checkoutIsCredit}
                      onChange={e => setCheckoutIsCredit(e.target.checked)}
                    />
                    Issue as UNPAID Company Credit Invoice (Owner/Manager only)
                  </label>
                  {checkoutIsCredit && (
                    <label className="block space-y-1">
                      <span className="font-semibold text-amber-900">Credit Due Date</span>
                      <input
                        type="date"
                        value={checkoutDueDate}
                        onChange={e => setCheckoutDueDate(e.target.value)}
                        className="w-full p-1.5 border rounded bg-white"
                      />
                    </label>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setCheckoutModalOpen(false)}
                className="px-4 py-2 rounded-lg border font-bold hover:bg-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  checkoutSubmitting ||
                  (!checkoutIsCredit &&
                    checkoutPayMode.toLowerCase() === "split" &&
                    !isSplitDraftMatchingDue(
                      checkoutSplitDraft,
                      (checkoutPreviewPricing || pricing).balanceDuePaise
                    ))
                }
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold disabled:opacity-50"
              >
                {checkoutSubmitting ? "Issuing Invoice..." : "Confirm Check-Out & Open Invoice"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Document & Invoice Preview Modal */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[94vh] flex flex-col overflow-hidden">
            {/* Toolbar */}
            <div className="bg-slate-900 text-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-bold flex items-center gap-2">
                <FileText size={15} /> {previewDoc.title}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Format Selector */}
                <div className="flex items-center bg-slate-800 rounded-lg p-0.5 border border-slate-700">
                  {(["a4", "a5", "80mm"] as const)
                    .filter(fmt => (previewDoc.type === "gst_invoice" ? true : fmt !== "80mm"))
                    .map(fmt => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setPreviewFormat(fmt)}
                        className={`px-2.5 py-1 rounded uppercase font-bold ${
                          previewFormat === fmt ? "bg-[#14307a] text-white" : "text-slate-300 hover:text-white"
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                </div>

                {previewDoc.type === "gst_invoice" && (
                  <>
                    <select
                      value={invoiceMode}
                      onChange={e => setInvoiceMode(e.target.value as any)}
                      className="px-2 py-1 rounded bg-slate-800 border border-slate-700 text-white font-semibold"
                    >
                      <option value="detailed">Detailed</option>
                      <option value="compact">Compact</option>
                    </select>
                    <label className="flex items-center gap-1 cursor-pointer text-slate-200">
                      <input
                        type="checkbox"
                        checked={includeRoomingAnnexure}
                        onChange={e => setIncludeRoomingAnnexure(e.target.checked)}
                      />
                      Rooming
                    </label>
                    <label className="flex items-center gap-1 cursor-pointer text-slate-200">
                      <input
                        type="checkbox"
                        checked={includeStatementAnnexure}
                        onChange={e => setIncludeStatementAnnexure(e.target.checked)}
                      />
                      Statement
                    </label>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    try {
                      if (previewIframeRef.current?.contentWindow) {
                        previewIframeRef.current.contentWindow.focus();
                        previewIframeRef.current.contentWindow.print();
                        return;
                      }
                    } catch {
                      // fallback below
                    }
                    if (previewBlobUrl) {
                      window.open(previewBlobUrl, "_blank", "noopener,noreferrer");
                    }
                  }}
                  disabled={!previewBlobUrl || previewLoading}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center gap-1 disabled:opacity-40"
                >
                  <Printer size={13} /> Print
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadGroupDoc(
                      previewDoc.type,
                      `${(previewDoc.invoiceNumber || group.group_code).replace(/[^a-zA-Z0-9-_]/g, "_")}_${previewDoc.type}_${previewFormat}.pdf`,
                      {
                        format: previewFormat,
                        invoiceId: previewDoc.invoiceId,
                        unmask: previewDoc.unmask,
                        reason: previewDoc.reason
                      }
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1"
                >
                  <Download size={13} /> Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Preview Body */}
            <div className="flex-1 bg-slate-200 p-3 overflow-auto flex items-center justify-center min-h-[520px]">
              {previewLoading && <div className="text-xs font-semibold text-slate-700">Generating PDF preview...</div>}
              {!previewLoading && previewError && (
                <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
                  {previewError}
                </div>
              )}
              {!previewLoading && !previewError && previewBlobUrl && (
                <iframe
                  ref={previewIframeRef}
                  title="Group Document Preview"
                  src={previewBlobUrl}
                  className="w-full h-[76vh] bg-white rounded-lg shadow border border-slate-300"
                />
              )}
            </div>
          </div>
        </div>
      )}
      {/* Cancel Group Booking Modal */}
      <CancelGroupBookingModal
        group={cancelModalGroup}
        onClose={() => setCancelModalGroup(null)}
        onCancelled={async (_data, cancelledReason) => {
          setMsg(`Group booking cancelled (${cancelledReason}). Rooms released back to inventory.`);
          await loadDetail();
        }}
      />

      {/* Delete Group Booking Modal */}
      <DeleteBookingConfirmModal
        target={deleteTargetGroup}
        onClose={() => setDeleteTargetGroup(null)}
        onDeleted={() => {
          navigate("/reservations");
        }}
      />

      {/* Exclude / Restore from Report Modal */}
      <ExcludeFromReportModal
        target={excludeReportTarget}
        onClose={() => setExcludeReportTarget(null)}
        onCompleted={async (data) => {
          setMsg(data.message || "Updated report inclusion status.");
          await loadDetail();
        }}
      />
    </div>
  );
};
