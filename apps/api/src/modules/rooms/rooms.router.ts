import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requirePermission, requireRole } from "../../middleware/auth.js";
import { PermissionCode, RoomDTO, RoomStatusEnum } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";
import { seedDatabase } from "../../db/seed.js";

export const roomsRouter = Router();

// 1. Get all 16 rooms with floor, type, status, and current stay (if occupied)
roomsRouter.get("/", requireAuth, requirePermission(PermissionCode.ROOMS_VIEW), (req: Request, res: Response) => {
  const role = req.user?.role;
  const hideGuestAndBilling = role === "housekeeping" || role === "cook" || role === "waiter";
  const allRooms = db.getRooms();
  const roomTypes = db.getRoomTypes();
  const typeMap = new Map(roomTypes.map(rt => [rt.id, rt]));

  const reservationRooms = db.getReservationRooms();
  const guests = db.getGuests();
  const guestMap = new Map(guests.map(g => [g.id, g]));

  const result: RoomDTO[] = allRooms.map(r => {
    const rType = typeMap.get(r.room_type_id);

    let currentStay: RoomDTO["currentStay"] = undefined;
    if (r.status === "occupied" && !hideGuestAndBilling) {
      const stay = db.findActiveStayByRoomId(r.id);
      const activeResRoom = reservationRooms.find(rr =>
        rr.room_id === r.id &&
        ["confirmed", "checked_in"].includes(rr.status)
      );

      if (stay) {
        const guest = stay.guest_id ? guestMap.get(stay.guest_id) : undefined;
        const stayGuests = (db as any).data?.stayGuests?.filter((sg: any) => sg.stay_id === stay.id) || [];
        const leadGuest = stayGuests.find((sg: any) => sg.is_lead) || stayGuests[0];
        const folio = (db as any).data?.folios?.find((f: any) => f.stay_id === stay.id);
        const balancePaise = folio ? Number(folio.balance_paise ?? (folio.total_paise || 0) - (folio.paid_paise || 0)) : 0;
        const outDate = stay.expected_check_out_date || stay.check_out_date || activeResRoom?.check_out_date || "";
        const inDate = stay.check_in_date || activeResRoom?.check_in_date || "";
        const outTime = stay.late_check_out_time || stay.expected_check_out_time || "09:30";

        currentStay = {
          stayId: stay.id,
          id: stay.id,
          guestName: stay.lead_guest_name || leadGuest?.full_name || guest?.full_name || "Guest",
          mobile: stay.lead_mobile || leadGuest?.mobile || guest?.mobile || "",
          checkInDate: inDate,
          checkOutDate: outDate,
          checkOutTime: outTime,
          lateCheckOutTime: stay.late_check_out_time || null,
          stayType: stay.stay_type || "overnight",
          nights: stay.nights || 1,
          folioBalancePaise: balancePaise
        };
      } else if (activeResRoom) {
        const reservations = (db as any).data?.reservations || [];
        const resObj = reservations.find((x: any) => x.id === activeResRoom.reservation_id);
        const guest = resObj ? guestMap.get(resObj.guest_id) : undefined;

        if (guest) {
          currentStay = {
            guestName: guest.full_name,
            mobile: guest.mobile,
            checkInDate: activeResRoom.check_in_date,
            checkOutDate: activeResRoom.check_out_date,
            checkOutTime: "09:30"
          };
        }
      }
    }

    return {
      id: r.id,
      roomNumber: r.room_number,
      floor: r.floor,
      roomTypeId: r.room_type_id,
      roomTypeName: rType?.name || "Standard Room",
      status: r.status,
      baseRatePaise: hideGuestAndBilling ? 0 : (r.custom_rate_paise || rType?.base_rate_paise || 250000),
      customRatePaise: hideGuestAndBilling ? null : (r.custom_rate_paise ?? null),
      onlineRatePaise: hideGuestAndBilling ? 0 : (rType?.base_rate_paise || 250000),
      extraBedRatePaise: hideGuestAndBilling ? 0 : (rType?.extra_bed_rate_paise || 50000),
      maxOccupancy: rType?.max_occupancy || 3,
      isActive: r.is_active !== false,
      isBlocked: r.is_blocked === true || r.status === "maintenance",
      blockReason: r.block_reason || null,
      amenities: (r.amenities && r.amenities.length > 0) ? r.amenities : (rType?.amenities || []),
      photos: (r.photos && r.photos.length > 0) ? r.photos : (rType?.photos || []),
      currentStay
    };
  });

  res.json({ rooms: result });
});

