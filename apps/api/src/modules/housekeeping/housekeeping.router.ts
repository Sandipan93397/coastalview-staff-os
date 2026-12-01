import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { HousekeepingTaskDTO } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";
import { broadcastAlarmEvent } from "../alarms/alarms.router.js";
import {
  acceptOffer,
  enqueueAndDispatchJob,
  finishAssignmentsBySubject
} from "../routing/routing.service.js";
import { getRoutingSettings } from "../routing/routing.settings.js";

export const housekeepingRouter = Router();

// 1. GET /api/v1/housekeeping/tasks — Housekeeping Task Board
// STRICT PRIVACY: Guest names, IDs and billing data are NEVER exposed.
housekeepingRouter.get("/tasks", requireAuth, requireRole(["housekeeping", "manager", "owner", "reception"]), (req: Request, res: Response) => {
  let allTasks = db.getHousekeepingTasks();
  if (req.user?.role === "housekeeping") {
    const uid = req.user.id;
    allTasks = allTasks.filter((t: any) => {
      if (t.accepted_by === uid) return true;
      if (t.accepted_by && t.accepted_by !== uid) return false;
      const activeOffers = (db.data.jobOffers || []).filter(
        (jo: any) =>
          jo.status === "offered" &&
          (db.data.workQueue || []).some((wq: any) => wq.id === jo.job_id && wq.subject_id === t.id)
      );
      if (activeOffers.some((jo: any) => jo.user_id === uid)) return true;
      const activeAlarms = db.getAlarms().filter(a => a.status === "active" && a.housekeeping_task_id === t.id);
      if (activeAlarms.some(a => a.offered_to_user_id === uid || (a.escalation_level >= 2 && a.target_roles.includes("housekeeping")))) {
        return true;
      }
      return activeOffers.length === 0 && activeAlarms.length === 0;
    });
  }

  // Priority sorting: emergency > priority > normal, then newest first
  const priorityWeight = { emergency: 3, priority: 2, normal: 1 };
  const sorted = [...allTasks].sort((a, b) => {
    const weightDiff = ((priorityWeight as any)[b.priority] || 0 || 1) - ((priorityWeight as any)[a.priority] || 0 || 1);
    if (weightDiff !== 0) return weightDiff;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  const result: HousekeepingTaskDTO[] = sorted.map((t: any) => ({
    id: t.id,
    roomNumber: t.room_number,
    type: t.type,
    priority: t.priority,
    neededBy: t.needed_by || null,
    note: t.note || null,
    photoUrl: t.photo_url || null,
    checklist: t.checklist || {},
    status: t.status,
    acceptedBy: t.accepted_by || null,
    acceptedByName: t.accepted_by_name || null,
    startedAt: t.started_at || null,
    finishedAt: t.finished_at || null,
    source: t.source,
    inspectedBy: t.inspected_by || null,
    inspectedByName: t.inspected_by_name || null,
    inspectionStatus: t.inspection_status || null,
    inspectedAt: t.inspected_at || null,
    inspectionNotes: t.inspection_notes || null,
    createdAt: t.created_at,
    updatedAt: t.updated_at
  }));

  res.json({ tasks: result });
});

// 1.1 GET /api/v1/housekeeping/summary — Task counts & dirty rooms
housekeepingRouter.get("/summary", requireAuth, requireRole(["housekeeping", "manager", "owner", "reception"]), (_req: Request, res: Response) => {
  const summary = db.getHousekeepingSummary();
  res.json({ success: true, ...summary });
});

// 2. POST /api/v1/housekeeping/tasks/:id/accept — Atomic Claim Task
housekeepingRouter.post("/tasks/:id/accept", requireAuth, requireRole(["housekeeping", "manager", "owner"]), async (req: Request, res: Response) => {
  const taskId = String(req.params.id);
  const staffId = req.user!.id;
  const staffName = req.user!.fullName;

  const openOffer = db.data.jobOffers?.find(
    o => o.status === "offered" && o.user_id === staffId && db.data.workQueue?.some(j => j.id === o.job_id && j.subject_id === taskId)
  );
  if (openOffer) {
    await acceptOffer(openOffer.id, staffId, staffName, db);
  }

  const result = db.acceptHousekeepingTask(taskId, staffId, staffName);

  if (!result.success || !result.task) {
    return res.status(409).json({
      error: result.error || "Claim failed",
      alreadyAcceptedBy: (result as any).alreadyAcceptedBy
    });
  }

  logAudit({
    userId: (req as any).user.id,
    action: "housekeeping:task_accepted",
    entityType: "housekeeping_task",
    entityId: taskId,
    afterState: { acceptedBy: (req as any).user.full_name, roomNumber: result.task.room_number },
    ipAddress: req.ip
  });

  // Claim any related active alarm
  const alarms = db.getAlarms().filter(a => a.status === "active" && a.room_number === result.task!.room_number && a.category === "housekeeping");
  for (const alarm of alarms) {
    db.claimAlarm(alarm.id, (req as any).user.id, (req as any).user.full_name);
    broadcastAlarmEvent({
      type: "alarm_claimed",
      alarm: {
        id: alarm.id,
        title: alarm.title,
        description: `Claimed by ${(req as any).user.full_name}`,
        category: alarm.category,
        urgency: alarm.urgency,
        targetRoles: alarm.target_roles,
        roomNumber: alarm.room_number || undefined,
        status: "claimed",
        claimedBy: (req as any).user.id,
        claimedByName: (req as any).user.full_name,
        claimedAt: new Date().toISOString(),
        escalationLevel: alarm.escalation_level,
        createdAt: alarm.created_at
      },
      message: `Housekeeping task claimed by ${(req as any).user.full_name}`
    });
  }

  res.json({ success: true, task: result.task });
});

// 3. POST /api/v1/housekeeping/tasks/:id/start — Mark In Progress
housekeepingRouter.post("/tasks/:id/start", requireAuth, requireRole(["housekeeping", "manager", "owner"]), (req: Request, res: Response) => {
  const taskId = String(req.params.id);
  const result = db.startHousekeepingTask(taskId, req.user!.id, req.user!.fullName);

  if (!result.success || !result.task) {
    return res.status(404).json({ error: "Task not found" });
  }

  logAudit({
    userId: req.user?.id,
    action: "housekeeping:cleaning_started",
    entityType: "housekeeping_task",
    entityId: taskId,
    afterState: { status: "in_progress", startedAt: result.task.started_at },
    ipAddress: req.ip
  });

  res.json({ success: true, task: result.task });
});

// 4. POST /api/v1/housekeeping/tasks/:id/complete — Mark Clean & Ready
housekeepingRouter.post("/tasks/:id/complete", requireAuth, requireRole(["housekeeping", "manager", "owner"]), async (req: Request, res: Response) => {
  const taskId = String(req.params.id);
  const checklist = req.body?.checklist;
  const staffId = req.user!.id;

  const result = db.completeHousekeepingTask(taskId, (req as any).user.id, checklist);

  if (!result.success || !result.task) {
    return res.status(404).json({ error: "Task not found" });
  }

  await finishAssignmentsBySubject("housekeeping_task", taskId, staffId, db);

  logAudit({
    userId: (req as any).user.id,
    action: "housekeeping:task_completed",
    entityType: "housekeeping_task",
    entityId: taskId,
    afterState: {
      status: "done",
      roomNumber: result.task.room_number,
      roomAvailable: (result as any).roomAvailable
    },
    ipAddress: req.ip
  });

  // If room became available, notify reception and manager
  if ((result as any).roomAvailable) {
    const notifyAlarm = db.createAlarm({
      title: `Room ${result.task.room_number} Clean & Available`,
      description: `Housekeeping has finished cleaning. Room ${result.task.room_number} is ready for check-in!`,
      category: "front_desk",
      urgency: "low",
      targetRoles: ["reception", "manager"],
      roomNumber: result.task.room_number
    });

    broadcastAlarmEvent({
      type: "alarm_created",
      alarm: {
        id: notifyAlarm.id,
        title: notifyAlarm.title,
        description: notifyAlarm.description,
        category: notifyAlarm.category,
        urgency: notifyAlarm.urgency,
        targetRoles: notifyAlarm.target_roles,
        roomNumber: notifyAlarm.room_number || undefined,
        status: notifyAlarm.status,
        escalationLevel: notifyAlarm.escalation_level,
        createdAt: notifyAlarm.created_at
      },
      message: `Room ${result.task.room_number} is now Available!`
    });
  }

  res.json({ success: true, task: result.task, roomAvailable: (result as any).roomAvailable });
});

// 5. POST /api/v1/housekeeping/service-request — Request Service on Occupied Room
housekeepingRouter.post("/service-request", requireAuth, requireRole(["reception", "manager", "owner", "waiter"]), async (req: Request, res: Response) => {
  const { roomNumber, type, note, isEmergency } = req.body;

  if (!roomNumber) {
    return res.status(400).json({ error: "roomNumber is required." });
  }

  const room = db.findRoomByNumber(roomNumber);
  if (!room || room.status !== "occupied") {
    return res.status(400).json({ error: `Room ${roomNumber} is not currently occupied.` });
  }

  const isEmg = Boolean(isEmergency || req.body.priority === "emergency" || type === "emergency");
  const priority = isEmg ? "emergency" : (req.body.priority || "normal");
  const urgency = isEmg ? "critical" : "medium";
  const alarmType = isEmg ? "housekeeping_emergency" : "housekeeping_request";

  const task = db.createHousekeepingTask({
    room_number: roomNumber,
    type: ("guest_request" as any),
    priority,
    note: `${type?.toUpperCase() || "SERVICE"}: ${note || "Guest requested service"}`,
    source: "staff"
  });

  logAudit({
    userId: req.user?.id,
    action: "housekeeping:service_requested",
    entityType: "housekeeping_task",
    entityId: task.id,
    afterState: { roomNumber, type, priority },
    ipAddress: req.ip
  });

  // Route via smart job routing (quick delivery weight 0.3 vs cleaning weight 1.0)
  const routingSettings = getRoutingSettings(db);
  const isQuickDelivery = ["towels", "soap", "water", "delivery", "room_items"].includes(String(type || "").toLowerCase());
  await enqueueAndDispatchJob({
    jobType: isQuickDelivery ? "housekeeping_delivery" : "housekeeping_service",
    targetRole: "housekeeping",
    subjectType: "housekeeping_task",
    subjectId: task.id,
    weight: isQuickDelivery ? routingSettings.weights.housekeepingDelivery : routingSettings.weights.housekeepingCleaning,
    priority: isEmg ? "emergency" : (priority === "priority" ? "priority" : "normal"),
    metadata: {
      title: isEmergency ? `EMERGENCY REQUEST · ROOM ${roomNumber}` : `Service Request · Room ${roomNumber}`,
      description: `${type?.toUpperCase() || "SERVICE"}: ${note || "Guest requested service"} · Requested by ${req.user?.fullName || "Staff"}`,
      category: isEmergency ? "emergency" : "housekeeping",
      alarmType,
      roomNumber
    }
  }, db);

  if (isEmergency) {
    await enqueueAndDispatchJob({
      jobType: "emergency",
      targetRole: "manager",
      subjectType: "housekeeping_task",
      subjectId: task.id,
      weight: 0,
      priority: "emergency",
      metadata: {
        title: `EMERGENCY REQUEST · ROOM ${roomNumber}`,
        description: `${type?.toUpperCase() || "SERVICE"}: ${note || "Emergency"}`,
        roomNumber
      }
    }, db);
  }

  return res.status(201).json({ success: true, task });
});

// 6. POST /api/v1/housekeeping/maintenance — Report Maintenance Defect
housekeepingRouter.post("/maintenance", requireAuth, requireRole(["housekeeping", "manager", "owner"]), (req: Request, res: Response) => {
  const { roomNumber, note, photoUrl, markOutOfOrder } = req.body;

  if (!roomNumber || !note) {
    return res.status(400).json({ error: "roomNumber and note are required." });
  }

  const room = db.findRoomByNumber(roomNumber);
  if (!room) {
    return res.status(404).json({ error: `Room ${roomNumber} not found.` });
  }

  const task = db.createHousekeepingTask({
    room_number: roomNumber,
    type: ("maintenance_issue" as any),
    priority: "priority",
    note,
    photo_url: photoUrl,
    source: "housekeeper"
  });

  if (markOutOfOrder) {
    db.updateRoomStatus(room.id, "maintenance", req.user!.id, `Defect reported by housekeeping: ${note}`);
  }

  logAudit({
    userId: req.user?.id,
    action: "housekeeping:maintenance_reported",
    entityType: "room",
    entityId: room.id,
    reason: note,
    ipAddress: req.ip
  });

  const alarm = db.createAlarm({
    title: `Maintenance Issue · Room ${roomNumber}`,
    description: `${note} · Reported by ${req.user?.fullName || "Housekeeping"}${markOutOfOrder ? " (Marked Out of Order)" : ""}`,
    category: "front_desk",
    alarmType: "maintenance_issue",
    urgency: "high",
    targetRoles: ["manager", "owner", "reception"],
    roomNumber
  });

  broadcastAlarmEvent({
    type: "alarm_created",
    alarm: {
      id: alarm.id,
      title: alarm.title,
      description: alarm.description,
      category: alarm.category,
      alarmType: alarm.alarm_type as any,
      urgency: alarm.urgency,
      targetRoles: alarm.target_roles,
      roomNumber,
      status: alarm.status,
      escalationLevel: alarm.escalation_level,
      createdAt: alarm.created_at
    },
    message: `Maintenance issue reported on Room ${roomNumber}`
  });

  res.status(201).json({ success: true, task, roomStatus: room.status });
});

// 7. POST /api/v1/housekeeping/tasks/:id/assign — Manager direct assignment
housekeepingRouter.post("/tasks/:id/assign", requireAuth, requireRole(["manager", "owner"]), (req: Request, res: Response) => {
  const taskId = String(req.params.id);
  const { staffId, staffName } = req.body;
  if (!staffId || !staffName) {
    return res.status(400).json({ error: "staffId and staffName are required." });
  }

  const result = db.assignHousekeepingTask(taskId, staffId, staffName);
  if (!result.success || !result.task) {
    return res.status(404).json({ error: result.error || "Task not found." });
  }

  logAudit({
    userId: req.user?.id,
    action: "housekeeping:task_assigned",
    entityType: "housekeeping_task",
    entityId: taskId,
    afterState: { assignedTo: staffName, roomNumber: result.task.room_number },
    reason: `Assigned to ${staffName} by ${req.user?.fullName}`,
    ipAddress: req.ip
  });

  res.json({ success: true, task: result.task });
});

// 8. POST /api/v1/housekeeping/tasks/:id/inspect — Manager inspection & approval
housekeepingRouter.post("/tasks/:id/inspect", requireAuth, requireRole(["manager", "owner"]), (req: Request, res: Response) => {
  const taskId = String(req.params.id);
  const { status, notes } = req.body;
  if (!status || !["approved", "reclean_needed"].includes(status)) {
    return res.status(400).json({ error: "status must be 'approved' or 'reclean_needed'." });
  }

  const result = db.inspectHousekeepingTask(taskId, req.user!.id, req.user!.fullName, status, notes);
  if (!result.success || !result.task) {
    return res.status(404).json({ error: result.error || "Task not found." });
  }

  logAudit({
    userId: req.user?.id,
    action: "housekeeping:task_inspected",
    entityType: "housekeeping_task",
    entityId: taskId,
    afterState: { inspectionStatus: status, notes, roomNumber: result.task.room_number },
    reason: `Inspected: ${status}. Notes: ${notes || "None"}`,
    ipAddress: req.ip
  });

  res.json({ success: true, task: result.task });
});
