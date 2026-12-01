import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getMessaging, Message } from "firebase-admin/messaging";
import fs from "fs";
import path from "path";
import crypto from "crypto";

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
  createdAt: string;
  lastHeartbeatAt: string;
  batteryLevel?: number;
  isCharging?: boolean;
  alarmVolume?: number;
}

// In-memory registry persistent during server run
const registeredDevices = new Map<string, RegisteredDevice>();

let firebaseInitialized = false;

export function initFirebaseAdmin(): boolean {
  if (firebaseInitialized) return true;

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
}): Promise<{ deviceId: string; deviceCredential: string }> {
  // Enforce max 3 active devices per account per Decision D3
  const userDevices = Array.from(registeredDevices.values()).filter(d => d.userId === params.userId);
  if (userDevices.length >= 3) {
    userDevices.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const oldest = userDevices[0];
    registeredDevices.delete(oldest.id);
  }

  let existing = Array.from(registeredDevices.values()).find(d => d.fcmToken === params.fcmToken);
  const now = new Date().toISOString();
  const deviceCredential = crypto.randomBytes(32).toString("hex");

  if (existing) {
    existing.userId = params.userId;
    existing.role = params.role;
    existing.appVersion = params.appVersion || existing.appVersion;
    existing.appVersionCode = params.appVersionCode || existing.appVersionCode;
    existing.deviceName = params.deviceName || existing.deviceName;
    existing.deviceCredential = deviceCredential;
    existing.lastHeartbeatAt = now;
    return { deviceId: existing.id, deviceCredential };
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
    createdAt: now,
    lastHeartbeatAt: now
  };

  registeredDevices.set(deviceId, newDevice);
  console.log(`[Push] Registered device ${deviceId} for user ${params.userId} (${params.role})`);
  return { deviceId, deviceCredential };
}

export function unregisterDevice(deviceId: string, userId?: string): boolean {
  const device = registeredDevices.get(deviceId);
  if (!device) return false;
  if (userId && device.userId !== userId) return false;
  registeredDevices.delete(deviceId);
  return true;
}

export function recordHeartbeat(params: {
  deviceId?: string;
  fcmToken?: string;
  batteryLevel?: number;
  isCharging?: boolean;
  alarmVolume?: number;
}): { success: boolean; status: "online" | "idle" | "offline"; deviceId?: string } {
  let device: RegisteredDevice | undefined;

  if (params.deviceId) {
    device = registeredDevices.get(params.deviceId);
  }
  if (!device && params.fcmToken) {
    device = Array.from(registeredDevices.values()).find(d => d.fcmToken === params.fcmToken);
  }

  const now = new Date().toISOString();

  if (device) {
    device.lastHeartbeatAt = now;
    if (typeof params.batteryLevel === "number") device.batteryLevel = params.batteryLevel;
    if (typeof params.isCharging === "boolean") device.isCharging = params.isCharging;
    if (typeof params.alarmVolume === "number") device.alarmVolume = params.alarmVolume;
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
  return Array.from(registeredDevices.values()).map(d => ({
    ...d,
    status: getDeviceStatus(d)
  }));
}

export function getDeviceById(id: string): RegisteredDevice | undefined {
  return registeredDevices.get(id);
}

export async function sendTestPush(target: { deviceId?: string; fcmToken?: string }): Promise<{ success: boolean; messageId?: string; error?: string }> {
  initFirebaseAdmin();

  let token = target.fcmToken;
  if (!token && target.deviceId) {
    const dev = registeredDevices.get(target.deviceId);
    token = dev?.fcmToken;
  }

  if (!token) {
    const first = Array.from(registeredDevices.values())[0];
    token = first?.fcmToken;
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
}): Promise<void> {
  initFirebaseAdmin();
  if (!firebaseInitialized) return;

  const roles = targetRoles.length ? targetRoles : ["waiter", "cook", "manager", "housekeeping"];
  const devices = Array.from(registeredDevices.values()).filter(d => 
    roles.includes(d.role) || d.role === "manager" || d.role === "owner"
  );

  const tokens = Array.from(new Set(devices.map(d => d.fcmToken)));
  if (!tokens.length) return;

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
        ttl: (alarmData.ttl || 300).toString(),
        timestamp: Date.now().toString()
      },
      android: {
        priority: "high"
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
}): Promise<void> {
  initFirebaseAdmin();
  if (!firebaseInitialized || !userIds.length) return;

  const userSet = new Set(userIds);
  const devices = Array.from(registeredDevices.values()).filter(d => userSet.has(d.userId));
  const tokens = Array.from(new Set(devices.map(d => d.fcmToken)));
  if (!tokens.length) return;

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
        ttl: (alarmData.ttl || 300).toString(),
        timestamp: Date.now().toString()
      },
      android: {
        priority: "high"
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
  const devices = Array.from(registeredDevices.values()).filter(d => !targetSet || targetSet.has(d.userId));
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
