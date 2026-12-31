import { db, GuestRecord, StayRecord } from "../../db/client.js";
import { formatIstDateIso } from "../../utils/ist.js";
import { logAudit } from "../audit/audit.service.js";
import {
  encryptSensitiveField,
  getGroupBookingDetail,
  maskIdNumber
} from "../group-bookings/group-bookings.service.js";
import { listGroupMembers } from "../group-bookings/group-members.service.js";
import {
  calculateAgeFromDob,
  CheckedInGroupGuestDTO,
  CheckedInGroupItemDTO,
  CheckedInGroupRoomDTO,
  CheckedInIndividualItemDTO,
  CheckedInListResponseDTO,
  CheckedInOccupantDTO,
  GstRateMode,
  isWithoutGstMode,
  normalizeGstRateMode,
  parseGstOverridePercent,
  TodayArrivalItemDTO,
  UpdateCheckedInGuestInput,
  UpdateCheckedInStayPayload
} from "@coastal-view/shared";

const IST_OFFSET_MS = 330 * 60 * 1000;

function isAadhaarDisallowed(idType?: string | null, idNumber?: string | null): boolean {
  if (idType && /aadhaa?r|uidai/i.test(idType)) {
    return true;
  }
  if (idNumber) {
    const compact = idNumber.replace(/[\s-]/g, "").trim();
    const isGenericType = !idType || /id document|aadhaa?r|uidai|national/i.test(idType);
    if (isGenericType && /^\d{12}$/.test(compact)) {
      return true;
    }
  }
  return false;
}

function isMaskedIdInput(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return /^[•*xX]+/.test(trimmed) && (trimmed.includes("•") || trimmed.includes("*") || /^X{3,}/i.test(trimmed));
}

function computeOverdueStatus(stay: any): boolean {
  const checkOutDate = String(stay.check_out_date || "").slice(0, 10);
  const lateTime = stay.late_checkout_time || stay.late_check_out_time;
  let targetMs: number | null = null;
  if (stay.stay_type !== "hourly" && lateTime && checkOutDate) {
    const t = Date.parse(`${checkOutDate}T${lateTime}:00+05:30`);
    if (!Number.isNaN(t)) targetMs = t;
  }
  if (targetMs === null && stay.expected_check_out_at) {
    const t = Date.parse(String(stay.expected_check_out_at));
    if (!Number.isNaN(t)) targetMs = t;
  }
  if (targetMs === null && checkOutDate) {
    const stdOut = db.getSettingValue<string>("standard_checkout_time", "09:30");
    const t = Date.parse(`${checkOutDate}T${stdOut}:00+05:30`);
    if (!Number.isNaN(t)) targetMs = t;
  }
  return targetMs !== null && Date.now() > targetMs;
}

function getRealGroupIds(): Set<string> {
  const roomGroupIds = new Set<string>(
    (db.data.groupRooms || []).map((gr: any) => gr.group_booking_id).filter(Boolean)
  );
  const ids = new Set<string>();
  for (const gb of (db.data.groupBookings || []) as any[]) {
    if (gb.group_code || roomGroupIds.has(gb.id)) {
      ids.add(gb.id);
    }
  }
  return ids;
}

function mapOccupantDto(
  occId: string,
  role: string,
  guest: GuestRecord,
  fallbackOcc?: { dob?: string | null; is_under_18?: boolean; linked_adult_guest_name?: string | null }
): CheckedInOccupantDTO {
  const dob = fallbackOcc?.dob || guest.dob || null;
  const ageRaw = guest.age !== undefined && guest.age !== null && guest.age !== "" ? Number(guest.age) : null;
  const computedAge = ageRaw !== null && !Number.isNaN(ageRaw) ? ageRaw : null;
  const isUnder18 = Boolean(fallbackOcc?.is_under_18 ?? guest.is_under_18 ?? (computedAge !== null && computedAge < 18));

  return {
    occupantId: occId,
    guestId: guest.id,
    role: role || "Guest",
    fullName: guest.full_name,
    mobile: guest.mobile || "",
    email: guest.email ?? null,
    dob,
    age: computedAge,
    gender: guest.gender ?? null,
    nationality: guest.nationality ?? "Indian",
    address: (guest as any).address ?? null,
    idType: guest.id_type ?? null,
    idNumberMasked: guest.id_number_masked ?? null,
    hasIdPhoto: Boolean(guest.id_photo_cropped_url || guest.id_photo_original_url),
    isUnder18,
    linkedAdultGuestName: fallbackOcc?.linked_adult_guest_name ?? guest.linked_adult_guest_name ?? null
  };
}

function isTodayCheckInMatch(
  checkInDate?: string | null,
  checkInAtIso?: string | null,
  todayIst: string = formatIstDateIso()
): boolean {
  if (checkInDate && String(checkInDate).slice(0, 10) === todayIst) {
    return true;
  }
  if (checkInAtIso) {
    return formatIstDateIso(checkInAtIso) === todayIst;
  }
  return false;
}

