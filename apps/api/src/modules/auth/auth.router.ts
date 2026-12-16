import { Router, Request, Response } from "express";
import crypto from "crypto";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import { db, UserRecord } from "../../db/client.js";
import { flushPostgresWrites, refreshAuthFromPostgres } from "../../db/pg-store.js";
import { logAudit } from "../audit/audit.service.js";
import {
  requireAuth,
  requireRole,
  getRoleTimeouts,
  needs2faEnrollment
} from "../../middleware/auth.js";
import {
  hashPassword,
  verifyPassword,
  verifyPin,
  validatePasswordWithHistory,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  encryptTotpSecret,
  decryptTotpSecret
} from "../../utils/password.js";
import { config } from "../../config/env.js";
import { RoleName } from "@coastal-view/shared";
import {
  getActiveDeviceKeysForUser,
  getMaxDevicesForRole,
  revokePushDevicesForUser,
  revokePushCredentialForDevice
} from "../devices/devices.service.js";

export const authRouter = Router();

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const MAX_FAILED_PIN_ATTEMPTS = 3;
const PIN_LOCKOUT_MINUTES = 5;
const TWO_FA_CHALLENGE_TTL_MS = 5 * 60 * 1000;

interface PendingTwoFactorChallenge {
  userId: string;
  portal: string;
  deviceKey: string;
  expiresAtMs: number;
}

const pending2faChallenges = new Map<string, PendingTwoFactorChallenge>();

export function getRoleHomeUrl(role: string): string {
  switch (role) {
    case "owner":
    case "manager":
    case "reception":
      return "/";
    case "waiter":
      return "/pos";
    case "cook":
      return "/kitchen-kds";
    case "housekeeping":
      return "/housekeeping";
    default:
      return "/";
  }
}

function resolveDeviceKey(req: Request, fallbackUserAgent: string, explicitDeviceId?: string): string {
  const fromBody = typeof explicitDeviceId === "string" ? explicitDeviceId.trim() : "";
  const fromHeader = typeof req.headers["x-device-id"] === "string" ? req.headers["x-device-id"].trim() : "";
  const fromCookie = typeof req.cookies?.coastal_device_id === "string" ? req.cookies.coastal_device_id.trim() : "";
  const raw = fromBody || fromHeader || fromCookie;
  if (raw) return `dev:${raw}`;
  const uaHash = crypto.createHash("sha256").update(fallbackUserAgent || "unknown").digest("hex").slice(0, 16);
  return `ua:${uaHash}`;
}

function isPortalAllowed(roleName: RoleName, portal: string): boolean {
  if (portal === "all") return true;
  if (portal === "manager") return roleName === "owner" || roleName === "manager";
  if (portal === "staff") return ["reception", "waiter", "housekeeping"].includes(roleName);
  if (portal === "kitchen") return roleName === "cook";
  return false;
}

async function verifyTotpOrRecoveryCode(
  user: UserRecord,
  code: string
): Promise<{ valid: boolean; method: "totp" | "recovery" | null; usedRecoveryId?: string }> {
  const trimmed = String(code || "").trim();
  if (!trimmed) return { valid: false, method: null };

  const decryptedSecret = decryptTotpSecret(user.totp_secret);
  if (decryptedSecret && /^\d{6}$/.test(trimmed)) {
    if (authenticator.check(trimmed, decryptedSecret)) {
      return { valid: true, method: "totp" };
    }
  }

  const normalized = normalizeRecoveryCode(trimmed);
  if (normalized.length >= 8 && Array.isArray(user.totp_recovery_codes)) {
    for (const rc of user.totp_recovery_codes) {
      if (rc.used_at) continue;
      if (await verifyPassword(rc.code_hash, normalized)) {
        return { valid: true, method: "recovery", usedRecoveryId: rc.id };
      }
    }
  }

  return { valid: false, method: null };
}

function recordFailedPasswordAttempt(user: UserRecord, now: Date, ipAddress: string, reason = "Invalid password"): { lockedNow: boolean } {
  const failedCount = (user.failed_login_count || 0) + 1;
  let lockedUntil: string | null = null;
  let lockedNow = false;

  if (failedCount >= MAX_FAILED_ATTEMPTS) {
    lockedUntil = new Date(now.getTime() + LOCKOUT_MINUTES * 60000).toISOString();
    lockedNow = true;
    logAudit({
      userId: user.id,
      action: "auth:lockout",
      entityType: "user",
      entityId: user.id,
      reason: `Exceeded ${MAX_FAILED_ATTEMPTS} failed login attempts`,
      ipAddress
    });
  }

  db.updateUser(user.id, {
    failed_login_count: failedCount,
    locked_until: lockedUntil
  });

  db.insertLoginAttempt({
    id: crypto.randomUUID(),
    email: user.email,
    ip_address: ipAddress,
    success: false,
    failure_reason: reason,
    attempted_at: now.toISOString()
  });

  return { lockedNow };
}

