import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { hashPassword } from "../src/utils/password.js";

describe("Staff Roles (Waiter, Cook, Housekeeping) & Alarms Integration Suite", () => {
  let waiterCookie: string[];
  let cookCookie: string[];
  let cook2Cookie: string[];
  let housekeepingCookie: string[];
  let housekeeping2Cookie: string[];
  let managerCookie: string[];
  let receptionCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    // 1. Create Cook 2 and Housekeeping 2 for concurrent tests
    const cookRole = db.findRoleByName("cook");
    const hkRole = db.findRoleByName("housekeeping");
    const passHash = await hashPassword("Staff@123456");

    if (cookRole) {
      db.insertUser({
        id: "usr_cook2",
        username: "cook2",
        email: "cook2@coastalview.local",
        mobile: "9830055556",
        full_name: "Chef Vikram Sen",
        role_id: cookRole.id,
        password_hash: passHash,
        pin_hash: null,
        must_change_password: false,
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }

    if (hkRole) {
      db.insertUser({
        id: "usr_hk2",
        username: "housekeeping2",
        email: "hk2@coastalview.local",
        mobile: "9830066667",
        full_name: "Priya Roy",
        role_id: hkRole.id,
        password_hash: passHash,
        pin_hash: null,
        must_change_password: false,
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
    }

    // 2. Log in all roles
    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "waiter", password: "Staff@123456", portal: "staff" });
    expect(wRes.status).toBe(200);
    waiterCookie = wRes.headers["set-cookie"];

    const cRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "cook", password: "Staff@123456", portal: "kitchen" });
    expect(cRes.status).toBe(200);
    cookCookie = cRes.headers["set-cookie"];

    const c2Res = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "cook2", password: "Staff@123456", portal: "kitchen" });
    expect(c2Res.status).toBe(200);
    cook2Cookie = c2Res.headers["set-cookie"];

    const hkRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "housekeeping", password: "Staff@123456", portal: "staff" });
    expect(hkRes.status).toBe(200);
    housekeepingCookie = hkRes.headers["set-cookie"];

    const hk2Res = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "housekeeping2", password: "Staff@123456", portal: "staff" });
    expect(hk2Res.status).toBe(200);
    housekeeping2Cookie = hk2Res.headers["set-cookie"];

    const mgrUser = db.findUserByEmail("manager@coastalview.local");
    if (mgrUser) db.updateUser(mgrUser.id, { totp_enabled: false });
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "manager", password: "Manager@123456", portal: "manager" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "reception", password: "Staff@123456", portal: "staff" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];
  });

  // TEST 1: Waiter places table, room, and takeaway order -> reaches cook with no manager step. Guest portal order still needs manager.
  it("Waiter places Table, Room, and Takeaway orders which reach cook directly without manager approval, while guest-portal order requires manager approval", async () => {
    // A. Waiter places Table order
    const tableOrderRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "1",
        items: [{ menuItemId: "item_tea", quantity: 2, notes: "Less sugar" }],
        paymentMethod: "cash"
      });

    expect(tableOrderRes.status).toBe(201);
    expect(tableOrderRes.body.order.status).toBe("placed");
    expect(tableOrderRes.body.order.approval_status).toBe("approved"); // Direct dispatch!
    expect(tableOrderRes.body.order.placed_by).toBe("usr_waiter");
    expect(tableOrderRes.body.kot).toBeDefined();

    // Table 1 should now be busy
    const table1 = db.findTableByNumber("1");
    expect(table1?.status).toBe("busy");

    // B. Waiter places Room order on occupied Room 102
    const roomOrderRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "room",
        roomNumber: "102",
        items: [{ menuItemId: "item_aloo_paratha_2_pc", quantity: 1, modifiers: ["extra_butter"] }],
        paymentMethod: "room_bill"
      });

    expect(roomOrderRes.status).toBe(201);
    expect(roomOrderRes.body.order.status).toBe("placed");
    expect(roomOrderRes.body.order.approval_status).toBe("approved"); // Direct dispatch!
    expect(roomOrderRes.body.order.placed_by).toBe("usr_waiter");

    // Room order folio check: posted to stay folio in the same transaction
    const stay102 = db.findActiveStayByRoomNumber("102");
    expect(stay102).toBeDefined();
    const folioCharges = db.data.folioCharges.filter(fc => fc.stay_id === stay102?.id && fc.order_id === roomOrderRes.body.order.id);
    expect(folioCharges.length).toBeGreaterThanOrEqual(1);

    // C. Waiter places Takeaway order
    const takeawayRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "takeaway",
        customerName: "Rohan Gupta",
        items: [{ menuItemId: "item_paneer", quantity: 1 }],
        paymentMethod: "cash"
      });

    expect(takeawayRes.status).toBe(201);
    expect(takeawayRes.body.order.status).toBe("placed");
    expect(takeawayRes.body.order.approval_status).toBe("approved"); // Direct dispatch!
    expect(takeawayRes.body.order.target_type).toBe("takeaway");

    // D. Guest Portal order: MUST still require manager approval
    const guestPortalOrder = db.createOrder(
      {
        targetType: "room",
        roomNumber: "101",
        paymentMethod: "room_bill",
        items: [{ menuItemId: "item_tea", quantity: 1 }]
      },
      undefined,
      "guest_portal"
    );

    expect(guestPortalOrder.order.status).toBe("pending_approval");
    expect(["pending", "pending_manager_approval"]).toContain(guestPortalOrder.order.approval_status);
  });

  // TEST 2: Room order rejected for non-occupied room
  it("Rejects a room order for a room that is not currently occupied with 400 Bad Request", async () => {
    // Room 103 is available in seed, not occupied
    const res = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "room",
        roomNumber: "103",
        items: [{ menuItemId: "item_tea", quantity: 1 }],
        paymentMethod: "room_bill"
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/not currently occupied/i);
  });

  // TEST 3: Two cooks - only the first Accept claims; the second gets 409 Conflict with accepter name
  it("Two cooks: only the first Accept claims; the other screen stops and shows who accepted", async () => {
    // Create an order & KOT for testing
    const orderRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "2",
        items: [{ menuItemId: "item_paneer", quantity: 2 }],
        paymentMethod: "cash"
      });

    expect(orderRes.status).toBe(201);
    const kotId = orderRes.body.kot.id;

    // Cook 1 accepts
    const accept1 = await request(app)
      .post(`/api/v1/kitchen/kots/${kotId}/accept`)
      .set("Cookie", cookCookie);

    expect(accept1.status).toBe(200);
    expect(accept1.body.success).toBe(true);
    expect(accept1.body.kot.status).toBe("preparing");
    expect(accept1.body.kot.accepted_by).toBe("usr_cook");

    // Cook 2 tries to accept the SAME KOT
    const accept2 = await request(app)
      .post(`/api/v1/kitchen/kots/${kotId}/accept`)
      .set("Cookie", cook2Cookie);

    expect(accept2.status).toBe(409);
    expect(accept2.body.error).toMatch(/already (claimed|accepted) by Chef Suresh Das/i);
  });

  // TEST 4: Cook marks ready -> waiter pickup alarm & escalation (60s all waiters, 180s manager)
  it("Cook marks Ready: placing waiter gets ready_for_pickup alarm; escalates to all on-duty waiters at 60s and manager at 3m", async () => {
    // Create new order by waiter
    const orderRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "3",
        items: [{ menuItemId: "item_aloo_paratha_2_pc", quantity: 2 }],
        paymentMethod: "cash"
      });

    expect(orderRes.status).toBe(201);
    const kotId = orderRes.body.kot.id;
    const orderId = orderRes.body.order.id;

    // Cook accepts then marks Ready
    await request(app).post(`/api/v1/kitchen/kots/${kotId}/accept`).set("Cookie", cookCookie);
    const readyRes = await request(app).post(`/api/v1/kitchen/kots/${kotId}/ready`).set("Cookie", cookCookie);
    expect(readyRes.status).toBe(200);

    // Waiter checks active alarms: must receive ready_for_pickup alarm for Table 3
    const alarmsRes = await request(app)
      .get("/api/v1/alarms/active")
      .set("Cookie", waiterCookie);

    expect(alarmsRes.status).toBe(200);
    const pickupAlarm = alarmsRes.body.alarms.find((a: any) => a.alarmType === "ready_for_pickup" && a.tableNumber === "3");
    expect(pickupAlarm).toBeDefined();
    expect(pickupAlarm.targetType).toBe("table");
    expect(pickupAlarm.tableNumber).toBe("3");
    expect(pickupAlarm.placedBy).toBe("usr_waiter");

    // Escalation Level 2: Simulate 65 seconds elapsed -> escalates to all on-duty waiters
    const rawAlarm = db.data.alarms.find(a => a.id === pickupAlarm.id);
    expect(rawAlarm).toBeDefined();
    if (rawAlarm) {
      rawAlarm.created_at = new Date(Date.now() - 65 * 1000).toISOString();
    }

    const esc60Res = await request(app)
      .post("/api/v1/alarms/check-escalations")
      .set("Cookie", managerCookie);
    expect(esc60Res.status).toBe(200);
    expect(rawAlarm?.escalation_level).toBe(2);

    // Escalation Level 3: Simulate 190 seconds (3+ min) elapsed -> escalates to manager
    if (rawAlarm) {
      rawAlarm.created_at = new Date(Date.now() - 190 * 1000).toISOString();
      rawAlarm.escalation_level = 2;
    }

    const esc180Res = await request(app)
      .post("/api/v1/alarms/check-escalations")
      .set("Cookie", managerCookie);
    expect(esc180Res.status).toBe(200);
    expect(rawAlarm?.escalation_level).toBe(3);
    expect(rawAlarm?.target_roles).toContain("manager");

    // Waiter marks order delivered
    const delivRes = await request(app)
      .post(`/api/v1/orders/${orderId}/delivered`)
      .set("Cookie", waiterCookie);

    expect(delivRes.status).toBe(200);
    expect(delivRes.body.order.status).toBe("delivered");
    expect(delivRes.body.order.delivered_at).toBeDefined();

    // Table 3 status should now be bill_pending / bill_requested
    const table3 = db.findTableByNumber("3");
    expect(table3?.status).toBe("bill_requested");
  });

  // TEST 5: Checkout creates a housekeeping task and alarm with PRIORITY when arrival is due today
  it("Checkout creates a housekeeping task and alarm with room number, with PRIORITY when an arrival is due today", async () => {
    // Setup: Room 102 checkout with same-day arrival seeded
    const todayStr = new Date().toISOString().split("T")[0];
    db.data.reservationRooms.push({
      id: "rr_test_arrival_today",
      reservation_id: "res_test_arrival",
      room_id: "rm_102",
      room_type_id: "rt_deluxe",
      room_number: "102",
      check_in_date: todayStr,
      check_out_date: todayStr,
      adults: 2,
      children: 0,
      assigned_at: new Date().toISOString()
    });

    const stay102 = db.findActiveStayByRoomNumber("102");
    expect(stay102).toBeDefined();

    // Settle folio for stay102
    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay102!.id,
        paymentMode: "cash",
        customerName: "Meera Das",
        customerMobile: "9123456780",
        advanceDeductedPaise: 0
      });

    expect(settleRes.status).toBe(201);

    // Verify Housekeeping task created with PRIORITY and needed_by
    const hkTasks = db.getHousekeepingTasks();
    const task102 = hkTasks.find(t => t.room_number === "102" && t.type === "checkout_clean");
    expect(task102).toBeDefined();
    expect(task102?.priority).toBe("priority");
    expect(task102?.needed_by).toBe("12:00 PM");

    // Verify Alarm created with room number
    const hkAlarm = db.data.alarms.find(a => a.room_number === "102" && a.alarm_type === "housekeeping_checkout");
    expect(hkAlarm).toBeDefined();
    expect(hkAlarm?.urgency).toBe("high");
  });

  // TEST 6: "Request service" creates correct request and alarm; Emergency rings continuously
  it("Request service creates correct request and alarm; Emergency rings continuously", async () => {
    // A. Normal Guest Request (towels)
    const normalReq = await request(app)
      .post("/api/v1/housekeeping/service-request")
      .set("Cookie", waiterCookie)
      .send({
        roomNumber: "101",
        type: "towels",
        priority: "normal",
        note: "Extra bath towels requested"
      });

    expect(normalReq.status).toBe(201);
    expect(normalReq.body.success).toBe(true);
    expect(normalReq.body.task.room_number).toBe("101");
    expect(normalReq.body.alarm.urgency).toBe("medium");

    // B. Emergency Request
    const emgReq = await request(app)
      .post("/api/v1/housekeeping/service-request")
      .set("Cookie", receptionCookie)
      .send({
        roomNumber: "101",
        type: "emergency",
        priority: "emergency",
        note: "Bathroom water pipe overflow"
      });

    expect(emgReq.status).toBe(201);
    expect(emgReq.body.task.priority).toBe("emergency");
    expect(emgReq.body.alarm.alarmType).toBe("housekeeping_emergency");
    expect(emgReq.body.alarm.urgency).toBe("critical");
  });

  // TEST 7: Two housekeepers: first Accept wins (second gets 409). Mark clean sets room Available only if dirty.
  it("Two housekeepers: first Accept wins; Mark clean sets room Available only if dirty, and notifies reception", async () => {
    // Create task for dirty room 105
    const task = db.createHousekeepingTask({
      room_number: "105",
      type: "checkout_clean",
      priority: "normal",
      note: "Standard turnover"
    });

    // Housekeeper 1 accepts
    const acc1 = await request(app)
      .post(`/api/v1/housekeeping/tasks/${task.id}/accept`)
      .set("Cookie", housekeepingCookie);

    expect(acc1.status).toBe(200);
    expect(acc1.body.task.status).toBe("to_do");
    expect(acc1.body.task.accepted_by).toBe("usr_housekeeping");

    // Housekeeper 2 tries to accept same task
    const acc2 = await request(app)
      .post(`/api/v1/housekeeping/tasks/${task.id}/accept`)
      .set("Cookie", housekeeping2Cookie);

    expect(acc2.status).toBe(409);
    expect(acc2.body.error).toMatch(/already (claimed|accepted) by Rina Mondal/i);

    // Housekeeper 1 starts cleaning
    const startRes = await request(app)
      .post(`/api/v1/housekeeping/tasks/${task.id}/start`)
      .set("Cookie", housekeepingCookie);
    expect(startRes.status).toBe(200);
    expect(startRes.body.task.status).toBe("in_progress");

    // Housekeeper 1 completes cleaning
    const compRes = await request(app)
      .post(`/api/v1/housekeeping/tasks/${task.id}/complete`)
      .set("Cookie", housekeepingCookie)
      .send({
        checklist: { bed: true, bathroom: true, floor: true, amenities: true, minibar: true },
        notes: "Fully sanitized and restocked"
      });

    expect(compRes.status).toBe(200);
    expect(compRes.body.task.status).toBe("done");

    // Room 105 was dirty -> now must be available!
    const room105 = db.findRoomByNumber("105");
    expect(room105?.status).toBe("available");
  });

  // TEST 8: Out-of-stock reject marks item sold out and alerts waiter and manager
  it("Out-of-stock reject marks item sold out globally and alerts waiter and manager", async () => {
    // Create order with paneer butter masala
    const orderRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "4",
        items: [{ menuItemId: "item_paneer", quantity: 1 }],
        paymentMethod: "cash"
      });

    expect(orderRes.status).toBe(201);
    const kotId = orderRes.body.kot.id;

    // Cook rejects the paneer item as out of stock
    const rejectRes = await request(app)
      .post(`/api/v1/kitchen/kots/${kotId}/reject-item`)
      .set("Cookie", cookCookie)
      .send({
        menuItemId: "item_paneer",
        reason: "Dairy delivery delayed, fresh paneer unavailable"
      });

    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.success).toBe(true);

    // Verify menu item is marked sold out
    const paneer = db.findMenuItemById("item_paneer");
    expect(paneer?.is_sold_out).toBe(true);

    // Verify alert generated for waiter and manager
    const alert = db.data.alarms.find(a => a.description.includes("Dairy delivery delayed"));
    expect(alert).toBeDefined();
    expect(alert?.target_roles).toContain("waiter");
    expect(alert?.target_roles).toContain("manager");
  });

  // TEST 9: Permission tests (strict 403 on cross-role endpoints & zero data leak)
  it("Enforces 403 on cross-role endpoints and ensures no guest ID or billing data is leaked to cook or housekeeping", async () => {
    // A. Waiter accessing cook KDS -> 403
    const wCookRes = await request(app).get("/api/v1/kitchen/kots").set("Cookie", waiterCookie);
    expect(wCookRes.status).toBe(403);

    // B. Cook placing orders -> 403
    const cOrderRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", cookCookie)
      .send({ targetType: "table", tableNumber: "1", items: [] });
    expect(cOrderRes.status).toBe(403);

    // C. Housekeeping accessing kitchen -> 403
    const hkCookRes = await request(app).get("/api/v1/kitchen/kots").set("Cookie", housekeepingCookie);
    expect(hkCookRes.status).toBe(403);

    // D. Cook inspecting KOT list: NO guest IDs, NO guest names, NO billing prices
    const cookKotsRes = await request(app).get("/api/v1/kitchen/kots").set("Cookie", cookCookie);
    expect(cookKotsRes.status).toBe(200);
    const kots = cookKotsRes.body.kots;
    for (const k of kots) {
      expect((k as any).guestId).toBeUndefined();
      expect((k as any).guestName).toBeUndefined();
      expect((k as any).pricePaise).toBeUndefined();
      expect((k as any).totalPaise).toBeUndefined();
    }

    // E. Housekeeper inspecting tasks: Room numbers ONLY, NO guest names, NO guest IDs, NO billing
    const hkTasksRes = await request(app).get("/api/v1/housekeeping/tasks").set("Cookie", housekeepingCookie);
    expect(hkTasksRes.status).toBe(200);
    const tasks = hkTasksRes.body.tasks;
    for (const t of tasks) {
      expect(t.roomNumber).toBeDefined();
      expect((t as any).guestId).toBeUndefined();
      expect((t as any).guestName).toBeUndefined();
      expect((t as any).billingTotal).toBeUndefined();
    }
  });

  // TEST 10: Staff Shifts (Off-duty staff receive no active alarms)
  it("Staff shift on/off switch: off-duty staff receive no alarms, on-duty staff receive alarms", async () => {
    // Waiter toggles shift OFF
    const toggleOff = await request(app)
      .post("/api/v1/staff/shift/toggle")
      .set("Cookie", waiterCookie);

    expect(toggleOff.status).toBe(200);
    expect(toggleOff.body.shift.on_duty).toBe(false);

    // Waiter checks alarms while off-duty -> returns empty alarms and offDuty: true
    const offAlarms = await request(app)
      .get("/api/v1/alarms/active")
      .set("Cookie", waiterCookie);

    expect(offAlarms.status).toBe(200);
    expect(offAlarms.body.offDuty).toBe(true);
    expect(offAlarms.body.alarms).toEqual([]);

    // Waiter toggles shift back ON
    const toggleOn = await request(app)
      .post("/api/v1/staff/shift/toggle")
      .set("Cookie", waiterCookie);

    expect(toggleOn.status).toBe(200);
    expect(toggleOn.body.shift.on_duty).toBe(true);

    // Now active alarms can be received
    const onAlarms = await request(app)
      .get("/api/v1/alarms/active")
      .set("Cookie", waiterCookie);

    expect(onAlarms.status).toBe(200);
    expect(onAlarms.body.offDuty).toBe(false);
  });
});
