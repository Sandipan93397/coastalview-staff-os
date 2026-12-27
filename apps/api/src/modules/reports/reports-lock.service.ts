import crypto from "crypto";
import { Request, Response, NextFunction } from "express";
import { authenticator } from "otplib";
import { ReportsLockSettingsDTO, ReportsLockStatusDTO } from "@coastal-view/shared";
import { db, LocalJsonDb } from "../../db/client.js";
import { config } from "../../config/env.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { logAudit } from "../audit/audit.service.js";
import { mailProvider } from "../email/nodemailer.provider.js";
import { maskEmail, sanitizeErrorSummary } from "../email/masking.util.js";
import { validateAndDetectEmailTypo } from "../email/typo-detector.util.js";
import { decryptTotpSecret, verifyPassword } from "../../utils/password.js";
import { MailProvider } from "../email/mail-provider.interface.js";

const SETTINGS_KEY = "reports_lock_settings";
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_REQUESTS_PER_WINDOW = 5;
const MAX_OTP_ATTEMPTS = 5;

export function getDefaultReportsLockEnabled(nodeEnv: string = config.NODE_ENV): boolean {
  return nodeEnv !== "test";
}

function getActiveOwnerEmail(customDb: LocalJsonDb): string {
  const roles = customDb.getRoles();
  const ownerRoleIds = new Set(roles.filter(r => r.name === "owner").map(r => r.id));
  const owner = customDb.getUsers().find(u => u.is_active !== false && ownerRoleIds.has(u.role_id));
  return owner?.email ? String(owner.email).trim() : "";
}

function resolveDefaultOwnerEmail(customDb: LocalJsonDb): string {
  const envEmail = String(config.REPORTS_OWNER_EMAIL || "").trim();
  const dbOwnerEmail = getActiveOwnerEmail(customDb);
  if (envEmail) return envEmail;
  if (dbOwnerEmail) return dbOwnerEmail;
  return "";
}

export function getReportsLockSettings(customDb: LocalJsonDb = db): ReportsLockSettingsDTO {
  const raw = customDb.getSettingValue<any>(SETTINGS_KEY, null);
  let parsed: Partial<ReportsLockSettingsDTO> = {};
  if (typeof raw === "string" && raw.trim()) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = {};
    }
  } else if (raw && typeof raw === "object") {
    parsed = raw;
  }

  const configuredEmail =
    typeof parsed.ownerEmail === "string" && parsed.ownerEmail.trim()
      ? parsed.ownerEmail.trim()
      : resolveDefaultOwnerEmail(customDb);

  const rawDuration = Number(parsed.unlockDurationMinutes);
  const unlockDurationMinutes =
    Number.isFinite(rawDuration) && rawDuration >= 1
      ? Math.min(480, Math.round(rawDuration))
      : 15;

  return {
    enabled:
      typeof parsed.enabled === "boolean"
        ? parsed.enabled
        : getDefaultReportsLockEnabled(),
    channel: "gmail",
    ownerEmail: configuredEmail,
    unlockDurationMinutes,
    requireOtpForOwnerToo:
      typeof parsed.requireOtpForOwnerToo === "boolean"
        ? parsed.requireOtpForOwnerToo
        : true
  };
}

export async function verifyOwnerAuthForLockSettings(
  userId: string,
  authInput: { currentPassword?: string; totpCode?: string },
  customDb: LocalJsonDb = db
): Promise<{ ok: boolean; error?: string }> {
  const user = customDb.findUserById(userId);
  if (!user || user.is_active === false) {
    return { ok: false, error: "Owner account not found." };
  }

  const totp = String(authInput.totpCode || "").trim();
  if (user.totp_enabled && totp) {
    const secret = decryptTotpSecret(user.totp_secret);
    if (secret && /^\d{6}$/.test(totp) && authenticator.check(totp, secret)) {
      return { ok: true };
    }
    return { ok: false, error: "Invalid 6-digit 2FA TOTP code." };
  }

  const pwd = String(authInput.currentPassword || "");
  if (pwd && (await verifyPassword(user.password_hash, pwd))) {
    return { ok: true };
  }

  return {
    ok: false,
    error: user.totp_enabled
      ? "Enter your Owner password or 6-digit 2FA TOTP code to change Reports Security Lock settings."
      : "Enter your Owner password to change Reports Security Lock settings."
  };
}

