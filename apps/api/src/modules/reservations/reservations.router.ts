import { Router, Request, Response } from "express";
import { db, GuestRecord } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import {
  buildTaxBreakdownFromInvoice,
  convertPaiseToWords,
  PermissionCode,
  PrintFormat,
  PrintInvoiceData,
  PrintInvoiceItem,
  QuoteResponse,
  normalizeGstRateMode,
  parseGstOverridePercent,
  resolveAccommodationGstRateFromTariff,
  splitGstAmount,
  isWithoutGstMode
} from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";
import { mapInvoiceRecordToPrintData } from "../printing/invoice-mapper.js";
import { getHtmlForFormat } from "../printing/printing.router.js";
import { generateInvoicePdfFromData } from "../printing/pdf-generator.service.js";
import { attachGroupedSectionsToInvoicePrintData } from "../printing/tax-treatment-bill.service.js";
import crypto from "crypto";

export const reservationsRouter = Router();

function findStayAndInvoiceForReservation(reservationId: string) {
  const resObj = db.findReservationById(reservationId);
  if (!resObj) return null;

  const rRooms = db.getReservationRooms().filter(rr => rr.reservation_id === resObj.id && rr.status !== "cancelled");
  const stays = db.getStays();
  const directStays = stays.filter(s => (s as any).reservation_id === resObj.id);
  const fallbackStays = directStays.length > 0
    ? []
    : stays.filter(s => rRooms.some(rr => s.room_id === rr.room_id && s.check_in_date === rr.check_in_date));
  const matchedStays = directStays.length > 0 ? directStays : fallbackStays;
  const activeStay = matchedStays.find(s => s.status === "active") || null;

  const stayIds = new Set(matchedStays.map(s => s.id));
  const validInvoices = (db.getInvoices() || []).filter(
    inv => inv.status !== "cancelled" && inv.status !== "voided" && inv.stay_id && stayIds.has(inv.stay_id)
  );
  const issuedInvoice = validInvoices.length > 0 ? validInvoices[validInvoices.length - 1] : null;

  return { resObj, rRooms, activeStay, matchedStays, issuedInvoice };
}