// 1b. Room Types Management: GET /api/v1/rooms/types
roomsRouter.get("/types", requireAuth, requirePermission(PermissionCode.ROOMS_VIEW), (_req: Request, res: Response) => {
  const roomTypes = db.getRoomTypes();
  const rooms = db.getRooms();

  const types = roomTypes.map(rt => ({
    id: rt.id,
    name: rt.name,
    baseRatePaise: rt.base_rate_paise,
    baseOccupancy: rt.base_occupancy,
    maxOccupancy: rt.max_occupancy,
    extraBedRatePaise: rt.extra_bed_rate_paise,
    description: rt.description || "",
    amenities: rt.amenities || [],
    photos: rt.photos || [],
    isActive: rt.is_active !== false,
    roomCount: rooms.filter(r => r.room_type_id === rt.id && r.is_active !== false).length
  }));

  res.json({ success: true, roomTypes: types });
});

// 1c. Create Room Type: POST /api/v1/rooms/types (Owner / Manager)
roomsRouter.post("/types", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const {
    name,
    baseRatePaise,
    baseOccupancy,
    maxOccupancy,
    extraBedRatePaise,
    description,
    amenities,
    photos
  } = req.body;

  if (!name || typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ error: "Room type name is required." });
  }
  const rate = Number(baseRatePaise);
  if (!Number.isFinite(rate) || rate < 0) {
    return res.status(400).json({ error: "baseRatePaise must be a non-negative integer." });
  }
  const extraBed = extraBedRatePaise !== undefined ? Number(extraBedRatePaise) : 50000;
  if (!Number.isFinite(extraBed) || extraBed < 0) {
    return res.status(400).json({ error: "extraBedRatePaise must be a non-negative integer." });
  }

  const created = db.createRoomType({
    name,
    base_rate_paise: Math.round(rate),
    base_occupancy: baseOccupancy ? Number(baseOccupancy) : 2,
    max_occupancy: maxOccupancy ? Number(maxOccupancy) : 3,
    extra_bed_rate_paise: Math.round(extraBed),
    description: description ? String(description) : "",
    amenities: Array.isArray(amenities) ? amenities.map(String) : [],
    photos: Array.isArray(photos) ? photos.map(String) : []
  });

  logAudit({
    userId: req.user?.id,
    action: "room_type:created",
    entityType: "room_type",
    entityId: created.id,
    afterState: created,
    ipAddress: req.ip
  });

  res.status(201).json({ success: true, roomType: created });
});

// 1d. Update Room Type: PATCH /api/v1/rooms/types/:id (Owner / Manager)
roomsRouter.patch("/types/:id", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const typeId = String(req.params.id);
  const existing = db.findRoomTypeById(typeId);
  if (!existing) {
    return res.status(404).json({ error: "Room type not found." });
  }

  const {
    name,
    baseRatePaise,
    baseOccupancy,
    maxOccupancy,
    extraBedRatePaise,
    description,
    amenities,
    photos,
    isActive
  } = req.body;

  if (baseRatePaise !== undefined && (!Number.isFinite(Number(baseRatePaise)) || Number(baseRatePaise) < 0)) {
    return res.status(400).json({ error: "baseRatePaise must be non-negative." });
  }
  if (extraBedRatePaise !== undefined && (!Number.isFinite(Number(extraBedRatePaise)) || Number(extraBedRatePaise) < 0)) {
    return res.status(400).json({ error: "extraBedRatePaise must be non-negative." });
  }

  const beforeState = { ...existing };
  const updated = db.updateRoomType(typeId, {
    ...(name !== undefined ? { name: String(name) } : {}),
    ...(baseRatePaise !== undefined ? { base_rate_paise: Math.round(Number(baseRatePaise)) } : {}),
    ...(baseOccupancy !== undefined ? { base_occupancy: Number(baseOccupancy) } : {}),
    ...(maxOccupancy !== undefined ? { max_occupancy: Number(maxOccupancy) } : {}),
    ...(extraBedRatePaise !== undefined ? { extra_bed_rate_paise: Math.round(Number(extraBedRatePaise)) } : {}),
    ...(description !== undefined ? { description: String(description) } : {}),
    ...(Array.isArray(amenities) ? { amenities: amenities.map(String) } : {}),
    ...(Array.isArray(photos) ? { photos: photos.map(String) } : {}),
    ...(isActive !== undefined ? { is_active: Boolean(isActive) } : {})
  });

  logAudit({
    userId: req.user?.id,
    action: "room_type:updated",
    entityType: "room_type",
    entityId: typeId,
    beforeState,
    afterState: updated,
    ipAddress: req.ip
  });

  res.json({ success: true, roomType: updated });
});

