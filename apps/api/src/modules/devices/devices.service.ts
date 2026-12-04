import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getMessaging, Message } from "firebase-admin/messaging";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { db } from "../../db/client.js";

export interface RegisteredDevice {
  id: string;
  userId: string;
  role: string;
  platform: "android" | "ios" | "web";
  fcmToken: string;
  appVersion: string;
  appVersionCode: number;
  deviceName: string;
  deviceCredential: string;
  deviceKey?: string;
  approved?: boolean;
  status?: string;
  createdAt: string;
  lastHeartbeatAt: string;
  batteryLevel?: number;
  isCharging?: boolean;
  alarmVolume?: number;
}

export const MAX_DEVICES_PER_USER = 3;

let firebaseInitialized = false;

function getStore(): RegisteredDevice[] {
  return db.getStaffPushDevices() as RegisteredDevice[];
}

function saveStore(list: RegisteredDevice[]) {
  db.setStaffPushDevices(list);
}

export function getActiveDeviceKeysForUser(userId: string): Set<string> {
  const keys = new Set<string>();
  const nowIso = new Date().toISOString();
  for (const s of db.getActiveUserSessions(userId, nowIso)) {
    const key = s.device_key || s.device_id || (s.user_agent ? `ua:${s.user_agent}` : s.id);
    keys.add(String(key));
  }
  for (const d of getStore()) {
    if (d.userId === userId && d.approved !== false && d.status !== "revoked") {
      keys.add(String(d.deviceKey || `push:${d.id}`));
    }
  }
  return keys;
}

export function initFirebaseAdmin(): boolean {
  if (firebaseInitialized) return true;

  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON && process.env.FIREBASE_SERVICE_ACCOUNT_JSON.trim() !== "") {
    try {
      const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON.trim();
      const decoded = rawJson.startsWith("{") ? rawJson : Buffer.from(rawJson, "base64").toString("utf8");
      const serviceAccount = JSON.parse(decoded);
      if (!getApps().length) {
        initializeApp({ credential: cert(serviceAccount) });
      }
      firebaseInitialized = true;
      console.log("[Push] Firebase Admin successfully initialized using FIREBASE_SERVICE_ACCOUNT_JSON.");
      return true;
    } catch (err) {
      console.error("[Push] Error initializing Firebase Admin from FIREBASE_SERVICE_ACCOUNT_JSON:", err);
    }
  }

  const keyCandidates = [
    path.resolve(process.cwd(), "secrets/firebase-service-account.json"),
    path.resolve(process.cwd(), "../../secrets/firebase-service-account.json"),
    path.resolve(process.cwd(), "../secrets/firebase-service-account.json"),
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH ? path.resolve(process.env.FIREBASE_SERVICE_ACCOUNT_PATH) : ""
  ].filter(Boolean);

  for (const candidate of keyCandidates) {
    if (fs.existsSync(candidate)) {
      try {
        const fileContent = fs.readFileSync(candidate, "utf8");
        const serviceAccount = JSON.parse(fileContent);
        if (!getApps().length) {
          initializeApp({
            credential: cert(serviceAccount)
          });
        }
        firebaseInitialized = true;
        console.log(`[Push] Firebase Admin successfully initialized using: ${candidate}`);
        return true;
      } catch (err) {
        console.error(`[Push] Error initializing Firebase Admin from ${candidate}:`, err);
      }
    }
  }

  console.warn("[Push] Firebase service account key not found. Push notifications will be stubbed.");
  return false;
}

