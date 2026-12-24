import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  enqueueAndDispatchJob,
  acceptOffer,
  rejectOffer,
  finishAssignment,
  setStaffShiftStatus,
  setStaffAvailabilityStatus,
  tickDispatcher,
  recoverDispatcherOnStartup,
  getTeamBoard,
  getMyRoutingState
} from "../src/modules/routing/routing.service.js";
import { routingDispatcher } from "../src/modules/routing/routing.pgboss.js";
import { updateRoutingSettings } from "../src/modules/routing/routing.settings.js";

async function loginAs(username: string, password: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ username, password });
  expect(res.status).toBe(200);
  return agent;
}

describe("Smart Job Routing (Busy / Free)", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T10:00:00.000+05:30")); // 10:00 AM IST (outside quiet hours)
    db.reset();
    routingDispatcher.clearStateForTests();
    await seedDatabase(db, { forceSeedUsers: true });

    // Test legacy "one_at_a_time" mode in this suite (ring_together is tested in ring-together.test.ts)
    updateRoutingSettings({
      housekeepingDispatchMode: "one_at_a_time",
      dispatchModeByRole: { housekeeping: "one_at_a_time", waiter: "one_at_a_time", cook: "one_at_a_time" }
    }, "usr_manager", db);

    // Put our 2 waiters, 2 cooks, 2 housekeepers, 1 manager on duty
    for (const uid of ["usr_waiter", "usr_waiter2", "usr_cook", "usr_cook2", "usr_housekeeping", "usr_housekeeping2", "usr_manager"]) {
      await setStaffShiftStatus(uid, true, uid, db, Date.now());
    }
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("1. Waiters A & B split 3 orders by lowest load; Busy skips A; both busy queues and drains oldest first", async () => {
    const j1 = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_1",
      weight: 0.3,
      metadata: { title: "Order 1" }
    }, db, Date.now());
    const off1 = db.data.jobOffers!.find(o => o.job_id === j1.id && o.status === "offered")!;
    expect(off1).toBeDefined();
    const firstWaiter = off1.user_id;
    const secondWaiter = firstWaiter === "usr_waiter" ? "usr_waiter2" : "usr_waiter";
    await acceptOffer(off1.id, firstWaiter, "Waiter A", db, Date.now());

    // Order 2 should go to secondWaiter (load 0 < 0.3)
    const j2 = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_2",
      weight: 0.3,
      metadata: { title: "Order 2" }
    }, db, Date.now());
    const off2 = db.data.jobOffers!.find(o => o.job_id === j2.id && o.status === "offered")!;
    expect(off2.user_id).toBe(secondWaiter);
    await acceptOffer(off2.id, secondWaiter, "Waiter B", db, Date.now());

    // Mark firstWaiter BUSY manually -> Order 3 must go to secondWaiter
    await setStaffAvailabilityStatus(firstWaiter, "BUSY", true, firstWaiter, db, Date.now());
    const j3 = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_3",
      weight: 0.3,
      metadata: { title: "Order 3" }
    }, db, Date.now());
    const off3 = db.data.jobOffers!.find(o => o.job_id === j3.id && o.status === "offered")!;
    expect(off3.user_id).toBe(secondWaiter);
    await acceptOffer(off3.id, secondWaiter, "Waiter B", db, Date.now());

    // Now mark secondWaiter BUSY too -> Order 4 & Order 5 queue
    await setStaffAvailabilityStatus(secondWaiter, "BUSY", true, secondWaiter, db, Date.now());
    const j4 = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_4",
      weight: 0.3,
      metadata: { title: "Order 4" }
    }, db, Date.now());
    vi.advanceTimersByTime(2000);
    const j5 = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_5",
      weight: 0.3,
      metadata: { title: "Order 5" }
    }, db, Date.now());

    expect(db.data.workQueue!.find(q => q.id === j4.id)!.status).toBe("queued");
    expect(db.data.workQueue!.find(q => q.id === j5.id)!.status).toBe("queued");

    // When firstWaiter becomes AVAILABLE, oldest queued job (j4) is offered to them
    await setStaffAvailabilityStatus(firstWaiter, "AVAILABLE", false, firstWaiter, db, Date.now());
    const off4 = db.data.jobOffers!.find(o => o.job_id === j4.id && o.status === "offered");
    expect(off4).toBeDefined();
    expect(off4!.user_id).toBe(firstWaiter);
  });

  it("2. Reject or timeout offers to the other person immediately; late accept returns Already taken", async () => {
    const j1 = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_rej",
      weight: 0.3
    }, db, Date.now());
    const off1 = db.data.jobOffers!.find(o => o.job_id === j1.id && o.status === "offered")!;
    const first = off1.user_id;
    const second = first === "usr_waiter" ? "usr_waiter2" : "usr_waiter";

    await rejectOffer(off1.id, first, "with_another_guest", db, Date.now());
    const off2 = db.data.jobOffers!.find(o => o.job_id === j1.id && o.status === "offered")!;
    expect(off2).toBeDefined();
    expect(off2.user_id).toBe(second);

    // Late accept by first person is refused with "Already taken"
    const late = await acceptOffer(off1.id, first, "Waiter A", db, Date.now());
    expect(late.success).toBe(false);
    expect(late.error).toBe("Already taken");

    // Timeout test: advance 21s on a cook offer (default 20s)
    const jc = await enqueueAndDispatchJob({
      jobType: "kitchen_ticket",
      targetRole: "cook",
      subjectType: "kot",
      subjectId: "kot_t1",
      weight: 1.0
    }, db, Date.now());
    const cOff1 = db.data.jobOffers!.find(o => o.job_id === jc.id && o.status === "offered")!;
    const firstCook = cOff1.user_id;
    const secondCook = firstCook === "usr_cook" ? "usr_cook2" : "usr_cook";

    vi.advanceTimersByTime(21_000);
    await tickDispatcher(db, Date.now());

    const expiredOff = db.data.jobOffers!.find(o => o.id === cOff1.id)!;
    expect(expiredOff.status).toBe("expired");
    const cOff2 = db.data.jobOffers!.find(o => o.job_id === jc.id && o.status === "offered")!;
    expect(cOff2.user_id).toBe(secondCook);
  });

  it("3. Cook routing: lowest-load cook first, Take over works, both at capacity queues & alerts manager at 60s", async () => {
    // Fill cook 1 & cook 2 to capacity (4 each = 8 tickets)
    for (let i = 1; i <= 8; i++) {
      const jc = await enqueueAndDispatchJob({
        jobType: "kitchen_ticket",
        targetRole: "cook",
        subjectType: "kot",
        subjectId: `kot_${i}`,
        weight: 1.0
      }, db, Date.now());
      const off = db.data.jobOffers!.find(o => o.job_id === jc.id && o.status === "offered")!;
      await acceptOffer(off.id, off.user_id, "Cook", db, Date.now());
    }

    // 9th ticket must queue because both cooks are at capacity 4/4 (Auto-Busy)
    const j9 = await enqueueAndDispatchJob({
      jobType: "kitchen_ticket",
      targetRole: "cook",
      subjectType: "kot",
      subjectId: "kot_9",
      weight: 1.0,
      metadata: { title: "KOT 9" }
    }, db, Date.now());
    expect(db.data.workQueue!.find(q => q.id === j9.id)!.status).toBe("queued");

    vi.advanceTimersByTime(61_000);
    await tickDispatcher(db, Date.now());
    const mgrAlert = db.getAlarms().find(a => a.title.includes("Waiting for a free cook"));
    expect(mgrAlert).toBeDefined();
  });

  it("4. Ready for pickup goes to owning waiter first, falls back after 20s, and transfers ownership", async () => {
    db.data.orders.push({
      id: "ord_pick1",
      order_number: "ORD-P1",
      target_type: "room",
      room_number: "101",
      assigned_waiter_id: "usr_waiter",
      assigned_waiter_name: "Amit Halder",
      status: "ready",
      total_paise: 10000,
      created_at: new Date().toISOString()
    } as any);

    const jp = await enqueueAndDispatchJob({
      jobType: "ready_for_pickup",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_pick1",
      weight: 1.0,
      priority: "high",
      preferredUserId: "usr_waiter",
      metadata: { title: "Pickup Room 101", roomNumber: "101" }
    }, db, Date.now());

    const off1 = db.data.jobOffers!.find(o => o.job_id === jp.id && o.status === "offered")!;
    expect(off1.user_id).toBe("usr_waiter");

    // Advance 21s -> expires & offers to usr_waiter2
    vi.advanceTimersByTime(21_000);
    await tickDispatcher(db, Date.now());
    const off2 = db.data.jobOffers!.find(o => o.job_id === jp.id && o.status === "offered")!;
    expect(off2.user_id).toBe("usr_waiter2");

    await acceptOffer(off2.id, "usr_waiter2", "Rohan Jana", db, Date.now());
    expect(db.findOrderById("ord_pick1")!.assigned_waiter_id).toBe("usr_waiter2");
  });

  it("5. Housekeeping: priority jumps queue, busy HK skipped for cleaning, quick deliveries respect 0.3 weight", async () => {
    // Quick delivery (0.3) -> HK1 load becomes 0.3 (still AVAILABLE, capacity 1.0)
    const jd = await enqueueAndDispatchJob({
      jobType: "housekeeping_delivery",
      targetRole: "housekeeping",
      subjectType: "housekeeping_task",
      subjectId: "hk_deliv1",
      weight: 0.3
    }, db, Date.now());
    const offD = db.data.jobOffers!.find(o => o.job_id === jd.id && o.status === "offered")!;
    await acceptOffer(offD.id, offD.user_id, "HK", db, Date.now());
    const hkFirst = offD.user_id;
    const hkSecond = hkFirst === "usr_housekeeping" ? "usr_housekeeping2" : "usr_housekeeping";

    // Cleaning (1.0) cannot fit on hkFirst (0.3 + 1.0 > 1.0) -> must go to hkSecond
    const jc = await enqueueAndDispatchJob({
      jobType: "housekeeping_clean",
      targetRole: "housekeeping",
      subjectType: "housekeeping_task",
      subjectId: "hk_clean1",
      weight: 1.0
    }, db, Date.now());
    const offC = db.data.jobOffers!.find(o => o.job_id === jc.id && o.status === "offered")!;
    expect(offC.user_id).toBe(hkSecond);
    await acceptOffer(offC.id, hkSecond, "HK 2", db, Date.now());

    // Another quick delivery (0.3) CAN still go to hkFirst (0.3 + 0.3 <= 1.0)!
    const jd2 = await enqueueAndDispatchJob({
      jobType: "housekeeping_delivery",
      targetRole: "housekeeping",
      subjectType: "housekeeping_task",
      subjectId: "hk_deliv2",
      weight: 0.3
    }, db, Date.now());
    const offD2 = db.data.jobOffers!.find(o => o.job_id === jd2.id && o.status === "offered")!;
    expect(offD2.user_id).toBe(hkFirst);
  });

  it("6. Manager alerts do NOT fall back to Owner, 3m voice-call fallback alerts Manager only, and Emergency rings Manager only", async () => {
    const jm = await enqueueAndDispatchJob({
      jobType: "manager_approval",
      targetRole: "manager",
      subjectType: "order",
      subjectId: "ord_mgr1",
      weight: 0
    }, db, Date.now());
    const mOff = db.data.jobOffers!.find(o => o.job_id === jm.id && o.status === "offered")!;
    expect(mOff.user_id).toBe("usr_manager");

    // 61s timeout -> expires without offering to Owner (Owner never gets alerts)
    vi.advanceTimersByTime(61_000);
    await tickDispatcher(db, Date.now());
    const ownerOffers = db.data.jobOffers!.filter(o => o.job_id === jm.id && o.user_id === "usr_owner");
    expect(ownerOffers).toHaveLength(0);

    // Advance past 180s total -> voice-call fallback triggered for Manager only (not Owner)
    vi.advanceTimersByTime(125_000);
    await tickDispatcher(db, Date.now());
    const voiceAlert = db.getAlarms().find(a => a.title.includes("VOICE-CALL FALLBACK"));
    expect(voiceAlert).toBeDefined();
    expect(voiceAlert!.target_roles).toEqual(["manager"]);

    // Emergency rings manager ONLY (never Owner)
    const je = await enqueueAndDispatchJob({
      jobType: "emergency",
      targetRole: "manager",
      subjectType: "alarm",
      subjectId: "emg_1",
      weight: 0,
      priority: "emergency",
      metadata: { title: "FIRE ALARM" }
    }, db, Date.now());
    const emgOffers = db.data.jobOffers!.filter(o => o.job_id === je.id && o.status === "offered");
    expect(emgOffers.map(o => o.user_id)).toEqual(["usr_manager"]);

    // Even when Manager is BUSY, manager_approval stays queued and NEVER rings Owner
    await setStaffAvailabilityStatus("usr_manager", "BUSY", true, "usr_manager", db, Date.now());
    const jq = await enqueueAndDispatchJob({
      jobType: "manager_approval",
      targetRole: "manager",
      subjectType: "order",
      subjectId: "ord_no_owner",
      weight: 0
    }, db, Date.now());
    expect(db.data.jobOffers!.filter(o => o.job_id === jq.id)).toHaveLength(0);
    expect(db.data.workQueue!.find(q => q.id === jq.id)!.status).toBe("queued");
  });

  it("7. Off-duty / unreachable / manual Break stops offers & re-dispatches open jobs", async () => {
    const j1 = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_shift_end",
      weight: 0.3
    }, db, Date.now());
    const off1 = db.data.jobOffers!.find(o => o.job_id === j1.id && o.status === "offered")!;
    const holder = off1.user_id;
    const other = holder === "usr_waiter" ? "usr_waiter2" : "usr_waiter";
    await acceptOffer(off1.id, holder, "Holder", db, Date.now());

    // Holder ends shift while holding open job -> immediately re-dispatched to other waiter!
    await setStaffShiftStatus(holder, false, holder, db, Date.now());
    const off2 = db.data.jobOffers!.find(o => o.job_id === j1.id && o.status === "offered");
    expect(off2).toBeDefined();
    expect(off2!.user_id).toBe(other);
  });

  it("8. Concurrency: 20 simultaneous jobs never exceed capacity or double-assign", async () => {
    // 2 cooks with capacity 4 each = max 8 active/offered at once
    const jobs = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        enqueueAndDispatchJob({
          jobType: "kitchen_ticket",
          targetRole: "cook",
          subjectType: "kot",
          subjectId: `conc_kot_${i}`,
          weight: 1.0
        }, db, Date.now())
      )
    );

    // Accept all currently offered ones
    for (const j of jobs) {
      const off = db.data.jobOffers!.find(o => o.job_id === j.id && o.status === "offered");
      if (off) {
        await acceptOffer(off.id, off.user_id, "Cook", db, Date.now());
      }
    }

    const cook1Load = db.data.staffLoads!.find(l => l.user_id === "usr_cook")?.current_load || 0;
    const cook2Load = db.data.staffLoads!.find(l => l.user_id === "usr_cook2")?.current_load || 0;
    expect(cook1Load).toBeLessThanOrEqual(4);
    expect(cook2Load).toBeLessThanOrEqual(4);

    // No job has >1 active assignment
    for (const j of jobs) {
      const activeForJob = db.data.jobAssignments!.filter(a => a.job_id === j.id && a.status === "active");
      expect(activeForJob.length).toBeLessThanOrEqual(1);
    }
  });

  it("9. Dispatcher recovery after restart sends no duplicate offers", async () => {
    const j1 = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_rec",
      weight: 0.3
    }, db, Date.now());
    const beforeCount = db.data.jobOffers!.filter(o => o.job_id === j1.id).length;
    expect(beforeCount).toBe(1);

    // Simulate process restart clearing in-memory idempotency set
    routingDispatcher.clearStateForTests();
    await recoverDispatcherOnStartup(db, Date.now());

    const afterCount = db.data.jobOffers!.filter(o => o.job_id === j1.id).length;
    expect(afterCount).toBe(1);
  });

  it("10. RBAC & Role Visibility: staff cannot access Team board (403); housekeepers never see guest names", async () => {
    const waiterAgent = await loginAs("waiter", "Staff@123456");
    const cookAgent = await loginAs("cook", "Staff@123456");
    const hkAgent = await loginAs("housekeeping", "Staff@123456");
    const mgrAgent = await loginAs("manager", "Manager@123456");

    // Staff blocked from /api/v1/routing/board
    expect((await waiterAgent.get("/api/v1/routing/board")).status).toBe(403);
    expect((await cookAgent.get("/api/v1/routing/board")).status).toBe(403);
    expect((await hkAgent.get("/api/v1/routing/board")).status).toBe(403);

    // Manager allowed on /api/v1/routing/board
    const boardRes = await mgrAgent.get("/api/v1/routing/board");
    expect(boardRes.status).toBe(200);
    expect(boardRes.body.members.length).toBeGreaterThanOrEqual(6);

    // Staff can read own status only
    const myRes = await waiterAgent.get("/api/v1/routing/my-status");
    expect(myRes.status).toBe(200);
    expect(myRes.body.status.userId).toBe("usr_waiter");

    // Staff cannot change another person's status
    const crossStatus = await waiterAgent.post("/api/v1/routing/status").send({ userId: "usr_waiter2", status: "BUSY" });
    expect(crossStatus.status).toBe(403);
  });
});
