import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { SettleBillPayload } from "@coastal-view/shared";
import {
  confirmStayExtension,
  executeRoomMove,
  getAvailableRoomsForMove,
  previewStayExtension
} from "./stays.extend-move.service.js";

export const checkoutRouter = Router();

// 1. Get folio details for a room
checkoutRouter.get("/folio/:roomNumber", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const roomNumber = String(req.params.roomNumber);
  const folio = db.getFolioForRoom(roomNumber);
  if (!folio) {
    return res.status(404).json({ error: `No active stay found for Room ${roomNumber}` });
  }

  // Format accompanying occupants without ID numbers
  const occupants = (folio.occupants || []).map(o => ({
    name: o.guest?.full_name || "Guest",
    role: o.role,
    isUnder18: Boolean(o.is_under_18 || (o.guest?.age !== undefined && o.guest.age !== null && Number(o.guest.age) < 18)),
    age: o.guest?.age
  }));

  res.json({
    roomNumber,
    stayId: folio.stay.id,
    guestName: folio.leadGuest?.full_name || "Valued Guest",
    guestMobile: folio.leadGuest?.mobile || "",
    occupants,
    roomType: folio.roomType?.name || "Room",
    checkInDate: folio.stay.check_in_date,
    checkOutDate: folio.stay.check_out_date,
    nights: folio.nights,
    roomChargesPaise: folio.roomChargesPaise,
    bedChargesPaise: folio.bedChargesPaise,
    otherChargesPaise: folio.otherChargesPaise,
    foodOrders: folio.foodOrders,
    foodTotalPaise: folio.foodTotalPaise,
    extraFolio: folio.extraFolio,
    perNightRatePaise: folio.perNightRatePaise,
    roomGstPercent: folio.roomGstPercent,
    foodGstPercent: folio.foodGstPercent,
    accommodationTaxablePaise: folio.accommodationTaxablePaise,
    gstMode: folio.gstMode,
    gstOverridePercent: folio.gstOverridePercent,
    subtotalPaise: folio.subtotalPaise,
    cgstPaise: folio.cgstPaise,
    sgstPaise: folio.sgstPaise,
    totalGstPaise: folio.totalGstPaise,
    advancePaidPaise: folio.advancePaidPaise,
    balanceDuePaise: folio.balanceDuePaise
  });
});

// 2. Settle bill and generate GST tax invoice
checkoutRouter.post("/settle", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  const payload: SettleBillPayload = req.body;
  const staffUserId = (req as any).user?.id || "usr_reception";

  if (!payload.stayId) {
    return res.status(400).json({ error: "stayId is required for settlement" });
  }

  try {
    const invoice = db.settleFolio(payload, staffUserId);
    await flushPostgresWrites(db, { timeoutMs: 2500 });
    res.status(201).json({
      success: true,
      invoice
    });
  } catch (err: any) {
    console.error("Settlement error:", err);
    res.status(400).json({ error: err.message || "Failed to settle folio and generate invoice" });
  }
});

// 3. Get invoice by ID
checkoutRouter.get("/invoice/:id", (req: Request, res: Response) => {
  const id = String(req.params.id);
  const invoice = db.getInvoiceById(id) || db.getInvoiceByNumber(id);
  if (!invoice) {
    return res.status(404).json({ error: "Invoice not found" });
  }
  res.json({ invoice });
});

// 4. List all invoices
checkoutRouter.get("/invoices", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const invoices = db.getInvoices();
  res.json({ invoices });
});

// 5. Resend invoice email
checkoutRouter.post("/invoice/:id/resend-email", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const id = String(req.params.id);
  const staffUserId = (req as any).user?.id || "usr_reception";
  const { recipient } = req.body;
  try {
    const result = db.resendInvoiceEmail(id, recipient, staffUserId);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to resend invoice email" });
  }
});

// 6. Extend Stay
checkoutRouter.post("/stay/:stayId/extend", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  const stayId = String(req.params.stayId);
  const staffUserId = (req as any).user?.id || "usr_reception";
  const { newCheckOutDate, reason, allowRoomChange } = req.body;

  if (!newCheckOutDate) {
    return res.status(400).json({ error: "newCheckOutDate is required" });
  }

  try {
    const result = db.extendStay(stayId, newCheckOutDate, staffUserId, reason, allowRoomChange);
    await flushPostgresWrites(db, { timeoutMs: 2500 });
    res.json({
      success: true,
      stay: result.stay,
      additionalFeePaise: result.additionalFeePaise,
      stayChange: result.stayChange
    });
  } catch (err: any) {
    const isConflict = err.message?.includes("not available") || err.message?.includes("Conflicting");
    res.status(isConflict ? 409 : 400).json({ error: err.message });
  }
});

