import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Stage 7: Android Staff Mobile App, Offline Sync & Photo Verification Tests", () => {
  let housekeepingCookie: string[];
  let waiterCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    // Housekeeping staff login
    const hRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "housekeeping@coastalview.local", password: "Staff@123456" });
    expect(hRes.status).toBe(200);
    housekeepingCookie = hRes.headers["set-cookie"];

    // Waiter staff login
    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    expect(wRes.status).toBe(200);
    waiterCookie = wRes.headers["set-cookie"];
  });

  it("GET /api/v1/staff/tasks returns consolidated dirty rooms and role-relevant tasks", async () => {
    // Room 105 is seeded as dirty
    const res = await request(app)
      .get("/api/v1/staff/tasks")
      .set("Cookie", housekeepingCookie);

    expect(res.status).toBe(200);
    expect(res.body.role).toBe("housekeeping");
    expect(res.body.dirtyRooms).toBeDefined();
    expect(res.body.dirtyRooms.length).toBeGreaterThanOrEqual(1);

    const dirty105 = res.body.dirtyRooms.find((r: any) => r.roomNumber === "105");
    expect(dirty105).toBeDefined();
    expect(dirty105.status).toBe("dirty");
  });

  it("POST /api/v1/staff/verify-cleaning cleans room, logs photo proof, and marks available", async () => {
    const res = await request(app)
      .post("/api/v1/staff/verify-cleaning")
      .set("Cookie", housekeepingCookie)
      .send({
        roomNumber: "105",
        photoData: "data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        notes: "Linen changed, floor sanitized with beach sand cleaned"
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.newStatus).toBe("available");

    // DB verification
    const room105 = db.findRoomByNumber("105");
    expect(room105?.status).toBe("available");

    // Status history check
    const history = db.data.roomStatusHistory.filter(h => h.room_id === "rm_105");
    expect(history.length).toBeGreaterThan(0);
    expect(history[history.length - 1].to_status).toBe("available");
  });

  it("POST /api/v1/staff/sync processes offline queued batch of actions", async () => {
    // 1. Mark Room 101 dirty for test
    const r101 = db.findRoomByNumber("101");
    if (r101) r101.status = "dirty";

    // 2. Create food order for waiter test
    const { order } = db.createOrder({
      source: "guest_portal",
      target_type: "room",
      room_number: "102",
      items: [{ menuItemId: "menu_chai", quantity: 2 }],
      payment_method: "room_bill"
    });
    db.updateOrderStatus(order.id, "ready");

    // Simulate batch flushed by mobile app after reconnecting from coastal Wi-Fi drop
    const queuedActions = [
      {
        id: "act_offline_1",
        type: "clean_room",
        payload: { roomNumber: "101" },
        clientTimestamp: new Date().toISOString()
      },
      {
        id: "act_offline_2",
        type: "deliver_order",
        payload: { orderId: order.id },
        clientTimestamp: new Date().toISOString()
      }
    ];

    const syncRes = await request(app)
      .post("/api/v1/staff/sync")
      .set("Cookie", waiterCookie)
      .send({ actions: queuedActions });

    expect(syncRes.status).toBe(200);
    expect(syncRes.body.syncedCount).toBe(2);
    expect(syncRes.body.results.every((r: any) => r.success)).toBe(true);

    // Verify room 101 became available
    expect(db.findRoomByNumber("101")?.status).toBe("available");

    // Verify order became delivered
    expect(db.findOrderById(order.id)?.status).toBe("delivered");
  });

  it("POST /api/v1/staff/verify-cleaning rejects missing room number with 400", async () => {
    const res = await request(app)
      .post("/api/v1/staff/verify-cleaning")
      .set("Cookie", housekeepingCookie)
      .send({ notes: "No room specified" });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("roomNumber is required");
  });
});
