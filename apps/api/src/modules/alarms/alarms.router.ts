import { Router, Request, Response } from "express";
import { db, AlarmRecord } from "../../db/client.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { logAudit } from "../../modules/audit/audit.service.js";
import { sendAlarmPushToRoles, sendCancelAlarmPush } from "../devices/devices.service.js";
import { setRoutingAlarmBroadcaster, acceptOffer } from "../routing/routing.service.js";
import {
  PermissionCode,
  AlarmDTO,
  CreateAlarmPayload,
  AlarmEventPayload
} from "@coastal-view/shared";

export const alarmsRouter = Router();

// In-memory SSE client set for real-time broadcasts
interface SSEClient {
  id: string;
  res: Response;
  role?: string;
  userId?: string;
}

const activeSseClients = new Set<SSEClient>();

export function broadcastAlarmEvent(payload: AlarmEventPayload) {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  const targetSet = payload.targetUserIds && payload.targetUserIds.length > 0 ? new Set(payload.targetUserIds) : null;
  for (const client of activeSseClients) {
    if (targetSet && client.userId && !targetSet.has(client.userId)) {
      continue;
    }
    try {
      client.res.write(data);
    } catch {
      activeSseClients.delete(client);
    }
  }
}

setRoutingAlarmBroadcaster(broadcastAlarmEvent);

export function mapAlarmToDTO(alarm: AlarmRecord): AlarmDTO {
  return {
    id: alarm.id,
    title: alarm.title,
    description: alarm.description,
    category: alarm.category,
    alarmType: alarm.alarm_type as any,
    urgency: alarm.urgency,
    targetRoles: alarm.target_roles,
    roomNumber: alarm.room_number || undefined,
    tableNumber: alarm.table_number || undefined,
    targetType: alarm.target_type as any,
    placedBy: alarm.placed_by || undefined,
    orderId: alarm.order_id || undefined,
    kotId: alarm.kot_id || undefined,
    itemsSummary: alarm.items_summary || undefined,
    status: alarm.status,
    claimedBy: alarm.claimed_by || undefined,
    claimedByName: alarm.claimed_by_name || undefined,
    claimedAt: alarm.claimed_at || undefined,
    resolvedBy: alarm.resolved_by || undefined,
    resolvedAt: alarm.resolved_at || undefined,
    escalationLevel: alarm.escalation_level,
    createdAt: alarm.created_at
  };
}

// 1. Real-time Server-Sent Events (SSE) Stream
alarmsRouter.get("/stream", (req: Request, res: Response) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  const clientId = "sse_" + Math.random().toString(36).substring(2, 9);
  const client: SSEClient = {
    id: clientId,
    res,
    userId: req.user?.id,
    role: req.user?.role
  };

  activeSseClients.add(client);

  // Send initial handshake
  res.write(`data: ${JSON.stringify({ type: "connected", clientId, timestamp: new Date().toISOString() })}\n\n`);

  req.on("close", () => {
    activeSseClients.delete(client);
  });
  req.on("error", () => {
    activeSseClients.delete(client);
  });
  res.on("error", () => {
    activeSseClients.delete(client);
  });
});

// 2. Active Alarms List with Role, Shift and Escalation Filters
alarmsRouter.get("/active", requireAuth, requirePermission(PermissionCode.ALARM_VIEW), (req: Request, res: Response) => {
  const allAlarms = db.getAlarms();
  const user = req.user!;
  const userRole = user.role || "";

  // Shift on/off check for frontline staff
  if (["waiter", "cook", "housekeeping"].includes(userRole)) {
    const shift = db.getStaffShift(user.id);
    if (shift && !shift.on_duty) {
      return res.json({ alarms: [], count: 0, offDuty: true });
    }
  }

  // Check and run escalation logic for ready_for_pickup alarms
  const nowMs = Date.now();
  for (const a of allAlarms) {
    if (a.status === "active" && a.alarm_type === "ready_for_pickup") {
      const elapsedSeconds = (nowMs - new Date(a.created_at).getTime()) / 1000;
      const placingWaiterShift = a.placed_by ? db.getStaffShift(a.placed_by) : null;
      const isPlacingWaiterOffDuty = placingWaiterShift ? !placingWaiterShift.on_duty : false;

      if (elapsedSeconds >= 180) {
        // After 3 minutes -> escalate to manager
        if (a.escalation_level < 3) {
          a.escalation_level = 3;
          a.urgency = "critical";
          if (!a.target_roles.includes("manager")) a.target_roles.push("manager");
          if (!a.target_roles.includes("owner")) a.target_roles.push("owner");
        }
      } else if (elapsedSeconds >= 60 || isPlacingWaiterOffDuty) {
        // After 60 seconds or if placing waiter is off duty -> escalate to all on-duty waiters
        if (a.escalation_level < 2) {
          a.escalation_level = 2;
          a.placed_by = null;
          if (!a.target_roles.includes("waiter")) a.target_roles.push("waiter");
        }
      }
    }
  }

  // Filter active alarms: Managers/Owners see all; other staff see alarms targeting their role (or specifically offered to them)
  const activeAlarms = allAlarms.filter(a => {
    if (a.status !== "active") return false;
    if (["owner", "manager"].includes(userRole)) return true;
    if (a.offered_to_user_id) {
      return a.offered_to_user_id === user.id;
    }
    if (!a.target_roles.includes(userRole)) return false;
    // If it's a ready_for_pickup alarm with escalation_level === 1 and has placed_by set, only show to placing waiter
    if (a.alarm_type === "ready_for_pickup" && a.escalation_level === 1 && a.placed_by && a.placed_by !== user.id) {
      return false;
    }
    return true;
  });

  res.json({
    alarms: activeAlarms.map(mapAlarmToDTO),
    count: activeAlarms.length,
    offDuty: false
  });
});

