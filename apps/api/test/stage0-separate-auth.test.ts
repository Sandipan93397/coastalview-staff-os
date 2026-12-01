import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Stage 0: Separate Logins Per Role, Strict RBAC & Device PIN Tests", () => {
  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });
  }, 30000);

  // 1. Role-specific login pages & Cross-portal isolation
  it("Each role logs in on its own portal and returns the correct redirectUrl", async () => {
    // a. Manager on /manager
    const mgrRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "manager", password: "Manager@123456", portal: "manager" });
    expect(mgrRes.status).toBe(200);
    expect(mgrRes.body.success).toBe(true);
    expect(mgrRes.body.user.role).toBe("manager");
    expect(mgrRes.body.redirectUrl).toBe("/");
    expect(mgrRes.headers["set-cookie"]).toBeDefined();

    // b. Owner on /manager
    const ownerRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "owner", password: "Owner@123456", portal: "manager" });
    expect(ownerRes.status).toBe(200);
    expect(ownerRes.body.redirectUrl).toBe("/");

    // c. Reception on /staff
    const recRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "reception", password: "Staff@123456", portal: "staff" });
    expect(recRes.status).toBe(200);
    expect(recRes.body.user.role).toBe("reception");
    expect(recRes.body.redirectUrl).toBe("/");

    // d. Waiter on /staff -> redirects to /pos
    const waiterRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "waiter", password: "Staff@123456", portal: "staff" });
    expect(waiterRes.status).toBe(200);
    expect(waiterRes.body.redirectUrl).toBe("/pos");

    // e. Housekeeping on /staff -> redirects to /housekeeping
    const hkRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "housekeeping", password: "Staff@123456", portal: "staff" });
    expect(hkRes.status).toBe(200);
    expect(hkRes.body.redirectUrl).toBe("/housekeeping");

    // f. Cook on /kitchen -> redirects to /kitchen-kds
    const cookRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "cook", password: "Staff@123456", portal: "kitchen" });
    expect(cookRes.status).toBe(200);
    expect(cookRes.body.user.role).toBe("cook");
    expect(cookRes.body.redirectUrl).toBe("/kitchen-kds");

    // g. Universal /login signs in any valid role
    const univRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "cook", password: "Staff@123456", portal: "all" });
    expect(univRes.status).toBe(200);
    expect(univRes.body.redirectUrl).toBe("/kitchen-kds");
  });

  // 2. Cross-Portal Rejection
  it("A cook logging in on /manager is rejected with 403 and NOT signed in", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "cook", password: "Staff@123456", portal: "manager" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("This account cannot use this page");
    // Ensure no session cookie was issued
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("A receptionist logging in on /kitchen is rejected with 403 and NOT signed in", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "reception", password: "Staff@123456", portal: "kitchen" });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("This account cannot use this page");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  // 3. API Permission Matrix across all roles
  it("Every protected endpoint enforces RBAC: wrong role receives 403 Forbidden", async () => {
    // Cook login
    const cookLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "cook", password: "Staff@123456", portal: "kitchen" });
    const cookCookie = cookLogin.headers["set-cookie"];

    // Waiter login
    const waiterLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "waiter", password: "Staff@123456", portal: "staff" });
    const waiterCookie = waiterLogin.headers["set-cookie"];

    // Reception login
    const recLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "reception", password: "Staff@123456", portal: "staff" });
    const recCookie = recLogin.headers["set-cookie"];

    // Manager login
    const mgrLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "manager", password: "Manager@123456", portal: "manager" });
    const mgrCookie = mgrLogin.headers["set-cookie"];

    // a. Cook cannot reach user management (403)
    const cookUserRes = await request(app).get("/api/v1/users").set("Cookie", cookCookie);
    expect(cookUserRes.status).toBe(403);

    // b. Waiter cannot reach user management (403)
    const waiterUserRes = await request(app).get("/api/v1/users").set("Cookie", waiterCookie);
    expect(waiterUserRes.status).toBe(403);

    // c. Reception cannot reach user management (403)
    const recUserRes = await request(app).get("/api/v1/users").set("Cookie", recCookie);
    expect(recUserRes.status).toBe(403);

    // d. Manager CAN reach user management (200)
    const mgrUserRes = await request(app).get("/api/v1/users").set("Cookie", mgrCookie);
    expect(mgrUserRes.status).toBe(200);
    expect(mgrUserRes.body.users.length).toBeGreaterThan(0);

    // e. Waiter cannot access reports (403)
    const waiterRepRes = await request(app).get("/api/v1/reports/daily-flash").set("Cookie", waiterCookie);
    expect(waiterRepRes.status).toBe(403);

    // f. Cook cannot access reports (403)
    const cookRepRes = await request(app).get("/api/v1/reports/daily-flash").set("Cookie", cookCookie);
    expect(cookRepRes.status).toBe(403);

    // g. Manager CAN access reports (200)
    const mgrRepRes = await request(app).get("/api/v1/reports/daily-flash").set("Cookie", mgrCookie);
    expect(mgrRepRes.status).toBe(200);
  });

  // 4. Deactivated Account Session Revocation
  it("A disabled account's active sessions stop working immediately", async () => {
    // 1. Waiter logs in and gets an active session
    const waiterLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "waiter", password: "Staff@123456", portal: "staff" });
    const waiterCookie = waiterLogin.headers["set-cookie"];

    // Verify session works
    const check1 = await request(app).get("/api/v1/auth/me").set("Cookie", waiterCookie);
    expect(check1.status).toBe(200);

    // 2. Manager disables the waiter account
    const mgrLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "manager", password: "Manager@123456", portal: "manager" });
    const mgrCookie = mgrLogin.headers["set-cookie"];

    const waiterUser = db.findUserByUsernameOrEmail("waiter");
    const disableRes = await request(app)
      .patch(`/api/v1/users/${waiterUser!.id}/status`)
      .set("Cookie", mgrCookie)
      .send({ isActive: false, reason: "Disciplinary action" });
    expect(disableRes.status).toBe(200);

    // 3. Waiter's active session is immediately rejected with 401
    const check2 = await request(app).get("/api/v1/auth/me").set("Cookie", waiterCookie);
    expect(check2.status).toBe(401);
    expect(check2.body.error).toMatch(/deactivated|revoked|required/i);

    // Re-enable waiter for subsequent tests
    await request(app)
      .patch(`/api/v1/users/${waiterUser!.id}/status`)
      .set("Cookie", mgrCookie)
      .send({ isActive: true });
  });

  // 5. Account Lockout after 5 failed attempts
  it("Account lockout triggers after 5 failed password attempts", async () => {
    const targetUser = "reception";

    for (let i = 0; i < 4; i++) {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .send({ identifier: targetUser, password: "WrongPassword999!" });
      expect(res.status).toBe(401);
      expect(res.body.error).toBe("Invalid credentials");
    }

    // 5th attempt triggers lockout
    const res5 = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: targetUser, password: "WrongPassword999!" });
    expect(res5.status).toBe(401);
    expect(res5.body.error).toContain("Account locked");

    // 6th attempt is blocked with 403
    const res6 = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: targetUser, password: "Staff@123456" });
    expect(res6.status).toBe(403);
    expect(res6.body.error).toContain("temporarily locked");

    // Unlock user for other tests
    const u = db.findUserByUsernameOrEmail(targetUser);
    db.updateUser(u!.id, { locked_until: null, failed_login_count: 0 });
  });

  // 6. Registered Device & PIN Login
  it("A PIN works only on a registered device and is strictly forbidden for owner/manager/reception", async () => {
    // Manager login to register a shared tablet
    const mgrLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "manager", password: "Manager@123456", portal: "manager" });
    const mgrCookie = mgrLogin.headers["set-cookie"];

    // Register a kitchen tablet
    const regRes = await request(app)
      .post("/api/v1/auth/devices/register")
      .set("Cookie", mgrCookie)
      .send({ name: "Kitchen Tablet 1", allowedRoles: ["cook"] });
    expect(regRes.status).toBe(201);
    const { deviceToken } = regRes.body;
    expect(deviceToken).toBeDefined();

    // a. Attempt PIN login with an unregistered device token -> 403
    const badDevRes = await request(app)
      .post("/api/v1/auth/pin-login")
      .send({ deviceToken: "invalid_dev_token", identifier: "cook", pin: "5678" });
    expect(badDevRes.status).toBe(403);

    // b. Attempt PIN login with reception role on valid device -> 403 Forbidden
    const recPinRes = await request(app)
      .post("/api/v1/auth/pin-login")
      .send({ deviceToken, identifier: "reception", pin: "1234" });
    expect(recPinRes.status).toBe(403);
    expect(recPinRes.body.error).toContain("PIN login is not permitted for management or front desk roles");

    // c. Attempt PIN login with manager role -> 403 Forbidden
    const mgrPinRes = await request(app)
      .post("/api/v1/auth/pin-login")
      .send({ deviceToken, identifier: "manager", pin: "1234" });
    expect(mgrPinRes.status).toBe(403);

    // d. Valid PIN login for Cook on registered device -> 200 OK
    const cookPinRes = await request(app)
      .post("/api/v1/auth/pin-login")
      .send({ deviceToken, identifier: "cook", pin: "5678" });
    expect(cookPinRes.status).toBe(200);
    expect(cookPinRes.body.user.role).toBe("cook");
    expect(cookPinRes.body.redirectUrl).toBe("/kitchen-kds");
    expect(cookPinRes.headers["set-cookie"]).toBeDefined();

    // e. 3 failed PIN attempts triggers PIN lockout
    const u = db.findUserByUsernameOrEmail("cook");
    db.updateUser(u!.id, { failed_pin_count: 0, pin_locked_until: null });

    for (let i = 0; i < 2; i++) {
      const pRes = await request(app)
        .post("/api/v1/auth/pin-login")
        .send({ deviceToken, identifier: "cook", pin: "0000" });
      expect(pRes.status).toBe(401);
    }

    const pRes3 = await request(app)
      .post("/api/v1/auth/pin-login")
      .send({ deviceToken, identifier: "cook", pin: "0000" });
    expect(pRes3.status).toBe(401);
    expect(pRes3.body.error).toContain("PIN locked");

    // Next PIN attempt is blocked with 403
    const pRes4 = await request(app)
      .post("/api/v1/auth/pin-login")
      .send({ deviceToken, identifier: "cook", pin: "5678" });
    expect(pRes4.status).toBe(403);
    expect(pRes4.body.error).toContain("PIN is temporarily locked");
  });

  // 7. Dev Role Switcher Flag Integrity
  it("Dev role switcher endpoint returns 404 when ENABLE_DEV_ROLE_SWITCHER is false", async () => {
    // When flag is disabled (default in production)
    const originalEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";

    const res = await request(app)
      .post("/api/v1/auth/demo-switch")
      .send({ role: "manager" });

    expect(res.status).toBe(404);
    expect(res.body.error).toContain("disabled");

    process.env.NODE_ENV = originalEnv;
  });
});