// 1e. Create Individual Room: POST /api/v1/rooms (Owner / Manager)
roomsRouter.post("/", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const { roomNumber, floor, roomTypeId, customRatePaise, amenities, photos } = req.body;
  if (!roomNumber || !String(roomNumber).trim()) {
    return res.status(400).json({ error: "roomNumber is required." });
  }
  if (!roomTypeId || !db.findRoomTypeById(String(roomTypeId))) {
    return res.status(400).json({ error: "Valid roomTypeId is required." });
  }
  if (customRatePaise !== undefined && customRatePaise !== null && (!Number.isFinite(Number(customRatePaise)) || Number(customRatePaise) < 0)) {
    return res.status(400).json({ error: "customRatePaise must be non-negative." });
  }

  try {
    const room = db.createRoom({
      room_number: String(roomNumber),
      floor: Number(floor) || 1,
      room_type_id: String(roomTypeId),
      custom_rate_paise: customRatePaise != null ? Math.round(Number(customRatePaise)) : null,
      amenities: Array.isArray(amenities) ? amenities.map(String) : [],
      photos: Array.isArray(photos) ? photos.map(String) : []
    });

    logAudit({
      userId: req.user?.id,
      action: "room:created",
      entityType: "room",
      entityId: room.id,
      afterState: room,
      ipAddress: req.ip
    });

    res.status(201).json({ success: true, room });
  } catch (err: any) {
    res.status(409).json({ error: err.message });
  }
});

// 1f. Update / Rename Room: PATCH /api/v1/rooms/:id (Owner / Manager)
roomsRouter.patch("/:id", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const roomId = String(req.params.id);
  const existing = db.findRoomById(roomId);
  if (!existing) {
    return res.status(404).json({ error: "Room not found." });
  }

  const { roomNumber, floor, roomTypeId, customRatePaise, amenities, photos } = req.body;
  if (roomTypeId !== undefined && !db.findRoomTypeById(String(roomTypeId))) {
    return res.status(400).json({ error: "Valid roomTypeId is required." });
  }
  if (customRatePaise !== undefined && customRatePaise !== null && (!Number.isFinite(Number(customRatePaise)) || Number(customRatePaise) < 0)) {
    return res.status(400).json({ error: "customRatePaise must be non-negative." });
  }

  try {
    const beforeState = { ...existing };
    const updated = db.updateRoomDetails(roomId, {
      ...(roomNumber !== undefined ? { room_number: String(roomNumber) } : {}),
      ...(floor !== undefined ? { floor: Number(floor) } : {}),
      ...(roomTypeId !== undefined ? { room_type_id: String(roomTypeId) } : {}),
      ...(customRatePaise !== undefined ? { custom_rate_paise: customRatePaise === null ? null : Math.round(Number(customRatePaise)) } : {}),
      ...(Array.isArray(amenities) ? { amenities: amenities.map(String) } : {}),
      ...(Array.isArray(photos) ? { photos: photos.map(String) } : {})
    });

    logAudit({
      userId: req.user?.id,
      action: "room:updated",
      entityType: "room",
      entityId: roomId,
      beforeState,
      afterState: updated,
      ipAddress: req.ip
    });

    res.json({ success: true, room: updated });
  } catch (err: any) {
    res.status(409).json({ error: err.message });
  }
});