// 0. List all reservations with search and multi-parameter filters
reservationsRouter.get("/", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
  const { search, status, startDate, endDate, roomTypeId, includeGroup, includeWalkInCheckouts } = req.query as Record<string, string | undefined>;
  const groupReservationIds = new Set<string>(
    (db.data.groupBookings || [])
      .map((g: any) => g.reservation_id)
      .filter((id: any) => Boolean(id))
  );
  const realGroupIds = new Set<string>(
    (db.data.groupBookings || [])
      .filter((g: any) => Boolean(g.group_code))
      .map((g: any) => g.id)
  );
  const reservations = db.getReservations().filter(r => {
    if (includeGroup === "true") return true;
    const isGroupShadow =
      groupReservationIds.has(r.id) ||
      Boolean((r as any).group_booking_id) ||
      String(r.booking_reference || "").startsWith("GRP-");
    return !isGroupShadow;
  });
  const rooms = db.getRooms();
  const guests = db.getGuests();
  const reservationRooms = db.getReservationRooms();
  const coveredStayIds = new Set<string>();

  const computeInvoiceGrossPaise = (inv: any): number | null => {
    if (!inv) return null;
    const tax =
      inv.total_tax_paise !== undefined && inv.total_tax_paise !== null
        ? Number(inv.total_tax_paise || 0)
        : Number(inv.cgst_paise || 0) + Number(inv.sgst_paise || 0) + Number(inv.igst_paise || 0);
    return Math.max(
      Number(inv.subtotal_paise || 0) + tax + Number(inv.round_off_paise || 0),
      Number(inv.total_receipt_paise ?? inv.total_paise ?? 0)
    );
  };

  let enriched: any[] = reservations.map(r => {
    const guest = guests.find(g => g.id === r.guest_id);
    const assignedRooms = reservationRooms.filter(rr => rr.reservation_id === r.id);
    const roomDetails = assignedRooms.map(rr => {
      const room = rooms.find(rm => rm.id === rr.room_id);
      const rt = room ? db.findRoomTypeById(room.room_type_id) : undefined;
      return {
        id: rr.id,
        roomId: rr.room_id,
        roomNumber: room?.room_number || "Unassigned",
        roomTypeId: room?.room_type_id,
        roomTypeName: rt?.name,
        checkInDate: rr.check_in_date,
        checkOutDate: rr.check_out_date,
        checkInTime: (rr as any).check_in_time || null,
        checkOutTime: (rr as any).check_out_time || null,
        ratePerNightPaise: rr.rate_per_night_paise,
        gstRatePercent: rr.gst_rate_percent,
        gstRateMode: (rr as any).gst_rate_mode || (r as any).gst_rate_mode || "auto",
        gstOverridePercent: (rr as any).gst_override_percent ?? (r as any).gst_override_percent ?? null,
        status: rr.status
      };
    });

    const firstRoom = roomDetails[0];
    const stayLink = findStayAndInvoiceForReservation(r.id);
    for (const st of stayLink?.matchedStays || []) {
      coveredStayIds.add(st.id);
    }
    const inv = stayLink?.issuedInvoice;
    const reportExcl = db.findActiveExclusionForReservation(r.id) || (inv ? db.findActiveExclusionForInvoice(inv) : undefined);
    const invoiceTotalPaise = computeInvoiceGrossPaise(inv);
    const firstStay = stayLink?.matchedStays?.[stayLink.matchedStays.length - 1];

    return {
      id: r.id,
      recordKind: "reservation",
      stayId: firstStay?.id || null,
      stayType: firstStay?.stay_type || "overnight",
      guestId: r.guest_id,
      guestName: guest?.full_name || "Guest",
      guestMobile: guest?.mobile || "",
      guestEmail: guest?.email || "",
      status: r.status,
      source: r.source || "reception",
      bookingReference: r.booking_reference || null,
      externalReference: r.external_reference || null,
      invoiceId: inv?.id || null,
      invoiceNumber: inv?.invoice_number || null,
      invoiceTotalPaise,
      excludedFromReport: Boolean(reportExcl),
      excludeReportReason: reportExcl?.reason || null,
      excludedAt: reportExcl?.excluded_at || null,
      excludedByName: reportExcl?.excluded_by_name || null,
      advancePaidPaise: Number((r as any).advancePaidPaise ?? (r as any).advance_paid_paise ?? 0),
      paymentMode: (r as any).paymentMode || "Cash",
      adultsCount: Number((r as any).adults_count || 2),
      childrenCount: Number((r as any).children_count || 0),
      notes: (r as any).notes || "",
      specialRequests: (r as any).special_requests || "",
      gstRateMode: firstRoom?.gstRateMode || (r as any).gst_rate_mode || "auto",
      gstOverridePercent: firstRoom?.gstOverridePercent ?? (r as any).gst_override_percent ?? null,
      gstRatePercent: firstRoom?.gstRatePercent,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      cancelReason: (r as any).cancel_reason || null,
      cancellationFeePaise: (r as any).cancellation_fee_paise || 0,
      roomChangeLog: (r as any).room_change_log || [],
      rooms: roomDetails,
      checkInDate: firstRoom?.checkInDate,
      checkOutDate: firstRoom?.checkOutDate,
      checkInTime: firstRoom?.checkInTime || null,
      checkOutTime: firstRoom?.checkOutTime || null,
      assignedRoomNumber: firstRoom?.roomNumber,
      roomTypeId: firstRoom?.roomTypeId
    };
  });

  if (includeWalkInCheckouts === "true") {
    const allInvoices = db.getInvoices();
    const allOccupants = db.data.stayOccupants || [];
    const walkInCheckedOutStays = db.getStays().filter(s =>
      s.status === "checked_out" &&
      !coveredStayIds.has(s.id) &&
      !(s as any).reservation_id &&
      !((s as any).group_booking_id && realGroupIds.has((s as any).group_booking_id))
    );

    for (const s of walkInCheckedOutStays) {
      const validInv = allInvoices
        .filter(inv => inv.status !== "cancelled" && inv.status !== "voided" && inv.stay_id === s.id)
        .slice(-1)[0] || null;
      const leadOcc =
        allOccupants.find(o => o.stay_id === s.id && o.role === "Lead") ||
        allOccupants.find(o => o.stay_id === s.id);
      const guest = leadOcc ? guests.find(g => g.id === leadOcc.guest_id) : undefined;
      const room = rooms.find(rm => rm.id === s.room_id || rm.room_number === s.room_number);
      const rt = room ? db.findRoomTypeById(room.room_type_id) : undefined;
      const reportExcl = validInv ? db.findActiveExclusionForInvoice(validInv) : db.findActiveExclusionForStay(s.id);
      const rawRate = Number((s as any).rent_per_night_paise || s.rate_paise || 0);
      const fallbackTotal =
        s.stay_type === "hourly"
          ? rawRate
          : rawRate * Math.max(1, Number(s.nights || 1));
      const invTotalPaise = computeInvoiceGrossPaise(validInv) ?? fallbackTotal;
      const syntheticGroup = (s as any).group_booking_id
        ? (db.data.groupBookings || []).find((g: any) => g.id === (s as any).group_booking_id)
        : undefined;

      enriched.push({
        id: s.id,
        recordKind: "walkin_checkout",
        stayId: s.id,
        stayType: s.stay_type || "overnight",
        guestId: guest?.id || "",
        guestName: guest?.full_name || validInv?.customer_name || "Walk-In Guest",
        guestMobile: guest?.mobile || validInv?.customer_mobile || "",
        guestEmail: guest?.email || (validInv as any)?.customer_email || "",
        status: "checked_out",
        source: s.stay_type === "hourly" ? "hourly" : "walk_in",
        bookingReference: validInv?.invoice_number || s.id,
        externalReference: null,
        invoiceId: validInv?.id || null,
        invoiceNumber: validInv?.invoice_number || null,
        invoiceTotalPaise: invTotalPaise,
        excludedFromReport: Boolean(reportExcl),
        excludeReportReason: reportExcl?.reason || null,
        excludedAt: reportExcl?.excluded_at || null,
        excludedByName: reportExcl?.excluded_by_name || null,
        advancePaidPaise: Number(validInv?.advance_paise ?? (syntheticGroup as any)?.advance_paid_paise ?? 0),
        paymentMode: validInv?.payment_mode || (syntheticGroup as any)?.payment_mode || "Cash",
        adultsCount: allOccupants.filter(o => o.stay_id === s.id).length || 1,
        childrenCount: 0,
        notes: (s as any).remarks || "",
        specialRequests: "",
        gstRateMode: (s as any).gst_rate_mode || (validInv as any)?.gst_rate_mode || "auto",
        gstOverridePercent: (s as any).gst_override_percent ?? null,
        gstRatePercent: s.gst_percent,
        createdAt: s.actual_check_out_at || s.created_at,
        updatedAt: s.updated_at || s.actual_check_out_at || s.created_at,
        cancelReason: null,
        cancellationFeePaise: 0,
        roomChangeLog: [],
        rooms: [
          {
            id: s.id,
            roomId: s.room_id,
            roomNumber: s.room_number || room?.room_number || "Room",
            roomTypeId: room?.room_type_id,
            roomTypeName: rt?.name,
            checkInDate: s.check_in_date,
            checkOutDate: s.check_out_date,
            checkInTime: (s as any).check_in_at ? String((s as any).check_in_at).slice(11, 16) : null,
            checkOutTime: null,
            ratePerNightPaise: rawRate,
            gstRatePercent: s.gst_percent,
            gstRateMode: (s as any).gst_rate_mode || "auto",
            gstOverridePercent: (s as any).gst_override_percent ?? null,
            status: "checked_out"
          }
        ],
        checkInDate: s.check_in_date,
        checkOutDate: s.check_out_date,
        checkInTime: null,
        checkOutTime: null,
        assignedRoomNumber: s.room_number || room?.room_number,
        roomTypeId: room?.room_type_id
      });
    }
  }

  // Apply filters
  if (status && status !== "all") {
    enriched = enriched.filter(r => r.status.toLowerCase() === status.toLowerCase());
  }

  if (roomTypeId && roomTypeId !== "all") {
    enriched = enriched.filter(r => r.rooms.some((rm: any) => rm.roomTypeId === roomTypeId));
  }

  if (startDate) {
    enriched = enriched.filter(r => r.rooms.some((rm: any) => rm.checkInDate >= startDate));
  }

  if (endDate) {
    enriched = enriched.filter(r => r.rooms.some((rm: any) => rm.checkInDate <= endDate));
  }

  if (search && search.trim().length > 0) {
    const q = search.trim().toLowerCase();
    enriched = enriched.filter(r =>
      r.guestName.toLowerCase().includes(q) ||
      r.guestMobile.includes(q) ||
      (r.bookingReference && r.bookingReference.toLowerCase().includes(q)) ||
      r.id.toLowerCase().includes(q) ||
      r.rooms.some((rm: any) => rm.roomNumber.toLowerCase().includes(q))
    );
  }

  // Sort descending by creation date
  enriched.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  res.json({ success: true, reservations: enriched });
});

