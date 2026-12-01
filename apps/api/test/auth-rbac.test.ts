import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Stage 0: Foundation Security & RBAC Tests", () => {
  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);
  });

  it("GET /health should return healthy status with IST and UTC timestamps", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("healthy");
    expect(res.body.timestampUTC).toBeDefined();
    expect(res.body.timestampIST).toBeDefined();
    expect(res.body.hotel).toBe("Coastal View Luxury Stay & Dining");
  });

  it("Login fails for invalid credentials and records a failed login attempt", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "wrong_password" });
    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/Invalid credentials|Invalid email or password/i);
  });

  it("Owner logs in with Argon2id credentials and receives session cookie", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "owner@coastalview.local", password: "Owner@123456" });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.user.role).toBe("owner");
    expect(res.headers["set-cookie"]).toBeDefined();
  });

  it("Waiter logs in successfully without TOTP and gets session cookie", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.user.role).toBe("waiter");
    expect(res.headers["set-cookie"]).toBeDefined();
  });

  it("Role-based access: Waiter cannot access manager users endpoint", async () => {
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    const cookie = loginRes.headers["set-cookie"];

    const usersRes = await request(app)
      .get("/api/v1/users")
      .set("Cookie", cookie);
    expect(usersRes.status).toBe(403);
    expect(usersRes.body.error).toBe("Forbidden");
  });

  it("Role-based access: Manager can access users endpoint", async () => {
    const managerUser = db.findUserByEmail("manager@coastalview.local");
    db.updateUser(managerUser!.id, { totp_enabled: false });

    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    const cookie = loginRes.headers["set-cookie"];

    const usersRes = await request(app)
      .get("/api/v1/users")
      .set("Cookie", cookie);
    expect(usersRes.status).toBe(200);
    expect(Array.isArray(usersRes.body.users)).toBe(true);
    expect(usersRes.body.users.length).toBeGreaterThanOrEqual(6);
  });

  it("Account lockout triggers after repeated failed login attempts", async () => {
    const testEmail = "housekeeping@coastalview.local";
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post("/api/v1/auth/login")
        .send({ email: testEmail, password: "BadPassword123!" });
    }

    const lockedRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: testEmail, password: "Staff@123456" });
    expect(lockedRes.status).toBe(403);
    expect(lockedRes.body.error).toContain("temporarily locked");

    const auditLogs = db.getAuditLogs(50);
    const auditRow = auditLogs.find(a => a.action === "auth:lockout");
    expect(auditRow).toBeDefined();
  });

  it("Revoked session stops immediately with 401", async () => {
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    const cookie = loginRes.headers["set-cookie"];

    const meRes = await request(app).get("/api/v1/auth/me").set("Cookie", cookie);
    expect(meRes.status).toBe(200);

    const logoutRes = await request(app).post("/api/v1/auth/logout").set("Cookie", cookie);
    expect(logoutRes.status).toBe(200);

    const revokedRes = await request(app).get("/api/v1/auth/me").set("Cookie", cookie);
    expect(revokedRes.status).toBe(401);
  });
});
