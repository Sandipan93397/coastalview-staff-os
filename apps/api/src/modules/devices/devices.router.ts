import { Router, Request, Response } from "express";
import crypto from "crypto";
import { db } from "../../db/client.js";
import {
  registerDevice,
  unregisterDevice,
  getAllDevices,
  recordHeartbeat,
  sendTestPush,
  initFirebaseAdmin,
  findDeviceByIdOrKey,
  verifyDeviceCredential,
  updateDeviceApproval
} from "./devices.service.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { getOrInitStaffStatus } from "../routing/routing.service.js";
import { isPostgresStoreEnabled, refreshAuthFromPostgres } from "../../db/pg-store.js";

export const devicesRouter = Router();

// Initialize Firebase Admin on startup
initFirebaseAdmin();

// POST /api/v1/devices/push (and /api/devices) - Register FCM token for logged-in user
devicesRouter.post(["/push", "/"], async (req: Request, res: Response) => {
  const { platform, fcmToken, appVersion, appVersionCode, deviceName } = req.body;

  if (!fcmToken) {
    return res.status(400).json({ error: "fcmToken is required" });
  }

  // Authenticate via session cookie OR verified registered device credential
  let userId = req.user?.id || req.body.userId || "anonymous-staff";
  let role = req.user?.role || req.body.role || "staff";

  const rawDeviceKey =
    (typeof req.body.deviceId === "string" && req.body.deviceId.trim()) ||
    (typeof req.headers["x-device-id"] === "string" && req.headers["x-device-id"].trim()) ||
    undefined;
  const rawDeviceCred =
    (typeof req.headers["x-device-credential"] === "string" && req.headers["x-device-credential"].trim()) ||
    (typeof req.body.deviceCredential === "string" && req.body.deviceCredential.trim()) ||
    "";

  let authedFromSession = false;
  const sessionToken = req.cookies?.coastal_session;
  if (sessionToken) {
    const tokenHash = crypto.createHash("sha256").update(sessionToken).digest("hex");
    let session = db.findSessionByTokenHash(tokenHash);
    if (!session && isPostgresStoreEnabled()) {
      await refreshAuthFromPostgres(db);
      session = db.findSessionByTokenHash(tokenHash);
    }
    if (session && !session.is_revoked) {
      const user = db.findUserById(session.user_id);
      const userRole = user ? db.findRoleById(user.role_id) : null;
      if (user && user.is_active !== false && userRole) {
        userId = user.id;
        role = userRole.name;
        authedFromSession = true;
      }
    }
  }

  if (!authedFromSession && rawDeviceKey && rawDeviceCred) {
    const credDev = verifyDeviceCredential(rawDeviceKey, rawDeviceCred);
    if (credDev && credDev.userId && credDev.userId !== "anonymous-staff") {
      const user = db.findUserById(credDev.userId);
      const userRole = user ? db.findRoleById(user.role_id) : null;
      if (user && user.is_active !== false && userRole) {
        userId = user.id;
        role = userRole.name;
      }
    }
  }

  try {
    const deviceKey = rawDeviceKey
      ? rawDeviceKey.startsWith("dev:") || rawDeviceKey.startsWith("ua:")
        ? rawDeviceKey
        : `dev:${rawDeviceKey}`
      : undefined;
    const result = await registerDevice({
      userId,
      role,
      platform: platform || "android",
      fcmToken,
      appVersion,
      appVersionCode,
      deviceName,
      deviceKey,
      confirmTakeover: req.body?.confirmTakeover === true
    });

    return res.status(201).json({
      success: true,
      deviceId: result.deviceId,
      deviceCredential: result.deviceCredential
    });
  } catch (err: any) {
    if (err?.statusCode === 409) {
      return res.status(409).json({ error: err.message, code: err.code || "DEVICE_OWNED_BY_OTHER" });
    }
    if (err?.statusCode === 403) {
      return res.status(403).json({ error: err.message, code: "DEVICE_LIMIT_REACHED" });
    }
    console.error("[Devices] Failed to register device:", err);
    return res.status(500).json({ error: "Failed to register push device" });
  }
});