export function updateReportsLockSettings(
  patch: Partial<ReportsLockSettingsDTO>,
  actorId: string,
  customDb: LocalJsonDb = db
): { success: boolean; settings?: ReportsLockSettingsDTO; error?: string } {
  const before = getReportsLockSettings(customDb);
  let nextEmail = before.ownerEmail;

  if (patch.ownerEmail !== undefined) {
    const trimmed = String(patch.ownerEmail || "").trim();
    if (!trimmed) {
      return { success: false, error: "Owner Gmail address is required." };
    }
    const validation = validateAndDetectEmailTypo(trimmed);
    if (!validation.isValid) {
      return { success: false, error: validation.error || "Invalid Owner email address." };
    }
    nextEmail = validation.cleanedEmail;
  }

  const duration =
    patch.unlockDurationMinutes !== undefined
      ? Math.max(1, Math.min(480, Math.round(Number(patch.unlockDurationMinutes) || 15)))
      : before.unlockDurationMinutes;

  const next: ReportsLockSettingsDTO = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : before.enabled,
    channel: "gmail",
    ownerEmail: nextEmail,
    unlockDurationMinutes: duration,
    requireOtpForOwnerToo:
      patch.requireOtpForOwnerToo !== undefined
        ? Boolean(patch.requireOtpForOwnerToo)
        : before.requireOtpForOwnerToo
  };

  const now = new Date().toISOString();
  customDb.upsertSetting(SETTINGS_KEY, JSON.stringify(next), actorId, now);

  logAudit(
    {
      userId: actorId,
      action: "reports:lock_settings_updated",
      entityType: "reports_lock_settings",
      entityId: SETTINGS_KEY,
      beforeState: { ...before, ownerEmail: maskEmail(before.ownerEmail) },
      afterState: { ...next, ownerEmail: maskEmail(next.ownerEmail) },
      ipAddress: null
    },
    customDb
  );

  return { success: true, settings: next };
}

function ensureLockCollections(customDb: LocalJsonDb) {
  if (!customDb.data.reportsOtpChallenges) customDb.data.reportsOtpChallenges = [];
  if (!customDb.data.reportsUnlockSessions) customDb.data.reportsUnlockSessions = [];
}

function pruneExpiredRecords(customDb: LocalJsonDb, nowMs: number) {
  ensureLockCollections(customDb);
  const cutoffMs = nowMs - 24 * 60 * 60 * 1000;
  customDb.data.reportsUnlockSessions = customDb.data.reportsUnlockSessions!.filter(
    r => new Date(r.unlocked_until).getTime() > nowMs
  );
  customDb.data.reportsOtpChallenges = customDb.data.reportsOtpChallenges!.filter(
    c => new Date(c.created_at).getTime() > cutoffMs
  );
}

function hashOtp(salt: string, code: string): string {
  return crypto.createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

export function getReportsLockStatus(
  req: Request,
  customDb: LocalJsonDb = db,
  nowMs: number = Date.now()
): ReportsLockStatusDTO {
  ensureLockCollections(customDb);
  const settings = getReportsLockSettings(customDb);
  const sessionId = req.user?.sessionId || "";
  const userId = req.user?.id || "";

  let unlockedUntil: string | null = null;
  let locked = settings.enabled;

  if (!settings.enabled) {
    locked = false;
  } else if (req.user?.role === "owner" && !settings.requireOtpForOwnerToo) {
    locked = false;
  } else if (sessionId && userId) {
    const session = customDb.data.userSessions.find(s => s.id === sessionId && !s.is_revoked);
    const unlockRec = session
      ? customDb.data.reportsUnlockSessions!.find(
          r =>
            r.session_id === sessionId &&
            r.user_id === userId &&
            new Date(r.unlocked_until).getTime() > nowMs
        )
      : undefined;
    if (unlockRec) {
      locked = false;
      unlockedUntil = unlockRec.unlocked_until;
    }
  }

  const activeChallenge = sessionId
    ? customDb.data.reportsOtpChallenges!
        .filter(
          c =>
            c.session_id === sessionId &&
            c.requested_by_user_id === userId &&
            !c.consumed_at &&
            !c.invalidated_at &&
            new Date(c.expires_at).getTime() > nowMs
        )
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0]
    : undefined;

  return {
    enabled: settings.enabled,
    locked,
    unlockedUntil,
    channel: settings.channel,
    maskedDestination: settings.ownerEmail ? maskEmail(settings.ownerEmail) : "Not configured",
    hasActiveChallenge: Boolean(activeChallenge),
    challengeExpiresAt: activeChallenge?.expires_at || null,
    resendAvailableAt: activeChallenge?.resend_available_at || null
  };
}

