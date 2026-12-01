import { Router, Request, Response } from "express";
import crypto from "crypto";
import { db } from "../../db/client.js";
import { requireAuth, requirePermission, requireRole } from "../../middleware/auth.js";
import { PermissionCode, RoleName } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";
import { hashPassword, hashPin, validateStrongPassword } from "../../utils/password.js";

export const usersRouter = Router();

// 1. List users (Owner / Manager only)
usersRouter.get("/", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const allUsers = db.getUsers();
  const allRoles = db.getRoles();
  const roleMap = new Map(allRoles.map(r => [r.id, r.name]));

  const sessions = (db as any).data.userSessions || [];

  const result = allUsers.map(u => {
    const activeSessionsCount = sessions.filter((s: any) => s.user_id === u.id && !s.is_revoked).length;
    return {
      id: u.id,
      username: u.username || u.email.split("@")[0],
      email: u.email,
      mobile: u.mobile || null,
      fullName: u.full_name,
      roleId: u.role_id,
      role: roleMap.get(u.role_id) || "unknown",
      isActive: u.is_active,
      mustChangePassword: Boolean(u.must_change_password),
      hasPin: Boolean(u.pin_hash),
      activeSessionsCount,
      lastLoginAt: u.last_login_at || null,
      createdAt: u.created_at
    };
  });

  res.json({ users: result });
});

// 2. Create staff member (Owner / Manager only)
usersRouter.post("/", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const { username, email, mobile, fullName, role, password, pin, forcePasswordChange } = req.body;

  if (!username || !email || !fullName || !role || !password) {
    return res.status(400).json({ error: "Username, email, full name, role, and temporary password are required." });
  }

  const cleanUsername = username.trim().toLowerCase();
  const cleanEmail = email.trim().toLowerCase();

  // Check unique constraints
  const existingUser = db.getUsers().find(u =>
    (u.username && u.username.toLowerCase() === cleanUsername) ||
    u.email.toLowerCase() === cleanEmail
  );
  if (existingUser) {
    return res.status(409).json({ error: "A user with this username or email already exists." });
  }

  // Validate password strength
  const passCheck = validateStrongPassword(password);
  if (!passCheck.valid) {
    return res.status(400).json({ error: passCheck.reason });
  }

  const roleObj = db.findRoleByName(role);
  if (!roleObj) {
    return res.status(400).json({ error: `Invalid role: ${role}` });
  }

  const passwordHash = await hashPassword(password);

  let pinHash: string | null = null;
  if (pin) {
    if (["owner", "manager", "reception"].includes(role)) {
      return res.status(400).json({ error: "PIN is not allowed for management or reception roles." });
    }
    if (!/^\d{4,6}$/.test(pin)) {
      return res.status(400).json({ error: "PIN must be between 4 and 6 numeric digits." });
    }
    pinHash = await hashPin(pin);
  }

  const userId = "usr_" + crypto.randomUUID();
  const now = new Date().toISOString();

  const newUser = {
    id: userId,
    username: cleanUsername,
    email: cleanEmail,
    mobile: mobile || null,
    full_name: fullName.trim(),
    role_id: roleObj.id,
    password_hash: passwordHash,
    pin_hash: pinHash,
    must_change_password: forcePasswordChange !== false, // default true
    totp_enabled: false,
    totp_secret: null,
    is_active: true,
    failed_login_count: 0,
    failed_pin_count: 0,
    created_at: now,
    updated_at: now
  };

  db.insertUser(newUser);

  logAudit({
    userId: req.user!.id,
    action: "user:create",
    entityType: "user",
    entityId: userId,
    reason: `Created staff account for ${fullName} (${role})`,
    ipAddress: req.ip
  });

  res.status(201).json({
    success: true,
    user: {
      id: newUser.id,
      username: newUser.username,
      email: newUser.email,
      fullName: newUser.full_name,
      role: roleObj.name,
      isActive: true,
      mustChangePassword: newUser.must_change_password
    }
  });
});

