import { Router, Request, Response } from "express";
import { db, GuestRecord } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import {
  PermissionCode,
  QuoteResponse,
  normalizeGstRateMode,
  parseGstOverridePercent,
  isWithoutGstMode
} from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";
import crypto from "crypto";

export const reservationsRouter = Router();

// 0. List all reservations with search and multi-parameter filters
reservationsRouter.get("/", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
  const { search, status, startDate, endDate, roomTypeId, includeGroup } = req.query as Record<string, string | undefined>;
  const groupReservationIds = new Set<string>(
    (db.data.groupBookings || [])
      .map((g: any) => g.reservation_id)
      .filter((id: any) => Boolean(id))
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

  let enriched = reservations.map(r => {
    const guest = guests.find(g => g.id === r.guest_id);
    const assignedRooms = reservationRooms.filter(rr => rr.reservation_id === r.id);
    const roomDetails = assignedRooms.map(rr => {
      const room = rooms.find(rm => rm.id === rr.room_id);
      return {
        id: rr.id,
        roomId: rr.room_id,
        roomNumber: room?.room_number || "Unassigned",
        roomTypeId: room?.room_type_id,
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

    return {
      id: r.id,
      guestId: r.guest_id,
      guestName: guest?.full_name || "Guest",
      guestMobile: guest?.mobile || "",
      guestEmail: guest?.email || "",
      status: r.status,
      source: r.source || "reception",
      bookingReference: r.booking_reference || null,
      externalReference: r.external_reference || null,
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

  // Apply filters
  if (status && status !== "all") {
    enriched = enriched.filter(r => r.status.toLowerCase() === status.toLowerCase());
  }

  if (roomTypeId && roomTypeId !== "all") {
    enriched = enriched.filter(r => r.rooms.some(rm => rm.roomTypeId === roomTypeId));
  }

  if (startDate) {
    enriched = enriched.filter(r => r.rooms.some(rm => rm.checkInDate >= startDate));
  }

  if (endDate) {
    enriched = enriched.filter(r => r.rooms.some(rm => rm.checkInDate <= endDate));
  }

  if (search && search.trim().length > 0) {
    const q = search.trim().toLowerCase();
    enriched = enriched.filter(r =>
      r.guestName.toLowerCase().includes(q) ||
      r.guestMobile.includes(q) ||
      (r.bookingReference && r.bookingReference.toLowerCase().includes(q)) ||
      r.id.toLowerCase().includes(q) ||
      r.rooms.some(rm => rm.roomNumber.toLowerCase().includes(q))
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
