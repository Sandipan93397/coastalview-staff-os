import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "fs";
import path from "path";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { getNeutralMismatchMessage } from "../src/modules/guest/guest.router.js";

describe("Guest Food Portal (No QR Tokens, Room + Name Confirmation, Anti-Fraud & Privacy)", () => {
  let managerCookie: string[];
  let receptionCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    const mUser = db.findUserByEmail("manager@coastalview.local");
    db.updateUser(mUser!.id, { totp_enabled: false });
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    managerCookie = mRes.headers["set-cookie"];

    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    receptionCookie = rRes.headers["set-cookie"];
  });

  beforeEach(async () => {
    db.reset();
    await seedDatabase(db);
    const mUser = db.findUserByEmail("manager@coastalview.local");
    db.updateUser(mUser!.id, { totp_enabled: false });
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    managerCookie = mRes.headers["set-cookie"];
    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    receptionCookie = rRes.headers["set-cookie"];
  });

  it("1. Correct room and fuzzy/secondary name: verified, menu opens, order reaches manager as verified", async () => {
    // Fuzzy match: title + reversed order ("Mr. Sen Rahul")
    const sessionRes = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Mr. Sen Rahul", deviceId: "dev_101" });

    expect(sessionRes.status).toBe(200);
    expect(sessionRes.body.verificationStatus).toBe("verified");
    expect(sessionRes.body.message).toBeNull();

    const setCookie = sessionRes.headers["set-cookie"];
    expect(setCookie).toBeDefined();
    expect(setCookie.join(";")).toContain("HttpOnly");
    expect(setCookie.join(";")).toContain("SameSite=Lax");

    // Secondary stay guest also verifies ("Ananya Sen" in room 101)
    const secRes = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Ananya Sen", deviceId: "dev_101_b" });
    expect(secRes.status).toBe(200);
    expect(secRes.body.verificationStatus).toBe("verified");

    // Menu opens
    const menuRes = await request(app).get("/api/v1/guest/menu");
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.items.length).toBeGreaterThan(0);

    const chai = db.getMenuItems().find(m => m.name === "Tea")!;
    const orderRes = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", setCookie)
      .send({
        paymentChoice: "room_bill",
        items: [{ menuItemId: chai.id, quantity: 2 }]
      });

    expect(orderRes.status).toBe(201);
    expect(orderRes.body.order.status).toBe("pending_approval");
    expect(orderRes.body.order.trackingId).toBeDefined();

    // Manager sees verified order with typed name and real lead guest name
    const pendingRes = await request(app)
      .get("/api/v1/orders/pending-approvals")
      .set("Cookie", managerCookie);
    expect(pendingRes.status).toBe(200);
    const card = pendingRes.body.pendingOrders.find((o: any) => o.id === orderRes.body.order.id);
    expect(card).toBeDefined();
    expect(card.verificationStatus).toBe("verified");
    expect(card.typedName).toBe("Mr. Sen Rahul");
    expect(card.realLeadGuestName).toBe("Rahul Sen");

    // Manager approves -> folio posted & KDS alarm created
    const appRes = await request(app)
      .patch(`/api/v1/orders/${card.id}/approve`)
      .set("Cookie", managerCookie);
    expect(appRes.status).toBe(200);
    expect(["placed", "confirmed"]).toContain(appRes.body.order.status);
    expect(appRes.body.order.approvalStatus).toBe("approved");
  });

  it("2. Wrong name, unoccupied room, and nonexistent room return IDENTICAL status, shape, neutral message, and padded timing", async () => {
    const t1 = Date.now();
    const wrongName = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Completely Wrong", deviceId: "dev_p1" });
    const d1 = Date.now() - t1;

    const t2 = Date.now();
    const unoccupied = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "103", guestName: "Completely Wrong", deviceId: "dev_p2" });
    const d2 = Date.now() - t2;

    const t3 = Date.now();
    const nonexistent = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "999", guestName: "Completely Wrong", deviceId: "dev_p3" });
    const d3 = Date.now() - t3;

    expect(wrongName.status).toBe(200);
    expect(unoccupied.status).toBe(200);
    expect(nonexistent.status).toBe(200);

    // Identical keys & message
    expect(Object.keys(wrongName.body).sort()).toEqual(Object.keys(unoccupied.body).sort());
    expect(Object.keys(wrongName.body).sort()).toEqual(Object.keys(nonexistent.body).sort());

    expect(wrongName.body.verificationStatus).toBe("not_verified");
    expect(unoccupied.body.verificationStatus).toBe("not_verified");
    expect(nonexistent.body.verificationStatus).toBe("not_verified");

    const expectedNeutral = getNeutralMismatchMessage();
    expect(wrongName.body.message).toBe(expectedNeutral);
    expect(unoccupied.body.message).toBe(expectedNeutral);
    expect(nonexistent.body.message).toBe(expectedNeutral);

    // Never reveal real guest name or occupancy
    expect(JSON.stringify(wrongName.body)).not.toContain("Rahul");
    expect(JSON.stringify(unoccupied.body)).not.toContain("available");

    // Constant-time floor & tight variance
    expect(d1).toBeGreaterThanOrEqual(45);
    expect(d2).toBeGreaterThanOrEqual(45);
    expect(d3).toBeGreaterThanOrEqual(45);
    expect(Math.max(d1, d2, d3) - Math.min(d1, d2, d3)).toBeLessThan(200);
  });

  it("3. Mismatch order is flagged, emits name_mismatch alarm, blocks room bill until Confirmed by phone, and can be edited/rejected", async () => {
    const sRes = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Wrong Person", deviceId: "dev_mis" });
    const cookie = sRes.headers["set-cookie"];
    const paneer = db.getMenuItems().find(m => m.name === "Paneer")!;

    const orderRes = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", cookie)
      .send({
        paymentChoice: "room_bill",
        items: [{ menuItemId: paneer.id, quantity: 1 }]
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order.id;

    // name_mismatch alarm generated
    const mismatchAlarm = db.getAlarms().find(a => a.category === "name_mismatch" && a.room_number === "101");
    expect(mismatchAlarm).toBeDefined();

    // Manager tries to approve BEFORE phone confirmation -> BLOCKED
    const blockedApprove = await request(app)
      .patch(`/api/v1/orders/${orderId}/approve`)
      .set("Cookie", managerCookie);
    expect(blockedApprove.status).toBe(400);
    expect(blockedApprove.body.error).toContain("NAME MISMATCH");

    // Manager records phone confirmation
    const confirmRes = await request(app)
      .post(`/api/v1/orders/${orderId}/confirm-call`)
      .set("Cookie", managerCookie);
    expect(confirmRes.status).toBe(200);
    expect(["usr_manager", "Pooja Sharma"]).toContain(confirmRes.body.order.callConfirmedBy ?? confirmRes.body.order.call_confirmed_by);
    expect(confirmRes.body.order.callConfirmedAt ?? confirmRes.body.order.call_confirmed_at).toBeDefined();

    // Manager edits quantity before approving
    const editRes = await request(app)
      .patch(`/api/v1/orders/${orderId}/edit`)
      .set("Cookie", managerCookie)
      .send({ items: [{ menuItemId: paneer.id, quantity: 2 }], notes: "Extra spicy" });
    expect(editRes.status).toBe(200);
    expect(editRes.body.order.subtotalPaise ?? editRes.body.order.subtotal_paise).toBe(paneer.price_paise * 2);

    // Now manager approves -> succeeds
    const approveRes = await request(app)
      .patch(`/api/v1/orders/${orderId}/approve`)
      .set("Cookie", managerCookie);
    expect(approveRes.status).toBe(200);
    expect(["placed", "confirmed"]).toContain(approveRes.body.order.status);
    expect(approveRes.body.order.approvalStatus).toBe("approved");

    // Test reject with mandatory reason on a second mismatch order
    const order2 = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", cookie)
      .send({ paymentChoice: "room_bill", items: [{ menuItemId: paneer.id, quantity: 1 }] });
    const noReasonRes = await request(app)
      .patch(`/api/v1/orders/${order2.body.order.id}/decline`)
      .set("Cookie", managerCookie)
      .send({});
    expect(noReasonRes.status).toBe(400);

    const rejectRes = await request(app)
      .patch(`/api/v1/orders/${order2.body.order.id}/decline`)
      .set("Cookie", managerCookie)
      .send({ reason: "Guest confirmed they did not order" });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.order.status).toBe("cancelled");
    expect(rejectRes.body.order.cancelReason ?? rejectRes.body.order.rejectionReason ?? rejectRes.body.order.rejection_reason).toBe("Guest confirmed they did not order");

    // Mismatch Pay Now still requires Manager Accept
    const payOrderRes = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", cookie)
      .send({ paymentChoice: "pay_now", items: [{ menuItemId: paneer.id, quantity: 1 }] });
    const verifyPay = await request(app)
      .post("/api/v1/guest/razorpay/verify-payment")
      .set("Cookie", cookie)
      .send({
        razorpayOrderId: "order_test_abc",
        razorpayPaymentId: "pay_test_abc",
        razorpaySignature: "test_mock_signature",
        orderId: payOrderRes.body.order.id
      });
    expect(verifyPay.status).toBe(200);
    expect(db.findOrderById(payOrderRes.body.order.id)?.status).toBe("pending_approval");
  });

  it("4. Unoccupied room orders trigger zero alarms, go to quiet Unverified requests, and auto-delete after retention", async () => {
    const alarmsBefore = db.getAlarms().length;

    const sRes = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "103", guestName: "Stranger", deviceId: "dev_unocc" });
    const cookie = sRes.headers["set-cookie"];
    const chai = db.getMenuItems().find(m => m.name === "Tea")!;

    const ordRes = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", cookie)
      .send({ paymentChoice: "room_bill", items: [{ menuItemId: chai.id, quantity: 1 }] });
    expect(ordRes.status).toBe(201);

    // Zero new alarms
    expect(db.getAlarms().length).toBe(alarmsBefore);

    // Not in manager pending approvals
    const pendingRes = await request(app)
      .get("/api/v1/orders/pending-approvals")
      .set("Cookie", managerCookie);
    expect(pendingRes.body.pendingOrders.some((o: any) => o.id === ordRes.body.order.id)).toBe(false);

    // Visible in quiet Unverified requests list
    const uvRes = await request(app)
      .get("/api/v1/orders/unverified-requests")
      .set("Cookie", receptionCookie);
    expect(uvRes.status).toBe(200);
    expect(uvRes.body.requests.some((r: any) => r.id === ordRes.body.order.id)).toBe(true);

    // Simulate retention expiry -> auto-deleted
    const rec = db.findOrderById(ordRes.body.order.id)!;
    rec.expires_at = new Date(Date.now() - 1000).toISOString();
    const uvAfter = await request(app)
      .get("/api/v1/orders/unverified-requests")
      .set("Cookie", receptionCookie);
    expect(uvAfter.body.requests.some((r: any) => r.id === ordRes.body.order.id)).toBe(false);
    expect(db.findOrderById(ordRes.body.order.id)).toBeUndefined();
  });

  it("5. 5 failed attempts pause unverified sessions for that room without blocking verified session; reception unlocks; concurrent WiFi rooms isolated", async () => {
    const chai = db.getMenuItems().find(m => m.name === "Tea")!;

    // Verified guest in Room 101 logs in first
    const verifiedRes = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Rahul Sen", deviceId: "dev_real_101" });
    const verifiedCookie = verifiedRes.headers["set-cookie"];
    expect(verifiedRes.body.verificationStatus).toBe("verified");

    // Stranger makes 5 failed attempts on Room 101
    let lastMismatchCookie: string[] = [];
    for (let i = 0; i < 5; i++) {
      const f = await request(app)
        .post("/api/v1/guest/session")
        .send({ roomNumber: "101", guestName: `Fake ${i}`, deviceId: `dev_atk_${i}` });
      lastMismatchCookie = f.headers["set-cookie"];
    }

    // Room 101 unverified sessions are paused & reception notified
    expect(db.isRoomUnverifiedPaused("101")).toBeDefined();
    expect(db.getAlarms().some(a => a.title.includes("Unverified Portal Paused") && a.room_number === "101")).toBe(true);

    // Unverified session is blocked from ordering (429)
    const blockedUnverified = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", lastMismatchCookie)
      .send({ paymentChoice: "room_bill", items: [{ menuItemId: chai.id, quantity: 1 }] });
    expect(blockedUnverified.status).toBe(429);

    // Verified session in Room 101 is NEVER blocked!
    const allowedVerified = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", verifiedCookie)
      .send({ paymentChoice: "room_bill", items: [{ menuItemId: chai.id, quantity: 1 }] });
    expect(allowedVerified.status).toBe(201);

    // Another room on the same WiFi IP (Room 102) is completely unaffected
    const room102Res = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "102", guestName: "Meera Das", deviceId: "dev_real_102" });
    expect(room102Res.body.verificationStatus).toBe("verified");
    const room102Order = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", room102Res.headers["set-cookie"])
      .send({ paymentChoice: "room_bill", items: [{ menuItemId: chai.id, quantity: 1 }] });
    expect(room102Order.status).toBe(201);

    // Reception unlocks Room 101
    const unlockRes = await request(app)
      .post("/api/v1/guest/admin/rooms/101/unlock")
      .set("Cookie", receptionCookie);
    expect(unlockRes.status).toBe(200);
    expect(db.isRoomUnverifiedPaused("101")).toBeUndefined();

    // Now unverified session can send order again
    const unblocked = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", lastMismatchCookie)
      .send({ paymentChoice: "room_bill", items: [{ menuItemId: chai.id, quantity: 1 }] });
    expect(unblocked.status).toBe(201);
  });

  it("6. High-value verified order (> ₹3,000) requires call confirmation before manager can approve", async () => {
    const sRes = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Rahul Sen", deviceId: "dev_hv" });
    const cookie = sRes.headers["set-cookie"];
    const paneer = db.getMenuItems().find(m => m.name === "Paneer")!; // ₹250

    // 13 * ₹240 = ₹3,120 + 5% GST > ₹3,000
    const ordRes = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", cookie)
      .send({ paymentChoice: "room_bill", items: [{ menuItemId: paneer.id, quantity: 13 }] });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order.id;

    // Blocked until phone confirmation
    const blocked = await request(app)
      .patch(`/api/v1/orders/${orderId}/approve`)
      .set("Cookie", managerCookie);
    expect(blocked.status).toBe(400);
    expect(blocked.body.error).toContain("High-value order");

    await request(app)
      .post(`/api/v1/orders/${orderId}/confirm-call`)
      .set("Cookie", managerCookie);

    const ok = await request(app)
      .patch(`/api/v1/orders/${orderId}/approve`)
      .set("Cookie", managerCookie);
    expect(ok.status).toBe(200);
  });

  it("7. Clearing cookies and re-entering correct room + name restores stay orders; wrong name shows nothing", async () => {
    const s1 = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Rahul Sen", deviceId: "dev_restore_1" });
    const chai = db.getMenuItems().find(m => m.name === "Tea")!;
    const ord = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", s1.headers["set-cookie"])
      .send({ paymentChoice: "room_bill", items: [{ menuItemId: chai.id, quantity: 1 }] });
    expect(ord.status).toBe(201);

    // Simulate clearing cookies: brand new session with correct room + name restores stay's orders
    const s2 = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Rahul Sen", deviceId: "dev_restore_2" });
    const restoredOrders = await request(app)
      .get("/api/v1/guest/orders")
      .set("Cookie", s2.headers["set-cookie"]);
    expect(restoredOrders.status).toBe(200);
    expect(restoredOrders.body.orders.some((o: any) => o.id === ord.body.order.id)).toBe(true);

    // New session with wrong name shows NOTHING
    const sWrong = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Wrong Name", deviceId: "dev_restore_3" });
    const wrongOrders = await request(app)
      .get("/api/v1/guest/orders")
      .set("Cookie", sWrong.headers["set-cookie"]);
    expect(wrongOrders.status).toBe(200);
    expect(wrongOrders.body.orders).toEqual([]);
  });

  it("8. All sessions stop working immediately after check-out", async () => {
    const sRes = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Rahul Sen", deviceId: "dev_co" });
    const cookie = sRes.headers["set-cookie"];

    // Settle folio / check out Room 101
    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({ stayId: "sty_seed_101", paymentMode: "cash" });
    expect(settleRes.status).toBe(201);

    const checkSession = await request(app)
      .get("/api/v1/guest/session")
      .set("Cookie", cookie);
    expect(checkSession.status).toBe(401);

    const checkOrders = await request(app)
      .get("/api/v1/guest/orders")
      .set("Cookie", cookie);
    expect(checkOrders.status).toBe(401);
  });

  it("9. Optional last-4 mobile check works when enabled", async () => {
    await request(app)
      .patch("/api/v1/guest/admin/settings")
      .set("Cookie", managerCookie)
      .send({ guest_portal_require_mobile_last4: true });

    const cfgRes = await request(app).get("/api/v1/guest/config");
    expect(cfgRes.body.config.requireMobileLast4).toBe(true);

    // Correct name but wrong last 4 -> not_verified (neutral)
    const wrongMob = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Rahul Sen", mobileLast4: "0000", deviceId: "dev_m1" });
    expect(wrongMob.body.verificationStatus).toBe("not_verified");
    expect(wrongMob.body.message).toBe(getNeutralMismatchMessage());

    // Correct name + lead guest's last 4 digits (3210) -> verified
    const okMob = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Rahul Sen", mobileLast4: "3210", deviceId: "dev_m2" });
    expect(okMob.body.verificationStatus).toBe("verified");
  });

  it("10. Food-only scope: removed service-request endpoint returns 404", async () => {
    const sRes = await request(app)
      .post("/api/v1/guest/session")
      .send({ roomNumber: "101", guestName: "Rahul Sen", deviceId: "dev_food" });
    const res = await request(app)
      .post("/api/v1/guest/service-request")
      .set("Cookie", sRes.headers["set-cookie"])
      .send({ requestType: "cleaning" });
    expect(res.status).toBe(404);
  });

  it("11. No IP used to identify a guest & IP logging OFF by default; fraud flags & honeypot work", async () => {
    const routerPath = fs.existsSync(path.resolve(process.cwd(), "src/modules/guest/guest.router.ts"))
      ? path.resolve(process.cwd(), "src/modules/guest/guest.router.ts")
      : path.resolve(process.cwd(), "apps/api/src/modules/guest/guest.router.ts");
    const matcherPath = fs.existsSync(path.resolve(process.cwd(), "src/modules/guest/name-matcher.ts"))
      ? path.resolve(process.cwd(), "src/modules/guest/name-matcher.ts")
      : path.resolve(process.cwd(), "apps/api/src/modules/guest/name-matcher.ts");

    const guestRouterSource = fs.readFileSync(routerPath, "utf-8");
    const matcherSource = fs.readFileSync(matcherPath, "utf-8");
    expect(matcherSource).not.toMatch(/req\.ip|remoteAddress|x-forwarded-for/i);
    // Only getOptionalAuditIp touches req.ip (when ip_logging_enabled === true)
    const ipOccurrences = guestRouterSource.match(/req\.ip/g) || [];
    expect(ipOccurrences.length).toBeLessThanOrEqual(3); // 1 in getOptionalAuditIp + 2 in staff admin logAudit

    // Probe 3 rooms with same deviceId -> multi_room_probe fraud flag
    await request(app).post("/api/v1/guest/session").send({ roomNumber: "101", guestName: "X", deviceId: "dev_probe" });
    await request(app).post("/api/v1/guest/session").send({ roomNumber: "102", guestName: "X", deviceId: "dev_probe" });
    const p3 = await request(app).post("/api/v1/guest/session").send({ roomNumber: "101", guestName: "Y", deviceId: "dev_probe" });
    await request(app).post("/api/v1/guest/session").send({ roomNumber: "104", guestName: "X", deviceId: "dev_probe" });

    const chai = db.getMenuItems().find(m => m.name === "Tea")!;
    const flaggedOrder = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", p3.headers["set-cookie"])
      .send({ paymentChoice: "room_bill", items: [{ menuItemId: chai.id, quantity: 1 }] });
    const rec = db.findOrderById(flaggedOrder.body.order.id)!;
    expect(rec.public_ip).toBeNull();
    expect(rec.fraud_flags).toContain("multi_room_probe");

    // Honeypot order silently dropped with zero DB insert
    const countBefore = db.getOrders().length;
    const hpOrder = await request(app)
      .post("/api/v1/guest/orders")
      .set("Cookie", p3.headers["set-cookie"])
      .send({ paymentChoice: "room_bill", companyFax: "bot-spam", items: [{ menuItemId: chai.id, quantity: 1 }] });
    expect(hpOrder.status).toBe(201);
    expect(db.getOrders().length).toBe(countBefore);
  });
});