// 3. Update staff role (Owner / Manager only)
usersRouter.patch("/:id/role", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const targetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { role } = req.body;

  const target = db.findUserById(targetId);
  if (!target) return res.status(404).json({ error: "User not found" });

  const roleObj = db.findRoleByName(role);
  if (!roleObj) return res.status(400).json({ error: `Invalid role: ${role}` });

  db.updateUser(targetId, { role_id: roleObj.id });

  // If role is promoted to manager/reception, clear PIN
  if (["owner", "manager", "reception"].includes(role)) {
    db.updateUser(targetId, { pin_hash: null, failed_pin_count: 0, pin_locked_until: null });
  }

  logAudit({
    userId: req.user!.id,
    action: "user:update_role",
    entityType: "user",
    entityId: targetId,
    reason: `Role changed to ${role}`,
    ipAddress: req.ip
  });

  res.json({ success: true, message: `Role updated to ${role}` });
});

// 4. Set/Update staff PIN for shared devices (waiter, cook, housekeeping only)
usersRouter.patch("/:id/pin", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const targetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { pin } = req.body;

  const target = db.findUserById(targetId);
  if (!target) return res.status(404).json({ error: "User not found" });

  const role = db.findRoleById(target.role_id);
  const roleName = role?.name;

  if (["owner", "manager", "reception"].includes(roleName || "")) {
    return res.status(400).json({ error: "PIN is not allowed for management or reception roles." });
  }

  if (!pin || !/^\d{4,6}$/.test(pin)) {
    return res.status(400).json({ error: "PIN must be between 4 and 6 numeric digits." });
  }

  const pinHash = await hashPin(pin);
  db.updateUser(targetId, {
    pin_hash: pinHash,
    failed_pin_count: 0,
    pin_locked_until: null
  });

  logAudit({
    userId: req.user!.id,
    action: "user:pin_set",
    entityType: "user",
    entityId: targetId,
    reason: `Assigned new PIN for ${target.full_name}`,
    ipAddress: req.ip
  });

  res.json({ success: true, message: "PIN set successfully." });
});

// 5. Deactivate / Terminate user account (Instantly revokes all active sessions)
usersRouter.patch("/:id/status", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const targetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { isActive } = req.body;

  const target = db.findUserById(targetId);
  if (!target) return res.status(404).json({ error: "User not found" });

  // Prevent self-deactivation
  if (target.id === req.user!.id) {
    return res.status(400).json({ error: "You cannot deactivate your own account." });
  }

  const active = Boolean(isActive);
  db.updateUser(targetId, { is_active: active });

  if (!active) {
    // Terminate all sessions immediately
    db.revokeUserSessions(targetId);
  }

  logAudit({
    userId: req.user!.id,
    action: active ? "user:activated" : "user:disabled",
    entityType: "user",
    entityId: targetId,
    reason: req.body.reason || (active ? "Account re-activated" : "Account disabled - all sessions terminated"),
    ipAddress: req.ip
  });

  res.json({
    success: true,
    message: `User ${active ? "activated" : "disabled"}. ${!active ? "All active sessions terminated." : ""}`
  });
});

// 6. Reset staff password by manager
usersRouter.post("/:id/reset-password", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const targetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { newPassword } = req.body;

  const passCheck = validateStrongPassword(newPassword);
  if (!passCheck.valid) {
    return res.status(400).json({ error: passCheck.reason });
  }

  const target = db.findUserById(targetId);
  if (!target) return res.status(404).json({ error: "User not found" });

  const passwordHash = await hashPassword(newPassword);

  db.updateUser(targetId, {
    password_hash: passwordHash,
    must_change_password: true,
    failed_login_count: 0,
    locked_until: null
  });

  // Revoke all active sessions so the user must log in with the new password
  db.revokeUserSessions(targetId);

  logAudit({
    userId: req.user!.id,
    action: "user:password_reset",
    entityType: "user",
    entityId: targetId,
    reason: "Manager password reset with forced change on next login",
    ipAddress: req.ip
  });

  res.json({ success: true, message: "Password reset successfully. All active sessions terminated." });
});
