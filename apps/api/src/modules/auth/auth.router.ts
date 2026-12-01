import { Router, Request, Response } from "express";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";
import { requireAuth, requireRole, getRoleTimeouts } from "../../middleware/auth.js";
import { hashPassword, verifyPassword, verifyPin, validateStrongPassword } from "../../utils/password.js";
import { config } from "../../config/env.js";
import { RoleName } from "@coastal-view/shared";

export const authRouter = Router();

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;
const MAX_FAILED_PIN_ATTEMPTS = 3;
const PIN_LOCKOUT_MINUTES = 5;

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

// 1. Password Login (supports /manager, /staff, /kitchen, and /login)
authRouter.post("/login", async (req: Request, res: Response) => {
  const ipAddress = req.ip || req.socket.remoteAddress || "unknown";
  const userAgent = (req.headers["user-agent"] as string) || "unknown";

  const identifier = (req.body.identifier || req.body.email || req.body.username || "").trim();
  const password = req.body.password || "";
  const portal = (req.body.portal || "all").toLowerCase(); // "manager" | "staff" | "kitchen" | "all"

  if (!identifier || !password) {
    return res.status(400).json({ error: "Username and password are required" });
  }

  const user = db.findUserByUsernameOrEmail(identifier);
  const now = new Date();

  // Audit and handle user not found
  if (!user) {
    db.insertLoginAttempt({
      id: crypto.randomUUID(),
      email: identifier,
      ip_address: ipAddress,
      success: false,
      failure_reason: "User not found",
      attempted_at: now.toISOString()
    });
    // Never disclose whether username or password was incorrect
    return res.status(401).json({ error: "Invalid email or password" });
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
    const failedCount = (user.failed_login_count || 0) + 1;
    let lockedUntil: string | null = null;

    if (failedCount >= MAX_FAILED_ATTEMPTS) {
      lockedUntil = new Date(now.getTime() + LOCKOUT_MINUTES * 60000).toISOString();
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
      failure_reason: "Invalid password",
      attempted_at: now.toISOString()
    });

    return res.status(401).json({
      error: failedCount >= MAX_FAILED_ATTEMPTS
        ? `Account locked due to repeated failures. Try again in ${LOCKOUT_MINUTES} minutes.`
        : "Invalid credentials"
    });
  }

  // Verify portal restrictions
  const role = db.findRoleById(user.role_id);
  const roleName = (role?.name || "unknown") as RoleName;

  if (portal !== "all") {
    let allowedOnPortal = false;
    if (portal === "manager") {
      allowedOnPortal = roleName === "owner" || roleName === "manager";
    } else if (portal === "staff") {
      allowedOnPortal = ["reception", "waiter", "housekeeping"].includes(roleName);
    } else if (portal === "kitchen") {
      allowedOnPortal = roleName === "cook";
    }

    if (!allowedOnPortal) {
      logAudit({
        userId: user.id,
        action: "auth:portal_mismatch",
        entityType: "user",
        entityId: user.id,
        reason: `Role '${roleName}' attempted login on '/${portal}' portal`,
        ipAddress
      });
      // Do NOT issue session cookie on portal mismatch
      return res.status(403).json({ error: "This account cannot use this page" });
    }
  }

  // Reset failure count upon success
  db.updateUser(user.id, {
    failed_login_count: 0,
    locked_until: null,
    last_login_at: now.toISOString()
  });

  // Calculate per-role session timeouts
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
    user_agent: userAgent,
    ip_address: ipAddress,
    login_type: "password",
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
    action: "auth:login",
    entityType: "user_session",
    entityId: sessionId,
    ipAddress
  });

  // Set secure HTTP-only cookie (permanent for Android staff app until explicit logout)
  res.cookie("coastal_session", sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || config.COOKIE_SECURE,
    sameSite: "lax",
    maxAge: cookieMaxAge,
    path: "/"
  });

  res.json({
    success: true,
    redirectUrl: getRoleHomeUrl(roleName),
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      fullName: user.full_name,
      role: roleName,
      mustChangePassword: Boolean(user.must_change_password)
    }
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

  // 7. PIN Success -> Reset failure count and issue device session
  db.updateUser(user.id, {
    failed_pin_count: 0,
    pin_locked_until: null,
    last_login_at: now.toISOString()
  });

  const timeouts = getRoleTimeouts(roleName);
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const sessionTokenHash = crypto.createHash("sha256").update(sessionToken).digest("hex");
  const isAndroidApp = userAgent.includes("CoastalViewStaffApp") || req.headers["x-client-platform"] === "android";
  const TEN_YEARS_MS = 10 * 365 * 24 * 60 * 60 * 1000;
  const cookieMaxAge = isAndroidApp ? TEN_YEARS_MS : timeouts.absoluteMs;
  const idleExpiresAt = isAndroidApp ? null : new Date(now.getTime() + timeouts.idleMs).toISOString();
  const absoluteExpiresAt = new Date(now.getTime() + (isAndroidApp ? TEN_YEARS_MS : timeouts.absoluteMs)).toISOString();

  const sessionId = "sess_" + crypto.randomUUID();
  db.insertSession({
    id: sessionId,
    user_id: user.id,
    token_hash: sessionTokenHash,
    device_id: device.id,
    login_type: "pin",
    user_agent: userAgent,
    ip_address: ipAddress,
    is_revoked: false,
    expires_at: absoluteExpiresAt,
    idle_expires_at: idleExpiresAt || undefined,
    absolute_expires_at: absoluteExpiresAt,
    created_at: now.toISOString(),
    last_active_at: now.toISOString()
  });

  logAudit({
    userId: user.id,
    action: "auth:pin_login",
    entityType: "user_session",
    entityId: sessionId,
    reason: `PIN sign-in on device ${device.name}`,
    ipAddress
  });

  res.cookie("coastal_session", sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || config.COOKIE_SECURE,
    sameSite: "lax",
    maxAge: cookieMaxAge,
    path: "/"
  });

  res.json({
    success: true,
    redirectUrl: getRoleHomeUrl(roleName),
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      fullName: user.full_name,
      role: roleName,
      mustChangePassword: Boolean(user.must_change_password)
    }
  });
});