function buildIndividualDto(
  stay: StayRecord,
  siblingMap: Map<string, string[]>,
  todayIst: string = formatIstDateIso()
): CheckedInIndividualItemDTO {
  const room = db.findRoomById(stay.room_id) || db.findRoomByNumber(stay.room_number);
  const roomType = room ? db.findRoomTypeById(room.room_type_id) : undefined;
  const folio = db.getFolioForRoom(stay.room_number);
  const reservation = stay.reservation_id ? db.findReservationById(stay.reservation_id) : undefined;
  const onlineReq = stay.reservation_id
    ? (db.data.onlineBookingRequests || []).find((ob: any) => ob.assigned_reservation_id === stay.reservation_id)
    : undefined;
  const bookingSource: "walk_in" | "reservation" | "online" = onlineReq
    ? "online"
    : reservation
      ? "reservation"
      : "walk_in";

  const stayOccRows = (db.data.stayOccupants || []).filter(o => o.stay_id === stay.id);
  const occupants: CheckedInOccupantDTO[] = [];
  const seenGuestIds = new Set<string>();

  for (const occ of stayOccRows) {
    const g = db.findGuestById(occ.guest_id);
    if (!g) continue;
    seenGuestIds.add(g.id);
    occupants.push(mapOccupantDto(occ.id, occ.role, g, occ));
  }

  // Defensive fallback if legacy/synthetic stay has lead guest but empty stayOccupants
  if (occupants.length === 0) {
    const groupBooking = (stay as any).group_booking_id
      ? (db.data.groupBookings || []).find((g: any) => g.id === (stay as any).group_booking_id)
      : undefined;
    const fallbackGuestId = (stay as any).lead_guest_id || groupBooking?.lead_guest_id || reservation?.guest_id;
    const fallbackGuest = fallbackGuestId ? db.findGuestById(fallbackGuestId) : undefined;
    if (fallbackGuest) {
      seenGuestIds.add(fallbackGuest.id);
      occupants.push(mapOccupantDto(`occ_fallback_${stay.id}`, "Lead", fallbackGuest));
    }
  }

  // Put Lead first in occupant ordering
  occupants.sort((a, b) => {
    const aLead = a.role.toLowerCase() === "lead" ? 0 : 1;
    const bLead = b.role.toLowerCase() === "lead" ? 0 : 1;
    return aLead - bLead;
  });

  const leadGuest = occupants[0] || null;
  const groupBooking = (stay as any).group_booking_id
    ? (db.data.groupBookings || []).find((g: any) => g.id === (stay as any).group_booking_id)
    : undefined;

  const gstRateMode: GstRateMode = normalizeGstRateMode(
    (stay as any).gst_rate_mode,
    (stay as any).gst_override_percent
  );
  const explicitOverride =
    gstRateMode !== "auto"
      ? parseGstOverridePercent(gstRateMode, (stay as any).gst_override_percent)
      : null;
  const isWithoutGst = isWithoutGstMode(gstRateMode, explicitOverride);

  const folioTotalPaise = folio
    ? Number(folio.subtotalPaise || 0) + Number(folio.totalGstPaise || 0)
    : Number((stay as any).rent_per_night_paise ?? stay.rate_paise ?? 0);
  const folioPaidPaise = folio ? Number(folio.advancePaidPaise || 0) : Number(groupBooking?.advance_paid_paise || 0);
  const folioBalancePaise = folio
    ? Number(folio.balanceDuePaise ?? Math.max(0, folioTotalPaise - folioPaidPaise))
    : Math.max(0, folioTotalPaise - folioPaidPaise);

  const siblings = (stay as any).group_booking_id
    ? (siblingMap.get((stay as any).group_booking_id) || []).filter(rn => rn !== stay.room_number)
    : [];

  return {
    stayId: stay.id,
    roomId: stay.room_id,
    roomNumber: stay.room_number,
    roomTypeName: roomType?.name || "Standard Room",
    floor: room?.floor || 1,
    stayType: stay.stay_type === "hourly" ? "hourly" : "overnight",
    bookingSource,
    reservationId: stay.reservation_id ?? null,
    bookingReference: reservation?.booking_reference ?? onlineReq?.reference ?? null,
    groupBookingId: (stay as any).group_booking_id ?? null,
    siblingRoomNumbers: siblings,
    checkInDate: stay.check_in_date,
    checkOutDate: stay.check_out_date,
    checkInAt: (stay as any).check_in_at ?? stay.expected_check_in_at ?? null,
    expectedCheckOutAt: stay.expected_check_out_at ?? null,
    lateCheckoutTime: (stay as any).late_checkout_time ?? (stay as any).late_check_out_time ?? null,
    nights: Number((stay as any).nights ?? (stay.stay_type === "hourly" ? 0 : 1)),
    hoursBooked: stay.hours_booked ?? null,
    overdue: computeOverdueStatus(stay),
    isTodayCheckIn: isTodayCheckInMatch(
      stay.check_in_date,
      (stay as any).check_in_at ?? stay.expected_check_in_at ?? null,
      todayIst
    ),
    leadGuest,
    occupants,
    paxCount: Math.max(1, occupants.length),
    rentPerNightPaise: Number((stay as any).rent_per_night_paise ?? stay.rate_paise ?? 0),
    ratePaise: Number(stay.rate_paise ?? (stay as any).rent_per_night_paise ?? 0),
    discountValue: Number(stay.discount_value || 0),
    discountType: stay.discount_type ?? null,
    gstInclusive: Boolean((stay as any).gst_inclusive ?? stay.gst_mode === "inclusive"),
    gstRateMode,
    gstOverridePercent: explicitOverride,
    isWithoutGst,
    gstPercent: Number(
      isWithoutGst ? 0 : (folio?.roomGstPercent ?? (stay as any).gst_percent ?? 5)
    ),
    bedChargePaise: Number((stay as any).bed_charge_paise || 0),
    bedChargeMode: (stay as any).bed_charge_mode === "daily" ? "daily" : "one_time",
    otherChargePaise: Number((stay as any).other_charge_paise || 0),
    otherChargeMode: (stay as any).other_charge_mode === "daily" ? "daily" : "one_time",
    advancePaidPaise: Number(groupBooking?.advance_paid_paise || 0),
    paymentMode: groupBooking?.payment_mode ?? null,
    folioTotalPaise,
    folioPaidPaise,
    folioBalancePaise,
    remarks: (stay as any).remarks ?? stay.notes ?? null
  };
}

