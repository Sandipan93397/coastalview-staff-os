import { Router, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { db } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { requireAuth, requirePermission, requireRole } from "../../middleware/auth.js";
import { PermissionCode, CompleteCheckinPayload, calculateAgeFromDob } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";

import { ocrService } from "../ocr/ocr.service.js";
import { getActiveOcrProvider } from "../ocr/providers/provider-factory.js";
import {
  listCheckedInGuests,
  updateCheckedInIndividualStay
} from "./checked-in-guests.service.js";

export const checkinRouter = Router();

// 1. Search returning guests by mobile, name or ID number (Get Data)
checkinRouter.get("/search-guest", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const query = (req.query.q as string || "").trim().toLowerCase();
  if (!query) {
    return res.json({ guests: [] });
  }

  const allGuests = db.getGuests();
  const matched = allGuests.filter(g =>
    g.mobile.includes(query) ||
    g.full_name.toLowerCase().includes(query) ||
    (g.id_number_masked && g.id_number_masked.toLowerCase().includes(query)) ||
    (g.id_number_encrypted && g.id_number_encrypted.toLowerCase().includes(query))
  );

  const sanitized = matched.map(g => ({
    id: g.id,
    fullName: g.full_name,
    mobile: g.mobile,
    dob: g.dob,
    age: g.age,
    gender: g.gender,
    nationality: g.nationality,
    idType: g.id_type,
    idNumberMasked: g.id_number_masked,
    visitsCount: g.visits_count
  }));

  res.json({ guests: sanitized });
});

