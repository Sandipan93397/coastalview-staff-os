import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  enqueueAndDispatchJob,
  setStaffShiftStatus,
  getOrInitStaffStatus,
  tickDispatcher
} from "../src/modules/routing/routing.service.js";
import { routingDispatcher } from "../src/modules/routing/routing.pgboss.js";
import { clearAlarmRuleRuntimeStateForTests } from "../src/modules/alarms/alarm-rules.service.js";
import { getAllDevices } from "../src/modules/devices/devices.service.js";

async function loginAs(identifier: string, password: string, headers: Record<string, string> = {}) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").set(headers).send({ identifier, password });
  expect(res.status).toBe(200);
  return agent;
}

describe("Waiter Alarm & Phone Delivery Reliability Fixes", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T11:00:00.000+05:30")); // Daytime IST
    db.reset();
    routingDispatcher.clearStateForTests();
    clearAlarmRuleRuntimeStateForTests();
    await seedDatabase(db, { forceSeedUsers: true });

    for (const uid of ["usr_waiter", "usr_waiter2", "usr_cook", "usr_manager"]) {
      await setStaffShiftStatus(uid, true, uid, db, Date.now());
    }
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("1. Waiter /home reads real user_id staffStatuses & jobOffers and matches OFF_DUTY default when no shift exists", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");

    // Simulate a waiter with no shift record and no status record yet
    const w1 = db.findUserByEmail("waiter@coastalview.local")!;
    db.data.staffShifts = (db.data.staffShifts || []).filter(s => s.staff_id !== w1.id);
    db.data.staffStatuses = (db.data.staffStatuses || []).filter(s => s.user_id !== w1.id);

    const noShiftHome = await waiterAgent.get("/api/v1/waiter/home");
    expect(noShiftHome.status).toBe(200);
    expect(noShiftHome.body.staff.onDuty).toBe(false);
    expect(noShiftHome.body.staff.status).toBe("OFF_DUTY");

    // Put waiter back on duty & set status BUSY via /routing/status
    await setStaffShiftStatus(w1.id, true, w1.id, db, Date.now());
    const busyRes = await waiterAgent.post("/api/v1/routing/status").send({ status: "BUSY" });
    expect(busyRes.status).toBe(200);

    const busyHome = await waiterAgent.get("/api/v1/waiter/home");
    expect(busyHome.status).toBe(200);
    expect(busyHome.body.staff.onDuty).toBe(true);
    expect(busyHome.body.staff.status).toBe("BUSY");

    // Back AVAILABLE and enqueue real ready_for_pickup job for an order
    await waiterAgent.post("/api/v1/routing/status").send({ status: "AVAILABLE" });
    const tea = db.getMenuItems(false, false).find(m => m.name === "Tea")!;
    const orderRes = await waiterAgent.post("/api/v1/waiter/orders").send({
      targetType: "room",
      roomNumber: "101",
      items: [{ menuItemId: tea.id, quantity: 1 }]
    });
    expect(orderRes.status).toBe(201);
    const orderId = orderRes.body.order.id;

    await enqueueAndDispatchJob(
      {
        jobType: "ready_for_pickup",
        targetRole: "waiter",
        subjectType: "order",
        subjectId: orderId,
        weight: 1.0,
        priority: "high",
        preferredUserId: w1.id,
        metadata: {
          title: `FOOD READY · Room 101`,
          description: "1x Tea",
          category: "order",
          alarmType: "ready_for_pickup",
          orderId,
          roomNumber: "101",
          placedBy: w1.id
        }
      },
      db,
      Date.now()
    );

    const offerHome = await waiterAgent.get("/api/v1/waiter/home");
    expect(offerHome.status).toBe(200);
    expect(offerHome.body.jobOffers.some((o: any) => o.orderId === orderId)).toBe(true);
  });

  it("2. Waiter /pickup and /deliver (plus PATCH /orders/:id/status delivered) clear is_carrying_order, silence alarms & reset BUSY -> AVAILABLE", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const w1 = db.findUserByEmail("waiter@coastalview.local")!;
    const tea = db.getMenuItems(false, false).find(m => m.name === "Tea")!;

    const order1Res = await waiterAgent.post("/api/v1/waiter/orders").send({
      targetType: "room",
      roomNumber: "101",
      items: [{ menuItemId: tea.id, quantity: 1 }]
    });
    expect(order1Res.status).toBe(201);
    const order1Id = order1Res.body.order.id;
    db.findOrderById(order1Id)!.status = "ready";

    // Dispatch ready_for_pickup offer -> creates offer & alarm for w1
    await enqueueAndDispatchJob(
      {
        jobType: "ready_for_pickup",
        targetRole: "waiter",
        subjectType: "order",
        subjectId: order1Id,
        weight: 1.0,
        priority: "high",
        preferredUserId: w1.id,
        metadata: {
          title: `FOOD READY · Room 101`,
          description: "1x Tea",
          category: "order",
          alarmType: "ready_for_pickup",
          orderId: order1Id,
          roomNumber: "101",
          placedBy: w1.id
        }
      },
      db,
      Date.now()
    );

    // Waiter picks up from WaiterPage (/api/v1/waiter/orders/:id/pickup)
    const pickupRes = await waiterAgent.post(`/api/v1/waiter/orders/${order1Id}/pickup`).send({});
    expect(pickupRes.status).toBe(200);

    // While carrying food, load shows is_carrying_order = true and status = BUSY
    const loadDuring = db.data.staffLoads?.find(l => l.user_id === w1.id);
    expect(loadDuring?.is_carrying_order).toBe(true);
    expect(getOrInitStaffStatus(w1.id, db).status).toBe("BUSY");

    // Ready pickup alarm must now be claimed/silenced
    const readyAlarms = db.getAlarms().filter(a => a.order_id === order1Id && a.alarm_type === "ready_for_pickup");
    expect(readyAlarms.length).toBeGreaterThanOrEqual(1);
    expect(readyAlarms.every(a => a.status !== "active")).toBe(true);

    // Waiter delivers (/api/v1/waiter/orders/:id/deliver) -> must clear carrying state & unlock next alarms!
    const deliverRes = await waiterAgent.post(`/api/v1/waiter/orders/${order1Id}/deliver`).send({ checklistConfirmed: true });
    expect(deliverRes.status).toBe(200);

    const loadAfter = db.data.staffLoads?.find(l => l.user_id === w1.id);
    expect(loadAfter?.is_carrying_order).toBe(false);
    expect(getOrInitStaffStatus(w1.id, db).status).toBe("AVAILABLE");

    // Also verify PATCH /api/v1/orders/:id/status { status: "delivered" } clears carrying assignment
    const order2Res = await waiterAgent.post("/api/v1/waiter/orders").send({
      targetType: "room",
      roomNumber: "102",
      items: [{ menuItemId: tea.id, quantity: 1 }]
    });
    const order2Id = order2Res.body.order.id;
    db.findOrderById(order2Id)!.status = "ready";
    await enqueueAndDispatchJob(
      {
        jobType: "ready_for_pickup",
        targetRole: "waiter",
        subjectType: "order",
        subjectId: order2Id,
        weight: 1.0,
        priority: "high",
        preferredUserId: w1.id,
        metadata: {
          title: `FOOD READY · Room 102`,
          description: "1x Tea",
          category: "order",
          alarmType: "ready_for_pickup",
          orderId: order2Id,
          roomNumber: "102",
          placedBy: w1.id
        }
      },
      db,
      Date.now()
    );
    await waiterAgent.post(`/api/v1/waiter/orders/${order2Id}/pickup`).send({});
    expect(getOrInitStaffStatus(w1.id, db).status).toBe("BUSY");

    const patchDelivered = await waiterAgent.patch(`/api/v1/orders/${order2Id}/status`).send({ status: "delivered" });
    expect(patchDelivered.status).toBe(200);
    expect(db.data.staffLoads?.find(l => l.user_id === w1.id)?.is_carrying_order).toBe(false);
    expect(getOrInitStaffStatus(w1.id, db).status).toBe("AVAILABLE");
  });

  it("3. Device credential auth fixes split-origin cookie failures, single-slot deviceKey deduplication, approval persistence, and logout revocation", async () => {
    const hardwareDeviceId = "android-uuid-pixel-001";
    const managerAgent = await loginAs("manager@coastalview.local", "Manager@123456");

    // Pre-login FCM registration (anonymous-staff) should seamlessly upgrade once waiter logs in
    const anonPush = await request(app).post("/api/v1/devices/push").send({
      platform: "android",
      fcmToken: "fcm_tok_phone_1",
      deviceId: hardwareDeviceId,
      deviceName: "Waiter Phone A"
    });
    expect(anonPush.status).toBe(201);

    // Waiter logs in using same deviceId header -> same slot dev:<hardwareDeviceId>
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456", {
      "x-device-id": hardwareDeviceId
    });
    const waiterUser = db.findUserByEmail("waiter@coastalview.local")!;

    // Post-login FCM registration with same deviceId must upgrade from anonymous-staff (no 409) & return credential
    const regPush = await waiterAgent.post("/api/v1/devices/push").send({
      platform: "android",
      fcmToken: "fcm_tok_phone_1",
      deviceId: hardwareDeviceId,
      deviceName: "Waiter Phone A"
    });
    expect(regPush.status).toBe(201);
    const { deviceId: serverDevId, deviceCredential } = regPush.body;
    expect(deviceCredential).toBeTruthy();

    // Verify 1 device slot total (session + push share dev:<hardwareDeviceId>)
    const myDevRes = await waiterAgent.get("/api/v1/auth/my-devices");
    expect(myDevRes.status).toBe(200);
    expect(myDevRes.body.devices.length).toBe(1);

    // Create an active alarm targeted to waiters
    const createAlarm = await managerAgent.post("/api/v1/alarms").send({
      title: "VIP Table Assistance",
      description: "Guest at Table 3 needs water",
      category: "service",
      urgency: "high",
      targetRoles: ["waiter"],
      tableNumber: "3"
    });
    expect(createAlarm.status).toBe(201);
    const alarmId = createAlarm.body.alarm.id;

    // Cookie-less native verify on split API host fails WITHOUT credentials (401), SUCCEEDS WITH x-device-id + x-device-credential
    const unauthedVerify = await request(app).get(`/api/v1/alarms/${alarmId}/verify`);
    expect(unauthedVerify.status).toBe(401);

    const credVerify = await request(app)
      .get(`/api/v1/alarms/${alarmId}/verify`)
      .set("x-device-id", hardwareDeviceId)
      .set("x-device-credential", deviceCredential);
    expect(credVerify.status).toBe(200);
    expect(credVerify.body.allowRing).toBe(true);

    // Heartbeat with deviceId=hardwareDeviceId updates staff_statuses readiness persistently
    const hbRes = await request(app)
      .post("/api/v1/devices/push/heartbeat")
      .set("x-device-id", hardwareDeviceId)
      .set("x-device-credential", deviceCredential)
      .send({
        deviceId: hardwareDeviceId,
        fcmToken: "fcm_tok_phone_1",
        batteryLevel: 88,
        isCharging: false,
        alarmVolume: 90,
        readinessOk: true,
        readinessIssues: []
      });
    expect(hbRes.status).toBe(200);
    expect(hbRes.body.success).toBe(true);
    expect(getOrInitStaffStatus(waiterUser.id, db).android_ready).toBe(true);

    // Revoking device via PATCH /:id/approve must actually persist to store & block verify!
    const revokeRes = await managerAgent.patch(`/api/v1/devices/${serverDevId}/approve`).send({ approved: false });
    expect(revokeRes.status).toBe(200);
    expect(getAllDevices().find(d => d.id === serverDevId)?.approved).toBe(false);

    const blockedVerify = await request(app)
      .get(`/api/v1/alarms/${alarmId}/verify`)
      .set("x-device-id", hardwareDeviceId)
      .set("x-device-credential", deviceCredential);
    expect(blockedVerify.status).toBe(401);

    // Re-approve restores access; seen + claim work via device credentials cleanly; logout revokes credential
    await managerAgent.patch(`/api/v1/devices/${serverDevId}/approve`).send({ approved: true });
    const seenRes = await request(app)
      .post(`/api/v1/alarms/${alarmId}/seen`)
      .set("x-device-id", hardwareDeviceId)
      .set("x-device-credential", deviceCredential)
      .send({});
    expect(seenRes.status).toBe(200);

    // Advance 65s -> Seen snooze expires -> tickDispatcher re-enables alarm for waiter
    vi.advanceTimersByTime(65_000);
    await tickDispatcher(db, Date.now());
    const afterSnoozeVerify = await request(app)
      .get(`/api/v1/alarms/${alarmId}/verify`)
      .set("x-device-id", hardwareDeviceId)
      .set("x-device-credential", deviceCredential);
    expect(afterSnoozeVerify.status).toBe(200);
    expect(afterSnoozeVerify.body.allowRing).toBe(true);

    // Claim via device credentials
    const claimRes = await request(app)
      .post(`/api/v1/alarms/${alarmId}/claim`)
      .set("x-device-id", hardwareDeviceId)
      .set("x-device-credential", deviceCredential)
      .send({});
    expect(claimRes.status).toBe(200);
    expect(db.findAlarmById(alarmId)?.status).toBe("claimed");

    // Logout revokes session & clears device credential
    const logoutRes = await waiterAgent.post("/api/v1/auth/logout").set("x-device-id", hardwareDeviceId);
    expect(logoutRes.status).toBe(200);
    const postLogoutVerify = await request(app)
      .get(`/api/v1/alarms/${alarmId}/verify`)
      .set("x-device-id", hardwareDeviceId)
      .set("x-device-credential", deviceCredential);
    expect(postLogoutVerify.status).toBe(401);
  });
});