function issueUserSession(
  req: Request,
  res: Response,
  user: UserRecord,
  roleName: RoleName,
  options: { loginType: "password" | "pin"; deviceId?: string | null; deviceKey: string; portal?: string }
): { blockedByDeviceLimit: boolean; maxDevices: number } {
  const maxDevices = getMaxDevicesForRole(roleName);
  const activeDevices = getActiveDeviceKeysForUser(user.id);
  if (!activeDevices.has(options.deviceKey) && activeDevices.size >= maxDevices) {
    logAudit({
      userId: user.id,
      action: "auth:device_limit_reached",
      entityType: "user",
      entityId: user.id,
      reason: `Blocked login on device #${activeDevices.size + 1} (limit ${maxDevices})`,
      ipAddress: req.ip
    });
    return { blockedByDeviceLimit: true, maxDevices };
  }

  const now = new Date();
  const isFirstLogin = !user.last_login_at;
  const userAgent = (req.headers["user-agent"] as string) || "unknown";
  const ipAddress = req.ip || req.socket.remoteAddress || "unknown";

  db.updateUser(user.id, {
    failed_login_count: 0,
    locked_until: null,
    failed_pin_count: 0,
    pin_locked_until: null,
    last_login_at: now.toISOString()
  });

  const timeouts = getRoleTimeouts(roleName);
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(sessionToken).digest("hex");
  const isAndroidApp = userAgent.includes("CoastalViewStaffApp") || req.headers["x-client-platform"] === "android";
  const TEN_YEARS_MS = 10 * 365 * 24 * 60 * 60 * 1000;
  const cookieMaxAge = isAndroidApp ? TEN_YEARS_MS : timeouts.absoluteMs;
  const idleExpiresAt = isAndroidApp ? null : new Date(now.getTime() + timeouts.idleMs).toISOString();
  const absoluteExpiresAt = new Date(now.getTime() + (isAndroidApp ? TEN_YEARS_MS : timeouts.absoluteMs)).toISOString();

  const sessionId = "sess_" + crypto.randomUUID();
  db.insertSession({
    id: sessionId,
    user_id: user.id,
    token_hash: tokenHash,
    device_id: options.deviceId || null,
    device_key: options.deviceKey,
    user_agent: userAgent,
    ip_address: ipAddress,
    login_type: options.loginType,
    is_revoked: false,
    expires_at: absoluteExpiresAt,
    idle_expires_at: idleExpiresAt || undefined,
    absolute_expires_at: absoluteExpiresAt,
    created_at: now.toISOString(),
    last_active_at: now.toISOString()
  });

  db.insertLoginAttempt({
    id: crypto.randomUUID(),
    email: user.email,
    ip_address: ipAddress,
    success: true,
    attempted_at: now.toISOString()
  });

  logAudit({
    userId: user.id,
    action: options.loginType === "pin" ? "auth:pin_login" : "auth:login",
    entityType: "user_session",
    entityId: sessionId,
    afterState: {
      firstLogin: isFirstLogin,
      portal: options.portal || "all",
      mustChangePassword: Boolean(user.must_change_password)
    },
    ipAddress
  });

  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  res.cookie("coastal_session", sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || (config.COOKIE_SECURE && isHttps),
    sameSite: "lax",
    maxAge: cookieMaxAge,
    path: "/"
  });

  return { blockedByDeviceLimit: false, maxDevices };
}

function buildAuthUserPayload(user: UserRecord, roleName: RoleName) {
  return {
    id: user.id,
    username: user.username,
    email: user.email,
    mobile: user.mobile || null,
    fullName: user.full_name,
    role: roleName,
    leadCook: Boolean(user.lead_cook),
    totpEnabled: Boolean(user.totp_enabled),
    mustChangePassword: Boolean(user.must_change_password),
    mustEnroll2FA: needs2faEnrollment(user, roleName),
    isActive: user.is_active !== false
  };
}

