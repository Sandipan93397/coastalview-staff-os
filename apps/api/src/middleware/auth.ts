import { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { db, UserRecord } from "../db/client.js";
import { isPostgresStoreEnabled, refreshAuthFromPostgres } from "../db/pg-store.js";
import { PermissionCode, RoleDefaultPermissions, RoleName } from "@coastal-view/shared";

export interface AuthenticatedUser {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: RoleName;
  leadCook: boolean;
  permissions: string[];
  sessionId: string;
  mustChangePassword: boolean;
  mustEnroll2FA: boolean;
  totpEnabled: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

const RECEPTION_DELEGATED_PERMISSIONS = new Set<string>([
  PermissionCode.CHECKIN_PERFORM,
  PermissionCode.CHECKOUT_PERFORM,
  PermissionCode.BILLING_SETTLE,
  PermissionCode.INVOICE_GENERATE,
  PermissionCode.ORDER_APPROVE,
  PermissionCode.RESERVATIONS_MANAGE,
  PermissionCode.ONLINE_BOOKINGS_MANAGE,
  PermissionCode.GUESTS_MANAGE
]);

export function needs2faEnrollment(user: Pick<UserRecord, "totp_enabled" | "require_2fa_setup">, roleName: RoleName): boolean {
  if (roleName !== "owner" && roleName !== "manager") return false;
  if (user.totp_enabled) return false;
  if (process.env.NODE_ENV === "test" && user.require_2fa_setup === false) return false;
  return true;
}

export function getRoleTimeouts(role: RoleName): { idleMs: number; absoluteMs: number } {
  switch (role) {
    case "owner":
    case "manager":
    case "reception":
      return { idleMs: 15 * 60 * 1000, absoluteMs: 12 * 60 * 60 * 1000 };
    case "waiter":
    case "housekeeping":
      return { idleMs: 45 * 60 * 1000, absoluteMs: 14 * 60 * 60 * 1000 };
    case "cook":
      return { idleMs: 8 * 60 * 60 * 1000, absoluteMs: 24 * 60 * 60 * 1000 };
    default:
      return { idleMs: 30 * 60 * 1000, absoluteMs: 12 * 60 * 60 * 1000 };
  }
}

function getEffectivePermissions(role: RoleName, roleId: string): string[] {
  let permissions = db.getPermissionsForRole(roleId);
  if (permissions.length === 0) {
    permissions = [...(RoleDefaultPermissions[role] || [])];
  }
  if (role === "manager") {
    const raw = db.getSettingValue<any>("manager_has_reception_permissions", "true");
    const enabled = !(raw === false || raw === "false");
    if (!enabled) {
      permissions = permissions.filter(p => !RECEPTION_DELEGATED_PERMISSIONS.has(p));
    }
  }
  return permissions;
}

const PASSWORD_CHANGE_ONLY_PATHS = new Set<string>([
  "/api/v1/auth/me",
  "/api/v1/auth/change-password",
  "/api/v1/auth/logout"
]);

const ENROLL_2FA_ONLY_PATHS = new Set<string>([
  "/api/v1/auth/me",
  "/api/v1/auth/logout",
  "/api/v1/auth/2fa/setup",
  "/api/v1/auth/2fa/verify-setup"
]);

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const sessionToken = req.cookies?.coastal_session;

  if (!sessionToken) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const tokenHash = crypto.createHash("sha256").update(sessionToken).digest("hex");
  let session = db.findSessionByTokenHash(tokenHash);

  if (!session && isPostgresStoreEnabled()) {
    await refreshAuthFromPostgres(db);
    session = db.findSessionByTokenHash(tokenHash);
  }

  if (!session) {
    return res.status(401).json({ error: "Invalid or revoked session" });
  }

  const now = new Date();
  const nowIso = now.toISOString();

  // Check absolute timeout
  if (session.expires_at < nowIso || (session.absolute_expires_at && session.absolute_expires_at < nowIso)) {
    db.revokeSession(session.id);
    return res.status(401).json({ error: "Session expired" });
  }

  // Check sliding idle timeout (exempt Android staff app: permanent until logout/delete)
  const isAndroidApp = session.user_agent?.includes("CoastalViewStaffApp") || false;
  if (!isAndroidApp && session.idle_expires_at && session.idle_expires_at < nowIso) {
    db.revokeSession(session.id);
    return res.status(401).json({ error: "Session expired due to inactivity" });
  }

  const user = db.findUserById(session.user_id);
  if (!user || !user.is_active) {
    db.revokeUserSessions(session.user_id);
    return res.status(401).json({ error: "User account deactivated" });
  }

  const role = db.findRoleById(user.role_id);
  if (!role) {
    return res.status(401).json({ error: "Invalid role assigned" });
  }

  const roleName = role.name as RoleName;
  const mustChangePassword = Boolean(user.must_change_password);
  const mustEnroll2FA = needs2faEnrollment(user, roleName);
  const fullPath = `${req.baseUrl || ""}${req.path || ""}`.replace(/\/+$/, "") || "/";

  if (mustChangePassword && !PASSWORD_CHANGE_ONLY_PATHS.has(fullPath)) {
    return res.status(403).json({
      error: "You must change your temporary password before opening any other screen.",
      code: "MUST_CHANGE_PASSWORD"
    });
  }

  if (!mustChangePassword && mustEnroll2FA && !ENROLL_2FA_ONLY_PATHS.has(fullPath)) {
    return res.status(403).json({
      error: "TOTP 2FA enrollment is required before accessing the system.",
      code: "MUST_ENROLL_2FA"
    });
  }

  const permissions = getEffectivePermissions(roleName, role.id);

  req.user = {
    id: user.id,
    username: user.username,
    email: user.email,
    fullName: user.full_name,
    role: roleName,
    leadCook: Boolean(user.lead_cook),
    permissions,
    sessionId: session.id,
    mustChangePassword,
    mustEnroll2FA,
    totpEnabled: Boolean(user.totp_enabled)
  };

  // Slide idle timeout window
  const timeouts = getRoleTimeouts(roleName);
  session.idle_expires_at = new Date(now.getTime() + timeouts.idleMs).toISOString();
  session.last_active_at = nowIso;
  next();
}

export function requireRole(allowedRoles: RoleName | RoleName[]) {
  const roles = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: "Authentication required" });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        error: "Forbidden",
        message: `This action is restricted to: ${roles.join(", ")}`
      });
    }
    next();
  };
}

export function requirePermission(permissionCode: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: "Authentication required" });
    }

    if (!req.user.permissions.includes(permissionCode)) {
      return res.status(403).json({
        error: "Forbidden",
        message: `Missing required permission: ${permissionCode}`
      });
    }

    next();
  };
}