function buildGroupDto(gbId: string, todayIst: string = formatIstDateIso()): CheckedInGroupItemDTO | null {
  const detail = getGroupBookingDetail(gbId);
  const gb = detail.group as any;
  if (!["checked_in", "partly_checked_in"].includes(gb.status)) {
    return null;
  }

  let membersList: any[] = [];
  try {
    membersList = listGroupMembers(gb.id).members || [];
  } catch {
    membersList = [];
  }
  const memberByGuestOrName = new Map<string, any>();
  for (const m of membersList) {
    if (m.guest_id) memberByGuestOrName.set(`gid:${m.guest_id}`, m);
    if (m.full_name) memberByGuestOrName.set(`name:${String(m.full_name).trim().toLowerCase()}`, m);
  }

  const nonCancelledRooms = (detail.rooms || []).filter((r: any) => r.status !== "cancelled");
  const checkedInRooms = nonCancelledRooms.filter((r: any) => r.status === "checked_in");

  const rooms: CheckedInGroupRoomDTO[] = nonCancelledRooms.map((r: any) => ({
    roomLineId: r.id,
    roomId: r.room_id,
    roomNumber: r.room_number,
    roomTypeName: r.room_type_name || "Room",
    status: r.status,
    stayId: r.stay_id ?? null,
    checkInAt: r.check_in_at,
    checkOutAt: r.check_out_at,
    nights: Number(r.nights || 1),
    appliedRatePaise: Number(r.applied_rate_paise || 0),
    adultsCount: Number(r.adults_count || 1),
    childrenCount: Number(r.children_count || 0),
    extraBed: Boolean(r.extra_bed),
    extraBedChargePaise: Number(r.extra_bed_charge_paise || 0),
    isDriverRoom: Boolean(r.is_driver_room),
    roomNote: r.room_note ?? null
  }));

  const guests: CheckedInGroupGuestDTO[] = (detail.guests || []).map((gg: any) => {
    const linkedGuest = gg.guest_id ? db.findGuestById(gg.guest_id) : undefined;
    const matchedMember =
      (gg.guest_id ? memberByGuestOrName.get(`gid:${gg.guest_id}`) : undefined) ||
      memberByGuestOrName.get(`name:${String(gg.full_name || "").trim().toLowerCase()}`);

    const idNumberMasked =
      gg.id_number_masked ||
      linkedGuest?.id_number_masked ||
      matchedMember?.id_number_masked ||
      null;
    const verificationStatus =
      gg.id_verification_status && gg.id_verification_status !== "pending"
        ? gg.id_verification_status
        : matchedMember?.id_status && matchedMember.id_status !== "pending"
          ? matchedMember.id_status
          : idNumberMasked
            ? "verified"
            : "pending";

    return {
      id: gg.id,
      guestId: gg.guest_id ?? null,
      groupRoomId: gg.group_room_id ?? null,
      roomNumber: gg.room_number ?? null,
      fullName: gg.full_name || linkedGuest?.full_name || "Guest",
      mobile: gg.mobile ?? linkedGuest?.mobile ?? null,
      email: gg.email ?? linkedGuest?.email ?? null,
      dob: gg.dob ?? linkedGuest?.dob ?? null,
      age: gg.age ?? (linkedGuest?.age !== undefined && linkedGuest?.age !== null ? Number(linkedGuest.age) : null),
      guestCategory: gg.guest_category || "adult",
      relation: gg.relation ?? null,
      isLead: Boolean(gg.is_lead),
      isForeignNational: Boolean(gg.is_foreign_national),
      idType: gg.id_type ?? linkedGuest?.id_type ?? matchedMember?.id_type ?? null,
      idNumberMasked,
      idVerificationStatus: verificationStatus
    };
  });

  const gstRateMode: GstRateMode = normalizeGstRateMode(gb.gst_rate_mode, gb.gst_override_percent);
  const explicitOverride =
    gstRateMode !== "auto" ? parseGstOverridePercent(gstRateMode, gb.gst_override_percent) : null;
  const isWithoutGst = isWithoutGstMode(gstRateMode, explicitOverride);

  const totalPaxFromRooms = checkedInRooms.reduce(
    (sum: number, r: any) => sum + Number(r.adults_count || 0) + Number(r.children_count || 0),
    0
  );

  return {
    groupBookingId: gb.id,
    groupCode: gb.group_code || gb.id,
    groupName: gb.group_name || detail.leadGuest?.fullName || "Group Stay",
    purpose: gb.purpose || "other",
    source: gb.source || "walk_in",
    status: gb.status,
    billToType: gb.bill_to_type === "company" ? "company" : "lead_guest",
    company: detail.company
      ? {
          id: detail.company.id,
          name: detail.company.name,
          gstin: detail.company.gstin ?? null,
          billingAddress: detail.company.billing_address ?? null
        }
      : null,
    poNumber: gb.po_number ?? null,
    creditTermsDays: gb.credit_terms_days ?? null,
    checkInAt: gb.check_in_at,
    checkOutAt: gb.check_out_at,
    gstRateMode,
    gstOverridePercent: explicitOverride,
    isWithoutGst,
    notes: gb.notes ?? null,
    leadGuest: {
      guestId: detail.leadGuest?.id ?? gb.lead_guest_id ?? null,
      fullName: detail.leadGuest?.fullName || "Lead Guest",
      mobile: detail.leadGuest?.mobile || "",
      email: detail.leadGuest?.email ?? null,
      address: detail.leadGuest?.address ?? null
    },
    rooms,
    guests,
    checkedInRoomsCount: checkedInRooms.length,
    totalRoomLines: nonCancelledRooms.length,
    totalPax: Math.max(guests.length, totalPaxFromRooms, 1),
    isTodayCheckIn:
      isTodayCheckInMatch(null, gb.check_in_at, todayIst) ||
      checkedInRooms.some((r: any) => isTodayCheckInMatch(null, r.check_in_at, todayIst)),
    grandTotalPaise: Number(detail.pricing?.grandTotalPaise || 0),
    advancePaidPaise: Number(detail.pricing?.advancePaidPaise || gb.advance_paid_paise || 0),
    balanceDuePaise: Number(detail.pricing?.balanceDuePaise || 0)
  };
}