// 1. Calendar view endpoint: Room-by-Day timeline grid for 16 rooms
reservationsRouter.get("/calendar", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
  const istNowMs = Date.now() + 330 * 60 * 1000;
  const defaultStart = new Date(istNowMs).toISOString().split("T")[0];
  const startDate = (req.query.startDate as string) || defaultStart;
  const days = Math.min(60, Math.max(7, Number(req.query.days) || 14));
  const defaultEndMs = new Date(`${startDate}T00:00:00Z`).getTime() + (days - 1) * 86400000;
  const endDate = (req.query.endDate as string) || new Date(defaultEndMs).toISOString().split("T")[0];

  const calendarData = db.getReservationCalendar(startDate, endDate);
  res.json({ success: true, startDate, endDate, calendar: calendarData, ...calendarData });
});

// 2. Accurate Badge Count: real-time pending check-ins
reservationsRouter.get("/badge-count", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
  const reservations = db.getReservations();
  const reservationRooms = db.getReservationRooms();
  const todayStr = new Date().toISOString().split("T")[0];

  // Count confirmed reservations where check_in_date <= today and not yet checked_in
  const pendingCount = reservations.filter(r => {
    if (r.status !== "confirmed") return false;
    const rRooms = reservationRooms.filter(rr => rr.reservation_id === r.id);
    return rRooms.some(rr => rr.status === "confirmed" && rr.check_in_date <= todayStr);
  }).length;

  res.json({ success: true, count: pendingCount, badgeCount: pendingCount });
});

// 3. Calculate price quote with GST
reservationsRouter.post("/quote", (req: Request, res: Response) => {
  const { checkInDate, checkOutDate, roomTypeId, roomCount = 1, gstRateMode, gstOverridePercent } = req.body;

  if (!checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "Check-in and check-out dates are required." });
  }

  const inTime = new Date(checkInDate).getTime();
  const outTime = new Date(checkOutDate).getTime();
  const nights = Math.max(1, Math.round((outTime - inTime) / (1000 * 60 * 60 * 24)));

  const roomType = db.findRoomTypeById(roomTypeId || "rt_deluxe");
  const baseRate = roomType?.base_rate_paise || 250000;

  const subtotalPaise = baseRate * nights * Number(roomCount);
  const explicit = isWithoutGstMode(gstRateMode, gstOverridePercent)
    ? 0
    : parseGstOverridePercent(gstRateMode, gstOverridePercent);
  const gstPercent = explicit !== null ? explicit : db.getEffectiveTaxRate("room_accommodation", baseRate);
  const gstPaise = Math.round((subtotalPaise * gstPercent) / 100);
  const totalPaise = subtotalPaise + gstPaise;

  const quote: QuoteResponse = {
    nights,
    baseRatePaisePerNight: baseRate,
    subtotalPaise,
    gstPercent,
    gstPaise,
    totalPaise
  };

  res.json({ quote });
});

// 4. Search available rooms for date range (and optional time window)
reservationsRouter.post("/search-availability", requireAuth, (req: Request, res: Response) => {
  const { checkInDate, checkOutDate, checkInTime, checkOutTime, excludeReservationId, excludeGroupBookingId } = req.body;

  if (!checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "Check-in and check-out dates are required." });
  }

  const allRoomsRaw = db.getRooms();
  const roomTypes = db.getRoomTypes();
  const mappedRooms = allRoomsRaw.map(r => {
    const rt = roomTypes.find(t => t.id === r.room_type_id);
    const avail = db.checkRoomAvailabilityDetailed(
      r.id,
      checkInDate,
      checkOutDate,
      undefined,
      excludeReservationId || undefined,
      {
        checkInTime: checkInTime || undefined,
        checkOutTime: checkOutTime || undefined,
        excludeGroupBookingId: excludeGroupBookingId || undefined
      }
    );
    const isPhysicallyBlocked = r.status === "blocked" || r.status === "maintenance" || (r.status as string) === "out_of_order";
    const available = !isPhysicallyBlocked && avail.available;
    const lockReason = isPhysicallyBlocked
      ? `Room is ${String(r.status).replace(/_/g, " ")}`
      : avail.reason || null;

    return {
      ...r,
      roomNumber: r.room_number,
      roomTypeName: rt?.name || (r.room_type_id === "rt_sea_view" ? "Sea View" : "Deluxe"),
      baseRatePaise: rt?.base_rate_paise || 250000,
      available,
      lockReason,
      conflicts: avail.conflicts || []
    };
  });

  const availableRooms = mappedRooms.filter(r => r.available);

  res.json({ availableRooms, allRooms: mappedRooms });
});

