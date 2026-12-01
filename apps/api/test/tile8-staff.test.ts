import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Tile 8: Staff Roster, Shifts, Attendance & Devices Tests", () => {
  let managerCookie: string[];
  let receptionCookie: string[];
  let waiterCookie: string[];
  let waiterId = "";
  let registeredDeviceId = "";

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];

    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    expect(wRes.status).toBe(200);
    waiterCookie = wRes.headers["set-cookie"];
    waiterId = wRes.body.user.id;
  });

  describe("1. RBAC Guards", () => {
    it("blocks unauthenticated requests with 401", async () => {
      const res = await request(app).get("/api/v1/staff/roster");
      expect(res.status).toBe(401);
    });

    it("blocks non-manager roles from roster and attendance endpoints with 403", async () => {
      const r1 = await request(app)
        .get("/api/v1/staff/roster")
        .set("Cookie", receptionCookie);
      expect(r1.status).toBe(403);

      const r2 = await request(app)
        .get("/api/v1/staff/attendance")
        .set("Cookie", waiterCookie);
      expect(r2.status).toBe(403);
    });
  });

  describe("2. Roster, On-Duty Switch & Attendance Log", () => {
    it("lists full staff roster with roles, PIN status, and device counts", async () => {
      const res = await request(app)
        .get("/api/v1/staff/roster")
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.staff.length).toBeGreaterThanOrEqual(4);
      const waiter = res.body.staff.find((s: any) => s.id === waiterId);
      expect(waiter).toBeDefined();
      expect(waiter.role).toBe("waiter");
    });

    it("toggles staff shift ON and OFF and records attendance punch-in and punch-out", async () => {
      // Manager turns waiter ON duty
      const onRes = await request(app)
        .post(`/api/v1/staff/${waiterId}/shift/toggle`)
        .set("Cookie", managerCookie)
        .send({ onDuty: true });

      expect(onRes.status).toBe(200);
      expect(onRes.body.shift.on_duty).toBe(true);

      // Attendance log should show open punch-in
      const att1 = await request(app)
        .get(`/api/v1/staff/attendance?staffId=${waiterId}`)
        .set("Cookie", managerCookie);
      expect(att1.status).toBe(200);
      expect(att1.body.attendance.length).toBe(1);
      expect(att1.body.attendance[0].punch_out_at).toBeNull();

      // Waiter turns self OFF duty
      const offRes = await request(app)
        .post("/api/v1/staff/shift/toggle")
        .set("Cookie", waiterCookie)
        .send({ onDuty: false });

      expect(offRes.status).toBe(200);
      expect(offRes.body.shift.on_duty).toBe(false);

      // Attendance log should now be punched out with duration_minutes >= 0
      const att2 = await request(app)
        .get(`/api/v1/staff/attendance?staffId=${waiterId}`)
        .set("Cookie", managerCookie);
      expect(att2.status).toBe(200);
      expect(att2.body.attendance[0].punch_out_at).toBeTruthy();
      expect(typeof att2.body.attendance[0].duration_minutes).toBe("number");
    });
  });

  describe("3. Registered Devices Management (Approve & Unbind)", () => {
    it("registers, lists, approves/revokes, and unbinds a staff device with audit logs", async () => {
      const regRes = await request(app)
        .post("/api/v1/devices/push")
        .set("Cookie", waiterCookie)
        .send({
          platform: "android",
          fcmToken: "fcm_test_token_12345",
          deviceName: "Waiter Handheld #1",
          appVersion: "1.2.0"
        });

      expect(regRes.status).toBe(201);
      registeredDeviceId = regRes.body.deviceId;

      const listRes = await request(app)
        .get("/api/v1/devices")
        .set("Cookie", managerCookie);
      expect(listRes.status).toBe(200);
      const dev = listRes.body.devices.find((d: any) => d.id === registeredDeviceId);
      expect(dev).toBeDefined();
      expect(dev.deviceName).toBe("Waiter Handheld #1");

      // Approve/revoke toggle
      const revokeRes = await request(app)
        .patch(`/api/v1/devices/${registeredDeviceId}/approve`)
        .set("Cookie", managerCookie)
        .send({ approved: false });
      expect(revokeRes.status).toBe(200);
      expect(revokeRes.body.device.approved).toBe(false);

      // Unbind device
      const delRes = await request(app)
        .delete(`/api/v1/devices/${registeredDeviceId}`)
        .set("Cookie", managerCookie);
      expect(delRes.status).toBe(204);

      const audits = db.getAuditLogs().filter(a => a.action === "device:unbound" || a.action === "device:revoked");
      expect(audits.length).toBeGreaterThanOrEqual(2);
    });
  });
});
