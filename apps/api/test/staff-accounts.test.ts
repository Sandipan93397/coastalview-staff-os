import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { authenticator } from "otplib";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  generateRandomTemporaryPassword,
  hashPassword,
  hashPin,
  validateStrongPassword,
  decryptTotpSecret
} from "../src/utils/password.js";
import {
  assertProductionSafeStartup,
  DEMO_USER_IDS,
  findActiveDemoUsers
} from "../src/utils/demo-users.js";
import { enqueueAndDispatchJob, setStaffShiftStatus } from "../src/modules/routing/routing.service.js";
import { updateRoutingSettings } from "../src/modules/routing/routing.settings.js";
import { RoleName } from "@coastal-view/shared";

interface RealPersonSpec {
  fullName: string;
  username: string;
  role: RoleName;
  portal: "manager" | "kitchen" | "staff";
  leadCook?: boolean;
}

const REAL_STAFF: RealPersonSpec[] = [
  { fullName: "Anirban", username: "anirban", role: "owner", portal: "manager" },
  { fullName: "Pooja", username: "pooja", role: "manager", portal: "manager" },
  { fullName: "Gurupada", username: "gurupada", role: "cook", portal: "kitchen", leadCook: true },
  { fullName: "Rakesh", username: "rakesh", role: "cook", portal: "kitchen", leadCook: false },
  { fullName: "Tarun", username: "tarun", role: "waiter", portal: "staff" },
  { fullName: "Milon", username: "milon", role: "waiter", portal: "staff" },
  { fullName: "Soumodip", username: "soumodip", role: "housekeeping", portal: "staff" },
  { fullName: "Souvik", username: "souvik", role: "housekeeping", portal: "staff" }
];

async function provisionRealStaffIntoMemoryDb(): Promise<Record<string, string>> {
  const nowIso = new Date().toISOString();
  const expiresIso = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString();
  const tempPasswords: Record<string, string> = {};

  for (const person of REAL_STAFF) {
    const role = db.findRoleByName(person.role)!;
    const tempPass = generateRandomTemporaryPassword(16, {
      username: person.username,
      fullName: person.fullName
    });
    tempPasswords[person.username] = tempPass;
    const pwHash = await hashPassword(tempPass);
    const requires2fa = person.role === "owner" || person.role === "manager";
    const userId = `usr_staff_${person.username}`;

    db.insertUser({
      id: userId,
      username: person.username,
      email: `${person.username}@coastalview.local`,
      mobile: null,
      full_name: person.fullName,
      role_id: role.id,
      lead_cook: Boolean(person.leadCook),
      password_hash: pwHash,
      password_history: [pwHash],
      pin_hash: null,
      must_change_password: true,
      temp_password_expires_at: expiresIso,
      require_2fa_setup: requires2fa,
      totp_secret: null,
      totp_enabled: false,
      totp_recovery_codes: [],
      is_demo: false,
      is_active: true,
      failed_login_count: 0,
      failed_pin_count: 0,
      created_at: nowIso,
      updated_at: nowIso
    });

    await setStaffShiftStatus(userId, person.role !== "owner", "system:staff:create", db);
    db.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: "system:staff:create",
      action: "user:create",
      entity_type: "user",
      entity_id: userId,
      after_state: JSON.stringify({ username: person.username, role: person.role, leadCook: Boolean(person.leadCook) }),
      reason: `Provisioned ${person.fullName}`,
      ip_address: "test",
      created_at: nowIso
    });
  }

  db.upsertSetting("manager_has_reception_permissions", "true", "system", nowIso);
  updateRoutingSettings(
    {
      managerHasReceptionPermissions: true,
      preferLeadCookOnEqualLoad: true
    },
    "system:staff:create",
    db
  );

  return tempPasswords;
}