// 2. Real Auto-Crop & Pluggable OCR Scan Endpoint
checkinRouter.post("/scan-id", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  const { imageData, croppedImageData, roomNumber, mockScenario } = req.body;

  let bufferToProcess: Buffer | null = null;
  const imageToUse = croppedImageData || imageData;

  if (imageToUse && typeof imageToUse === "string") {
    if (imageToUse.startsWith("data:")) {
      bufferToProcess = Buffer.from(imageToUse.split(",")[1], "base64");
    } else if (imageToUse.length > 50) {
      bufferToProcess = Buffer.from(imageToUse, "base64");
    }
  }

  // Real OCR Processing Flow
  if (bufferToProcess && !mockScenario) {
    try {
      const pipelineResult = await ocrService.processImage(bufferToProcess);
      const parsed = pipelineResult.stage7_parsed;

      // Immediate Aadhaar Rejection Gate
      if (parsed.isAadhaarBlocked) {
        return res.status(400).json({
          error: parsed.rejectionReason,
          isAadhaarBlocked: true
        });
      }

      const extractedName = parsed.name?.value || "Unverified Guest";
      const extractedDob = parsed.dob?.value || "";
      const extractedAge = parsed.age?.value || (extractedDob ? calculateAgeFromDob(extractedDob) : 25);
      const extractedIdType = parsed.documentTypeLabel || "ID Document";
      const extractedIdNumber = parsed.idNumber?.value || "UNVERIFIED";
      const maskedIdNumber = parsed.idNumberMasked || extractedIdNumber.slice(-4).padStart(extractedIdNumber.length, "•");

      const todayStr = new Date().toISOString().split("T")[0];
      const vaultDir = path.resolve(process.cwd(), "vault", "stays", todayStr);
      fs.mkdirSync(vaultDir, { recursive: true });

      const safeName = extractedName.replace(/\W/g, "");
      const roomTag = roomNumber || "Unassigned";

      if (imageData && typeof imageData === "string" && imageData.startsWith("data:")) {
        const rawBase64 = imageData.split(",")[1];
        if (rawBase64) {
          fs.writeFileSync(path.join(vaultDir, `Room${roomTag}_${safeName}_raw.jpg`), Buffer.from(rawBase64, "base64"));
        }
      }

      if (croppedImageData && typeof croppedImageData === "string" && croppedImageData.startsWith("data:")) {
        const cropBase64 = croppedImageData.split(",")[1];
        if (cropBase64) {
          fs.writeFileSync(path.join(vaultDir, `Room${roomTag}_${safeName}_cropped.jpg`), Buffer.from(cropBase64, "base64"));
        }
      }

      const vaultOriginalPath = `ID-Vault/stays/${todayStr}/Room${roomTag}_${safeName}_raw.jpg`;
      const vaultCroppedPath = `ID-Vault/stays/${todayStr}/Room${roomTag}_${safeName}_cropped.jpg`;

      const existingGuest = db.getGuests().find(g => g.id_number_encrypted === `enc_${extractedIdNumber}`);

      const fromIdFields: string[] = [];
      if (parsed.name) fromIdFields.push("name");
      if (parsed.dob) fromIdFields.push("dob");
      if (parsed.idNumber) fromIdFields.push("idNumber");
      if (parsed.nationality) fromIdFields.push("nationality");
      if (parsed.sex) fromIdFields.push("sex");

      return res.json({
        success: true,
        parsed: {
          name: extractedName,
          dob: extractedDob,
          age: extractedAge,
          sex: parsed.sex?.value || "Other",
          nationality: parsed.nationality?.value || "Indian",
          idType: extractedIdType,
          idNumber: extractedIdNumber,
          idNumberMasked: maskedIdNumber,
          address: parsed.address?.value || "",
          confidence: {
            name: parsed.name?.confidence || 0.5,
            dob: parsed.dob?.confidence || 0.5,
            idNumber: parsed.idNumber?.confidence || 0.5
          },
          fromIdFields,
          lowConfidenceFields: parsed.lowConfidenceFields || [],
          rawText: parsed.rawText,
          overallConfidence: parsed.overallConfidence
        },
        isReturningGuest: Boolean(existingGuest),
        visitsCount: existingGuest ? existingGuest.visits_count : 0,
        vaultOriginalPath,
        vaultCroppedPath,
        vaultPath: vaultCroppedPath
      });
    } catch (err: any) {
      console.warn("[scan-id] Real OCR error:", err);
      // Fall through to mock scenario if allowed in test/dev
      if (process.env.NODE_ENV === "production") {
        return res.status(500).json({ error: `OCR processing failed: ${err.message}` });
      }
    }
  }

  // Fallback Mock Profiles (Test & Dev Offline Fallback)
  const mockOCRProfiles = [
    {
      name: "Rahul Sen",
      dob: "14/05/1990",
      sex: "Male",
      idType: "Driving License",
      idNumber: "DL-WB-0420110001",
      nationality: "Indian",
      address: "Salt Lake Sector V, Kolkata, WB 700091",
      confidence: { name: 0.98, dob: 0.95, idNumber: 0.97, address: 0.91 }
    },
    {
      name: "Anita Roy",
      dob: "22/08/1995",
      sex: "Female",
      idType: "Voter ID",
      idNumber: "VOTER-WB-987123",
      nationality: "Indian",
      address: "Ballygunge Circular Road, Kolkata, WB 700019",
      confidence: { name: 0.96, dob: 0.94, idNumber: 0.95, address: 0.89 }
    },
    {
      name: "David Miller",
      dob: "11/02/1982",
      sex: "Male",
      idType: "Passport",
      idNumber: "PASS-US-88991122",
      nationality: "Foreign",
      address: "742 Evergreen Terrace, Springfield, USA",
      confidence: { name: 0.99, dob: 0.97, idNumber: 0.99, address: 0.94 }
    },
    {
      name: "Imran Khan",
      dob: "03/11/1983",
      sex: "Male",
      idType: "Driving License",
      idNumber: "DL-MH-0220150077",
      nationality: "Indian",
      address: "Andheri West, Mumbai, MH 400053",
      confidence: { name: 0.95, dob: 0.93, idNumber: 0.96, address: 0.88 }
    }
  ];

  let selectedProfile = mockOCRProfiles[Math.floor(Math.random() * mockOCRProfiles.length)];

  if (mockScenario === "minor") {
    selectedProfile = {
      name: "Aarav Sharma",
      dob: "15/10/2009",
      sex: "Male",
      idType: "Driving License",
      idNumber: "DL-WB-2025009988",
      nationality: "Indian",
      address: "Park Street, Kolkata, WB 700016",
      confidence: { name: 0.95, dob: 0.98, idNumber: 0.94, address: 0.85 }
    };
  } else if (mockScenario === "low_confidence") {
    selectedProfile = {
      name: "Siddharth Rao",
      dob: "08/12/1988",
      sex: "Male",
      idType: "Voter ID",
      idNumber: "VOTER-KA-445566",
      nationality: "Indian",
      address: "Indiranagar, Bangalore, KA",
      confidence: { name: 0.92, dob: 0.65, idNumber: 0.72, address: 0.55 }
    };
  }

  const computedAge = calculateAgeFromDob(selectedProfile.dob);
  const lowConfidenceFields: string[] = [];
  Object.entries(selectedProfile.confidence).forEach(([field, score]) => {
    if (score < 0.8) lowConfidenceFields.push(field);
  });

  const existingGuest = db.getGuests().find(g => g.id_number_encrypted === `enc_${selectedProfile.idNumber}`);
  const todayStr = new Date().toISOString().split("T")[0];

  const vaultDir = path.resolve(process.cwd(), "vault", "stays", todayStr);
  try {
    fs.mkdirSync(vaultDir, { recursive: true });
    if (imageData && typeof imageData === "string" && imageData.startsWith("data:")) {
      const base64Raw = imageData.split(",")[1];
      if (base64Raw) {
        fs.writeFileSync(path.join(vaultDir, `Room${roomNumber || "Unassigned"}_${selectedProfile.name.replace(/\W/g, "")}_raw.jpg`), Buffer.from(base64Raw, "base64"));
      }
    }
    if (croppedImageData && typeof croppedImageData === "string" && croppedImageData.startsWith("data:")) {
      const base64Crop = croppedImageData.split(",")[1];
      if (base64Crop) {
        fs.writeFileSync(path.join(vaultDir, `Room${roomNumber || "Unassigned"}_${selectedProfile.name.replace(/\W/g, "")}_cropped.jpg`), Buffer.from(base64Crop, "base64"));
      }
    }
  } catch {}

  const vaultOriginalPath = `ID-Vault/stays/${todayStr}/Room${roomNumber || "Unassigned"}_${selectedProfile.name.replace(/\W/g, "")}_raw.jpg`;
  const vaultCroppedPath = `ID-Vault/stays/${todayStr}/Room${roomNumber || "Unassigned"}_${selectedProfile.name.replace(/\W/g, "")}_cropped.jpg`;

  res.json({
    success: true,
    parsed: {
      name: selectedProfile.name,
      dob: selectedProfile.dob,
      age: computedAge,
      sex: selectedProfile.sex,
      nationality: selectedProfile.nationality || "Indian",
      idType: selectedProfile.idType,
      idNumber: selectedProfile.idNumber,
      idNumberMasked: selectedProfile.idNumber.slice(-4).padStart(selectedProfile.idNumber.length, "•"),
      address: selectedProfile.address,
      confidence: selectedProfile.confidence,
      fromIdFields: ["name", "dob", "sex", "nationality", "idType", "idNumber", "address"],
      lowConfidenceFields
    },
    isReturningGuest: Boolean(existingGuest),
    visitsCount: existingGuest ? existingGuest.visits_count : 0,
    vaultOriginalPath,
    vaultCroppedPath,
    vaultPath: vaultCroppedPath
  });
});