export function requireReportsUnlocked(req: Request, res: Response, next: NextFunction) {
  const status = getReportsLockStatus(req, db, Date.now());
  if (!status.locked) {
    return next();
  }
  return res.status(423).json({
    error: "Reports section is locked. Enter the one-time password sent to the Owner's Gmail.",
    code: "REPORTS_LOCKED",
    requiresOtp: true,
    lockStatus: status
  });
}

function renderReportsOtpEmail(params: {
  otp: string;
  hotelName: string;
  requestedByName: string;
  requestedByRole: string;
  expiresMinutes: number;
  unlockDurationMinutes: number;
}): { subject: string; html: string; text: string } {
  const timestampIst = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true
  });

  const esc = (s: string) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  const subject = `${params.hotelName} — Reports Unlock One-Time Password`;
  const text = [
    `${params.hotelName} — Reports Access Verification`,
    ``,
    `Your One-Time Password (OTP): ${params.otp}`,
    ``,
    `Requested by: ${params.requestedByName} (${params.requestedByRole})`,
    `Time (IST): ${timestampIst}`,
    `Valid for: ${params.expiresMinutes} minutes (unlocks session for ${params.unlockDurationMinutes} minutes).`,
    ``,
    `If you did not expect this request, DO NOT share this code with anyone.`
  ].join("\n");

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e1d8c6;border-radius:12px;background:#ffffff;color:#1b2a22;">
      <div style="font-size:12px;font-weight:700;color:#14307a;text-transform:uppercase;letter-spacing:0.06em;">
        ${esc(params.hotelName)}
      </div>
      <h2 style="margin:8px 0 12px;color:#14307a;font-size:20px;">Reports Unlock Verification</h2>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.5;">
        Someone requested access to the locked <strong>Reports</strong> section. Use the one-time password below to unlock this session:
      </p>
      <div style="background:#f3ece0;border:2px dashed #14307a;border-radius:10px;padding:18px;text-align:center;margin:18px 0;">
        <div style="font-size:11px;font-weight:700;color:#6b7468;text-transform:uppercase;margin-bottom:6px;">
          One-Time Password (OTP)
        </div>
        <div style="font-size:34px;font-weight:900;letter-spacing:8px;color:#14307a;font-family:monospace;">
          ${esc(params.otp)}
        </div>
      </div>
      <div style="font-size:13px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:8px;padding:12px;margin-bottom:16px;">
        <div><strong>Requested by:</strong> ${esc(params.requestedByName)} (${esc(params.requestedByRole)})</div>
        <div><strong>Time (IST):</strong> ${esc(timestampIst)}</div>
        <div><strong>Code expiry:</strong> ${params.expiresMinutes} minutes</div>
        <div><strong>Session unlock window:</strong> ${params.unlockDurationMinutes} minutes</div>
      </div>
      <p style="margin:0;font-size:12px;color:#b91c1c;font-weight:600;">
        Security notice: Never share this OTP unless you intend to grant Reports access to the person requesting it.
      </p>
    </div>
  `;

  return { subject, html, text };
}

export async function requestReportsUnlockOtp(
  req: Request,
  options?: {
    customDb?: LocalJsonDb;
    nowMs?: number;
    mailer?: Pick<MailProvider, "isConfigured" | "sendMail">;
    testOtpObserver?: (otp: string, to: string) => void;
  }
): Promise<{
  statusCode: number;
  body: Record<string, any>;
}> {
  const customDb = options?.customDb || db;
  const nowMs = options?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const mailer = options?.mailer || mailProvider;

  if (!req.user?.sessionId || !req.user?.id) {
    return { statusCode: 401, body: { error: "Authentication required." } };
  }

  pruneExpiredRecords(customDb, nowMs);
  const settings = getReportsLockSettings(customDb);

  if (!settings.enabled) {
    return {
      statusCode: 200,
      body: {
        success: true,
        alreadyUnlocked: true,
        lockStatus: getReportsLockStatus(req, customDb, nowMs)
      }
    };
  }

  const targetEmail = String(settings.ownerEmail || "").trim();
  const emailCheck = validateAndDetectEmailTypo(targetEmail);
  if (!targetEmail || !emailCheck.isValid) {
    return {
      statusCode: 400,
      body: { error: "Owner Gmail address is not configured. Ask the Owner to configure it in Settings." }
    };
  }

  if (config.NODE_ENV !== "test") {
    if (!mailer.isConfigured()) {
      return {
        statusCode: 503,
        body: { error: "Gmail SMTP is not configured on the server; cannot send OTP." }
      };
    }
    if (config.EMAIL_DRY_RUN && mailer === mailProvider) {
      return {
        statusCode: 503,
        body: { error: "Email sending is currently in dry-run mode; disable EMAIL_DRY_RUN to deliver live OTPs." }
      };
    }
  }

  // Enforce 30s resend cooldown for this session
  const activeForSession = customDb.data.reportsOtpChallenges!.filter(
    c =>
      c.session_id === req.user!.sessionId &&
      c.requested_by_user_id === req.user!.id &&
      !c.consumed_at &&
      !c.invalidated_at &&
      new Date(c.expires_at).getTime() > nowMs
  );
  const latestActive = activeForSession.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  )[0];
  if (latestActive && new Date(latestActive.resend_available_at).getTime() > nowMs) {
    const waitSec = Math.ceil((new Date(latestActive.resend_available_at).getTime() - nowMs) / 1000);
    return {
      statusCode: 429,
      body: {
        error: `Please wait ${waitSec}s before requesting another OTP.`,
        retryAfterSec: waitSec
      }
    };
  }

  // Enforce max requests per 15-minute window for this session
  const recentRequests = customDb.data.reportsOtpChallenges!.filter(
    c =>
      c.session_id === req.user!.sessionId &&
      nowMs - new Date(c.created_at).getTime() < RATE_LIMIT_WINDOW_MS
  );
  if (recentRequests.length >= MAX_REQUESTS_PER_WINDOW) {
    return {
      statusCode: 429,
      body: {
        error: "Too many OTP requests in a short window. Please wait a few minutes and try again."
      }
    };
  }

  // Invalidate any previous active challenge for this session
  for (const old of activeForSession) {
    old.invalidated_at = nowIso;
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString("hex");
  const codeHash = hashOtp(salt, otp);
  const expiresAt = new Date(nowMs + OTP_TTL_MS).toISOString();
  const resendAvailableAt = new Date(nowMs + RESEND_COOLDOWN_MS).toISOString();
  const maskedDest = maskEmail(emailCheck.cleanedEmail);

  const challenge = {
    id: "rotp_" + crypto.randomUUID(),
    session_id: req.user.sessionId,
    requested_by_user_id: req.user.id,
    channel: "gmail",
    destination_masked: maskedDest,
    code_hash: codeHash,
    salt,
    attempts: 0,
    max_attempts: MAX_OTP_ATTEMPTS,
    expires_at: expiresAt,
    resend_available_at: resendAvailableAt,
    consumed_at: null,
    invalidated_at: null,
    created_at: nowIso
  };

  const hotelName = String(customDb.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's"));
  const emailContent = renderReportsOtpEmail({
    otp,
    hotelName,
    requestedByName: req.user.fullName || req.user.username,
    requestedByRole: req.user.role,
    expiresMinutes: Math.round(OTP_TTL_MS / 60000),
    unlockDurationMinutes: settings.unlockDurationMinutes
  });

  if (options?.testOtpObserver) {
    options.testOtpObserver(otp, emailCheck.cleanedEmail);
  }

  const sendRes = await mailer.sendMail({
    to: emailCheck.cleanedEmail,
    subject: emailContent.subject,
    html: emailContent.html,
    text: emailContent.text
  });

  if (!sendRes.success) {
    const safeErr = sanitizeErrorSummary(sendRes.error || "SMTP delivery failed");
    logAudit(
      {
        userId: req.user.id,
        action: "reports:otp_send_failed",
        entityType: "reports_otp",
        entityId: challenge.id,
        reason: safeErr,
        afterState: { destination: maskedDest },
        ipAddress: req.ip
      },
      customDb
    );
    return {
      statusCode: 502,
      body: { error: `Could not send OTP to Owner Gmail (${safeErr}).` }
    };
  }

  customDb.data.reportsOtpChallenges!.push(challenge);
  customDb.save();

  logAudit(
    {
      userId: req.user.id,
      action: "reports:otp_requested",
      entityType: "reports_otp",
      entityId: challenge.id,
      afterState: { channel: "gmail", destination: maskedDest, expiresAt },
      ipAddress: req.ip
    },
    customDb
  );

  await flushPostgresWrites(customDb, { timeoutMs: 2_000 }).catch(() => {});

  return {
    statusCode: 200,
    body: {
      success: true,
      message: `One-time password sent to Owner Gmail (${maskedDest}).`,
      maskedDestination: maskedDest,
      expiresAt,
      resendAvailableAt
    }
  };
}

export async function verifyReportsUnlockOtp(
  req: Request,
  rawOtp: unknown,
  options?: { customDb?: LocalJsonDb; nowMs?: number }
): Promise<{
  statusCode: number;
  body: Record<string, any>;
}> {
  const customDb = options?.customDb || db;
  const nowMs = options?.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (!req.user?.sessionId || !req.user?.id) {
    return { statusCode: 401, body: { error: "Authentication required." } };
  }

  const code = String(rawOtp || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(code)) {
    return { statusCode: 400, body: { error: "Enter the 6-digit OTP sent to the Owner's Gmail." } };
  }

  pruneExpiredRecords(customDb, nowMs);
  const settings = getReportsLockSettings(customDb);

  const challenge = customDb.data.reportsOtpChallenges!
    .filter(
      c =>
        c.session_id === req.user!.sessionId &&
        c.requested_by_user_id === req.user!.id &&
        !c.consumed_at &&
        !c.invalidated_at
    )
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0];

  if (!challenge) {
    return {
      statusCode: 400,
      body: { error: "No active OTP request found. Click 'Send OTP to Owner' first." }
    };
  }

  if (new Date(challenge.expires_at).getTime() <= nowMs) {
    challenge.invalidated_at = nowIso;
    customDb.save();
    return {
      statusCode: 400,
      body: { error: "OTP has expired. Please request a new code." }
    };
  }

  if (challenge.attempts >= challenge.max_attempts) {
    challenge.invalidated_at = nowIso;
    customDb.save();
    return {
      statusCode: 429,
      body: { error: "Too many incorrect OTP attempts. Please request a new code." }
    };
  }

  const expectedBuf = Buffer.from(challenge.code_hash, "hex");
  const actualBuf = Buffer.from(hashOtp(challenge.salt, code), "hex");
  const isMatch =
    expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

  if (!isMatch) {
    challenge.attempts += 1;
    const remaining = Math.max(0, challenge.max_attempts - challenge.attempts);
    if (remaining === 0) {
      challenge.invalidated_at = nowIso;
    }
    customDb.save();

    logAudit(
      {
        userId: req.user.id,
        action: "reports:unlock_failed",
        entityType: "reports_otp",
        entityId: challenge.id,
        afterState: { attempts: challenge.attempts, remaining },
        ipAddress: req.ip
      },
      customDb
    );

    return {
      statusCode: 401,
      body: {
        error:
          remaining > 0
            ? `Invalid OTP. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
            : "Invalid OTP. Maximum attempts reached; request a new OTP.",
        remainingAttempts: remaining
      }
    };
  }

  challenge.consumed_at = nowIso;
  const unlockedUntil = new Date(
    nowMs + settings.unlockDurationMinutes * 60 * 1000
  ).toISOString();

  customDb.data.reportsUnlockSessions = customDb.data.reportsUnlockSessions!.filter(
    r => r.session_id !== req.user!.sessionId
  );
  customDb.data.reportsUnlockSessions!.push({
    id: "rulk_" + crypto.randomUUID(),
    session_id: req.user.sessionId,
    user_id: req.user.id,
    unlocked_by_challenge_id: challenge.id,
    unlocked_until: unlockedUntil,
    created_at: nowIso
  });

  customDb.save();
  logAudit(
    {
      userId: req.user.id,
      action: "reports:unlocked",
      entityType: "reports_unlock",
      entityId: req.user.sessionId,
      afterState: { unlockedUntil, channel: "gmail" },
      ipAddress: req.ip
    },
    customDb
  );

  await flushPostgresWrites(customDb, { timeoutMs: 2_000 }).catch(() => {});

  return {
    statusCode: 200,
    body: {
      success: true,
      locked: false,
      unlockedUntil,
      lockStatus: getReportsLockStatus(req, customDb, nowMs)
    }
  };
}

export async function lockReportsForSession(
  req: Request,
  customDb: LocalJsonDb = db
): Promise<void> {
  if (!req.user?.sessionId) return;
  ensureLockCollections(customDb);
  const nowIso = new Date().toISOString();
  customDb.data.reportsUnlockSessions = customDb.data.reportsUnlockSessions!.filter(
    r => r.session_id !== req.user!.sessionId
  );
  for (const c of customDb.data.reportsOtpChallenges!) {
    if (c.session_id === req.user.sessionId && !c.consumed_at && !c.invalidated_at) {
      c.invalidated_at = nowIso;
    }
  }
  customDb.save();

  logAudit(
    {
      userId: req.user.id,
      action: "reports:locked",
      entityType: "reports_unlock",
      entityId: req.user.sessionId,
      ipAddress: req.ip
    },
    customDb
  );

  await flushPostgresWrites(customDb, { timeoutMs: 2_000 }).catch(() => {});
}