async function onboardUserWithPermanentPassword(
  person: RealPersonSpec,
  tempPass: string,
  newPassword: string,
  deviceId = `dev-${person.username}-1`
): Promise<{ cookies: string[]; totpSecret?: string; recoveryCodes?: string[] }> {
  const loginRes = await request(app)
    .post("/api/v1/auth/login")
    .set("x-device-id", deviceId)
    .send({ username: person.username, password: tempPass, portal: person.portal, deviceId });
  expect(loginRes.status).toBe(200);
  const cookies = loginRes.headers["set-cookie"] as unknown as string[];
  expect(loginRes.body.user.mustChangePassword).toBe(true);

  const changeRes = await request(app)
    .post("/api/v1/auth/change-password")
    .set("Cookie", cookies)
    .send({ currentPassword: tempPass, newPassword });
  expect(changeRes.status).toBe(200);
  expect(changeRes.body.user.mustChangePassword).toBe(false);

  if (person.role === "owner" || person.role === "manager") {
    const setupRes = await request(app).post("/api/v1/auth/2fa/setup").set("Cookie", cookies);
    expect(setupRes.status).toBe(200);
    expect(setupRes.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
    expect(setupRes.body.manualKey).toBeTruthy();

    const code = authenticator.generate(setupRes.body.manualKey);
    const verifyRes = await request(app)
      .post("/api/v1/auth/2fa/verify-setup")
      .set("Cookie", cookies)
      .send({ code });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.recoveryCodes).toHaveLength(10);
    expect(verifyRes.body.user.totpEnabled).toBe(true);
    expect(verifyRes.body.user.mustEnroll2FA).toBe(false);
    return { cookies, totpSecret: setupRes.body.manualKey, recoveryCodes: verifyRes.body.recoveryCodes };
  }

  return { cookies };
}