// 3. Complete check-in transaction (Save Check-in or Check-in & Bill Now)
checkinRouter.post("/complete", requireAuth, requirePermission(PermissionCode.CHECKIN_PERFORM), async (req: Request, res: Response) => {
  const payload: CompleteCheckinPayload = req.body;

  if (!payload.allocations || payload.allocations.length === 0) {
    return res.status(400).json({ error: "Please allocate at least one room." });
  }

  const userRole = String((req as any).user?.role || "").toLowerCase();
  const isHourlyBooking = payload.stayType === "hourly" || payload.allocations.some(a => a.stayType === "hourly");
  if (isHourlyBooking) {
    if (!["owner", "manager", "reception"].includes(userRole)) {
      return res.status(403).json({ error: "Only owner, manager, or reception can perform hourly check-in." });
    }
    const hourlySettings = db.getHourlyStaySettings();
    if (!hourlySettings.enabled) {
      return res.status(400).json({ error: "Hourly stays are currently disabled in Settings." });
    }
    for (const alloc of payload.allocations) {
      const hrs = alloc.hoursBooked ?? 3;
      if (hrs < hourlySettings.minHours || hrs > hourlySettings.maxHours) {
        return res.status(400).json({
          error: `Hourly duration must be between ${hourlySettings.minHours} and ${hourlySettings.maxHours} hours (longer stays must be overnight).`
        });
      }
      const pricePaise = alloc.manualAmountPaise !== undefined
        ? alloc.manualAmountPaise
        : alloc.perHourRatePaise !== undefined
        ? Math.round(alloc.perHourRatePaise * hrs)
        : alloc.rentPerNightPaise;
      if (pricePaise === 0 && hourlySettings.freeStayRequiresManager && !["owner", "manager"].includes(userRole)) {
        return res.status(403).json({ error: "A free / ₹0 hourly stay requires a manager or owner." });
      }
      if (pricePaise === 0 && !alloc.priceReason?.trim()) {
        return res.status(400).json({ error: "A reason is required for a free / ₹0 hourly stay." });
      }
      if ((pricePaise < hourlySettings.minPricePaise || pricePaise > hourlySettings.maxPricePaise) && !alloc.priceReason?.trim()) {
        return res.status(400).json({
          error: `Price is outside configured threshold (₹${hourlySettings.minPricePaise / 100}–₹${hourlySettings.maxPricePaise / 100}). Please provide a reason.`
        });
      }
      if (alloc.overrideConflictReason?.trim() && !["owner", "manager"].includes(userRole)) {
        return res.status(403).json({ error: "Only a manager or owner can override an upcoming booking conflict." });
      }
    }
  }

  // Guard: Staff must NOT be able to check in a booking that is not confirmed
  if (payload.reservationId) {
    const resObj = (db.data.reservations || []).find(r => r.id === payload.reservationId || r.booking_reference === payload.reservationId);
    if (resObj && resObj.status !== "confirmed") {
      return res.status(400).json({
        error: `Cannot check in a booking that is not confirmed. Current status: ${resObj.status}`
      });
    }
  }

  if (payload.onlineBookingId) {
    const obObj = (db.data.onlineBookingRequests || []).find(r => r.id === payload.onlineBookingId || r.reference === payload.onlineBookingId);
    if (obObj && !["confirmed", "accepted", "ready_for_arrival", "id_pending"].includes(obObj.status as string)) {
      return res.status(400).json({
        error: `Cannot check in an online booking request that is not confirmed. Current status: ${obObj.status}. Please confirm the booking and assign a room first.`
      });
    }
  }

  try {
    const result = db.completeCheckin(
      payload.allocations,
      payload.advancePaidPaise || 0,
      payload.paymentMode || "Cash",
      req.user?.id,
      {
        stayType: payload.stayType,
        saveMode: payload.saveMode || "save_later",
        reservationId: payload.reservationId || undefined,
        splitPayment: payload.splitPayment,
        minorOverrideReason: payload.minorOverrideReason,
        minorGuardianContact: payload.minorGuardianContact
      } as any
    );

    // If originated from Online Booking, close the online request & pre-arrival link
    const ob = payload.onlineBookingId
      ? (db.data.onlineBookingRequests || []).find(r => r.id === payload.onlineBookingId)
      : payload.reservationId
      ? (db.data.onlineBookingRequests || []).find(r => r.assigned_reservation_id === payload.reservationId)
      : null;

    if (ob) {
      const now = new Date().toISOString();
      const oldStatus = ob.status;
      ob.status = "checked_in";
      ob.updated_at = now;
      if (ob.assigned_reservation_id) {
        const resRoomsForOb = (db.data.reservationRooms || []).filter(
          r => r.reservation_id === ob.assigned_reservation_id && r.status !== "cancelled"
        );
        for (const rr of resRoomsForOb) {
          rr.status = "checked_in";
        }
        const parentRes = (db.data.reservations || []).find(r => r.id === ob.assigned_reservation_id);
        if (parentRes && parentRes.status !== "cancelled") {
          parentRes.status = "checked_in";
          parentRes.updated_at = now;
        }
      }
      const link = (db.data.preArrivalLinks || []).find(l => l.booking_request_id === ob.id);
      if (link) link.used_at = now;
      if (!db.data.bookingStatusHistory) db.data.bookingStatusHistory = [];
      db.data.bookingStatusHistory.push({
        id: "bsh_" + crypto.randomUUID(),
        booking_request_id: ob.id,
        from_status: oldStatus,
        to_status: "checked_in",
        changed_by: req.user?.id || "usr_staff",
        reason: `Checked-in via Front Desk Check-in Service (Group Booking ${result.groupBookingId})`,
        created_at: now
      });
      db.resolveAlarmsForOnlineBooking(ob.reference, req.user?.id || "usr_staff");
      db.save();
    }

    logAudit({
      userId: req.user?.id,
      action: payload.saveMode === "bill_now" ? "checkin:completed_and_billed" : "checkin:saved",
      entityType: "group_booking",
      entityId: result.groupBookingId,
      afterState: {
        totalPaise: result.totalPaise,
        advancePaise: payload.advancePaidPaise,
        roomCount: payload.allocations.length,
        saveMode: payload.saveMode || "save_later"
      },
      reason: `Check-in for rooms: ${payload.allocations.map(a => a.roomNumber).join(", ")}`,
      ipAddress: req.ip
    });

    await flushPostgresWrites(db, { timeoutMs: 2500 });

    res.status(201).json({
      success: true,
      stayNumber: result.stayIds[0] || result.groupBookingId,
      groupBookingId: result.groupBookingId,
      stayIds: result.stayIds,
      totalPaise: result.totalPaise,
      advancePaidPaise: payload.advancePaidPaise || 0,
      balanceDuePaise: result.totalPaise - (payload.advancePaidPaise || 0)
    });
  } catch (err: any) {
    const isConflict = err.message?.includes("is not available") ||
                       err.message?.includes("already occupied") ||
                       err.message?.includes("overlapping") ||
                       err.message?.includes("Duplicate room");
    res.status(isConflict ? 409 : 400).json({ error: err.message });
  }
});

