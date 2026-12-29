import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { formatIstDateIso } from "../../utils/ist.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { CalendarAlertStatus } from "@coastal-view/shared";

export const calendarRouter = Router();

// Strictly enforce owner, manager, reception on all calendar endpoints
calendarRouter.use(requireAuth, requireRole(["owner", "manager", "reception"]));

// 1. GET /api/v1/calendar — Tape Chart, Month Summary & Active Date Alerts
calendarRouter.get("/", (req: Request, res: Response) => {
  const startDate = (req.query.startDate as string) || formatIstDateIso();
  const days = Math.min(60, Math.max(7, Number(req.query.days) || 14));
  const endObj = new Date(`${startDate}T00:00:00Z`);
  endObj.setUTCDate(endObj.getUTCDate() + days);
  const endDate = (req.query.endDate as string) || endObj.toISOString().split("T")[0];
  const hideTestData = req.query.hideTestData !== "false";
  const showPending = req.query.showPending !== "false";

  try {
    db.evaluateDateAlerts(startDate, endDate);
    const data = db.getAvailabilityCalendarData(startDate, endDate, { hideTestData, showPending });
    res.json({ ...data, success: true });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 2. GET /api/v1/calendar/available-rooms — Room picker for exact stay dates
calendarRouter.get("/available-rooms", (req: Request, res: Response) => {
  const checkInDate = req.query.checkInDate as string;
  const checkOutDate = req.query.checkOutDate as string;
  const excludeReservationId = req.query.excludeReservationId as string | undefined;

  if (!checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "checkInDate and checkOutDate are required" });
  }

  const rooms = db.getRooms();
  const roomTypes = db.getRoomTypes();
  const rtMap = new Map(roomTypes.map(rt => [rt.id, rt]));

  const pickerRooms = rooms.map(room => {
    const rt = rtMap.get(room.room_type_id);
    if ((room.status as string) === "maintenance" || (room.status as string) === "out_of_service") {
      return {
        id: room.id,
        roomNumber: room.room_number,
        floor: room.floor,
        roomTypeId: room.room_type_id,
        roomTypeName: rt?.name || "Standard",
        baseRatePaise: room.custom_rate_paise || rt?.base_rate_paise || 250000,
        selectable: false,
        reason: "Under maintenance"
      };
    }

    const avail = db.checkRoomAvailabilityDetailed(room.id, checkInDate, checkOutDate, undefined, excludeReservationId);
    if (!avail.available) {
      const first = avail.conflicts[0];
      const reason = first?.type === "block"
        ? `Blocked (${first.reason || "Manager block"})`
        : first?.type === "stay"
          ? "Occupied / In-house"
          : `Booked (${first?.ref || "Confirmed"})`;
      return {
        id: room.id,
        roomNumber: room.room_number,
        floor: room.floor,
        roomTypeId: room.room_type_id,
        roomTypeName: rt?.name || "Standard",
        baseRatePaise: room.custom_rate_paise || rt?.base_rate_paise || 250000,
        selectable: false,
        reason
      };
    }

    return {
      id: room.id,
      roomNumber: room.room_number,
      floor: room.floor,
      roomTypeId: room.room_type_id,
      roomTypeName: rt?.name || "Standard",
      baseRatePaise: room.custom_rate_paise || rt?.base_rate_paise || 250000,
      selectable: true,
      reason: null
    };
  });

  res.json({ success: true, rooms: pickerRooms });
});

// 3. POST /api/v1/calendar/blocks — Create Manager Room Block
calendarRouter.post("/blocks", requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const { roomId, checkInDate, checkOutDate, reason, note } = req.body;
  if (!roomId || !checkInDate || !checkOutDate || !reason) {
    return res.status(400).json({ error: "roomId, checkInDate, checkOutDate, and reason are required" });
  }

  try {
    const block = db.createRoomBlock({ roomId, checkInDate, checkOutDate, reason, note }, req.user!.id);
    logAudit({
      userId: req.user!.id,
      action: "calendar:block_created",
      entityType: "room_block",
      entityId: block.id,
      afterState: block,
      reason: `Blocked Room ${block.roomNumber} (${checkInDate} to ${checkOutDate}): ${reason}`,
      ipAddress: req.ip
    });
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    const alerts = db.getCalendarAlerts("open");
    res.status(201).json({
      success: true,
      block,
      summary: `Room ${block.roomNumber} blocked ${checkInDate} to ${checkOutDate} (${reason})`,
      alerts
    });
  } catch (err: any) {
    const isConflict = err.message?.toLowerCase().includes("conflict") || err.message?.toLowerCase().includes("booked") || err.message?.toLowerCase().includes("not available");
    res.status(isConflict ? 409 : 400).json({ success: false, error: err.message });
  }
});

// 4. DELETE /api/v1/calendar/blocks/:id — Remove Manager Room Block
calendarRouter.delete("/blocks/:id", requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const ok = db.deleteRoomBlock(id, req.user!.id);
  if (!ok) {
    return res.status(404).json({ error: "Room block not found" });
  }
  logAudit({
    userId: req.user!.id,
    action: "calendar:block_deleted",
    entityType: "room_block",
    entityId: id,
    reason: "Manager removed room block",
    ipAddress: req.ip
  });
  await flushPostgresWrites(db, { timeoutMs: 2_500 });
  res.json({ success: true });
});

