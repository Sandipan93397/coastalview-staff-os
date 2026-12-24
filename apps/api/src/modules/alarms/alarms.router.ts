import { Router, Request, Response } from "express";
import crypto from "crypto";
import { db, AlarmRecord } from "../../db/client.js";
import { requireAuth, requirePermission, requireRole, needs2faEnrollment, requireSessionOrDeviceAuth } from "../../middleware/auth.js";
import { logAudit } from "../../modules/audit/audit.service.js";
import { sendAlarmPushToUsers, sendCancelAlarmPush } from "../devices/devices.service.js";
import { setRoutingAlarmBroadcaster, acceptOffer } from "../routing/routing.service.js";
import { getRoutingSettings } from "../routing/routing.settings.js";
import {
  addSseClient,
  removeSseClient,
  replayEventsSince,
  broadcastAlarmEvent as sseBroadcastAlarmEvent,
  SSEClient
} from "./alarm-broadcaster.js";
import {
  applyBurstAndDecisionFilter,
  buildAlarmLog,
  recordRingStartForUser,
  shouldRingAlarmForUser
} from "./alarm-rules.service.js";
import {
  PermissionCode,
  AlarmDTO,
  CreateAlarmPayload,
  AlarmEventPayload
} from "@coastal-view/shared";

export const alarmsRouter = Router();

export function broadcastAlarmEvent(payload: AlarmEventPayload) {
  sseBroadcastAlarmEvent(payload);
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
    triggeredBy: alarm.triggered_by || undefined,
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
    offeredToUserId: alarm.offered_to_user_id || undefined,
    offerId: alarm.offer_id || undefined,
    expiresAt: alarm.expires_at || undefined,
    alsoAlertedNames: alarm.also_alerted_names,
    isOwnOrder: alarm.is_own_order,
    idempotencyKey: alarm.idempotency_key || undefined,
    seenBy: alarm.seen_by || undefined,
    seenAt: alarm.seen_at || undefined,
    snoozeUntil: alarm.snooze_until || undefined,
    decisionReason: alarm.decision_reason || undefined,
    jobStateAtTrigger: alarm.job_state_at_trigger || undefined,
    isTest: Boolean(alarm.is_test),
    createdAt: alarm.created_at
  };
}

function resolveSessionUser(req: Request): { userId?: string; role?: string } {
  if (req.user) return { userId: req.user.id, role: req.user.role };
  const token = req.cookies?.coastal_session;
  if (!token) return {};
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const session = db.findSessionByTokenHash(tokenHash);
  if (!session) return {};
  const nowIso = new Date().toISOString();
  const isAndroidApp = session.user_agent?.includes("CoastalViewStaffApp") || false;
  if (
    (session.expires_at && session.expires_at < nowIso) ||
    (session.absolute_expires_at && session.absolute_expires_at < nowIso) ||
    (!isAndroidApp && session.idle_expires_at && session.idle_expires_at < nowIso)
  ) {
    return {};
  }
  const user = db.findUserById(session.user_id);
  if (!user || !user.is_active) return {};
  const role = db.findRoleById(user.role_id);
  if (!role || user.must_change_password || needs2faEnrollment(user, role.name as any)) {
    return {};
  }
  return { userId: user.id, role: role.name };
}

// 1. Real-time Server-Sent Events (SSE) Stream
alarmsRouter.get("/stream", (req: Request, res: Response) => {
  const resolved = resolveSessionUser(req);
  const clientId = "sse_" + Math.random().toString(36).substring(2, 9);
  const client: SSEClient = {
    id: clientId,
    res,
    userId: resolved.userId,
    role: resolved.role
  };

  if (!addSseClient(client)) {
    res.setHeader("Retry-After", "5");
    return res.status(503).json({ error: "Too many active live streams; please retry shortly." });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  // Send initial handshake
  res.write(
    `data: ${JSON.stringify({
      type: "connected",
      clientId,
      userId: resolved.userId || null,
      timestamp: new Date().toISOString()
    })}\n\n`
  );

  // Replay missed events if client reconnected with Last-Event-ID
  const lastEventId = typeof req.headers["last-event-id"] === "string"
    ? req.headers["last-event-id"]
    : typeof req.query.lastEventId === "string"
    ? req.query.lastEventId
    : undefined;
  replayEventsSince(lastEventId, client);

  // Keepalive ping every 20s so reverse proxies & mobile networks keep SSE healthy
  const keepalive = setInterval(() => {
    try {
      res.write(`: keepalive ${Date.now()}\n\n`);
    } catch {
      clearInterval(keepalive);
      removeSseClient(client);
    }
  }, 20_000);
  if (keepalive.unref) keepalive.unref();

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    clearInterval(keepalive);
    removeSseClient(client);
  };

  req.on("close", cleanup);
  res.on("close", cleanup);
  req.on("error", cleanup);
  res.on("error", cleanup);
});