// POST /api/v1/devices/push/test (and /api/devices/test-push) - Trigger a test push notification
devicesRouter.post(["/push/test", "/test-push"], async (req: Request, res: Response) => {
  const { deviceId, fcmToken } = req.body;
  const result = await sendTestPush({ deviceId, fcmToken });

  if (!result.success) {
    return res.status(500).json(result);
  }

  return res.status(200).json(result);
});

// POST /api/v1/devices/push/heartbeat (and /api/devices/heartbeat) - Record device heartbeat
devicesRouter.post(["/push/heartbeat", "/heartbeat"], (req: Request, res: Response) => {
  const { deviceId, fcmToken, batteryLevel, isCharging, alarmVolume, readinessOk, readinessIssues } = req.body;
  const result = recordHeartbeat({
    deviceId,
    fcmToken,
    batteryLevel,
    isCharging,
    alarmVolume
  });

  // Sync heartbeat & Android readiness into staff_status
  const dev =
    (deviceId ? findDeviceByIdOrKey(String(deviceId)) : undefined) ||
    (fcmToken ? getAllDevices().find(d => d.fcmToken === fcmToken) : undefined);
  if (dev && dev.userId && dev.userId !== "anonymous-staff") {
    const st = getOrInitStaffStatus(dev.userId, db);
    st.last_heartbeat_at = new Date().toISOString();
    const issues: string[] = Array.isArray(readinessIssues) ? [...readinessIssues] : [];
    if (typeof alarmVolume === "number" && alarmVolume === 0 && !issues.includes("alarm_volume_zero")) {
      issues.push("alarm_volume_zero");
    }
    st.readiness_issues = issues;
    st.android_ready = readinessOk === false ? false : issues.length === 0;
    st.updated_at = st.last_heartbeat_at;
    db.save();
  }

  return res.status(200).json(result);
});

// GET /api/v1/devices/push - List registered devices
devicesRouter.get(["/push", "/"], requireAuth, requireRole(["owner", "manager"]), (_req: Request, res: Response) => {
  const users = db.getUsers();
  const userMap = new Map(users.map(u => [u.id, u.full_name]));

  const devices = getAllDevices().map(d => ({
    id: d.id,
    userId: d.userId,
    userName: userMap.get(d.userId) || d.userId,
    role: d.role,
    platform: d.platform,
    deviceName: d.deviceName,
    appVersion: d.appVersion,
    status: d.status,
    approved: (d as any).approved !== false,
    batteryLevel: d.batteryLevel,
    isCharging: d.isCharging,
    alarmVolume: d.alarmVolume,
    createdAt: d.createdAt,
    lastHeartbeatAt: d.lastHeartbeatAt
  }));

  return res.status(200).json({ devices });
});

// PATCH /api/v1/devices/:id/approve - Approve or revoke device trust (Owner / Manager)
devicesRouter.patch("/:id/approve", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const id = String(req.params.id);
  const approved = req.body?.approved !== undefined ? Boolean(req.body.approved) : true;
  const device = updateDeviceApproval(id, approved);
  if (!device) {
    return res.status(404).json({ error: "Device not found" });
  }

  logAudit({
    userId: req.user?.id,
    action: approved ? "device:approved" : "device:revoked",
    entityType: "device",
    entityId: id,
    afterState: { approved, deviceName: device.deviceName },
    ipAddress: req.ip
  });

  return res.json({ success: true, device });
});

// DELETE /api/v1/devices/push/:id - Unregister device
devicesRouter.delete(["/push/:id", "/:id"], requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const rawId = req.params.id;
  const id = Array.isArray(rawId) ? rawId[0] : rawId;
  const success = unregisterDevice(id);

  if (!success) {
    return res.status(404).json({ error: "Device not found" });
  }

  logAudit({
    userId: req.user?.id,
    action: "device:unbound",
    entityType: "device",
    entityId: id,
    ipAddress: req.ip
  });

  return res.status(204).send();
});
