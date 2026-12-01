import { Router, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { db } from "../../db/client.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { checkoutReminderEngine } from "./checkout-reminders.service.js";

export const remindersRouter = Router();

// Rate limiter for public guest extension link (10 requests per 15 mins per IP)
const publicLinkLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: { error: "Too many requests. Please try again later or contact reception directly." },
  standardHeaders: true,
  legacyHeaders: false
});

// 1. Public Guest: Fetch extension request status/details by Token
remindersRouter.get("/public/extension-request/:token", publicLinkLimiter, (req: Request, res: Response) => {
  const token = String(req.params.token);
  const data = db.getExtensionRequestByToken(token);

  if (!data) {
    return res.status(404).json({ error: "Invalid or expired link. Please contact reception." });
  }

  // Security: Check token expiry (active stays retain access)
  if (data.stay.status !== "active" && new Date(data.request.expires_at) < new Date()) {
    return res.status(410).json({
      error: "This request link has expired.",
      status: "expired"
    });
  }

  // Security: Return ONLY minimal data needed for the guest request screen
  res.json({
    token: data.request.token,
    status: data.request.status,
    roomNumber: data.stay.room_number,
    guestName: data.leadGuestName,
    currentCheckOutDate: data.stay.check_out_date,
    currentCheckOutTime: data.stay.late_checkout_time || db.getSettingValue("standard_checkout_time", "09:30"),
    requestedCheckOutDate: data.request.requested_check_out_date,
    requestedCheckOutTime: data.request.requested_check_out_time,
    guestNotes: data.request.guest_notes,
    decisionReason: data.request.decision_reason
  });
});

// 2. Public Guest: Submit extension or late check-out request
remindersRouter.post("/public/extension-request/:token", publicLinkLimiter, (req: Request, res: Response) => {
  const token = String(req.params.token);
  const data = db.getExtensionRequestByToken(token);

  if (!data) {
    return res.status(404).json({ error: "Invalid or expired link." });
  }

  if (new Date(data.request.expires_at) < new Date()) {
    return res.status(410).json({ error: "This request link has expired." });
  }

  if (data.request.status !== "pending") {
    return res.status(400).json({ error: `This request has already been ${data.request.status}.` });
  }

  const { requestedCheckOutDate, requestedCheckOutTime, guestNotes } = req.body;

  if (!requestedCheckOutDate && !requestedCheckOutTime) {
    return res.status(400).json({ error: "Please provide either a new check-out date or requested late check-out time." });
  }

  data.request.requested_check_out_date = requestedCheckOutDate || null;
  data.request.requested_check_out_time = requestedCheckOutTime || null;
  data.request.guest_notes = guestNotes ? String(guestNotes).slice(0, 500) : null;
  data.request.request_type = requestedCheckOutDate ? "extension" : "late_checkout";
  data.request.updated_at = new Date().toISOString();

  // Create or update normal-priority alarm for reception
  db.createAlarm({
    title: `Guest Request: ${data.request.request_type === "extension" ? "Extend Stay" : "Late Check-out"} (Room ${data.stay.room_number})`,
    description: `Room ${data.stay.room_number} requested ${data.request.request_type === "extension" ? `extension to ${requestedCheckOutDate}` : `late check-out at ${requestedCheckOutTime}`}.${guestNotes ? ` Note: "${guestNotes}"` : ""}`,
    category: "front_desk",
    urgency: "medium",
    targetRoles: ["reception", "manager"],
    roomNumber: data.stay.room_number
  });

  db.save();

  res.json({
    success: true,
    message: "Your request has been submitted to reception. You will be notified shortly.",
    request: {
      status: data.request.status,
      requestedCheckOutDate: data.request.requested_check_out_date,
      requestedCheckOutTime: data.request.requested_check_out_time,
      guestNotes: data.request.guest_notes
    }
  });
});

// 3. Staff: List extension requests
remindersRouter.get("/requests", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const stayId = req.query.stayId as string | undefined;
  const requests = db.getExtensionRequests(stayId);
  res.json({ requests });
});

// 4. Staff: Decide on extension request (Confirm / Decline)
remindersRouter.post("/request/:id/decide", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const id = String(req.params.id);
  const staffUserId = (req as any).user?.id || "usr_reception";
  const { status, reason } = req.body;

  if (!status || !["approved", "declined"].includes(status)) {
    return res.status(400).json({ error: "status must be 'approved' or 'declined'" });
  }

  try {
    const updated = db.decideExtensionRequest(id, status, staffUserId, reason);
    res.json({ success: true, request: updated });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 5. Admin/Test: Trigger reminder and staff alert sweeper
remindersRouter.post("/trigger-sweeper", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  const simulatedNowIso = req.body.simulatedNowIso;
  try {
    const reminderResult = await checkoutReminderEngine.processDueReminders(simulatedNowIso);
    await checkoutReminderEngine.processStaffAlerts(simulatedNowIso);
    res.json({
      success: true,
      reminders: reminderResult,
      timestamp: simulatedNowIso || new Date().toISOString()
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// 6. Preview Template
remindersRouter.post("/preview-template", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const { step, stayId, lang } = req.body;
  const stay = stayId ? db.getStays().find(s => s.id === stayId) : db.getStays()[0];
  const sampleStay = stay || {
    id: "STY-SAMPLE-101",
    room_number: "101",
    check_in_date: "2026-11-28",
    check_out_date: "2026-11-29",
    late_checkout_time: null,
    rent_per_night_paise: 250000,
    status: "active" as const,
    created_at: new Date().toISOString()
  };

  const template = checkoutReminderEngine.renderTemplateForStep(
    Number(step) as 1 | 2 | 3 | 4,
    sampleStay as any,
    "Rahul Sharma",
    lang || "en"
  );

  res.json({ preview: template });
});
