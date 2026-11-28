import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { authenticator } from "otplib";
import { db } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";
import { requireAuth } from "../../middleware/auth.js";
import { LoginInputSchema } from "@coastal-view/shared";

export const authRouter = Router();

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

authRouter.post("/login", async (req: Request, res: Response) => {
  const ipAddress = req.ip || req.socket.remoteAddress || "unknown";
  const userAgent = req.headers["user-agent"] || "unknown";

  const parseResult = LoginInputSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res.status(400).json({ error: "Invalid login credentials format" });
  }

  const { email, password, totpCode } = parseResult.data;
  const user = db.findUserByEmail(email);
  const now = new Date();

  if (!user) {
    db.insertLoginAttempt({
      id: crypto.randomUUID(),
      email,
      ip_address: ipAddress,
      success: false,
      failure_reason: "User not found",
      attempted_at: now.toISOString()
    });

    return res.status(401).json({ error: "Invalid email or password" });
  }

  // Check lockout
  if (user.locked_until && new Date(user.locked_until) > now) {
    const remainingMins = Math.ceil((new Date(user.locked_until).getTime() - now.getTime()) / 60000);
    return res.status(403).json({
      error: `Account is temporarily locked. Try again in ${remainingMins} minute(s).`
    });
  }

  // Verify password
  const isPasswordValid = await bcrypt.compare(password, user.password_hash);
  if (!isPasswordValid) {
    const failedCount = user.failed_login_count + 1;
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
      email,
      ip_address: ipAddress,
      success: false,
      failure_reason: "Invalid password",
      attempted_at: now.toISOString()
    });

    return res.status(401).json({
      error: failedCount >= MAX_FAILED_ATTEMPTS
        ? `Account locked due to repeated failures. Try again in ${LOCKOUT_MINUTES} minutes.`
        : "Invalid email or password"
    });
  }

  // Check 2FA
  if (user.totp_enabled && user.totp_secret) {
    if (!totpCode) {
      return res.status(200).json({
        require2FA: true,
        message: "2FA TOTP verification code required"
      });
    }

    const isTotpValid = authenticator.verify({
      token: totpCode,
      secret: user.totp_secret
    });

    if (!isTotpValid) {
      db.insertLoginAttempt({
        id: crypto.randomUUID(),
        email,
        ip_address: ipAddress,
        success: false,
        failure_reason: "Invalid TOTP code",
        attempted_at: now.toISOString()
      });

      return res.status(401).json({ error: "Invalid 2FA authentication code" });
    }
  }

  // Reset failure count upon success
  db.updateUser(user.id, {
    failed_login_count: 0,
    locked_until: null
  });

  // Create session
  const sessionToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(sessionToken).digest("hex");
  const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(); // 7 days

  const sessionId = "sess_" + crypto.randomUUID();
  db.insertSession({
    id: sessionId,
    user_id: user.id,
    token_hash: tokenHash,
    user_agent: userAgent,
    ip_address: ipAddress,
    is_revoked: false,
    expires_at: expiresAt,
    created_at: now.toISOString(),
    last_active_at: now.toISOString()
  });

  db.insertLoginAttempt({
    id: crypto.randomUUID(),
    email,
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

  // Set secure cookie
  res.cookie("coastal_session", sessionToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: "/"
  });

  const role = db.findRoleById(user.role_id);

  res.json({
    success: true,
    user: {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      role: role?.name,
      totpEnabled: user.totp_enabled
    }
  });
});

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

authRouter.get("/me", requireAuth, (req: Request, res: Response) => {
  res.json({
    user: req.user
  });
});