export async function registerDevice(params: {
  userId: string;
  role: string;
  platform: "android" | "ios" | "web";
  fcmToken: string;
  appVersion?: string;
  appVersionCode?: number;
  deviceName?: string;
  deviceKey?: string;
  confirmTakeover?: boolean;
}): Promise<{ deviceId: string; deviceCredential: string }> {
  const list = getStore();
  const now = new Date().toISOString();
  const deviceCredential = crypto.randomBytes(32).toString("hex");

  const existing = list.find(
    d => d.fcmToken === params.fcmToken || (params.deviceKey && d.deviceKey === params.deviceKey)
  );
  if (existing) {
    if (existing.userId !== params.userId) {
      if (!params.confirmTakeover) {
        const err: any = new Error("This device is currently registered to another staff member. Confirm to sign them out of this device.");
        err.statusCode = 409;
        err.code = "DEVICE_OWNED_BY_OTHER";
        throw err;
      }
      const targetActive = list.filter(d => d.userId === params.userId && d.approved !== false && d.status !== "revoked");
      if (targetActive.length >= MAX_DEVICES_PER_USER) {
        const err: any = new Error(`Device limit reached: each person may use at most ${MAX_DEVICES_PER_USER} devices.`);
        err.statusCode = 403;
        throw err;
      }
      // Sign the previous user out of THIS device only (leave their other devices intact)
      const oldUserId = existing.userId;
      const keyToRevoke = params.deviceKey || existing.deviceKey || existing.id;
      db.revokeUserSessionsForDevice(oldUserId, keyToRevoke);
    }
    existing.userId = params.userId;
    existing.role = params.role;
    existing.fcmToken = params.fcmToken;
    existing.appVersion = params.appVersion || existing.appVersion;
    existing.appVersionCode = params.appVersionCode || existing.appVersionCode;
    existing.deviceName = params.deviceName || existing.deviceName;
    if (params.deviceKey) existing.deviceKey = params.deviceKey;
    existing.deviceCredential = deviceCredential;
    existing.lastHeartbeatAt = now;
    existing.approved = true;
    existing.status = "active";
    saveStore(list);
    return { deviceId: existing.id, deviceCredential };
  }

  // Enforce max 3 active devices per user account
  const userDevices = list.filter(d => d.userId === params.userId && d.approved !== false && d.status !== "revoked");
  if (userDevices.length >= MAX_DEVICES_PER_USER) {
    const err: any = new Error(`Device limit reached: each person may use at most ${MAX_DEVICES_PER_USER} devices.`);
    err.statusCode = 403;
    throw err;
  }

  const deviceId = crypto.randomUUID();
  const newDevice: RegisteredDevice = {
    id: deviceId,
    userId: params.userId,
    role: params.role,
    platform: params.platform,
    fcmToken: params.fcmToken,
    appVersion: params.appVersion || "1.0.0",
    appVersionCode: params.appVersionCode || 1,
    deviceName: params.deviceName || "Android Phone",
    deviceCredential,
    deviceKey: params.deviceKey,
    approved: true,
    createdAt: now,
    lastHeartbeatAt: now
  };

  list.push(newDevice);
  saveStore(list);
  console.log(`[Push] Registered device ${deviceId} for user ${params.userId} (${params.role})`);
  return { deviceId, deviceCredential };
}

export function unregisterDevice(deviceId: string, userId?: string): boolean {
  const list = getStore();
  const idx = list.findIndex(d => d.id === deviceId);
  if (idx < 0) return false;
  if (userId && list[idx].userId !== userId) return false;
  list.splice(idx, 1);
  saveStore(list);
  return true;
}

export function revokePushDevicesForUser(userId: string): number {
  const list = getStore();
  const before = list.length;
  const remaining = list.filter(d => d.userId !== userId);
  if (remaining.length !== before) {
    saveStore(remaining);
  }
  return before - remaining.length;
}

export function recordHeartbeat(params: {
  deviceId?: string;
  fcmToken?: string;
  batteryLevel?: number;
  isCharging?: boolean;
  alarmVolume?: number;
}): { success: boolean; status: "online" | "idle" | "offline"; deviceId?: string } {
  const list = getStore();
  let device: RegisteredDevice | undefined;

  if (params.deviceId) {
    device = list.find(d => d.id === params.deviceId);
  }
  if (!device && params.fcmToken) {
    device = list.find(d => d.fcmToken === params.fcmToken);
  }

  const now = new Date().toISOString();

  if (device) {
    device.lastHeartbeatAt = now;
    if (typeof params.batteryLevel === "number") device.batteryLevel = params.batteryLevel;
    if (typeof params.isCharging === "boolean") device.isCharging = params.isCharging;
    if (typeof params.alarmVolume === "number") device.alarmVolume = params.alarmVolume;
    saveStore(list);
    return { success: true, status: "online", deviceId: device.id };
  }

  return { success: false, status: "offline" };
}