function buildTodayArrivals(todayIst: string, realGroupIds: Set<string>): TodayArrivalItemDTO[] {
  const arrivals: TodayArrivalItemDTO[] = [];
  const rooms = db.getRooms();
  const roomTypes = db.getRoomTypes();
  const roomMap = new Map(rooms.map(r => [r.id, r]));
  const rtMap = new Map(roomTypes.map(rt => [rt.id, rt]));

  const handledReservationIds = new Set<string>();
  const activeStayResIds = new Set<string>(
    (db.data.stays || [])
      .filter(s => s.status === "active" && (s as any).reservation_id)
      .map(s => String((s as any).reservation_id))
  );

  // 1. Scheduled Individual Reservations arriving today (not yet checked in)
  for (const r of db.getReservations() as any[]) {
    if (r.is_test) continue;
    if (!["confirmed", "held"].includes(String(r.status || "").toLowerCase())) continue;
    const isGroupShadow =
      (r.group_booking_id && realGroupIds.has(r.group_booking_id)) ||
      (db.data.groupBookings || []).some(
        (g: any) => realGroupIds.has(g.id) && (g.reservation_id === r.id || (r.booking_reference && g.group_code === r.booking_reference))
      );
    if (isGroupShadow) continue;

    const rRooms = (db.getReservationRooms() || []).filter(
      rr => rr.reservation_id === r.id && ["confirmed", "held"].includes(String(rr.status || "").toLowerCase())
    );
    const matchingRooms = rRooms.filter(rr => String(rr.check_in_date || "").slice(0, 10) === todayIst);
    if (matchingRooms.length === 0 && String(r.check_in_date || "").slice(0, 10) !== todayIst) continue;
    if (activeStayResIds.has(r.id)) continue;

    handledReservationIds.add(r.id);
    const targetLines = matchingRooms.length > 0 ? matchingRooms : rRooms;
    const firstLine = targetLines[0];
    const firstRoomObj = firstLine ? roomMap.get(firstLine.room_id) : undefined;
    const firstRtObj = firstRoomObj ? rtMap.get(firstRoomObj.room_type_id) : undefined;
    const guest = r.guest_id ? db.findGuestById(r.guest_id) : undefined;

    const roomNumbers = targetLines
      .map(rr => roomMap.get(rr.room_id)?.room_number)
      .filter(Boolean) as string[];
    const roomTypeNames = [
      ...new Set(
        targetLines
          .map(rr => {
            const rm = roomMap.get(rr.room_id);
            return rm ? rtMap.get(rm.room_type_id)?.name : undefined;
          })
          .filter(Boolean)
      )
    ] as string[];

    const checkInDate = String(firstLine?.check_in_date || r.check_in_date || todayIst).slice(0, 10);
    const checkOutDate = String(firstLine?.check_out_date || r.check_out_date || todayIst).slice(0, 10);
    const nights =
      checkOutDate > checkInDate
        ? Math.max(1, Math.round((new Date(checkOutDate).getTime() - new Date(checkInDate).getTime()) / 86400000))
        : 1;
    const ratePaise = Number(firstLine?.rate_per_night_paise ?? (firstLine as any)?.rate_paise ?? firstRtObj?.base_rate_paise ?? 250000);
    const adults = Number(r.adults_count || 2);
    const children = Number(r.children_count || 0);
    const gstMode = normalizeGstRateMode((firstLine as any)?.gst_rate_mode || r.gst_rate_mode, (firstLine as any)?.gst_override_percent);

    arrivals.push({
      id: `arr_res_${r.id}`,
      kind: "individual",
      guestName: guest?.full_name || "Guest",
      mobile: guest?.mobile || "",
      email: guest?.email ?? null,
      bookingReference: r.booking_reference || r.id.slice(-8),
      reservationId: r.id,
      assignedRoomId: firstLine?.room_id ?? null,
      roomTypeId: firstRoomObj?.room_type_id ?? null,
      roomNumbers: roomNumbers.length > 0 ? roomNumbers : ["Unassigned"],
      roomTypeNames: roomTypeNames.length > 0 ? roomTypeNames : ["Standard Room"],
      checkInDate,
      checkOutDate,
      checkInTime: (firstLine as any)?.check_in_time || "12:00",
      checkOutTime: (firstLine as any)?.check_out_time || "09:30",
      nights,
      paxCount: Math.max(1, adults + children),
      adultsCount: adults,
      childrenCount: children,
      status: String(r.status || "confirmed"),
      source: String(r.source || "reception"),
      ratePerNightPaise: ratePaise,
      gstRateMode: gstMode,
      gstRatePercent: firstLine?.gst_rate_percent ?? 5,
      advancePaidPaise: Number(r.advancePaidPaise ?? r.advance_paid_paise ?? 0),
      estimatedTotalPaise: targetLines.reduce((sum, l) => sum + Number(l.rate_per_night_paise || ratePaise) * nights, 0) || ratePaise * nights
    });
  }

  // 2. Scheduled Group Bookings arriving today (confirmed, tentative, or partly_checked_in with pending rooms today)
  for (const gb of (db.data.groupBookings || []) as any[]) {
    if (!realGroupIds.has(gb.id) || gb.is_test) continue;
    if (!["confirmed", "tentative", "partly_checked_in"].includes(gb.status)) continue;
    if (gb.reservation_id) handledReservationIds.add(gb.reservation_id);

    const lines = (db.data.groupRooms || []).filter(
      (r: any) => r.group_booking_id === gb.id && r.status !== "cancelled"
    );
    const pendingLines = lines.filter((r: any) => r.status !== "checked_in" && r.status !== "checked_out");
    if (pendingLines.length === 0) continue;

    const startsToday =
      isTodayCheckInMatch(null, gb.check_in_at, todayIst) ||
      pendingLines.some((r: any) => isTodayCheckInMatch(null, r.check_in_at, todayIst));
    if (!startsToday) continue;

    let detail: any = null;
    try {
      detail = getGroupBookingDetail(gb.id);
    } catch {
      detail = null;
    }

    const checkInDate = formatIstDateIso(gb.check_in_at || todayIst);
    const checkOutDate = formatIstDateIso(gb.check_out_at || todayIst);
    const nights =
      checkOutDate > checkInDate
        ? Math.max(1, Math.round((new Date(checkOutDate).getTime() - new Date(checkInDate).getTime()) / 86400000))
        : 1;
    const totalAdults = pendingLines.reduce((s: number, r: any) => s + Number(r.adults_count || 1), 0);
    const totalChildren = pendingLines.reduce((s: number, r: any) => s + Number(r.children_count || 0), 0);

    arrivals.push({
      id: `arr_grp_${gb.id}`,
      kind: "group",
      guestName: gb.group_name || detail?.leadGuest?.fullName || "Group Booking",
      mobile: detail?.leadGuest?.mobile || "",
      email: detail?.leadGuest?.email ?? null,
      bookingReference: gb.group_code || gb.id,
      groupBookingId: gb.id,
      reservationId: gb.reservation_id ?? null,
      roomNumbers: pendingLines.map((r: any) => String(r.room_number || "")).filter(Boolean),
      roomTypeNames: [...new Set(pendingLines.map((r: any) => String(r.room_type_name || "Room")))] as string[],
      checkInDate,
      checkOutDate,
      checkInTime: String(gb.check_in_at || "").includes("T") ? String(gb.check_in_at).slice(11, 16) : "12:00",
      nights,
      paxCount: Math.max(1, totalAdults + totalChildren),
      adultsCount: Math.max(1, totalAdults),
      childrenCount: Math.max(0, totalChildren),
      status: gb.status,
      source: gb.source || "group",
      ratePerNightPaise: Number(pendingLines[0]?.applied_rate_paise || 250000),
      advancePaidPaise: Number(detail?.pricing?.advancePaidPaise ?? gb.advance_paid_paise ?? 0),
      estimatedTotalPaise: Number(detail?.pricing?.grandTotalPaise || 0),
      alreadyCheckedInRooms: lines.filter((r: any) => r.status === "checked_in").map((r: any) => String(r.room_number)),
      pendingRoomNumbers: pendingLines.map((r: any) => String(r.room_number))
    });
  }

  // 3. Online Booking Requests scheduled for today not already backed by a handled reservation
  for (const obr of (db.data.onlineBookingRequests || []) as any[]) {
    if (obr.is_test) continue;
    if (!["new", "pending", "accepted", "ready_for_arrival", "id_pending", "confirmed"].includes(String(obr.status || ""))) {
      continue;
    }
    if (String(obr.check_in_date || "").slice(0, 10) !== todayIst) continue;
    if (obr.assigned_reservation_id && (handledReservationIds.has(obr.assigned_reservation_id) || activeStayResIds.has(obr.assigned_reservation_id))) {
      continue;
    }

    const assignedRoom = obr.assigned_room_id
      ? roomMap.get(obr.assigned_room_id)
      : obr.suggested_room_id
        ? roomMap.get(obr.suggested_room_id)
        : undefined;
    const reqType = obr.requested_room_type_id ? rtMap.get(obr.requested_room_type_id) : undefined;
    const checkInDate = String(obr.check_in_date || todayIst).slice(0, 10);
    const checkOutDate = String(obr.check_out_date || todayIst).slice(0, 10);
    const nights =
      checkOutDate > checkInDate
        ? Math.max(1, Math.round((new Date(checkOutDate).getTime() - new Date(checkInDate).getTime()) / 86400000))
        : 1;

    arrivals.push({
      id: `arr_obr_${obr.id}`,
      kind: "online",
      guestName: obr.guest_name || "Online Guest",
      mobile: obr.guest_mobile || "",
      email: obr.guest_email ?? null,
      bookingReference: obr.reference || obr.id.slice(-8),
      onlineBookingId: obr.id,
      reservationId: obr.assigned_reservation_id ?? null,
      assignedRoomId: assignedRoom?.id ?? null,
      roomTypeId: obr.requested_room_type_id ?? assignedRoom?.room_type_id ?? null,
      roomNumbers: assignedRoom ? [assignedRoom.room_number] : ["Unassigned"],
      roomTypeNames: [reqType?.name || "Room"],
      checkInDate,
      checkOutDate,
      checkInTime: "12:00",
      nights,
      paxCount: Math.max(1, Number(obr.adults_count || 2) + Number(obr.children_count || 0)),
      adultsCount: Number(obr.adults_count || 2),
      childrenCount: Number(obr.children_count || 0),
      status: String(obr.status || "new"),
      source: String(obr.source || "website"),
      ratePerNightPaise: Number(obr.quoted_base_rate_paise || reqType?.base_rate_paise || 250000),
      advancePaidPaise: Number(obr.advance_paid_paise || 0),
      estimatedTotalPaise: Number(obr.quoted_total_paise || 0)
    });
  }

  return arrivals.sort((a, b) => a.guestName.localeCompare(b.guestName));
}