// 1. Password Login (supports /manager, /staff, /kitchen, and /login)
authRouter.post("/login", async (req: Request, res: Response) => {
  const ipAddress = req.ip || req.socket.remoteAddress || "unknown";
  const userAgent = (req.headers["user-agent"] as string) || "unknown";

  const identifier = String(req.body.identifier || req.body.email || req.body.username || "").trim();
  const password = String(req.body.password || "");
  const portal = String(req.body.portal || "all").toLowerCase();
  const totpCode = req.body.totpCode ? String(req.body.totpCode) : "";
  const recoveryCode = req.body.recoveryCode ? String(req.body.recoveryCode) : "";

  if (!identifier || !password) {
    return res.status(400).json({ error: "Username and password are required" });
  }

  await refreshAuthFromPostgres(db);
  const user = db.findUserByUsernameOrEmail(identifier);
  const now = new Date();

  // Never disclose whether username or password was incorrect
  if (!user) {
    db.insertLoginAttempt({
      id: crypto.randomUUID(),
      email: identifier,
      ip_address: ipAddress,
      success: false,
      failure_reason: "Invalid credentials",
      attempted_at: now.toISOString()
    });
    logAudit({
      userId: null,
      action: "auth:login_failed",
      entityType: "user",
      reason: "Invalid credentials",
      ipAddress
    });
    return res.status(401).json({ error: "Invalid credentials" });
  }

  // Check account active status
  if (!user.is_active) {
    return res.status(403).json({ error: "This account has been deactivated. Please contact management." });
  }

  // Check account lockout
  if (user.locked_until && new Date(user.locked_until) > now) {
    const remainingMins = Math.ceil((new Date(user.locked_until).getTime() - now.getTime()) / 60000);
    return res.status(403).json({
      error: `Account is temporarily locked. Try again in ${remainingMins} minute(s).`
    });
  }

  // Verify password using Argon2id (with fallback support)
  const isPasswordValid = await verifyPassword(user.password_hash, password);
  if (!isPasswordValid) {
    const { lockedNow } = recordFailedPasswordAttempt(user, now, ipAddress);
    return res.status(401).json({
      error: lockedNow
        ? `Account locked due to repeated failures. Try again in ${LOCKOUT_MINUTES} minutes.`
        : "Invalid credentials"
    });
  }

  // Check 48-hour expiry on temporary passwords
  if (user.must_change_password && user.temp_password_expires_at) {
    if (new Date(user.temp_password_expires_at) <= now) {
      logAudit({
        userId: user.id,
        action: "auth:temp_password_expired",
        entityType: "user",
        entityId: user.id,
        reason: "Temporary password expired after 48 hours",
        ipAddress
      });
      return res.status(403).json({
        error: "Your temporary password has expired. Please ask your Manager or Owner to issue a new one.",
        code: "TEMP_PASSWORD_EXPIRED"
      });
    }
  }

  // Verify portal restrictions
  const role = db.findRoleById(user.role_id);
  const roleName = (role?.name || "unknown") as RoleName;

  if (!isPortalAllowed(roleName, portal)) {
    logAudit({
      userId: user.id,
      action: "auth:portal_mismatch",
      entityType: "user",
      entityId: user.id,
      reason: `Role '${roleName}' attempted login on '/${portal}' portal`,
      ipAddress
    });
    return res.status(403).json({ error: "This account cannot use this page" });
  }

  const deviceKey = resolveDeviceKey(req, userAgent, req.body.deviceId);

  // Require 2FA verification on subsequent logins for Owner/Manager when TOTP is enrolled
  if (!user.must_change_password && (roleName === "owner" || roleName === "manager") && user.totp_enabled) {
    const suppliedCode = totpCode || recoveryCode;
    if (!suppliedCode) {
      const challengeToken = "2fa_" + crypto.randomBytes(24).toString("hex");
      pending2faChallenges.set(challengeToken, {
        userId: user.id,
        portal,
        deviceKey,
        expiresAtMs: Date.now() + TWO_FA_CHALLENGE_TTL_MS
      });
      return res.status(200).json({
        success: false,
        require2FA: true,
        twoFactorToken: challengeToken,
        message: "Enter your 6-digit authenticator code or a one-time recovery code."
      });
    }

    const check2fa = await verifyTotpOrRecoveryCode(user, suppliedCode);
    if (!check2fa.valid) {
      const { lockedNow } = recordFailedPasswordAttempt(user, now, ipAddress, "Invalid 2FA code");
      return res.status(401).json({
        error: lockedNow
          ? `Account locked due to repeated failures. Try again in ${LOCKOUT_MINUTES} minutes.`
          : "Invalid 2FA code or recovery code"
      });
    }
    if (check2fa.method === "recovery" && check2fa.usedRecoveryId && Array.isArray(user.totp_recovery_codes)) {
      const updatedCodes = user.totp_recovery_codes.map(rc =>
        rc.id === check2fa.usedRecoveryId ? { ...rc, used_at: now.toISOString() } : rc
      );
      db.updateUser(user.id, { totp_recovery_codes: updatedCodes });
      logAudit({
        userId: user.id,
        action: "auth:recovery_code_used",
        entityType: "user",
        entityId: user.id,
        reason: "Used one-time 2FA recovery code at login",
        ipAddress
      });
    } else {
      logAudit({
        userId: user.id,
        action: "auth:2fa_verified",
        entityType: "user",
        entityId: user.id,
        ipAddress
      });
    }
  }

  const sessionRes = issueUserSession(req, res, user, roleName, {
    loginType: "password",
    deviceKey,
    portal
  });
  if (sessionRes.blockedByDeviceLimit) {
    await flushPostgresWrites(db);
    return res.status(403).json({
      error: `Device limit reached (maximum ${sessionRes.maxDevices} devices per person). Sign out on another device first.`,
      code: "DEVICE_LIMIT_REACHED"
    });
  }

  await flushPostgresWrites(db);
  res.json({
    success: true,
    redirectUrl: getRoleHomeUrl(roleName),
    user: buildAuthUserPayload(user, roleName)
  });
});

