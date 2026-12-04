import { Router, Request, Response } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { db } from "../../db/client.js";
import {
  getTeamBoard,
  getMyRoutingState,
  setStaffShiftStatus,
  setStaffAvailabilityStatus,
  acceptOffer,
  rejectOffer,
  finishAssignment,
  reassignAssignment,
  releaseAssignmentToQueue,
  resolveQueuedJob,
  tickDispatcher
} from "./routing.service.js";
import { getRoutingSettings, updateRoutingSettings } from "./routing.settings.js";
import { StaffAvailabilityStatus } from "@coastal-view/shared";

export const routingRouter = Router();

// 1. Manager & Owner Team Board (403 for all other roles)
routingRouter.get("/board", requireAuth, requireRole(["owner", "manager"]), (_req: Request, res: Response) => {
  const board = getTeamBoard(db);
  res.json({ success: true, ...board });
});

// 2. Staff Own Routing Status, Load, Active Jobs & Offers
routingRouter.get("/my-status", requireAuth, (req: Request, res: Response) => {
  const state = getMyRoutingState(req.user!.id, db);
  res.json({ success: true, ...state });
});

// 3. Update Status (Available / Busy / On Break) or Shift (onDuty)
routingRouter.post("/status", requireAuth, async (req: Request, res: Response) => {
  const actorId = req.user!.id;
  const actorRole = req.user!.role;
  const { userId, onDuty, status } = req.body || {};

  const targetUserId = userId && String(userId) !== actorId ? String(userId) : actorId;
  if (targetUserId !== actorId && !["owner", "manager"].includes(actorRole)) {
    return res.status(403).json({ error: "Only manager or owner can change another staff member's status." });
  }

  if (typeof onDuty === "boolean") {
    const updated = await setStaffShiftStatus(targetUserId, onDuty, actorId, db);
    return res.json({ success: true, staffStatus: updated });
  }

  const allowedStatuses: StaffAvailabilityStatus[] = ["AVAILABLE", "BUSY", "ON_BREAK", "OFF_DUTY"];
  if (!status || !allowedStatuses.includes(status)) {
    return res.status(400).json({ error: "Valid status (AVAILABLE, BUSY, ON_BREAK, OFF_DUTY) or onDuty boolean is required." });
  }

  const manual = status === "BUSY" || status === "ON_BREAK";
  const updated = await setStaffAvailabilityStatus(targetUserId, status, manual, actorId, db);
  return res.json({ success: true, staffStatus: updated });
});

// 4. Accept Job Offer (Atomic)
routingRouter.post("/offers/:offerId/accept", requireAuth, async (req: Request, res: Response) => {
  const offerId = String(req.params.offerId);
  const result = await acceptOffer(offerId, req.user!.id, req.user!.fullName, db);
  if (!result.success) {
    return res.status(409).json({ error: result.error || "Already taken" });
  }
  return res.json({ success: true, assignment: result.assignment });
});

// 5. Reject Job Offer (Reason required)
routingRouter.post("/offers/:offerId/reject", requireAuth, async (req: Request, res: Response) => {
  const offerId = String(req.params.offerId);
  const { reason } = req.body || {};
  if (!reason || !String(reason).trim()) {
    return res.status(400).json({ error: "A reject reason is required." });
  }
  const result = await rejectOffer(offerId, req.user!.id, String(reason), db);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.json({ success: true });
});

// 6. Finish Active Assignment
routingRouter.post("/assignments/:assignmentId/finish", requireAuth, async (req: Request, res: Response) => {
  const assignmentId = String(req.params.assignmentId);
  const result = await finishAssignment(assignmentId, req.user!.id, db);
  if (!result.success) {
    return res.status(404).json({ error: result.error });
  }
  return res.json({ success: true, assignment: result.assignment });
});

// 7. Reassign Active Job (Manager / Owner)
routingRouter.post("/assignments/:assignmentId/reassign", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const assignmentId = String(req.params.assignmentId);
  const { targetUserId, reason } = req.body || {};
  if (!targetUserId || !reason || !String(reason).trim()) {
    return res.status(400).json({ error: "targetUserId and reason are required." });
  }
  const result = await reassignAssignment(assignmentId, String(targetUserId), String(reason), req.user!.id, db);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }
  return res.json({ success: true, assignment: result.assignment });
});

// 8. Release Stuck Job Back to Queue (Manager / Owner)
routingRouter.post("/assignments/:assignmentId/release", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const assignmentId = String(req.params.assignmentId);
  const { reason } = req.body || {};
  const result = await releaseAssignmentToQueue(assignmentId, String(reason || "Released by manager"), req.user!.id, db);
  if (!result.success) {
    return res.status(404).json({ error: result.error });
  }
  return res.json({ success: true });
});

// 9. Routing Settings (Manager / Owner)
routingRouter.get("/settings", requireAuth, requireRole(["owner", "manager"]), (_req: Request, res: Response) => {
  res.json({ success: true, settings: getRoutingSettings(db) });
});

routingRouter.put("/settings", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const updated = updateRoutingSettings(req.body || {}, req.user!.id, db);
  res.json({ success: true, settings: updated });
});

// 10. Manual Dispatcher Tick (Manager / Owner)
routingRouter.post("/tick", requireAuth, requireRole(["owner", "manager"]), async (_req: Request, res: Response) => {
  await tickDispatcher(db);
  res.json({ success: true });
});

// 11. Resolve / Clear a Queued Work Queue Job (Manager / Owner)
routingRouter.post("/queue/:jobId/resolve", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const jobId = String(req.params.jobId);
  const reason = String(req.body?.reason || "Resolved from Team Board");
  const result = await resolveQueuedJob(jobId, reason, req.user!.id, db);
  if (!result.success) {
    return res.status(404).json({ error: result.error });
  }
  return res.json({ success: true });
});
