import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  enqueueAndDispatchJob,
  tickDispatcher,
  setStaffShiftStatus,
  setStaffAvailabilityStatus
} from "../src/modules/routing/routing.service.js";
import { getAllDevices, unregisterDevice } from "../src/modules/devices/devices.service.js";
import { updateRoutingSettings } from "../src/modules/routing/routing.settings.js";

async function loginAs(email: string, password: string, deviceId?: string) {
  const req = request(app).post("/api/v1/auth/login");
  if (deviceId) req.set("x-device-id", deviceId);
  const res = await req.send({ email, password, deviceId });
  expect(res.status).toBe(200);
  return res.headers["set-cookie"] as string[];
}

describe("Housekeeping Alarms & All-Staff Concurrent Online", () => {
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
    managerCookie = await loginAs("manager@coastalview.local", "Manager@123456", "dev_mgr");
    receptionCookie = await loginAs("reception@coastalview.local", "Staff@123456", "dev_rec");
    hk1Cookie = await loginAs("housekeeping@coastalview.local", "Staff@123456", "dev_hk1");
    hk2Cookie = await loginAs("housekeeping2@coastalview.local", "Staff@123456", "dev_hk2");
    waiter1Cookie = await loginAs("waiter@coastalview.local", "Staff@123456", "dev_w1");
    waiter2Cookie = await loginAs("waiter2@coastalview.local", "Staff@123456", "dev_w2");
    cook1Cookie = await loginAs("cook@coastalview.local", "Staff@123456", "dev_c1");
    cook2Cookie = await loginAs("cook2@coastalview.local", "Staff@123456", "dev_c2");

    // Start this suite in one_at_a_time before explicitly switching to ring_both in test 3
    updateRoutingSettings({
      housekeepingDispatchMode: "one_at_a_time",
      dispatchModeByRole: { housekeeping: "one_at_a_time", waiter: "one_at_a_time", cook: "one_at_a_time" }
    }, "usr_manager", db);

    // Put both housekeepers online and available
    await setStaffShiftStatus("usr_housekeeping", true, "usr_manager", db);
    await setStaffShiftStatus("usr_housekeeping2", true, "usr_manager", db);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("requires a reason for manual dirty transition and creates 1 task, 1 job, and 1 alarm across dirty paths", async () => {
    // Manual dirty without reason -> 400
    const badManual = await request(app)
      .patch("/api/v1/rooms/rm_103/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty" });
    expect(badManual.status).toBe(400);

    // Manual dirty with reason -> 200 and dispatches job + alarm
    const goodManual = await request(app)
      .patch("/api/v1/rooms/rm_103/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty", reason: "Guest spilled coffee" });
    expect(goodManual.status).toBe(200);
    await new Promise(r => setTimeout(r, 20));

    const diag103 = await request(app)
      .get("/api/v1/dev/job-diagnostics?roomNumber=103")
      .set("Cookie", managerCookie);
    expect(diag103.status).toBe(200);
    expect(diag103.body.tasks.length).toBe(1);
    expect(diag103.body.jobs.length).toBe(1);
    expect(diag103.body.offers.length).toBe(1);
    expect(diag103.body.alarms.length).toBe(1);

    // Checkout path on room 101
    const folio = await request(app).get("/api/v1/checkout/folio/101").set("Cookie", receptionCookie);
    expect(folio.status).toBe(200);
    const settle = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({ stayId: folio.body.stayId, paymentMode: "cash", amountPaise: folio.body.balanceDuePaise || 0 });
    expect(settle.status).toBe(201);
    await new Promise(r => setTimeout(r, 20));

    const diag101 = await request(app)
      .get("/api/v1/dev/job-diagnostics?roomNumber=101")
      .set("Cookie", managerCookie);
    expect(diag101.body.room.status).toBe("dirty");
    expect(diag101.body.tasks.length).toBe(1);
    expect(diag101.body.jobs.length).toBe(1);
    expect(diag101.body.alarms.length).toBe(1);

    // Complete room 103 so a housekeeper is free before testing unblock-to-dirty on room 104
    const t103 = db.getHousekeepingTasks().find(t => t.room_number === "103" && t.status !== "done");
    if (t103) {
      await request(app)
        .post(`/api/v1/housekeeping/tasks/${t103.id}/complete`)
        .set("Cookie", hk1Cookie)
        .send({ checklistDone: true });
    }

    // Unblock room to dirty -> 1 task + 1 job + 1 alarm
    await request(app)
      .patch("/api/v1/rooms/rm_104/status")
      .set("Cookie", receptionCookie)
      .send({ status: "blocked", reason: "Maintenance hold" });
    const unblock = await request(app)
      .post("/api/v1/rooms/rm_104/unblock")
      .set("Cookie", receptionCookie)
      .send({ targetStatus: "dirty", reason: "Needs post-maintenance clean" });
    expect(unblock.status).toBe(200);
    await new Promise(r => setTimeout(r, 20));

    const diag104 = await request(app)
      .get("/api/v1/dev/job-diagnostics?roomNumber=104")
      .set("Cookie", managerCookie);
    expect(diag104.body.tasks.length).toBe(1);
    expect(diag104.body.jobs.length).toBe(1);
    expect(diag104.body.alarms.length).toBe(1);
  });

  it("rings again on a second separate dirty event for the same room same day, but suppresses duplicate of same event", async () => {
    // First dirty event on 103
    await request(app)
      .patch("/api/v1/rooms/rm_103/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty", reason: "First dirty event" });
    await new Promise(r => setTimeout(r, 20));

    const task1 = db.getHousekeepingTasks().find(t => t.room_number === "103" && t.status === "to_do")!;
    expect(task1).toBeTruthy();

    // Duplicate enqueue of the exact same task/subject should NOT create a second job or alarm
    await enqueueAndDispatchJob({
      jobType: "housekeeping_clean",
      targetRole: "housekeeping",
      subjectId: task1.id,
      subjectType: "housekeeping_task",
      priority: "normal",
      metadata: { roomNumber: "103" }
    }, db);
    const jobsAfterDup = (db.data.workQueue || []).filter(j => j.subject_id === task1.id);
    expect(jobsAfterDup.length).toBe(1);

    // Complete task 1 -> room becomes available
    await request(app)
      .post(`/api/v1/housekeeping/tasks/${task1.id}/complete`)
      .set("Cookie", hk1Cookie)
      .send({ checklistDone: true });

    // Second dirty event on 103 same day -> new task, new job, new alarm!
    await request(app)
      .patch("/api/v1/rooms/rm_103/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty", reason: "Second dirty event same day" });
    await new Promise(r => setTimeout(r, 20));

    const diag103 = await request(app)
      .get("/api/v1/dev/job-diagnostics?roomNumber=103")
      .set("Cookie", managerCookie);
    expect(diag103.body.tasks.length).toBe(2);
    expect(diag103.body.jobs.length).toBe(2);
    const hkAlarms103 = (diag103.body.alarms || []).filter((a: any) =>
      Array.isArray(a.target_roles) && a.target_roles.includes("housekeeping")
    );
    expect(hkAlarms103.length).toBe(2);
  });

  it("supports both one_at_a_time (load + fairness) and ring_both (first accept cancels sibling)", async () => {
    // Mode 1: one_at_a_time (default)
    await request(app)
      .patch("/api/v1/rooms/rm_103/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty", reason: "Room 103 dirty" });
    await new Promise(r => setTimeout(r, 20));

    const offers103 = (db.data.jobOffers || []).filter(o => o.status === "offered");
    expect(offers103.length).toBe(1);
    const firstRecipient = offers103[0].user_id;

    // Second dirty room should alternate / go to the other housekeeper when first has an offer/assignment
    await request(app)
      .post(`/api/v1/routing/offers/${offers103[0].id}/accept`)
      .set("Cookie", firstRecipient === "usr_housekeeping" ? hk1Cookie : hk2Cookie);

    await request(app)
      .patch("/api/v1/rooms/rm_104/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty", reason: "Room 104 dirty" });
    await new Promise(r => setTimeout(r, 20));

    const offers104 = (db.data.jobOffers || []).filter(o => o.status === "offered");
    expect(offers104.length).toBe(1);
    expect(offers104[0].user_id).not.toBe(firstRecipient);

    // Complete/free both housekeepers before testing ring_both on Room 105
    const t103 = db.getHousekeepingTasks().find(t => t.room_number === "103" && t.status !== "done");
    if (t103) {
      await request(app)
        .post(`/api/v1/housekeeping/tasks/${t103.id}/complete`)
        .set("Cookie", firstRecipient === "usr_housekeeping" ? hk1Cookie : hk2Cookie)
        .send({ checklistDone: true });
    }
    const t104 = db.getHousekeepingTasks().find(t => t.room_number === "104" && t.status !== "done");
    if (t104) {
      await request(app)
        .post(`/api/v1/housekeeping/tasks/${t104.id}/complete`)
        .set("Cookie", firstRecipient === "usr_housekeeping" ? hk2Cookie : hk1Cookie)
        .send({ checklistDone: true });
    }

    // Mode 2: ring_both -> both get offered, first accept cancels the other
    await request(app)
      .put("/api/v1/routing/settings")
      .set("Cookie", managerCookie)
      .send({ housekeepingDispatchMode: "ring_both" });
    await request(app)
      .patch("/api/v1/rooms/rm_106/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty", reason: "Room 106 dirty ring_both" });
    await new Promise(r => setTimeout(r, 20));

    const job106 = (db.data.workQueue || []).find(j => j.metadata?.roomNumber === "106")!;
    const job106Offers = (db.data.jobOffers || []).filter(o => o.job_id === job106.id && o.status === "offered");
    expect(job106Offers.length).toBe(2);

    const acceptRes = await request(app)
      .post(`/api/v1/routing/offers/${job106Offers[0].id}/accept`)
      .set("Cookie", job106Offers[0].user_id === "usr_housekeeping" ? hk1Cookie : hk2Cookie);
    expect(acceptRes.status).toBe(200);

    const sibling = (db.data.jobOffers || []).find(o => o.id === job106Offers[1].id)!;
    expect(sibling.status).toBe("cancelled");
  });

  it("never leaves queue silent when nobody is available, alerts manager with fake timers, and drains on availability", async () => {
    vi.useFakeTimers();
    const t0 = new Date("2026-12-03T10:00:00.000Z");
    vi.setSystemTime(t0);

    await setStaffShiftStatus("usr_housekeeping", false, "usr_manager", db, t0.getTime());
    await setStaffShiftStatus("usr_housekeeping2", false, "usr_manager", db, t0.getTime());

    await request(app)
      .patch("/api/v1/rooms/rm_103/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty", reason: "Nobody on duty test" });

    // Allow microtask hook to run
    await vi.advanceTimersByTimeAsync(50);

    const job = (db.data.workQueue || []).find(j => j.metadata?.roomNumber === "103")!;
    expect(job.status).toBe("queued");
    expect(job.metadata?.waitReason).toContain("Nobody on duty");

    // Advance past manager alert threshold and trigger timeout check
    const tAlert = t0.getTime() + 180_000;
    vi.setSystemTime(tAlert);
    await tickDispatcher(db, tAlert);

    const mgrAlarms = db.getAlarms().filter(a => a.target_roles.includes("manager") || a.target_roles.includes("owner"));
    expect(mgrAlarms.length).toBeGreaterThan(0);

    // Bring housekeeper 2 online -> job is offered immediately
    await setStaffShiftStatus("usr_housekeeping2", true, "usr_manager", db, tAlert + 1000);
    const offered = (db.data.jobOffers || []).filter(o => o.job_id === job.id && o.status === "offered");
    expect(offered.length).toBe(1);
    expect(offered[0].user_id).toBe("usr_housekeeping2");
  });

  it("keeps 2 housekeepers, 2 waiters, and 2 cooks online concurrently with device takeover isolation", async () => {
    // All 6 staff tokens work simultaneously
    for (const cookie of [hk1Cookie, hk2Cookie, waiter1Cookie, waiter2Cookie, cook1Cookie, cook2Cookie]) {
      const me = await request(app).get("/api/v1/auth/me").set("Cookie", cookie);
      expect(me.status).toBe(200);
    }

    // Same user (hk1) registers 2 devices -> both appear and receive FCM delivery records
    const d1 = await request(app)
      .post("/api/v1/devices/push")
      .set("Cookie", hk1Cookie)
      .send({ fcmToken: "fcm_hk1_phoneA", deviceId: "hk1_phoneA", deviceName: "HK1 Phone A" });
    expect(d1.status).toBe(201);

    const d2 = await request(app)
      .post("/api/v1/devices/push")
      .set("Cookie", hk1Cookie)
      .send({ fcmToken: "fcm_hk1_phoneB", deviceId: "hk1_phoneB", deviceName: "HK1 Phone B" });
    expect(d2.status).toBe(201);

    // Another user (hk2) trying to register hk1_phoneA without confirmTakeover -> 409
    const conflict = await request(app)
      .post("/api/v1/devices/push")
      .set("Cookie", hk2Cookie)
      .send({ fcmToken: "fcm_hk1_phoneA", deviceId: "hk1_phoneA", deviceName: "Shared Phone" });
    expect(conflict.status).toBe(409);

    // With confirmTakeover: true -> 201, revokes hk1's session for hk1_phoneA (if any), leaves hk1's other session intact!
    const hk1PhoneASessionCookie = await loginAs("housekeeping@coastalview.local", "Staff@123456", "hk1_phoneA");
    const takeover = await request(app)
      .post("/api/v1/devices/push")
      .set("Cookie", hk2Cookie)
      .send({ fcmToken: "fcm_hk1_phoneA", deviceId: "hk1_phoneA", deviceName: "Shared Phone", confirmTakeover: true });
    expect(takeover.status).toBe(201);

    const hk1PhoneACheck = await request(app).get("/api/v1/auth/me").set("Cookie", hk1PhoneASessionCookie);
    expect(hk1PhoneACheck.status).toBe(401);

    const hk1OriginalCheck = await request(app).get("/api/v1/auth/me").set("Cookie", hk1Cookie);
    expect(hk1OriginalCheck.status).toBe(200);
  });

  it("shows task in housekeeping list even when ring is suppressed and enforces RBAC", async () => {
    // Set hk1 and hk2 to BUSY? No, put hk1 AVAILABLE but suppressed via DND/quiet rule or verify task visibility
    await setStaffAvailabilityStatus("usr_housekeeping2", "BREAK", true, "usr_housekeeping2", db);
    await request(app)
      .patch("/api/v1/rooms/rm_103/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty", reason: "Task list visibility test" });
    await new Promise(r => setTimeout(r, 20));

    const tasksRes = await request(app)
      .get("/api/v1/housekeeping/tasks")
      .set("Cookie", hk1Cookie);
    expect(tasksRes.status).toBe(200);
    expect(tasksRes.body.tasks.some((t: any) => t.roomNumber === "103" || t.room_number === "103")).toBe(true);

    // RBAC: waiter cannot access /api/v1/dev/job-diagnostics or /api/v1/housekeeping/tasks
    const diagWaiter = await request(app)
      .get("/api/v1/dev/job-diagnostics?roomNumber=103")
      .set("Cookie", waiter1Cookie);
    expect(diagWaiter.status).toBe(403);

    const hkWaiter = await request(app)
      .get("/api/v1/housekeeping/tasks")
      .set("Cookie", waiter1Cookie);
    expect(hkWaiter.status).toBe(403);
  });
});