// 5. Alerts Endpoints
calendarRouter.get("/alerts", (req: Request, res: Response) => {
  const status = req.query.status as CalendarAlertStatus | undefined;
  const alerts = db.getCalendarAlerts(status);
  res.json({ success: true, alerts });
});

calendarRouter.post("/alerts/:id/acknowledge", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const ok = db.acknowledgeCalendarAlert(id, req.user!.id);
  if (!ok) return res.status(404).json({ error: "Alert not found" });
  logAudit({ userId: req.user!.id, action: "calendar:alert_acknowledged", entityType: "calendar_alert", entityId: id, ipAddress: req.ip });
  await flushPostgresWrites(db, { timeoutMs: 2_500 });
  res.json({ success: true });
});

calendarRouter.post("/alerts/:id/snooze", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const durationMinutes = Number(req.body?.durationMinutes) || 60;
  const ok = db.snoozeCalendarAlert(id, durationMinutes);
  if (!ok) return res.status(404).json({ error: "Alert not found" });
  logAudit({ userId: req.user!.id, action: "calendar:alert_snoozed", entityType: "calendar_alert", entityId: id, reason: `Snoozed ${durationMinutes}m`, ipAddress: req.ip });
  await flushPostgresWrites(db, { timeoutMs: 2_500 });
  res.json({ success: true });
});

calendarRouter.post("/alerts/:id/resolve", async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const ok = db.resolveCalendarAlert(id, req.user!.id);
  if (!ok) return res.status(404).json({ error: "Alert not found" });
  logAudit({ userId: req.user!.id, action: "calendar:alert_resolved", entityType: "calendar_alert", entityId: id, ipAddress: req.ip });
  await flushPostgresWrites(db, { timeoutMs: 2_500 });
  res.json({ success: true });
});

// 6. POST /api/v1/calendar/confirm — Confirm Pending Website Booking with Room Picker
calendarRouter.post("/confirm", async (req: Request, res: Response) => {
  const { bookingId, roomId, roomChangeReason, finalPricePaise, note, gstRateMode, gstOverridePercent } = req.body;
  if (!bookingId || !roomId) {
    return res.status(400).json({ error: "bookingId and roomId are required" });
  }

  try {
    const result = db.confirmWebsiteBooking(
      bookingId,
      { roomId, roomChangeReason, finalPricePaise, note, gstRateMode, gstOverridePercent },
      req.user!.id
    );
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    const alerts = db.getCalendarAlerts("open");
    res.json({ ...result, alerts });
  } catch (err: any) {
    const msg = err.message || "Failed to confirm booking";
    const isConflict = msg.includes("Already handled") || msg.includes("not available");
    res.status(isConflict ? 409 : 400).json({ success: false, error: msg });
  }
});

// 7. POST /api/v1/calendar/cancel — Cancel Website Booking or Reservation
calendarRouter.post("/cancel", async (req: Request, res: Response) => {
  const { bookingId, reason, note } = req.body;
  if (!bookingId || !reason) {
    return res.status(400).json({ error: "bookingId and reason are required" });
  }

  try {
    const result = db.cancelWebsiteBooking(bookingId, { reason, note }, req.user!.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    const alerts = db.getCalendarAlerts("open");
    res.json({ ...result, alerts });
  } catch (err: any) {
    const msg = err.message || "Failed to cancel booking";
    const isForbidden = msg.toLowerCase().includes("manager");
    res.status(isForbidden ? 403 : 400).json({ success: false, error: msg });
  }
});

// 8. POST /api/v1/calendar/move — Move Booking to New Room or Dates
calendarRouter.post("/move", async (req: Request, res: Response) => {
  const { reservationId, newRoomId, targetRoomId, targetCheckInDate, targetCheckOutDate, reason, newPricePaise } = req.body;
  if (!reservationId) {
    return res.status(400).json({ error: "reservationId is required" });
  }

  try {
    const result = db.moveBooking(reservationId, { newRoomId: newRoomId || targetRoomId || "", targetRoomId: targetRoomId || newRoomId, targetCheckInDate, targetCheckOutDate, reason, newPricePaise } as any, req.user!.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    const alerts = db.getCalendarAlerts("open");
    res.json({ ...result, alerts });
  } catch (err: any) {
    const isConflict = err.message?.includes("not available");
    res.status(isConflict ? 409 : 400).json({ success: false, error: err.message });
  }
});

// 9. POST /api/v1/calendar/extend & /shorten
calendarRouter.post("/extend", async (req: Request, res: Response) => {
  const { reservationId, newCheckOutDate } = req.body;
  if (!reservationId || !newCheckOutDate) {
    return res.status(400).json({ error: "reservationId and newCheckOutDate are required" });
  }
  try {
    const result = db.extendBooking(reservationId, newCheckOutDate, req.user!.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    const alerts = db.getCalendarAlerts("open");
    res.json({ ...result, alerts });
  } catch (err: any) {
    const isConflict = err.message?.includes("not available");
    res.status(isConflict ? 409 : 400).json({ success: false, error: err.message });
  }
});

calendarRouter.post("/shorten", async (req: Request, res: Response) => {
  const { reservationId, newCheckOutDate } = req.body;
  if (!reservationId || !newCheckOutDate) {
    return res.status(400).json({ error: "reservationId and newCheckOutDate are required" });
  }
  try {
    const result = db.shortenBooking(reservationId, newCheckOutDate, req.user!.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    const alerts = db.getCalendarAlerts("open");
    res.json({ ...result, alerts });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});