// 2. Active Alarms List — Server-Enforced Single Decision Function + Burst Control
alarmsRouter.get("/active", requireAuth, requirePermission(PermissionCode.ALARM_VIEW), (req: Request, res: Response) => {
  const allAlarms = db.getAlarms();
  const user = req.user!;
  const userRole = user.role || "";
  const nowMs = Date.now();

  if (userRole === "owner") {
    return res.json({ alarms: [], count: 0, offDuty: false });
  }

  // Check on-duty / availability status
  if (["waiter", "cook", "housekeeping"].includes(userRole)) {
    const st = db.data.staffStatuses?.find(s => s.user_id === user.id);
    const shift = db.getStaffShift(user.id);
    const onDuty = st ? st.on_duty : (shift ? shift.on_duty : true);
    if (!onDuty) {
      return res.json({ alarms: [], count: 0, offDuty: true });
    }
  }

  // Run escalation check for ready_for_pickup alarms
  for (const a of allAlarms) {
    if (a.status === "active" && a.alarm_type === "ready_for_pickup" && !a.offer_id) {
      const elapsedSeconds = (nowMs - new Date(a.created_at).getTime()) / 1000;
      const placingWaiterShift = a.placed_by ? db.getStaffShift(a.placed_by) : null;
      const isPlacingWaiterOffDuty = placingWaiterShift ? !placingWaiterShift.on_duty : false;

      if (elapsedSeconds >= 180) {
        if (a.escalation_level < 3) {
          a.escalation_level = 3;
          a.urgency = "critical";
          if (!a.target_roles.includes("manager")) a.target_roles.push("manager");
        }
      } else if (elapsedSeconds >= 60 || isPlacingWaiterOffDuty) {
        if (a.escalation_level < 2) {
          a.escalation_level = 2;
          a.placed_by = null;
          if (!a.target_roles.includes("waiter")) a.target_roles.push("waiter");
        }
      }
    }
  }

  const { visibleAlarms } = applyBurstAndDecisionFilter(allAlarms, user.id, db, nowMs);

  res.json({
    alarms: visibleAlarms.map(a => ({
      ...mapAlarmToDTO(a),
      deliveryMode: a.deliveryMode,
      burstCount: a.burstCount
    })),
    count: visibleAlarms.length,
    offDuty: false
  });
});

// 2b. Device-time verification before starting loud ring on Android
alarmsRouter.get("/:id/verify", requireSessionOrDeviceAuth, (req: Request, res: Response) => {
  const alarmId = String(req.params.id);
  const alarm = db.findAlarmById(alarmId);
  if (!alarm) {
    return res.json({ allowRing: false, reason: "alarm_not_found", deliveryMode: "silent" });
  }
  const nowMs = Date.now();
  const decision = shouldRingAlarmForUser(alarm, req.user!.id, db, nowMs, {
    checkCooldown: true,
    isDevicePlayback: true
  });
  if (decision.allow && (decision.deliveryMode === "ring_critical" || decision.deliveryMode === "ring_urgent")) {
    recordRingStartForUser(req.user!.id, nowMs);
  }
  res.json({
    allowRing: decision.allow,
    reason: decision.reason,
    deliveryMode: decision.deliveryMode,
    jobState: decision.jobState,
    alarm: decision.allow ? mapAlarmToDTO(alarm) : undefined
  });
});

// 2c. Alarm Log Screen Data (Owner & Manager only)
alarmsRouter.get("/log", requireAuth, requireRole(["owner", "manager"]), (_req: Request, res: Response) => {
  const log = buildAlarmLog(db, Date.now());
  res.json({ success: true, ...log });
});

