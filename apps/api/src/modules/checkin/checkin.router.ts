import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { PermissionCode, CompleteCheckinPayload } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";

export const checkinRouter = Router();

// 1. Search returning guests by mobile or name (Get Data)
checkinRouter.get("/search-guest", requireAuth, (req: Request, res: Response) => {
  const query = (req.query.q as string || "").trim().toLowerCase();
  if (!query) {
    return res.json({ guests: [] });
  }

  const allGuests = db.getGuests();
  const matched = allGuests.filter(g =>
    g.mobile.includes(query) ||
    g.full_name.toLowerCase().includes(query)
  );

  const sanitized = matched.map(g => ({
    id: g.id,
    fullName: g.full_name,
    mobile: g.mobile,
    age: g.age,
    gender: g.gender,
    nationality: g.nationality,
    idType: g.id_type,
    idNumberMasked: g.id_number_masked,
    visitsCount: g.visits_count
  }));

  res.json({ guests: sanitized });
});

// 2. Simulated OCR Scan endpoint
checkinRouter.post("/scan-id", requireAuth, (req: Request, res: Response) => {
  const { imageData, roomNumber } = req.body;

  // Mock OCR parsing dictionary matching real Indian identification patterns
  const mockOCRProfiles = [
    { name: "Rahul Sen", age: 34, sex: "Male", idType: "Driving License", idNumber: "DL-WB-0420110001" },
    { name: "Anita Roy", age: 29, sex: "Female", idType: "Voter ID", idNumber: "VOTER-WB-987123" },
    { name: "David Miller", age: 42, sex: "Male", idType: "Passport", idNumber: "PASS-US-88991122", nationality: "Foreign" },
    { name: "Imran Khan", age: 41, sex: "Male", idType: "Driving License", idNumber: "DL-MH-0220150077" }
  ];

  const parsed = mockOCRProfiles[Math.floor(Math.random() * mockOCRProfiles.length)];
  const existingGuest = db.getGuests().find(g => g.id_number_encrypted === `enc_${parsed.idNumber}`);

  const todayStr = new Date().toISOString().split("T")[0];
  const vaultFilename = `ID-Vault/${todayStr}/Room${roomNumber || "Unassigned"}_${parsed.name.replace(/\W/g, "")}_scan.jpg`;

  res.json({
    success: true,
    parsed: {
      name: parsed.name,
      age: parsed.age,
      sex: parsed.sex,
      nationality: parsed.nationality || "Indian",
      idType: parsed.idType,
      idNumber: parsed.idNumber,
      idNumberMasked: parsed.idNumber.slice(-4).padStart(parsed.idNumber.length, "•")
    },
    isReturningGuest: Boolean(existingGuest),
    visitsCount: existingGuest ? existingGuest.visits_count : 0,
    vaultPath: vaultFilename
  });
});

// 3. Complete check-in transaction
checkinRouter.post("/complete", requireAuth, requirePermission(PermissionCode.CHECKIN_PERFORM), (req: Request, res: Response) => {
  const payload: CompleteCheckinPayload = req.body;

  if (!payload.allocations || payload.allocations.length === 0) {
    return res.status(400).json({ error: "Please allocate at least one room." });
  }

  try {
    const result = db.completeCheckin(
      payload.allocations,
      payload.advancePaidPaise || 0,
      payload.paymentMode || "Cash",
      req.user?.id
    );

    logAudit({
      userId: req.user?.id,
      action: "checkin:completed",
      entityType: "group_booking",
      entityId: result.groupBookingId,
      afterState: {
        totalPaise: result.totalPaise,
        advancePaise: payload.advancePaidPaise,
        roomCount: payload.allocations.length
      },
      reason: `Multi-room checkin for ${payload.allocations.map(a => a.roomNumber).join(", ")}`,
      ipAddress: req.ip
    });

    res.status(201).json({
      success: true,
      groupBookingId: result.groupBookingId,
      stayIds: result.stayIds,
      totalPaise: result.totalPaise,
      advancePaidPaise: payload.advancePaidPaise,
      balanceDuePaise: result.totalPaise - payload.advancePaidPaise
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// 4. Compliance tasks viewer (e.g. Form C)
checkinRouter.get("/compliance-tasks", requireAuth, (req: Request, res: Response) => {
  const tasks = db.getComplianceTasks();
  res.json({ tasks });
});