// 1b. Complete 2FA Login Step
authRouter.post("/2fa/verify-login", async (req: Request, res: Response) => {
  const ipAddress = req.ip || req.socket.remoteAddress || "unknown";
  const { twoFactorToken, code } = req.body || {};

  if (!twoFactorToken || !code) {
    return res.status(400).json({ error: "twoFactorToken and 2FA code are required." });
  }

  const challenge = pending2faChallenges.get(String(twoFactorToken));
  if (!challenge || challenge.expiresAtMs < Date.now()) {
    pending2faChallenges.delete(String(twoFactorToken));
    return res.status(401).json({ error: "2FA login challenge expired. Please sign in again." });
  }

  const user = db.findUserById(challenge.userId);
  const now = new Date();
  if (!user || !user.is_active) {
    pending2faChallenges.delete(String(twoFactorToken));
    return res.status(403).json({ error: "Account is not active." });
  }

  if (user.locked_until && new Date(user.locked_until) > now) {
    return res.status(403).json({ error: "Account is temporarily locked." });
  }

  const check2fa = await verifyTotpOrRecoveryCode(user, String(code));
  if (!check2fa.valid) {
    const { lockedNow } = recordFailedPasswordAttempt(user, now, ipAddress, "Invalid 2FA code");
    if (lockedNow) pending2faChallenges.delete(String(twoFactorToken));
    return res.status(401).json({
      error: lockedNow
        ? `Account locked due to repeated failures. Try again in ${LOCKOUT_MINUTES} minutes.`
        : "Invalid 2FA code or recovery code"
    });
  }

  pending2faChallenges.delete(String(twoFactorToken));

  if (check2fa.method === "recovery" && check2fa.usedRecoveryId && Array.isArray(user.totp_recovery_codes)) {
    const updatedCodes = user.totp_recovery_codes.map(rc =>
      rc.id === check2fa.usedRecoveryId ? { ...rc, used_at: now.toISOString() } : rc
    );
    db.updateUser(user.id, { totp_recovery_codes: updatedCodes });
    logAudit({
      userId: user.id,
      action: "auth:recovery_code_used",
      entityType: "user",
      entityId: user.id,
      reason: "Used one-time 2FA recovery code at login",
      ipAddress
    });
  } else {
    logAudit({
      userId: user.id,
      action: "auth:2fa_verified",
      entityType: "user",
      entityId: user.id,
      ipAddress
    });
  }

  const role = db.findRoleById(user.role_id);
  const roleName = (role?.name || "owner") as RoleName;
  const sessionRes = issueUserSession(req, res, user, roleName, {
    loginType: "password",
    deviceKey: challenge.deviceKey,
    portal: challenge.portal
  });
  if (sessionRes.blockedByDeviceLimit) {
    await flushPostgresWrites(db);
    return res.status(403).json({
      error: `Device limit reached (maximum ${sessionRes.maxDevices} devices per person).`,
      code: "DEVICE_LIMIT_REACHED"
    });
  }

  await flushPostgresWrites(db);
  res.json({
    success: true,
    redirectUrl: getRoleHomeUrl(roleName),
    user: buildAuthUserPayload(user, roleName)
  });
});

// 1c. Start 2FA Enrollment (Owner & Manager, after password change)
authRouter.post("/2fa/setup", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const user = db.findUserById(req.user!.id);
  if (!user) return res.status(404).json({ error: "User not found." });

  if (user.totp_enabled) {
    return res.status(400).json({ error: "TOTP 2FA is already enabled on this account." });
  }

  const secret = authenticator.generateSecret();
  const encryptedPending = encryptTotpSecret(secret);
  db.updateUser(user.id, { pending_totp_secret: encryptedPending });

  const otpauthUri = authenticator.keyuri(user.username || user.email, "Coastal View OS", secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, { width: 220, margin: 1 });
  await flushPostgresWrites(db);

  res.json({
    success: true,
    manualKey: secret,
    otpauthUri,
    qrDataUrl
  });
});