// 1g. Block Room for Maintenance: POST /api/v1/rooms/:id/block
roomsRouter.post("/:id/block", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const roomId = String(req.params.id);
  const reason = String(req.body?.reason || "").trim();
  if (!reason) {
    return res.status(400).json({ error: "Maintenance block reason is required." });
  }

  try {
    const room = db.blockRoom(roomId, reason, req.user?.id);
    logAudit({
      userId: req.user?.id,
      action: "room:blocked",
      entityType: "room",
      entityId: roomId,
      afterState: { status: room.status, isBlocked: true, reason },
      reason,
      ipAddress: req.ip
    });
    res.json({ success: true, room });
  } catch (err: any) {
    const code = err.message === "Room not found." ? 404 : 400;
    res.status(code).json({ error: err.message });
  }
});

// 1h. Unblock Maintenance Room: POST /api/v1/rooms/:id/unblock
roomsRouter.post("/:id/unblock", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const roomId = String(req.params.id);
  const targetStatus = req.body?.targetStatus === "dirty" ? "dirty" : "available";

  try {
    const room = db.unblockRoom(roomId, targetStatus, req.user?.id);
    logAudit({
      userId: req.user?.id,
      action: "room:unblocked",
      entityType: "room",
      entityId: roomId,
      afterState: { status: room.status, isBlocked: false },
      ipAddress: req.ip
    });
    res.json({ success: true, room });
  } catch (err: any) {
    const code = err.message === "Room not found." ? 404 : 400;
    res.status(code).json({ error: err.message });
  }
});

// 1i. Deactivate / Reactivate Room: POST /api/v1/rooms/:id/deactivate
roomsRouter.post("/:id/deactivate", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const roomId = String(req.params.id);
  const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : false;
  const reason = String(req.body?.reason || (isActive ? "Room reactivated" : "Room deactivated")).trim();

  try {
    const room = db.setRoomActive(roomId, isActive);
    logAudit({
      userId: req.user?.id,
      action: isActive ? "room:reactivated" : "room:deactivated",
      entityType: "room",
      entityId: roomId,
      afterState: { isActive: room.is_active },
      reason,
      ipAddress: req.ip
    });
    res.json({ success: true, room });
  } catch (err: any) {
    const code = err.message === "Room not found." ? 404 : 400;
    res.status(code).json({ error: err.message });
  }
});

// 2. Dashboard summary metrics (occupancy, pending check-ins, departures, revenue)
roomsRouter.get("/dashboard-summary", requireAuth, requirePermission(PermissionCode.DASHBOARD_VIEW), (req: Request, res: Response) => {
  const allRooms = db.getRooms();
  const occupiedCount = allRooms.filter(r => r.status === "occupied").length;
  const totalRooms = allRooms.length; // 16
  const occupancyPercent = totalRooms > 0 ? Math.round((occupiedCount / totalRooms) * 100) : 0;

  const todayIst = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const pendingCheckins = (db.data.reservations || []).filter(
    r => r.status === "confirmed"
  ).length;
  const todayInvoicesPaise = (db.data.invoices || [])
    .filter(inv => String(inv.created_at || "").startsWith(todayIst) && inv.status !== "cancelled" && inv.status !== "voided")
    .reduce((sum, inv) => sum + (Number(inv.total_paise) || 0), 0);
  const todayDirectOrdersPaise = (db.data.orders || [])
    .filter(
      o =>
        String(o.created_at || "").startsWith(todayIst) &&
        o.status !== "cancelled" &&
        String(o.payment_status || "").startsWith("paid")
    )
    .reduce((sum, o) => sum + (Number(o.total_paise) || 0), 0);

  res.json({
    totalRooms,
    occupiedCount,
    occupancyPercent,
    pendingCheckins,
    pendingDepartures: occupiedCount,
    revenueTodayPaise: todayInvoicesPaise + todayDirectOrdersPaise
  });
});