// 2b. Trigger Escalation Check (For timers and test simulations)
alarmsRouter.post("/check-escalations", requireAuth, (req: Request, res: Response) => {
  const allAlarms = db.getAlarms();
  const nowMs = Date.now();
  const simulatedSeconds = Number(req.body?.simulatedSeconds || 0);
  const escalated: AlarmDTO[] = [];

  for (const a of allAlarms) {
    if (a.status === "active" && a.alarm_type === "ready_for_pickup") {
      const realElapsed = (nowMs - new Date(a.created_at).getTime()) / 1000;
      const elapsedSeconds = realElapsed + simulatedSeconds;
      const placingWaiterShift = a.placed_by ? db.getStaffShift(a.placed_by) : null;
      const isPlacingWaiterOffDuty = placingWaiterShift ? !placingWaiterShift.on_duty : false;

      if (elapsedSeconds >= 180) {
        if (a.escalation_level < 3) {
          a.escalation_level = 3;
          a.urgency = "critical";
          if (!a.target_roles.includes("manager")) a.target_roles.push("manager");
          if (!a.target_roles.includes("owner")) a.target_roles.push("owner");
          escalated.push(mapAlarmToDTO(a));
        }
      } else if (elapsedSeconds >= 60 || isPlacingWaiterOffDuty) {
        if (a.escalation_level < 2) {
          a.escalation_level = 2;
          a.placed_by = null;
          if (!a.target_roles.includes("waiter")) a.target_roles.push("waiter");
          escalated.push(mapAlarmToDTO(a));
        }
      }
    }
  }

  res.json({ success: true, count: escalated.length, escalated });
});

// 3. Trigger / Create Alarm
alarmsRouter.post("/", requireAuth, requirePermission(PermissionCode.ALARM_CREATE), (req: Request, res: Response) => {
  const payload: CreateAlarmPayload = req.body;

  if (!payload.title || !payload.category) {
    return res.status(400).json({ error: "Alarm title and category are required." });
  }

  const alarm = db.createAlarm(payload);
  const dto = mapAlarmToDTO(alarm);

  logAudit({
    userId: req.user?.id,
    action: "alarm:triggered",
    entityType: "alarm",
    entityId: alarm.id,
    afterState: dto,
    ipAddress: req.ip
  });

  // Broadcast to all connected clients
  broadcastAlarmEvent({
    type: "alarm_created",
    alarm: dto,
    message: `New alarm: ${alarm.title}`
  });

  // Fan out high-priority push alarm to target staff phones
  sendAlarmPushToRoles(alarm.target_roles, {
    id: alarm.id,
    category: alarm.category,
    roomNumber: alarm.room_number || undefined,
    guestName: alarm.placed_by || undefined,
    summary: alarm.items_summary || alarm.title || alarm.description,
    payment: "Pending",
    verification: "verified"
  });

  res.status(201).json({ success: true, alarm: dto });
});

