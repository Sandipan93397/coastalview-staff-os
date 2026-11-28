import { Router, Request, Response } from "express";
import { db, GuestRecord } from "../../db/client.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { PermissionCode, QuoteResponse } from "@coastal-view/shared";
import crypto from "crypto";

export const reservationsRouter = Router();

// 0. List all reservations (for Reception / Manager Dashboard)
reservationsRouter.get("/", requireAuth, (req: Request, res: Response) => {
  const reservations = db.getReservations();
  const rooms = db.getRooms();
  const guests = db.getGuests();
  const reservationRooms = db.getReservationRooms();

  const enriched = reservations.map(r => {
    const guest = guests.find(g => g.id === r.guest_id);
    const assignedRooms = reservationRooms.filter(rr => rr.reservation_id === r.id);
    const roomDetails = assignedRooms.map(rr => {
      const room = rooms.find(rm => rm.id === rr.room_id);
      return {
        id: rr.id,
        roomId: rr.room_id,
        roomNumber: room?.room_number || "Unassigned",
        checkInDate: rr.check_in_date,
        checkOutDate: rr.check_out_date,
        ratePerNightPaise: rr.rate_per_night_paise,
        gstRatePercent: rr.gst_rate_percent,
        status: rr.status
      };
    });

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
      rooms: roomDetails
    };
  });

  res.json({ reservations: enriched });
});

// 1. Calculate price quote with GST (Effective-Dated CA Slabs)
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

// 2. Search available rooms for date range
reservationsRouter.post("/search-availability", requireAuth, (req: Request, res: Response) => {
  const { checkInDate, checkOutDate } = req.body;

  if (!checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "Check-in and check-out dates are required." });
  }

  const allRooms = db.getRooms();
  const availableRooms = allRooms.filter(r =>
    r.status !== "blocked" &&
    r.status !== "maintenance" &&
    db.isRoomAvailableForStay(r.id, checkInDate, checkOutDate)
  );

  res.json({ availableRooms });
});

// 3. Create a reservation with double-booking exclusion constraint check
reservationsRouter.post("/", requireAuth, requirePermission(PermissionCode.RESERVATIONS_MANAGE), (req: Request, res: Response) => {
  const { guestName, mobile, email, roomId, checkInDate, checkOutDate } = req.body;

  if (!guestName || !mobile || !roomId || !checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "Guest name, mobile, room, and stay dates are required." });
  }

  const room = db.findRoomById(roomId);
  if (!room) {
    return res.status(404).json({ error: "Selected room not found." });
  }

  const roomType = db.findRoomTypeById(room.room_type_id);
  const ratePerNight = roomType?.base_rate_paise || 250000;

  let guest = db.getGuests().find(g => g.mobile === mobile);
  if (!guest) {
    const newGuest: GuestRecord = {
      id: "gst_" + crypto.randomUUID(),
      full_name: guestName,
      mobile,
      email: email || null,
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

    res.status(201).json({
      success: true,
      reservationId: reservation.id,
      reservationRoomId: reservationRoom.id
    });
  } catch (err: any) {
    res.status(409).json({ error: err.message });
  }
});