export function listCheckedInGuests(filters?: {
  type?: "all" | "individual" | "group" | "today";
  q?: string;
}): CheckedInListResponseDTO {
  if (db.reconcileGroupBookingStatuses()) {
    db.save();
  }

  const todayIst = formatIstDateIso();
  const realGroupIds = getRealGroupIds();
  const groupStayIds = new Set<string>();
  const allGroups: CheckedInGroupItemDTO[] = [];

  for (const gb of (db.data.groupBookings || []) as any[]) {
    if (!realGroupIds.has(gb.id)) continue;
    if (["checked_in", "partly_checked_in"].includes(gb.status)) {
      const dto = buildGroupDto(gb.id, todayIst);
      if (dto) {
        allGroups.push(dto);
        for (const r of dto.rooms) {
          if (r.stayId) groupStayIds.add(r.stayId);
        }
      }
    }
    // Also mark any active stay linked directly to a real groupBooking ID
    for (const s of db.data.stays as any[]) {
      if (s.status === "active" && s.group_booking_id === gb.id) {
        groupStayIds.add(s.id);
      }
    }
  }

  const individualActiveStays = db.data.stays.filter(
    s =>
      s.status === "active" &&
      !groupStayIds.has(s.id) &&
      (!(s as any).group_booking_id || !realGroupIds.has((s as any).group_booking_id))
  );

  // Track sibling rooms sharing a synthetic multi-room walk-in group_booking_id
  const siblingMap = new Map<string, string[]>();
  for (const s of individualActiveStays) {
    const gid = (s as any).group_booking_id;
    if (!gid) continue;
    const arr = siblingMap.get(gid) || [];
    arr.push(s.room_number);
    siblingMap.set(gid, arr);
  }

  const allIndividual = individualActiveStays
    .map(s => buildIndividualDto(s, siblingMap, todayIst))
    .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));

  allGroups.sort((a, b) => b.checkInAt.localeCompare(a.checkInAt));
  const allTodayArrivals = buildTodayArrivals(todayIst, realGroupIds);

  const totalGroupRoomsCheckedIn = allGroups.reduce((sum, g) => sum + g.checkedInRoomsCount, 0);
  const groupOverdueCount = allGroups.filter(g => {
    const outMs = Date.parse(String(g.checkOutAt || ""));
    return !Number.isNaN(outMs) && Date.now() > outMs;
  }).length;

  const todayCheckedInCount =
    allIndividual.filter(i => i.isTodayCheckIn).length +
    allGroups.filter(g => g.isTodayCheckIn).length;

  const summary = {
    totalActiveStays: allIndividual.length + totalGroupRoomsCheckedIn,
    individualCount: allIndividual.length,
    groupCount: allGroups.length,
    totalGroupRoomsCheckedIn,
    totalGuestsInHouse:
      allIndividual.reduce((sum, i) => sum + i.paxCount, 0) +
      allGroups.reduce((sum, g) => sum + g.totalPax, 0),
    overdueCount: allIndividual.filter(i => i.overdue).length + groupOverdueCount,
    withoutGstCount:
      allIndividual.filter(i => i.isWithoutGst).length +
      allGroups.filter(g => g.isWithoutGst).length,
    todayIstDate: todayIst,
    todayCheckedInCount,
    todayPendingArrivalsCount: allTodayArrivals.length
  };

  const q = (filters?.q || "").trim().toLowerCase();
  const type = filters?.type || "all";

  const matchesQueryIndividual = (item: CheckedInIndividualItemDTO) => {
    if (!q) return true;
    return (
      item.roomNumber.toLowerCase().includes(q) ||
      item.roomTypeName.toLowerCase().includes(q) ||
      (item.bookingReference || "").toLowerCase().includes(q) ||
      (item.remarks || "").toLowerCase().includes(q) ||
      item.occupants.some(
        o =>
          o.fullName.toLowerCase().includes(q) ||
          o.mobile.toLowerCase().includes(q) ||
          (o.email || "").toLowerCase().includes(q) ||
          (o.idNumberMasked || "").toLowerCase().includes(q)
      )
    );
  };

  const matchesQueryGroup = (item: CheckedInGroupItemDTO) => {
    if (!q) return true;
    return (
      item.groupCode.toLowerCase().includes(q) ||
      item.groupName.toLowerCase().includes(q) ||
      item.leadGuest.fullName.toLowerCase().includes(q) ||
      item.leadGuest.mobile.toLowerCase().includes(q) ||
      (item.company?.name || "").toLowerCase().includes(q) ||
      (item.notes || "").toLowerCase().includes(q) ||
      item.rooms.some(r => r.roomNumber.toLowerCase().includes(q)) ||
      item.guests.some(
        g =>
          g.fullName.toLowerCase().includes(q) ||
          (g.mobile || "").toLowerCase().includes(q) ||
          (g.idNumberMasked || "").toLowerCase().includes(q)
      )
    );
  };

  const matchesQueryArrival = (item: TodayArrivalItemDTO) => {
    if (!q) return true;
    return (
      item.guestName.toLowerCase().includes(q) ||
      item.mobile.toLowerCase().includes(q) ||
      (item.bookingReference || "").toLowerCase().includes(q) ||
      item.roomNumbers.some(rn => rn.toLowerCase().includes(q))
    );
  };

  const indivBase = type === "today" ? allIndividual.filter(i => i.isTodayCheckIn) : allIndividual;
  const groupBase = type === "today" ? allGroups.filter(g => g.isTodayCheckIn) : allGroups;

  return {
    summary,
    individual: type === "group" ? [] : indivBase.filter(matchesQueryIndividual),
    groups: type === "individual" ? [] : groupBase.filter(matchesQueryGroup),
    todayArrivals: allTodayArrivals.filter(matchesQueryArrival)
  };
}

function resolveUpdatedAge(input: UpdateCheckedInGuestInput, refDate: string, existing?: GuestRecord): number | null {
  if (input.dob && String(input.dob).trim()) {
    const computed = calculateAgeFromDob(String(input.dob).trim(), refDate);
    if (computed !== null) return computed;
  }
  if (input.age !== undefined && input.age !== null && String(input.age).trim() !== "") {
    const n = Number(input.age);
    if (!Number.isNaN(n) && n >= 0 && n <= 130) return Math.floor(n);
  }
  if (existing && existing.age !== undefined && existing.age !== null && existing.age !== "") {
    const n = Number(existing.age);
    if (!Number.isNaN(n)) return n;
  }
  return null;
}