// 4. Compliance tasks viewer (e.g. Form C)
checkinRouter.get("/compliance-tasks", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const tasks = db.getComplianceTasks();
  res.json({ tasks });
});

// 5. Room Stay Availability Check with Conflict Details
checkinRouter.get("/check-availability", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const roomId = req.query.roomId as string;
  const checkInDate = req.query.checkInDate as string;
  const checkOutDate = req.query.checkOutDate as string;
  const stayType = req.query.stayType as string | undefined;
  const startAt = req.query.startAt as string | undefined;
  const endAt = req.query.endAt as string | undefined;
  const excludeStayId = req.query.excludeStayId as string | undefined;
  const excludeReservationId = req.query.excludeReservationId as string | undefined;

  if (stayType === "hourly") {
    if (!startAt || !endAt) {
      return res.status(400).json({ error: "startAt and endAt are required for hourly availability check" });
    }
    if (roomId) {
      const result = db.checkRoomTimeWindowAvailability(roomId, startAt, endAt, excludeStayId, {
        isHourly: true,
        excludeReservationId
      });
      return res.json(result);
    }
    const rooms = db.getRooms().map(r => ({
      roomId: r.id,
      roomNumber: r.room_number,
      ...db.checkRoomTimeWindowAvailability(r.id, startAt, endAt, excludeStayId, {
        isHourly: true,
        excludeReservationId
      })
    }));
    return res.json({ rooms });
  }

  if (!roomId || !checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "roomId, checkInDate, and checkOutDate are required" });
  }

  const result = db.checkRoomAvailabilityDetailed(roomId, checkInDate, checkOutDate, excludeStayId, excludeReservationId);
  res.json(result);
});

