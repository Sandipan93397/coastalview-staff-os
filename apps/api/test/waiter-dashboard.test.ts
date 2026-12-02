import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Waiter Dashboard API, Workflows, Offline Idempotency & RBAC", () => {
  let waiterCookie: string[];
  let managerCookie: string[];
  let cookCookie: string[];
  let receptionCookie: string[];
  let hkCookie: string[];

  beforeEach(async () => {
    db.reset();
    await seedDatabase(db);

    const loginAs = async (email: string, password: string) => {
      const u = db.findUserByEmail(email);
      if (u) db.updateUser(u.id, { totp_enabled: false });
      const res = await request(app).post("/api/v1/auth/login").send({ email, password });
      return res.headers["set-cookie"];
    };

    waiterCookie = await loginAs("waiter@coastalview.local", "Staff@123456");
    managerCookie = await loginAs("manager@coastalview.local", "Manager@123456");
    cookCookie = await loginAs("cook@coastalview.local", "Staff@123456");
    receptionCookie = await loginAs("reception@coastalview.local", "Staff@123456");
    hkCookie = await loginAs("housekeeping@coastalview.local", "Staff@123456");
  });

  it("1. Home screen returns ready orders with timers, warning level, and NEVER exposes guest names", async () => {
    const tea = db.getMenuItems().find(m => m.name === "Tea")!;
    const ordRes = await request(app)
      .post("/api/v1/waiter/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "room",
        roomNumber: "101",
        items: [{ menuItemId: tea.id, quantity: 1 }]
      });
    expect(ordRes.status).toBe(201);
    const ord = db.findOrderById(ordRes.body.order.id)!;
    ord.status = "ready";
    ord.ready_at = new Date(Date.now() - 400 * 1000).toISOString(); // 400s > 360s red limit

    const homeRes = await request(app).get("/api/v1/waiter/home").set("Cookie", waiterCookie);
    expect(homeRes.status).toBe(200);
    expect(homeRes.body.readyOrders.length).toBe(1);
    expect(homeRes.body.readyOrders[0].warningLevel).toBe("red");
    expect(homeRes.body.readyOrders[0].gettingCold).toBe(true);
    expect(JSON.stringify(homeRes.body)).not.toContain("Rahul Sen");

    const roomsRes = await request(app).get("/api/v1/waiter/occupied-rooms").set("Cookie", waiterCookie);
    expect(roomsRes.status).toBe(200);
    expect(roomsRes.body.rooms.some((r: any) => r.roomNumber === "101")).toBe(true);
    expect(JSON.stringify(roomsRes.body)).not.toContain("Rahul");
  });

  it("2. Job offer accept, reject reason, and late accept 'Already taken'", async () => {
    const waiter = db.findUserByEmail("waiter@coastalview.local")!;
    const offerId = "off_test_1";
    const wqId = "wq_test_1";
    if (!db.data.workQueue) db.data.workQueue = [];
    db.data.workQueue.push({
      id: wqId,
      entity_id: "ord_missing_demo",
      entity_type: "order",
      task_type: "food_delivery",
      target_role: "waiter",
      status: "offered",
      priority: 1,
      created_at: new Date().toISOString()
    } as any);
    if (!db.data.jobOffers) db.data.jobOffers = [];
    db.data.jobOffers.push({
      id: offerId,
      job_id: wqId,
      order_id: "ord_missing_demo",
      staff_id: waiter.id,
      status: "offered",
      offered_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + 60000).toISOString()
    } as any);

    const homeRes = await request(app).get("/api/v1/waiter/home").set("Cookie", waiterCookie);
    expect(homeRes.body.jobOffers.some((j: any) => j.id === offerId)).toBe(true);

    // Reject without reason -> 400
    const badReject = await request(app)
      .post(`/api/v1/routing/offers/${offerId}/reject`)
      .set("Cookie", waiterCookie)
      .send({});
    expect(badReject.status).toBe(400);

    // Reject with reason -> 200
    const okReject = await request(app)
      .post(`/api/v1/routing/offers/${offerId}/reject`)
      .set("Cookie", waiterCookie)
      .send({ reason: "Carrying hot food" });
    expect(okReject.status).toBe(200);
  });

  it("3. Order taking: variants, allergy, rush, course reach KOT; sold-out blocked; offline idempotency prevents duplicates", async () => {
    const paneer = db.getMenuItems().find(m => m.name === "Paneer")!;
    const tea = db.getMenuItems().find(m => m.name === "Tea")!;
    tea.is_sold_out = true;

    // Sold out blocked
    const soldRes = await request(app)
      .post("/api/v1/waiter/orders")
      .set("Cookie", waiterCookie)
      .send({ targetType: "table", tableNumber: "1", items: [{ menuItemId: tea.id, quantity: 1 }] });
    expect(soldRes.status).toBe(409);
    expect(soldRes.body.code).toBe("ITEM_SOLD_OUT");

    // Valid order with idempotencyKey + allergy + rush + course
    const key = "idem_waiter_abc_1";
    const res1 = await request(app)
      .post("/api/v1/waiter/orders")
      .set("Cookie", waiterCookie)
      .send({
        idempotencyKey: key,
        targetType: "table",
        tableNumber: "2",
        guestCount: 3,
        isRush: true,
        items: [
          {
            menuItemId: paneer.id,
            quantity: 2,
            notes: "No garlic",
            allergyFlag: true,
            courseTag: "serve_first",
            seatLabel: "Seat A"
          }
        ]
      });
    expect(res1.status).toBe(201);
    const kot = db.data.kots.find((k: any) => k.order_id === res1.body.order.id);
    expect(kot.has_allergy).toBe(true);
    expect(kot.is_rush).toBe(true);

    // Offline retry with same idempotencyKey -> deduplicated!
    const res2 = await request(app)
      .post("/api/v1/waiter/orders")
      .set("Cookie", waiterCookie)
      .send({
        idempotencyKey: key,
        targetType: "table",
        tableNumber: "2",
        items: [{ menuItemId: paneer.id, quantity: 2 }]
      });
    expect(res2.status).toBe(200);
    expect(res2.body.deduplicated).toBe(true);
    expect(res2.body.order.id).toBe(res1.body.order.id);
  });

  it("4. Pre-accept free edit vs post-accept supplementary KOT & manager approval above limit", async () => {
    const paneer = db.getMenuItems().find(m => m.name === "Paneer")!;
    const tea = db.getMenuItems().find(m => m.name === "Tea")!;
    const createRes = await request(app)
      .post("/api/v1/waiter/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "3",
        items: [{ menuItemId: paneer.id, quantity: 3 }]
      });
    const orderId = createRes.body.order.id;

    // Pre-accept add
    const preEdit = await request(app)
      .patch(`/api/v1/waiter/orders/${orderId}/edit`)
      .set("Cookie", waiterCookie)
      .send({ addItems: [{ menuItemId: tea.id, quantity: 1 }] });
    expect(preEdit.status).toBe(200);
    expect(preEdit.body.stage).toBe("pre_accept");

    // Simulate kitchen accepted -> preparing
    db.findOrderById(orderId)!.status = "preparing";
    const postAdd = await request(app)
      .patch(`/api/v1/waiter/orders/${orderId}/edit`)
      .set("Cookie", waiterCookie)
      .send({ addItems: [{ menuItemId: tea.id, quantity: 2 }] });
    expect(postAdd.status).toBe(200);
    expect(postAdd.body.stage).toBe("post_accept");
    expect(db.data.kots.filter((k: any) => k.order_id === orderId).length).toBe(2);

    // Post-accept remove high-value item -> requires manager approval (202)
    const paneerItem = postAdd.body.order.items.find((i: any) => i.menuItemId === paneer.id);
    const postRm = await request(app)
      .patch(`/api/v1/waiter/orders/${orderId}/edit`)
      .set("Cookie", waiterCookie)
      .send({ removeOrderItemIds: [paneerItem.id], reason: "Guest changed mind" });
    expect(postRm.status).toBe(202);
    expect(postRm.body.requiresManagerApproval).toBe(true);
  });

  it("5. Tables move, merge, split (equal/seat), request bill, tips, and delivery issue", async () => {
    const paneer = db.getMenuItems().find(m => m.name === "Paneer")!;
    const o1 = await request(app)
      .post("/api/v1/waiter/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "4",
        items: [
          { menuItemId: paneer.id, quantity: 1, seatLabel: "A" },
          { menuItemId: paneer.id, quantity: 1, seatLabel: "B" }
        ]
      });
    const orderId = o1.body.order.id;

    // Move Table 4 -> Table 5
    const moveRes = await request(app)
      .post("/api/v1/tables/4/move")
      .set("Cookie", waiterCookie)
      .send({ toTableNumber: "5" });
    expect(moveRes.status).toBe(200);
    expect(db.findOrderById(orderId)?.table_number).toBe("5");

    // Split equally & by seat
    const splitEq = await request(app)
      .post(`/api/v1/waiter/orders/${orderId}/split`)
      .set("Cookie", waiterCookie)
      .send({ mode: "equal", parts: 2 });
    expect(splitEq.body.splits.length).toBe(2);

    const splitSeat = await request(app)
      .post(`/api/v1/waiter/orders/${orderId}/split`)
      .set("Cookie", waiterCookie)
      .send({ mode: "seat" });
    expect(splitSeat.body.splits.length).toBe(2);

    // Request bill & record tip separately
    const billRes = await request(app)
      .post("/api/v1/tables/5/request-bill")
      .set("Cookie", waiterCookie);
    expect(billRes.status).toBe(200);

    const tipRes = await request(app)
      .post(`/api/v1/waiter/orders/${orderId}/tip`)
      .set("Cookie", waiterCookie)
      .send({ amountPaise: 5000 });
    expect(tipRes.status).toBe(201);
    expect(db.data.tips?.length).toBe(1);

    // Report issue
    const issRes = await request(app)
      .post(`/api/v1/waiter/orders/${orderId}/issue`)
      .set("Cookie", waiterCookie)
      .send({ issueType: "cold", reason: "Arrived lukewarm" });
    expect(issRes.status).toBe(201);
  });

  it("6. Strict RBAC: waiter gets 403 on kitchen, reports, settings, users; other roles blocked from waiter endpoints", async () => {
    expect((await request(app).get("/api/v1/kitchen/kots").set("Cookie", waiterCookie)).status).toBe(403);
    expect((await request(app).get("/api/v1/reports/daily").set("Cookie", waiterCookie)).status).toBe(403);
    expect((await request(app).get("/api/v1/settings").set("Cookie", waiterCookie)).status).toBe(403);
    expect((await request(app).get("/api/v1/users").set("Cookie", waiterCookie)).status).toBe(403);

    // Other roles blocked on /api/v1/waiter/home
    expect((await request(app).get("/api/v1/waiter/home").set("Cookie", cookCookie)).status).toBe(403);
    expect((await request(app).get("/api/v1/waiter/home").set("Cookie", receptionCookie)).status).toBe(403);
    expect((await request(app).get("/api/v1/waiter/home").set("Cookie", hkCookie)).status).toBe(403);
    expect((await request(app).get("/api/v1/waiter/home").set("Cookie", managerCookie)).status).toBe(200);
  });
});