// 1d. Complete 2FA Enrollment & Issue One-Time Recovery Codes Shown Once
authRouter.post("/2fa/verify-setup", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const code = String(req.body?.code || req.body?.totpCode || "").trim();
  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: "A valid 6-digit authenticator code is required." });
  }

  const user = db.findUserById(req.user!.id);
  if (!user) return res.status(404).json({ error: "User not found." });
  if (user.totp_enabled) {
    return res.status(400).json({ error: "TOTP 2FA is already enabled." });
  }

  const pendingPlain = decryptTotpSecret(user.pending_totp_secret);
  if (!pendingPlain) {
    return res.status(400).json({ error: "No pending 2FA setup found. Start setup again." });
  }

  if (!authenticator.check(code, pendingPlain)) {
    return res.status(401).json({ error: "Invalid 6-digit code. Check your authenticator app clock and try again." });
  }

  const plainRecoveryCodes = generateRecoveryCodes(10);
  const hashedRecoveryRecords = await Promise.all(
    plainRecoveryCodes.map(async (c, idx) => ({
      id: `rc_${idx + 1}_${crypto.randomUUID().slice(0, 8)}`,
      code_hash: await hashPassword(normalizeRecoveryCode(c)),
      used_at: null
    }))
  );

  db.updateUser(user.id, {
    totp_secret: encryptTotpSecret(pendingPlain),
    pending_totp_secret: null,
    totp_enabled: true,
    require_2fa_setup: false,
    totp_recovery_codes: hashedRecoveryRecords
  });

  logAudit({
    userId: user.id,
    action: "auth:2fa_enrolled",
    entityType: "user",
    entityId: user.id,
    afterState: { totpEnabled: true, recoveryCodesCount: hashedRecoveryRecords.length },
    ipAddress: req.ip
  });

  const updatedUser = db.findUserById(user.id)!;
  await flushPostgresWrites(db);
  res.json({
    success: true,
    recoveryCodes: plainRecoveryCodes,
    user: buildAuthUserPayload(updatedUser, req.user!.role)
  });
});

// 1e. Owner Account Recovery Process (Recovery Code + Optional TOTP -> Set New Password)
authRouter.post("/owner-recovery", async (req: Request, res: Response) => {
  const ipAddress = req.ip || req.socket.remoteAddress || "unknown";
  const { identifier, recoveryCode, totpCode, newPassword, secondRecoveryCode, reset2FA } = req.body || {};

  if (!identifier || !recoveryCode || !newPassword) {
    return res.status(400).json({ error: "Owner username, recovery code, and new password are required." });
  }

  await refreshAuthFromPostgres(db);
  const user = db.findUserByUsernameOrEmail(String(identifier));
  const now = new Date();

  if (!user || !user.is_active) {
    return res.status(403).json({ error: "Owner recovery is not available for this request." });
  }

  const role = db.findRoleById(user.role_id);
  if (role?.name !== "owner") {
    return res.status(403).json({ error: "Owner recovery is restricted to the Owner account." });
  }

  if (user.locked_until && new Date(user.locked_until) > now) {
    return res.status(403).json({ error: "Account is temporarily locked. Try again later." });
  }

  const checkPrimary = await verifyTotpOrRecoveryCode(user, String(recoveryCode));
  if (!checkPrimary.valid || checkPrimary.method !== "recovery" || !checkPrimary.usedRecoveryId) {
    const { lockedNow } = recordFailedPasswordAttempt(user, now, ipAddress, "Invalid owner recovery code");
    return res.status(401).json({
      error: lockedNow
        ? `Account locked due to repeated failures. Try again in ${LOCKOUT_MINUTES} minutes.`
        : "Invalid recovery code."
    });
  }

  const usedIds = new Set<string>([checkPrimary.usedRecoveryId]);

  // If 2FA is active, require either valid TOTP or a second distinct unused recovery code when resetting 2FA
  if (user.totp_enabled) {
    if (reset2FA) {
      if (!secondRecoveryCode) {
        return res.status(400).json({ error: "A second distinct unused recovery code is required to reset 2FA." });
      }
      const checkSecond = await verifyTotpOrRecoveryCode(user, String(secondRecoveryCode));
      if (!checkSecond.valid || checkSecond.method !== "recovery" || !checkSecond.usedRecoveryId || usedIds.has(checkSecond.usedRecoveryId)) {
        recordFailedPasswordAttempt(user, now, ipAddress, "Invalid second recovery code");
        return res.status(401).json({ error: "Invalid second recovery code." });
      }
      usedIds.add(checkSecond.usedRecoveryId);
    } else if (totpCode) {
      const checkTotp = await verifyTotpOrRecoveryCode(user, String(totpCode));
      if (!checkTotp.valid || checkTotp.method !== "totp") {
        recordFailedPasswordAttempt(user, now, ipAddress, "Invalid TOTP during owner recovery");
        return res.status(401).json({ error: "Invalid 6-digit authenticator code." });
      }
    }
  }

  const passCheck = await validatePasswordWithHistory(String(newPassword), {
    username: user.username,
    fullName: user.full_name,
    previousHashes: [user.password_hash, ...(user.password_history || [])]
  });
  if (!passCheck.valid) {
    return res.status(400).json({ error: passCheck.reason });
  }

  const newHash = await hashPassword(String(newPassword));
  const history = [user.password_hash, ...(user.password_history || [])].filter(Boolean).slice(0, 5);
  const updatedCodes = (user.totp_recovery_codes || []).map(rc =>
    usedIds.has(rc.id) ? { ...rc, used_at: now.toISOString() } : rc
  );

  db.updateUser(user.id, {
    password_hash: newHash,
    password_history: history,
    must_change_password: false,
    temp_password_expires_at: null,
    failed_login_count: 0,
    locked_until: null,
    totp_recovery_codes: updatedCodes,
    ...(reset2FA ? { totp_enabled: false, totp_secret: null, require_2fa_setup: true } : {})
  });

  db.revokeUserSessions(user.id);
  revokePushDevicesForUser(user.id);

  logAudit({
    userId: user.id,
    action: "owner:recovery_completed",
    entityType: "user",
    entityId: user.id,
    afterState: { reset2FA: Boolean(reset2FA), sessionsRevoked: true },
    ipAddress
  });

  await flushPostgresWrites(db);
  res.json({
    success: true,
    message: reset2FA
      ? "Owner password updated and 2FA reset. Please sign in and enrol a new authenticator."
      : "Owner password recovered successfully. All prior sessions have been terminated."
  });
});

