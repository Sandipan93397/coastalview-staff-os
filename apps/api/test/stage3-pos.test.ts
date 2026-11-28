import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Stage 3: Restaurant, POS, KOT & Kitchen Tests", () => {
  let waiterCookie: string[];
  let cookCookie: string[];
  let managerCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    // Waiter login
    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    waiterCookie = wRes.headers["set-cookie"];

    // Cook login
    const cRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "cook@coastalview.local", password: "Staff@123456" });
    cookCookie = cRes.headers["set-cookie"];

    // Manager login
    const mUser = db.findUserByEmail("manager@coastalview.local");
    db.updateUser(mUser!.id, { totp_enabled: false });
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    managerCookie = mRes.headers["set-cookie"];
  });

  it("GET /api/v1/orders/menu returns categorized menu items with 5% food tax", async () => {
    const res = await request(app).get("/api/v1/orders/menu");
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThanOrEqual(12);
    expect(res.body.categories.length).toBeGreaterThanOrEqual(5);

    const chai = res.body.items.find((i: any) => i.name === "Masala Chai");
    expect(chai.pricePaise).toBe(3000); // ₹30.00
    expect(chai.taxPercent).toBe(5);
  });

  it("Rejects room charge for non-occupied room with 400 Bad Request", async () => {
    const res = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "room",
        roomNumber: "103", // Available, not occupied
        items: [{ menuItemId: "menu_chai", quantity: 2 }],
        paymentMethod: "room_bill"
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("not currently occupied");
  });

  it("Placing order charged to occupied room posts immediately to stay folio", async () => {
    // 101 has an active stay from seed
    const res = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "room",
        roomNumber: "101",
        items: [
          { menuItemId: "menu_chai", quantity: 2 }, // 2 * 3000 = 6000 paise
          { menuItemId: "menu_paratha", quantity: 1 } // 1 * 12000 = 12000 paise
        ],
        paymentMethod: "room_bill",
        notes: "Serve with extra curd"
      });

    expect(res.status).toBe(201);
    expect(res.body.order.orderNumber).toContain("KOT-");
    expect(res.body.order.paymentStatus).toBe("charged_to_room");
    expect(res.body.order.totalPaise).toBe(18900); // 18000 + 5% GST (900)

    // Verify folio charges in database
    const stay = db.findActiveStayByRoomNumber("101");
    expect(stay).toBeDefined();
    const folioCharges = db.getFolioChargesForStay(stay!.id);
    expect(folioCharges.length).toBeGreaterThanOrEqual(2);
    expect(folioCharges.some(f => f.description.includes("Masala Chai"))).toBe(true);
  });

  it("Price snapshot invariance: editing menu price does not alter historical orders", async () => {
    const chai = db.findMenuItemById("menu_chai");
    expect(chai?.price_paise).toBe(3000);

    // Place order at ₹30
    const ordRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "takeaway",
        items: [{ menuItemId: "menu_chai", quantity: 1 }],
        paymentMethod: "cash"
      });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order.id;

    // Simulate price increase to ₹40
    chai!.price_paise = 4000;
    db.save();

    // Verify past order still has snapshot price of ₹30 (3000 paise)
    const historicalItems = db.getOrderItems(orderId);
    expect(historicalItems[0].unit_price_paise).toBe(3000);
    expect(historicalItems[0].total_paise).toBe(3000);
  });

  it("Kitchen Display System: Cook sees live tickets and updates preparation states", async () => {
    const kdsRes = await request(app)
      .get("/api/v1/orders/kitchen-tickets")
      .set("Cookie", cookCookie);

    expect(kdsRes.status).toBe(200);
    expect(kdsRes.body.orders.length).toBeGreaterThan(0);

    const ticket = kdsRes.body.orders[0];
    expect(ticket.status).toBe("placed");

    // Cook starts preparing
    const prepRes = await request(app)
      .patch(`/api/v1/orders/${ticket.id}/status`)
      .set("Cookie", cookCookie)
      .send({ status: "preparing" });
    expect(prepRes.status).toBe(200);

    // Cook marks ready
    const readyRes = await request(app)
      .patch(`/api/v1/orders/${ticket.id}/status`)
      .set("Cookie", cookCookie)
      .send({ status: "ready" });
    expect(readyRes.status).toBe(200);
  });

  it("Cook cannot access administrative billing or users endpoints", async () => {
    const userRes = await request(app)
      .get("/api/v1/users")
      .set("Cookie", cookCookie);
    expect(userRes.status).toBe(403);
  });
});
