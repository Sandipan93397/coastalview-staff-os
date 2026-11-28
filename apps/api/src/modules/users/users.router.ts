import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import { db } from "../../db/client.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { PermissionCode } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";

export const usersRouter = Router();

// List users (Manager/Owner only)
usersRouter.get("/", requireAuth, requirePermission(PermissionCode.USERS_VIEW), (req: Request, res: Response) => {
  const allUsers = db.getUsers();
  const allRoles = db.getRoles();
  const roleMap = new Map(allRoles.map(r => [r.id, r.name]));

  const result = allUsers.map(u => ({
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    roleId: u.role_id,
    role: roleMap.get(u.role_id) || "unknown",
    isActive: u.is_active,
    totpEnabled: u.totp_enabled,
    createdAt: u.created_at
  }));

  res.json({ users: result });
});

// Revoke user session or deactivate user
usersRouter.patch("/:id/status", requireAuth, requirePermission(PermissionCode.USERS_MANAGE), (req: Request, res: Response) => {
  const targetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { isActive } = req.body;

  const target = db.findUserById(targetId);
  if (!target) {
    return res.status(404).json({ error: "User not found" });
  }

  db.updateUser(targetId, {
    is_active: Boolean(isActive)
  });

  if (!isActive) {
    db.revokeUserSessions(targetId);
  }

  logAudit({
    userId: req.user?.id,
    action: "user:status_change",
    entityType: "user",
    entityId: targetId,
    beforeState: { isActive: target.is_active },
    afterState: { isActive: Boolean(isActive) },
    reason: req.body.reason || "Administrative status toggle",
    ipAddress: req.ip
  });

  res.json({ success: true, message: `User status updated to ${isActive ? "active" : "inactive"}` });
});

// Reset password by manager
usersRouter.post("/:id/reset-password", requireAuth, requirePermission(PermissionCode.USERS_MANAGE), async (req: Request, res: Response) => {
  const targetId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { newPassword } = req.body;

  if (!newPassword || newPassword.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }

  const target = db.findUserById(targetId);
  if (!target) {
    return res.status(404).json({ error: "User not found" });
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);

  db.updateUser(targetId, {
    password_hash: passwordHash,
    failed_login_count: 0,
    locked_until: null
  });

  db.revokeUserSessions(targetId);

  logAudit({
    userId: req.user?.id,
    action: "user:password_reset",
    entityType: "user",
    entityId: targetId,
    reason: "Manager password reset",
    ipAddress: req.ip
  });

  res.json({ success: true, message: "Password reset successfully. Sessions revoked." });
});