// 5. Create a reservation with double-booking exclusion constraint check
reservationsRouter.post("/", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), async (req: Request, res: Response) => {
  const {
    guestName,
    mobile,
    guestMobile,
    email,
    guestEmail,
    roomId,
    checkInDate,
    checkOutDate,
    checkInTime,
    checkOutTime,
    advancePaidPaise = 0,
    advancePaise = 0,
    paymentMode = "Cash",
    advancePaymentMode,
    specialRequests,
    source = "reception",
    adultsCount = 2,
    childrenCount = 0,
    ratePerNightPaise: customRatePaise,
    gstRateMode,
    gstOverridePercent
  } = req.body;

  const actualMobile = guestMobile || mobile;
  const actualEmail = guestEmail || email;
  const actualAdvance = Number(advancePaise || advancePaidPaise || 0);
  const actualPaymentMode = advancePaymentMode || paymentMode || "Cash";

  if (!guestName || !actualMobile || !roomId || !checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "Guest name, mobile, room, and stay dates are required." });
  }

  const room = db.findRoomById(roomId);
  if (!room) {
    return res.status(404).json({ error: "Selected room not found." });
  }

  const roomType = db.findRoomTypeById(room.room_type_id);
  const ratePerNight = customRatePaise !== undefined && Number(customRatePaise) >= 0
    ? Number(customRatePaise)
    : (roomType?.base_rate_paise || 250000);

  const guest = db.resolveOrCreateGuest({
    fullName: String(guestName).trim(),
    mobile: String(actualMobile).trim(),
    email: actualEmail || null
  });

  try {
    const { reservation, reservationRoom } = db.createReservation(
      guest.id,
      room.id,
      checkInDate,
      checkOutDate,
      ratePerNight,
      req.user?.id,
      {
        checkInTime: checkInTime || undefined,
        checkOutTime: checkOutTime || undefined,
        gstRateMode,
        gstOverridePercent
      }
    );

    if (actualAdvance > 0) {
      (reservation as any).advancePaidPaise = actualAdvance;
      (reservation as any).advance_paid_paise = actualAdvance;
      (reservation as any).paymentMode = actualPaymentMode;
    }
    if (specialRequests) {
      (reservation as any).special_requests = specialRequests;
    }
    (reservation as any).source = source || "reception";
    (reservation as any).adults_count = Number(adultsCount || 2);
    (reservation as any).children_count = Number(childrenCount || 0);
    db.save();

    logAudit({
      userId: req.user?.id,
      action: "reservation:created",
      entityType: "reservation",
      entityId: reservation.id,
      reason: `Created reservation for ${guestName} in room ${room.room_number} (${checkInDate} to ${checkOutDate})`
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    res.status(201).json({
      success: true,
      reservationId: reservation.id,
      reservationRoomId: reservationRoom.id,
      reservation: {
        ...reservation,
        guestName,
        guestMobile: actualMobile,
        guestEmail: actualEmail,
        status: reservation.status
      }
    });
  } catch (err: any) {
    res.status(409).json({ error: err.message });
  }
});

