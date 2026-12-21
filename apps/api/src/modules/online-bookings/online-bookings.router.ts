import { Router, Request, Response } from "express";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { broadcastAlarmEvent, mapAlarmToDTO } from "../alarms/alarms.router.js";
import { parseOtaBookingText } from "./ota-parser.js";
import {
  PermissionCode,
  OnlineBookingStatus,
  PreArrivalSubmitPayload,
  AcceptBookingPayload,
  RejectBookingPayload
} from "@coastal-view/shared";

export const onlineBookingsRouter = Router();

// ==========================================
// 1. PUBLIC PRE-ARRIVAL GUEST PORTAL ENDPOINTS
// ==========================================

// Rate limit map for public pre-arrival submissions (in-memory, window 60s)
const ipRequestCounts = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(req: Request, res: Response, maxReqs = 30): boolean {
  const ip = req.ip || req.socket.remoteAddress || "unknown_ip";
  const now = Date.now();
  const record = ipRequestCounts.get(ip);

  if (!record || now > record.resetAt) {
    ipRequestCounts.set(ip, { count: 1, resetAt: now + 60000 });
    return true;
  }

  if (record.count >= maxReqs) {
    res.status(429).json({ error: "Too many requests. Please wait a minute before retrying." });
    return false;
  }

  record.count++;
  return true;
}

// 1.1 Fetch Pre-Arrival booking data by secure token
onlineBookingsRouter.get("/public/pre-arrival/:token", (req: Request, res: Response) => {
  if (!checkRateLimit(req, res)) return;

  const token = (Array.isArray(req.params.token) ? req.params.token[0] : req.params.token) as string;
  const result = db.findPreArrivalLink(token);

  if (!result || !result.booking) {
    return res.status(404).json({
      error: "This pre-arrival link is invalid, expired, or the booking has already been closed."
    });
  }

  // Return sanitized booking info (never expose staff IDs, raw hashes, or other guest private data)
  res.json({
    success: true,
    booking: {
      id: result.booking.id,
      reference: result.booking.reference,
      guestName: result.booking.guestName,
      checkInDate: result.booking.checkInDate,
      checkOutDate: result.booking.checkOutDate,
      nights: result.booking.nights,
      roomTypeName: result.booking.requestedRoomTypeName,
      adults: result.booking.adults,
      children: result.booking.children,
      status: result.booking.status,
      guests: result.booking.guests?.map(g => ({
        id: g.id,
        role: g.role,
        name: g.name,
        dateOfBirth: g.dateOfBirth,
        age: g.age,
        gender: g.gender,
        nationality: g.nationality,
        idStatus: g.idStatus,
        hasDocument: Boolean(g.idDocument)
      }))
    },
    consentObtained: result.link.consent_obtained,
    // DPDP notice text
    dpdpNotice: "Your identification documents are collected strictly for mandatory hospitality regulatory compliance, encrypted in our secure digital vault, and accessible only to authorized staff. They will never be shared for marketing purposes."
    // TODO: CONFIRM WITH LAWYER - DPDP Act Compliance & Consent Retention
  });
});

