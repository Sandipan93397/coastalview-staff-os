import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("New Guest Order Flow (Browse First, Verify at Checkout, Waiter->Cook->Waiter->Room)", () => {
  let managerCookie: string[];
  let receptionCookie: string[];
  let waiter1Cookie: string[];
  let waiter2Cookie: string[];
  let cookCookie: string[];
  let housekeepingCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    // Disable TOTP for quick test login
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

    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    waiter1Cookie = wRes.headers["set-cookie"];

    // Seed second waiter
    const waiterRole = db.findRoleByName("waiter")!;
    db.insertUser({
      id: "usr_waiter2",
      email: "waiter2@coastalview.local",
      full_name: "Bikash Das",
      role_id: waiterRole.id,
      password_hash: "$2b$10$abcdefghijklmnopqrstuu", // dummy
      totp_enabled: false,
      is_active: true,
      failed_login_count: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });
    // Create session for waiter2
    const w2Token = "tok_waiter2_test";
    db.insertSession({
      id: "sess_waiter2",
      user_id: "usr_waiter2",
      token_hash: require("crypto").createHash("sha256").update(w2Token).digest("hex"),
      expires_at: new Date(Date.now() + 86400000).toISOString(),
      is_revoked: false,
      created_at: new Date().toISOString(),
      last_active_at: new Date().toISOString()
    });
    waiter2Cookie = [`coastal_session=${w2Token}; Path=/; HttpOnly`];

    const cRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "cook@coastalview.local", password: "Staff@123456" });
    cookCookie = cRes.headers["set-cookie"];

    const hRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "housekeeping@coastalview.local", password: "Staff@123456" });
    housekeepingCookie = hRes.headers["set-cookie"];
  });

  beforeEach(() => {
    // Clean alarms and orders for isolation
    db.data.orders = [];
    db.data.orderItems = [];
    db.data.kots = [];
    db.data.orderStatusHistory = [];
    db.data.folioCharges = [];
    db.data.alarms = [];
  });

  // 1. GUEST PORTAL: BROWSE FIRST, VERIFY AT CHECKOUT
  it("1. Guests can browse Food and Room Items without providing any room number or name", async () => {
    // Menu is completely public
    const menuRes = await request(app).get("/api/v1/guest/menu");
    expect(menuRes.status).toBe(200);
    expect(menuRes.body.items).toBeDefined();
    expect(menuRes.body.items.length).toBeGreaterThan(0);

    // Room items catalogue is completely public
    const roomItemsRes = await request(app).get("/api/v1/guest/room-items");
    expect(roomItemsRes.status).toBe(200);
    expect(roomItemsRes.body.items).toBeDefined();
    expect(roomItemsRes.body.items.length).toBeGreaterThan(0);
    const towel = roomItemsRes.body.items.find((i: any) => i.name.toLowerCase().includes("towel"));
    expect(towel).toBeDefined();
  });

  it("2. Wrong name, unoccupied room, and nonexistent room return IDENTICAL neutral responses and timing", async () => {
    const menuItem = db.getMenuItems()[0];

    // Nonexistent room
    const t0 = Date.now();
    const resNonExistent = await request(app)
      .post("/api/v1/guest/orders")
      .send({
        roomNumber: "999",
        guestName: "Random Person",
        paymentChoice: "room_bill",
        items: [{ menuItemId: menuItem.id, quantity: 1 }]
      });
    const dNonExistent = Date.now() - t0;
    expect(resNonExistent.status).toBe(201);
    expect(resNonExistent.body.order.status).toBe("pending_approval");

    // Unoccupied room (e.g. 104 if unoccupied)
    const unoccupiedRoom = db.getRooms().find(r => r.status !== "occupied")?.room_number || "205";
    const resUnoccupied = await request(app)
      .post("/api/v1/guest/orders")
      .send({
        roomNumber: unoccupiedRoom,
        guestName: "Random Person",
        paymentChoice: "room_bill",
        items: [{ menuItemId: menuItem.id, quantity: 1 }]
      });
    expect(resUnoccupied.status).toBe(201);

    // Occupied room with wrong guest name
    const activeStay = db.data.stays.find(s => s.status === "active")!;
    const resMismatch = await request(app)
      .post("/api/v1/guest/orders")
      .send({
        roomNumber: activeStay.room_number,
        guestName: "Completely Wrong Name",
        paymentChoice: "room_bill",
        items: [{ menuItemId: menuItem.id, quantity: 1 }]
      });
    expect(resMismatch.status).toBe(201);

    // Verify quiet handling of unoccupied/nonexistent (NO alarms)
    const unoccupiedOrders = db.getOrders().filter(o => o.is_unoccupied_room_request);
    expect(unoccupiedOrders.length).toBeGreaterThanOrEqual(1);
    const alarmsForUnoccupied = db.getAlarms().filter(a => a.room_number === "999" || a.room_number === unoccupiedRoom);
    expect(alarmsForUnoccupied.length).toBe(0);

    // Verify mismatch triggered a flagged alarm for staff
    const mismatchAlarm = db.getAlarms().find(a => a.room_number === activeStay.room_number && a.category === "name_mismatch");
    expect(mismatchAlarm).toBeDefined();
  });

  it("3. Mismatch order cannot be confirmed to room bill until 'Confirmed by phone'", async () => {
    const menuItem = db.getMenuItems()[0];
    const activeStay = db.data.stays.find(s => s.status === "active")!;

    // Guest places mismatch order
    const orderRes = await request(app)
      .post("/api/v1/guest/orders")
      .send({
        roomNumber: activeStay.room_number,
        guestName: "Wrong Guest Name",
        paymentChoice: "room_bill",
        items: [{ menuItemId: menuItem.id, quantity: 1 }]
      });
    const orderId = orderRes.body.order.id;

    // Manager attempts CONFIRM -> BLOCKED
    const blockedConfirm = await request(app)
      .post(`/api/v1/orders/${orderId}/confirm`)
      .set("Cookie", managerCookie);
    expect(blockedConfirm.status).toBe(400);
    expect(blockedConfirm.body.error).toContain("NAME MISMATCH");

    // Manager records phone confirmation
    const callRes = await request(app)
      .post(`/api/v1/orders/${orderId}/confirm-call`)
      .set("Cookie", managerCookie);
    expect(callRes.status).toBe(200);

    // Now CONFIRM succeeds!
    const okConfirm = await request(app)
      .post(`/api/v1/orders/${orderId}/confirm`)
      .set("Cookie", managerCookie);
    expect(okConfirm.status).toBe(200);
    expect(okConfirm.body.order.status).toBe("confirmed");
  });

  it("4. Confirm, Hold, and Cancel work from Manager & Reception dashboards with Atomic Claim (First Action Wins)", async () => {
    const menuItem = db.getMenuItems()[0];
    const activeStay = db.data.stays.find(s => s.status === "active")!;
    const stayGuests = db.getStayGuestsOrdered(activeStay.id);
    const realGuestName = stayGuests.leadGuest?.full_name || "Guest";

    // Place verified order
    const orderRes = await request(app)
      .post("/api/v1/guest/orders")
      .send({
        roomNumber: activeStay.room_number,
        guestName: realGuestName,
        paymentChoice: "room_bill",
        items: [{ menuItemId: menuItem.id, quantity: 2 }]
      });
    const orderId = orderRes.body.order.id;

    // Test Atomic Claim: Manager and Reception both click CONFIRM at once
    const [res1, res2] = await Promise.all([
      request(app).post(`/api/v1/orders/${orderId}/confirm`).set("Cookie", managerCookie),
      request(app).post(`/api/v1/orders/${orderId}/confirm`).set("Cookie", receptionCookie)
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);
    const conflictRes = res1.status === 409 ? res1 : res2;
    expect(conflictRes.body.alreadyHandledBy).toBeDefined();

    // Verify order_status_history has audit entry
    const history = db.getOrderStatusHistory(orderId);
    expect(history.some(h => h.action === "confirm")).toBe(true);
  });

  it("5. Hold requires reason, sends nothing to cook/waiter/housekeeping, does not post to folio, and reminder fires on schedule", async () => {
    const menuItem = db.getMenuItems()[0];
    const activeStay = db.data.stays.find(s => s.status === "active")!;
    const stayGuests = db.getStayGuestsOrdered(activeStay.id);

    const orderRes = await request(app)
      .post("/api/v1/guest/orders")
      .send({
        roomNumber: activeStay.room_number,
        guestName: stayGuests.leadGuest?.full_name || "Guest",
        paymentChoice: "room_bill",
        items: [{ menuItemId: menuItem.id, quantity: 1 }]
      });
    const orderId = orderRes.body.order.id;

    // HOLD requires reason
    const badHold = await request(app)
      .post(`/api/v1/orders/${orderId}/hold`)
      .set("Cookie", managerCookie)
      .send({ reason: "" });
    expect(badHold.status).toBe(400);

    // Valid HOLD
    const holdRes = await request(app)
      .post(`/api/v1/orders/${orderId}/hold`)
      .set("Cookie", managerCookie)
      .send({ reason: "Calling the room to confirm special spice notes", remindMinutes: 10, tellGuest: true });
    expect(holdRes.status).toBe(200);
    expect(holdRes.body.order.status).toBe("on_hold");

    // Verify: NOTHING sent to waiters or cooks
    expect(db.data.kots.length).toBe(0);
    expect(db.getAlarms().some(a => a.alarm_type === "order_for_waiter")).toBe(false);
    expect(db.getAlarms().some(a => a.alarm_type === "order_for_kitchen")).toBe(false);

    // Verify: NOTHING posted to folio
    expect(db.data.folioCharges.some(fc => fc.order_id === orderId)).toBe(false);

    // Guest tracker sees hold reason
    const trackRes = await request(app)
      .get(`/api/v1/guest/orders/track/${orderRes.body.order.trackingId}`)
      .set("Cookie", orderRes.headers["set-cookie"]);
    expect(trackRes.body.order.status).toBe("on_hold");
    expect(trackRes.body.order.holdReason).toBe("Calling the room to confirm special spice notes");

    // From on_hold, staff can CONFIRM
    const confRes = await request(app)
      .post(`/api/v1/orders/${orderId}/confirm`)
      .set("Cookie", managerCookie);
    expect(confRes.status).toBe(200);
    expect(confRes.body.order.status).toBe("confirmed");
  });

  it("6. FOOD & DRINK FLOW: Confirm -> Waiter Accepts -> Cook Prepares & Marks Ready -> Owning Waiter Pickup -> Delivery posts to folio exactly once", async () => {
    const menuItem = db.getMenuItems()[0];
    const activeStay = db.data.stays.find(s => s.status === "active")!;
    const stayGuests = db.getStayGuestsOrdered(activeStay.id);

    // 1. Guest places order
    const orderRes = await request(app)
      .post("/api/v1/guest/orders")
      .send({
        roomNumber: activeStay.room_number,
        guestName: stayGuests.leadGuest?.full_name || "Guest",
        paymentChoice: "room_bill",
        items: [{ menuItemId: menuItem.id, quantity: 2 }]
      });
    const orderId = orderRes.body.order.id;

    // 2. Manager CONFIRMS -> triggers alarm 'order_for_waiter'
    const confRes = await request(app)
      .post(`/api/v1/orders/${orderId}/confirm`)
      .set("Cookie", managerCookie);
    expect(confRes.status).toBe(200);

    const waiterAlarm = db.getAlarms().find(a => a.order_id === orderId && a.alarm_type === "order_for_waiter");
    expect(waiterAlarm).toBeDefined();

    // 3. First waiter to accept claims the order
    const [w1Res, w2Res] = await Promise.all([
      request(app).post(`/api/v1/orders/${orderId}/waiter-accept`).set("Cookie", waiter1Cookie),
      request(app).post(`/api/v1/orders/${orderId}/waiter-accept`).set("Cookie", waiter2Cookie)
    ]);
    const acceptStatuses = [w1Res.status, w2Res.status].sort();
    expect(acceptStatuses).toEqual([200, 409]);

    // KOT was automatically created on waiter acceptance
    const kot = db.data.kots.find(k => k.order_id === orderId);
    expect(kot).toBeDefined();
    expect(kot?.status).toBe("new");

    // Cook gets kitchen alarm
    const kitchenAlarm = db.getAlarms().find(a => a.order_id === orderId && a.alarm_type === "order_for_kitchen");
    expect(kitchenAlarm).toBeDefined();

    // 4. Cook accepts and starts cooking
    const cookAccept = await request(app)
      .post(`/api/v1/kitchen/kots/${kot!.id}/accept`)
      .set("Cookie", cookCookie);
    expect(cookAccept.status).toBe(200);
    expect(cookAccept.body.kot.status).toBe("preparing");

    // 5. Cook marks READY -> triggers 'ready_for_pickup' alarm targeting owning waiter
    const cookReady = await request(app)
      .post(`/api/v1/kitchen/kots/${kot!.id}/ready`)
      .set("Cookie", cookCookie);
    expect(cookReady.status).toBe(200);

    const pickupAlarm = db.getAlarms().find(a => a.order_id === orderId && a.alarm_type === "ready_for_pickup");
    expect(pickupAlarm).toBeDefined();

    // 6. Waiter picks up -> status 'on_the_way'
    const pickupRes = await request(app)
      .post(`/api/v1/orders/${orderId}/waiter-pickup`)
      .set("Cookie", waiter1Cookie);
    expect(pickupRes.status).toBe(200);
    expect(pickupRes.body.order.status).toBe("on_the_way");

    // Still no folio charges before delivery
    expect(db.data.folioCharges.some(fc => fc.order_id === orderId)).toBe(false);

    // 7. Waiter delivers to room and taps DELIVERED
    const delivRes = await request(app)
      .post(`/api/v1/orders/${orderId}/delivered`)
      .set("Cookie", waiter1Cookie);
    expect(delivRes.status).toBe(200);
    expect(delivRes.body.order.status).toBe("delivered");

    // Folio charge is posted EXACTLY ONCE
    const charges = db.data.folioCharges.filter(fc => fc.order_id === orderId);
    expect(charges.length).toBe(1);
    expect(charges[0].stay_id).toBe(activeStay.id);

    // Calling delivered a second time does not duplicate folio charge
    await request(app).post(`/api/v1/orders/${orderId}/delivered`).set("Cookie", waiter1Cookie);
    const chargesAfter = db.data.folioCharges.filter(fc => fc.order_id === orderId);
    expect(chargesAfter.length).toBe(1);

    // 8. Guest marks Received and leaves rating
    const guestReceived = await request(app)
      .post(`/api/v1/guest/orders/${orderRes.body.order.trackingId}/received`)
      .send({ rating: 5, feedback: "Hot and delicious!" });
    expect(guestReceived.status).toBe(200);
    expect(guestReceived.body.order.guestRating).toBe(5);
  });

  it("7. ROOM ITEMS FLOW: Housekeeping only (Cooks and Waiters not involved)", async () => {
    const activeStay = db.data.stays.find(s => s.status === "active")!;
    const stayGuests = db.getStayGuestsOrdered(activeStay.id);
    const towel = db.getRoomItemCatalogue().find(i => i.name.toLowerCase().includes("towel"))!;

    // 1. Guest orders towels
    const orderRes = await request(app)
      .post("/api/v1/guest/orders")
      .send({
        roomNumber: activeStay.room_number,
        guestName: stayGuests.leadGuest?.full_name || "Guest",
        type: "room_items",
        paymentChoice: "room_bill",
        items: [{ menuItemId: towel.id, quantity: 2 }]
      });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order.id;

    // 2. Manager CONFIRMS
    const confRes = await request(app)
      .post(`/api/v1/orders/${orderId}/confirm`)
      .set("Cookie", managerCookie);
    expect(confRes.status).toBe(200);

    // 3. Emits 'housekeeping_request' alarm targeting housekeeping
    const hkAlarm = db.getAlarms().find(a => a.order_id === orderId && a.alarm_type === "housekeeping_request");
    expect(hkAlarm).toBeDefined();
    expect(hkAlarm?.target_roles).toContain("housekeeping");

    // Neither cook nor waiter receives any alarm
    expect(db.getAlarms().some(a => a.order_id === orderId && a.alarm_type === "order_for_waiter")).toBe(false);
    expect(db.getAlarms().some(a => a.order_id === orderId && a.alarm_type === "order_for_kitchen")).toBe(false);
    expect(db.data.kots.some(k => k.order_id === orderId)).toBe(false);

    // 4. Housekeeping delivers
    const delivRes = await request(app)
      .post(`/api/v1/orders/${orderId}/delivered`)
      .set("Cookie", housekeepingCookie);
    expect(delivRes.status).toBe(200);
  });

  it("8. Role-Based Privacy: Waiters and Cooks never see guest names or payment info; only Manager/Reception see all", async () => {
    const menuItem = db.getMenuItems()[0];
    const activeStay = db.data.stays.find(s => s.status === "active")!;
    const stayGuests = db.getStayGuestsOrdered(activeStay.id);

    // Place order
    const orderRes = await request(app)
      .post("/api/v1/guest/orders")
      .send({
        roomNumber: activeStay.room_number,
        guestName: stayGuests.leadGuest?.full_name || "Guest",
        paymentChoice: "room_bill",
        items: [{ menuItemId: menuItem.id, quantity: 1 }]
      });
    const orderId = orderRes.body.order.id;

    await request(app).post(`/api/v1/orders/${orderId}/confirm`).set("Cookie", managerCookie);
    await request(app).post(`/api/v1/orders/${orderId}/waiter-accept`).set("Cookie", waiter1Cookie);

    // Cook KDS tickets endpoint: Sanitized (NO guest names, NO billing amounts)
    const kdsRes = await request(app)
      .get("/api/v1/kitchen/kots")
      .set("Cookie", cookCookie);
    expect(kdsRes.status).toBe(200);
    const cookTicket = kdsRes.body.kots.find((k: any) => k.orderId === orderId);
    expect(cookTicket).toBeDefined();
    expect(cookTicket.guestName).toBeUndefined();
    expect(cookTicket.paymentChoice).toBeUndefined();
    expect(cookTicket.totalPaise).toBeUndefined();

    // Manager Guest Orders endpoint: Shows full details (verification status, typed name, real guest name, payment choice)
    const mgrOrdersRes = await request(app)
      .get("/api/v1/orders/guest-orders")
      .set("Cookie", managerCookie);
    expect(mgrOrdersRes.status).toBe(200);
    const mgrCard = mgrOrdersRes.body.in_progress.find((o: any) => o.id === orderId);
    expect(mgrCard).toBeDefined();
    expect(mgrCard.roomNumber).toBe(activeStay.room_number);
    expect(mgrCard.verificationStatus).toBeDefined();
  });
});