// 3. Change Password
authRouter.post("/change-password", requireAuth, async (req: Request, res: Response) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: "Current password and new password are required." });
  }

  const user = db.findUserById(req.user!.id);
  if (!user) return res.status(404).json({ error: "User not found." });

  const isCurrentValid = await verifyPassword(user.password_hash, currentPassword);
  if (!isCurrentValid) {
    return res.status(401).json({ error: "Current password does not match." });
  }

  const check = validateStrongPassword(newPassword);
  if (!check.valid) {
    return res.status(400).json({ error: check.reason });
  }

  const newHash = await hashPassword(newPassword);
  db.updateUser(user.id, {
    password_hash: newHash,
    must_change_password: false
  });

  logAudit({
    userId: user.id,
    action: "auth:password_change",
    entityType: "user",
    entityId: user.id,
    ipAddress: req.ip
  });

  res.json({ success: true, message: "Password updated successfully." });
});

// 4. Logout
authRouter.post("/logout", requireAuth, (req: Request, res: Response) => {
  if (req.user?.sessionId) {
    db.revokeSession(req.user.sessionId);
    logAudit({
      userId: req.user.id,
      action: "auth:logout",
      entityType: "user_session",
      entityId: req.user.sessionId,
      ipAddress: req.ip
    });
  }

  res.clearCookie("coastal_session", { path: "/" });
  res.json({ success: true, message: "Logged out successfully" });
});

// 5. Current User Info
authRouter.get("/me", requireAuth, (req: Request, res: Response) => {
  const user = db.findUserById(req.user!.id);
  res.json({
    user: {
      ...req.user,
      username: user?.username,
      mobile: user?.mobile,
      mustChangePassword: Boolean(user?.must_change_password)
    }
  });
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

  // Prevent registering devices with owner or manager or reception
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

  // Return the raw token ONCE so it can be stored on the physical device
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
    const r = db.findRoleById(u.role_id);
    return r?.name === roleName;
  }) || db.findUserByEmail("reception@coastalview.local") || db.getUsers()[0];

  if (!user) {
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

  res.cookie("coastal_session", sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production" || config.COOKIE_SECURE,
    sameSite: "lax",
    maxAge: timeouts.absoluteMs,
    path: "/"
  });

  const role = db.findRoleById(user.role_id);
  res.json({
    success: true,
    redirectUrl: getRoleHomeUrl(roleName),
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      fullName: user.full_name,
      role: role?.name,
      mustChangePassword: Boolean(user.must_change_password)
    }
  });
});
