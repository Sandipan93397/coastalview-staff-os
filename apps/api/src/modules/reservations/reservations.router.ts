import { Router, Request, Response } from "express";
import { db, GuestRecord } from "../../db/client.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { PermissionCode, QuoteResponse } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";
import crypto from "crypto";

export const reservationsRouter = Router();

// 0. List all reservations with search and multi-parameter filters
reservationsRouter.get("/", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
  const { search, status, startDate, endDate, roomTypeId } = req.query as Record<string, string | undefined>;
  const reservations = db.getReservations();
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
        ratePerNightPaise: rr.rate_per_night_paise,
        gstRatePercent: rr.gst_rate_percent,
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
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      cancelReason: (r as any).cancel_reason || null,
      cancellationFeePaise: (r as any).cancellation_fee_paise || 0,
      roomChangeLog: (r as any).room_change_log || [],
      rooms: roomDetails,
      checkInDate: firstRoom?.checkInDate,
      checkOutDate: firstRoom?.checkOutDate,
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
  const today = new Date();
  const defaultStart = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().split("T")[0];
  const defaultEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0).toISOString().split("T")[0];

  const startDate = (req.query.startDate as string) || defaultStart;
  const endDate = (req.query.endDate as string) || defaultEnd;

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
  const { checkInDate, checkOutDate, roomTypeId, roomCount = 1 } = req.body;

  if (!checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "Check-in and check-out dates are required." });
  }

  const inTime = new Date(checkInDate).getTime();
  const outTime = new Date(checkOutDate).getTime();
  const nights = Math.max(1, Math.round((outTime - inTime) / (1000 * 60 * 60 * 24)));

  const roomType = db.findRoomTypeById(roomTypeId || "rt_deluxe");
  const baseRate = roomType?.base_rate_paise || 250000;

  const subtotalPaise = baseRate * nights * Number(roomCount);
  const gstPercent = db.getEffectiveTaxRate("room_accommodation", baseRate);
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

// 4. Search available rooms for date range
reservationsRouter.post("/search-availability", requireAuth, (req: Request, res: Response) => {
  const { checkInDate, checkOutDate } = req.body;

  if (!checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "Check-in and check-out dates are required." });
  }

  const allRooms = db.getRooms();
  const roomTypes = db.getRoomTypes();
  const availableRooms = allRooms
    .filter(r =>
      r.status !== "blocked" &&
      r.status !== "maintenance" &&
      db.isRoomAvailableForStay(r.id, checkInDate, checkOutDate)
    )
    .map(r => {
      const rt = roomTypes.find(t => t.id === r.room_type_id);
      return {
        ...r,
        roomNumber: r.room_number,
        roomTypeName: rt?.name || (r.room_type_id === "rt_sea_view" ? "Sea View" : "Deluxe"),
        baseRatePaise: rt?.base_rate_paise || 250000
      };
    });

  res.json({ availableRooms });
});

// 5. Create a reservation with double-booking exclusion constraint check
reservationsRouter.post("/", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
  const {
    guestName,
    mobile,
    guestMobile,
    email,
    guestEmail,
    roomId,
    checkInDate,
    checkOutDate,
    advancePaidPaise = 0,
    advancePaise = 0,
    paymentMode = "Cash",
    advancePaymentMode,
    specialRequests,
    source = "reception",
    adultsCount = 2,
    childrenCount = 0,
    ratePerNightPaise: customRatePaise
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

  let guest = db.getGuests().find(g => g.mobile === actualMobile);
  if (!guest) {
    const newGuest: GuestRecord = {
      id: "gst_" + crypto.randomUUID(),
      full_name: guestName,
      mobile: actualMobile,
      email: actualEmail || null,
      visits_count: 1,
      created_at: new Date().toISOString()
    };
    db.insertGuest(newGuest);
    guest = newGuest;
  }

  if (!guest) {
    return res.status(500).json({ error: "Failed to initialize guest record." });
  }

  try {
    const { reservation, reservationRoom } = db.createReservation(
      guest.id,
      room.id,
      checkInDate,
      checkOutDate,
      ratePerNight,
      req.user?.id
    );

    if (actualAdvance > 0) {
      (reservation as any).advancePaidPaise = actualAdvance;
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

// 6. Edit reservation details
reservationsRouter.patch("/:id", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
  const reservationId = Array.isArray(req.params.id) ? req.params.id[0] : (req.params.id as string);
  const { guestName, email, guestEmail, mobile, guestMobile, notes } = req.body;
  const actualMobile = guestMobile || mobile;
  const actualEmail = guestEmail !== undefined ? guestEmail : email;

  const resObj = db.findReservationById(reservationId);
  if (!resObj) {
    return res.status(404).json({ error: "Reservation not found." });
  }

  if (resObj.guest_id) {
    const guest = db.findGuestById(resObj.guest_id);
    if (guest) {
      if (guestName) guest.full_name = guestName;
      if (actualEmail !== undefined) guest.email = actualEmail;
      if (actualMobile) guest.mobile = actualMobile;
    }
  }

  if (notes !== undefined) {
    (resObj as any).notes = notes;
  }

  db.updateReservation(reservationId, {});

  logAudit({
    userId: req.user?.id,
    action: "reservation:updated",
    entityType: "reservation",
    entityId: reservationId,
    reason: `Updated reservation details for ${reservationId}`
  });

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
reservationsRouter.post("/:id/cancel", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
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

// 8. Extend reservation stay dates
reservationsRouter.post("/:id/extend", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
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
reservationsRouter.post("/:id/change-room", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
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