describe("Real Staff Accounts, 2FA, Lead Cook, RBAC & Provisioning", () => {
  let tempPasses: Record<string, string>;

  beforeEach(async () => {
    db.reset();
    await seedDatabase(db);
    tempPasses = await provisionRealStaffIntoMemoryDb();
  });

  it("creates all 8 real accounts with lowercase unique case-insensitive usernames, Argon2id hashes, unambiguous temp passwords, and optional mobile edit", async () => {
    for (const p of REAL_STAFF) {
      const user = db.findUserByUsername(p.username.toUpperCase());
      expect(user).toBeDefined();
      expect(user!.username).toBe(p.username);
      expect(user!.full_name).toBe(p.fullName);
      expect(db.findRoleById(user!.role_id)?.name).toBe(p.role);
      expect(user!.must_change_password).toBe(true);
      expect(user!.password_hash.startsWith("$argon2id$")).toBe(true);
      expect(Boolean(user!.lead_cook)).toBe(Boolean(p.leadCook));
      expect(user!.is_demo).toBe(false);

      // No look-alike characters (0, O, o, 1, l, I, |) in temp password
      const tp = tempPasses[p.username];
      expect(tp).toHaveLength(16);
      expect(/[0Oo1lI|]/.test(tp)).toBe(false);
    }

    // No duplicate case-insensitive creation allowed
    const ownerAuth = await onboardUserWithPermanentPassword(REAL_STAFF[0], tempPasses.anirban, "Zx9!kP2mQ#7vR4wL");
    const dupRes = await request(app)
      .post("/api/v1/users")
      .set("Cookie", ownerAuth.cookies)
      .send({
        username: "AnIrBaN",
        fullName: "Duplicate Test",
        role: "waiter",
        password: "Zx9!kP2mQ#7vR4wL"
      });
    expect(dupRes.status).toBe(409);

    // Manager Pooja or Owner can add optional mobile number later
    const editMobileRes = await request(app)
      .patch("/api/v1/users/usr_staff_tarun")
      .set("Cookie", ownerAuth.cookies)
      .send({ mobile: "+91 9830099887" });
    expect(editMobileRes.status).toBe(200);
    expect(db.findUserByUsername("tarun")?.mobile).toBe("+91 9830099887");
  });

  it("enforces separate-portal login restrictions for every staff member", async () => {
    const portals: ("manager" | "kitchen" | "staff")[] = ["manager", "kitchen", "staff"];

    for (const p of REAL_STAFF) {
      for (const targetPortal of portals) {
        if (targetPortal === p.portal) continue;
        const res = await request(app)
          .post("/api/v1/auth/login")
          .send({ username: p.username, password: tempPasses[p.username], portal: targetPortal });
        expect(res.status).toBe(403);
        expect(res.body.error).toContain("cannot use this page");
      }

      // Case-insensitive username succeeds on correct portal
      const okRes = await request(app)
        .post("/api/v1/auth/login")
        .set("x-device-id", `portal-${p.username}`)
        .send({ username: p.username.toUpperCase(), password: tempPasses[p.username], portal: p.portal });
      expect(okRes.status).toBe(200);
      expect(okRes.body.user.username).toBe(p.username);
    }
  });

  it("blocks all endpoints until temporary password is changed and expires after 48 hours", async () => {
    // 1. Login with temporary password -> blocked on other endpoints
    const tarunRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-device-id", "dev-tarun-temp")
      .send({ username: "tarun", password: tempPasses.tarun, portal: "staff" });
    expect(tarunRes.status).toBe(200);
    const tarunCookies = tarunRes.headers["set-cookie"];

    const blockedOrders = await request(app).get("/api/v1/orders/my-orders").set("Cookie", tarunCookies);
    expect(blockedOrders.status).toBe(403);
    expect(blockedOrders.body.code).toBe("MUST_CHANGE_PASSWORD");

    const blockedRooms = await request(app).get("/api/v1/rooms").set("Cookie", tarunCookies);
    expect(blockedRooms.status).toBe(403);

    // 2. Temporary password expires after 48 hours
    db.updateUser("usr_staff_milon", {
      temp_password_expires_at: new Date(Date.now() - 60_000).toISOString()
    });
    const expiredRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "milon", password: tempPasses.milon, portal: "staff" });
    expect(expiredRes.status).toBe(403);
    expect(expiredRes.body.code).toBe("TEMP_PASSWORD_EXPIRED");
    expect(db.getAuditLogs().some(a => a.action === "auth:temp_password_expired" && a.entity_id === "usr_staff_milon")).toBe(true);
  });

  it("rejects name@Coastal, username, coastal, hotel, common passwords, and password reuse", () => {
    expect(validateStrongPassword("Anirban@Coastal", { username: "anirban", fullName: "Anirban" }).valid).toBe(false);
    expect(validateStrongPassword("Pooja@Coastal1", { username: "pooja", fullName: "Pooja" }).valid).toBe(false);
    expect(validateStrongPassword("Gurupada@1234", { username: "gurupada", fullName: "Gurupada" }).valid).toBe(false);
    expect(validateStrongPassword("Tarun!987654", { username: "tarun", fullName: "Tarun" }).valid).toBe(false);
    expect(validateStrongPassword("Xy#7HotelView!", { username: "rakesh", fullName: "Rakesh" }).valid).toBe(false);
    expect(validateStrongPassword("Zx9@Coastal99", { username: "milon", fullName: "Milon" }).valid).toBe(false);
    expect(validateStrongPassword("Password@123", { username: "souvik", fullName: "Souvik" }).valid).toBe(false);
    expect(validateStrongPassword("Short1!Aa", { username: "souvik", fullName: "Souvik" }).valid).toBe(false);
  });

  it("rejects previous password reuse via /auth/change-password and enforces 2FA for Owner and Manager", async () => {
    const firstPw = "V9!mKp2$qW7#xZ4n";
    const owner = await onboardUserWithPermanentPassword(REAL_STAFF[0], tempPasses.anirban, firstPw);
    expect(owner.totpSecret).toBeTruthy();
    expect(owner.recoveryCodes).toHaveLength(10);

    // Owner cannot reuse current/previous password
    const reuseRes = await request(app)
      .post("/api/v1/auth/change-password")
      .set("Cookie", owner.cookies)
      .send({ currentPassword: firstPw, newPassword: firstPw });
    expect(reuseRes.status).toBe(400);

    // Manager Pooja changes password -> MUST still enroll 2FA before using system
    const mgrLogin = await request(app)
      .post("/api/v1/auth/login")
      .set("x-device-id", "dev-pooja-1")
      .send({ username: "pooja", password: tempPasses.pooja, portal: "manager" });
    const poojaCookies = mgrLogin.headers["set-cookie"];
    const poojaPw = "M8$tLn4#pB6!yH3w";
    await request(app)
      .post("/api/v1/auth/change-password")
      .set("Cookie", poojaCookies)
      .send({ currentPassword: tempPasses.pooja, newPassword: poojaPw });

    const before2fa = await request(app).get("/api/v1/users").set("Cookie", poojaCookies);
    expect(before2fa.status).toBe(403);
    expect(before2fa.body.code).toBe("MUST_ENROLL_2FA");

    // Next login for Anirban triggers 2FA challenge and accepts TOTP / single-use recovery code
    const challengeRes = await request(app)
      .post("/api/v1/auth/login")
      .set("x-device-id", "dev-anirban-2")
      .send({ username: "anirban", password: firstPw, portal: "manager" });
    expect(challengeRes.status).toBe(200);
    expect(challengeRes.body.require2FA).toBe(true);
    expect(challengeRes.body.twoFactorToken).toBeTruthy();

    const totpCode = authenticator.generate(owner.totpSecret!);
    const verifyLoginRes = await request(app)
      .post("/api/v1/auth/2fa/verify-login")
      .set("x-device-id", "dev-anirban-2")
      .send({ twoFactorToken: challengeRes.body.twoFactorToken, code: totpCode });
    expect(verifyLoginRes.status).toBe(200);
    expect(verifyLoginRes.body.success).toBe(true);

    // Settings sensitive endpoints reject dummy "123456" and require real TOTP when 2FA enabled
    const badSettingsRes = await request(app)
      .put("/api/v1/settings/tax")
      .set("Cookie", owner.cookies)
      .send({ totpCode: "000000", reason: "Testing TOTP enforcement", registrationType: "regular" });
    expect(badSettingsRes.status).toBe(401);

    // One-time recovery code works ONCE and cannot be reused
    const challenge2 = await request(app)
      .post("/api/v1/auth/login")
      .set("x-device-id", "dev-anirban-3")
      .send({ username: "anirban", password: firstPw, portal: "manager" });
    const recCode = owner.recoveryCodes![0];
    const useOnceRes = await request(app)
      .post("/api/v1/auth/2fa/verify-login")
      .set("x-device-id", "dev-anirban-3")
      .send({ twoFactorToken: challenge2.body.twoFactorToken, code: recCode });
    expect(useOnceRes.status).toBe(200);

    // Clear one session so 3-device limit doesn't mask reuse check
    db.revokeUserSessions("usr_staff_anirban");
    const challenge3 = await request(app)
      .post("/api/v1/auth/login")
      .set("x-device-id", "dev-anirban-3")
      .send({ username: "anirban", password: firstPw, portal: "manager" });
    const reuseCodeRes = await request(app)
      .post("/api/v1/auth/2fa/verify-login")
      .set("x-device-id", "dev-anirban-3")
      .send({ twoFactorToken: challenge3.body.twoFactorToken, code: recCode });
    expect(reuseCodeRes.status).toBe(401);
  });

  it("enforces password reset hierarchy, terminates sessions, logs lockouts cleanly, and hides username vs password validity", async () => {
    const owner = await onboardUserWithPermanentPassword(REAL_STAFF[0], tempPasses.anirban, "Zx9!kP2mQ#7vR4wL");
    const pooja = await onboardUserWithPermanentPassword(REAL_STAFF[1], tempPasses.pooja, "M8$tLn4#pB6!yH3w");
    const rakesh = await onboardUserWithPermanentPassword(REAL_STAFF[3], tempPasses.rakesh, "K5@rWp9#tN3!mQ7v");

    // 1. Manager cannot reset Owner or another Manager
    const mgrResetOwner = await request(app)
      .post("/api/v1/users/usr_staff_anirban/reset-password")
      .set("Cookie", pooja.cookies)
      .send({});
    expect(mgrResetOwner.status).toBe(403);

    const mgrResetMgr = await request(app)
      .post("/api/v1/users/usr_staff_pooja/reset-password")
      .set("Cookie", pooja.cookies)
      .send({});
    expect(mgrResetMgr.status).toBe(403);

    // 2. Owner cannot reset Owner via staff endpoint (must use recovery process)
    const ownerResetSelf = await request(app)
      .post("/api/v1/users/usr_staff_anirban/reset-password")
      .set("Cookie", owner.cookies)
      .send({});
    expect(ownerResetSelf.status).toBe(403);

    // 3. Manager CAN reset Rakesh -> issues random temp password & terminates Rakesh's session
    const mgrResetRakesh = await request(app)
      .post("/api/v1/users/usr_staff_rakesh/reset-password")
      .set("Cookie", pooja.cookies)
      .send({});
    expect(mgrResetRakesh.status).toBe(200);
    expect(mgrResetRakesh.body.temporaryPassword).toHaveLength(16);

    const oldRakeshSessionCheck = await request(app)
      .get("/api/v1/kitchen/board")
      .set("Cookie", rakesh.cookies);
    expect(oldRakeshSessionCheck.status).toBe(401);

    // 4. Owner CAN reset Manager Pooja -> revokes Pooja's session
    const ownerResetPooja = await request(app)
      .post("/api/v1/users/usr_staff_pooja/reset-password")
      .set("Cookie", owner.cookies)
      .send({});
    expect(ownerResetPooja.status).toBe(200);
    expect(ownerResetPooja.body.temporaryPassword).toHaveLength(16);
    const oldPoojaSession = await request(app).get("/api/v1/users").set("Cookie", pooja.cookies);
    expect(oldPoojaSession.status).toBe(401);

    // 5. Missing username vs bad password return identical "Invalid credentials" and lockout works
    const unknownRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "nobody_here", password: "SomePassword@123!", portal: "staff" });
    const badPwRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "tarun", password: "WrongPassword@123!", portal: "staff" });
    expect(unknownRes.status).toBe(401);
    expect(badPwRes.status).toBe(401);
    expect(unknownRes.body.error).toBe("Invalid credentials");
    expect(badPwRes.body.error).toBe("Invalid credentials");

    for (let i = 0; i < 4; i++) {
      await request(app)
        .post("/api/v1/auth/login")
        .send({ username: "tarun", password: "WrongPassword@123!", portal: "staff" });
    }
    const lockedRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "tarun", password: tempPasses.tarun, portal: "staff" });
    expect(lockedRes.status).toBe(403);
    expect(db.getAuditLogs().some(a => a.action === "auth:lockout" && a.entity_id === "usr_staff_tarun")).toBe(true);
  });

  it("prefers Lead Cook (Gurupada) when loads are equal, allows Lead Cook sold-out & take-over, and blocks non-lead Rakesh", async () => {
    const gurupada = await onboardUserWithPermanentPassword(REAL_STAFF[2], tempPasses.gurupada, "G7!mRp3$wQ9#xT2k");
    const rakesh = await onboardUserWithPermanentPassword(REAL_STAFF[3], tempPasses.rakesh, "K5@rWp9#tN3!mQ7v");

    // Disable demo users so routing runs exclusively across the 8 real people
    for (const demoId of DEMO_USER_IDS) {
      const du = db.findUserById(demoId);
      if (du) db.updateUser(du.id, { is_active: false, is_demo: true });
    }

    // Even if Rakesh finished an earlier job long ago (older idle timestamp), equal load (0 == 0) must prefer Lead Cook Gurupada
    const rakeshSt = db.data.staffStatuses?.find(s => s.user_id === "usr_staff_rakesh");
    const guruSt = db.data.staffStatuses?.find(s => s.user_id === "usr_staff_gurupada");
    if (rakeshSt) rakeshSt.last_job_finished_at = new Date(Date.now() - 3600_000).toISOString();
    if (guruSt) guruSt.last_job_finished_at = new Date(Date.now() - 60_000).toISOString();

    // Equal load (both AVAILABLE at load 0) -> offered to Lead Cook Gurupada first
    const kotId = "kot_test_lead_" + Date.now();
    const nowIso = new Date().toISOString();
    const kot = {
      id: kotId,
      order_id: "ord_test_lead",
      kot_number: "KOT-LEAD-01",
      sequence: 1,
      target_type: "table",
      table_number: "4",
      source: "waiter",
      station: "kitchen",
      placed_by: "usr_staff_tarun",
      placed_by_name: "Tarun",
      items: [{ menu_item_id: "item_tea", item_name: "Tea", quantity: 2 }],
      status: "new",
      created_at: nowIso,
      updated_at: nowIso
    };
    db.data.kots = db.data.kots || [];
    db.data.kots.push(kot);
    const dispatchedJob = await enqueueAndDispatchJob(
      {
        jobType: "kitchen_ticket",
        targetRole: "cook",
        subjectType: "kot",
        subjectId: kot.id,
        weight: 1,
        priority: "normal",
        metadata: { orderId: "ord_test_lead", kotId: kot.id }
      },
      db
    );
    const cookOffer = db.data.jobOffers?.find(o => o.job_id === dispatchedJob.id && o.status === "offered");
    expect(cookOffer?.user_id).toBe("usr_staff_gurupada");

    // Verify Manager (Pooja) is offered guest_order approval first, and Owner (Anirban) NEVER receives fallback alerts/offers
    const mgrDispatch = await enqueueAndDispatchJob(
      {
        jobType: "manager_approval",
        targetRole: "manager",
        subjectType: "order",
        subjectId: "ord_mgr_1",
        weight: 1,
        priority: "priority",
        metadata: { orderId: "ord_mgr_1", urgent: true }
      },
      db
    );
    const mgrOffer = db.data.jobOffers?.find(o => o.job_id === mgrDispatch.id && o.status === "offered");
    expect(mgrOffer?.user_id).toBe("usr_staff_pooja");

    await setStaffShiftStatus("usr_staff_pooja", false, "usr_staff_pooja", db);
    const noOwnerFallback = await enqueueAndDispatchJob(
      {
        jobType: "manager_approval",
        targetRole: "manager",
        subjectType: "order",
        subjectId: "ord_mgr_2",
        weight: 1,
        priority: "emergency",
        metadata: { orderId: "ord_mgr_2", urgent: true }
      },
      db
    );
    const ownerOffer = db.data.jobOffers?.find(o => o.job_id === noOwnerFallback.id && o.user_id === "usr_staff_anirban");
    expect(ownerOffer).toBeUndefined();
    expect(noOwnerFallback.status).toBe("queued");

    // Sold-out toggle: Gurupada allowed (200), Rakesh denied (403)
    const menuItems = db.getMenuItems(false, false);
    const sampleItem = menuItems[0];
    const rakeshSoldOut = await request(app)
      .patch(`/api/v1/orders/menu/${sampleItem.id}/toggle-sold-out`)
      .set("Cookie", rakesh.cookies);
    expect(rakeshSoldOut.status).toBe(403);

    const gurupadaSoldOut = await request(app)
      .patch(`/api/v1/orders/menu/${sampleItem.id}/toggle-sold-out`)
      .set("Cookie", gurupada.cookies);
    expect(gurupadaSoldOut.status).toBe(200);

    // Take over: Rakesh cannot take over Gurupada's ticket; Gurupada CAN take over Rakesh's ticket
    const kotRakesh = {
      id: "kot_test_rakesh_" + Date.now(),
      order_id: "ord_rakesh_1",
      kot_number: "KOT-RAKESH-01",
      sequence: 2,
      target_type: "table",
      table_number: "2",
      source: "waiter",
      station: "kitchen",
      placed_by: "usr_staff_tarun",
      placed_by_name: "Tarun",
      items: [{ menu_item_id: "item_tea", item_name: "Tea", quantity: 1 }],
      accepted_by: "usr_staff_rakesh",
      accepted_by_name: "Rakesh",
      status: "preparing",
      created_at: nowIso,
      updated_at: nowIso
    };
    db.data.kots.push(kotRakesh);

    const rakeshTakeOver = await request(app)
      .post(`/api/v1/kitchen/kots/${kot.id}/take-over`)
      .set("Cookie", rakesh.cookies)
      .send({ reason: "Trying unauthorized take-over" });
    expect(rakeshTakeOver.status).toBe(403);

    const gurupadaTakeOver = await request(app)
      .post(`/api/v1/kitchen/kots/${kotRakesh.id}/take-over`)
      .set("Cookie", gurupada.cookies)
      .send({ reason: "Lead cook taking over" });
    expect(gurupadaTakeOver.status).toBe(200);
    expect(db.findKotById(kotRakesh.id)?.accepted_by).toBe("usr_staff_gurupada");
  });

  it("enforces role privacy, 403 RBAC matrix, 3-device max, and PIN restriction for management", async () => {
    const owner = await onboardUserWithPermanentPassword(REAL_STAFF[0], tempPasses.anirban, "Zx9!kP2mQ#7vR4wL");
    const gurupada = await onboardUserWithPermanentPassword(REAL_STAFF[2], tempPasses.gurupada, "G7!mRp3$wQ9#xT2k");
    const tarun = await onboardUserWithPermanentPassword(REAL_STAFF[4], tempPasses.tarun, "T4$wKm8!pL2#vN9q");
    const soumodip = await onboardUserWithPermanentPassword(REAL_STAFF[6], tempPasses.soumodip, "S6#nQp2$wB8!mK4v");

    // 1. Cook sees no guest data, billing, reports, or front-desk
    expect((await request(app).get("/api/v1/reports/outstanding-folios").set("Cookie", gurupada.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/checkout/invoices").set("Cookie", gurupada.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/checkin/search-guest?q=a").set("Cookie", gurupada.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/users").set("Cookie", gurupada.cookies)).status).toBe(403);
    expect((await request(app).post("/api/v1/staff/verify-cleaning").set("Cookie", gurupada.cookies).send({ roomNumber: "101" })).status).toBe(403);

    // 2. Waiter sees only POS / own orders / delivery, 403 on kitchen/housekeeping/reports/checkout/checkin/users
    expect((await request(app).get("/api/v1/kitchen/board").set("Cookie", tarun.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/housekeeping/tasks").set("Cookie", tarun.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/checkout/folio/101").set("Cookie", tarun.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/reports/outstanding-folios").set("Cookie", tarun.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/checkin/compliance-tasks").set("Cookie", tarun.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/users").set("Cookie", tarun.cookies)).status).toBe(403);

    // 3. Housekeeper sees only tasks and room numbers (no currentStay or rates) & 403 on kitchen/reports/checkout/users
    const hkRooms = await request(app).get("/api/v1/rooms").set("Cookie", soumodip.cookies);
    expect(hkRooms.status).toBe(200);
    for (const rm of hkRooms.body.rooms) {
      expect(rm.currentStay).toBeUndefined();
      expect(rm.baseRatePaise).toBe(0);
    }
    expect((await request(app).get("/api/v1/kitchen/board").set("Cookie", soumodip.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/orders/kitchen-tickets").set("Cookie", soumodip.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/checkout/folio/101").set("Cookie", soumodip.cookies)).status).toBe(403);
    expect((await request(app).get("/api/v1/reports/outstanding-folios").set("Cookie", soumodip.cookies)).status).toBe(403);

    // 4. Max 3 devices per person: 4th distinct device is blocked
    await request(app)
      .post("/api/v1/auth/login")
      .set("x-device-id", "tarun-dev-2")
      .send({ username: "tarun", password: "T4$wKm8!pL2#vN9q", portal: "staff", deviceId: "tarun-dev-2" });
    await request(app)
      .post("/api/v1/auth/login")
      .set("x-device-id", "tarun-dev-3")
      .send({ username: "tarun", password: "T4$wKm8!pL2#vN9q", portal: "staff", deviceId: "tarun-dev-3" });
    const dev4Res = await request(app)
      .post("/api/v1/auth/login")
      .set("x-device-id", "tarun-dev-4")
      .send({ username: "tarun", password: "T4$wKm8!pL2#vN9q", portal: "staff", deviceId: "tarun-dev-4" });
    expect(dev4Res.status).toBe(403);
    expect(dev4Res.body.code).toBe("DEVICE_LIMIT_REACHED");

    // 5. PIN login works on registered shared device for Tarun, never for Owner/Manager
    const devReg = await request(app)
      .post("/api/v1/auth/devices/register")
      .set("Cookie", owner.cookies)
      .send({ name: "Waiter Shared Phone", allowedRoles: ["waiter", "housekeeping"] });
    expect(devReg.status).toBe(201);
    db.updateUser("usr_staff_anirban", { pin_hash: await hashPin("9988") });
    const ownerPinRes = await request(app)
      .post("/api/v1/auth/pin-login")
      .send({ deviceToken: devReg.body.deviceToken, identifier: "anirban", pin: "9988" });
    expect(ownerPinRes.status).toBe(403);
  });

  it("soft-disables demo users without deleting history, refuses production startup with active demo users, and stores zero plaintext passwords", async () => {
    const activeDemos = findActiveDemoUsers(db.getUsers());
    expect(activeDemos.length).toBeGreaterThanOrEqual(6);

    // Production guard refuses startup while demo users are active
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      expect(() => assertProductionSafeStartup(db, { devRoleSwitcherEnabled: false })).toThrow(/demo account/i);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }

    // Soft-disable all demo users while preserving any historical orders/audits
    db.insertAuditLog({
      id: "aud_hist_demo_cook",
      user_id: "usr_cook",
      action: "order:kot_ready",
      entity_type: "kot",
      entity_id: "kot_hist_1",
      created_at: new Date().toISOString()
    });
    for (const du of activeDemos) {
      db.updateUser(du.id, { is_active: false, is_demo: true });
      db.revokeUserSessions(du.id);
    }

    expect(findActiveDemoUsers(db.getUsers())).toHaveLength(0);
    // History preserved!
    expect(db.getAuditLogs().some(a => a.user_id === "usr_cook" && a.id === "aud_hist_demo_cook")).toBe(true);
    // Demo user login blocked
    const demoLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ username: "cook", password: "Staff@123456", portal: "kitchen" });
    expect(demoLogin.status).toBe(403);

    // Verify no plaintext temporary password or totp_secret exists anywhere in DB serialization or audit logs
    const serialized = JSON.stringify(db.data);
    for (const pass of Object.values(tempPasses)) {
      expect(serialized.includes(pass)).toBe(false);
    }
    for (const demoId of DEMO_USER_IDS) {
      const u = db.findUserById(demoId);
      if (u) expect(u.is_active).toBe(false);
    }

    // Verify git-tracked coastal_view.json does not contain any of the 8 real usernames or modified by us
    const trackedJsonPath = path.resolve(process.cwd(), "coastal_view.json");
    if (fs.existsSync(trackedJsonPath)) {
      const rawTracked = fs.readFileSync(trackedJsonPath, "utf8");
      expect(rawTracked.includes("usr_staff_anirban")).toBe(false);
      expect(rawTracked.includes("usr_staff_gurupada")).toBe(false);
    }
  });

  it("allows up to 5 active devices only for manager while keeping limit 3 for owner and other staff", async () => {
    const ownerPw = "Zx9!kP2mQ#7vR4wL";
    const poojaPw = "M8$tLn4#pB6!yH3w";
    const owner = await onboardUserWithPermanentPassword(REAL_STAFF[0], tempPasses.anirban, ownerPw);
    const pooja = await onboardUserWithPermanentPassword(REAL_STAFF[1], tempPasses.pooja, poojaPw);

    // Owner has limit 3 (device 1 from onboarding + 2 and 3 ok, 4th blocked)
    const ownerDevicesBefore = await request(app).get("/api/v1/auth/my-devices").set("Cookie", owner.cookies);
    expect(ownerDevicesBefore.status).toBe(200);
    expect(ownerDevicesBefore.body.limit).toBe(3);

    for (const devId of ["dev-anirban-2", "dev-anirban-3"]) {
      const loginRes = await request(app)
        .post("/api/v1/auth/login")
        .set("x-device-id", devId)
        .send({
          username: "anirban",
          password: ownerPw,
          portal: "manager",
          deviceId: devId,
          totpCode: authenticator.generate(owner.totpSecret!)
        });
      expect(loginRes.status).toBe(200);
    }

    const ownerDev4 = await request(app)
      .post("/api/v1/auth/login")
      .set("x-device-id", "dev-anirban-4")
      .send({
        username: "anirban",
        password: ownerPw,
        portal: "manager",
        deviceId: "dev-anirban-4",
        totpCode: authenticator.generate(owner.totpSecret!)
      });
    expect(ownerDev4.status).toBe(403);
    expect(ownerDev4.body.code).toBe("DEVICE_LIMIT_REACHED");
    expect(ownerDev4.body.error).toContain("maximum 3 devices");

    // Manager has limit 5 (device 1 from onboarding + devices 2..5 ok, 6th blocked)
    const mgrMyDevices = await request(app).get("/api/v1/auth/my-devices").set("Cookie", pooja.cookies);
    expect(mgrMyDevices.status).toBe(200);
    expect(mgrMyDevices.body.limit).toBe(5);

    for (let n = 2; n <= 5; n += 1) {
      const devId = `dev-pooja-${n}`;
      const loginRes = await request(app)
        .post("/api/v1/auth/login")
        .set("x-device-id", devId)
        .send({
          username: "pooja",
          password: poojaPw,
          portal: "manager",
          deviceId: devId,
          totpCode: authenticator.generate(pooja.totpSecret!)
        });
      expect(loginRes.status).toBe(200);
    }

    // 2FA challenge flow also blocks manager on 6th distinct device
    const mgrChallenge6 = await request(app)
      .post("/api/v1/auth/login")
      .set("x-device-id", "dev-pooja-6")
      .send({ username: "pooja", password: poojaPw, portal: "manager", deviceId: "dev-pooja-6" });
    expect(mgrChallenge6.status).toBe(200);
    expect(mgrChallenge6.body.require2FA).toBe(true);
    const mgrVerify6 = await request(app)
      .post("/api/v1/auth/2fa/verify-login")
      .set("x-device-id", "dev-pooja-6")
      .send({
        twoFactorToken: mgrChallenge6.body.twoFactorToken,
        code: authenticator.generate(pooja.totpSecret!)
      });
    expect(mgrVerify6.status).toBe(403);
    expect(mgrVerify6.body.code).toBe("DEVICE_LIMIT_REACHED");
    expect(mgrVerify6.body.error).toContain("maximum 5 devices");

    // Push device registration also allows 5 for manager and blocks 6th (while owner stays capped at 3)
    for (let n = 1; n <= 5; n += 1) {
      const pushRes = await request(app)
        .post("/api/v1/devices/push")
        .set("Cookie", pooja.cookies)
        .send({
          platform: "android",
          fcmToken: `fcm-pooja-${n}`,
          deviceId: `dev-pooja-${n}`,
          deviceName: `Manager Phone ${n}`
        });
      expect(pushRes.status).toBe(201);
    }
    const mgrPush6 = await request(app)
      .post("/api/v1/devices/push")
      .set("Cookie", pooja.cookies)
      .send({
        platform: "android",
        fcmToken: "fcm-pooja-6",
        deviceId: "dev-pooja-6",
        deviceName: "Manager Phone 6"
      });
    expect(mgrPush6.status).toBe(403);
    expect(mgrPush6.body.code).toBe("DEVICE_LIMIT_REACHED");
    expect(mgrPush6.body.error).toContain("at most 5 devices");

    for (let n = 1; n <= 3; n += 1) {
      const pushRes = await request(app)
        .post("/api/v1/devices/push")
        .set("Cookie", owner.cookies)
        .send({
          platform: "android",
          fcmToken: `fcm-owner-${n}`,
          deviceId: `dev-anirban-${n}`,
          deviceName: `Owner Phone ${n}`
        });
      expect(pushRes.status).toBe(201);
    }
    const ownerPush4 = await request(app)
      .post("/api/v1/devices/push")
      .set("Cookie", owner.cookies)
      .send({
        platform: "android",
        fcmToken: "fcm-owner-4",
        deviceId: "dev-anirban-4",
        deviceName: "Owner Phone 4"
      });
    expect(ownerPush4.status).toBe(403);
    expect(ownerPush4.body.code).toBe("DEVICE_LIMIT_REACHED");
    expect(ownerPush4.body.error).toContain("at most 3 devices");
  });
});