// 4. Atomic Claim Endpoint
alarmsRouter.post("/:id/claim", requireAuth, requirePermission(PermissionCode.ALARM_CLAIM), async (req: Request, res: Response) => {
  const alarmId = String(req.params.id);
  const userId = req.user!.id;
  const userName = req.user!.fullName;

  const existingAlarm = db.findAlarmById(alarmId);
  if (existingAlarm?.offer_id) {
    const offerResult = await acceptOffer(existingAlarm.offer_id, userId, userName, db);
    if (!offerResult.success) {
      return res.status(409).json({
        error: offerResult.error || "Already taken",
        alreadyClaimedBy: existingAlarm.claimed_by_name || undefined
      });
    }
    const updatedAlarm = db.findAlarmById(alarmId)!;
    return res.json({
      success: true,
      alarm: mapAlarmToDTO(updatedAlarm),
      assignment: offerResult.assignment,
      message: `Alarm successfully claimed by ${userName}.`
    });
  }

  const result = db.claimAlarm(alarmId, userId, userName);

  if (!result.success || !result.alarm) {
    return res.status(409).json({
      error: result.error || "Claim failed",
      alreadyClaimedBy: result.alreadyClaimedBy
    });
  }

  const dto = mapAlarmToDTO(result.alarm);

  logAudit({
    userId,
    action: "alarm:claimed",
    entityType: "alarm",
    entityId: alarmId,
    afterState: { status: "claimed", claimedBy: userName },
    ipAddress: req.ip
  });

  // Broadcast claim and silence command to ALL connected stations
  broadcastAlarmEvent({
    type: "alarm_claimed",
    alarm: dto,
    message: `Alarm claimed by ${userName}`
  });
  broadcastAlarmEvent({
    type: "alarm_silenced",
    alarm: dto,
    message: `Silenced! Owned by ${userName}`
  });

  // Stop ringing on all other phones immediately
  sendCancelAlarmPush(alarmId, userName);

  res.json({
    success: true,
    alarm: dto,
    message: `Alarm successfully claimed by ${userName}.`
  });
});

// 5. Resolve Alarm (Mark Completed)
alarmsRouter.post("/:id/resolve", requireAuth, requirePermission(PermissionCode.ALARM_RESOLVE), (req: Request, res: Response) => {
  const alarmId = String(req.params.id);
  const userId = req.user!.id;

  const result = db.resolveAlarm(alarmId, userId);
  if (!result.success || !result.alarm) {
    return res.status(404).json({ error: result.error || "Alarm not found" });
  }

  const dto = mapAlarmToDTO(result.alarm);

  logAudit({
    userId,
    action: "alarm:resolved",
    entityType: "alarm",
    entityId: alarmId,
    afterState: { status: "resolved" },
    ipAddress: req.ip
  });

  broadcastAlarmEvent({
    type: "alarm_resolved",
    alarm: dto,
    message: `Alarm ${dto.title} resolved.`
  });

  // Stop ringing on any phone that might still have this alarm
  sendCancelAlarmPush(alarmId);

  res.json({ success: true, alarm: dto });
});

// 5.1 Resolve All Alarms
alarmsRouter.post("/resolve-all", requireAuth, requirePermission(PermissionCode.ALARM_RESOLVE), (req: Request, res: Response) => {
  const userId = req.user!.id;
  const activeAlarms = db.getAlarms().filter(a => a.status === "active" || a.status === "claimed");
  const resolvedList: AlarmDTO[] = [];

  for (const a of activeAlarms) {
    const r = db.resolveAlarm(a.id, userId);
    if (r.success && r.alarm) {
      const dto = mapAlarmToDTO(r.alarm);
      resolvedList.push(dto);
      broadcastAlarmEvent({
        type: "alarm_resolved",
        alarm: dto,
        message: `Alarm ${dto.title} resolved.`
      });
    }
  }

  logAudit({
    userId,
    action: "alarm:resolve_all",
    entityType: "alarm",
    reason: `Resolved ${resolvedList.length} alarms in bulk`,
    ipAddress: req.ip
  });

  res.json({ success: true, count: resolvedList.length, alarms: resolvedList });
});

// 6. Check Escalations (Can be triggered manually or via cron/timer)
alarmsRouter.post("/check-escalations", requireAuth, (req: Request, res: Response) => {
  const escalated = db.escalateAlarms();

  for (const alarm of escalated) {
    const dto = mapAlarmToDTO(alarm);
    broadcastAlarmEvent({
      type: "alarm_escalated",
      alarm: dto,
      message: `Tier ${dto.escalationLevel} Escalation: ${dto.title}`
    });
  }

  res.json({
    success: true,
    escalatedCount: escalated.length,
    escalated: escalated.map(mapAlarmToDTO)
  });
});

// Background timer to check escalations every 15 seconds
setInterval(() => {
  try {
    const escalated = db.escalateAlarms();
    for (const alarm of escalated) {
      const dto = mapAlarmToDTO(alarm);
      broadcastAlarmEvent({
        type: "alarm_escalated",
        alarm: dto,
        message: `Tier ${dto.escalationLevel} Escalation: ${dto.title}`
      });
    }
  } catch {
    // silent catch for background timer
  }
}, 15000);
