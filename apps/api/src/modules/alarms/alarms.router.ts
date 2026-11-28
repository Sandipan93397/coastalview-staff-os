import { Router, Request, Response } from "express";
import { db, AlarmRecord } from "../../db/client.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { logAudit } from "../../modules/audit/audit.service.js";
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
  for (const client of activeSseClients) {
    try {
      client.res.write(data);
    } catch {
      activeSseClients.delete(client);
    }
  }
}

function mapAlarmToDTO(alarm: AlarmRecord): AlarmDTO {
  return {
    id: alarm.id,
    title: alarm.title,
    description: alarm.description,
    category: alarm.category,
    urgency: alarm.urgency,
    targetRoles: alarm.target_roles,
    roomNumber: alarm.room_number || undefined,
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
});

// 2. Active Alarms List
alarmsRouter.get("/active", requireAuth, requirePermission(PermissionCode.ALARM_VIEW), (req: Request, res: Response) => {
  const allAlarms = db.getAlarms();
  const userRole = req.user?.role || "";

  // Filter active alarms: Managers/Owners see all; other staff see alarms targeting their role
  const activeAlarms = allAlarms.filter(a => {
    if (a.status !== "active") return false;
    if (["owner", "manager"].includes(userRole)) return true;
    return a.target_roles.includes(userRole);
  });

  res.json({
    alarms: activeAlarms.map(mapAlarmToDTO),
    count: activeAlarms.length
  });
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

  res.status(201).json({ success: true, alarm: dto });
});

// 4. Atomic Claim Endpoint
alarmsRouter.post("/:id/claim", requireAuth, requirePermission(PermissionCode.ALARM_CLAIM), (req: Request, res: Response) => {
  const alarmId = String(req.params.id);
  const userId = req.user!.id;
  const userName = req.user!.fullName;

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

  res.json({ success: true, alarm: dto });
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