// 6. Edit ALL reservation details (guest, room, dates, rate, pax, advance, source, requests, notes)
reservationsRouter.patch("/:id", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), async (req: Request, res: Response) => {
  const reservationId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
  const {
    guestName,
    email,
    guestEmail,
    mobile,
    guestMobile,
    address,
    notes,
    specialRequests,
    roomId,
    checkInDate,
    checkOutDate,
    checkInTime,
    checkOutTime,
    ratePerNightPaise,
    adultsCount,
    childrenCount,
    advancePaidPaise,
    advancePaise,
    paymentMode,
    source,
    gstRateMode,
    gstOverridePercent
  } = req.body;
  const effectiveAdvancePaise = advancePaidPaise !== undefined ? advancePaidPaise : advancePaise;
  const actualMobile = guestMobile || mobile;
  const actualEmail = guestEmail !== undefined ? guestEmail : email;

  const resObj = db.findReservationById(reservationId);
  if (!resObj) {
    return res.status(404).json({ error: "Reservation not found." });
  }

  if (resObj.guest_id && (guestName || actualMobile || actualEmail !== undefined || address !== undefined)) {
    const currentGuest = db.findGuestById(resObj.guest_id);
    const resolvedGuest = db.resolveOrCreateGuest({
      id: resObj.guest_id,
      fullName: guestName && String(guestName).trim() ? String(guestName).trim() : (currentGuest?.full_name || "Guest"),
      mobile: actualMobile && String(actualMobile).trim() ? String(actualMobile).trim() : (currentGuest?.mobile || ""),
      email: actualEmail !== undefined ? (actualEmail || null) : currentGuest?.email,
      address: address !== undefined ? (address || null) : (currentGuest as any)?.address,
      excludeReservationId: reservationId
    });
    resObj.guest_id = resolvedGuest.id;
  }

  const assignedRooms = db.getReservationRooms().filter(rr => rr.reservation_id === reservationId);
  const firstRr = db.data.reservationRooms.find(rr => rr.reservation_id === reservationId);

  if (firstRr) {
    const nextRoomId = roomId || firstRr.room_id;
    const nextCheckIn = checkInDate || firstRr.check_in_date;
    const nextCheckOut = checkOutDate || firstRr.check_out_date;
    const nextCheckInTime = checkInTime !== undefined ? (checkInTime || undefined) : (firstRr as any).check_in_time;
    const nextCheckOutTime = checkOutTime !== undefined ? (checkOutTime || undefined) : (firstRr as any).check_out_time;

    const sameDayValid =
      nextCheckOut === nextCheckIn &&
      Boolean(nextCheckInTime && nextCheckOutTime && nextCheckOutTime > nextCheckInTime);
    if (nextCheckOut < nextCheckIn || (nextCheckOut === nextCheckIn && !sameDayValid)) {
      return res.status(400).json({ error: "Check-out date/time must be after check-in date/time." });
    }

    const roomOrDatesChanged =
      nextRoomId !== firstRr.room_id ||
      nextCheckIn !== firstRr.check_in_date ||
      nextCheckOut !== firstRr.check_out_date ||
      nextCheckInTime !== (firstRr as any).check_in_time ||
      nextCheckOutTime !== (firstRr as any).check_out_time;

    if (roomOrDatesChanged) {
      const targetRoom = db.findRoomById(nextRoomId);
      if (!targetRoom) {
        return res.status(404).json({ error: "Selected room not found." });
      }
      const avail = db.checkRoomAvailabilityDetailed(
        nextRoomId,
        nextCheckIn,
        nextCheckOut,
        undefined,
        reservationId,
        {
          checkInTime: nextCheckInTime,
          checkOutTime: nextCheckOutTime
        }
      );
      if (!avail.available) {
        return res.status(409).json({
          error: avail.reason || `Room ${targetRoom.room_number} is already booked or blocked for ${nextCheckIn} to ${nextCheckOut}.`
        });
      }
      firstRr.room_id = nextRoomId;
      firstRr.check_in_date = nextCheckIn;
      firstRr.check_out_date = nextCheckOut;
      if (nextCheckInTime) (firstRr as any).check_in_time = nextCheckInTime;
      if (nextCheckOutTime) (firstRr as any).check_out_time = nextCheckOutTime;
    }

    if (ratePerNightPaise !== undefined && Number(ratePerNightPaise) >= 0) {
      firstRr.rate_per_night_paise = Math.round(Number(ratePerNightPaise));
      const existingMode = (firstRr as any).gst_rate_mode || "auto";
      const existingOverride = (firstRr as any).gst_override_percent ?? null;
      firstRr.gst_rate_percent = existingMode !== "auto" && existingOverride !== null
        ? existingOverride
        : db.getEffectiveTaxRate("room_accommodation", firstRr.rate_per_night_paise);
    }

    if (gstRateMode !== undefined || gstOverridePercent !== undefined) {
      const nextGstMode = normalizeGstRateMode(gstRateMode, gstOverridePercent);
      const nextExplicit = nextGstMode !== "auto"
        ? parseGstOverridePercent(nextGstMode, gstOverridePercent)
        : null;
      const nextRate = nextExplicit !== null
        ? nextExplicit
        : db.getEffectiveTaxRate("room_accommodation", firstRr.rate_per_night_paise);
      (firstRr as any).gst_rate_mode = nextGstMode;
      (firstRr as any).gst_override_percent = nextExplicit;
      firstRr.gst_rate_percent = nextRate;
      (resObj as any).gst_rate_mode = nextGstMode;
      (resObj as any).gst_override_percent = nextExplicit;
      for (const stay of db.data.stays as any[]) {
        if (stay.reservation_id === reservationId && stay.status !== "checked_out" && stay.status !== "cancelled") {
          stay.gst_rate_mode = nextGstMode;
          stay.gst_override_percent = nextExplicit;
          stay.gst_percent = nextRate;
        }
      }
    }
  } else if (assignedRooms.length === 0 && roomId && checkInDate && checkOutDate) {
    const targetRoom = db.findRoomById(roomId);
    if (targetRoom) {
      const rate = ratePerNightPaise !== undefined ? Math.round(Number(ratePerNightPaise)) : 250000;
      const nextGstMode = normalizeGstRateMode(gstRateMode, gstOverridePercent);
      const nextExplicit = nextGstMode !== "auto"
        ? parseGstOverridePercent(nextGstMode, gstOverridePercent)
        : null;
      const nextRate = nextExplicit !== null
        ? nextExplicit
        : db.getEffectiveTaxRate("room_accommodation", rate);
      db.data.reservationRooms.push({
        id: "rr_" + crypto.randomUUID(),
        reservation_id: reservationId,
        room_id: roomId,
        check_in_date: checkInDate,
        check_out_date: checkOutDate,
        rate_per_night_paise: rate,
        gst_rate_percent: nextRate,
        gst_rate_mode: nextGstMode,
        gst_override_percent: nextExplicit,
        status: "confirmed",
        created_at: new Date().toISOString()
      } as any);
    }
  }

  if (notes !== undefined) (resObj as any).notes = notes;
  if (specialRequests !== undefined) (resObj as any).special_requests = specialRequests;
  if (effectiveAdvancePaise !== undefined) {
    const cleanAdvance = Math.max(0, Math.round(Number(effectiveAdvancePaise) || 0));
    (resObj as any).advancePaidPaise = cleanAdvance;
    (resObj as any).advance_paid_paise = cleanAdvance;
    for (const stay of db.data.stays as any[]) {
      if (stay.reservation_id === reservationId && stay.status !== "checked_out" && stay.status !== "cancelled") {
        stay.advance_paid_paise = cleanAdvance;
      }
    }
  }
  if (paymentMode !== undefined) (resObj as any).paymentMode = paymentMode;
  if (adultsCount !== undefined) (resObj as any).adults_count = Math.max(1, Number(adultsCount));
  if (childrenCount !== undefined) (resObj as any).children_count = Math.max(0, Number(childrenCount));
  if (source !== undefined) (resObj as any).source = source;

  db.updateReservation(reservationId, {});
  db.save();

  logAudit({
    userId: req.user?.id,
    action: "reservation:updated",
    entityType: "reservation",
    entityId: reservationId,
    reason: `Updated all reservation details for ${reservationId}`
  });

  await flushPostgresWrites(db, { timeoutMs: 2_500 });

  const updated = db.findReservationById(reservationId);
  const guest = updated?.guest_id ? db.findGuestById(updated.guest_id) : undefined;

  res.json({
    success: true,
    message: "Reservation updated successfully.",
    reservation: {
      ...updated,
      guestName: guest?.full_name,
      guestMobile: guest?.mobile,
      guestEmail: guest?.email
    }
  });
});

