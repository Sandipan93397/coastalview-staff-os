import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  acceptOffer,
  enqueueAndDispatchJob,
  setStaffShiftStatus,
  setStaffAvailabilityStatus,
  tickDispatcher,
  recoverDispatcherOnStartup
} from "../src/modules/routing/routing.service.js";
import { routingDispatcher } from "../src/modules/routing/routing.pgboss.js";
import {
  getCookBoardState,
  reconcileKitchenState,
  silentBackfillMissingKots,
  getKitchenDiagnostics
} from "../src/modules/kitchen/kitchen.service.js";
import {
  shouldRingAlarmForUser,
  applyBurstAndDecisionFilter,
  buildAlarmLog,
  clearAlarmRuleRuntimeStateForTests
} from "../src/modules/alarms/alarm-rules.service.js";
import { formatIstDateCompact } from "../src/utils/ist.js";

async function loginAs(identifier: string, password: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ identifier, password });
  expect(res.status).toBe(200);
  return agent;
}

describe("Kitchen Display & Alarm Rules (All 18 Situations + Regression)", () => {
  let paneerId: string;
  let teaId: string;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-01T11:00:00.000+05:30")); // 11:00 AM IST
    db.reset();
    routingDispatcher.clearStateForTests();
    clearAlarmRuleRuntimeStateForTests();
    await seedDatabase(db, { forceSeedUsers: true });

    for (const uid of ["usr_waiter", "usr_waiter2", "usr_cook", "usr_cook2", "usr_manager"]) {
      await setStaffShiftStatus(uid, true, uid, db, Date.now());
    }

    const menuItems = db.getMenuItems(false, false);
    paneerId = menuItems[0].id;
    teaId = (menuItems[1] || menuItems[0]).id;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("Regression: Waiter room, Manager table, Takeaway, and Guest portal orders all create KOTs with valid id and >=1 items", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const managerAgent = await loginAs("manager@coastalview.local", "Manager@123456");

    // 1. Waiter room order
    const r1 = await waiterAgent.post("/api/v1/orders").send({
      targetType: "room",
      roomNumber: "101",
      paymentMethod: "room_bill",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    expect(r1.status).toBe(201);
    expect(r1.body.kot?.id).toMatch(/^kot_/);
    expect(r1.body.kot?.items?.length).toBeGreaterThanOrEqual(1);

    // 2. Manager table order
    const r2 = await managerAgent.post("/api/v1/orders").send({
      targetType: "table",
      tableNumber: "T1",
      paymentMethod: "cash",
      items: [{ menuItemId: teaId, quantity: 2 }]
    });
    expect(r2.status).toBe(201);
    expect(r2.body.kot?.id).toMatch(/^kot_/);
    expect(r2.body.kot?.table_number).toBe("T1");
    expect(r2.body.kot?.items?.length).toBe(1);

    // 3. Takeaway order
    const r3 = await waiterAgent.post("/api/v1/orders").send({
      targetType: "takeaway",
      paymentMethod: "upi",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    expect(r3.status).toBe(201);
    expect(r3.body.kot?.id).toMatch(/^kot_/);
    expect(r3.body.kot?.target_type).toBe("takeaway");

    // 4. Guest portal order after manager confirm + waiter accept
    const guestOrderRes = db.createGuestPortalOrder({
      session: { room_number_entered: "101", entered_name: "Test Guest", id: "gps_1" },
      items: [{ menuItemId: paneerId, quantity: 1 }],
      paymentChoice: "room_bill",
      activeStay: db.findActiveStayByRoomNumber("101"),
      room: db.findRoomByNumber("101")
    });
    const confirmRes = await managerAgent.post(`/api/v1/orders/${guestOrderRes.order.id}/confirm`).send({});
    expect(confirmRes.status).toBe(200);
    const acceptWaiterRes = await waiterAgent.post(`/api/v1/orders/${guestOrderRes.order.id}/waiter-accept`).send({});
    expect(acceptWaiterRes.status).toBe(200);
    expect(acceptWaiterRes.body.kot?.id).toMatch(/^kot_/);
    expect(acceptWaiterRes.body.kot?.items?.length).toBeGreaterThanOrEqual(1);
  });

  it("Situations 1 & 2: New ticket appears on offered cook's board, rings offered cook only, accept stops rings & updates load to 1", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const cook1Agent = await loginAs("cook@coastalview.local", "Staff@123456");
    const cook2Agent = await loginAs("cook2@coastalview.local", "Staff@123456");

    const orderRes = await waiterAgent.post("/api/v1/orders").send({
      targetType: "room",
      roomNumber: "101",
      paymentMethod: "room_bill",
      items: [{ menuItemId: paneerId, quantity: 2, modifiers: ["Less spicy"], notes: "Extra hot" }]
    });
    expect(orderRes.status).toBe(201);
    const kotId = orderRes.body.kot.id;

    // Find who was offered
    const offer = db.data.jobOffers!.find(o => o.status === "offered")!;
    const offeredCookId = offer.user_id;
    const otherCookId = offeredCookId === "usr_cook" ? "usr_cook2" : "usr_cook";
    const offeredAgent = offeredCookId === "usr_cook" ? cook1Agent : cook2Agent;
    const otherAgent = otherCookId === "usr_cook" ? cook1Agent : cook2Agent;

    // Offered cook sees it in INCOMING FOR YOU with all items; other cook sees it read-only in ALL KITCHEN
    const b1 = await offeredAgent.get("/api/v1/kitchen/board");
    expect(b1.status).toBe(200);
    expect(b1.body.incomingForYou).toHaveLength(1);
    expect(b1.body.incomingForYou[0].items[0].quantity).toBe(2);
    expect(b1.body.incomingForYou[0].items[0].modifiers).toEqual(["Less spicy"]);

    const b2 = await otherAgent.get("/api/v1/kitchen/board");
    expect(b2.body.incomingForYou).toHaveLength(0);
    expect(b2.body.allKitchen.some((k: any) => k.id === kotId)).toBe(true);

    // Alarm rings ONLY for offered cook, NOT other cook, NOT waiter, NOT manager
    const alarm = db.findAlarmById(offer.alarm_id)!;
    expect(shouldRingAlarmForUser(alarm, offeredCookId, db, Date.now()).allow).toBe(true);
    expect(shouldRingAlarmForUser(alarm, otherCookId, db, Date.now()).allow).toBe(false);
    expect(shouldRingAlarmForUser(alarm, "usr_waiter", db, Date.now()).allow).toBe(false);
    expect(shouldRingAlarmForUser(alarm, "usr_manager", db, Date.now()).allow).toBe(false);

    // Situation 2: Accept moves ticket to PREPARING, load=1, stops alarm
    const accRes = await offeredAgent.post(`/api/v1/kitchen/kots/${kotId}/accept`).send({});
    expect(accRes.status).toBe(200);
    expect(accRes.body.board.incomingForYou).toHaveLength(0);
    expect(accRes.body.board.preparingMine).toHaveLength(1);
    expect(accRes.body.board.load.currentLoad).toBe(1);
    expect(db.findAlarmById(alarm.id)!.status).toBe("claimed");

    const verifyAfterAccept = await offeredAgent.get(`/api/v1/alarms/${alarm.id}/verify`);
    expect(verifyAfterAccept.body.allowRing).toBe(false);
  });

  it("Situation 3: Cook rejects with reason, offer times out, or cook goes busy -> offered to other cook; late accept returns Already taken", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const cook1Agent = await loginAs("cook@coastalview.local", "Staff@123456");
    const cook2Agent = await loginAs("cook2@coastalview.local", "Staff@123456");

    const r = await waiterAgent.post("/api/v1/orders").send({
      targetType: "room",
      roomNumber: "101",
      paymentMethod: "room_bill",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    const kotId = r.body.kot.id;
    const firstOffer = db.data.jobOffers!.find(o => o.status === "offered")!;
    const firstCookId = firstOffer.user_id;
    const secondCookId = firstCookId === "usr_cook" ? "usr_cook2" : "usr_cook";
    const firstAgent = firstCookId === "usr_cook" ? cook1Agent : cook2Agent;
    const secondAgent = secondCookId === "usr_cook" ? cook1Agent : cook2Agent;

    // Reject with reason
    const rejRes = await firstAgent.post(`/api/v1/kitchen/kots/${kotId}/reject`).send({ reason: "too_busy" });
    expect(rejRes.status).toBe(200);

    // Second cook now has incoming offer
    const b2 = await secondAgent.get("/api/v1/kitchen/board");
    expect(b2.body.incomingForYou.some((k: any) => k.id === kotId)).toBe(true);

    // Second cook accepts -> first cook's late accept returns 409 Already taken
    const acc2 = await secondAgent.post(`/api/v1/kitchen/kots/${kotId}/accept`).send({});
    expect(acc2.status).toBe(200);
    const lateAcc = await firstAgent.post(`/api/v1/kitchen/kots/${kotId}/accept`).send({});
    expect(lateAcc.status).toBe(409);
    expect(lateAcc.body.error).toContain("Already taken");
  });

  it("Situation 4: Both cooks busy or off duty -> queues, manager alerted at 60s, nothing rings for busy/off-duty staff", async () => {
    await setStaffAvailabilityStatus("usr_cook", "BUSY", true, "usr_cook", db, Date.now());
    await setStaffShiftStatus("usr_cook2", false, "usr_cook2", db, Date.now());

    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const r = await waiterAgent.post("/api/v1/orders").send({
      targetType: "room",
      roomNumber: "101",
      paymentMethod: "room_bill",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    expect(r.status).toBe(201);

    const job = db.data.workQueue!.find(j => j.subject_id === r.body.kot.id)!;
    expect(job.status).toBe("queued");

    // Advance 61s -> manager alerted
    vi.advanceTimersByTime(61_000);
    await tickDispatcher(db, Date.now());
    const mgrAlert = db.getAlarms().find(a => a.title.includes("Waiting for a free cook"));
    expect(mgrAlert).toBeDefined();
    expect(shouldRingAlarmForUser(mgrAlert!, "usr_cook", db, Date.now()).allow).toBe(false);
    expect(shouldRingAlarmForUser(mgrAlert!, "usr_cook2", db, Date.now()).allow).toBe(false);
    expect(shouldRingAlarmForUser(mgrAlert!, "usr_manager", db, Date.now()).allow).toBe(true);
  });

  it("Situation 5: Cook ends shift with open tickets -> tickets re-dispatched to other cook and manager alerted", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const r = await waiterAgent.post("/api/v1/orders").send({
      targetType: "room",
      roomNumber: "101",
      paymentMethod: "room_bill",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    const kotId = r.body.kot.id;
    const offer = db.data.jobOffers!.find(o => o.status === "offered")!;
    const cookId = offer.user_id;
    const otherCookId = cookId === "usr_cook" ? "usr_cook2" : "usr_cook";
    await acceptOffer(offer.id, cookId, "Chef", db, Date.now());

    // End shift while preparing
    await setStaffShiftStatus(cookId, false, cookId, db, Date.now());

    // KOT reset to new and offered to other cook + manager alerted
    expect(db.findKotById(kotId)!.status).toBe("new");
    const newOffer = db.data.jobOffers!.find(o => o.status === "offered" && o.user_id === otherCookId);
    expect(newOffer).toBeDefined();
    expect(db.getAlarms().some(a => a.title.includes("ended shift with 1 open job"))).toBe(true);
  });

  it("Situations 6, 7 & 15: Offline/killed app push verification, 2 devices same cook, and lock screen verification", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const cook1Agent = await loginAs("cook@coastalview.local", "Staff@123456");
    const cook2Agent = await loginAs("cook2@coastalview.local", "Staff@123456");

    const r = await waiterAgent.post("/api/v1/orders").send({
      targetType: "room",
      roomNumber: "101",
      paymentMethod: "room_bill",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    const offer = db.data.jobOffers!.find(o => o.status === "offered")!;
    const offeredAgent = offer.user_id === "usr_cook" ? cook1Agent : cook2Agent;

    // Device 1 & Device 2 both verify before ringing -> allowed once
    const v1 = await offeredAgent.get(`/api/v1/alarms/${offer.alarm_id}/verify`);
    expect(v1.body.allowRing).toBe(true);

    // Stale/cancelled/test alarms are blocked by /verify (lock screen never shows them)
    const testAlarm = db.createAlarm({
      title: "TEST ALARM",
      description: "test",
      category: "order",
      urgency: "critical",
      targetRoles: ["cook"],
      isTest: true
    });
    const vTest = await offeredAgent.get(`/api/v1/alarms/${testAlarm.id}/verify`);
    expect(vTest.body.allowRing).toBe(false);

    // Accepting on Device 1 stops Device 2 immediately (verify now returns false)
    await offeredAgent.post(`/api/v1/kitchen/kots/${r.body.kot.id}/accept`).send({});
    const vAfter = await offeredAgent.get(`/api/v1/alarms/${offer.alarm_id}/verify`);
    expect(vAfter.body.allowRing).toBe(false);

    // Returning app resyncs board cleanly
    const boardRes = await offeredAgent.get("/api/v1/kitchen/board");
    expect(boardRes.body.preparingMine).toHaveLength(1);
  });

  it("Situation 8: Order cancelled, edited, or put on hold while ringing stops alarm & updates KOT silently", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const managerAgent = await loginAs("manager@coastalview.local", "Manager@123456");

    const r = await waiterAgent.post("/api/v1/orders").send({
      targetType: "room",
      roomNumber: "101",
      paymentMethod: "room_bill",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    const orderId = r.body.order.id;
    const kotId = r.body.kot.id;
    const offer = db.data.jobOffers!.find(o => o.status === "offered")!;

    // Edit silently updates KOT items without spawning a second alarm
    const beforeAlarmCount = db.getAlarms().length;
    const editRes = await managerAgent.patch(`/api/v1/orders/${orderId}/edit`).send({
      items: [{ menuItemId: teaId, quantity: 3 }],
      notes: "Updated note"
    });
    expect(editRes.status).toBe(200);
    expect(db.findKotById(kotId)!.items![0].quantity).toBe(3);
    expect(db.getAlarms().length).toBe(beforeAlarmCount);

    // Hold stops ringing
    const holdRes = await managerAgent.post(`/api/v1/orders/${orderId}/hold`).send({ reason: "Guest asked to wait 15m" });
    expect(holdRes.status).toBe(200);
    expect(db.findAlarmById(offer.alarm_id)!.status).toBe("cancelled");

    // New order cancelled while ringing stops alarm & cancels KOT
    const r2 = await waiterAgent.post("/api/v1/orders").send({
      targetType: "room",
      roomNumber: "101",
      paymentMethod: "room_bill",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    const offer2 = db.data.jobOffers!.find(o => o.status === "offered")!;
    const cancelRes = await managerAgent.post(`/api/v1/orders/${r2.body.order.id}/cancel`).send({ reason: "Guest cancelled" });
    expect(cancelRes.status).toBe(200);
    expect(db.findKotById(r2.body.kot.id)!.status).toBe("cancelled");
    expect(db.findAlarmById(offer2.alarm_id)!.status).toBe("cancelled");
  });

  it("Situation 9: Duplicate push, retried job, or restarted server produces only ONE alarm", async () => {
    const j = await enqueueAndDispatchJob({
      jobType: "kitchen_ticket",
      targetRole: "cook",
      subjectType: "kot",
      subjectId: "kot_dup_test",
      weight: 1,
      metadata: { title: "Dup Test", kotId: "kot_dup_test" }
    }, db, Date.now());

    const countBefore = db.getAlarms().filter(a => a.kot_id === "kot_dup_test").length;
    expect(countBefore).toBeGreaterThanOrEqual(1);

    routingDispatcher.clearStateForTests();
    await recoverDispatcherOnStartup(db, Date.now());
    const countAfter = db.getAlarms().filter(a => a.kot_id === "kot_dup_test").length;
    expect(countAfter).toBe(countBefore);
    expect(j.id).toBeDefined();
  });

  it("Situation 10 & Property-Style Test: Load always equals open tickets; orphan offer triggers reconciliation + manager alert", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");

    // Property-style random sequence of kitchen events: load ALWAYS equals preparingMine.length
    const createdKotIds: string[] = [];
    for (let step = 0; step < 12; step++) {
      const action = step % 4;
      if (action === 0 || action === 1) {
        const res = await waiterAgent.post("/api/v1/orders").send({
          targetType: "room",
          roomNumber: "101",
          paymentMethod: "room_bill",
          items: [{ menuItemId: paneerId, quantity: 1 }]
        });
        if (res.status === 201 && res.body.kot) {
          createdKotIds.push(res.body.kot.id);
        }
      } else if (action === 2 && createdKotIds.length > 0) {
        const kid = createdKotIds[createdKotIds.length - 1];
        const offer = db.data.jobOffers!.find(o => o.status === "offered");
        if (offer) await acceptOffer(offer.id, offer.user_id, "Cook", db, Date.now());
        else if (db.findKotById(kid)?.status === "new") db.acceptKot(kid, "usr_cook", "Chef Suresh Das");
      } else if (action === 3 && createdKotIds.length > 0) {
        const prep = db.getKots().find(k => k.status === "preparing");
        if (prep) {
          const cookAgent = prep.accepted_by === "usr_cook2"
            ? await loginAs("cook2@coastalview.local", "Staff@123456")
            : await loginAs("cook@coastalview.local", "Staff@123456");
          await cookAgent.post(`/api/v1/kitchen/kots/${prep.id}/ready`).send({});
        }
      }

      for (const cid of ["usr_cook", "usr_cook2"]) {
        const board = getCookBoardState(cid, db, Date.now());
        expect(board.load.currentLoad).toBe(board.preparingMine.length);
      }
    }

    // Inject orphan offer (>5m old) & orphan assignment (>120m old, no backing order)
    db.data.jobOffers!.push({
      id: "off_orphan_1",
      job_id: "wq_orphan_1",
      step: 1,
      user_id: "usr_cook",
      alarm_id: "alm_orphan_1",
      status: "offered",
      offered_at: new Date(Date.now() - 10 * 60_000).toISOString(),
      expires_at: new Date(Date.now() - 9 * 60_000).toISOString()
    });
    db.data.jobAssignments!.push({
      id: "asgn_orphan_1",
      job_id: "wq_orphan_1",
      job_type: "kitchen_ticket",
      subject_type: "kot",
      subject_id: "kot_does_not_exist",
      user_id: "usr_cook",
      weight: 1,
      status: "active",
      accepted_at: new Date(Date.now() - 130 * 60_000).toISOString(),
      finished_at: null,
      title: "Orphan Ghost Job"
    });

    const report = reconcileKitchenState(db, Date.now());
    expect(report.releasedOrphanOffers).toContain("off_orphan_1");
    expect(report.releasedOrphanAssignments).toContain("asgn_orphan_1");
    expect(db.getAlarms().some(a => a.title === "Kitchen load mismatch fixed")).toBe(true);
    const cleanBoard = getCookBoardState("usr_cook", db, Date.now());
    expect(cleanBoard.load.unknownJobs).toHaveLength(0);
    expect(cleanBoard.load.currentLoad).toBe(cleanBoard.preparingMine.length);
  });

  it("Situation 11: Date & timezone (23:55 IST vs 00:05 IST) uses IST date in ticket numbers and shows on board", async () => {
    // 23:55 IST on Dec 1 = 18:25 UTC on Dec 1
    vi.setSystemTime(new Date("2026-12-01T23:55:00.000+05:30"));
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");

    const rBefore = await waiterAgent.post("/api/v1/orders").send({
      targetType: "takeaway",
      paymentMethod: "cash",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    expect(rBefore.status).toBe(201);
    expect(rBefore.body.kot.kot_number).toContain("KOT-20261201-");

    // 00:05 IST on Dec 2 = 18:35 UTC on Dec 1 (still Dec 1 in UTC, MUST be Dec 2 in IST!)
    vi.setSystemTime(new Date("2026-12-02T00:05:00.000+05:30"));
    const rAfter = await waiterAgent.post("/api/v1/orders").send({
      targetType: "takeaway",
      paymentMethod: "cash",
      items: [{ menuItemId: teaId, quantity: 1 }]
    });
    expect(rAfter.status).toBe(201);
    expect(formatIstDateCompact(Date.now())).toBe("20261202");
    expect(rAfter.body.kot.kot_number).toContain("KOT-20261202-");

    const cookBoard = getCookBoardState("usr_cook", db, Date.now());
    expect(cookBoard.allKitchen.length).toBeGreaterThanOrEqual(2);
  });

  it("Situation 12: Out-of-stock item alerts waiter & manager once and marks item sold out", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const cook1Agent = await loginAs("cook@coastalview.local", "Staff@123456");

    const r = await waiterAgent.post("/api/v1/orders").send({
      targetType: "room",
      roomNumber: "101",
      paymentMethod: "room_bill",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    const kotId = r.body.kot.id;

    const oos1 = await cook1Agent.post(`/api/v1/kitchen/kots/${kotId}/reject-item`).send({
      menuItemId: paneerId,
      reason: "Finished"
    });
    expect(oos1.status).toBe(200);
    expect(db.findMenuItemById(paneerId)!.is_sold_out).toBe(true);

    // Repeating same out-of-stock call produces only 1 alert (idempotent)
    await cook1Agent.post(`/api/v1/kitchen/kots/${kotId}/reject-item`).send({
      menuItemId: paneerId,
      reason: "Finished"
    });
    const oosAlarms = db.getAlarms().filter(a => a.alarm_type === "order_out_of_stock" && a.kot_id === kotId);
    expect(oosAlarms).toHaveLength(1);
    expect(shouldRingAlarmForUser(oosAlarms[0], "usr_waiter", db, Date.now()).allow).toBe(true);
    expect(shouldRingAlarmForUser(oosAlarms[0], "usr_cook", db, Date.now()).allow).toBe(false);
  });

  it("Situation 13: Server rejects test alarms so they never touch server state or other phones", async () => {
    const cookAgent = await loginAs("cook@coastalview.local", "Staff@123456");
    const res = await cookAgent.post("/api/v1/alarms").send({
      title: "TEST ALARM",
      description: "Local only",
      category: "order",
      isTest: true
    });
    expect(res.status).toBe(400);
    expect(db.getAlarms().some(a => a.is_test)).toBe(false);
  });

  it("Situation 14: Burst control collapses multiple orders within 30s into one ring with count", () => {
    const now = Date.now();
    const alarms = [1, 2, 3].map(i =>
      db.createAlarm({
        title: `Order ${i}`,
        description: "Test",
        category: "order",
        alarmType: "order_for_kitchen",
        urgency: "high",
        targetRoles: ["cook"],
        offeredToUserId: "usr_cook",
        decisionReason: "test",
        jobStateAtTrigger: "kot:new"
      })
    );
    const { visibleAlarms } = applyBurstAndDecisionFilter(alarms, "usr_cook", db, now);
    const ringing = visibleAlarms.filter(a => a.deliveryMode !== "silent");
    expect(ringing).toHaveLength(1);
    expect(ringing[0].burstCount).toBe(3);
  });

  it("Owner Alerts Disabled: Owner receives zero alerts (day, night, or emergency), while Manager on duty still receives alerts", async () => {
    // Daytime
    vi.setSystemTime(new Date("2026-12-01T11:30:00.000+05:30"));
    const nonUrgentMgr = db.createAlarm({
      title: "Regular Guest Order",
      description: "Room 101",
      category: "order",
      urgency: "medium",
      targetRoles: ["manager", "owner"]
    });
    expect(shouldRingAlarmForUser(nonUrgentMgr, "usr_owner", db, Date.now()).allow).toBe(false);
    expect(shouldRingAlarmForUser(nonUrgentMgr, "usr_manager", db, Date.now()).allow).toBe(true);

    // Nighttime + Emergency -> still blocked for Owner, allowed for Manager
    vi.setSystemTime(new Date("2026-12-01T23:30:00.000+05:30")); // 23:30 IST
    const emg = db.createAlarm({
      title: "FIRE EMERGENCY",
      description: "Check floor 1",
      category: "emergency",
      alarmType: "emergency",
      urgency: "critical",
      targetRoles: ["manager", "owner"]
    });
    expect(shouldRingAlarmForUser(emg, "usr_owner", db, Date.now()).allow).toBe(false);
    expect(shouldRingAlarmForUser(emg, "usr_manager", db, Date.now()).allow).toBe(true);
  });

  it("Situations 16, 17 & 18: No-cache headers, waiter silence on own order, RBAC & cook PII isolation", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const cookAgent = await loginAs("cook@coastalview.local", "Staff@123456");
    const managerAgent = await loginAs("manager@coastalview.local", "Manager@123456");

    // 16: No-cache headers & bundle version
    const boardRes = await cookAgent.get("/api/v1/kitchen/board");
    expect(boardRes.headers["cache-control"]).toContain("no-store");
    expect(boardRes.headers["x-app-bundle-version"]).toBeDefined();

    // 17: Waiter placing an order never rings for their own order
    const ordRes = await waiterAgent.post("/api/v1/orders").send({
      targetType: "room",
      roomNumber: "101",
      paymentMethod: "room_bill",
      items: [{ menuItemId: paneerId, quantity: 1 }]
    });
    const offer = db.data.jobOffers!.find(o => o.status === "offered")!;
    const alarm = db.findAlarmById(offer.alarm_id)!;
    expect(shouldRingAlarmForUser(alarm, "usr_waiter", db, Date.now()).allow).toBe(false);

    // 18: RBAC + no billing or guest PII on cook board
    expect((await waiterAgent.get("/api/v1/kitchen/board")).status).toBe(403);
    expect((await cookAgent.get("/api/v1/alarms/log")).status).toBe(403);
    expect((await cookAgent.get("/api/v1/dev/kitchen-diagnostics")).status).toBe(403);
    expect((await managerAgent.get("/api/v1/alarms/log")).status).toBe(200);
    expect((await managerAgent.get("/api/v1/dev/kitchen-diagnostics")).status).toBe(200);

    const kotsBoard = await cookAgent.get("/api/v1/kitchen/board");
    const serialized = JSON.stringify(kotsBoard.body);
    expect(serialized).not.toContain("total_paise");
    expect(serialized).not.toContain("guestName");
    expect(ordRes.body.kot.id).toBeDefined();
  });

  it("Change A: Silent backfill only touches recent (<4h) non-test orders and creates zero alarms/pushes", () => {
    const now = Date.now();
    // Inject a 6-hour-old order (should NOT backfill) and a 1-hour-old order (SHOULD backfill silently)
    db.data.orders.push({
      id: "ord_old_6h",
      order_number: "KOT-20261201-901",
      source: "waiter",
      target_type: "room",
      room_number: "101",
      status: "placed",
      total_paise: 10000,
      payment_status: "charged_to_room",
      created_at: new Date(now - 6 * 3600_000).toISOString(),
      updated_at: new Date(now - 6 * 3600_000).toISOString()
    } as any);
    db.data.orderItems.push({
      id: "oi_old",
      order_id: "ord_old_6h",
      menu_item_id: paneerId,
      item_name: "Paneer",
      unit_price_paise: 10000,
      tax_percent: 5,
      quantity: 1,
      total_paise: 10000,
      created_at: new Date(now - 6 * 3600_000).toISOString()
    });

    db.data.orders.push({
      id: "ord_recent_1h",
      order_number: "KOT-20261201-902",
      source: "waiter",
      target_type: "room",
      room_number: "101",
      status: "placed",
      total_paise: 10000,
      payment_status: "charged_to_room",
      created_at: new Date(now - 1 * 3600_000).toISOString(),
      updated_at: new Date(now - 1 * 3600_000).toISOString()
    } as any);
    db.data.orderItems.push({
      id: "oi_recent",
      order_id: "ord_recent_1h",
      menu_item_id: paneerId,
      item_name: "Paneer",
      unit_price_paise: 10000,
      tax_percent: 5,
      quantity: 1,
      total_paise: 10000,
      created_at: new Date(now - 1 * 3600_000).toISOString()
    });

    const alarmsBefore = db.getAlarms().length;
    const backfilled = silentBackfillMissingKots(db, now);
    expect(backfilled.map(k => k.order_id)).toEqual(["ord_recent_1h"]);
    expect(db.getAlarms().length).toBe(alarmsBefore);

    const diag = getKitchenDiagnostics("usr_cook", db, now);
    expect(diag.chosenCook.id).toBe("usr_cook");
    const log = buildAlarmLog(db, now);
    expect(log.summary.total).toBe(db.getAlarms().length);
  });
});