// 2d. Mark Alarm Seen (Silences ring temporarily, keeps job open & re-reminds after 60s)
alarmsRouter.post("/:id/seen", requireSessionOrDeviceAuth, (req: Request, res: Response) => {
  const alarmId = String(req.params.id);
  const userId = req.user!.id;
  const alarm = db.findAlarmById(alarmId);
  if (!alarm) {
    return res.status(404).json({ error: "Alarm not found" });
  }

  const settings = getRoutingSettings(db);
  const reminderSec = settings.alarmRules?.seenReminderSec ?? 60;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const snoozeUntil = new Date(nowMs + reminderSec * 1000).toISOString();

  if (!alarm.seen_by) alarm.seen_by = [];
  if (!alarm.seen_by.includes(userId)) alarm.seen_by.push(userId);
  alarm.seen_at = nowIso;
  alarm.snooze_until = snoozeUntil;
  if (!alarm.snooze_until_by_user) alarm.snooze_until_by_user = {};
  alarm.snooze_until_by_user[userId] = snoozeUntil;
  (alarm as any).seen_reminded = false;
  alarm.updated_at = nowIso;

  db.data.alarmEvents.push({
    id: "aev_" + crypto.randomUUID(),
    alarm_id: alarm.id,
    event_type: "seen",
    actor_id: userId,
    payload: { snoozeUntil, reminderSec },
    created_at: nowIso
  });
  db.save();

  logAudit({
    userId,
    action: "alarm:seen",
    entityType: "alarm",
    entityId: alarm.id,
    afterState: { snoozeUntil, reminderSec },
    ipAddress: req.ip
  });

  const dto = mapAlarmToDTO(alarm);
  broadcastAlarmEvent({
    type: "alarm_seen",
    alarm: dto,
    targetUserIds: [userId],
    message: `Alarm snoozed for ${reminderSec}s by ${req.user!.fullName}`
  });
  sendCancelAlarmPush(alarm.id, `Seen by ${req.user!.fullName}`, [userId]).catch(() => {});

  res.json({ success: true, alarm: dto, snoozeUntil, reminderSec });
});

// 3. Trigger / Create Alarm
alarmsRouter.post("/", requireAuth, requirePermission(PermissionCode.ALARM_CREATE), (req: Request, res: Response) => {
  const payload: CreateAlarmPayload = req.body;

  if (!payload.title || !payload.category) {
    return res.status(400).json({ error: "Alarm title and category are required." });
  }
  if (payload.isTest) {
    return res.status(400).json({ error: "Test alarms are strictly local to the phone and must not be stored on the server." });
  }

  const alarm = db.createAlarm({
    ...payload,
    triggeredBy: payload.triggeredBy || req.user?.id,
    decisionReason: payload.decisionReason || "manual_or_api_alarm"
  });
  const dto = mapAlarmToDTO(alarm);

  logAudit({
    userId: req.user?.id,
    action: "alarm:triggered",
    entityType: "alarm",
    entityId: alarm.id,
    afterState: dto,
    ipAddress: req.ip
  });

  // Server-enforced recipient filter before broadcasting or pushing
  const nowMs = Date.now();
  const eligibleUsers = db.getUsers()
    .filter(u => u.is_active !== false)
    .filter(u => shouldRingAlarmForUser(alarm, u.id, db, nowMs, { isDevicePlayback: false }).allow)
    .map(u => u.id);

  if (eligibleUsers.length > 0) {
    broadcastAlarmEvent({
      type: "alarm_created",
      alarm: dto,
      targetUserIds: eligibleUsers,
      message: `New alarm: ${alarm.title}`
    });

    sendAlarmPushToUsers(eligibleUsers, {
      id: alarm.id,
      category: alarm.category,
      roomNumber: alarm.room_number || undefined,
      guestName: alarm.placed_by || undefined,
      summary: alarm.items_summary || alarm.title || alarm.description,
      payment: "Pending",
      verification: "verified",
      ttl: 120,
      collapseKey: `alarm_${alarm.id}`
    }).catch(() => {});
  }

  res.status(201).json({ success: true, alarm: dto });
});