// 7. Cancel reservation with reason & cancellation fee
reservationsRouter.post("/:id/cancel", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), async (req: Request, res: Response) => {
  const reservationId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
  const { reason = "Guest cancelled" } = req.body;

  try {
    const result = db.cancelReservation(reservationId, reason);

    logAudit({
      userId: req.user?.id,
      action: "reservation:cancelled",
      entityType: "reservation",
      entityId: reservationId,
      reason: `Cancelled: ${reason}. Cancellation fee: ₹${(result.cancellationFeePaise / 100).toFixed(2)}`
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    const resObj = db.findReservationById(reservationId);

    res.json({
      success: true,
      message: "Reservation cancelled successfully.",
      cancellationFeePaise: result.cancellationFeePaise,
      reservation: {
        ...resObj,
        cancellationReason: (resObj as any)?.cancel_reason || reason
      }
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 7b. Delete individual reservation (removes booking, room locks, and linked advances)
reservationsRouter.delete("/:id", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), async (req: Request, res: Response) => {
  const reservationId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
  const existing = db.findReservationById(reservationId);
  if (!existing) {
    return res.status(404).json({ error: "Reservation not found." });
  }

  try {
    const result = db.deleteReservation(reservationId);
    logAudit({
      userId: req.user?.id,
      action: "reservation:deleted",
      entityType: "reservation",
      entityId: reservationId,
      reason: req.body?.reason || `Deleted reservation ${result.bookingReference || reservationId} (Advance removed: ₹${(result.removedAdvancePaise / 100).toFixed(2)})`
    });
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({
      ...result,
      message: "Reservation deleted successfully."
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to delete reservation." });
  }
});

// 8. Extend reservation stay dates
reservationsRouter.post("/:id/extend", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), async (req: Request, res: Response) => {
  const reservationId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
  const { newCheckOutDate } = req.body;

  if (!newCheckOutDate) {
    return res.status(400).json({ error: "New check-out date is required." });
  }

  try {
    const result = db.extendReservation(reservationId, newCheckOutDate);

    logAudit({
      userId: req.user?.id,
      action: "reservation:extended",
      entityType: "reservation",
      entityId: reservationId,
      reason: `Extended stay to ${newCheckOutDate} (+${result.additionalNights} nights, +₹${(result.additionalPaise / 100).toFixed(2)})`
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    const rr = db.findReservationRoomByReservationId(reservationId);

    res.json({
      ...result,
      message: "Reservation extended successfully.",
      room: rr
    });
  } catch (err: any) {
    res.status(409).json({ error: err.message });
  }
});

// 9. Change assigned room for reservation
reservationsRouter.post("/:id/change-room", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), async (req: Request, res: Response) => {
  const reservationId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
  const { newRoomId, reason } = req.body;

  if (!newRoomId) {
    return res.status(400).json({ error: "New room ID is required." });
  }

  try {
    const result = db.changeReservationRoom(reservationId, newRoomId, reason);

    logAudit({
      userId: req.user?.id,
      action: "reservation:room_changed",
      entityType: "reservation",
      entityId: reservationId,
      reason: `Reassigned to room ${result.newRoomNumber}. Reason: ${reason || "N/A"}`
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    const rr = db.findReservationRoomByReservationId(reservationId);

    res.json({
      ...result,
      message: `Reservation reassigned to room ${result.newRoomNumber}.`,
      room: {
        ...rr,
        roomId: newRoomId,
        roomNumber: result.newRoomNumber
      }
    });
  } catch (err: any) {
    res.status(409).json({ error: err.message });
  }
});

// 10. Download individual reservation invoice PDF (settled tax/non-GST invoice, live stay folio, or booking invoice)
reservationsRouter.get("/:id/invoice/pdf", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), async (req: Request, res: Response) => {
  const reservationId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
  const link = findStayAndInvoiceForReservation(reservationId);
  if (!link) {
    return res.status(404).json({ error: "Reservation not found." });
  }
  const { resObj, rRooms, activeStay, issuedInvoice } = link;
  if (resObj.status === "cancelled") {
    return res.status(400).json({ error: "Cannot download invoice for a cancelled reservation." });
  }

  const rawFmt = String(req.query.format || "a4").toLowerCase();
  const format: PrintFormat = rawFmt === "80mm" ? "80mm" : rawFmt === "a5" ? "a5" : "a4";

  try {
    let printData: PrintInvoiceData;
    let docFileRef = resObj.booking_reference || resObj.id.slice(-8).toUpperCase();

    if (issuedInvoice) {
      const firstRR = rRooms[0];
      const totalIssuedTax =
        Number(issuedInvoice.cgst_paise || 0) +
        Number(issuedInvoice.sgst_paise || 0) +
        Number(issuedInvoice.igst_paise || 0);
      const resHasWithoutGst =
        totalIssuedTax === 0 &&
        (isWithoutGstMode((firstRR as any)?.gst_rate_mode || (resObj as any).gst_rate_mode, (firstRR as any)?.gst_override_percent) ||
          firstRR?.gst_rate_percent === 0);
      const invoiceForMapping = resHasWithoutGst
        ? { ...issuedInvoice, is_without_gst: true, gst_rate_mode: "0", hotel_gstin: "", customer_gstin: null, document_title: "INVOICE" }
        : issuedInvoice;
      const rawPrint = mapInvoiceRecordToPrintData(invoiceForMapping, {
        format,
        language: "en",
        isDuplicate: (issuedInvoice.reprint_count || 0) > 0
      });
      printData = attachGroupedSectionsToInvoicePrintData(invoiceForMapping, rawPrint, false).printData;
      docFileRef = issuedInvoice.invoice_number;
    } else {
      const guest = db.findGuestById(resObj.guest_id);
      const firstRR = rRooms[0];
      const hotelName = db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's");
      const hotelAddress = db.getSettingValue("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455");
      const hotelPhones = db.getSettingValue("contact_phone", "78120 27551, +91 96205 36361");
      const hotelEmail = db.getSettingValue("contact_email", "coastalviewbyanis@gmail.com");
      const hotelGstinSetting = db.getSettingValue("gstin", "19BDJPD6308M1Z9");
      const checkoutTime = db.getSettingValue("checkout_time", "9:30 A.M.");
      const brandColor = db.getSettingValue("brand_color", "#004767");

      const folio = activeStay ? db.getFolioForRoom(activeStay.room_number) : null;
      if (folio && activeStay) {
        const resGstMode = firstRR
          ? normalizeGstRateMode((firstRR as any).gst_rate_mode || (resObj as any).gst_rate_mode, (firstRR as any).gst_override_percent)
          : folio.gstMode;
        const effectiveMode = folio.gstMode !== "auto" ? folio.gstMode : resGstMode;
        const hideGst = isWithoutGstMode(effectiveMode, (activeStay as any).gst_override_percent ?? (firstRR as any)?.gst_override_percent);
        const roomGstRate = hideGst ? 0 : folio.roomGstPercent;
        const foodGstRate = hideGst ? 0 : folio.foodGstPercent;
        const checkInFormatted = db.formatDateDMY(folio.stay.check_in_date) || folio.stay.check_in_date;
        const checkOutFormatted = db.formatDateDMY(folio.stay.check_out_date) || folio.stay.check_out_date;
        const roomTypeName = folio.roomType?.name || "Room";
        const items: PrintInvoiceItem[] = [
          {
            id: "acc_1",
            description: folio.isHourly
              ? `Day-Use / Hourly Stay (${folio.hoursBooked || 3} Hours)`
              : `Accommodation Charges — ${roomTypeName}`,
            subtitle: folio.isHourly
              ? `Room ${folio.room?.room_number || activeStay.room_number} (${folio.checkInTimeIst} to ${folio.checkOutTimeIst})`
              : `Room ${folio.room?.room_number || activeStay.room_number} × ${folio.nights} Night(s) (${checkInFormatted} to ${checkOutFormatted})`,
            ratePaise: folio.isHourly ? folio.roomChargesPaise : folio.perNightRatePaise,
            quantity: folio.isHourly ? 1 : folio.nights,
            amountPaise: folio.roomChargesPaise,
            taxRatePercent: roomGstRate,
            sacCode: "996311"
          }
        ];

        if (folio.bedChargesPaise > 0) {
          items.push({
            id: "bed_1",
            description: "Extra Bed Charges",
            ratePaise: folio.bedChargesPaise,
            quantity: 1,
            amountPaise: folio.bedChargesPaise,
            taxRatePercent: roomGstRate,
            sacCode: "996311"
          });
        }
        if (folio.otherChargesPaise > 0) {
          items.push({
            id: "other_1",
            description: "Additional Amenities / Charges",
            ratePaise: folio.otherChargesPaise,
            quantity: 1,
            amountPaise: folio.otherChargesPaise,
            taxRatePercent: roomGstRate,
            sacCode: "996311"
          });
        }
        for (const fc of folio.extraFolio || []) {
          const amt = Number(fc.total_paise ?? (fc as any).amount_paise ?? 0);
          if (amt <= 0) continue;
          items.push({
            id: `fc_${fc.id}`,
            description: fc.description || "Additional Charge",
            ratePaise: Number(fc.unit_price_paise || amt),
            quantity: Number(fc.quantity || 1),
            amountPaise: amt,
            taxRatePercent: roomGstRate,
            sacCode: "996311"
          });
        }
        for (const fo of folio.foodOrders || []) {
          const amt = Number(fo.subtotal_paise || fo.total_paise || 0);
          items.push({
            id: `food_${fo.id}`,
            description: `Restaurant Dining (Order #${fo.order_number})`,
            ratePaise: amt,
            quantity: 1,
            amountPaise: amt,
            taxRatePercent: foodGstRate,
            sacCode: "996331"
          });
        }

        const accTax = splitGstAmount(folio.accommodationTaxablePaise, roomGstRate);
        const foodTax = splitGstAmount(folio.foodTotalPaise, foodGstRate);
        const totalCgst = hideGst ? 0 : accTax.cgstPaise + foodTax.cgstPaise;
        const totalSgst = hideGst ? 0 : accTax.sgstPaise + foodTax.sgstPaise;
        const taxBreakdown = hideGst
          ? []
          : buildTaxBreakdownFromInvoice(
              items.map(i => ({ amountPaise: i.amountPaise, taxRatePercent: i.taxRatePercent })),
              { subtotalPaise: folio.subtotalPaise, cgstPaise: totalCgst, sgstPaise: totalSgst, igstPaise: 0 }
            );
        const totalTax = hideGst ? 0 : taxBreakdown.reduce((s, t) => s + t.totalTaxPaise, 0);
        const resAdvance = Number((resObj as any).advancePaidPaise ?? (resObj as any).advance_paid_paise ?? 0);
        const advancePaise = folio.advancePaidPaise > 0 ? folio.advancePaidPaise : resAdvance;
        const totalReceiptPaise = Math.max(0, folio.subtotalPaise + totalTax - advancePaise);
        const paxCount = Math.max(
          1,
          (folio.occupants || []).length || Number((resObj as any).adults_count || 1) + Number((resObj as any).children_count || 0)
        );

        printData = {
          documentType: "tax_invoice",
          documentTitle: hideGst ? "INVOICE" : "GST INVOICE",
          gstRateMode: hideGst ? "0" : effectiveMode,
          isWithoutGst: hideGst,
          invoiceNumber: docFileRef,
          invoiceDate: db.formatDateDMY(new Date().toISOString()),
          hotel: {
            name: hotelName,
            address: hotelAddress,
            phones: hotelPhones,
            email: hotelEmail,
            gstin: hideGst ? "" : hotelGstinSetting,
            checkoutTime,
            brandColor,
            logoUrl: "/coastal-view-logo.png"
          },
          customer: {
            name: folio.leadGuest?.full_name || guest?.full_name || "Guest",
            mobile: folio.leadGuest?.mobile || guest?.mobile || ""
          },
          stay: {
            stayType: folio.isHourly ? "hourly" : "overnight",
            checkInDate: checkInFormatted,
            checkOutDate: checkOutFormatted,
            checkInTime: folio.isHourly ? folio.checkInTimeIst : undefined,
            checkOutTime: folio.isHourly ? folio.checkOutTimeIst : undefined,
            hoursBooked: folio.hoursBooked || undefined,
            nights: folio.nights,
            paxCount,
            roomsCount: 1,
            roomsBreakdown: `01 Room (${roomTypeName} · Room ${folio.room?.room_number || activeStay.room_number})`
          },
          items,
          subtotalPaise: folio.subtotalPaise,
          taxBreakdown,
          advancePaise,
          totalReceiptPaise,
          totalInWords: convertPaiseToWords(totalReceiptPaise),
          paymentMode: (resObj as any).paymentMode || "Cash"
        };
      } else {
        const room = firstRR ? db.findRoomById(firstRR.room_id) : undefined;
        const roomType = room ? db.findRoomTypeById(room.room_type_id) : undefined;
        const roomTypeName = roomType?.name || "Room";
        const inDate = firstRR?.check_in_date || new Date().toISOString().slice(0, 10);
        const outDate = firstRR?.check_out_date || inDate;
        const diffDays = Math.round((new Date(outDate).getTime() - new Date(inDate).getTime()) / 86400000);
        const nights = Math.max(1, Number.isFinite(diffDays) ? diffDays : 1);
        const ratePerNightPaise = Number(firstRR?.rate_per_night_paise || roomType?.base_rate_paise || 250000);
        const subtotalPaise = ratePerNightPaise * nights;
        const gstMode = normalizeGstRateMode(
          (firstRR as any)?.gst_rate_mode || (resObj as any).gst_rate_mode,
          (firstRR as any)?.gst_override_percent ?? (resObj as any).gst_override_percent
        );
        const hideGst = isWithoutGstMode(gstMode, (firstRR as any)?.gst_override_percent ?? (resObj as any).gst_override_percent);
        const gstPercent = hideGst
          ? 0
          : resolveAccommodationGstRateFromTariff(
              ratePerNightPaise,
              gstMode,
              (firstRR as any)?.gst_override_percent ?? (resObj as any).gst_override_percent
            );
        const split = splitGstAmount(subtotalPaise, gstPercent);
        const advancePaise = Math.max(0, Number((resObj as any).advancePaidPaise ?? (resObj as any).advance_paid_paise ?? 0));
        const totalReceiptPaise = Math.max(0, subtotalPaise + split.totalTaxPaise - advancePaise);
        const checkInFormatted = db.formatDateDMY(inDate) || inDate;
        const checkOutFormatted = db.formatDateDMY(outDate) || outDate;
        const paxCount = Math.max(1, Number((resObj as any).adults_count || 2) + Number((resObj as any).children_count || 0));

        printData = {
          documentType: "tax_invoice",
          documentTitle: hideGst ? "INVOICE" : "GST INVOICE",
          gstRateMode: hideGst ? "0" : gstMode,
          isWithoutGst: hideGst,
          invoiceNumber: docFileRef,
          invoiceDate: db.formatDateDMY(new Date().toISOString()),
          hotel: {
            name: hotelName,
            address: hotelAddress,
            phones: hotelPhones,
            email: hotelEmail,
            gstin: hideGst ? "" : hotelGstinSetting,
            checkoutTime,
            brandColor,
            logoUrl: "/coastal-view-logo.png"
          },
          customer: {
            name: guest?.full_name || "Guest",
            mobile: guest?.mobile || ""
          },
          stay: {
            stayType: "overnight",
            checkInDate: checkInFormatted,
            checkOutDate: checkOutFormatted,
            nights,
            paxCount,
            roomsCount: Math.max(1, rRooms.length),
            roomsBreakdown: `${String(Math.max(1, rRooms.length)).padStart(2, "0")} Room (${roomTypeName}${room ? ` · Room ${room.room_number}` : ""})`
          },
          items: [
            {
              id: "acc_res_1",
              description: `Accommodation Charges — ${roomTypeName}`,
              subtitle: `Room ${room?.room_number || ""} × ${nights} Night(s) (${checkInFormatted} to ${checkOutFormatted})`,
              ratePaise: ratePerNightPaise,
              quantity: nights,
              amountPaise: subtotalPaise,
              taxRatePercent: gstPercent,
              sacCode: "996311"
            }
          ],
          subtotalPaise,
          taxBreakdown: hideGst
            ? []
            : [
                {
                  ratePercent: gstPercent,
                  cgstPercent: split.cgstPercent,
                  sgstPercent: split.sgstPercent,
                  cgstPaise: split.cgstPaise,
                  sgstPaise: split.sgstPaise,
                  taxableAmountPaise: subtotalPaise,
                  totalTaxPaise: split.totalTaxPaise
                }
              ],
          advancePaise,
          totalReceiptPaise,
          totalInWords: convertPaiseToWords(totalReceiptPaise),
          paymentMode: (resObj as any).paymentMode || "Cash"
        };
      }
    }

    const html = getHtmlForFormat(printData, format);
    const pdfBuffer = await generateInvoicePdfFromData(printData, html, format);
    const safeFilename = `Invoice-${String(docFileRef).replace(/[^a-zA-Z0-9-_]/g, "_")}.pdf`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${safeFilename}"`);
    res.setHeader("Content-Length", pdfBuffer.length);
    return res.end(pdfBuffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Failed to generate reservation invoice PDF." });
  }
});