// 2. PIN Login for Shared Devices (Kitchen Tablet, Waiter Phone)
authRouter.post("/pin-login", async (req: Request, res: Response) => {
  const ipAddress = req.ip || req.socket.remoteAddress || "unknown";
  const userAgent = (req.headers["user-agent"] as string) || "unknown";

  const { deviceToken, identifier, pin } = req.body;

  if (!deviceToken || !identifier || !pin) {
    return res.status(400).json({ error: "Device token, username/identifier, and PIN are required." });
  }

  // 1. Verify registered device
  const tokenHash = crypto.createHash("sha256").update(deviceToken).digest("hex");
  const device = db.findDeviceByTokenHash(tokenHash);

  if (!device || device.is_revoked) {
    return res.status(403).json({ error: "Device is not registered or has been revoked." });
  }

  // 2. Find user
  await refreshAuthFromPostgres(db);
  const user = db.findUserByUsernameOrEmail(identifier);
  const now = new Date();

  if (!user || !user.is_active) {
    return res.status(401).json({ error: "Invalid staff identifier or PIN." });
  }

  const role = db.findRoleById(user.role_id);
  const roleName = (role?.name || "unknown") as RoleName;

  // 3. PIN login is STRICTLY forbidden for owner, manager, and reception
  if (["owner", "manager", "reception"].includes(roleName)) {
    logAudit({
      userId: user.id,
      action: "auth:pin_rejected_role",
      entityType: "user",
      entityId: user.id,
      reason: `Attempted PIN login with forbidden role '${roleName}'`,
      ipAddress
    });
    return res.status(403).json({
      error: "PIN login is not permitted for management or front desk roles. Please use password login."
    });
  }

  // 3b. Block PIN login until initial/reset temporary password is changed
  if (user.must_change_password) {
    return res.status(403).json({
      error: "You must sign in with your temporary password and set a permanent password first.",
      code: "MUST_CHANGE_PASSWORD"
    });
  }

  // 4. Verify role is permitted on this specific device
  if (!device.allowed_roles.includes(roleName)) {
    return res.status(403).json({
      error: `Your role (${roleName}) is not permitted on this device.`
    });
  }

  // 5. Check PIN lockout
  if (user.pin_locked_until && new Date(user.pin_locked_until) > now) {
    const remainingMins = Math.ceil((new Date(user.pin_locked_until).getTime() - now.getTime()) / 60000);
    return res.status(403).json({
      error: `PIN is temporarily locked. Try again in ${remainingMins} minute(s) or use password.`
    });
  }

  if (!user.pin_hash) {
    return res.status(400).json({ error: "No PIN configured for this user. Please contact management." });
  }

  // 6. Verify PIN
  const isPinValid = await verifyPin(user.pin_hash, pin);
  if (!isPinValid) {
    const failedPinCount = (user.failed_pin_count || 0) + 1;
    let pinLockedUntil: string | null = null;

    if (failedPinCount >= MAX_FAILED_PIN_ATTEMPTS) {
      pinLockedUntil = new Date(now.getTime() + PIN_LOCKOUT_MINUTES * 60000).toISOString();
      logAudit({
        userId: user.id,
        action: "auth:pin_lockout",
        entityType: "user",
        entityId: user.id,
        reason: `Exceeded ${MAX_FAILED_PIN_ATTEMPTS} failed PIN attempts on device ${device.name}`,
        ipAddress
      });
    }

    db.updateUser(user.id, {
      failed_pin_count: failedPinCount,
      pin_locked_until: pinLockedUntil
    });

    return res.status(401).json({
      error: failedPinCount >= MAX_FAILED_PIN_ATTEMPTS
        ? `PIN locked due to ${MAX_FAILED_PIN_ATTEMPTS} consecutive failures. Try again in ${PIN_LOCKOUT_MINUTES} minutes.`
        : "Invalid staff identifier or PIN."
    });
  }

  // 7. PIN Success -> Issue device-bound session (enforcing per-role device limit)
  const deviceKey = `shared:${device.id}`;
  const sessionRes = issueUserSession(req, res, user, roleName, {
    loginType: "pin",
    deviceId: device.id,
    deviceKey,
    portal: roleName === "cook" ? "kitchen" : "staff"
  });

  if (sessionRes.blockedByDeviceLimit) {
    await flushPostgresWrites(db);
    return res.status(403).json({
      error: `Device limit reached (maximum ${sessionRes.maxDevices} devices per person).`,
      code: "DEVICE_LIMIT_REACHED"
    });
  }

  await flushPostgresWrites(db);
  res.json({
    success: true,
    redirectUrl: getRoleHomeUrl(roleName),
    user: buildAuthUserPayload(user, roleName)
  });
});

