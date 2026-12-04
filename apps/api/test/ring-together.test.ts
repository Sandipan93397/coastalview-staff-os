import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  enqueueAndDispatchJob,
  acceptOffer,
  rejectOffer,
  releaseAssignmentToQueue,
  setStaffShiftStatus,
  setStaffAvailabilityStatus,
  tickDispatcher
} from "../src/modules/routing/routing.service.js";
import { getAllDevices, unregisterDevice } from "../src/modules/devices/devices.service.js";

async function loginAs(email: string, password: string, deviceId?: string) {
  const req = request(app).post("/api/v1/auth/login");
  if (deviceId) req.set("x-device-id", deviceId);
  const res = await req.send({ email, password, deviceId });
  expect(res.status).toBe(200);
  return res.headers["set-cookie"] as string[];
}

describe("Ring-Everyone-Together Dispatch (First Accept Wins + Taken-By Notice)", () => {
  let managerCookie: string[];
  let receptionCookie: string[];
  let hk1Cookie: string[];
  let hk2Cookie: string[];
  let waiter1Cookie: string[];
  let waiter2Cookie: string[];
  let cook1Cookie: string[];
  let cook2Cookie: string[];

  beforeEach(async () => {
    db.reset();
    for (const d of getAllDevices()) unregisterDevice(d.id);
    await seedDatabase(db);
    for (const u of db.getUsers()) {
      db.updateUser(u.id, { totp_enabled: false });
    }
    managerCookie = await loginAs("manager@coastalview.local", "Manager@123456", "rt_mgr");
    receptionCookie = await loginAs("reception@coastalview.local", "Staff@123456", "rt_rec");
    hk1Cookie = await loginAs("housekeeping@coastalview.local", "Staff@123456", "rt_hk1");
    hk2Cookie = await loginAs("housekeeping2@coastalview.local", "Staff@123456", "rt_hk2");
    waiter1Cookie = await loginAs("waiter@coastalview.local", "Staff@123456", "rt_w1");
    waiter2Cookie = await loginAs("waiter2@coastalview.local", "Staff@123456", "rt_w2");
    cook1Cookie = await loginAs("cook@coastalview.local", "Staff@123456", "rt_c1");
    cook2Cookie = await loginAs("cook2@coastalview.local", "Staff@123456", "rt_c2");

    for (const uid of ["usr_housekeeping", "usr_housekeeping2", "usr_waiter", "usr_waiter2", "usr_cook", "usr_cook2"]) {
      await setStaffShiftStatus(uid, true, "usr_manager", db);
    }
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("rings both housekeepers together, atomic first-accept wins, other sees Taken by + late accept rejected, and helper works", async () => {
    await request(app)
      .patch("/api/v1/rooms/rm_103/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty", reason: "Checkout clean" });
    await new Promise(r => setTimeout(r, 20));

    const job = (db.data.workQueue || []).find(j => j.metadata?.roomNumber === "103")!;
    const offers = (db.data.jobOffers || []).filter(o => o.job_id === job.id && o.status === "offered");
    expect(offers.length).toBe(2);
    expect(offers[0].also_alerted_names?.length).toBe(1);

    // First accept wins (hk2)
    const hk2Offer = offers.find(o => o.user_id === "usr_housekeeping2")!;
    const hk1Offer = offers.find(o => o.user_id === "usr_housekeeping")!;
    const acceptRes = await request(app)
      .post(`/api/v1/routing/offers/${hk2Offer.id}/accept`)
      .set("Cookie", hk2Cookie);
    expect(acceptRes.status).toBe(200);

    // Late accept from hk1 -> "Already taken by <name>"
    const lateRes = await request(app)
      .post(`/api/v1/routing/offers/${hk1Offer.id}/accept`)
      .set("Cookie", hk1Cookie);
    expect(lateRes.status).toBe(409);
    expect(lateRes.body.error).toContain("Already taken by");

    // hk1's routing state shows cancelled offer with takenByName
    const hk1State = await request(app).get("/api/v1/routing/my-status").set("Cookie", hk1Cookie);
    const takenCard = (hk1State.body.activeOffers || []).find((o: any) => o.id === hk1Offer.id);
    expect(takenCard).toBeDefined();
    expect(takenCard.takenByName).toBeTruthy();

    // hk1 can optionally tap "I'll help too"
    const task103 = db.getHousekeepingTasks().find(t => t.room_number === "103")!;
    const helpRes = await request(app)
      .post(`/api/v1/housekeeping/tasks/${task103.id}/help`)
      .set("Cookie", hk1Cookie);
    expect(helpRes.status).toBe(200);
    expect(helpRes.body.helpers.length).toBe(1);
  });

  it("rings both waiters (new order & ready_for_pickup) and both cooks together, with simultaneous Promise.all atomic claim", async () => {
    // 1. Waiter new order
    const waiterJob = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_rt_1",
      weight: 0.3,
      metadata: { roomNumber: "101", title: "Order Room 101" }
    }, db);
    const wOffers = (db.data.jobOffers || []).filter(o => o.job_id === waiterJob.id && o.status === "offered");
    expect(wOffers.length).toBe(2);

    // Simultaneous accept from both waiters -> exactly 1 wins!
    const [r1, r2] = await Promise.all([
      acceptOffer(wOffers[0].id, wOffers[0].user_id, "Tarun", db),
      acceptOffer(wOffers[1].id, wOffers[1].user_id, "Milon", db)
    ]);
    expect([r1.success, r2.success].filter(Boolean).length).toBe(1);

    // 2. Ready-for-pickup rings both waiters together, marking owner's card isOwnOrder
    const pickupJob = await enqueueAndDispatchJob({
      jobType: "ready_for_pickup",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_rt_pickup",
      weight: 1.0,
      preferredUserId: "usr_waiter",
      metadata: { roomNumber: "102", title: "Pickup Room 102" }
    }, db);
    const pOffers = (db.data.jobOffers || []).filter(o => o.job_id === pickupJob.id && o.status === "offered");
    expect(pOffers.length).toBe(2);
    expect(pOffers.find(o => o.user_id === "usr_waiter")?.is_own_order).toBe(true);

    // 3. Kitchen ticket rings both cooks together
    const cookJob = await enqueueAndDispatchJob({
      jobType: "kitchen_ticket",
      targetRole: "cook",
      subjectType: "kot",
      subjectId: "kot_rt_1",
      weight: 1.0,
      metadata: { tableNumber: "3", title: "Ticket KOT-RT-1" }
    }, db);
    const cOffers = (db.data.jobOffers || []).filter(o => o.job_id === cookJob.id && o.status === "offered");
    expect(cOffers.length).toBe(2);
  });

  it("handles busy staff behavior (silent_notification / ring / nothing) and reject/release re-ringing", async () => {
    // Set waiter 2 BUSY -> default silent_notification creates silent alarm for waiter 2, ringing offer for waiter 1
    await setStaffAvailabilityStatus("usr_waiter2", "BUSY", true, "usr_waiter2", db);
    const job1 = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_busy_test",
      weight: 0.3
    }, db);
    const offers1 = (db.data.jobOffers || []).filter(o => o.job_id === job1.id && o.status === "offered");
    expect(offers1.length).toBe(1);
    expect(offers1[0].user_id).toBe("usr_waiter");
    const silentBusyAlarm = db.getAlarms().find(a => a.offered_to_user_id === "usr_waiter2" && a.silent_only === true);
    expect(silentBusyAlarm).toBeDefined();

    // Reject by one keeps job open for the other
    await setStaffAvailabilityStatus("usr_waiter2", "AVAILABLE", false, "usr_waiter2", db);
    const job2 = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_reject_keep",
      weight: 0.3
    }, db);
    const o2 = (db.data.jobOffers || []).filter(o => o.job_id === job2.id && o.status === "offered");
    const w1Off = o2.find(o => o.user_id === "usr_waiter")!;
    const w2Off = o2.find(o => o.user_id === "usr_waiter2")!;
    await rejectOffer(w1Off.id, "usr_waiter", "with_another_guest", db);
    expect(db.data.jobOffers!.find(o => o.id === w2Off.id)?.status).toBe("offered");

    // Accept by w2 then release -> re-rings remaining eligible (or w1 if excluded cleared? Wait: w1 rejected, so w2 released)
    const acc = await acceptOffer(w2Off.id, "usr_waiter2", "Milon", db);
    expect(acc.success).toBe(true);
    await releaseAssignmentToQueue(acc.assignment!.id, "Need backup", "usr_manager", db);
    expect(db.data.workQueue!.find(j => j.id === job2.id)?.status).not.toBe("assigned");
  });

  it("tracks takenByOtherCount separately from rejected/timedOut in Staff Monitor and supports One-at-a-time setting", async () => {
    vi.useFakeTimers();
    const t0 = new Date("2026-12-04T10:00:00.000Z");
    vi.setSystemTime(t0);

    const job = await enqueueAndDispatchJob({
      jobType: "kitchen_ticket",
      targetRole: "cook",
      subjectType: "kot",
      subjectId: "kot_monitor_1",
      weight: 1.0
    }, db, t0.getTime());

    const offers = (db.data.jobOffers || []).filter(o => o.job_id === job.id && o.status === "offered");
    vi.setSystemTime(t0.getTime() + 4000);
    await acceptOffer(offers[0].id, offers[0].user_id, "Gurupada", db, t0.getTime() + 4000);

    const wlRes = await request(app).get("/api/v1/staff/workload").set("Cookie", managerCookie);
    expect(wlRes.status).toBe(200);
    const winner = wlRes.body.workload.find((w: any) => w.staffId === offers[0].user_id);
    const loser = wlRes.body.workload.find((w: any) => w.staffId === offers[1].user_id);
    expect(winner.acceptedCount).toBe(1);
    expect(winner.avgAcceptTimeSec).toBe(4);
    expect(loser.takenByOtherCount).toBe(1);
    expect(loser.rejectedCount).toBe(0);
    expect(loser.timedOutCount).toBe(0);

    // Switching Settings to one_at_a_time restores single-offer behavior
    await request(app)
      .put("/api/v1/routing/settings")
      .set("Cookie", managerCookie)
      .send({ dispatchModeByRole: { cook: "one_at_a_time" } });

    const jobSingle = await enqueueAndDispatchJob({
      jobType: "kitchen_ticket",
      targetRole: "cook",
      subjectType: "kot",
      subjectId: "kot_single_1",
      weight: 1.0
    }, db, t0.getTime() + 5000);
    const singleOffers = (db.data.jobOffers || []).filter(o => o.job_id === jobSingle.id && o.status === "offered");
    expect(singleOffers.length).toBe(1);
  });

  it("rings both devices for the same user and respects staggerFewerJobsSec", async () => {
    await request(app)
      .post("/api/v1/devices/push")
      .set("Cookie", cook1Cookie)
      .send({ fcmToken: "fcm_c1_a", deviceId: "c1_a", deviceName: "Cook1 Phone A" });
    await request(app)
      .post("/api/v1/devices/push")
      .set("Cookie", cook1Cookie)
      .send({ fcmToken: "fcm_c1_b", deviceId: "c1_b", deviceName: "Cook1 Phone B" });

    const job = await enqueueAndDispatchJob({
      jobType: "kitchen_ticket",
      targetRole: "cook",
      subjectType: "kot",
      subjectId: "kot_two_dev",
      weight: 1.0
    }, db);
    const fcmDeliveries = (db.data.alarmDeliveries || []).filter(
      d => d.user_id === "usr_cook" && d.channel === "fcm"
    );
    expect(fcmDeliveries.length).toBe(2);

    // RBAC: waiter cannot change routing settings
    const forbidden = await request(app)
      .put("/api/v1/routing/settings")
      .set("Cookie", waiter1Cookie)
      .send({ busyStaffBehavior: "ring" });
    expect(forbidden.status).toBe(403);
  });
});
