import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Staff Duty Attendance & Workload Ranking (Owner & Manager only)", () => {
  let ownerCookie: string[];
  let managerCookie: string[];
  let waiterCookie: string[];

  beforeEach(async () => {
    db.reset();
    await seedDatabase(db);
    for (const email of ["owner@coastalview.local", "manager@coastalview.local", "waiter@coastalview.local"]) {
      const u = db.findUserByEmail(email);
      if (u) db.updateUser(u.id, { totp_enabled: false });
    }
    ownerCookie = (await request(app).post("/api/v1/auth/login").send({ email: "owner@coastalview.local", password: "Owner@123456" })).headers["set-cookie"];
    managerCookie = (await request(app).post("/api/v1/auth/login").send({ email: "manager@coastalview.local", password: "Manager@123456" })).headers["set-cookie"];
    waiterCookie = (await request(app).post("/api/v1/auth/login").send({ email: "waiter@coastalview.local", password: "Staff@123456" })).headers["set-cookie"];
  });

  it("logs on-duty & off-duty punches and ranks staff workload for Owner and Manager, blocking Waiter with 403", async () => {
    // Waiter toggles off-duty then on-duty
    await request(app).post("/api/v1/staff/shift/toggle").set("Cookie", waiterCookie).send({ onDuty: false });
    await request(app).post("/api/v1/staff/shift/toggle").set("Cookie", waiterCookie).send({ onDuty: true });
    await request(app).post("/api/v1/staff/shift/toggle").set("Cookie", waiterCookie).send({ onDuty: false });

    // Waiter delivers 1 order
    const tea = db.getMenuItems().find(m => m.name === "Tea")!;
    const ord = await request(app)
      .post("/api/v1/waiter/orders")
      .set("Cookie", waiterCookie)
      .send({ targetType: "table", tableNumber: "1", items: [{ menuItemId: tea.id, quantity: 1 }] });
    await request(app).post(`/api/v1/waiter/orders/${ord.body.order.id}/deliver`).set("Cookie", waiterCookie).send({});

    // Owner & Manager both see attendance & workload
    const attOwner = await request(app).get("/api/v1/staff/attendance").set("Cookie", ownerCookie);
    expect(attOwner.status).toBe(200);
    expect(attOwner.body.attendance.length).toBeGreaterThanOrEqual(1);

    const wlMgr = await request(app).get("/api/v1/staff/workload").set("Cookie", managerCookie);
    expect(wlMgr.status).toBe(200);
    const waiterRow = wlMgr.body.workload.find((w: any) => w.role === "waiter");
    expect(waiterRow.completedWork).toBe(1);
    expect(waiterRow.activityStatus).toBe("top");
    expect(wlMgr.body.workload.some((w: any) => w.activityStatus === "idle")).toBe(true);

    // Waiter is blocked from viewing staff attendance & workload
    expect((await request(app).get("/api/v1/staff/attendance").set("Cookie", waiterCookie)).status).toBe(403);
    expect((await request(app).get("/api/v1/staff/workload").set("Cookie", waiterCookie)).status).toBe(403);
  });

  it("filters daily/monthly order-taking records for Manager/Owner and cleans up demo accounts safely", async () => {
    const tea = db.getMenuItems().find(m => m.name === "Tea")!;
    const ord = await request(app)
      .post("/api/v1/waiter/orders")
      .set("Cookie", waiterCookie)
      .send({ targetType: "table", tableNumber: "2", items: [{ menuItemId: tea.id, quantity: 2 }] });
    expect(ord.status).toBe(201);

    const today = new Date().toISOString().slice(0, 10);
    const month = today.slice(0, 7);

    const dayRes = await request(app).get(`/api/v1/staff/workload?date=${today}`).set("Cookie", ownerCookie);
    expect(dayRes.status).toBe(200);
    expect(dayRes.body.orderRecords.length).toBeGreaterThanOrEqual(1);
    expect(dayRes.body.orderRecords[0].takenByUserId).toBe("usr_waiter");

    const monthRes = await request(app)
      .get(`/api/v1/staff/workload?month=${month}&staffId=usr_waiter`)
      .set("Cookie", managerCookie);
    expect(monthRes.status).toBe(200);
    expect(monthRes.body.orderRecords.some((r: any) => r.id === ord.body.order.id)).toBe(true);

    // Create a real staff user (Tarun) via API and run cleanup-demo as Owner
    const createTarun = await request(app)
      .post("/api/v1/users")
      .set("Cookie", ownerCookie)
      .send({
        username: "tarun",
        email: "tarun@coastalview.local",
        fullName: "Tarun",
        role: "waiter"
      });
    expect(createTarun.status).toBe(201);
    const tarunId = createTarun.body.user.id;

    const cleanupRes = await request(app).post("/api/v1/users/cleanup-demo").set("Cookie", ownerCookie);
    expect(cleanupRes.status).toBe(200);
    expect(cleanupRes.body.deactivatedCount).toBeGreaterThanOrEqual(1);

    // Tarun and current logged-in Owner stay active; demo Lead Cook / Manager are deactivated
    expect(db.findUserById(tarunId)?.is_active).not.toBe(false);
    expect(db.findUserById("usr_owner")?.is_active).not.toBe(false);
    expect(db.findUserById("usr_cook")?.is_active).toBe(false);
    expect(db.findUserById("usr_manager")?.is_active).toBe(false);
  });
});
