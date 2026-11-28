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

  const now = new Date().toISOString();
  if (session.expires_at < now) {
    db.revokeSession(session.id);
    return res.status(401).json({ error: "Session expired" });
  }

  const user = db.findUserById(session.user_id);
  if (!user || !user.is_active) {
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

  session.last_active_at = now;
  next();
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
