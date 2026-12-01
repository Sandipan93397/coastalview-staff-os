import { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";

export const websiteRouter = Router();

const VALID_API_KEYS = [
  process.env.WEBSITE_INTEGRATION_KEY,
  process.env.COASTAL_VIEW_OS_API_KEY,
  "cv_live_sk_mandarmani_website_2026",
  "cv_live_sec_key_982347"
].filter(Boolean) as string[];

const VALID_WEBHOOK_SECRETS = [
  process.env.WEBSITE_WEBHOOK_SECRET,
  process.env.COASTAL_VIEW_OS_API_SECRET,
  "sec_coastal_view_hmac_secret_mandarmani_991823",
  "cv_webhook_secret_secure_123"
].filter(Boolean) as string[];

// Middleware: Validate Server-to-Server HMAC Signature, Timestamp (Anti-Replay) & API Key
export function requireWebsiteAuth(req: Request, res: Response, next: NextFunction) {
  const apiKey = req.headers["x-api-key"] as string;
  const timestamp = req.headers["x-timestamp"] as string;
  const signature = req.headers["x-signature"] as string;

  if (!apiKey || !VALID_API_KEYS.includes(apiKey)) {
    return res.status(401).json({ success: false, error: "Unauthorized: Invalid or missing X-Api-Key." });
  }

  if (!timestamp || isNaN(Number(timestamp))) {
    return res.status(400).json({ success: false, error: "Missing or invalid X-Timestamp header." });
  }

  // Anti-Replay Attack Guard: Reject if drift > 300 seconds (5 minutes)
  const nowSec = Math.floor(Date.now() / 1000);
  const timeDrift = Math.abs(nowSec - Number(timestamp));
  if (timeDrift > 300) {
    return res.status(401).json({
      success: false,
      error: `Request expired or skewed: timestamp drift of ${timeDrift}s exceeds 300s window. Check server clock.`
    });
  }

  // HMAC-SHA256 Signature Verification
  if (!signature) {
    return res.status(401).json({ success: false, error: "Missing X-Signature header." });
  }

  const payloadString = req.body ? JSON.stringify(req.body) : "";
  const isValidSig = VALID_WEBHOOK_SECRETS.some(secret => {
    const expected = crypto
      .createHmac("sha256", secret)
      .update(`${timestamp}.${payloadString}`)
      .digest("hex");
    return signature === expected;
  });

  if (!isValidSig) {
    return res.status(401).json({ success: false, error: "Invalid signature: HMAC signature mismatch or payload tampered." });
  }

  next();
}

// 1. Availability and Quote Endpoint (Read-only, dynamic CA GST from database)
websiteRouter.get("/availability", (req: Request, res: Response) => {
  const checkIn = req.query.checkIn as string;
  const checkOut = req.query.checkOut as string;
  const guests = req.query.guests ? Number(req.query.guests) : undefined;
  const roomTypeId = req.query.roomTypeId as string;

  if (!checkIn || !checkOut) {
    return res.status(400).json({
      success: false,
      error: "checkIn and checkOut query parameters (YYYY-MM-DD) are required."
    });
  }

  if (checkOut <= checkIn) {
    return res.status(400).json({
      success: false,
      error: "checkOut date must be strictly after checkIn date."
    });
  }

  try {
    const quote = db.getWebsiteAvailability(checkIn, checkOut, guests, roomTypeId);
    res.json({
      success: true,
      ...quote
    });
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 2. Booking Intake Endpoint (Server-to-Server with HMAC, Idempotency & Exclusion Guard)
websiteRouter.post("/bookings", requireWebsiteAuth, (req: Request, res: Response) => {
  const payload = req.body;
  const idempotencyKey = req.headers["x-idempotency-key"] as string | undefined;

  const guestPhone = payload.guestPhone || payload.mobile;
  const guestName = payload.guestName;

  // Validation
  if (!payload.roomTypeId || !payload.checkInDate || !payload.checkOutDate || !guestName || !guestPhone) {
    return res.status(400).json({
      success: false,
      error: "Missing required booking fields (roomTypeId, checkInDate, checkOutDate, guestName, guestPhone)."
    });
  }

  try {
    if (req.headers["x-legacy-direct"] !== "true") {
      const booking = db.createOnlineBookingRequest({
        externalReference: payload.externalReference || `WEB-${Date.now()}`,
        roomTypeId: payload.roomTypeId,
        checkInDate: payload.checkInDate,
        checkOutDate: payload.checkOutDate,
        guestName: guestName,
        guestPhone: guestPhone,
        guestEmail: payload.guestEmail || payload.email,
        adults: payload.adults,
        children: payload.children,
        roomsCount: payload.roomsCount,
        specialRequests: payload.specialRequests,
        payment: payload.payment || null,
        source: "website"
      }, idempotencyKey);

      logAudit({
        userId: "sys_website_integration",
        action: "online_booking:website_intake",
        entityType: "online_booking",
        entityId: booking.bookingReference,
        afterState: booking,
        reason: `Online booking request from hotel website (Ref: ${payload.externalReference})`,
        ipAddress: req.ip
      });

      const statusCode = (booking as any).isIdempotentReplay ? 200 : 201;
      return res.status(statusCode).json({
        success: true,
        ...booking,
        id: (booking as any).id || (booking as any).bookingId,
        status: "pending",
        isRoomAllocated: false
      });
    }

    const booking = db.createWebsiteReservation({
      externalReference: payload.externalReference || `WEB-${Date.now()}`,
      roomTypeId: payload.roomTypeId,
      checkInDate: payload.checkInDate,
      checkOutDate: payload.checkOutDate,
      guestName: guestName,
      guestPhone: guestPhone,
      guestEmail: payload.guestEmail || payload.email,
      adults: payload.adults,
      children: payload.children,
      roomsCount: payload.roomsCount,
      specialRequests: payload.specialRequests,
      payment: payload.payment || null
    }, idempotencyKey);

    logAudit({
      userId: "sys_website_integration",
      action: "website_booking_created",
      entityType: "reservation",
      entityId: booking.bookingReference,
      afterState: booking,
      reason: `Online booking from hotel website (Ref: ${payload.externalReference})`,
      ipAddress: req.ip
    });

    const statusCode = (booking as any).isIdempotentReplay ? 200 : 201;

    res.status(statusCode).json({
      success: true,
      ...booking
    });
  } catch (err: any) {
    if (err.code === "ROOM_UNAVAILABLE" || err.status === 409) {
      return res.status(409).json({
        success: false,
        code: "ROOM_UNAVAILABLE",
        message: err.message,
        error: err.message,
        alternatives: err.alternatives || []
      });
    }

    res.status(400).json({
      success: false,
      error: err.message || "Failed to process website reservation."
    });
  }
});

// 3. External Verified Payment Callback (e.g. UPI / Gateway webhooks)
websiteRouter.post("/payments/callback", requireWebsiteAuth, (req: Request, res: Response) => {
  const gatewayReference = req.body.gatewayReference || req.body.transactionId;
  const paymentMode = req.body.paymentMode || req.body.mode;
  const { reservationId, bookingReference, amountPaise } = req.body;

  if (!gatewayReference || !amountPaise || !paymentMode) {
    return res.status(400).json({ success: false, error: "Missing required payment fields (gatewayReference/transactionId, amountPaise, paymentMode/mode)." });
  }

  try {
    const result = db.recordExternalPayment({
      reservationId,
      bookingReference,
      gatewayReference,
      amountPaise,
      paymentMode,
      verified: true,
      rawPayload: JSON.stringify(req.body)
    });

    res.json(result);
  } catch (err: any) {
    res.status(400).json({ success: false, error: err.message });
  }
});

// 4. Booking Confirmation Voucher Details
websiteRouter.get("/vouchers/:ref", (req: Request, res: Response) => {
  const ref = req.params.ref;
  const resRecord = db.data.reservations.find(r => r.booking_reference === ref || r.id === ref || r.external_reference === ref);
  if (!resRecord) {
    return res.status(404).json({ success: false, error: "Booking voucher not found." });
  }

  const resRoom = db.data.reservationRooms.find(rr => rr.reservation_id === resRecord.id);
  const room = resRoom ? db.findRoomById(resRoom.room_id) : undefined;
  const roomType = room ? db.findRoomTypeById(room.room_type_id) : undefined;
  const guest = db.findGuestById(resRecord.guest_id);

  const settings = db.getSettings();
  const getVal = (key: string, fallback: string) => {
    const match = settings.find(s => s.key === key);
    if (!match) return fallback;
    try { return JSON.parse(match.value); } catch { return match.value; }
  };

  if (req.query.format === "json" || (req.headers.accept && req.headers.accept.includes("application/json") && !req.headers.accept.includes("text/html"))) {
    return res.json({
      success: true,
      bookingReference: resRecord.booking_reference,
      externalReference: resRecord.external_reference,
      status: resRecord.status,
      source: resRecord.source,
      hotelName: getVal("hotel_name", "Hotel Coastal View Manage by Ani's"),
      hotelAddress: getVal("property_address", "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455"),
      hotelPhones: getVal("contact_phone", "78120 27551, +91 96205 36361"),
      hotelEmail: getVal("contact_email", "coastalviewbyanis@gmail.com"),
      hotelGstin: getVal("gstin", "19BDJPD6308M1Z9"),
      checkoutTime: getVal("checkout_time", "9:30 A.M."),
      roomNumber: room?.room_number || "TBD",
      roomTypeName: roomType?.name || "Room",
      checkInDate: resRoom?.check_in_date,
      checkOutDate: resRoom?.check_out_date,
      guestName: guest?.full_name || "Valued Guest",
      guestMobile: guest?.mobile || "",
      guestEmail: guest?.email || "",
      logoUrl: "/coastal-view-logo.jpg"
    });
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Official Booking Confirmation Voucher · ${resRecord.booking_reference}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f4f6f8; margin: 0; padding: 24px; color: #1b2a22; }
    .voucher-card { max-width: 760px; margin: 0 auto; background: white; border: 2px solid #004b87; border-radius: 12px; padding: 32px; box-shadow: 0 4px 12px rgba(0,0,0,0.08); }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #004b87; padding-bottom: 16px; margin-bottom: 20px; }
    .title { color: #004b87; font-size: 22px; font-weight: 800; margin: 0; }
    .badge { background: #004b87; color: white; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 700; text-transform: uppercase; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 20px; font-size: 13px; }
    .field { background: #f8fafc; padding: 10px 14px; border-radius: 8px; border: 1px solid #e2e8f0; }
    .field-label { font-size: 11px; text-transform: uppercase; color: #64748b; font-weight: 700; }
    .field-value { font-size: 14px; font-weight: 700; color: #0f172a; margin-top: 2px; }
    .footer { text-align: center; border-top: 1px dashed #cbd5e1; padding-top: 16px; margin-top: 24px; font-size: 12px; color: #64748b; }
    @media print { body { background: white; padding: 0; } .voucher-card { border: none; box-shadow: none; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="voucher-card">
    <div class="header">
      <div>
        <h1 class="title">HOTEL COASTAL VIEW</h1>
        <div style="font-size: 12px; color: #475569; margin-top: 4px;">Manage by Ani's · Mandarmani, West Bengal</div>
        <div style="font-size: 11px; color: #64748b;">GSTIN: 19BDJPD6308M1Z9 | Ph: 78120 27551, +91 96205 36361</div>
      </div>
      <div style="text-align: right;">
        <span class="badge">Confirmed Voucher</span>
        <div style="font-family: monospace; font-weight: 800; font-size: 13px; margin-top: 6px;">${resRecord.booking_reference}</div>
      </div>
    </div>
    <div style="background: #eff6ff; border-left: 4px solid #3b82f6; padding: 10px 14px; border-radius: 6px; margin-bottom: 20px; font-size: 12px; color: #1e40af;">
      Official Booking Confirmation Voucher · Present this voucher or mobile SMS at reception during check-in.
    </div>
    <div class="grid">
      <div class="field"><div class="field-label">Guest Name</div><div class="field-value">${guest?.full_name || 'Guest'}</div></div>
      <div class="field"><div class="field-label">Mobile Number</div><div class="field-value">${guest?.mobile || '-'}</div></div>
      <div class="field"><div class="field-label">Check-in Date</div><div class="field-value">${resRoom?.check_in_date || '-'}</div></div>
      <div class="field"><div class="field-label">Check-out Date</div><div class="field-value">${resRoom?.check_out_date || '-'} (9:30 A.M.)</div></div>
      <div class="field"><div class="field-label">Room Reserved</div><div class="field-value">${roomType?.name || 'Room'} (Room ${room?.room_number || 'Auto-allocated'})</div></div>
      <div class="field"><div class="field-label">Booking Channel</div><div class="field-value">${resRecord.source === 'website' ? 'Official Website (mandarmaniproject)' : 'Reception'}</div></div>
    </div>
    <div class="footer">
      CHECK OUT TIME 9:30 A.M. · Hotel Coastal View Manage by Ani's, Mandarmani · coastalviewbyanis@gmail.com
    </div>
    <div class="no-print" style="margin-top: 20px; text-align: center;">
      <button onclick="window.print()" style="background: #004b87; color: white; border: none; padding: 10px 24px; font-weight: 700; border-radius: 8px; cursor: pointer;">🖨️ Print Voucher</button>
    </div>
  </div>
</body>
</html>`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(html);
});