// 7. Late Check-out
checkoutRouter.post("/stay/:stayId/late-checkout", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  const stayId = String(req.params.stayId);
  const staffUserId = (req as any).user?.id || "usr_reception";
  const { newCheckOutTime, reason, customFeePaise, managerApproved } = req.body;

  if (!newCheckOutTime) {
    return res.status(400).json({ error: "newCheckOutTime is required" });
  }

  try {
    const result = db.setLateCheckout(stayId, newCheckOutTime, staffUserId, reason, customFeePaise, managerApproved);
    await flushPostgresWrites(db, { timeoutMs: 2500 });
    res.json({
      success: true,
      stay: result.stay,
      feePaise: result.feePaise,
      stayChange: result.stayChange
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 8. Early Check-out
checkoutRouter.post("/stay/:stayId/early-checkout", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  const stayId = String(req.params.stayId);
  const staffUserId = (req as any).user?.id || "usr_reception";
  const { reason, overridePolicy, managerOverrideReason } = req.body;

  try {
    const result = db.performEarlyCheckout(stayId, staffUserId, reason, overridePolicy, managerOverrideReason);
    await flushPostgresWrites(db, { timeoutMs: 2500 });
    res.json({
      success: true,
      stay: result.stay,
      refundOrAdjustmentPaise: result.refundOrAdjustmentPaise,
      stayChange: result.stayChange
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 9. Stay Change History
checkoutRouter.get("/stay/:stayId/history", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const stayId = String(req.params.stayId);
  const changes = db.getStayChanges(stayId);
  res.json({ changes });
});

// 10. Checkout Reminders History
checkoutRouter.get("/stay/:stayId/reminders", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const stayId = String(req.params.stayId);
  const reminders = db.getCheckoutReminders(stayId);
  res.json({ reminders });
});

// 11. Extend Hourly Stay
checkoutRouter.post("/stay/:stayId/extend-hourly", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const stayId = String(req.params.stayId);
  const staffUserId = (req as any).user?.id || "usr_reception";
  const userRole = String((req as any).user?.role || "").toLowerCase();
  const { extraHours, extraMinutes, pricePaise, gstMode, reason, overrideConflictReason } = req.body;

  if (extraHours === undefined || pricePaise === undefined) {
    return res.status(400).json({ error: "extraHours and pricePaise are required" });
  }
  if (overrideConflictReason?.trim() && !["owner", "manager"].includes(userRole)) {
    return res.status(403).json({ error: "Only a manager or owner can override an upcoming booking conflict." });
  }

  try {
    const result = db.extendHourlyStay(stayId, {
      extraHours: Number(extraHours),
      extraMinutes: Number(extraMinutes || 0),
      pricePaise: Number(pricePaise),
      gstMode: gstMode === "inclusive" ? "inclusive" : "exclusive",
      reason,
      overrideConflictReason
    }, staffUserId);
    res.json({ success: true, ...result });
  } catch (err: any) {
    if (err.statusCode === 409) {
      return res.status(409).json({
        error: err.message,
        latestPossibleCheckOutAt: err.latestPossibleCheckOutAt,
        conflicts: err.conflicts
      });
    }
    res.status(400).json({ error: err.message });
  }
});

// 12. Convert Hourly Stay to Overnight
checkoutRouter.post("/stay/:stayId/convert-to-overnight", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  const stayId = String(req.params.stayId);
  const staffUserId = (req as any).user?.id || "usr_reception";
  const { checkOutDate, priceMode, manualRatePerNightPaise, reason } = req.body;

  if (!checkOutDate) {
    return res.status(400).json({ error: "checkOutDate is required" });
  }

  try {
    const result = db.convertHourlyToOvernight(stayId, {
      checkOutDate,
      priceMode: priceMode === "rate_plan" ? "rate_plan" : "manual",
      manualRatePerNightPaise: manualRatePerNightPaise !== undefined ? Number(manualRatePerNightPaise) : undefined,
      reason
    }, staffUserId);
    await flushPostgresWrites(db, { timeoutMs: 2500 });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(err.statusCode === 409 ? 409 : 400).json({ error: err.message });
  }
});

// 13. Update Stay Price (Manager/Owner only post-check-in)
checkoutRouter.patch("/stay/:stayId/price", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const stayId = String(req.params.stayId);
  const staffUserId = (req as any).user?.id || "usr_manager";
  const { newAmountPaise, reason } = req.body;

  if (newAmountPaise === undefined || !reason?.trim()) {
    return res.status(400).json({ error: "newAmountPaise and reason are required" });
  }

  try {
    const result = db.updateStayPrice(stayId, Number(newAmountPaise), reason, staffUserId);
    await flushPostgresWrites(db, { timeoutMs: 2500 });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 14. Extend Stay Preview (Date, Time / Late Check-out, Hourly)
checkoutRouter.post("/stay/:stayId/extend/preview", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  try {
    const preview = previewStayExtension(db, String(req.params.stayId), req.body || {});
    res.json({ success: true, preview });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 15. Extend Stay Confirm (Atomic Transaction + Stops Overdue Alarms + Reschedules Reminders)
checkoutRouter.post("/stay/:stayId/extend/confirm", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  try {
    const result = confirmStayExtension(
      db,
      String(req.params.stayId),
      req.user!.id,
      req.user!.role,
      req.body || {}
    );
    await flushPostgresWrites(db, { timeoutMs: 2500 });
    res.json({ success: true, ...result });
  } catch (err: any) {
    const status = err.message?.startsWith("Conflict:") ? 409 : err.message?.includes("Manager or Owner") ? 403 : 400;
    res.status(status).json({ error: err.message });
  }
});

// 16. Available Rooms for Room Move (Filtered for remaining window + clean status)
checkoutRouter.get("/stay/:stayId/move-rooms/available", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  try {
    const checkOutOverride = typeof req.query.checkOutDate === "string" ? req.query.checkOutDate : undefined;
    const data = getAvailableRoomsForMove(db, String(req.params.stayId), checkOutOverride);
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 17. Move Room (Immediate or Scheduled, with optional Combined Move & Extend)
checkoutRouter.post("/stay/:stayId/move-room", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  try {
    const result = executeRoomMove(
      db,
      String(req.params.stayId),
      req.user!.id,
      req.user!.role,
      req.body || {}
    );
    await flushPostgresWrites(db, { timeoutMs: 2500 });
    res.json({ success: true, ...result });
  } catch (err: any) {
    const status = err.message?.includes("conflict") || err.message?.includes("not clean") ? 409 : err.message?.includes("Manager or Owner") || err.message?.includes("Manager approval") ? 403 : 400;
    res.status(status).json({ error: err.message });
  }
});
