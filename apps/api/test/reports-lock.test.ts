import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import { authenticator } from "otplib";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { mailProvider } from "../src/modules/email/nodemailer.provider.js";
import { SendMailOptions } from "../src/modules/email/email.types.js";
import { encryptTotpSecret } from "../src/utils/password.js";
import { parseBashEnvFile } from "../src/config/env.js";
import {
  getDefaultReportsLockEnabled,
  getReportsLockSettings,
  requestReportsUnlockOtp,
  verifyReportsUnlockOtp
} from "../src/modules/reports/reports-lock.service.js";

function extractSixDigitOtp(mail: SendMailOptions): string {
  const match = String(mail.text || "").match(/\b(\d{6})\b/);
  if (!match) {
    throw new Error("Expected 6-digit OTP in email text body");
  }
  return match[1];
}

describe("Reports Lock & Owner Gmail OTP Gate", () => {
  let ownerCookie: string[];
  let managerCookie: string[];
  let receptionCookie: string[];
  let waiterCookie: string[];
  const capturedMails: SendMailOptions[] = [];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    const [ownerRes, mgrRes, recRes, waiterRes] = await Promise.all([
      request(app)
        .post("/api/v1/auth/login")
        .send({ email: "owner@coastalview.local", password: "Owner@123456" }),
      request(app)
        .post("/api/v1/auth/login")
        .send({ email: "manager@coastalview.local", password: "Manager@123456" }),
      request(app)
        .post("/api/v1/auth/login")
        .send({ email: "reception@coastalview.local", password: "Staff@123456" }),
      request(app)
        .post("/api/v1/auth/login")
        .send({ email: "waiter@coastalview.local", password: "Staff@123456" })
    ]);

    expect(ownerRes.status).toBe(200);
    expect(mgrRes.status).toBe(200);
    expect(recRes.status).toBe(200);
    expect(waiterRes.status).toBe(200);

    ownerCookie = ownerRes.headers["set-cookie"];
    managerCookie = mgrRes.headers["set-cookie"];
    receptionCookie = recRes.headers["set-cookie"];
    waiterCookie = waiterRes.headers["set-cookie"];

    vi.spyOn(mailProvider, "sendMail").mockImplementation(async (opts: SendMailOptions) => {
      capturedMails.push(opts);
      return { success: true, messageId: `mock-otp-${capturedMails.length}` };
    });
  });

  beforeEach(() => {
    capturedMails.length = 0;
  });

  afterAll(() => {
    vi.restoreAllMocks();
    db.reset();
  });

  it("1. Defaults to enabled in non-test environments and disabled only in test mode", () => {
    expect(getDefaultReportsLockEnabled("production")).toBe(true);
    expect(getDefaultReportsLockEnabled("development")).toBe(true);
    expect(getDefaultReportsLockEnabled("test")).toBe(false);
    expect(getReportsLockSettings(db).enabled).toBe(false);
  });

  it("2. Blocks PUT /api/v1/settings tamper attempts & restricts lock-settings to Owner", async () => {
    const tamperRes1 = await request(app)
      .put("/api/v1/settings")
      .set("Cookie", managerCookie)
      .send({
        settings: { reports_lock_settings: JSON.stringify({ enabled: false }) },
        reason: "tamper attempt"
      });
    expect(tamperRes1.status).toBe(403);

    const tamperRes2 = await request(app)
      .put("/api/v1/settings")
      .set("Cookie", ownerCookie)
      .send({
        settings: {
          reports_lock_settings: { enabled: false },
          reports_unlock_sessions: []
        },
        reason: "tamper attempt"
      });
    expect(tamperRes2.status).toBe(403);

    const mgrGet = await request(app)
      .get("/api/v1/reports/lock-settings")
      .set("Cookie", managerCookie);
    expect(mgrGet.status).toBe(403);

    const mgrPut = await request(app)
      .put("/api/v1/reports/lock-settings")
      .set("Cookie", managerCookie)
      .send({ enabled: false });
    expect(mgrPut.status).toBe(403);
  });

  it("3. Owner must re-authenticate (password or TOTP) to update Reports Lock settings", async () => {
    const missingAuth = await request(app)
      .put("/api/v1/reports/lock-settings")
      .set("Cookie", ownerCookie)
      .send({
        enabled: true,
        ownerEmail: "owner.verified@gmail.com",
        unlockDurationMinutes: 15,
        requireOtpForOwnerToo: true
      });
    expect(missingAuth.status).toBe(401);

    const wrongPwd = await request(app)
      .put("/api/v1/reports/lock-settings")
      .set("Cookie", ownerCookie)
      .send({
        enabled: true,
        ownerEmail: "owner.verified@gmail.com",
        currentPassword: "WrongPassword!"
      });
    expect(wrongPwd.status).toBe(401);

    const validPwd = await request(app)
      .put("/api/v1/reports/lock-settings")
      .set("Cookie", ownerCookie)
      .send({
        enabled: true,
        ownerEmail: "owner.verified@gmail.com",
        unlockDurationMinutes: 15,
        requireOtpForOwnerToo: true,
        currentPassword: "Owner@123456"
      });
    expect(validPwd.status).toBe(200);
    expect(validPwd.body.settings).toMatchObject({
      enabled: true,
      channel: "gmail",
      ownerEmail: "owner.verified@gmail.com",
      unlockDurationMinutes: 15,
      requireOtpForOwnerToo: true
    });

    // Also verify 6-digit TOTP authorization works for Owner when 2FA is enabled
    const ownerUser = db.findUserByEmail("owner@coastalview.local");
    expect(ownerUser).toBeDefined();
    const rawTotpSecret = authenticator.generateSecret();
    ownerUser!.totp_secret = encryptTotpSecret(rawTotpSecret);
    ownerUser!.totp_enabled = true;
    db.save();

    const totpCode = authenticator.generate(rawTotpSecret);
    const validTotp = await request(app)
      .put("/api/v1/reports/lock-settings")
      .set("Cookie", ownerCookie)
      .send({
        unlockDurationMinutes: 20,
        totpCode
      });
    expect(validTotp.status).toBe(200);
    expect(validTotp.body.settings.unlockDurationMinutes).toBe(20);

    // Restore owner 2FA state
    ownerUser!.totp_secret = null;
    ownerUser!.totp_enabled = false;
    db.save();
  });

  it("4. Returns 423 REPORTS_LOCKED across JSON, CSV, PDF, register, tax-treatment, and backup endpoints when locked", async () => {
    const todayStr = new Date().toISOString().split("T")[0];

    // Waiter still gets 403 RBAC (no REPORTS_VIEW permission)
    const waiterRes = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", waiterCookie);
    expect(waiterRes.status).toBe(403);

    // Reception / Manager / Owner all get 423 when lock is enabled & requireOtpForOwnerToo is true
    const lockedEndpoints = [
      `/api/v1/reports/daily-flash?date=${todayStr}`,
      "/api/v1/reports/gst-compliance?startDate=2026-01-01&endDate=2026-12-31",
      "/api/v1/reports/gst-compliance/export-csv?startDate=2026-01-01&endDate=2026-12-31",
      "/api/v1/reports/gst-compliance/export-pdf?startDate=2026-01-01&endDate=2026-12-31",
      "/api/v1/reports/checkout-invoices",
      "/api/v1/reports/guest-register",
      "/api/v1/reports/hourly-stays/export-pdf",
      `/api/v1/reports/tax-treatment-summary?fromDate=${todayStr}&toDate=${todayStr}`,
      "/api/v1/reports/backups",
      "/api/v1/reports/pnl",
      "/api/v1/reports/pnl/export-csv",
      "/api/v1/reports/pnl/export-pdf",
      "/api/v1/expenses/pnl",
      "/api/v1/expenses/gst-summary/export-csv",
      "/api/v1/expenses/gst-summary/export-pdf"
    ];

    // Expense-only summary remains accessible when Reports is locked, with sales/GST/profit masked
    const expSummaryRes = await request(app)
      .get("/api/v1/expenses/summary")
      .set("Cookie", managerCookie);
    expect(expSummaryRes.status).toBe(200);
    expect(expSummaryRes.body.summary.masked).toEqual({
      monthlyRevenue: "XXXXX",
      netProfitLoss: "XXXXX",
      netGstPayable: "XXXXX"
    });
    expect(expSummaryRes.body.summary.revenue).toBeUndefined();
    expect(expSummaryRes.body.summary.gstSummary).toBeUndefined();

    for (const endpoint of lockedEndpoints) {
      const res = await request(app).get(endpoint).set("Cookie", managerCookie);
      expect(res.status, `Expected 423 on ${endpoint}`).toBe(423);
      expect(res.body.code).toBe("REPORTS_LOCKED");
      expect(res.body.requiresOtp).toBe(true);
    }

    const ownerBlocked = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", ownerCookie);
    expect(ownerBlocked.status).toBe(423);
    expect(ownerBlocked.body.code).toBe("REPORTS_LOCKED");

    const recBlocked = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", receptionCookie);
    expect(recBlocked.status).toBe(423);

    const statusRes = await request(app)
      .get("/api/v1/reports/lock-status")
      .set("Cookie", managerCookie);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.enabled).toBe(true);
    expect(statusRes.body.locked).toBe(true);
    expect(statusRes.body.channel).toBe("gmail");
    expect(statusRes.body.maskedDestination).not.toContain("owner.verified@gmail.com");
    expect(statusRes.body.maskedDestination).toContain("@gmail.com");
  });

  it("5. Sends 6-digit OTP strictly to server-configured Owner Gmail, ignores client email overrides, and enforces cooldown/attempts", async () => {
    // Attacker tries to override destination email in request body
    const reqRes = await request(app)
      .post("/api/v1/reports/unlock/request-otp")
      .set("Cookie", managerCookie)
      .send({ to: "attacker@gmail.com", ownerEmail: "attacker@gmail.com" });

    expect(reqRes.status).toBe(200);
    expect(reqRes.body.success).toBe(true);
    expect(capturedMails.length).toBe(1);
    expect(capturedMails[0].to).toBe("owner.verified@gmail.com");
    expect(capturedMails[0].subject).toContain("One-Time Password");

    const realOtp = extractSixDigitOtp(capturedMails[0]);
    const serializedRes = JSON.stringify(reqRes.body);
    expect(serializedRes).not.toContain(realOtp);
    expect(serializedRes).not.toContain("owner.verified@gmail.com");

    // 30-second resend cooldown triggers 429
    const immediateResend = await request(app)
      .post("/api/v1/reports/unlock/request-otp")
      .set("Cookie", managerCookie);
    expect(immediateResend.status).toBe(429);
    expect(immediateResend.body.retryAfterSec).toBeGreaterThan(0);

    // 5 failed OTP attempts lock/invalidate the challenge
    const wrongOtp = realOtp === "000000" ? "111111" : "000000";
    for (let i = 1; i <= 5; i++) {
      const badRes = await request(app)
        .post("/api/v1/reports/unlock/verify-otp")
        .set("Cookie", managerCookie)
        .send({ otp: wrongOtp });
      expect(badRes.status).toBe(401);
      expect(badRes.body.remainingAttempts).toBe(5 - i);
    }

    // Even using the real OTP after 5 failed attempts must fail because challenge is invalidated
    const afterLockout = await request(app)
      .post("/api/v1/reports/unlock/verify-otp")
      .set("Cookie", managerCookie)
      .send({ otp: realOtp });
    expect(afterLockout.status).toBe(400);
  });

  it("6. Enforces 5-minute OTP expiry and 15-minute request rate limit", async () => {
    const fakeReq = {
      user: {
        id: "usr_reception",
        sessionId: "sess_unit_expiry_test",
        role: "reception",
        fullName: "Siddharth Roy",
        username: "reception"
      },
      ip: "127.0.0.1"
    } as any;

    db.data.userSessions.push({
      id: "sess_unit_expiry_test",
      user_id: "usr_reception",
      device_key: "test-device",
      user_agent: "vitest",
      ip_address: "127.0.0.1",
      is_revoked: false,
      last_seen_at: new Date().toISOString(),
      created_at: new Date().toISOString()
    });

    const t0 = Date.now();
    let observedOtp = "";
    const fakeMailer = {
      isConfigured: () => true,
      sendMail: async () => ({ success: true, messageId: "unit-1" })
    };

    const req1 = await requestReportsUnlockOtp(fakeReq, {
      customDb: db,
      nowMs: t0,
      mailer: fakeMailer,
      testOtpObserver: (otp) => {
        observedOtp = otp;
      }
    });
    expect(req1.statusCode).toBe(200);
    expect(observedOtp).toMatch(/^\d{6}$/);

    // Expired at +5 min 1 sec
    const expVerify = await verifyReportsUnlockOtp(fakeReq, observedOtp, {
      customDb: db,
      nowMs: t0 + 5 * 60 * 1000 + 1000
    });
    expect(expVerify.statusCode).toBe(400);
    expect(expVerify.body.error).toContain("expired");

    // 4 more requests spaced 31s apart succeed (total 5 in 15 min), then 6th triggers 429 rate limit
    for (let k = 1; k <= 4; k++) {
      const resK = await requestReportsUnlockOtp(fakeReq, {
        customDb: db,
        nowMs: t0 + k * 31_000,
        mailer: fakeMailer
      });
      expect(resK.statusCode).toBe(200);
    }

    const rateLimited = await requestReportsUnlockOtp(fakeReq, {
      customDb: db,
      nowMs: t0 + 5 * 31_000,
      mailer: fakeMailer
    });
    expect(rateLimited.statusCode).toBe(429);
    expect(rateLimited.body.error).toContain("Too many OTP requests");
  });

  it("7. Valid OTP unlocks ONLY that session, allows report endpoints, then re-locks on expiry, manual lock, and logout", async () => {
    // Use receptionCookie (fresh session without rate-limit/cooldown used on managerCookie)
    const reqRes = await request(app)
      .post("/api/v1/reports/unlock/request-otp")
      .set("Cookie", receptionCookie);
    expect(reqRes.status).toBe(200);
    expect(capturedMails.length).toBe(1);

    const otp = extractSixDigitOtp(capturedMails[0]);

    // Wrong session (owner) cannot use reception's OTP
    const crossSessionVerify = await request(app)
      .post("/api/v1/reports/unlock/verify-otp")
      .set("Cookie", ownerCookie)
      .send({ otp });
    expect(crossSessionVerify.status).toBe(400);

    // Reception verifies OTP
    const verifyRes = await request(app)
      .post("/api/v1/reports/unlock/verify-otp")
      .set("Cookie", receptionCookie)
      .send({ otp });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.success).toBe(true);
    expect(verifyRes.body.locked).toBe(false);
    expect(verifyRes.body.unlockedUntil).toBeTruthy();

    // Never expose secrets or hashes
    const safeCheck = JSON.stringify(verifyRes.body);
    expect(safeCheck).not.toContain("code_hash");
    expect(safeCheck).not.toContain("salt");
    if (process.env.SMTP_PASS) {
      expect(safeCheck).not.toContain(process.env.SMTP_PASS);
    }

    // Reception can access report endpoints now
    const todayStr = new Date().toISOString().split("T")[0];
    const flashRes = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", receptionCookie)
      .query({ date: todayStr });
    expect(flashRes.status).toBe(200);
    expect(flashRes.body.success).toBe(true);

    const csvRes = await request(app)
      .get("/api/v1/reports/gst-compliance/export-csv")
      .set("Cookie", receptionCookie)
      .query({ startDate: "2026-01-01", endDate: "2026-12-31" });
    expect(csvRes.status).toBe(200);

    // Role check after OTP gate still enforces manager/owner on tax-treatment-summary (403 instead of 423)
    const taxRoleCheck = await request(app)
      .get("/api/v1/reports/tax-treatment-summary")
      .set("Cookie", receptionCookie)
      .query({ fromDate: todayStr, toDate: todayStr });
    expect(taxRoleCheck.status).toBe(403);

    // Other sessions remain locked!
    const mgrStillLocked = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", managerCookie);
    expect(mgrStillLocked.status).toBe(423);

    const ownerStillLocked = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", ownerCookie);
    expect(ownerStillLocked.status).toBe(423);

    // Simulating session unlock expiry immediately re-locks Reception
    const unlockRec = db.data.reportsUnlockSessions?.find(r => r.user_id === "usr_reception");
    expect(unlockRec).toBeDefined();
    unlockRec!.unlocked_until = new Date(Date.now() - 5000).toISOString();

    const expiredRes = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", receptionCookie);
    expect(expiredRes.status).toBe(423);

    // Request + unlock again via a fresh Reception login so we can verify manual lock & logout cleanup
    const recLogin2 = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(recLogin2.status).toBe(200);
    const recCookie2 = recLogin2.headers["set-cookie"];

    const req2 = await request(app)
      .post("/api/v1/reports/unlock/request-otp")
      .set("Cookie", recCookie2);
    expect(req2.status).toBe(200);
    const otp2 = extractSixDigitOtp(capturedMails[capturedMails.length - 1]);

    const ver2 = await request(app)
      .post("/api/v1/reports/unlock/verify-otp")
      .set("Cookie", recCookie2)
      .send({ otp: otp2 });
    expect(ver2.status).toBe(200);

    // Manual Lock Now immediately re-locks
    const lockRes = await request(app)
      .post("/api/v1/reports/lock")
      .set("Cookie", recCookie2);
    expect(lockRes.status).toBe(200);
    expect(lockRes.body.locked).toBe(true);

    const afterManualLock = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", recCookie2);
    expect(afterManualLock.status).toBe(423);

    // Re-unlock a third session, then logout -> clears reportsUnlockSessions for that session
    const recLogin3 = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    const recCookie3 = recLogin3.headers["set-cookie"];
    await request(app).post("/api/v1/reports/unlock/request-otp").set("Cookie", recCookie3);
    const otp3 = extractSixDigitOtp(capturedMails[capturedMails.length - 1]);
    await request(app)
      .post("/api/v1/reports/unlock/verify-otp")
      .set("Cookie", recCookie3)
      .send({ otp: otp3 });

    const beforeLogoutCount = (db.data.reportsUnlockSessions || []).length;
    expect(beforeLogoutCount).toBeGreaterThanOrEqual(1);

    const logoutRes = await request(app)
      .post("/api/v1/auth/logout")
      .set("Cookie", recCookie3);
    expect(logoutRes.status).toBe(200);

    // Verify unlock record for logged-out session is cleaned up
    expect((db.data.reportsUnlockSessions || []).length).toBeLessThan(beforeLogoutCount);
  });

  it("8. Respects Owner bypass setting when requireOtpForOwnerToo is false while keeping staff locked", async () => {
    const updateRes = await request(app)
      .put("/api/v1/reports/lock-settings")
      .set("Cookie", ownerCookie)
      .send({
        enabled: true,
        requireOtpForOwnerToo: false,
        currentPassword: "Owner@123456"
      });
    expect(updateRes.status).toBe(200);

    const ownerFlash = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", ownerCookie);
    expect(ownerFlash.status).toBe(200);

    const mgrFlash = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", managerCookie);
    expect(mgrFlash.status).toBe(423);
  });

  it("9. Parses Hostinger bash single-quoted .env entries accurately without leaking or truncating", () => {
    const sample = [
      "# comment",
      "MAIL_FROM_NAME='Hotel Coastal View Manage by Ani'\\''s'",
      "SMTP_HOST='smtp.gmail.com'",
      "SMTP_PORT='465'",
      "EMAIL_DRY_RUN='false'",
      "REPORTS_OWNER_EMAIL='anirbandas280@gmail.com'",
      "MULTI='line1\nline2'"
    ].join("\n");
    const parsed = parseBashEnvFile(sample);
    expect(parsed.MAIL_FROM_NAME).toBe("Hotel Coastal View Manage by Ani's");
    expect(parsed.SMTP_HOST).toBe("smtp.gmail.com");
    expect(parsed.SMTP_PORT).toBe("465");
    expect(parsed.EMAIL_DRY_RUN).toBe("false");
    expect(parsed.REPORTS_OWNER_EMAIL).toBe("anirbandas280@gmail.com");
    expect(parsed.MULTI).toBe("line1\nline2");
  });
});