export function getDeviceStatus(device: RegisteredDevice): "online" | "idle" | "offline" {
  const now = Date.now();
  const lastActive = new Date(device.lastHeartbeatAt || device.createdAt).getTime();
  const diffMs = now - lastActive;

  if (diffMs < 90 * 1000) {
    return "online"; // Pinged within 90s (foreground)
  } else if (diffMs < 20 * 60 * 1000) {
    return "idle"; // Pinged within 20 min (background WorkManager)
  }
  return "offline"; // > 20 minutes
}

export function getAllDevices(): (RegisteredDevice & { status: "online" | "idle" | "offline" })[] {
  return getStore().map(d => ({
    ...d,
    status: getDeviceStatus(d)
  }));
}

export function getDeviceById(id: string): RegisteredDevice | undefined {
  return getStore().find(d => d.id === id);
}

export async function sendTestPush(target: { deviceId?: string; fcmToken?: string }): Promise<{ success: boolean; messageId?: string; error?: string }> {
  initFirebaseAdmin();
  const list = getStore();

  let token = target.fcmToken;
  if (!token && target.deviceId) {
    const dev = list.find(d => d.id === target.deviceId);
    token = dev?.fcmToken;
  }

  if (!token) {
    token = list[0]?.fcmToken;
  }

  if (!token) {
    return { success: false, error: "No target FCM device token available. Please log in on the Android app first." };
  }

  if (!firebaseInitialized) {
    return { success: false, error: "Firebase Admin is not configured. Missing secrets/firebase-service-account.json." };
  }

  const message: Message = {
    token,
    data: {
      kind: "test_push",
      title: "Coastal View Staff Alert",
      body: `Test push arrived safely at ${new Date().toLocaleTimeString()}! Push service is fully operational.`,
      timestamp: Date.now().toString()
    },
    android: {
      priority: "high",
      notification: {
        channelId: "coastal_staff_alerts",
        title: "Coastal View Staff Alert",
        body: `Test push arrived safely at ${new Date().toLocaleTimeString()}! Push service is fully operational.`,
        sound: "default",
        priority: "max"
      }
    }
  };

  try {
    const response = await getMessaging().send(message);
    console.log(`[Push] Successfully sent test push to token ${token.substring(0, 10)}... MessageId: ${response}`);
    return { success: true, messageId: response };
  } catch (err: any) {
    console.error("[Push] Failed to send test push message:", err);
    return { success: false, error: err.message || "Failed to deliver push message" };
  }
}

export async function sendAlarmPushToRoles(targetRoles: string[], alarmData: {
  id: string;
  category: string;
  roomNumber?: string;
  guestName?: string;
  summary?: string;
  payment?: string;
  verification?: string;
  ttl?: number;
  collapseKey?: string;
}): Promise<void> {
  initFirebaseAdmin();
  if (!firebaseInitialized) return;

  const roles = targetRoles.length ? targetRoles : ["waiter", "cook", "manager", "housekeeping"];
  const devices = getStore().filter(d =>
    d.approved !== false && (roles.includes(d.role) || d.role === "manager" || d.role === "owner")
  );

  const tokens = Array.from(new Set(devices.map(d => d.fcmToken)));
  if (!tokens.length) return;

  const ttlSec = Math.max(15, Math.min(300, alarmData.ttl || 60));
  for (const token of tokens) {
    const message: Message = {
      token,
      data: {
        kind: "alarm",
        alarmId: alarmData.id,
        category: alarmData.category,
        room: alarmData.roomNumber || "ROOM",
        guest: alarmData.guestName || "Guest",
        summary: alarmData.summary || "Urgent alarm requires action",
        payment: alarmData.payment || "Pending",
        verification: alarmData.verification || "verified",
        ttl: ttlSec.toString(),
        timestamp: Date.now().toString()
      },
      android: {
        priority: "high",
        ttl: ttlSec * 1000,
        collapseKey: alarmData.collapseKey || `alarm_${alarmData.id}`
      }
    };
    getMessaging().send(message).catch(err => {
      console.warn(`[Push] Failed to send alarm push:`, err.message);
    });
  }
}