// 3. Change Password (enforces full password policy + history check)
authRouter.post("/change-password", requireAuth, async (req: Request, res: Response) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: "Current password and new password are required." });
  }

  const user = db.findUserById(req.user!.id);
  if (!user) return res.status(404).json({ error: "User not found." });

  // Also reject if temporary password expired before change
  if (user.must_change_password && user.temp_password_expires_at && new Date(user.temp_password_expires_at) <= new Date()) {
    return res.status(403).json({
      error: "Your temporary password has expired. Please ask your Manager or Owner for a new one.",
      code: "TEMP_PASSWORD_EXPIRED"
    });
  }

  const isCurrentValid = await verifyPassword(user.password_hash, currentPassword);
  if (!isCurrentValid) {
    return res.status(401).json({ error: "Current password does not match." });
  }

  const check = await validatePasswordWithHistory(String(newPassword), {
    username: user.username,
    fullName: user.full_name,
    previousHashes: [user.password_hash, ...(user.password_history || [])]
  });
  if (!check.valid) {
    return res.status(400).json({ error: check.reason });
  }

  const newHash = await hashPassword(String(newPassword));
  const history = [user.password_hash, ...(user.password_history || [])].filter(Boolean).slice(0, 5);
  db.updateUser(user.id, {
    password_hash: newHash,
    password_history: history,
    must_change_password: false,
    temp_password_expires_at: null
  });

  logAudit({
    userId: user.id,
    action: "auth:password_change",
    entityType: "user",
    entityId: user.id,
    ipAddress: req.ip
  });

  const updated = db.findUserById(user.id)!;
  await flushPostgresWrites(db);
  res.json({
    success: true,
    message: "Password updated successfully.",
    user: buildAuthUserPayload(updated, req.user!.role)
  });
});

// 3b. Self-service PIN setup for waiter, cook, housekeeping
authRouter.post("/my-pin", requireAuth, async (req: Request, res: Response) => {
  if (["owner", "manager", "reception"].includes(req.user!.role)) {
    return res.status(403).json({ error: "PIN login is not permitted for management or front desk roles." });
  }
  const pin = String(req.body?.pin || "");
  if (!/^\d{4,6}$/.test(pin)) {
    return res.status(400).json({ error: "PIN must be between 4 and 6 numeric digits." });
  }
  const { hashPin } = await import("../../utils/password.js");
  const pinHash = await hashPin(pin);
  db.updateUser(req.user!.id, {
    pin_hash: pinHash,
    failed_pin_count: 0,
    pin_locked_until: null
  });
  logAudit({
    userId: req.user!.id,
    action: "user:pin_set",
    entityType: "user",
    entityId: req.user!.id,
    reason: "Staff member updated their device PIN",
    ipAddress: req.ip
  });
  await flushPostgresWrites(db);
  res.json({ success: true, message: "Your device PIN has been updated." });
});

// 4. Logout
authRouter.post("/logout", requireAuth, async (req: Request, res: Response) => {
  if (req.user?.sessionId) {
    const sess = db.data.userSessions?.find(s => s.id === req.user!.sessionId);
    const deviceKey = sess?.device_key || (typeof req.headers["x-device-id"] === "string" ? req.headers["x-device-id"].trim() : "");
    db.revokeSession(req.user.sessionId);
    if (deviceKey) {
      revokePushCredentialForDevice(req.user.id, deviceKey);
    }
    logAudit({
      userId: req.user.id,
      action: "auth:logout",
      entityType: "user_session",
      entityId: req.user.sessionId,
      ipAddress: req.ip
    });
    await flushPostgresWrites(db);
  }

  res.clearCookie("coastal_session", { path: "/" });
  res.json({ success: true, message: "Logged out successfully" });
});