export function updateCheckedInIndividualStay(
  stayId: string,
  payload: UpdateCheckedInStayPayload,
  staffUserId: string,
  userRole: string
): CheckedInIndividualItemDTO {
  const stay = db.data.stays.find(s => s.id === stayId) as any;
  if (!stay) {
    const err: any = new Error("Active stay not found.");
    err.statusCode = 404;
    throw err;
  }
  if (stay.status !== "active") {
    throw new Error(`Cannot edit stay '${stayId}' because its status is '${stay.status}'.`);
  }

  const realGroupIds = getRealGroupIds();
  if (stay.group_booking_id && realGroupIds.has(stay.group_booking_id)) {
    throw new Error("This room belongs to a Group Booking. Please edit it using the Group Booking editor.");
  }

  const now = new Date().toISOString();
  const siblingMap = new Map<string, string[]>();
  if (stay.group_booking_id) {
    const sibs = db.data.stays
      .filter(s => s.status === "active" && (s as any).group_booking_id === stay.group_booking_id)
      .map(s => s.room_number);
    siblingMap.set(stay.group_booking_id, sibs);
  }

  const beforeSnapshot = buildIndividualDto(stay, siblingMap);

  // 1. Validate & update guests / occupants if supplied
  if (payload.guests !== undefined) {
    if (!Array.isArray(payload.guests) || payload.guests.length === 0) {
      throw new Error("At least one checked-in guest is required for the room.");
    }

    const minorOverride = Boolean(payload.minorOverrideReason && payload.minorOverrideReason.trim());
    const guardianContact = (payload.minorGuardianContact || "").trim();

    let leadCount = 0;
    let minorCount = 0;
    let adultCount = 0;
    let adultWithIdCount = 0;

    const existingOccRows = (db.data.stayOccupants || []).filter(o => o.stay_id === stay.id);

    const validatedEntries = payload.guests.map((gInput, idx) => {
      const fullName = String(gInput.fullName || "").trim();
      const mobile = String(gInput.mobile || "").trim();
      if (!fullName) {
        throw new Error(`Guest #${idx + 1} full name is required.`);
      }
      const roleNormalized = String(gInput.role || (idx === 0 ? "Lead" : "Guest")).trim() || "Guest";
      const isLead = roleNormalized.toLowerCase() === "lead";
      if (isLead) {
        leadCount++;
        if (!mobile) {
          throw new Error("Lead guest mobile number is required.");
        }
      }

      const existingOcc =
        (gInput.occupantId ? existingOccRows.find(o => o.id === gInput.occupantId) : undefined) ||
        (gInput.guestId ? existingOccRows.find(o => o.guest_id === gInput.guestId) : undefined);
      const existingGuest =
        (existingOcc ? db.findGuestById(existingOcc.guest_id) : undefined) ||
        (gInput.guestId ? db.findGuestById(gInput.guestId) : undefined);

      const newIdRaw = gInput.idNumber && !isMaskedIdInput(gInput.idNumber) ? gInput.idNumber.trim() : "";
      const existingWasAadhaar = Boolean(existingGuest?.id_type && /aadhaa?r|uidai/i.test(existingGuest.id_type));
      if (newIdRaw && isAadhaarDisallowed(gInput.idType, newIdRaw)) {
        throw new Error("Aadhaar card is not accepted per hotel ID policy. Please use Passport, Driving License, or Voter ID.");
      }
      if (!existingWasAadhaar && gInput.idType && /aadhaa?r|uidai/i.test(gInput.idType)) {
        throw new Error("Aadhaar card is not accepted per hotel ID policy. Please use Passport, Driving License, or Voter ID.");
      }

      const age = resolveUpdatedAge(gInput, stay.check_in_date, existingGuest);
      const isMinor = age !== null && age < 18;
      if (isLead && isMinor) {
        throw new Error(`Guest '${fullName}' is under 18 (age ${age}). A minor cannot be the Lead guest.`);
      }
      if (isMinor) {
        minorCount++;
      } else {
        adultCount++;
        const rawNewId = gInput.idNumber && !isMaskedIdInput(gInput.idNumber) ? gInput.idNumber.trim() : "";
        if (
          rawNewId ||
          existingGuest?.id_number_masked ||
          existingGuest?.id_number_encrypted ||
          existingGuest?.id_photo_cropped_url ||
          existingGuest?.id_photo_original_url
        ) {
          adultWithIdCount++;
        }
      }

      return { gInput, fullName, mobile, role: isLead ? "Lead" : roleNormalized, isLead, age, isMinor, existingOcc, existingGuest };
    });

    if (leadCount === 0) {
      if (validatedEntries[0].isMinor) {
        throw new Error("The first/lead guest cannot be a minor (< 18).");
      }
      validatedEntries[0].role = "Lead";
      validatedEntries[0].isLead = true;
      if (!validatedEntries[0].mobile) {
        throw new Error("Lead guest mobile number is required.");
      }
    } else if (leadCount > 1) {
      throw new Error("Only one guest can be marked as Lead Guest.");
    }

    if (minorCount > 0 && adultCount === 0) {
      if (!minorOverride || !guardianContact || !["owner", "manager"].includes(userRole.toLowerCase())) {
        throw new Error("All guests cannot be under 18 without Owner/Manager override and verified guardian contact.");
      }
    }
    if (minorCount > 0 && adultWithIdCount === 0 && !minorOverride) {
      throw new Error("A room containing a minor must include at least one adult with ID details.");
    }

    const updatedOccupants: typeof db.data.stayOccupants = [];
    let resolvedLeadGuest: GuestRecord | null = null;

    for (const item of validatedEntries) {
      const { gInput, fullName, mobile, role, isLead, age, isMinor, existingOcc, existingGuest } = item;
      const rawIdInput = gInput.idNumber && !isMaskedIdInput(gInput.idNumber) ? gInput.idNumber.trim() : null;

      let targetGuest: GuestRecord | undefined;
      if (existingGuest) {
        const identityChanged =
          existingGuest.full_name.trim().toLowerCase() !== fullName.toLowerCase() ||
          existingGuest.mobile.trim() !== mobile;
        const sharedElsewhere = db.isGuestReferencedElsewhere(existingGuest.id, {
          reservationId: stay.reservation_id || undefined,
          groupBookingId: stay.group_booking_id || undefined
        });

        if (identityChanged && sharedElsewhere) {
          // Fork a dedicated guest record for this active stay so past invoices are preserved
          targetGuest = {
            id: `gst_${crypto.randomUUID()}`,
            full_name: fullName,
            mobile,
            email: gInput.email !== undefined ? (gInput.email?.trim() || null) : existingGuest.email ?? null,
            dob: gInput.dob !== undefined ? (gInput.dob || null) : existingGuest.dob ?? null,
            age,
            gender: gInput.gender !== undefined ? (gInput.gender || null) : existingGuest.gender ?? null,
            nationality: gInput.nationality !== undefined ? (gInput.nationality || "Indian") : existingGuest.nationality ?? "Indian",
            address: gInput.address !== undefined ? (gInput.address?.trim() || null) : (existingGuest as any).address ?? null,
            id_type: gInput.idType !== undefined ? (gInput.idType || null) : existingGuest.id_type ?? null,
            id_number_masked: rawIdInput ? maskIdNumber(rawIdInput) : existingGuest.id_number_masked ?? null,
            id_number_encrypted: rawIdInput ? encryptSensitiveField(rawIdInput) : existingGuest.id_number_encrypted ?? null,
            id_photo_cropped_url: existingGuest.id_photo_cropped_url ?? null,
            id_photo_original_url: existingGuest.id_photo_original_url ?? null,
            is_under_18: isMinor,
            linked_adult_guest_name:
              gInput.linkedAdultGuestName !== undefined
                ? (gInput.linkedAdultGuestName?.trim() || null)
                : existingGuest.linked_adult_guest_name ?? null,
            visits_count: 1,
            created_at: now
          };
          db.insertGuest(targetGuest);
        } else {
          targetGuest = existingGuest;
          targetGuest.full_name = fullName;
          targetGuest.mobile = mobile;
          if (gInput.email !== undefined) targetGuest.email = gInput.email?.trim() || null;
          if (gInput.dob !== undefined) targetGuest.dob = gInput.dob || null;
          if (age !== null) targetGuest.age = age;
          if (gInput.gender !== undefined) targetGuest.gender = gInput.gender || null;
          if (gInput.nationality !== undefined) targetGuest.nationality = gInput.nationality || "Indian";
          if (gInput.address !== undefined) (targetGuest as any).address = gInput.address?.trim() || null;
          if (gInput.idType !== undefined) targetGuest.id_type = gInput.idType || null;
          if (rawIdInput) {
            targetGuest.id_type = gInput.idType || targetGuest.id_type || "ID Document";
            targetGuest.id_number_masked = maskIdNumber(rawIdInput);
            targetGuest.id_number_encrypted = encryptSensitiveField(rawIdInput);
          }
          targetGuest.is_under_18 = isMinor;
          if (gInput.linkedAdultGuestName !== undefined) {
            targetGuest.linked_adult_guest_name = gInput.linkedAdultGuestName?.trim() || null;
          }
        }
      } else {
        const matched = mobile ? db.findGuestByMobileAndName(mobile, fullName) : undefined;
        if (matched) {
          targetGuest = matched;
          if (gInput.email !== undefined) targetGuest.email = gInput.email?.trim() || null;
          if (gInput.dob !== undefined) targetGuest.dob = gInput.dob || null;
          if (age !== null) targetGuest.age = age;
          if (gInput.gender !== undefined) targetGuest.gender = gInput.gender || null;
          if (gInput.nationality !== undefined) targetGuest.nationality = gInput.nationality || "Indian";
          if (gInput.address !== undefined) (targetGuest as any).address = gInput.address?.trim() || null;
          if (rawIdInput) {
            targetGuest.id_type = gInput.idType || targetGuest.id_type || "ID Document";
            targetGuest.id_number_masked = maskIdNumber(rawIdInput);
            targetGuest.id_number_encrypted = encryptSensitiveField(rawIdInput);
          } else if (gInput.idType !== undefined) {
            targetGuest.id_type = gInput.idType || null;
          }
          targetGuest.is_under_18 = isMinor;
          targetGuest.linked_adult_guest_name = gInput.linkedAdultGuestName?.trim() || null;
        } else {
          targetGuest = {
            id: `gst_${crypto.randomUUID()}`,
            full_name: fullName,
            mobile,
            email: gInput.email?.trim() || null,
            dob: gInput.dob || null,
            age,
            gender: gInput.gender || null,
            nationality: gInput.nationality || "Indian",
            address: gInput.address?.trim() || null,
            id_type: rawIdInput ? (gInput.idType || "ID Document") : (gInput.idType || null),
            id_number_masked: rawIdInput ? maskIdNumber(rawIdInput) : null,
            id_number_encrypted: rawIdInput ? encryptSensitiveField(rawIdInput) : null,
            id_photo_cropped_url: null,
            id_photo_original_url: null,
            is_under_18: isMinor,
            linked_adult_guest_name: gInput.linkedAdultGuestName?.trim() || null,
            visits_count: 1,
            created_at: now
          };
          db.insertGuest(targetGuest);
        }
      }

      if (isLead) {
        resolvedLeadGuest = targetGuest;
      }

      updatedOccupants.push({
        id: existingOcc?.id || `occ_${crypto.randomUUID()}`,
        stay_id: stay.id,
        guest_id: targetGuest.id,
        role,
        dob: targetGuest.dob || null,
        is_under_18: isMinor,
        linked_adult_guest_name: targetGuest.linked_adult_guest_name || null
      });
    }

    db.data.stayOccupants = [
      ...(db.data.stayOccupants || []).filter(o => o.stay_id !== stay.id),
      ...updatedOccupants
    ];

    if (resolvedLeadGuest) {
      stay.lead_guest_id = resolvedLeadGuest.id;
      stay.lead_guest_name = resolvedLeadGuest.full_name;
      stay.lead_mobile = resolvedLeadGuest.mobile;

      if (stay.group_booking_id) {
        const gb = (db.data.groupBookings || []).find((g: any) => g.id === stay.group_booking_id) as any;
        if (gb && !gb.group_code) {
          gb.lead_guest_id = resolvedLeadGuest.id;
        }
      }
      if (stay.reservation_id) {
        const linkedRes = db.findReservationById(stay.reservation_id);
        if (linkedRes) {
          linkedRes.guest_id = resolvedLeadGuest.id;
        }
      }
    }
  }

  // 2. Check-Out Date / Time Edits
  if (payload.checkOutDate !== undefined || payload.checkOutTime !== undefined) {
    if (stay.stay_type === "hourly") {
      throw new Error("Use the Hourly Extend or Convert to Overnight option to modify an hourly stay schedule.");
    }

    const nextOutDate = payload.checkOutDate ? String(payload.checkOutDate).slice(0, 10) : stay.check_out_date;
    if (!nextOutDate || nextOutDate <= stay.check_in_date) {
      throw new Error("Check-out date must be after the check-in date.");
    }

    if (nextOutDate !== stay.check_out_date) {
      const free = db.isRoomAvailableForStay(
        stay.room_id,
        stay.check_in_date,
        nextOutDate,
        stay.reservation_id || null,
        null,
        {
          excludeStayId: stay.id,
          excludeGroupBookingId: stay.group_booking_id || null
        }
      );
      if (!free) {
        const err: any = new Error(
          `Room ${stay.room_number} has another overlapping reservation for ${stay.check_in_date} to ${nextOutDate}.`
        );
        err.statusCode = 409;
        throw err;
      }
    }

    const stdOut = db.getSettingValue<string>("standard_checkout_time", "09:30");
    const nextOutTime = payload.checkOutTime || stay.late_checkout_time || stdOut;
    const inMs = new Date(`${stay.check_in_date}T00:00:00Z`).getTime();
    const outMs = new Date(`${nextOutDate}T00:00:00Z`).getTime();
    const nights = Math.max(1, Math.round((outMs - inMs) / (1000 * 60 * 60 * 24)));

    stay.check_out_date = nextOutDate;
    stay.nights = nights;
    stay.expected_check_out_at = new Date(`${nextOutDate}T${nextOutTime}:00+05:30`).toISOString();
    if (payload.checkOutTime !== undefined) {
      stay.late_checkout_time = payload.checkOutTime || null;
      stay.late_check_out_time = payload.checkOutTime || null;
    }

    if (stay.reservation_id) {
      const linkedRes = db.findReservationById(stay.reservation_id);
      if (linkedRes) {
        linkedRes.check_out_date = nextOutDate;
      }
      for (const rr of (db.data.reservationRooms || []).filter(
        r => r.reservation_id === stay.reservation_id && r.room_id === stay.room_id
      )) {
        rr.check_out_date = nextOutDate;
      }
    }
  }

  // 3. Tariff Override (Owner/Manager only)
  if (payload.rentPerNightPaise !== undefined) {
    const newRatePaise = Math.max(0, Math.round(Number(payload.rentPerNightPaise)));
    const curRatePaise = Number(stay.rent_per_night_paise ?? stay.rate_paise ?? 0);
    if (newRatePaise !== curRatePaise) {
      if (!["owner", "manager"].includes(userRole.toLowerCase())) {
        const err: any = new Error("Only Owner or Manager can edit room tariff after check-in.");
        err.statusCode = 403;
        throw err;
      }
      if (!payload.priceReason || !payload.priceReason.trim()) {
        throw new Error("A reason is required when changing room tariff.");
      }
      db.updateStayPrice(stay.id, newRatePaise, payload.priceReason.trim(), staffUserId);
    }
  }

  // 4. GST Option (`With GST` vs `Without GST`), Extras, Discount, Remarks
  if (payload.gstRateMode !== undefined || payload.gstOverridePercent !== undefined) {
    const effectiveMode = normalizeGstRateMode(
      payload.gstRateMode ?? stay.gst_rate_mode ?? "auto",
      payload.gstOverridePercent
    );
    const effectiveOverride =
      effectiveMode !== "auto" ? parseGstOverridePercent(effectiveMode, payload.gstOverridePercent) : null;
    stay.gst_rate_mode = effectiveMode;
    stay.gst_override_percent = effectiveMode === "auto" ? null : effectiveOverride;
    const ratePaise = Number(stay.rent_per_night_paise ?? stay.rate_paise ?? 0);
    stay.gst_percent = isWithoutGstMode(effectiveMode, effectiveOverride)
      ? 0
      : effectiveOverride !== null
        ? effectiveOverride
        : db.getEffectiveTaxRate(stay.stay_type === "hourly" ? "hourly_stay" : "room_accommodation", ratePaise);
  }

  if (payload.gstInclusive !== undefined) {
    stay.gst_inclusive = Boolean(payload.gstInclusive);
    stay.gst_mode = stay.gst_inclusive ? "inclusive" : "exclusive";
  }
  if (payload.bedChargePaise !== undefined) {
    stay.bed_charge_paise = Math.max(0, Math.round(Number(payload.bedChargePaise) || 0));
  }
  if (payload.bedChargeMode !== undefined) {
    stay.bed_charge_mode = payload.bedChargeMode === "daily" ? "daily" : "one_time";
  }
  if (payload.otherChargePaise !== undefined) {
    stay.other_charge_paise = Math.max(0, Math.round(Number(payload.otherChargePaise) || 0));
  }
  if (payload.otherChargeMode !== undefined) {
    stay.other_charge_mode = payload.otherChargeMode === "daily" ? "daily" : "one_time";
  }
  if (payload.discountValue !== undefined) {
    stay.discount_value = Math.max(0, Number(payload.discountValue) || 0);
  }
  if (payload.discountType !== undefined) {
    stay.discount_type = payload.discountType;
  }
  if (payload.remarks !== undefined) {
    const cleanRemarks = payload.remarks ? String(payload.remarks).trim() : null;
    stay.remarks = cleanRemarks;
    stay.notes = cleanRemarks;
  }

  stay.updated_at = now;
  const afterSnapshot = buildIndividualDto(stay, siblingMap);

  logAudit({
    userId: staffUserId,
    action: "stay:checked_in_edited",
    entityType: "stay",
    entityId: stay.id,
    beforeState: {
      roomNumber: beforeSnapshot.roomNumber,
      leadName: beforeSnapshot.leadGuest?.fullName,
      leadMobile: beforeSnapshot.leadGuest?.mobile,
      checkOutDate: beforeSnapshot.checkOutDate,
      gstRateMode: beforeSnapshot.gstRateMode,
      rentPerNightPaise: beforeSnapshot.rentPerNightPaise,
      bedChargePaise: beforeSnapshot.bedChargePaise,
      otherChargePaise: beforeSnapshot.otherChargePaise,
      remarks: beforeSnapshot.remarks
    },
    afterState: {
      roomNumber: afterSnapshot.roomNumber,
      leadName: afterSnapshot.leadGuest?.fullName,
      leadMobile: afterSnapshot.leadGuest?.mobile,
      checkOutDate: afterSnapshot.checkOutDate,
      gstRateMode: afterSnapshot.gstRateMode,
      rentPerNightPaise: afterSnapshot.rentPerNightPaise,
      bedChargePaise: afterSnapshot.bedChargePaise,
      otherChargePaise: afterSnapshot.otherChargePaise,
      remarks: afterSnapshot.remarks
    },
    reason: payload.editReason?.trim() || payload.priceReason?.trim() || "Edited checked-in guest/stay details"
  });

  db.save();
  return afterSnapshot;
}

export function getCheckedInRoomCountEstimate(): number {
  const realGroupIds = getRealGroupIds();
  const groupStayIds = new Set<string>();
  let groupRoomsCheckedIn = 0;

  for (const gb of (db.data.groupBookings || []) as any[]) {
    if (!realGroupIds.has(gb.id)) continue;
    if (["checked_in", "partly_checked_in"].includes(gb.status)) {
      const rooms = (db.data.groupRooms || []).filter(
        (r: any) => r.group_booking_id === gb.id && r.status === "checked_in"
      );
      groupRoomsCheckedIn += rooms.length;
      for (const r of rooms) {
        if (r.stay_id) groupStayIds.add(r.stay_id);
      }
    }
    for (const s of db.data.stays as any[]) {
      if (s.status === "active" && s.group_booking_id === gb.id) {
        groupStayIds.add(s.id);
      }
    }
  }

  const indivActive = db.data.stays.filter(
    s =>
      s.status === "active" &&
      !groupStayIds.has(s.id) &&
      (!(s as any).group_booking_id || !realGroupIds.has((s as any).group_booking_id))
  ).length;

  return indivActive + groupRoomsCheckedIn;
}

export const __istOffsetDebug = IST_OFFSET_MS;