export async function sendAlarmPushToUsers(userIds: string[], alarmData: {
  id: string;
  category: string;
  roomNumber?: string;
  guestName?: string;
  summary?: string;
  payment?: string;
  verification?: string;
  ttl?: number;
  collapseKey?: string;
}): Promise<void> {
  initFirebaseAdmin();
  if (!firebaseInitialized || !userIds.length) return;

  const userSet = new Set(userIds);
  const devices = getStore().filter(d => d.approved !== false && userSet.has(d.userId));
  const tokens = Array.from(new Set(devices.map(d => d.fcmToken)));
  if (!tokens.length) return;

  const ttlSec = Math.max(15, Math.min(300, alarmData.ttl || 60));
  for (const token of tokens) {
    const message: Message = {
      token,
      data: {
        kind: "alarm",
        alarmId: alarmData.id,
        category: alarmData.category,
        room: alarmData.roomNumber || "ROOM",
        guest: alarmData.guestName || "Guest",
        summary: alarmData.summary || "Urgent alarm requires action",
        payment: alarmData.payment || "Pending",
        verification: alarmData.verification || "verified",
        ttl: ttlSec.toString(),
        timestamp: Date.now().toString()
      },
      android: {
        priority: "high",
        ttl: ttlSec * 1000,
        collapseKey: alarmData.collapseKey || `alarm_${alarmData.id}`
      }
    };
    getMessaging().send(message).catch(err => {
      console.warn(`[Push] Failed to send targeted alarm push:`, err.message);
    });
  }
}

export async function sendCancelAlarmPush(alarmId: string, claimedBy?: string, targetUserIds?: string[]): Promise<void> {
  initFirebaseAdmin();
  if (!firebaseInitialized) return;

  const targetSet = targetUserIds && targetUserIds.length ? new Set(targetUserIds) : null;
  const devices = getStore().filter(d => !targetSet || targetSet.has(d.userId));
  const tokens = Array.from(new Set(devices.map(d => d.fcmToken)));
  for (const token of tokens) {
    const message: Message = {
      token,
      data: {
        kind: "cancel",
        alarmId,
        claimedBy: claimedBy || "Another staff member",
        timestamp: Date.now().toString()
      },
      android: {
        priority: "high"
      }
    };
    getMessaging().send(message).catch(() => {});
  }
}

export async function sendTakenNoticePush(
  userIds: string[],
  data: {
    alarmId: string;
    jobId: string;
    title: string;
    body: string;
    takenByName: string;
    collapseKey?: string;
  }
): Promise<void> {
  initFirebaseAdmin();
  if (!firebaseInitialized || !userIds.length) return;

  const userSet = new Set(userIds);
  const devices = getStore().filter(d => d.approved !== false && userSet.has(d.userId));
  const tokens = Array.from(new Set(devices.map(d => d.fcmToken)));
  for (const token of tokens) {
    const message: Message = {
      token,
      data: {
        kind: "taken_notice",
        alarmId: data.alarmId,
        jobId: data.jobId,
        title: data.title,
        body: data.body,
        takenByName: data.takenByName,
        timestamp: Date.now().toString()
      },
      android: {
        priority: "normal",
        collapseKey: data.collapseKey || "taken_notice_burst"
      }
    };
    getMessaging().send(message).catch(() => {});
  }
}