// 3. Update room status with guard rules
roomsRouter.patch("/:id/status", requireAuth, requirePermission(PermissionCode.ROOMS_STATUS_MANAGE), (req: Request, res: Response) => {
  const roomId = String(req.params.id);
  const { status, reason } = req.body;

  const parseResult = RoomStatusEnum.safeParse(status);
  if (!parseResult.success) {
    return res.status(400).json({ error: "Invalid room status provided." });
  }
  if (parseResult.data === "dirty" && (!reason || !String(reason).trim())) {
    return res.status(400).json({ error: "Please provide a reason when marking a room dirty." });
  }

  const room = db.findRoomById(roomId);
  if (!room) {
    return res.status(404).json({ error: "Room not found." });
  }

  try {
    db.updateRoomStatus(roomId, parseResult.data, req.user?.id, reason);

    logAudit({
      userId: req.user?.id,
      action: "room:status_change",
      entityType: "room",
      entityId: roomId,
      beforeState: { status: room.status },
      afterState: { status: parseResult.data },
      reason: reason || "Manual front-desk status update",
      ipAddress: req.ip
    });

    res.json({ success: true, message: `Room ${room.room_number} status updated to ${parseResult.data}` });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 4. Update room price manually (Reception / Desk / Manager)
roomsRouter.patch("/:id/rate", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const roomId = String(req.params.id);
  const { ratePaise, rateRupees } = req.body;
  const targetPaise = ratePaise !== undefined ? Number(ratePaise) : Number(rateRupees) * 100;

  if (isNaN(targetPaise) || targetPaise < 0) {
    return res.status(400).json({ error: "Invalid rate provided. Must be non-negative number." });
  }

  const room = db.findRoomById(roomId);
  if (!room) {
    return res.status(404).json({ error: "Room not found." });
  }

  db.updateRoomRate(roomId, targetPaise);

  logAudit({
    userId: req.user?.id,
    action: "room:rate_change",
    entityType: "room",
    entityId: roomId,
    beforeState: { ratePaise: room.custom_rate_paise },
    afterState: { ratePaise: targetPaise },
    reason: "Manual room rate update",
    ipAddress: req.ip
  });

  res.json({ success: true, message: `Room ${room.room_number} price updated to ₹${targetPaise / 100}`, ratePaise: targetPaise });
});

// 5. Update Online Booking Price for a Room Type (Manager only)
roomsRouter.patch("/room-types/:id/price", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const typeId = String(req.params.id);
  const { baseRatePaise, baseRateRupees } = req.body;
  const targetPaise = baseRatePaise !== undefined ? Number(baseRatePaise) : Number(baseRateRupees) * 100;

  if (isNaN(targetPaise) || targetPaise <= 0) {
    return res.status(400).json({ error: "Invalid online rate provided." });
  }

  const success = db.updateRoomTypeBaseRate(typeId, targetPaise);
  if (!success) {
    return res.status(404).json({ error: "Room type not found." });
  }

  res.json({ success: true, message: `Online booking rate updated to ₹${targetPaise / 100}` });
});

// 6. Seed/Reset Property Rooms (Manager action)
roomsRouter.post("/seed", requireAuth, async (req: Request, res: Response) => {
  if (req.user?.role !== "manager" && req.user?.role !== "owner") {
    return res.status(403).json({ error: "Only managers and owners can seed rooms inventory." });
  }

  // Reset rooms to default inventory status for available rooms
  const defaultAvailable = ["103", "104", "106", "107", "201", "202", "203", "205", "206", "207", "208", "209"];
  for (const num of defaultAvailable) {
    const r = db.findRoomByNumber(num);
    if (r) {
      r.status = "available";
    }
  }
  const availRoomIds = new Set(defaultAvailable.map(num => db.findRoomByNumber(num)?.id).filter(Boolean));
  if ((db as any).data?.reservationRooms) {
    (db as any).data.reservationRooms = (db as any).data.reservationRooms.filter((rr: any) => !availRoomIds.has(rr.room_id));
  }
  if ((db as any).data?.stays) {
    (db as any).data.stays = (db as any).data.stays.filter((s: any) => !availRoomIds.has(s.room_id));
  }
  db.save();

  await seedDatabase(db);
  const rooms = db.getRooms();
  logAudit({
    userId: req.user?.id,
    action: "room:seed",
    entityType: "room",
    reason: "Seeded property rooms inventory",
    ipAddress: req.ip
  });
  res.json({ success: true, message: `Successfully seeded ${rooms.length} property rooms across 2 floors.`, count: rooms.length });
});
