import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Stage 5: Guest Portal, Razorpay Test Mode & Manager Approval Tests", () => {
  let guestCookie: string[];
  let guestToken: string;
  let managerCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    // Manager login
    const mUser = db.findUserByEmail("manager@coastalview.local");
    db.updateUser(mUser!.id, { totp_enabled: false });
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    managerCookie = mRes.headers["set-cookie"];

    // Find seeded token for room 101
    const tokenRecord = db.findGuestPortalTokenByRoom("101");
    expect(tokenRecord).toBeDefined();
    guestToken = tokenRecord!.token;
  });

  it("POST /api/v1/guest/access with valid QR token returns stay details and session cookie", async () => {
    const res = await request(app)
      .post("/api/v1/guest/access")
      .send({ token: guestToken });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.stay.roomNumber).toBe("101");
    expect(res.headers["set-cookie"]).toBeDefined();

    guestCookie = res.headers["set-cookie"];
  });

  it("POST /api/v1/guest/access rejects invalid token with 400 Bad Request", async () => {
    const res = await request(app)
      .post("/api/v1/guest/access")
      .send({ token: "invalid_fake_token_123" });

    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  it("POST /api/v1/guest/access with room number and fuzzy verification succeeds", async () => {
    // Verified by last name "Sen"
    const res = await request(app)
      .post("/api/v1/guest/access")
      .send({ roomNumber: "101", verificationKey: "Sen" });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.stay.roomNumber).toBe("101");

    // Rejected if wrong name
    const badRes = await request(app)
      .post("/api/v1/guest/access")
      .send({ roomNumber: "101", verificationKey: "WrongGuest" });

    expect(badRes.status).toBe(401);
  });

  it("GET /api/v1/guest/stay returns room details, dates, and current folio balance", async () => {
    const res = await request(app)
      .get("/api/v1/guest/stay")
      .set("Cookie", guestCookie);

    expect(res.status).toBe(200);
    expect(res.body.stay.roomNumber).toBe("101");
    expect(res.body.stay.guestName).toBe("Ananya Sen");
  });

  it("POST /api/v1/guest/orders with room bill enters pending_approval and triggers manager alarm", async () => {
    const menuItems = db.getMenuItems();
    const chai = menuItems.find(m => m.name === "Masala Chai")!;

    const res = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", guestCookie)
      .send({
        paymentMethod: "room_bill",
        items: [{ menuItemId: chai.id, quantity: 2 }]
      });

    expect(res.status).toBe(201);
    expect(res.body.order.status).toBe("pending_approval");
    expect(res.body.order.approvalStatus).toBe("pending");
    expect(res.body.order.roomNumber).toBe("101");

    const orderId = res.body.order.id;

    // Verify folio charges are NOT posted while pending approval
    const stayFolio = db.data.folioCharges.filter(fc => fc.order_id === orderId);
    expect(stayFolio.length).toBe(0);

    // Verify alarm was generated for manager/reception
    const alarms = db.getAlarms();
    const approvalAlarm = alarms.find(a => a.room_number === "101" && a.title.includes("Awaiting Approval"));
    expect(approvalAlarm).toBeDefined();
    expect(approvalAlarm?.target_roles).toContain("manager");
  });

  it("Manager approval flow: Manager approves order, which posts to folio and dispatches to kitchen", async () => {
    const pendingOrders = db.data.orders.filter(o => o.status === "pending_approval");
    expect(pendingOrders.length).toBeGreaterThan(0);
    const orderToApprove = pendingOrders[0];

    // Manager approves
    const res = await request(app)
      .patch(`/api/v1/orders/${orderToApprove.id}/approve`)
      .set("Cookie", managerCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.order.status).toBe("placed");
    expect(res.body.order.approval_status).toBe("approved");

    // Folio charges now posted
    const folioCharges = db.data.folioCharges.filter(fc => fc.order_id === orderToApprove.id);
    expect(folioCharges.length).toBeGreaterThan(0);

    // Alarm now dispatched to kitchen and waiter
    const alarms = db.getAlarms();
    const kdsAlarm = alarms.find(a => a.room_number === "101" && a.title.includes("Approved Order"));
    expect(kdsAlarm).toBeDefined();
    expect(kdsAlarm?.target_roles).toContain("cook");
  });

  it("POST /api/v1/guest/razorpay/create-order generates simulated Razorpay order ID", async () => {
    const res = await request(app)
      .post("/api/v1/guest/razorpay/create-order")
      .set("Cookie", guestCookie)
      .send({ amountPaise: 15000 }); // ₹150.00

    expect(res.status).toBe(200);
    expect(res.body.order.id).toContain("order_test_");
    expect(res.body.order.amountPaise).toBe(15000);
    expect(res.body.order.currency).toBe("INR");
  });

  it("POST /api/v1/guest/razorpay/verify-payment verifies signature and completes order", async () => {
    // 1. Create a food order paid via UPI
    const menuItems = db.getMenuItems();
    const coffee = menuItems.find(m => m.name === "Filter Coffee")!;

    const orderRes = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", guestCookie)
      .send({
        paymentMethod: "upi",
        items: [{ menuItemId: coffee.id, quantity: 1 }]
      });
    const orderId = orderRes.body.order.id;

    // 2. Verify payment
    const verifyRes = await request(app)
      .post("/api/v1/guest/razorpay/verify-payment")
      .set("Cookie", guestCookie)
      .send({
        razorpayOrderId: "order_test_mock123",
        razorpayPaymentId: "pay_test_987654321",
        razorpaySignature: "test_mock_signature",
        orderId
      });

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.verified).toBe(true);

    const updatedOrder = db.data.orders.find(o => o.id === orderId);
    expect(updatedOrder?.payment_status).toBe("paid_upi");
    expect(updatedOrder?.status).toBe("placed");
  });

  it("POST /api/v1/guest/service-request triggers housekeeping call alarm", async () => {
    const res = await request(app)
      .post("/api/v1/guest/service-request")
      .set("Cookie", guestCookie)
      .send({
        requestType: "water",
        notes: "Please deliver 2 extra bottles of 1L water"
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.request.request_type).toBe("water");

    // Check alarm
    const alarms = db.getAlarms();
    const waterAlarm = alarms.find(a => a.room_number === "101" && a.title.includes("Extra Mineral Water"));
    expect(waterAlarm).toBeDefined();
    expect(waterAlarm?.target_roles).toContain("housekeeping");
  });
});
