import { Router, Request, Response } from "express";
import { config } from "../../config/env.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { db } from "../../db/client.js";
import { getOrInitStaffStatus, recomputeStaffLoad } from "../routing/routing.service.js";
import { getAllDevices } from "../devices/devices.service.js";
import { shouldRingAlarmForUser, findExistingAlarmByIdempotencyKey } from "../alarms/alarm-rules.service.js";
import { getRoutingSettings } from "../routing/routing.settings.js";

export const jobDiagnosticsRouter = Router();

jobDiagnosticsRouter.use((_req: Request, res: Response, next) => {
  const enabled = config.NODE_ENV !== "production" || process.env.ENABLE_DEV_DIAGNOSTICS === "true";
  if (!enabled) {
    return res.status(404).json({ error: "Not available in production" });
  }
  next();
});

// GET /api/v1/dev/job-diagnostics?roomNumber=101
jobDiagnosticsRouter.get(
  "/job-diagnostics",
  requireAuth,
  requireRole(["owner", "manager"]),
  (req: Request, res: Response) => {
    const roomNumber = typeof req.query.roomNumber === "string" ? req.query.roomNumber.trim() : "";
    const nowMs = Date.now();
    const settings = getRoutingSettings(db);
    const room = roomNumber ? db.findRoomByNumber(roomNumber) : undefined;

    const historyForRoom = room
      ? (db.data.roomStatusHistory || []).filter(h => h.room_id === room.id).slice(-10)
      : [];
    const tasksForRoom = roomNumber
      ? db.getHousekeepingTasks().filter((t: any) => t.room_number === roomNumber)
      : db.getHousekeepingTasks().slice(-20);

    const taskIds = new Set(tasksForRoom.map((t: any) => t.id));
    const jobsForRoom = (db.data.workQueue || []).filter(
      (j: any) => taskIds.has(j.subject_id) || (roomNumber && j.metadata?.roomNumber === roomNumber)
    );
    const jobIds = new Set(jobsForRoom.map((j: any) => j.id));
    const offersForRoom = (db.data.jobOffers || []).filter((o: any) => jobIds.has(o.job_id));
    const alarmsForRoom = db.getAlarms().filter(
      a => (roomNumber && a.room_number === roomNumber) || (a.housekeeping_task_id && taskIds.has(a.housekeeping_task_id))
    );
    const alarmIds = new Set(alarmsForRoom.map(a => a.id));
    const deliveriesForRoom = (db.data.alarmDeliveries || []).filter(d => alarmIds.has(d.alarm_id));

    // Evaluate every housekeeper's routing eligibility
    const hkUsers = db.getUsers().filter(u => {
      const role = db.findRoleById(u.role_id)?.name;
      return role === "housekeeping" && u.is_active !== false;
    });

    const routingEligibility = hkUsers.map(u => {
      const st = getOrInitStaffStatus(u.id, db);
      const load = recomputeStaffLoad(u.id, db);
      const devices = getAllDevices().filter(d => d.userId === u.id && d.approved !== false);
      const skipReasons: string[] = [];
      if (!st.on_duty) skipReasons.push("off_duty");
      if (st.status !== "AVAILABLE") skipReasons.push(`status_${st.status.toLowerCase()}`);
      if (st.android_ready === false) skipReasons.push("android_not_ready");
      if (st.last_heartbeat_at) {
        const ageMin = (nowMs - new Date(st.last_heartbeat_at).getTime()) / 60000;
        if (ageMin > settings.heartbeatStaleMinutes) skipReasons.push("unreachable_stale_heartbeat");
      }
      if (load.active_job_count >= load.capacity) skipReasons.push("at_capacity");

      return {
        userId: u.id,
        fullName: u.full_name,
        eligible: skipReasons.length === 0,
        skipReasons,
        onDuty: st.on_duty,
        status: st.status,
        activeJobs: load.active_job_count,
        maxJobs: load.capacity,
        deviceCount: devices.length
      };
    });

    // Alarm rule checks for each alarm
    const alarmRuleChecks = alarmsForRoom.map(a => {
      const recipients = a.offered_to_user_id
        ? [a.offered_to_user_id]
        : hkUsers.map(u => u.id);
      const decisions = recipients.map(uid => ({
        userId: uid,
        ...shouldRingAlarmForUser(a, uid, db, nowMs, { isDevicePlayback: false })
      }));
      return {
        alarmId: a.id,
        title: a.title,
        category: a.category,
        targetRoles: a.target_roles,
        idempotencyKey: a.idempotency_key || null,
        idempotencyDuplicateFound: Boolean(a.idempotency_key && findExistingAlarmByIdempotencyKey(a.idempotency_key, db)),
        decisions
      };
    });

    // Multi-staff concurrency snapshot across roles
    const allStaffUsers = db.getUsers().filter(u => u.is_active !== false);
    const activeSessionsByRole: Record<string, { usersOnline: number; sessionCount: number; deviceCount: number }> = {};
    const nowIso = new Date(nowMs).toISOString();
    for (const u of allStaffUsers) {
      const role = db.findRoleById(u.role_id)?.name || "staff";
      if (!activeSessionsByRole[role]) {
        activeSessionsByRole[role] = { usersOnline: 0, sessionCount: 0, deviceCount: 0 };
      }
      const sessions = db.getActiveUserSessions(u.id, nowIso);
      const devs = getAllDevices().filter(d => d.userId === u.id && d.approved !== false);
      if (sessions.length > 0) activeSessionsByRole[role].usersOnline += 1;
      activeSessionsByRole[role].sessionCount += sessions.length;
      activeSessionsByRole[role].deviceCount += devs.length;
    }

    res.json({
      success: true,
      room: room ? { id: room.id, roomNumber: room.room_number, status: room.status } : null,
      roomStatusHistory: historyForRoom,
      tasks: tasksForRoom,
      jobs: jobsForRoom,
      offers: offersForRoom,
      alarms: alarmsForRoom,
      deliveries: deliveriesForRoom,
      routingEligibility,
      alarmRuleChecks,
      multiStaffSnapshot: activeSessionsByRole
    });
  }
);