// 3b. Direct Staff Call Alarm (Owner / Manager taps Call on any team member card)
alarmsRouter.post("/call-staff", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const { targetUserId, message } = req.body || {};
  if (!targetUserId) {
    return res.status(400).json({ error: "targetUserId is required." });
  }

  const targetUser = db.findUserById(String(targetUserId));
  if (!targetUser || targetUser.is_active === false) {
    return res.status(404).json({ error: "Target staff member not found or inactive." });
  }

  const targetRoleObj = db.findRoleById(targetUser.role_id);
  const targetRole = (targetRoleObj?.name || "reception") as any;
  if (targetRole === "owner") {
    return res.status(400).json({ error: "Owner does not receive call alerts." });
  }
  const callerName = req.user!.fullName || "Manager";
  const noteText =
    (message && String(message).trim()) ||
    `${callerName} is calling ${targetUser.full_name}. Please check in immediately.`;

  const alarm = db.createAlarm({
    title: `📞 Call: ${targetUser.full_name}`,
    description: noteText,
    category: "guest_request",
    alarmType: "staff_call",
    urgency: "high",
    targetRoles: [targetRole],
    offeredToUserId: targetUser.id,
    triggeredBy: req.user!.id,
    placedBy: callerName,
    itemsSummary: `Direct call from ${callerName}`,
    oneTime: true,
    decisionReason: "direct_staff_call"
  } as any);

  const dto = mapAlarmToDTO(alarm);

  logAudit({
    userId: req.user!.id,
    action: "alarm:direct_staff_call",
    entityType: "alarm",
    entityId: alarm.id,
    afterState: { targetUserId: targetUser.id, targetName: targetUser.full_name, noteText },
    ipAddress: req.ip
  });

  broadcastAlarmEvent({
    type: "alarm_created",
    alarm: dto,
    targetUserIds: [targetUser.id],
    message: `📞 ${callerName} is calling ${targetUser.full_name}`
  });

  sendAlarmPushToUsers([targetUser.id], {
    id: alarm.id,
    category: alarm.category,
    guestName: callerName,
    summary: noteText,
    payment: "Direct Call",
    verification: "verified",
    ttl: 120,
    collapseKey: `call_${alarm.id}`
  }).catch(() => {});

  return res.status(201).json({
    success: true,
    alarm: dto,
    calledName: targetUser.full_name
  });
});

