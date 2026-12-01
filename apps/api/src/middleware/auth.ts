import { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { db } from "../db/client.js";
import { RoleName } from "@coastal-view/shared";

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  role: RoleName;
  permissions: string[];
  sessionId: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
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

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const sessionToken = req.cookies?.coastal_session;

  if (!sessionToken) {
    return res.status(401).json({ error: "Authentication required" });
  }

  const tokenHash = crypto.createHash("sha256").update(sessionToken).digest("hex");
  const session = db.findSessionByTokenHash(tokenHash);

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

  const permissions = db.getPermissionsForRole(role.id);

  req.user = {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    role: role.name as RoleName,
    permissions,
    sessionId: session.id
  };

  // Slide idle timeout window
  const timeouts = getRoleTimeouts(role.name as RoleName);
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
