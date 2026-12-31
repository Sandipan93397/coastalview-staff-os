import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import { CameraScanner, ScanResult } from "../components/ui/CameraScanner";
import { Under18Modal } from "../components/ui/Under18Modal";
import { BillPreviewModal } from "../components/ui/BillPreviewModal";
import { RoomPickerModal } from "../components/ui/RoomPickerModal";
import { GstToggleControl } from "../components/ui/GstToggleControl";
import {
  SplitPaymentControl,
  SplitPaymentDraft,
  EMPTY_SPLIT_DRAFT,
  parseSplitDraftPaise
} from "../components/ui/SplitPaymentControl";
import {
  RoomDTO,
  CheckinRoomAllocation,
  SplitPaymentBreakdown,
  formatPaiseToINR,
  calculateAgeFromDob,
  GstRateMode,
  resolveAccommodationGstRateFromTariff,
  parseGstOverridePercent
} from "@coastal-view/shared";
import {
  Search,
  Plus,
  Calendar,
  Trash2,
  CheckCircle,
  Camera,
  AlertTriangle,
  Lock,
  Users,
  Receipt
} from "lucide-react";

export const CheckInPage: React.FC<{ stayType?: "overnight" | "hourly" }> = ({ stayType = "overnight" }) => {
  const isHourly = stayType === "hourly";
  const navigate = useNavigate();
  const location = useLocation();

  const [hourlySettings, setHourlySettings] = useState<any>({
    enabled: true,
    quickDurationsHours: [3, 6, 9, 12],
    minHours: 1,
    maxHours: 12,
    allowMinutes: false,
    suggestedPrices: [
      { hours: 3, pricePaise: 80000 },
      { hours: 6, pricePaise: 140000 },
      { hours: 9, pricePaise: 190000 },
      { hours: 12, pricePaise: 240000 }
    ],
    minPricePaise: 40000,
    maxPricePaise: 1000000,
    freeStayRequiresManager: true
  });

  const getNowIstHHMM = () => {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(new Date());
  };
  const addHoursToHHMM = (hhmm: string, hrs: number) => {
    const [h, m] = hhmm.split(":").map(Number);
    const totalMins = ((h || 0) * 60 + (m || 0) + Math.round(hrs * 60)) % (24 * 60);
    const nh = Math.floor(totalMins / 60);
    const nm = totalMins % 60;
    return `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
  };

  const [hourlyDurationHours, setHourlyDurationHours] = useState<number>(3);
  const [hourlyStartClock, setHourlyStartClock] = useState<string>(() => getNowIstHHMM());
  const [hourlyEndClock, setHourlyEndClock] = useState<string>(() => addHoursToHHMM(getNowIstHHMM(), 3));
  const [hourlyPriceEntryMode, setHourlyPriceEntryMode] = useState<"total" | "per_hour">("total");
  const [hourlyManualRupees, setHourlyManualRupees] = useState<number>(800);
  const [hourlyPerHourRupees, setHourlyPerHourRupees] = useState<number>(267);
  const [hourlyDiscount, setHourlyDiscount] = useState<number>(0);
  const [hourlyDiscountType, setHourlyDiscountType] = useState<"%" | "₹">("₹");
  const [hourlyGstInclusive, setHourlyGstInclusive] = useState<boolean>(false);
  const [hourlyGstRateMode, setHourlyGstRateMode] = useState<GstRateMode>("auto");
  const [hourlyPriceReason, setHourlyPriceReason] = useState<string>("");

  useEffect(() => {
    if (!isHourly) return;
    fetch("/api/v1/settings/hourly-stay")
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (data?.settings) setHourlySettings(data.settings);
      })
      .catch(() => {});
  }, [isHourly]);

  const [allocations, setAllocations] = useState<CheckinRoomAllocation[]>([]);
  const [highlightedRoomId, setHighlightedRoomId] = useState<string | null>(null);
  const [sameDatesForAllRooms, setSameDatesForAllRooms] = useState(true);
  const [standardCheckOutTime, setStandardCheckOutTime] = useState("09:30");
  const [standardCheckInTime, setStandardCheckInTime] = useState("12:00");
  const [maxStayNights, setMaxStayNights] = useState(30);
  const [minStayNights, setMinStayNights] = useState(1);
  const [conflictModalData, setConflictModalData] = useState<{
    roomId: string;
    roomNumber: string;
    conflicts: any[];
    maxAvailableCheckOutDate?: string;
    managerOverrideReason?: string;
  } | null>(null);
  const [lateCheckOutModalOpen, setLateCheckOutModalOpen] = useState(false);
  const [selectedRoomForLateCheckout, setSelectedRoomForLateCheckout] = useState<string | null>(null);
  const [lateCheckOutTimeInput, setLateCheckOutTimeInput] = useState("14:00");
  const [lateCheckOutReasonInput, setLateCheckOutReasonInput] = useState("");
  const [lateCheckOutFeeInput, setLateCheckOutFeeInput] = useState<number>(0);
  void minStayNights; void setMinStayNights; void conflictModalData; void lateCheckOutModalOpen; void selectedRoomForLateCheckout; void lateCheckOutTimeInput; void lateCheckOutReasonInput; void lateCheckOutFeeInput;


  // Status and Field Validation State (Mutually Exclusive Single Status)
  const [statusBanner, setStatusBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Lead Guest Quick Sync State (bound to first allocation & first guest)
  const [leadName, setLeadName] = useState("");
  const [leadMobile, setLeadMobile] = useState("");
  const [leadEmail, setLeadEmail] = useState("");
  const [adultsCount, setAdultsCount] = useState<number>(1);
  const [childrenCount, setChildrenCount] = useState<number>(0);
  const [guestSearchQuery, setGuestSearchQuery] = useState("");

  // Rate Plan and Override State
  const [rateOverrideModalOpen, setRateOverrideModalOpen] = useState(false);
  const [rateOverrideTargetRoomId, setRateOverrideTargetRoomId] = useState<string>("");
  const [rateOverrideNewRupees, setRateOverrideNewRupees] = useState<number>(0);
  const [rateOverrideReason, setRateOverrideReason] = useState<string>("");

  // Payment & Settlement State
  const [advancePaid, setAdvancePaid] = useState<number>(0);
  const [paymentMode, setPaymentMode] = useState<"Cash" | "UPI" | "Card" | "Split">("Cash");
  const [splitDraft, setSplitDraft] = useState<SplitPaymentDraft>(EMPTY_SPLIT_DRAFT);
  const [settledSplitPayment, setSettledSplitPayment] = useState<SplitPaymentBreakdown | undefined>(undefined);
  const [settledAdvanceForPreview, setSettledAdvanceForPreview] = useState<number>(0);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Modals & Scanner
  const [scannerOpen, setScannerOpen] = useState(false);
  const [activeScanTarget, setActiveScanTarget] = useState<{ roomIndex: number; guestIndex: number } | null>(null);
  const [pickerModalOpen, setPickerModalOpen] = useState(false);

  // Minor / Under 18 Modal
  const [under18ModalOpen, setUnder18ModalOpen] = useState(false);
  const [under18Target, setUnder18Target] = useState<{
    roomIndex: number;
    guestIndex: number;
    guestName: string;
    dob: string;
    age: number;
  } | null>(null);
  const [minorManagerOverrideData, setMinorManagerOverrideData] = useState<{ reason: string; guardianContact: string } | null>(null);

  // Name Mismatch Guard Modal
  const [nameMismatchModalOpen, setNameMismatchModalOpen] = useState(false);
  const [nameMismatchData, setNameMismatchData] = useState<{
    roomIndex: number;
    guestIndex: number;
    typedName: string;
    scannedName: string;
  } | null>(null);

  // Bill / GRC Preview Modal
  const [billPreviewOpen, setBillPreviewOpen] = useState(false);
  const [previewDocType, setPreviewDocType] = useState<"bill" | "grc">("bill");
  const [assignedReservationId, setAssignedReservationId] = useState<string | null>(null);

  // Reservation details if loaded from reservations
  const [reservationRoomTypeId, setReservationRoomTypeId] = useState<string | undefined>(undefined);
  const [reservationRoomTypeName, setReservationRoomTypeName] = useState<string | undefined>(undefined);
  const [isReservationAssignment, setIsReservationAssignment] = useState(false);

  // DOM Refs for Auto-Scroll and Focus on error
  const leadNameRef = useRef<HTMLInputElement | null>(null);
  const leadMobileRef = useRef<HTMLInputElement | null>(null);
  const leadEmailRef = useRef<HTMLInputElement | null>(null);
  const firstRoomRowRef = useRef<HTMLTableRowElement | null>(null);

  const today = new Date(Date.now() + 330 * 60 * 1000).toISOString().split("T")[0];
  const tomorrow = new Date(Date.now() + 330 * 60 * 1000 + 86400000).toISOString().split("T")[0];

  // 1. IDEMPOTENT ROOM ADDITION: Prevents duplicate rooms, only highlights if already present
  const addRoomToAllocation = (
    room: RoomDTO,
    leadGuestData?: {
      name?: string;
      mobile?: string;
      inDate?: string;
      outDate?: string;
      checkInTime?: string;
      checkOutTime?: string;
      ratePerNightPaise?: number;
      gstPercent?: number;
      gstRateMode?: GstRateMode;
    }
  ) => {
    setAllocations(prev => {
      const alreadyPresent = prev.some(a => a.roomId === room.id);
      if (alreadyPresent) {
        setHighlightedRoomId(room.id);
        setStatusBanner({
          type: "success",
          text: `Room ${room.roomNumber} is already allocated. Row highlighted.`
        });
        setTimeout(() => setHighlightedRoomId(null), 3000);
        return prev;
      }

      const initialLeadName = leadGuestData?.name || leadName || "";
      const initialLeadMobile = leadGuestData?.mobile || leadMobile || "";
      const effectiveRatePaise =
        leadGuestData?.ratePerNightPaise !== undefined && leadGuestData.ratePerNightPaise > 0
          ? leadGuestData.ratePerNightPaise
          : room.baseRatePaise;

      const resolvedGstMode: GstRateMode =
        leadGuestData?.gstRateMode ||
        (leadGuestData?.gstPercent === 0 ? "0" : "auto");

      const newAlloc: CheckinRoomAllocation = {
        roomId: room.id,
        roomNumber: room.roomNumber,
        rentPerNightPaise: effectiveRatePaise,
        discount: 0,
        discountType: "%",
        gstInclusive: true,
        gstPercent:
          leadGuestData?.gstPercent !== undefined
            ? leadGuestData.gstPercent
            : resolveAccommodationGstRateFromTariff(effectiveRatePaise, resolvedGstMode),
        gstRateMode: resolvedGstMode,
        gstOverridePercent: parseGstOverridePercent(resolvedGstMode),
        checkInDate: leadGuestData?.inDate || today,
        checkOutDate: leadGuestData?.outDate || tomorrow,
        ...(leadGuestData?.checkInTime ? { checkInTime: leadGuestData.checkInTime } : {}),
        ...(leadGuestData?.checkOutTime ? { checkOutTime: leadGuestData.checkOutTime } : {}),
        bedChargePaise: 0,
        bedChargeMode: "fixed",
        otherChargePaise: 0,
        otherChargeMode: "fixed",
        guests: [
          {
            role: "Lead",
            name: initialLeadName,
            mobile: initialLeadMobile,
            dob: "",
            age: "",
            sex: "Male",
            nationality: "Indian"
          }
        ]
      };

      setHighlightedRoomId(room.id);
      setTimeout(() => setHighlightedRoomId(null), 2500);

      setStatusBanner({
        type: "success",
        text: `Room ${room.roomNumber} (${room.roomTypeName}) allocated to check-in.`
      });

      return [...prev, newAlloc];
    });
  };


  const handleStayDateChange = async (
    index: number,
    field: "checkInDate" | "checkInTime" | "checkOutDate" | "checkOutTime" | "nights",
    value: any
  ) => {
    setAllocations(prev => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      const targetAlloc = { ...next[index] };

      if (field === "checkInDate") {
        targetAlloc.checkInDate = value;
        const currentNights = targetAlloc.nights || 1;
        const inD = new Date(value);
        inD.setDate(inD.getDate() + currentNights);
        targetAlloc.checkOutDate = inD.toISOString().split("T")[0];
      } else if (field === "checkInTime") {
        targetAlloc.checkInTime = value;
      } else if (field === "checkOutDate") {
        targetAlloc.checkOutDate = value;
        const inMs = new Date(targetAlloc.checkInDate).getTime();
        const outMs = new Date(value).getTime();
        const calculatedNights = Math.max(1, Math.round((outMs - inMs) / 86400000));
        targetAlloc.nights = calculatedNights;
      } else if (field === "nights") {
        const numNights = Math.max(1, Number(value) || 1);
        targetAlloc.nights = numNights;
        const inD = new Date(targetAlloc.checkInDate);
        inD.setDate(inD.getDate() + numNights);
        targetAlloc.checkOutDate = inD.toISOString().split("T")[0];
      }

      if (sameDatesForAllRooms) {
        return next.map(a => ({
          ...a,
          checkInDate: targetAlloc.checkInDate,
          checkInTime: targetAlloc.checkInTime,
          checkOutDate: targetAlloc.checkOutDate,
          checkOutTime: targetAlloc.checkOutTime,
          nights: targetAlloc.nights,
          lateCheckOutReason: targetAlloc.lateCheckOutReason,
          lateCheckOutFeePaise: targetAlloc.lateCheckOutFeePaise
        }));
      } else {
        next[index] = targetAlloc;
        return next;
      }
    });

    const allocToCheck = allocations[index];
    if (allocToCheck) {
      const roomId = allocToCheck.roomId;
      const inD = field === "checkInDate" ? value : allocToCheck.checkInDate;
      let outD = allocToCheck.checkOutDate;
      if (field === "checkOutDate") outD = value;
      else if (field === "nights") {
        const d = new Date(inD);
        d.setDate(d.getDate() + Math.max(1, Number(value) || 1));
        outD = d.toISOString().split("T")[0];
      }
      checkRoomAvailability(roomId, allocToCheck.roomNumber, inD, outD);
    }
  };

  const handleAddNightsQuick = (index: number, daysToAdd: number) => {
    const current = allocations[index]?.nights || 1;
    handleStayDateChange(index, "nights", current + daysToAdd);
  };

  const checkRoomAvailability = async (roomId: string, roomNumber: string, inDate: string, outDate: string) => {
    try {
      const qs = new URLSearchParams({
        roomId,
        checkInDate: inDate,
        checkOutDate: outDate
      });
      if (assignedReservationId) {
        qs.set("excludeReservationId", assignedReservationId);
      }
      const res = await fetch(`/api/v1/checkin/check-availability?${qs.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (!data.available) {
          setConflictModalData({
            roomId,
            roomNumber,
            conflicts: data.conflicts || [],
            maxAvailableCheckOutDate: data.maxAvailableCheckOutDate
          });
        }
      }
    } catch (err) {
      console.error("Availability check failed", err);
    }
  };

  // Initial Load & Navigation state handling
  const initializedRef = useRef(false);
  useEffect(() => {
    const init = async () => {
      try {
        const res = await fetch("/api/v1/rooms");
        if (res.ok) {
          const data = await res.json();
          const allRooms: RoomDTO[] = data.rooms || [];
          // Fetch settings for checkout time & policies
          fetch("/api/v1/settings/public").then(r => r.json()).then(sData => {
            if (sData.settings?.standard_checkout_time) setStandardCheckOutTime(sData.settings.standard_checkout_time);
            if (sData.settings?.standard_checkin_time) setStandardCheckInTime(sData.settings.standard_checkin_time);
            if (sData.settings?.maximum_stay_nights) setMaxStayNights(Number(sData.settings.maximum_stay_nights));
          }).catch(console.error);


          if (initializedRef.current) return;
          initializedRef.current = true;

          const navState = location.state as any;
          if (navState?.preSelectedRoomId) {
            // Entry Point 1: Pre-selected Room from Dashboard Floor Plan
            const preRoom = allRooms.find(r => r.id === navState.preSelectedRoomId);
            if (preRoom && preRoom.status === "available") {
              addRoomToAllocation(preRoom);
            }
          } else if (navState?.onlineBooking || navState?.reservation) {
            // Entry Point 3: From Online Bookings or Reservations List
            const ob = navState.onlineBooking;
            const r = navState.reservation || {};
            const assignedRoomId = ob?.assignedRoomId || r.assignedRoomId;
            const guestName = ob?.guestName || r.guestName;
            const mobile = ob?.guestMobile || r.mobile;
            const email = ob?.guestEmail || r.email || "";
            const inDate = ob?.checkInDate || r.checkInDate;
            const outDate = ob?.checkOutDate || r.checkOutDate;
            const advancePaise = ob?.advancePaidPaise || r.advancePaise || 0;
            const resId = ob?.assignedReservationId || r.id;
            if (resId) setAssignedReservationId(resId);

            if (r.roomTypeId || ob?.requestedRoomTypeId) setReservationRoomTypeId(r.roomTypeId || ob?.requestedRoomTypeId);
            if (r.roomTypeName || ob?.requestedRoomTypeName) setReservationRoomTypeName(r.roomTypeName || ob?.requestedRoomTypeName);
            setIsReservationAssignment(true);

            if (guestName) setLeadName(guestName);
            if (mobile) setLeadMobile(mobile);
            if (email) setLeadEmail(email);
            if (advancePaise) setAdvancePaid(advancePaise);
            if (r.adultsCount !== undefined) setAdultsCount(Math.max(1, Number(r.adultsCount) || 1));
            if (r.childrenCount !== undefined) setChildrenCount(Math.max(0, Number(r.childrenCount) || 0));

            if (assignedRoomId) {
              const assigned = allRooms.find(rm => rm.id === assignedRoomId);
              if (assigned) {
                addRoomToAllocation(assigned, {
                  name: guestName,
                  mobile: mobile,
                  inDate: inDate,
                  outDate: outDate,
                  checkInTime: r.checkInTime,
                  checkOutTime: r.checkOutTime,
                  ratePerNightPaise: r.ratePerNightPaise ?? ob?.quotedBaseRatePaise,
                  gstPercent: r.gstRatePercent ?? ob?.quotedGstPercent,
                  gstRateMode: r.gstRateMode || (r.gstRatePercent === 0 ? "0" : "auto")
                });

                if (ob?.guests && ob.guests.length > 0) {
                  setAllocations(prev => {
                    if (prev.length === 0) return prev;
                    const next = [...prev];
                    next[0].guests = ob.guests.map((g: any) => ({
                      role: g.role,
                      name: g.name,
                      mobile: g.role === "Lead" ? mobile : "",
                      dob: g.dateOfBirth || "",
                      age: g.age ? String(g.age) : "",
                      sex: g.gender || "Male",
                      nationality: g.nationality || "Indian",
                      idType: g.idDocument?.idType || "Voter ID",
                      idNumber: g.idDocument?.idNumberMasked || "",
                      idNumberMasked: g.idDocument?.idNumberMasked,
                      isVerified: g.idStatus === "verified"
                    }));
                    return next;
                  });
                }
                return;
              }
            }
            setPickerModalOpen(true);
          } else if (allocations.length === 0) {
            // Entry Point 2: From Guest Check-in Tile -> prompt room picker
            setPickerModalOpen(true);
          }
        }
      } catch (err) {
        setStatusBanner({ type: "error", text: "Unable to load room inventory from server." });
      }
    };

    init();
  }, [location.state]);

  // Synchronize lead guest fields across first room allocation
  const handleLeadNameChange = (val: string) => {
    setLeadName(val);
    if (fieldErrors.leadName) {
      setFieldErrors(prev => {
        const next = { ...prev };
        delete next.leadName;
        return next;
      });
    }
    setAllocations(prev => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      if (next[0].guests.length > 0) {
        next[0].guests[0] = { ...next[0].guests[0], name: val };
      }
      return next;
    });
  };

  const handleLeadMobileChange = (val: string) => {
    setLeadMobile(val);
    if (fieldErrors.leadMobile) {
      setFieldErrors(prev => {
        const next = { ...prev };
        delete next.leadMobile;
        return next;
      });
    }
    setAllocations(prev => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      if (next[0].guests.length > 0) {
        next[0].guests[0] = { ...next[0].guests[0], mobile: val };
      }
      return next;
    });
  };

  // Synchronize Adult/Child count with guest table rows
  const syncGuestRowsWithCounts = (newAdults: number, newChildren: number) => {
    setAdultsCount(newAdults);
    setChildrenCount(newChildren);
    const targetTotal = Math.max(1, newAdults + newChildren);

    setAllocations(prev => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      const primaryRoom = { ...next[0] };
      const currentGuests = [...primaryRoom.guests];

      // Maintain first guest as Lead
      if (currentGuests.length === 0) {
        currentGuests.push({
          role: "Lead",
          name: leadName,
          mobile: leadMobile,
          dob: "",
          age: "",
          sex: "Male",
          nationality: "Indian"
        });
      }

      // Adjust total occupants
      if (currentGuests.length < targetTotal) {
        for (let i = currentGuests.length; i < targetTotal; i++) {
          const isChildRow = i >= newAdults;
          currentGuests.push({
            role: isChildRow ? "Child" : "Adult",
            name: "",
            mobile: isChildRow ? "" : leadMobile,
            dob: "",
            age: "",
            sex: "Male",
            nationality: "Indian",
            linkedAdultGuestName: isChildRow ? (leadName || "Lead Adult") : undefined
          });
        }
      } else if (currentGuests.length > targetTotal) {
        currentGuests.splice(targetTotal);
      }

      primaryRoom.guests = currentGuests;
      next[0] = primaryRoom;
      return next;
    });
  };

  // Search returning guest by Mobile, Name or ID (Get Data)
  const handleGetData = async () => {
    if (!guestSearchQuery.trim()) return;
    setStatusBanner(null);
    try {
      const res = await fetch(`/api/v1/checkin/search-guest?q=${encodeURIComponent(guestSearchQuery.trim())}`);
      if (res.ok) {
        const data = await res.json();
        if (data.guests && data.guests.length > 0) {
          const ret = data.guests[0];
          setLeadName(ret.fullName);
          setLeadMobile(ret.mobile);

          setAllocations(prev => {
            if (prev.length === 0) return prev;
            const next = [...prev];
            next[0].guests[0] = {
              ...next[0].guests[0],
              name: ret.fullName,
              mobile: ret.mobile,
              dob: ret.dob || "",
              age: ret.age || "",
              sex: ret.gender || "Male",
              nationality: ret.nationality || "Indian",
              idType: ret.idType,
              idNumber: ret.idNumberMasked
            };
            return next;
          });

          setStatusBanner({
            type: "success",
            text: `Returning guest recognized: ${ret.fullName} (${ret.visitsCount} previous stays). Auto-filled!`
          });
        } else {
          setStatusBanner({
            type: "error",
            text: "No returning guest found with this mobile, name, or ID."
          });
        }
      }
    } catch {
      setStatusBanner({ type: "error", text: "Failed to query guest records." });
    }
  };

  // Camera Scan and OCR handler with auto-crop integration
  const handleScanCapture = async (scan: ScanResult) => {
    setScannerOpen(false);
    if (!activeScanTarget) return;

    const { roomIndex, guestIndex } = activeScanTarget;
    const targetRoom = allocations[roomIndex];
    if (!targetRoom) return;

    try {
      const res = await fetch("/api/v1/checkin/scan-id", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageData: scan.imageData,
          croppedImageData: scan.croppedImageData,
          roomNumber: targetRoom.roomNumber,
          guestIndex
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setStatusBanner({
          type: "error",
          text: errData.error || "OCR document scan failed to process."
        });
        return;
      }

      if (res.ok) {
        const data = await res.json();
        const p = data.parsed;

        // Check for Name Mismatch with typed name
        const currentGuest = allocations[roomIndex].guests[guestIndex];
        const typed = currentGuest?.name?.trim() || "";
        if (typed && typed.toLowerCase() !== p.name.toLowerCase()) {
          setNameMismatchData({
            roomIndex,
            guestIndex,
            typedName: typed,
            scannedName: p.name
          });
          setNameMismatchModalOpen(true);
        }

        // Apply OCR data to target guest (immutable update so React always re-renders fields)
        let updatedLeadName: string | null = null;
        setAllocations(prev =>
          prev.map((room, rIdx) => {
            if (rIdx !== roomIndex) return room;
            return {
              ...room,
              guests: room.guests.map((guestItem, gIdx) => {
                if (gIdx !== guestIndex) return guestItem;
                const nextName = p.name && p.name !== "Unverified Guest" ? p.name : guestItem.name;
                if (roomIndex === 0 && guestIndex === 0 && nextName) {
                  updatedLeadName = nextName;
                }
                return {
                  ...guestItem,
                  name: nextName,
                  dob: p.dob || guestItem.dob,
                  age: p.age || guestItem.age,
                  sex: p.sex || guestItem.sex,
                  nationality: p.nationality || guestItem.nationality,
                  idType: p.idType || guestItem.idType,
                  idNumber: p.idNumber || p.idNumberMasked || guestItem.idNumber,
                  idPhotoUrl: scan.croppedImageData,
                  idPhotoCroppedUrl: scan.croppedImageData,
                  idPhotoOriginalUrl: scan.imageData,
                  fromIdFields: p.fromIdFields || [],
                  lowConfidenceFields: p.lowConfidenceFields || [],
                  address: p.address || guestItem.address
                };
              })
            };
          })
        );
        if (updatedLeadName) {
          setLeadName(updatedLeadName);
        }

        // Trigger Under-18 Alert if computed age < 18
        if (p.age !== undefined && p.age < 18) {
          setUnder18Target({
            roomIndex,
            guestIndex,
            guestName: p.name,
            dob: p.dob,
            age: p.age
          });
          setUnder18ModalOpen(true);
        }

        setStatusBanner({
          type: "success",
          text: `ID Scanned & Rectified: ${p.name} (${p.idNumberMasked}) attached.`
        });
      }
    } catch {
      setStatusBanner({ type: "error", text: "OCR document scan failed to process." });
    }
  };

  // Handle manual Date of Birth edit on any guest row
  const handleGuestDobChange = (roomIndex: number, guestIndex: number, val: string) => {
    setAllocations(prev => {
      const next = [...prev];
      const g = next[roomIndex].guests[guestIndex];
      g.dob = val;

      const checkInRef = next[roomIndex].checkInDate;
      const computedAge = calculateAgeFromDob(val, checkInRef);
      g.age = computedAge > 0 ? computedAge : "";

      if (computedAge > 0 && computedAge < 18) {
        setUnder18Target({
          roomIndex,
          guestIndex,
          guestName: g.name || `Guest #${guestIndex + 1}`,
          dob: val,
          age: computedAge
        });
        setUnder18ModalOpen(true);
      }
      return next;
    });
  };

  // Total room calculation
  const calculateRoomTotal = (alloc: CheckinRoomAllocation) => {
    if (isHourly) {
      const baseTariff = hourlyPriceEntryMode === "per_hour"
        ? Math.round(hourlyPerHourRupees * hourlyDurationHours * 100)
        : Math.round(hourlyManualRupees * 100);
      const discountPaise =
        hourlyDiscountType === "%"
          ? Math.round((baseTariff * hourlyDiscount) / 100)
          : Math.round(hourlyDiscount * 100);
      const netTariff = Math.max(0, baseTariff - discountPaise);
      const gstPercent = resolveAccommodationGstRateFromTariff(netTariff, hourlyGstRateMode);
      const gstPaise = hourlyGstInclusive
        ? Math.round((netTariff * gstPercent) / (100 + gstPercent))
        : Math.round((netTariff * gstPercent) / 100);
      const total = hourlyGstInclusive ? netTariff : netTariff + gstPaise;
      return { nights: 0, netTariff, extra: 0, gstPaise, total };
    }

    const inTime = new Date(alloc.checkInDate).getTime();
    const outTime = new Date(alloc.checkOutDate).getTime();
    const nights = Math.max(1, Math.round((outTime - inTime) / (1000 * 60 * 60 * 24)));

    const baseTariff = alloc.rentPerNightPaise * nights;
    const discountPaise =
      alloc.discountType === "%"
        ? Math.round((baseTariff * alloc.discount) / 100)
        : alloc.discount * 100;
    const netTariff = baseTariff - discountPaise;
    const extra =
      (alloc.bedChargeMode === "daily" ? nights : 1) * alloc.bedChargePaise +
      (alloc.otherChargeMode === "daily" ? nights : 1) * alloc.otherChargePaise;

    const gstPaise = alloc.gstInclusive
      ? Math.round((netTariff * alloc.gstPercent) / (100 + alloc.gstPercent))
      : Math.round((netTariff * alloc.gstPercent) / 100);

    const total = (alloc.gstInclusive ? netTariff : netTariff + gstPaise) + extra;

    return { nights, netTariff, extra, gstPaise, total };
  };

  const groupTotals = allocations.reduce(
    (acc, alloc) => {
      const c = calculateRoomTotal(alloc);
      acc.rent += c.netTariff;
      acc.extra += c.extra;
      acc.gst += c.gstPaise;
      acc.total += c.total;
      return acc;
    },
    { rent: 0, extra: 0, gst: 0, total: 0 }
  );

  const balanceDue = Math.max(0, groupTotals.total - advancePaid);

  // 4-Step Checklist sync flags
  const step1ScanOk =
    allocations.length > 0 &&
    allocations.every(a =>
      a.guests.some(g => {
        const isChildUnder12 =
          typeof g.age === "number" && g.age < 12 && g.role === "Child";
        return isChildUnder12 || Boolean(g.idNumber || g.idPhotoUrl || (g as any).idPhotoCroppedUrl);
      })
    );

  const step2VerifyOk =
    allocations.length > 0 &&
    Boolean(leadName.trim()) &&
    Boolean(leadMobile.trim()) &&
    allocations.every(a => a.guests.every(g => Boolean(g.name.trim())));

  const step3AdvanceOk = advancePaid > 0;

  // Rate Override Handler
  const handleOpenRateOverride = (roomId: string, currentRatePaise: number) => {
    setRateOverrideTargetRoomId(roomId);
    setRateOverrideNewRupees(currentRatePaise / 100);
    setRateOverrideReason("");
    setRateOverrideModalOpen(true);
  };

  const handleConfirmRateOverride = () => {
    if (!rateOverrideReason.trim()) {
      alert("A reason is mandatory for tariff overrides.");
      return;
    }
    const newPaise = Math.round(rateOverrideNewRupees * 100);
    setAllocations(prev =>
      prev.map(a =>
        a.roomId === rateOverrideTargetRoomId
          ? {
              ...a,
              rentPerNightPaise: newPaise,
              gstPercent: (a as any).gstRateMode && (a as any).gstRateMode !== "auto"
                ? resolveAccommodationGstRateFromTariff(newPaise, (a as any).gstRateMode)
                : resolveAccommodationGstRateFromTariff(newPaise)
            }
          : a
      )
    );
    setRateOverrideModalOpen(false);
    setStatusBanner({
      type: "success",
      text: `Room tariff modified to ₹${rateOverrideNewRupees.toLocaleString("en-IN")}/night. (Reason logged: "${rateOverrideReason}")`
    });
  };

  // Reassign Lead Guest role
  const handlePromoteToLead = (targetGuestIdx: number) => {
    if (allocations.length === 0) return;
    setAllocations(prev => {
      const next = [...prev];
      const guests = [...next[0].guests];
      const candidate = guests[targetGuestIdx];

      if (typeof candidate.age === "number" && candidate.age < 18) {
        setStatusBanner({
          type: "error",
          text: `Cannot set ${candidate.name || "guest"} as Lead Guest: minors cannot be the primary bill customer.`
        });
        return prev;
      }

      // Swap roles
      guests[0].role = "Adult";
      candidate.role = "Lead";
      // Move candidate to index 0
      const [promoted] = guests.splice(targetGuestIdx, 1);
      guests.unshift(promoted);

      setLeadName(promoted.name);
      setLeadMobile(promoted.mobile);

      next[0].guests = guests;
      return next;
    });

    setStatusBanner({
      type: "success",
      text: "Primary Lead Guest updated successfully."
    });
  };

  // Final Submission: Save Check-in (Bill Later) OR Check-in & Bill Now
  const handleFinalizeCheckin = async (mode: "save_later" | "bill_now") => {
    setStatusBanner(null);
    setFieldErrors({});

    // 1. Validation checks with inline field focus
    if (allocations.length === 0) {
      setStatusBanner({ type: "error", text: "Please select at least one available room." });
      setPickerModalOpen(true);
      return;
    }

    if (!leadName.trim()) {
      setFieldErrors({ leadName: "Guest full name is required." });
      leadNameRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      leadNameRef.current?.focus();
      return;
    }

    const cleanMobile = leadMobile.trim().replace(/\D/g, "");
    if (!cleanMobile || cleanMobile.length < 10) {
      setFieldErrors({ leadMobile: "Valid 10-digit mobile number is required." });
      leadMobileRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      leadMobileRef.current?.focus();
      return;
    }

    if (leadEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(leadEmail.trim())) {
      setFieldErrors({ leadEmail: "Please enter a valid email address." });
      leadEmailRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      leadEmailRef.current?.focus();
      return;
    }

    // Minor validation check
    for (const alloc of allocations) {
      const lead = alloc.guests.find(g => g.role === "Lead") || alloc.guests[0];
      const leadAge = lead.dob
        ? calculateAgeFromDob(lead.dob, alloc.checkInDate)
        : (lead.age ? Number(lead.age) : undefined);
      if (leadAge !== undefined && leadAge < 18) {
        setStatusBanner({
          type: "error",
          text: `Lead Guest '${lead.name}' is under 18. A minor can never be the bill customer or lead guest.`
        });
        return;
      }
    }

    setIsSubmitting(true);

    try {
      const todayIst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
      const startIso = new Date(`${todayIst}T${hourlyStartClock}:00+05:30`).toISOString();
      const endIso = new Date(new Date(startIso).getTime() + hourlyDurationHours * 3600 * 1000).toISOString();
      const manualAmountPaise = hourlyPriceEntryMode === "per_hour"
        ? Math.round(hourlyPerHourRupees * hourlyDurationHours * 100)
        : Math.round(hourlyManualRupees * 100);

      const hourlyDiscPaise =
        hourlyDiscountType === "%"
          ? Math.round((manualAmountPaise * hourlyDiscount) / 100)
          : Math.round(hourlyDiscount * 100);
      const hourlyNetTariff = Math.max(0, manualAmountPaise - hourlyDiscPaise);

      const finalAllocations = isHourly
        ? allocations.map(a => ({
            ...a,
            stayType: "hourly" as const,
            billingUnit: "hour" as const,
            hoursBooked: hourlyDurationHours,
            expectedCheckInAt: startIso,
            expectedCheckOutAt: endIso,
            checkInDate: todayIst,
            checkOutDate: endIso.split("T")[0],
            checkInTime: hourlyStartClock,
            checkOutTime: hourlyEndClock,
            priceMode: "manual" as const,
            priceEntryMode: hourlyPriceEntryMode,
            perHourRatePaise: Math.round(hourlyPerHourRupees * 100),
            manualAmountPaise,
            rentPerNightPaise: manualAmountPaise,
            discount: hourlyDiscount,
            discountType: hourlyDiscountType,
            gstInclusive: hourlyGstInclusive,
            gstPercent: resolveAccommodationGstRateFromTariff(hourlyNetTariff, hourlyGstRateMode),
            gstRateMode: hourlyGstRateMode,
            gstOverridePercent: parseGstOverridePercent(hourlyGstRateMode),
            priceReason: hourlyPriceReason
          }))
        : allocations;

      const effectivePaidPaise =
        mode === "bill_now" ? (advancePaid > 0 ? advancePaid : groupTotals.total) : advancePaid;
      const isSplitSelected = paymentMode === "Split";
      const parsedSplit = isSplitSelected ? parseSplitDraftPaise(splitDraft) : null;
      if (isSplitSelected) {
        if (effectivePaidPaise <= 0) {
          setStatusBanner({
            type: "error",
            text: "Enter an advance deposit amount or use Check-in & Bill Now to pay via Split (Cash + UPI + Card)."
          });
          setIsSubmitting(false);
          return;
        }
        if (!parsedSplit?.validNumbers || parsedSplit.totalPaise !== effectivePaidPaise) {
          setStatusBanner({
            type: "error",
            text: `Split Cash + UPI + Card total must equal paid amount (${formatPaiseToINR(effectivePaidPaise)}).`
          });
          setIsSubmitting(false);
          return;
        }
      }
      const splitPayload: SplitPaymentBreakdown | undefined =
        isSplitSelected && parsedSplit
          ? {
              cashPaise: parsedSplit.cashPaise,
              upiPaise: parsedSplit.upiPaise,
              cardPaise: parsedSplit.cardPaise
            }
          : undefined;

      const res = await fetch("/api/v1/checkin/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stayType: isHourly ? "hourly" : "overnight",
          allocations: finalAllocations,
          advancePaidPaise: effectivePaidPaise,
          paymentMode,
          splitPayment: splitPayload,
          saveMode: mode,
          reservationId: assignedReservationId,
          onlineBookingId: (location.state as any)?.onlineBookingId,
          minorOverrideReason: minorManagerOverrideData?.reason,
          minorGuardianContact: minorManagerOverrideData?.guardianContact
        })
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          setStatusBanner({
            type: "error",
            text: `Room Allocation Collision: ${data.error}`
          });
          setPickerModalOpen(true);
        } else {
          setStatusBanner({
            type: "error",
            text: data.error || "Check-in failed. Please verify input."
          });
        }
        setIsSubmitting(false);
        return;
      }

      setSettledSplitPayment(splitPayload);
      setSettledAdvanceForPreview(effectivePaidPaise);
      setStatusBanner({
        type: "success",
        text: `Check-in completed successfully! Stay Ref: ${data.stayNumber || data.groupBookingId}. Room is now Occupied.`
      });

      if (mode === "bill_now") {
        setPreviewDocType("bill");
        setBillPreviewOpen(true);
      } else {
        // Return to dashboard after short delay
        setTimeout(() => {
          navigate("/");
        }, 1200);
      }
    } catch {
      setStatusBanner({
        type: "error",
        text: "Network error during check-in settlement."
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap bg-white p-4 rounded-2xl border border-[#e1d8c6] shadow-xs">
        <div>
          <h1 className="text-xl font-bold text-[#14307a] flex items-center gap-2">
            <span>Guest Registration & Check-in</span>
            <span className="text-xs font-normal bg-[#e8eefc] text-[#14307a] px-2.5 py-0.5 rounded-full border border-[#cbd8f7]">
              Front Desk Portal
            </span>
          </h1>
          <p className="text-xs text-[#6b7468] mt-0.5">
            Property Room Allocation & Identity Verification Standard
          </p>
        </div>

        {/* Returning Guest Fast Lookup */}
        <div className="flex-1 max-w-md flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-2.5 text-[#6b7468]" />
            <input
              type="text"
              placeholder="Search mobile / guest name / ID…"
              value={guestSearchQuery}
              onChange={(e) => setGuestSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleGetData()}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-xl focus:outline-hidden focus:bg-white focus:ring-1 focus:ring-[#14307a]"
            />
          </div>
          <Button variant="primary" size="sm" onClick={handleGetData} className="bg-[#14307a] text-white">
            Get Data
          </Button>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="navy"
            size="sm"
            onClick={() => setPickerModalOpen(true)}
            className="flex items-center gap-1.5 font-bold shadow-xs"
          >
            <Plus size={15} /> Choose / Add Rooms
          </Button>
          <Button variant="muted" size="sm" onClick={() => navigate("/")}>
            Close
          </Button>
        </div>
      </div>

      {/* 4-Step Checklist Strip */}
      <div className="flex gap-2.5 flex-wrap text-xs">
        <span
          className={`px-3.5 py-1.5 rounded-full font-semibold border flex items-center gap-1.5 transition-colors ${
            step1ScanOk
              ? "bg-[#e3f7ec] text-[#0a7a3d] border-[#9ddbb8]"
              : "bg-white text-[#6b7468] border-[#e1d8c6]"
          }`}
        >
          {step1ScanOk ? "✔" : "○"} 1. Scan ID
        </span>
        <span
          className={`px-3.5 py-1.5 rounded-full font-semibold border flex items-center gap-1.5 transition-colors ${
            step2VerifyOk
              ? "bg-[#e3f7ec] text-[#0a7a3d] border-[#9ddbb8]"
              : "bg-white text-[#6b7468] border-[#e1d8c6]"
          }`}
        >
          {step2VerifyOk ? "✔" : "○"} 2. Verify details
        </span>
        <span
          className={`px-3.5 py-1.5 rounded-full font-semibold border flex items-center gap-1.5 transition-colors ${
            step3AdvanceOk
              ? "bg-[#e3f7ec] text-[#0a7a3d] border-[#9ddbb8]"
              : "bg-white text-[#6b7468] border-[#e1d8c6]"
          }`}
        >
          {step3AdvanceOk ? "✔" : "○"} 3. Advance entered
        </span>
        <span className="px-3.5 py-1.5 rounded-full font-semibold border bg-white text-[#6b7468] border-[#e1d8c6] flex items-center gap-1.5">
          ○ 4. Complete check-in
        </span>
      </div>

      {/* Single Mutually Exclusive Status Banner */}
      {statusBanner && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between gap-3 shadow-xs ${
            statusBanner.type === "error"
              ? "bg-[#fde8e8] text-[#b42323] border border-[#f8b4b4]"
              : "bg-[#e3f7ec] text-[#0a7a3d] border border-[#9ddbb8]"
          }`}
        >
          <div className="flex items-center gap-2">
            {statusBanner.type === "error" ? <AlertTriangle size={16} /> : <CheckCircle size={16} />}
            <span>{statusBanner.text}</span>
          </div>
          <button
            onClick={() => setStatusBanner(null)}
            className="text-neutral-500 hover:text-neutral-800 font-bold"
          >
            ✕
          </button>
        </div>
      )}

      {/* PART 3: PRIMARY REGISTRATION SECTION */}
      <Card className="p-4 bg-white border border-[#e1d8c6] rounded-2xl shadow-xs space-y-4">
        <div className="flex justify-between items-center border-b border-[#e1d8c6] pb-2.5 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-[#14307a]" />
            <b className="text-sm font-bold text-[#14307a]">
              Lead Guest & Rate Plan Setup (The Bill Customer)
            </b>
          </div>
          {allocations.length > 0 && (
            <span className="text-xs bg-[#f3ece0] text-[#14307a] px-3 py-1 rounded-lg font-bold border border-[#e1d8c6]">
              Allocated Room: {allocations[0].roomNumber} ({allocations.length} total)
            </span>
          )}
        </div>

        {/* Lead Guest Input Fields */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
          {/* Full Name */}
          <div className="space-y-1">
            <label className="font-semibold text-neutral-700 block">
              Lead Guest Full Name <span className="text-rose-600 font-bold">*</span>
            </label>
            <input
              ref={leadNameRef}
              type="text"
              placeholder="e.g. Rahul Sen"
              value={leadName}
              onChange={(e) => handleLeadNameChange(e.target.value)}
              className={`w-full px-3 py-2 bg-white border rounded-xl font-medium focus:ring-1 focus:ring-[#14307a] focus:outline-hidden ${
                fieldErrors.leadName ? "border-rose-500 bg-rose-50/50" : "border-[#e1d8c6]"
              }`}
            />
            {fieldErrors.leadName && (
              <span className="text-[11px] text-rose-600 font-semibold block">
                {fieldErrors.leadName}
              </span>
            )}
          </div>

          {/* Mobile */}
          <div className="space-y-1">
            <label className="font-semibold text-neutral-700 block">
              Mobile Number <span className="text-rose-600 font-bold">*</span>
            </label>
            <input
              ref={leadMobileRef}
              type="tel"
              placeholder="e.g. 9830012345"
              value={leadMobile}
              onChange={(e) => handleLeadMobileChange(e.target.value)}
              className={`w-full px-3 py-2 bg-white border rounded-xl font-medium focus:ring-1 focus:ring-[#14307a] focus:outline-hidden ${
                fieldErrors.leadMobile ? "border-rose-500 bg-rose-50/50" : "border-[#e1d8c6]"
              }`}
            />
            {fieldErrors.leadMobile && (
              <span className="text-[11px] text-rose-600 font-semibold block">
                {fieldErrors.leadMobile}
              </span>
            )}
          </div>

          {/* Email (Optional) */}
          <div className="space-y-1">
            <label className="font-semibold text-neutral-700 block">
              Email Address <span className="text-neutral-400 font-normal">(optional)</span>
            </label>
            <input
              ref={leadEmailRef}
              type="email"
              placeholder="e.g. guest@example.com"
              value={leadEmail}
              onChange={(e) => setLeadEmail(e.target.value)}
              className={`w-full px-3 py-2 bg-white border rounded-xl font-medium focus:ring-1 focus:ring-[#14307a] focus:outline-hidden ${
                fieldErrors.leadEmail ? "border-rose-500 bg-rose-50/50" : "border-[#e1d8c6]"
              }`}
            />
            {fieldErrors.leadEmail && (
              <span className="text-[11px] text-rose-600 font-semibold block">
                {fieldErrors.leadEmail}
              </span>
            )}
          </div>

          {/* Adults & Children Pax Selectors */}
          <div className="space-y-1">
            <label className="font-semibold text-neutral-700 block">
              Occupancy (Adults & Children)
            </label>
            <div className="flex gap-2">
              <div className="flex-1 flex items-center bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-xl px-2 py-1">
                <span className="text-[11px] text-neutral-500 mr-1.5">Adults:</span>
                <select
                  value={adultsCount}
                  onChange={(e) => syncGuestRowsWithCounts(Number(e.target.value), childrenCount)}
                  className="bg-transparent font-bold text-xs flex-1 focus:outline-hidden"
                >
                  {[1, 2, 3, 4, 5, 6].map(n => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </div>

              <div className="flex-1 flex items-center bg-[#f3ece0]/60 border border-[#e1d8c6] rounded-xl px-2 py-1">
                <span className="text-[11px] text-neutral-500 mr-1.5">Kids:</span>
                <select
                  value={childrenCount}
                  onChange={(e) => syncGuestRowsWithCounts(adultsCount, Number(e.target.value))}
                  className="bg-transparent font-bold text-xs flex-1 focus:outline-hidden"
                >
                  {[0, 1, 2, 3, 4].map(n => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Room Tariff & Rate Plan strip (Overnight) OR Hourly Duration & Manual Pricing (Hourly) */}
        {isHourly ? (
          <div className="bg-[#eef4ff] p-4 rounded-xl border border-[#bfd2ff] space-y-3 text-xs" data-testid="hourly-checkin-controls">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-[#14307a] text-sm">Hourly Stay (Day-Use) — Duration & Manual Price</span>
              <span className="text-[11px] bg-white px-2.5 py-0.5 rounded-full border border-[#bfd2ff] font-semibold text-[#14307a]">
                Window: {hourlyStartClock} to {hourlyEndClock} IST ({hourlyDurationHours}h)
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {/* Duration quick buttons & custom */}
              <div className="space-y-1.5">
                <label className="font-semibold text-neutral-700 block">Duration (Hours)</label>
                <div className="flex flex-wrap gap-1.5">
                  {(hourlySettings.quickDurationsHours || [3, 6, 9, 12]).map((h: number) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => {
                        setHourlyDurationHours(h);
                        setHourlyEndClock(addHoursToHHMM(hourlyStartClock, h));
                        const sug = (hourlySettings.suggestedPrices || []).find((s: any) => s.hours === h);
                        if (sug) {
                          setHourlyManualRupees(Math.round(sug.pricePaise / 100));
                          setHourlyPerHourRupees(Math.round(sug.pricePaise / 100 / h));
                        }
                      }}
                      className={`px-2.5 py-1 rounded-lg font-bold border ${
                        hourlyDurationHours === h
                          ? "bg-[#14307a] text-white border-[#14307a]"
                          : "bg-white text-[#14307a] border-[#bfd2ff]"
                      }`}
                    >
                      {h}h
                    </button>
                  ))}
                  <input
                    type="number"
                    min={hourlySettings.minHours || 1}
                    max={hourlySettings.maxHours || 12}
                    step={hourlySettings.allowMinutes ? 0.5 : 1}
                    value={hourlyDurationHours}
                    onChange={(e) => {
                      const val = Math.max(hourlySettings.minHours || 1, Math.min(hourlySettings.maxHours || 12, Number(e.target.value) || 1));
                      setHourlyDurationHours(val);
                      setHourlyEndClock(addHoursToHHMM(hourlyStartClock, val));
                    }}
                    className="w-16 px-2 py-1 rounded-lg border border-[#bfd2ff] bg-white font-bold text-center"
                    aria-label="Custom hours"
                  />
                </div>
              </div>

              {/* Start & End Clock Times */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-neutral-700 block mb-1">Check-in (IST)</label>
                  <input
                    type="time"
                    value={hourlyStartClock}
                    onChange={(e) => {
                      const val = e.target.value;
                      setHourlyStartClock(val);
                      setHourlyEndClock(addHoursToHHMM(val, hourlyDurationHours));
                    }}
                    className="w-full px-2 py-1.5 rounded-lg border border-[#bfd2ff] bg-white font-semibold"
                  />
                </div>
                <div>
                  <label className="font-semibold text-neutral-700 block mb-1">Check-out (IST)</label>
                  <input
                    type="time"
                    value={hourlyEndClock}
                    onChange={(e) => {
                      const val = e.target.value;
                      setHourlyEndClock(val);
                      const [sh, sm] = hourlyStartClock.split(":").map(Number);
                      const [eh, em] = val.split(":").map(Number);
                      let diff = ((eh || 0) * 60 + (em || 0)) - ((sh || 0) * 60 + (sm || 0));
                      if (diff <= 0) diff += 24 * 60;
                      const hrs = Math.max(hourlySettings.minHours || 1, Math.min(hourlySettings.maxHours || 12, Math.round((diff / 60) * 10) / 10));
                      setHourlyDurationHours(hrs);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg border border-[#bfd2ff] bg-white font-semibold"
                  />
                </div>
              </div>

              {/* Manual Price Entry */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="font-semibold text-neutral-700">Manual Price (₹)</label>
                  <button
                    type="button"
                    onClick={() => setHourlyPriceEntryMode(m => (m === "total" ? "per_hour" : "total"))}
                    className="text-[11px] text-[#14307a] underline font-semibold"
                  >
                    {hourlyPriceEntryMode === "total" ? "Switch to ₹/hr" : "Switch to Total"}
                  </button>
                </div>
                {hourlyPriceEntryMode === "total" ? (
                  <input
                    type="number"
                    min={0}
                    data-testid="hourly-manual-price-input"
                    value={hourlyManualRupees}
                    onChange={(e) => {
                      const v = Math.max(0, Number(e.target.value) || 0);
                      setHourlyManualRupees(v);
                      setHourlyPerHourRupees(hourlyDurationHours > 0 ? Math.round(v / hourlyDurationHours) : v);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#bfd2ff] bg-white font-bold text-sm text-[#14307a]"
                  />
                ) : (
                  <input
                    type="number"
                    min={0}
                    data-testid="hourly-manual-price-input"
                    value={hourlyPerHourRupees}
                    onChange={(e) => {
                      const v = Math.max(0, Number(e.target.value) || 0);
                      setHourlyPerHourRupees(v);
                      setHourlyManualRupees(Math.round(v * hourlyDurationHours));
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-[#bfd2ff] bg-white font-bold text-sm text-[#14307a]"
                  />
                )}
                <div className="text-[11px] text-neutral-600 flex justify-between">
                  <span>
                    {(() => {
                      const sug = (hourlySettings.suggestedPrices || []).find((s: any) => s.hours === hourlyDurationHours);
                      return sug ? `Suggested for ${hourlyDurationHours}h: ₹${Math.round(sug.pricePaise / 100)}` : `Per hr: ₹${hourlyPerHourRupees}`;
                    })()}
                  </span>
                  <span>GST: {resolveAccommodationGstRateFromTariff(hourlyManualRupees * 100, hourlyGstRateMode)}% ({hourlyGstInclusive ? "Incl." : "Excl."})</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
              <div className="flex items-center gap-2">
                <label className="font-semibold text-neutral-700">Discount:</label>
                <input
                  type="number"
                  min={0}
                  value={hourlyDiscount}
                  onChange={(e) => setHourlyDiscount(Math.max(0, Number(e.target.value) || 0))}
                  className="w-20 px-2 py-1 rounded border border-[#bfd2ff] bg-white"
                />
                <select
                  value={hourlyDiscountType}
                  onChange={(e) => setHourlyDiscountType(e.target.value as "%" | "₹")}
                  className="px-2 py-1 rounded border border-[#bfd2ff] bg-white font-semibold"
                >
                  <option value="₹">₹</option>
                  <option value="%">%</option>
                </select>
              </div>
              <div className="space-y-2 md:col-span-2">
                <div className="flex items-center gap-2">
                  <label className="font-semibold text-neutral-700">Price Basis:</label>
                  <button
                    type="button"
                    onClick={() => setHourlyGstInclusive(v => !v)}
                    className="px-2.5 py-1 rounded border border-[#bfd2ff] bg-white font-semibold text-[#14307a]"
                  >
                    {hourlyGstInclusive ? "Inclusive of GST" : "Exclusive of GST"}
                  </button>
                </div>
                <GstToggleControl
                  value={hourlyGstRateMode}
                  onChange={setHourlyGstRateMode}
                  perNightPaise={hourlyManualRupees * 100}
                  label="Hourly Stay GST (With GST / Without GST)"
                  compact
                />
              </div>
              <div>
                <input
                  type="text"
                  placeholder="Price reason (required if below min / ₹0)"
                  value={hourlyPriceReason}
                  onChange={(e) => setHourlyPriceReason(e.target.value)}
                  className="w-full px-2.5 py-1 rounded border border-[#bfd2ff] bg-white"
                />
              </div>
            </div>
          </div>
        ) : (
          allocations.length > 0 && (
            <div className="bg-[#f9f7f2] p-3 rounded-xl border border-[#e1d8c6] space-y-2.5 text-xs">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-neutral-700">
                    Tariff per Night: <b className="text-sm font-mono text-[#14307a]">
                      {formatPaiseToINR(allocations[0].rentPerNightPaise)}
                    </b>
                  </span>
                  <span className="text-[11px] bg-neutral-200/80 px-2.5 py-0.5 rounded-full text-neutral-600 font-medium">
                    Standard Room Rate: ₹2,500 / night
                  </span>
                </div>

                <Button
                  variant="muted"
                  size="sm"
                  onClick={() => handleOpenRateOverride(allocations[0].roomId, allocations[0].rentPerNightPaise)}
                  className="text-xs flex items-center gap-1 font-semibold text-[#14307a]"
                >
                  <Lock size={12} /> Override Tariff (Manager Reason Required)
                </Button>
              </div>

              <GstToggleControl
                value={(allocations[0] as any).gstRateMode || "auto"}
                onChange={(mode) => {
                  const overridePct = parseGstOverridePercent(mode);
                  setAllocations(prev =>
                    prev.map(a => ({
                      ...a,
                      gstRateMode: mode,
                      gstOverridePercent: overridePct,
                      gstPercent: resolveAccommodationGstRateFromTariff(a.rentPerNightPaise, mode)
                    }))
                  );
                }}
                perNightPaise={allocations[0].rentPerNightPaise}
                label="Check-In & Checkout GST Option (With GST / Without GST)"
                compact
              />
            </div>
          )
        )}
      </Card>

      
      {/* PART 2.5: ALLOCATED ROOMS & STAY SCHEDULE */}
      <Card className="p-4 bg-white border border-[#e1d8c6] rounded-2xl shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e1d8c6] pb-3">
          <div className="flex items-center gap-2">
            <Calendar className="text-[#14307a]" size={18} />
            <h3 className="font-bold text-sm text-[#14307a]">Stay Schedule & Stay Length</h3>
            <span className="text-xs bg-[#e8eefc] text-[#14307a] font-semibold px-2 py-0.5 rounded-full">
              {allocations.length} {allocations.length === 1 ? "Room" : "Rooms"}
            </span>
          </div>

          {allocations.length > 1 && (
            <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-neutral-700 bg-[#f9f7f2] px-3 py-1.5 rounded-xl border border-[#e1d8c6]">
              <input
                type="checkbox"
                checked={sameDatesForAllRooms}
                onChange={(e) => setSameDatesForAllRooms(e.target.checked)}
                className="rounded text-[#14307a] focus:ring-[#14307a]"
              />
              <span>Same stay dates for all rooms</span>
            </label>
          )}
        </div>

        {allocations.length === 0 ? (
          <div className="py-6 text-center text-xs text-neutral-500">
            No rooms allocated yet. Please select at least one room above.
          </div>
        ) : (
          <div className="space-y-3">
            {allocations.map((alloc, rIdx) => {
              if (sameDatesForAllRooms && rIdx > 0) return null;
              const nights = alloc.nights || 1;
              return (
                <div key={alloc.roomId} className="p-3.5 bg-[#f9f7f2] rounded-xl border border-[#e1d8c6] space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-neutral-900 bg-white px-2.5 py-1 rounded-lg border border-[#e1d8c6]">
                        Room {alloc.roomNumber}
                      </span>
                      {sameDatesForAllRooms && allocations.length > 1 && (
                        <span className="text-[11px] text-neutral-500 font-medium">
                          (Applies to all {allocations.length} allocated rooms)
                        </span>
                      )}
                    </div>

                    {/* Quick stay buttons */}
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-neutral-500 font-medium mr-1">Quick:</span>
                      <button
                        type="button"
                        onClick={() => handleAddNightsQuick(rIdx, 1)}
                        className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-neutral-100 text-neutral-700 rounded border border-[#e1d8c6]"
                      >
                        +1 Night
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddNightsQuick(rIdx, 2)}
                        className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-neutral-100 text-neutral-700 rounded border border-[#e1d8c6]"
                      >
                        +2 Nights
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddNightsQuick(rIdx, 7)}
                        className="px-2 py-1 text-[11px] font-semibold bg-white hover:bg-neutral-100 text-neutral-700 rounded border border-[#e1d8c6]"
                      >
                        +1 Week
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                    {/* Check-In Date */}
                    <div>
                      <label className="font-semibold text-neutral-700 block mb-1">
                        Check-In Date (IST) <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="date"
                        value={alloc.checkInDate}
                        onChange={(e) => handleStayDateChange(rIdx, "checkInDate", e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
                      />
                    </div>

                    {/* Check-In Time */}
                    <div>
                      <label className="font-semibold text-neutral-700 block mb-1">
                        Check-In Time
                      </label>
                      <input
                        type="time"
                        value={alloc.checkInTime || standardCheckInTime}
                        onChange={(e) => handleStayDateChange(rIdx, "checkInTime", e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
                      />
                    </div>

                    {/* Check-Out Date */}
                    <div>
                      <label className="font-semibold text-neutral-700 block mb-1">
                        Check-Out Date <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="date"
                        value={alloc.checkOutDate}
                        min={alloc.checkInDate}
                        onChange={(e) => handleStayDateChange(rIdx, "checkOutDate", e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
                      />
                    </div>

                    {/* Check-Out Time + Late Check-out Trigger */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="font-semibold text-neutral-700 block">
                          Check-Out Time
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRoomForLateCheckout(alloc.roomId);
                            setLateCheckOutTimeInput(alloc.checkOutTime || "14:00");
                            setLateCheckOutReasonInput(alloc.lateCheckOutReason || "");
                            setLateCheckOutFeeInput(alloc.lateCheckOutFeePaise ? alloc.lateCheckOutFeePaise / 100 : 0);
                            setLateCheckOutModalOpen(true);
                          }}
                          className="text-[10px] text-[#14307a] font-bold hover:underline"
                        >
                          {alloc.checkOutTime && alloc.checkOutTime !== standardCheckOutTime ? "Edit Late" : "+ Late C/Out"}
                        </button>
                      </div>
                      <div className="px-2.5 py-1.5 bg-neutral-100 border border-neutral-300 rounded-lg text-neutral-700 font-medium flex items-center justify-between">
                        <span>{alloc.checkOutTime || standardCheckOutTime}</span>
                        {alloc.checkOutTime && alloc.checkOutTime !== standardCheckOutTime && (
                          <span className="text-[10px] bg-amber-200 text-amber-900 px-1.5 py-0.2 rounded font-bold">LATE</span>
                        )}
                      </div>
                    </div>

                    {/* Stay Nights */}
                    <div>
                      <label className="font-semibold text-neutral-700 block mb-1">
                        Total Nights
                      </label>
                      <input
                        type="number"
                        min="1"
                        max={maxStayNights}
                        value={nights}
                        onChange={(e) => handleStayDateChange(rIdx, "nights", e.target.value)}
                        className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-bold text-center text-[#14307a]"
                      />
                    </div>
                  </div>

                  {/* Inline Stay Validation Warnings */}
                  {alloc.checkOutDate <= alloc.checkInDate && (
                    <div className="flex items-center gap-1.5 text-xs text-rose-600 font-semibold bg-rose-50 p-2 rounded-lg border border-rose-200">
                      <AlertTriangle size={14} />
                      Check-out date must be strictly after check-in date.
                    </div>
                  )}
                  {nights > maxStayNights && (
                    <div className="flex items-center gap-1.5 text-xs text-amber-700 font-semibold bg-amber-50 p-2 rounded-lg border border-amber-200">
                      <AlertTriangle size={14} />
                      Notice: Stay length ({nights} nights) exceeds hotel maximum stay limit ({maxStayNights} nights).
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* PART 3 & 4: GUESTS TABLE (ONE ROW PER GUEST) */}
      <Card className="p-0 overflow-hidden bg-white border border-[#e1d8c6] rounded-2xl shadow-xs">
        <div className="bg-[#14307a] text-white px-4 py-3 font-semibold text-sm flex justify-between items-center">
          <div className="flex items-center gap-2">
            <span>Guests & Identity Verification Table</span>
            <span className="text-xs font-normal bg-white/10 px-2.5 py-0.5 rounded-full">
              {allocations.reduce((sum, a) => sum + a.guests.length, 0)} Registered Occupants
            </span>
          </div>
          <span className="text-xs text-blue-200">
            Row 1 is the Lead Guest (Bill Customer)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[900px]">
            <thead>
              <tr className="bg-[#f3ece0]/60 border-b border-[#e1d8c6] text-[#6b7468]">
                <th className="p-3">#</th>
                <th className="p-3">ROLE</th>
                <th className="p-3">FULL NAME</th>
                <th className="p-3">DATE OF BIRTH (DD/MM/YYYY)</th>
                <th className="p-3">AGE (IST)</th>
                <th className="p-3">GENDER</th>
                <th className="p-3">NATIONALITY</th>
                <th className="p-3">ID TYPE</th>
                <th className="p-3">ID NUMBER</th>
                <th className="p-3">ID PHOTO</th>
                <th className="p-3 text-center">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e1d8c6]">
              {allocations.flatMap((alloc, rIdx) =>
                alloc.guests.map((guest, gIdx) => {
                  const isLead = guest.role === "Lead" || (rIdx === 0 && gIdx === 0);
                  const computedAge = guest.dob
                    ? calculateAgeFromDob(guest.dob, alloc.checkInDate)
                    : (guest.age ? Number(guest.age) : null);
                  const isMinor = computedAge !== null && computedAge < 18;
                  const isUnder12 = computedAge !== null && computedAge < 12;

                  return (
                    <tr
                      key={`${alloc.roomId}-${gIdx}`}
                      ref={isLead ? firstRoomRowRef : undefined}
                      className={`transition-colors ${
                        highlightedRoomId === alloc.roomId ? "bg-amber-50/70" : "hover:bg-neutral-50/60"
                      }`}
                    >
                      <td className="p-3 font-mono font-bold text-neutral-400">
                        {gIdx + 1}
                      </td>

                      {/* Role Badge */}
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-md font-bold text-[10px] tracking-wide uppercase inline-flex items-center gap-1 ${
                            isLead
                              ? "bg-amber-100 text-amber-900 border border-amber-300"
                              : guest.role === "Child"
                              ? "bg-blue-100 text-blue-900 border border-blue-200"
                              : "bg-neutral-100 text-neutral-800 border border-neutral-300"
                          }`}
                        >
                          {isLead ? "★ Lead" : guest.role}
                        </span>
                      </td>

                      {/* Full Name Input */}
                      <td className="p-3">
                        <input
                          type="text"
                          placeholder="Guest Full Name *"
                          value={guest.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAllocations(prev => {
                              const next = [...prev];
                              next[rIdx].guests[gIdx].name = val;
                              return next;
                            });
                            if (isLead) setLeadName(val);
                          }}
                          className={`w-36 px-2 py-1 bg-white border rounded font-semibold focus:outline-hidden ${
                            guest.fromIdFields?.includes("name") ? "border-emerald-500 bg-emerald-50/30" : "border-[#e1d8c6]"
                          }`}
                        />
                      </td>

                      {/* DOB Input (dd/mm/yyyy) */}
                      <td className="p-3">
                        <input
                          type="text"
                          placeholder="dd/mm/yyyy"
                          value={guest.dob || ""}
                          onChange={(e) => handleGuestDobChange(rIdx, gIdx, e.target.value)}
                          className={`w-28 px-2 py-1 font-mono text-xs bg-white border rounded focus:outline-hidden ${
                            guest.lowConfidenceFields?.includes("dob")
                              ? "border-amber-500 bg-amber-50"
                              : "border-[#e1d8c6]"
                          }`}
                        />
                      </td>

                      {/* Age (Read-only computed) */}
                      <td className="p-3">
                        {computedAge !== null ? (
                          <div className="flex items-center gap-1">
                            <span className="font-bold font-mono text-neutral-900">
                              {computedAge} yrs
                            </span>
                            {isMinor && (
                              <span className="text-[10px] bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded font-bold border border-amber-300">
                                Under 18
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-neutral-400 italic text-[11px]">—</span>
                        )}
                      </td>

                      {/* Gender */}
                      <td className="p-3">
                        <select
                          value={guest.sex}
                          onChange={(e) => {
                            const val = e.target.value as any;
                            setAllocations(prev => {
                              const next = [...prev];
                              next[rIdx].guests[gIdx].sex = val;
                              return next;
                            });
                          }}
                          className="px-2 py-1 bg-white border border-[#e1d8c6] rounded text-xs"
                        >
                          <option value="Male">Male</option>
                          <option value="Female">Female</option>
                          <option value="Other">Other</option>
                        </select>
                      </td>

                      {/* Nationality */}
                      <td className="p-3">
                        <select
                          value={guest.nationality}
                          onChange={(e) => {
                            const val = e.target.value as any;
                            setAllocations(prev => {
                              const next = [...prev];
                              next[rIdx].guests[gIdx].nationality = val;
                              return next;
                            });
                          }}
                          className="px-2 py-1 bg-white border border-[#e1d8c6] rounded text-xs"
                        >
                          <option value="Indian">Indian</option>
                          <option value="Foreign">Foreign (Form C)</option>
                        </select>
                      </td>

                      {/* ID Type (No Aadhaar) */}
                      <td className="p-3">
                        <select
                          value={guest.idType || "Driving License"}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAllocations(prev => {
                              const next = [...prev];
                              next[rIdx].guests[gIdx].idType = val;
                              return next;
                            });
                          }}
                          className="px-2 py-1 bg-white border border-[#e1d8c6] rounded text-xs max-w-[110px]"
                        >
                          <option value="Aadhaar">Aadhaar</option>
                          <option value="PAN Card">PAN Card</option>
                          <option value="Driving License">Driving License</option>
                          <option value="Voter ID">Voter ID</option>
                          <option value="Passport">Passport</option>
                          <option value="Government ID">Govt ID</option>
                        </select>
                      </td>

                      {/* Masked ID Number */}
                      <td className="p-3">
                        <input
                          type="text"
                          placeholder={isUnder12 ? "Exempt (<12)" : "ID Number"}
                          value={guest.idNumber || ""}
                          onChange={(e) => {
                            const val = e.target.value;
                            setAllocations(prev => {
                              const next = [...prev];
                              next[rIdx].guests[gIdx].idNumber = val;
                              return next;
                            });
                          }}
                          className={`w-28 px-2 py-1 font-mono text-xs bg-white border rounded ${
                            guest.lowConfidenceFields?.includes("idNumber")
                              ? "border-amber-500 bg-amber-50"
                              : "border-[#e1d8c6]"
                          }`}
                        />
                      </td>

                      {/* ID Photo Thumbnail */}
                      <td className="p-3">
                        {guest.idPhotoUrl ? (
                          <div className="flex items-center gap-1.5">
                            <img
                              src={guest.idPhotoUrl}
                              alt="Cropped card"
                              className="w-10 h-6 object-cover rounded border border-neutral-300 shadow-2xs"
                            />
                            <span className="text-[10px] text-emerald-700 font-bold">✔ Cropped</span>
                          </div>
                        ) : isUnder12 ? (
                          <span className="text-[10px] text-neutral-400 italic">No Photo Needed</span>
                        ) : (
                          <span className="text-[10px] text-neutral-400">Pending</span>
                        )}
                      </td>

                      {/* Row Actions: Scan & Promotion */}
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveScanTarget({ roomIndex: rIdx, guestIndex: gIdx });
                              setScannerOpen(true);
                            }}
                            className="bg-[#14307a] hover:bg-[#0f245c] text-white px-2.5 py-1 rounded text-xs font-semibold flex items-center gap-1 transition-colors"
                            title="Scan document with Auto-Crop"
                          >
                            <Camera size={13} /> {guest.idPhotoUrl ? "Re-scan" : "Scan"}
                          </button>

                          {guest.idPhotoUrl && !(guest as any).isVerified && (
                            <button
                              type="button"
                              onClick={() => {
                                setAllocations(prev => {
                                  const next = [...prev];
                                  (next[rIdx].guests[gIdx] as any).isVerified = true;
                                  return next;
                                });
                                setStatusBanner({
                                  type: "success",
                                  text: `Document for ${guest.name} verified by staff.`
                                });
                              }}
                              className="bg-emerald-700 hover:bg-emerald-800 text-white px-2 py-1 rounded text-[10px] font-bold flex items-center gap-0.5 transition-colors"
                              title="Mark document verified"
                            >
                              <CheckCircle size={11} /> Verify
                            </button>
                          )}

                          {guest.idPhotoUrl && (guest as any).isVerified && (
                            <span className="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded font-bold border border-emerald-300">
                              Verified
                            </span>
                          )}

                          {!isLead && !isMinor && (
                            <button
                              type="button"
                              onClick={() => handlePromoteToLead(gIdx)}
                              className="text-[10px] bg-neutral-100 hover:bg-neutral-200 text-neutral-700 px-2 py-1 rounded border border-neutral-300 font-medium"
                              title="Set as Lead Guest"
                            >
                              Make Lead
                            </button>
                          )}

                          {!isLead && (
                            <button
                              type="button"
                              onClick={() => {
                                setAllocations(prev => {
                                  const next = [...prev];
                                  next[rIdx].guests.splice(gIdx, 1);
                                  return next;
                                });
                              }}
                              className="text-rose-600 hover:text-rose-800 p-1"
                              title="Remove occupant"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* PART 6: SUMMARY & TWO COMPLETION ACTION BUTTONS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Left: Summary Breakdown */}
        <div className="md:col-span-2">
          <Card className="p-4 bg-white border border-[#e1d8c6] rounded-2xl shadow-xs space-y-3">
            <b className="text-sm font-bold text-[#14307a] block border-b border-[#e1d8c6] pb-2">
              Stay Tariff & Charge Calculation
            </b>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="bg-[#f3ece0]/40 p-2.5 rounded-xl border border-[#e1d8c6]">
                <span className="text-[#6b7468] block">Total Rent:</span>
                <b className="text-sm font-mono text-neutral-900">{formatPaiseToINR(groupTotals.rent)}</b>
              </div>
              <div className="bg-[#f3ece0]/40 p-2.5 rounded-xl border border-[#e1d8c6]">
                <span className="text-[#6b7468] block">
                  GST ({allocations.length > 0 ? Array.from(new Set(allocations.map(a => `${a.gstPercent}%`))).join(" / ") : "5%"}):
                </span>
                <b className="text-sm font-mono text-neutral-900">{formatPaiseToINR(groupTotals.gst)}</b>
              </div>
              <div className="bg-[#f3ece0]/40 p-2.5 rounded-xl border border-[#e1d8c6]">
                <span className="text-[#6b7468] block">Extra Charges:</span>
                <b className="text-sm font-mono text-neutral-900">{formatPaiseToINR(groupTotals.extra)}</b>
              </div>
              <div className="bg-[#e8eefc] p-2.5 rounded-xl border border-[#cbd8f7]">
                <span className="text-[#14307a] block font-semibold">Total Payable:</span>
                <b className="text-sm font-mono text-[#14307a]">{formatPaiseToINR(groupTotals.total)}</b>
              </div>
            </div>

            {/* Advance Amount Input */}
            <div className="flex items-center gap-3 pt-2">
              <label className="text-xs font-semibold text-neutral-700 whitespace-nowrap">
                Advance Deposit (optional for Save Check-in):
              </label>
              <div className="relative max-w-xs flex items-center gap-2">
                <span className="text-xs font-bold text-neutral-500">₹</span>
                <input
                  type="number"
                  min="0"
                  value={advancePaid / 100}
                  onChange={(e) => setAdvancePaid(Math.round(Number(e.target.value || 0) * 100))}
                  className="w-36 px-3 py-1.5 text-xs font-mono bg-white border border-[#e1d8c6] rounded-xl focus:outline-hidden"
                />
                <Button
                  variant="navy"
                  size="sm"
                  onClick={() => setAdvancePaid(groupTotals.total)}
                  className="px-2 py-1 text-[11px]"
                >
                  Full Amount
                </Button>
              </div>

              {/* Payment Mode Selector */}
              <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                <span className="text-xs text-neutral-500">Mode:</span>
                {(["Cash", "UPI", "Card", "Split"] as const).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPaymentMode(mode)}
                    className={`px-3 py-1 text-xs font-bold rounded-lg border transition-colors ${
                      paymentMode === mode
                        ? mode === "Split"
                          ? "bg-emerald-700 text-white border-emerald-700"
                          : "bg-[#14307a] text-white border-[#14307a]"
                        : "bg-white text-neutral-700 border-[#e1d8c6]"
                    }`}
                  >
                    {mode === "Split" ? "Split (Cash+UPI)" : mode}
                  </button>
                ))}
              </div>
            </div>
            {paymentMode === "Split" && (
              <div className="mt-3">
                <SplitPaymentControl
                  balanceDuePaise={advancePaid > 0 ? advancePaid : groupTotals.total}
                  value={splitDraft}
                  onChange={setSplitDraft}
                  disabled={isSubmitting}
                  compact
                />
              </div>
            )}
          </Card>
        </div>

        {/* Right: Dual Final Actions (Save Check-in vs Check-in & Bill Now) */}
        <div>
          <Card className="p-4 bg-white border border-[#e1d8c6] rounded-2xl shadow-xs space-y-3 flex flex-col justify-between h-full">
            <div>
              <b className="text-sm font-bold text-[#14307a] block mb-1">
                Final Check-in Action
              </b>
              <p className="text-[11px] text-[#6b7468]">
                Select whether to defer billing or issue immediate receipt.
              </p>
            </div>

            <div className="space-y-2.5">
              {/* Button 1: Save Check-in (Bill Later) */}
              <Button
                variant="primary"
                disabled={isSubmitting}
                onClick={() => handleFinalizeCheckin("save_later")}
                className="w-full py-2.5 bg-[#17583a] hover:bg-emerald-800 text-white font-bold text-xs min-h-[44px] flex items-center justify-center gap-2 shadow-xs"
              >
                <span>💾 Save Check-in (Bill Later)</span>
              </Button>

              {/* Button 2: Check-in & Bill Now */}
              <Button
                variant="navy"
                disabled={isSubmitting}
                onClick={() => handleFinalizeCheckin("bill_now")}
                className="w-full py-2.5 font-bold text-xs min-h-[44px] flex items-center justify-center gap-2 shadow-xs"
              >
                <Receipt size={15} />
                <span>🧾 Check-in & Bill Now</span>
              </Button>
            </div>

            <div className="pt-2 border-t border-[#e1d8c6] flex justify-between text-[11px] text-[#6b7468]">
              <span>Balance due at check-out:</span>
              <b className="font-mono text-neutral-900">{formatPaiseToINR(balanceDue)}</b>
            </div>
          </Card>
        </div>
      </div>

      {/* Unified Visual Room Picker Modal */}
      <RoomPickerModal
        isOpen={pickerModalOpen}
        onClose={() => setPickerModalOpen(false)}
        currentAllocatedRoomIds={allocations.map(a => a.roomId)}
        filterRoomTypeId={reservationRoomTypeId}
        filterRoomTypeName={reservationRoomTypeName}
        isReservationAssignment={isReservationAssignment}
        onConfirm={(pickedRooms) => {
          for (const room of pickedRooms) {
            addRoomToAllocation(room);
          }
          const pickedIds = pickedRooms.map(r => r.id);
          setAllocations(prev => prev.filter(a => pickedIds.includes(a.roomId)));
        }}
      />

      {/* Live Camera Scanner Component with Auto-Crop & Perspective Rectification */}
      {scannerOpen && activeScanTarget && (
        <CameraScanner
          onCapture={handleScanCapture}
          onClose={() => setScannerOpen(false)}
          guestName={allocations[activeScanTarget.roomIndex]?.guests[activeScanTarget.guestIndex]?.name}
          roomNumber={allocations[activeScanTarget.roomIndex]?.roomNumber}
        />
      )}

      {/* Blocking Under-18 Minor Alert Modal */}
      {under18ModalOpen && under18Target && (
        <Under18Modal
          isOpen={true}
          guestName={under18Target.guestName}
          dob={under18Target.dob}
          age={under18Target.age}
          roomNumber={allocations[under18Target.roomIndex]?.roomNumber || "104"}
          adultOptions={
            allocations[under18Target.roomIndex]?.guests
              .filter((_, idx) => idx !== under18Target.guestIndex)
              .map(g => g.name || "Adult Occupant") || []
          }
          isAllMinors={allocations.every(a =>
            a.guests.every(g => {
              const age = g.dob ? calculateAgeFromDob(g.dob, a.checkInDate) : (g.age ? Number(g.age) : undefined);
              return age !== undefined && age < 18;
            })
          )}
          onMarkChild={(linkedAdult) => {
            setAllocations(prev => {
              const next = [...prev];
              const g = next[under18Target.roomIndex].guests[under18Target.guestIndex];
              g.role = "Child";
              g.linkedAdultGuestName = linkedAdult;
              return next;
            });
            setUnder18ModalOpen(false);
            setStatusBanner({
              type: "success",
              text: `Guest '${under18Target.guestName}' marked as Child linked to '${linkedAdult}'.`
            });
          }}
          onCorrectDob={() => {
            setUnder18ModalOpen(false);
            setStatusBanner({
              type: "error",
              text: "Please verify and re-type the Date of Birth (dd/mm/yyyy)."
            });
          }}
          onCancel={() => {
            setAllocations(prev => {
              const next = [...prev];
              next[under18Target.roomIndex].guests.splice(under18Target.guestIndex, 1);
              return next;
            });
            setUnder18ModalOpen(false);
          }}
          onManagerOverride={(reason, guardian) => {
            setMinorManagerOverrideData({ reason, guardianContact: guardian });
            setUnder18ModalOpen(false);
            setStatusBanner({
              type: "success",
              text: `Manager override recorded for unaccompanied minor stay (Guardian: ${guardian}).`
            });
          }}
        />
      )}

      {/* Name Mismatch Warning Modal */}
      {nameMismatchModalOpen && nameMismatchData && (
        <Dialog
          isOpen={true}
          onClose={() => setNameMismatchModalOpen(false)}
          title="⚠️ Guest Name Mismatch Warning"
          maxWidth="md"
        >
          <div className="space-y-4 text-xs">
            <p className="text-neutral-700">
              The name extracted from the scanned ID card differs from the name typed into the reservation form:
            </p>

            <div className="bg-[#f3ece0] p-3 rounded-xl border border-[#e1d8c6] space-y-2">
              <div className="flex justify-between">
                <span className="text-[#6b7468]">Typed Form Name:</span>
                <b className="text-neutral-900">{nameMismatchData.typedName}</b>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6b7468]">Scanned ID Name:</span>
                <b className="text-emerald-700">{nameMismatchData.scannedName}</b>
              </div>
            </div>

            <p className="text-[11px] text-neutral-500">
              Please choose which name should be recorded for this stay and official invoice:
            </p>

            <div className="flex gap-2 justify-end pt-2">
              <Button
                variant="muted"
                size="sm"
                onClick={() => setNameMismatchModalOpen(false)}
              >
                Keep Typed Name ("{nameMismatchData.typedName}")
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setAllocations(prev => {
                    const next = [...prev];
                    next[nameMismatchData.roomIndex].guests[nameMismatchData.guestIndex].name = nameMismatchData.scannedName;
                    if (nameMismatchData.roomIndex === 0 && nameMismatchData.guestIndex === 0) {
                      setLeadName(nameMismatchData.scannedName);
                    }
                    return next;
                  });
                  setNameMismatchModalOpen(false);
                }}
              >
                Use Scanned ID Name
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      {/* Tariff Override Modal */}
      {rateOverrideModalOpen && (
        <Dialog
          isOpen={true}
          onClose={() => setRateOverrideModalOpen(false)}
          title="🔒 Manager Room Tariff Override"
          maxWidth="sm"
        >
          <div className="space-y-4 text-xs">
            <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl text-amber-900">
              <p className="font-semibold text-xs">Security & Audit Requirement</p>
              <p className="text-[11px] mt-0.5">
                Modifying room tariffs below or above the standard rate plan requires manager authorization and a recorded reason.
              </p>
            </div>

            <div>
              <label className="text-neutral-700 font-semibold block mb-1">
                New Tariff Per Night (₹) *:
              </label>
              <input
                type="number"
                min="0"
                step="100"
                value={rateOverrideNewRupees}
                onChange={(e) => setRateOverrideNewRupees(Number(e.target.value))}
                className="w-full px-3 py-2 bg-white border border-[#e1d8c6] rounded-xl font-mono text-sm font-bold"
              />
            </div>

            <div>
              <label className="text-neutral-700 font-semibold block mb-1">
                Mandatory Reason for Tariff Change *:
              </label>
              <textarea
                rows={2}
                placeholder="e.g. Corporate partner discount or approved owner tariff adjustment"
                value={rateOverrideReason}
                onChange={(e) => setRateOverrideReason(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-[#e1d8c6] rounded-xl text-xs"
              />
            </div>

            <div className="flex gap-2 justify-end pt-2">
              <Button variant="muted" size="sm" onClick={() => setRateOverrideModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleConfirmRateOverride}
                disabled={!rateOverrideReason.trim()}
              >
                Apply Tariff & Log Audit
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      {/* Bill & GRC Preview Modal */}

      {/* Availability Conflict Dialog */}
      {conflictModalData && (
        <Dialog
          isOpen={Boolean(conflictModalData)}
          onClose={() => setConflictModalData(null)}
          title="Room Booking Conflict Detected"
        >
          <div className="space-y-4 text-xs">
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="text-amber-600 shrink-0 mt-0.5" size={16} />
              <div>
                <b className="block text-sm font-bold mb-1">Room {conflictModalData.roomNumber} is not fully available</b>
                <p>
                  A confirmed reservation or maintenance block begins on{" "}
                  <b>{conflictModalData.maxAvailableCheckOutDate || "an upcoming date"}</b>. The requested stay dates overlap.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <span className="font-semibold text-neutral-700 block">Please choose one of the following actions:</span>
              <div className="flex flex-col gap-2">
                {conflictModalData.maxAvailableCheckOutDate && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      const targetRoomId = conflictModalData.roomId;
                      const rIdx = allocations.findIndex(a => a.roomId === targetRoomId);
                      if (rIdx !== -1) {
                        handleStayDateChange(rIdx, "checkOutDate", conflictModalData.maxAvailableCheckOutDate);
                      }
                      setConflictModalData(null);
                    }}
                    className="w-full text-left justify-start"
                  >
                    1. Shorten the stay (Check-out on {conflictModalData.maxAvailableCheckOutDate})
                  </Button>
                )}

                <Button
                  variant="muted"
                  size="sm"
                  onClick={() => {
                    const targetRoomId = conflictModalData.roomId;
                    setAllocations(prev => prev.filter(a => a.roomId !== targetRoomId));
                    setConflictModalData(null);
                    setPickerModalOpen(true);
                  }}
                  className="w-full text-left justify-start"
                >
                  2. Choose another room
                </Button>

                <div className="pt-2 border-t border-neutral-200 space-y-1.5">
                  <span className="text-[11px] font-semibold text-neutral-600 block">
                    3. Manager Override: Continue and notify manager
                  </span>
                  <input
                    type="text"
                    placeholder="Enter written manager reason..."
                    value={conflictModalData.managerOverrideReason || ""}
                    onChange={(e) => setConflictModalData(prev => prev ? { ...prev, managerOverrideReason: e.target.value } : null)}
                    className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg text-xs"
                  />
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={!conflictModalData.managerOverrideReason?.trim()}
                    onClick={() => {
                      setConflictModalData(null);
                    }}
                    className="w-full text-xs font-semibold"
                  >
                    Continue with Manager Override
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </Dialog>
      )}

      {/* Late Check-Out Modal */}
      {lateCheckOutModalOpen && (
        <Dialog
          isOpen={lateCheckOutModalOpen}
          onClose={() => setLateCheckOutModalOpen(false)}
          title="Configure Late Check-Out"
        >
          <div className="space-y-4 text-xs">
            <div>
              <label className="font-semibold text-neutral-700 block mb-1">
                Requested Check-Out Time
              </label>
              <input
                type="time"
                value={lateCheckOutTimeInput}
                onChange={(e) => setLateCheckOutTimeInput(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
              />
            </div>

            <div>
              <label className="font-semibold text-neutral-700 block mb-1">
                Reason for Late Check-out <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Guest has evening flight"
                value={lateCheckOutReasonInput}
                onChange={(e) => setLateCheckOutReasonInput(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
              />
            </div>

            <div>
              <label className="font-semibold text-neutral-700 block mb-1">
                Late Check-out Fee (₹, optional)
              </label>
              <input
                type="number"
                min="0"
                value={lateCheckOutFeeInput}
                onChange={(e) => setLateCheckOutFeeInput(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 bg-white border border-[#e1d8c6] rounded-lg font-medium"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-neutral-200">
              <Button variant="muted" size="sm" onClick={() => setLateCheckOutModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setAllocations(prev => prev.map(a => {
                    if (selectedRoomForLateCheckout && a.roomId !== selectedRoomForLateCheckout && !sameDatesForAllRooms) {
                      return a;
                    }
                    return {
                      ...a,
                      checkOutTime: lateCheckOutTimeInput,
                      lateCheckOutReason: lateCheckOutReasonInput,
                      lateCheckOutFeePaise: Math.round(lateCheckOutFeeInput * 100)
                    };
                  }));
                  setLateCheckOutModalOpen(false);
                }}
              >
                Apply Late Check-Out
              </Button>
            </div>
          </div>
        </Dialog>
      )}

      <BillPreviewModal
        isOpen={billPreviewOpen}
        onClose={() => {
          setBillPreviewOpen(false);
          navigate("/");
        }}
        documentType={previewDocType}
        leadGuestName={leadName || "Valued Guest"}
        leadMobile={leadMobile}
        allocations={allocations.map(a => {
          const c = calculateRoomTotal(a);
          return {
            roomNumber: a.roomNumber,
            rentPerNightPaise: a.rentPerNightPaise,
            nights: c.nights,
            totalPaise: c.total,
            gstPercent: a.gstPercent,
            occupants: a.guests.map(g => g.name).filter(Boolean)
          };
        })}
        grandTotalPaise={groupTotals.total}
        advancePaidPaise={settledAdvanceForPreview || advancePaid}
        paymentMode={paymentMode}
        splitPayment={settledSplitPayment}
      />
    </div>
  );
};