// 6. Checked-In Guests List (Individual + Group + Today's Check-In)
checkinRouter.get("/checked-in", requireAuth, requireRole(["owner", "manager", "reception"]), (req: Request, res: Response) => {
  const rawType = typeof req.query.type === "string" ? req.query.type : "all";
  const type = (rawType === "individual" || rawType === "group" || rawType === "today" ? rawType : "all") as
    | "all"
    | "individual"
    | "group"
    | "today";
  const q = typeof req.query.q === "string" ? req.query.q : undefined;
  const result = listCheckedInGuests({ type, q });
  res.json(result);
});

// 7. Edit Checked-In Individual Stay & Guest Details
checkinRouter.patch("/stays/:stayId", requireAuth, requireRole(["owner", "manager", "reception"]), async (req: Request, res: Response) => {
  const stayId = String(req.params.stayId);
  const staffUserId = (req as any).user?.id || "usr_staff";
  const userRole = String((req as any).user?.role || "");
  try {
    const stay = updateCheckedInIndividualStay(stayId, req.body || {}, staffUserId, userRole);
    await flushPostgresWrites(db, { timeoutMs: 2500 });
    res.json({ success: true, stay });
  } catch (err: any) {
    const status = err.statusCode || (String(err.message || "").includes("overlapping") ? 409 : 400);
    res.status(status).json({ error: err.message || "Failed to update checked-in guest details." });
  }
});