// 4. Atomic Claim Endpoint
alarmsRouter.post("/:id/claim", requireSessionOrDeviceAuth, requirePermission(PermissionCode.ALARM_CLAIM), async (req: Request, res: Response) => {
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

  const claimedAlarm = result.alarm;

  // If this was a kitchen alarm without an offer_id (e.g. fallback/escalated alarm), also accept the KOT & sync routing
  if (claimedAlarm.alarm_type === "order_for_kitchen" || claimedAlarm.kot_id) {
    const kot =
      (claimedAlarm.kot_id ? db.findKotById(claimedAlarm.kot_id) : undefined) ||
      (claimedAlarm.order_id
        ? db.getKots().find(k => k.order_id === claimedAlarm.order_id && k.status === "new")
        : undefined);
    if (kot && kot.status === "new") {
      db.acceptKot(kot.id, userId, userName);
    }
    const nowIso = new Date().toISOString();
    const linkedJob = db.data.workQueue?.find(
      j =>
        j.job_type === "kitchen_ticket" &&
        ["queued", "offered"].includes(j.status) &&
        ((kot && (j.subject_id === kot.id || j.metadata?.kotId === kot.id)) ||
          (claimedAlarm.order_id && j.subject_id === claimedAlarm.order_id))
    );
    if (linkedJob) {
      linkedJob.status = "assigned";
      linkedJob.updated_at = nowIso;
      for (const o of db.data.jobOffers || []) {
        if (o.job_id === linkedJob.id && o.status === "offered") {
          o.status = o.user_id === userId ? "accepted" : "cancelled";
          o.responded_at = nowIso;
          if (o.user_id !== userId) {
            o.cancel_reason = "taken_by_other";
            o.taken_by_user_id = userId;
            o.taken_by_name = userName;
            o.taken_at = nowIso;
          }
        }
      }
      db.data.jobAssignments = db.data.jobAssignments || [];
      if (!db.data.jobAssignments.some(a => a.job_id === linkedJob.id && a.status === "active")) {
        db.data.jobAssignments.push({
          id: "asgn_" + Date.now() + "_" + Math.random().toString(36).slice(2, 7),
          job_id: linkedJob.id,
          job_type: "kitchen_ticket",
          subject_type: "kot",
          subject_id: kot?.id || linkedJob.subject_id,
          user_id: userId,
          weight: linkedJob.weight || 1,
          status: "active",
          accepted_at: nowIso,
          finished_at: null,
          title: linkedJob.metadata?.title || claimedAlarm.title,
          room_number: claimedAlarm.room_number || null,
          table_number: null
        });
      }
    }
    broadcastAlarmEvent({
      type: "kitchen_updated",
      alarm: mapAlarmToDTO(claimedAlarm),
      message: `Accepted by Chef ${userName}`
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

  sendCancelAlarmPush(alarmId, userName);

  res.json({
    success: true,
    alarm: dto,
    message: `Alarm successfully claimed by ${userName}.`
  });
});

// 5. Resolve Alarm (Mark Completed)
alarmsRouter.post("/:id/resolve", requireSessionOrDeviceAuth, requirePermission(PermissionCode.ALARM_RESOLVE), (req: Request, res: Response) => {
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
      sendCancelAlarmPush(a.id);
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
alarmsRouter.post("/check-escalations", requireAuth, (_req: Request, res: Response) => {
  const nowMs = Date.now();
  const escalated = db.escalateAlarms();

  for (const alarm of escalated) {
    const dto = mapAlarmToDTO(alarm);
    const eligibleUsers = db.getUsers()
      .filter(u => u.is_active !== false)
      .filter(u => shouldRingAlarmForUser(alarm, u.id, db, nowMs, { isDevicePlayback: false }).allow)
      .map(u => u.id);

    if (eligibleUsers.length > 0) {
      broadcastAlarmEvent({
        type: "alarm_escalated",
        alarm: dto,
        targetUserIds: eligibleUsers,
        message: `Tier ${dto.escalationLevel} Escalation: ${dto.title}`
      });
      sendAlarmPushToUsers(eligibleUsers, {
        id: alarm.id,
        category: alarm.category,
        roomNumber: alarm.room_number || undefined,
        guestName: alarm.placed_by || undefined,
        summary: `Tier ${dto.escalationLevel} Escalation: ${alarm.items_summary || alarm.title}`,
        payment: "Escalated",
        verification: "verified",
        ttl: 120,
        collapseKey: `alarm_${alarm.id}_esc_${dto.escalationLevel}`
      }).catch(() => {});
    }
  }

  res.json({
    success: true,
    escalatedCount: escalated.length,
    escalated: escalated.map(mapAlarmToDTO)
  });
});

// Background timer to check escalations every 15 seconds (server-filtered!)
const escalationInterval = setInterval(() => {
  try {
    const escalated = db.escalateAlarms();
    const nowMs = Date.now();
    for (const alarm of escalated) {
      const dto = mapAlarmToDTO(alarm);
      const eligibleUsers = db.getUsers()
        .filter(u => u.is_active !== false)
        .filter(u => shouldRingAlarmForUser(alarm, u.id, db, nowMs, { isDevicePlayback: false }).allow)
        .map(u => u.id);

      if (eligibleUsers.length > 0) {
        broadcastAlarmEvent({
          type: "alarm_escalated",
          alarm: dto,
          targetUserIds: eligibleUsers,
          message: `Tier ${dto.escalationLevel} Escalation: ${dto.title}`
        });
        sendAlarmPushToUsers(eligibleUsers, {
          id: alarm.id,
          category: alarm.category,
          roomNumber: alarm.room_number || undefined,
          guestName: alarm.placed_by || undefined,
          summary: `Tier ${dto.escalationLevel} Escalation: ${alarm.items_summary || alarm.title}`,
          payment: "Escalated",
          verification: "verified",
          ttl: 120,
          collapseKey: `alarm_${alarm.id}_esc_${dto.escalationLevel}`
        }).catch(() => {});
      }
    }
  } catch {
    // silent catch for background timer
  }
}, 15000);
if (escalationInterval.unref) escalationInterval.unref();