// 1.2 Submit Guest ID documents & DPDP Consent
onlineBookingsRouter.post("/public/pre-arrival/:token", async (req: Request, res: Response) => {
  if (!checkRateLimit(req, res)) return;

  const token = (Array.isArray(req.params.token) ? req.params.token[0] : req.params.token) as string;
  const payload: PreArrivalSubmitPayload = req.body;

  if (!payload || !payload.consentObtained) {
    return res.status(400).json({
      error: "You must review and consent to the identity verification notice under the DPDP Act."
    });
  }

  if (!payload.guests || payload.guests.length === 0) {
    return res.status(400).json({ error: "Please provide details for at least the lead guest." });
  }

  // Under-18 / Minor rules validation
  const leadGuest = payload.guests.find(g => g.role === "Lead") || payload.guests[0];
  if (leadGuest && leadGuest.dateOfBirth) {
    // Arrival date check
    const linkData = db.findPreArrivalLink(token);
    if (linkData && linkData.booking) {
      const arrival = new Date(linkData.booking.checkInDate);
      const dob = new Date(leadGuest.dateOfBirth);
      let age = arrival.getFullYear() - dob.getFullYear();
      const m = arrival.getMonth() - dob.getMonth();
      if (m < 0 || (m === 0 && arrival.getDate() < dob.getDate())) age--;

      if (age < 18) {
        return res.status(400).json({
          error: "The lead guest must be at least 18 years of age on the date of check-in."
        });
      }
    }
  }

  // TODO: Aadhaar capture pending legal advice and UIDAI compliance approval
  for (const g of payload.guests) {
    if (g.idType && g.idType.toLowerCase().includes("aadhaar")) {
      return res.status(400).json({
        error: "Aadhaar card capture is currently not accepted. Please upload Voter ID, Driving License, or Passport."
      });
    }
  }

  try {
    const result = db.submitPreArrivalGuestData(token, payload);
    logAudit({
      userId: "guest_pre_arrival",
      action: "pre_arrival:id_uploaded",
      entityType: "online_booking",
      entityId: result.booking?.reference,
      afterState: { guestsCount: payload.guests.length },
      reason: "Guest uploaded ID documents via secure pre-arrival link",
      ipAddress: req.ip
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    res.json({
      success: true,
      message: "Identification documents uploaded successfully. Front desk staff will verify your documents shortly.",
      booking: result.booking
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to submit identification documents." });
  }
});

// ==========================================
// 2. STAFF INBOX & REVIEW ENDPOINTS
// ==========================================

// 2.1 Get Summary Counts (for Badge in Sidebar & Dashboard Tile)
onlineBookingsRouter.get("/counts", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_VIEW), (req: Request, res: Response) => {
  const all = db.getOnlineBookingRequests();
  const newRequests = all.filter(r => r.status === "new");
  const underReview = all.filter(r => r.status === "under_review");
  const accepted = all.filter(r => r.status === "accepted");
  const idPending = all.filter(r => r.status === "id_pending");
  const readyForArrival = all.filter(r => r.status === "ready_for_arrival");

  // SLA breached: new requests waiting > 15 minutes
  const now = Date.now();
  const slaBreachedCount = newRequests.filter(r => {
    const createdTime = new Date(r.createdAt).getTime();
    return now - createdTime > 15 * 60 * 1000;
  }).length;

  res.json({
    newCount: newRequests.length,
    underReviewCount: underReview.length,
    acceptedCount: accepted.length,
    idPendingCount: idPending.length,
    readyForArrivalCount: readyForArrival.length,
    totalCount: all.length,
    slaBreachedCount
  });
});

// 2.2 List Online Bookings (with Tabs, Search & Filters)
onlineBookingsRouter.get("/", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_VIEW), (req: Request, res: Response) => {
  const all = db.getOnlineBookingRequests();
  const statusTab = (req.query.tab as string || "all").toLowerCase();
  const search = (req.query.search as string || "").trim().toLowerCase();
  const source = req.query.source as string;

  let filtered = all;

  // Tab filtering
  if (statusTab === "new") {
    filtered = filtered.filter(r => r.status === "new");
  } else if (statusTab === "under_review") {
    filtered = filtered.filter(r => r.status === "under_review");
  } else if (statusTab === "accepted") {
    filtered = filtered.filter(r => r.status === "accepted");
  } else if (statusTab === "id_pending") {
    filtered = filtered.filter(r => r.status === "id_pending");
  } else if (statusTab === "ready_for_arrival") {
    filtered = filtered.filter(r => r.status === "ready_for_arrival");
  } else if (statusTab === "closed") {
    filtered = filtered.filter(r => ["checked_in", "rejected", "expired", "cancelled", "no_show"].includes(r.status));
  }

  // Source filter
  if (source) {
    filtered = filtered.filter(r => r.source === source);
  }

  // Search filter
  if (search) {
    filtered = filtered.filter(r =>
      r.reference.toLowerCase().includes(search) ||
      (r.externalReference && r.externalReference.toLowerCase().includes(search)) ||
      r.guestName.toLowerCase().includes(search) ||
      r.guestMobile.includes(search)
    );
  }

  // Calculate tab counts
  const counts = {
    new: all.filter(r => r.status === "new").length,
    under_review: all.filter(r => r.status === "under_review").length,
    accepted: all.filter(r => r.status === "accepted").length,
    id_pending: all.filter(r => r.status === "id_pending").length,
    ready_for_arrival: all.filter(r => r.status === "ready_for_arrival").length,
    closed: all.filter(r => ["checked_in", "rejected", "expired", "cancelled", "no_show"].includes(r.status)).length,
    total: all.length
  };

  res.json({ requests: filtered, counts });
});

// 2.3 Manual Intake Endpoint (Front-Desk Phone or Walk-in Request)
onlineBookingsRouter.post("/", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_MANAGE), async (req: Request, res: Response) => {
  const {
    roomTypeId,
    checkInDate,
    checkOutDate,
    guestName,
    guestPhone,
    guestEmail,
    adults,
    children,
    specialRequests
  } = req.body;

  if (!roomTypeId || !checkInDate || !checkOutDate || !guestName || !guestPhone) {
    return res.status(400).json({
      error: "Missing required fields (roomTypeId, checkInDate, checkOutDate, guestName, guestPhone)."
    });
  }

  try {
    const booking = db.createOnlineBookingRequest({
      roomTypeId,
      checkInDate,
      checkOutDate,
      guestName,
      guestPhone,
      guestEmail,
      adults: Number(adults) || 1,
      children: Number(children) || 0,
      specialRequests,
      source: "manual"
    });

    logAudit({
      userId: req.user?.id,
      action: "online_booking:manual_created",
      entityType: "online_booking",
      entityId: booking.bookingReference,
      afterState: booking,
      reason: `Manual online booking request created by staff for ${guestName}`,
      ipAddress: req.ip
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    res.status(201).json({ success: true, booking });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to create booking request." });
  }
});

// 2.3b Website Integration Intake Endpoint (Server-to-Server Webhook or Public API with Idempotency)
onlineBookingsRouter.post("/intake", async (req: Request, res: Response) => {
  const payload = req.body;
  const idempotencyKey = req.headers["x-idempotency-key"] as string | undefined;

  const guestPhone = payload.guestPhone || payload.mobile;
  const guestName = payload.guestName;

  if (!payload.roomTypeId || !payload.checkInDate || !payload.checkOutDate || !guestName || !guestPhone) {
    return res.status(400).json({
      success: false,
      error: "Missing required booking fields (roomTypeId, checkInDate, checkOutDate, guestName, guestPhone)."
    });
  }

  try {
    const booking = db.createOnlineBookingRequest({
      externalReference: payload.externalReference || `WEB-${Date.now()}`,
      roomTypeId: payload.roomTypeId,
      checkInDate: payload.checkInDate,
      checkOutDate: payload.checkOutDate,
      guestName: guestName,
      guestPhone: guestPhone,
      guestEmail: payload.guestEmail || payload.email,
      adults: Number(payload.adults) || 1,
      children: Number(payload.children) || 0,
      roomsCount: Number(payload.roomsCount) || 1,
      specialRequests: payload.specialRequests,
      payment: payload.payment || null,
      source: (payload.source as any) || "website"
    }, idempotencyKey);

    logAudit({
      userId: "sys_website_intake",
      action: "online_booking:website_intake",
      entityType: "online_booking",
      entityId: booking.bookingReference,
      afterState: booking,
      reason: `Online booking request submitted via website intake (Ref: ${payload.externalReference})`,
      ipAddress: req.ip
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    const statusCode = (booking as any).isIdempotentReplay ? 200 : 201;

    res.status(statusCode).json({
      success: true,
      ...booking
    });
  } catch (err: any) {
    res.status(400).json({
      success: false,
      error: err.message || "Failed to process website booking request."
    });
  }
});

// 2.3c Parse Goibibo / MakeMyTrip / OTA confirmation text
onlineBookingsRouter.post("/ota/parse", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_MANAGE), (req: Request, res: Response) => {
  const { rawText } = req.body || {};
  const roomTypes = db.getRoomTypes().map(rt => ({ id: rt.id, name: rt.name }));
  const parsed = parseOtaBookingText(String(rawText || ""), roomTypes);
  res.json({ success: true, parsed, roomTypes });
});

// 2.3d Import Goibibo / MakeMyTrip / OTA booking into Online Bookings Inbox
onlineBookingsRouter.post("/ota/import", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_MANAGE), async (req: Request, res: Response) => {
  const {
    source = "goibibo",
    externalReference,
    roomTypeId,
    checkInDate,
    checkOutDate,
    guestName,
    guestPhone,
    guestEmail,
    adults,
    children,
    roomsCount,
    amountRupees,
    paymentStatus = "pay_at_hotel",
    specialRequests
  } = req.body || {};

  if (!roomTypeId || !checkInDate || !checkOutDate || !guestName || !guestPhone) {
    return res.status(400).json({
      error: "Missing required fields (roomTypeId, checkInDate, checkOutDate, guestName, guestPhone)."
    });
  }

  const cleanSource = ["goibibo", "makemytrip", "ota"].includes(String(source)) ? String(source) : "goibibo";
  const extRef = String(externalReference || `${cleanSource.toUpperCase()}-${Date.now()}`).trim();
  const amtPaise = Math.max(0, Math.round(Number(amountRupees || 0) * 100));

  try {
    const booking = db.createOnlineBookingRequest(
      {
        externalReference: extRef,
        source: cleanSource as any,
        roomTypeId,
        checkInDate,
        checkOutDate,
        guestName: String(guestName).trim(),
        guestPhone: String(guestPhone).trim(),
        guestEmail: guestEmail ? String(guestEmail).trim() : undefined,
        adults: Number(adults) || 1,
        children: Number(children) || 0,
        roomsCount: Number(roomsCount) || 1,
        specialRequests: specialRequests ? String(specialRequests).trim() : `Imported from ${cleanSource.toUpperCase()}`,
        payment:
          paymentStatus === "prepaid" && amtPaise > 0
            ? {
                gatewayReference: extRef,
                amountPaise: amtPaise,
                paymentMode: cleanSource.toUpperCase(),
                verified: true
              }
            : null
      },
      `ota:${cleanSource}:${extRef}`
    );

    logAudit({
      userId: req.user?.id,
      action: "online_booking:ota_imported",
      entityType: "online_booking",
      entityId: booking.bookingReference,
      afterState: booking,
      reason: `Imported ${cleanSource.toUpperCase()} booking (${extRef}) for ${guestName}`,
      ipAddress: req.ip
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    res.status((booking as any).isIdempotentReplay ? 200 : 201).json({
      success: true,
      booking,
      isDuplicate: Boolean((booking as any).isIdempotentReplay)
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to import OTA booking." });
  }
});

// 2.3e Automatic OTA Email/Webhook Intake (e.g., Google Apps Script forwarding Goibibo/MMT emails)
onlineBookingsRouter.post("/ota/webhook", async (req: Request, res: Response) => {
  const expectedSecret = process.env.OTA_WEBHOOK_SECRET;
  if (expectedSecret) {
    const provided = req.headers["x-ota-secret"] || req.query.secret || req.body?.secret;
    if (provided !== expectedSecret) {
      return res.status(401).json({ success: false, error: "Invalid OTA webhook secret." });
    }
  }

  const { rawText, subject = "", source } = req.body || {};
  const combined = `${subject}\n${rawText || ""}`.trim();
  if (!combined) {
    return res.status(400).json({ success: false, error: "rawText or subject is required." });
  }

  const roomTypes = db.getRoomTypes().map(rt => ({ id: rt.id, name: rt.name }));
  const parsed = parseOtaBookingText(combined, roomTypes);
  const cleanSource =
    source && ["goibibo", "makemytrip", "ota"].includes(String(source)) ? String(source) : parsed.source;

  try {
    const booking = db.createOnlineBookingRequest(
      {
        externalReference: parsed.externalReference,
        source: cleanSource as any,
        roomTypeId: parsed.roomTypeId,
        checkInDate: parsed.checkInDate,
        checkOutDate: parsed.checkOutDate,
        guestName: parsed.guestName || `${cleanSource.toUpperCase()} Guest (${parsed.externalReference})`,
        guestPhone: parsed.guestPhone || "0000000000",
        guestEmail: parsed.guestEmail || undefined,
        adults: parsed.adults,
        children: parsed.children,
        roomsCount: parsed.roomsCount,
        specialRequests: parsed.notes,
        payment:
          parsed.amountRupees > 0
            ? {
                gatewayReference: parsed.externalReference,
                amountPaise: parsed.amountRupees * 100,
                paymentMode: cleanSource.toUpperCase(),
                verified: false
              }
            : null
      },
      `ota:${cleanSource}:${parsed.externalReference}`
    );

    logAudit({
      userId: "sys_ota_webhook",
      action: "online_booking:ota_webhook",
      entityType: "online_booking",
      entityId: booking.bookingReference,
      afterState: booking,
      reason: `Auto-imported ${cleanSource.toUpperCase()} email booking (${parsed.externalReference})`,
      ipAddress: req.ip
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    return res.status((booking as any).isIdempotentReplay ? 200 : 201).json({
      success: true,
      booking,
      isDuplicate: Boolean((booking as any).isIdempotentReplay)
    });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err.message || "Failed to process OTA webhook." });
  }
});

// 2.4 Get Booking Details for Review Screen (3 Panels)
onlineBookingsRouter.get("/:id", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_VIEW), (req: Request, res: Response) => {
  const targetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const booking = db.findOnlineBookingRequestById(targetId);
  if (!booking) {
    return res.status(404).json({ error: "Booking request not found." });
  }

  // Live room availability for exact requested dates
  const allRooms = db.getRooms();
  const roomTypes = db.getRoomTypes();

  const roomsWithAvailability = allRooms.map(rm => {
    const isFree = db.isRoomAvailableForStay(rm.id, booking.checkInDate, booking.checkOutDate);
    const rt = roomTypes.find(t => t.id === rm.room_type_id);
    const isCleanAndFree = isFree && rm.status === "available";
    let disabledReason: string | null = null;

    if (rm.status === "blocked") {
      disabledReason = "Blocked by management";
    } else if (rm.status === "maintenance") {
      disabledReason = "Under maintenance";
    } else if (rm.status === "occupied") {
      disabledReason = "Currently occupied";
    } else if (rm.status === "dirty") {
      disabledReason = "Housekeeping required";
    } else if (!isFree) {
      disabledReason = "Booked for requested dates";
    }

    return {
      id: rm.id,
      roomNumber: rm.room_number,
      floor: rm.floor,
      roomTypeId: rm.room_type_id,
      roomTypeName: rt?.name || "Room",
      baseRatePaise: rt?.base_rate_paise || (rm.floor === 1 ? 250000 : 300000),
      isAvailable: isCleanAndFree,
      isClean: rm.status === "available",
      status: rm.status,
      disabledReason,
      isMatchingRequestedType: rm.room_type_id === booking.requestedRoomTypeId
    };
  });

  res.json({
    booking,
    roomGrid: roomsWithAvailability
  });
});

// 2.5 Lock / Mark as Under Review
onlineBookingsRouter.post("/:id/under-review", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_MANAGE), async (req: Request, res: Response) => {
  const targetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const booking = db.data.onlineBookingRequests.find(r => r.id === targetId || r.reference === targetId);
  if (!booking) return res.status(404).json({ error: "Booking request not found." });

  if (booking.status === "new") {
    booking.status = "under_review";
    booking.handled_by_user_id = req.user?.id || null;
    booking.updated_at = new Date().toISOString();

    db.data.bookingStatusHistory.push({
      id: "bsh_" + crypto.randomUUID(),
      booking_request_id: booking.id,
      from_status: "new",
      to_status: "under_review",
      changed_by: req.user?.id || "staff",
      reason: "Staff opened review screen",
      created_at: new Date().toISOString()
    });
    db.save();
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
  }

  res.json({ success: true, booking: db.findOnlineBookingRequestById(booking.id) });
});

// 2.6 Accept Booking (Atomic Reservation + Room Assignment + Voucher + Pre-Arrival Link)
onlineBookingsRouter.post("/:id/accept", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_MANAGE), async (req: Request, res: Response) => {
  const targetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { assignedRoomId, upgradeDowngradeReason } = req.body as AcceptBookingPayload;

  if (!assignedRoomId) {
    return res.status(400).json({ error: "Please select an available room from the room availability grid." });
  }

  try {
    const result = db.acceptOnlineBookingRequest(
      targetId,
      assignedRoomId,
      req.user?.id || "usr_staff",
      upgradeDowngradeReason
    );

    logAudit({
      userId: req.user?.id,
      action: "online_booking:accepted",
      entityType: "online_booking",
      entityId: result.booking?.reference,
      afterState: { assignedRoomId, reservationId: result.booking?.assignedReservationId },
      reason: `Booking request accepted by ${req.user?.fullName || 'Staff'}. Room ${result.booking?.assignedRoomNumber} allocated.`,
      ipAddress: req.ip
    });

    if ((result as any).resolvedAlarms) {
      for (const a of (result as any).resolvedAlarms) {
        broadcastAlarmEvent({
          type: "alarm_resolved",
          alarm: mapAlarmToDTO(a),
          message: `Alarm resolved: booking ${result.booking?.reference} accepted.`
        });
      }
    }

    await flushPostgresWrites(db, { timeoutMs: 2500 });

    res.json({
      success: true,
      booking: result.booking,
      preArrivalToken: result.preArrivalToken,
      preArrivalUrl: result.preArrivalUrl,
      voucherUrl: `/api/v1/integrations/website/vouchers/${result.booking?.reference}`
    });
  } catch (err: any) {
    // Concurrency conflict check
    if (err.message && err.message.includes("Already handled by")) {
      return res.status(409).json({
        success: false,
        code: "ALREADY_HANDLED",
        error: err.message
      });
    }

    if (err.message && (err.message.includes("already booked") || err.message.includes("occupied"))) {
      return res.status(409).json({
        success: false,
        code: "ROOM_COLLISION",
        error: err.message
      });
    }

    res.status(400).json({ success: false, error: err.message || "Failed to accept booking." });
  }
});

// 2.7 Reject Booking (Mandatory Reason + Guest Notification + Refund Flag)
onlineBookingsRouter.post("/:id/reject", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_MANAGE), async (req: Request, res: Response) => {
  const targetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { reason } = req.body as RejectBookingPayload;

  if (!reason || !reason.trim()) {
    return res.status(400).json({ error: "A rejection reason is mandatory." });
  }

  try {
    const result = db.rejectOnlineBookingRequest(
      targetId as string,
      req.user?.id || "usr_staff",
      reason.trim()
    );

    logAudit({
      userId: req.user?.id,
      action: "online_booking:rejected",
      entityType: "online_booking",
      entityId: result.booking?.reference,
      afterState: { reason: reason.trim(), paymentStatus: result.booking?.paymentStatus },
      reason: `Booking request rejected: ${reason.trim()}`,
      ipAddress: req.ip
    });

    if ((result as any).resolvedAlarms) {
      for (const a of (result as any).resolvedAlarms) {
        broadcastAlarmEvent({
          type: "alarm_resolved",
          alarm: mapAlarmToDTO(a),
          message: `Alarm resolved: booking rejected.`
        });
      }
    }

    await flushPostgresWrites(db, { timeoutMs: 2500 });

    res.json({
      success: true,
      booking: result.booking,
      message: "Booking request rejected and guest notified."
    });
  } catch (err: any) {
    if (err.message && err.message.includes("Already handled by")) {
      return res.status(409).json({ success: false, code: "ALREADY_HANDLED", error: err.message });
    }
    res.status(400).json({ success: false, error: err.message || "Failed to reject booking." });
  }
});

// 2.8 Staff ID Document Verification
onlineBookingsRouter.post("/guests/:guestId/verify", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_MANAGE), async (req: Request, res: Response) => {
  const guestId = (Array.isArray(req.params.guestId) ? req.params.guestId[0] : req.params.guestId) as string;
  try {
    const result = db.verifyBookingGuestId(guestId, req.user?.id || "usr_staff");

    logAudit({
      userId: req.user?.id,
      action: "guest_id:verified",
      entityType: "booking_guest",
      entityId: guestId,
      reason: `Staff verified identity document for guest ${result.guest?.name}`,
      ipAddress: req.ip
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    res.json({
      success: true,
      guest: result.guest,
      booking: result.booking
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to verify guest ID." });
  }
});

// 2.9 Staff Request ID Re-Upload
onlineBookingsRouter.post("/guests/:guestId/reupload", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_MANAGE), async (req: Request, res: Response) => {
  const guestId = (Array.isArray(req.params.guestId) ? req.params.guestId[0] : req.params.guestId) as string;
  const { reason } = req.body;
  if (!reason || !reason.trim()) {
    return res.status(400).json({ error: "A re-upload request reason is mandatory (e.g. blurry image, cut-off number)." });
  }

  try {
    const result = db.requestBookingGuestIdReupload(guestId, req.user?.id || "usr_staff", reason.trim());

    logAudit({
      userId: req.user?.id,
      action: "guest_id:reupload_requested",
      entityType: "booking_guest",
      entityId: guestId,
      reason: `Staff requested ID re-upload for ${result.guest?.name}: ${reason.trim()}`,
      ipAddress: req.ip
    });

    await flushPostgresWrites(db, { timeoutMs: 2_500 });

    res.json({
      success: true,
      guest: result.guest,
      message: "Re-upload request sent to guest."
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to request ID re-upload." });
  }
});

// 2.10 Check-in Online Booking Handoff
onlineBookingsRouter.post("/:id/checkin", requireAuth, requirePermission(PermissionCode.CHECKIN_PERFORM), async (req: Request, res: Response) => {
  const targetId = (Array.isArray(req.params.id) ? req.params.id[0] : req.params.id) as string;
  const { allocations, advancePaidPaise, paymentMode } = req.body;

  if (!allocations || allocations.length === 0) {
    return res.status(400).json({ error: "Please allocate at least one room for check-in." });
  }

  try {
    const result = db.checkInOnlineBooking(
      targetId,
      { allocations, advancePaidPaise, paymentMode },
      req.user?.id || "usr_staff"
    );

    logAudit({
      userId: req.user?.id,
      action: "online_booking:checkin_completed",
      entityType: "online_booking",
      entityId: result.booking?.reference,
      afterState: result.checkinResult,
      reason: `Online booking ${result.booking?.reference} converted to active stay`,
      ipAddress: req.ip
    });

    if ((result as any).resolvedAlarms) {
      for (const a of (result as any).resolvedAlarms) {
        broadcastAlarmEvent({
          type: "alarm_resolved",
          alarm: mapAlarmToDTO(a),
          message: `Alarm resolved: booking checked in.`
        });
      }
    }

    await flushPostgresWrites(db, { timeoutMs: 2500 });

    res.json({
      success: true,
      booking: result.booking,
      checkinResult: result.checkinResult
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to complete check-in." });
  }
});

// 2.11 View Vault Document (Private Vault Preview with Security Headers)
onlineBookingsRouter.get("/documents/:docId/preview", requireAuth, requirePermission(PermissionCode.ONLINE_BOOKINGS_VIEW), (req: Request, res: Response) => {
  const doc = (db.data.bookingIdDocuments || []).find(d => d.id === req.params.docId);
  if (!doc) {
    return res.status(404).json({ error: "Document not found in vault." });
  }

  // Audit log every document view
  logAudit({
    userId: req.user?.id,
    action: "vault:document_viewed",
    entityType: "booking_id_document",
    entityId: doc.id,
    reason: `Staff inspected ID document for guest ID ${doc.booking_guest_id}`,
    ipAddress: req.ip
  });

  // Return SVG mock of verified ID card with masked ID
  res.setHeader("Content-Type", "image/svg+xml");
  res.setHeader("Cache-Control", "private, no-cache, no-store, must-revalidate");
  res.setHeader("X-Content-Type-Options", "nosniff");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240">
    <rect width="400" height="240" rx="16" fill="#1e293b"/>
    <rect x="16" y="16" width="368" height="208" rx="12" fill="#0f172a" stroke="#334155" stroke-width="2"/>
    <text x="36" y="50" font-family="system-ui, sans-serif" font-size="14" font-weight="bold" fill="#38bdf8">GOVERNMENT OF INDIA / OFFICIAL ID</text>
    <text x="36" y="74" font-family="system-ui, sans-serif" font-size="12" fill="#94a3b8">Document Type: ${doc.id_type}</text>
    <rect x="36" y="90" width="80" height="96" rx="8" fill="#334155"/>
    <text x="76" y="144" font-family="system-ui, sans-serif" font-size="28" text-anchor="middle" fill="#94a3b8">👤</text>
    <text x="136" y="116" font-family="system-ui, sans-serif" font-size="11" fill="#64748b">ID NUMBER (MASKED)</text>
    <text x="136" y="136" font-family="monospace" font-size="15" font-weight="bold" fill="#f8fafc">${doc.id_number_masked}</text>
    <text x="136" y="164" font-family="system-ui, sans-serif" font-size="11" fill="#22c55e">✓ VAULT ENCRYPTED (AES-256)</text>
  </svg>`;

  res.send(svg);
});

// 2.12 SLA Cron & Auto-Expiry Trigger
onlineBookingsRouter.post("/cron/expire", (req: Request, res: Response) => {
  const expired = db.expireStaleOnlineBookingRequests();
  res.json({ success: true, expiredCount: expired.length });
});