// 5. Current User Info
authRouter.get("/me", requireAuth, (req: Request, res: Response) => {
  const user = db.findUserById(req.user!.id);
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({
    user: {
      ...req.user,
      ...buildAuthUserPayload(user, req.user!.role)
    }
  });
});

// 5b. Active devices for current user (max 3 devices, 5 for manager)
authRouter.get("/my-devices", requireAuth, (req: Request, res: Response) => {
  const keys = Array.from(getActiveDeviceKeysForUser(req.user!.id));
  res.json({ devices: keys, limit: getMaxDevicesForRole(req.user!.role) });
});

// 6. Registered Devices Management (Owner & Manager only)
authRouter.get("/devices", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const devices = db.getDevices().map(d => ({
    id: d.id,
    name: d.name,
    registeredBy: d.registered_by,
    allowedRoles: d.allowed_roles,
    isRevoked: d.is_revoked,
    lastSeenAt: d.last_seen_at,
    createdAt: d.created_at
  }));
  res.json({ devices });
});

authRouter.post("/devices/register", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const { name, allowedRoles } = req.body;
  if (!name || !allowedRoles || !Array.isArray(allowedRoles) || allowedRoles.length === 0) {
    return res.status(400).json({ error: "Device name and allowed roles array are required." });
  }

  const forbidden = allowedRoles.filter((r: RoleName) => ["owner", "manager", "reception"].includes(r));
  if (forbidden.length > 0) {
    return res.status(400).json({ error: "Shared device login cannot be enabled for management or reception." });
  }

  const rawDeviceToken = "devtok_" + crypto.randomBytes(24).toString("hex");
  const deviceTokenHash = crypto.createHash("sha256").update(rawDeviceToken).digest("hex");
  const deviceId = "dev_" + crypto.randomUUID();

  const newDevice = {
    id: deviceId,
    name,
    device_token_hash: deviceTokenHash,
    registered_by: req.user!.id,
    allowed_roles: allowedRoles as RoleName[],
    is_revoked: false,
    last_seen_at: new Date().toISOString(),
    created_at: new Date().toISOString()
  };

  db.insertDevice(newDevice);

  logAudit({
    userId: req.user!.id,
    action: "device:register",
    entityType: "device",
    entityId: deviceId,
    reason: `Registered shared device: ${name}`,
    ipAddress: req.ip
  });

  res.status(201).json({
    success: true,
    device: {
      id: newDevice.id,
      name: newDevice.name,
      allowedRoles: newDevice.allowed_roles,
      createdAt: newDevice.created_at
    },
    deviceToken: rawDeviceToken
  });
});

authRouter.delete("/devices/:id", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const deviceId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  db.revokeDevice(deviceId);

  logAudit({
    userId: req.user!.id,
    action: "device:revoke",
    entityType: "device",
    entityId: deviceId,
    ipAddress: req.ip
  });

  res.json({ success: true, message: "Device revoked successfully." });
});

// 7. DEV Role Switcher (Disabled by default, 404 in production)
authRouter.post("/demo-switch", (req: Request, res: Response) => {
  if (process.env.NODE_ENV === "production" || (!config.ENABLE_DEV_ROLE_SWITCHER && process.env.NODE_ENV !== "test")) {
    return res.status(404).json({ error: "Demo role switcher is disabled" });
  }

  const roleName = req.body.role || "reception";
  const user = db.getUsers().find(u => {
    if (!u.is_active) return false;
    const r = db.findRoleById(u.role_id);
    return r?.name === roleName;
  }) || db.findUserByEmail("reception@coastalview.local") || db.getUsers()[0];

  if (!user || !user.is_active) {
    return res.status(404).json({ error: "User not found for role" });
  }

  const now = new Date();
  const timeouts = getRoleTimeouts(roleName as RoleName);
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(sessionToken).digest("hex");
  const sessionId = "sess_" + crypto.randomUUID();

  db.insertSession({
    id: sessionId,
    user_id: user.id,
    token_hash: tokenHash,
    user_agent: (req.headers["user-agent"] as string) || "demo-switch",
    ip_address: req.ip || "127.0.0.1",
    login_type: "password",
    is_revoked: false,
    expires_at: new Date(now.getTime() + timeouts.absoluteMs).toISOString(),
    idle_expires_at: new Date(now.getTime() + timeouts.idleMs).toISOString(),
    absolute_expires_at: new Date(now.getTime() + timeouts.absoluteMs).toISOString(),
    created_at: now.toISOString(),
    last_active_at: now.toISOString()
  });

  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  res.cookie("coastal_session", sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || (config.COOKIE_SECURE && isHttps),
    sameSite: "lax",
    maxAge: timeouts.absoluteMs,
    path: "/"
  });

  const role = db.findRoleById(user.role_id);
  res.json({
    success: true,
    redirectUrl: getRoleHomeUrl(roleName),
    user: buildAuthUserPayload(user, (role?.name || roleName) as RoleName)
  });
});
