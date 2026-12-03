import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("STEP 1 Read-Only Job Diagnostics (/api/v1/dev/job-diagnostics)", () => {
  let managerCookie: string[];
  let receptionCookie: string[];

  beforeEach(async () => {
    db.reset();
    await seedDatabase(db);
    for (const email of ["manager@coastalview.local", "reception@coastalview.local"]) {
      const u = db.findUserByEmail(email);
      if (u) db.updateUser(u.id, { totp_enabled: false });
    }
    managerCookie = (await request(app).post("/api/v1/auth/login").send({ email: "manager@coastalview.local", password: "Manager@123456" })).headers["set-cookie"];
    receptionCookie = (await request(app).post("/api/v1/auth/login").send({ email: "reception@coastalview.local", password: "Staff@123456" })).headers["set-cookie"];
  });

  it("traces all dirty-room paths on current code and prints proven gaps", async () => {
    // Path A: Checkout settles room 101 -> becomes dirty
    const folio = await request(app).get("/api/v1/checkout/folio/101").set("Cookie", receptionCookie);
    if (folio.status === 200 && folio.body.stayId) {
      await request(app)
        .post("/api/v1/checkout/settle")
        .set("Cookie", receptionCookie)
        .send({ stayId: folio.body.stayId, paymentMode: "cash", amountPaise: folio.body.balanceDuePaise || 0 });
    }
    const diagCheckout = await request(app).get("/api/v1/dev/job-diagnostics?roomNumber=101").set("Cookie", managerCookie);

    // Path B: Manual status change to dirty on room 103
    await request(app)
      .patch("/api/v1/rooms/rm_103/status")
      .set("Cookie", receptionCookie)
      .send({ status: "dirty", reason: "Inspection dirty" });
    const diagManual = await request(app).get("/api/v1/dev/job-diagnostics?roomNumber=103").set("Cookie", managerCookie);

    // Path C: Early checkout on room 102
    const stay102 = db.findActiveStayByRoomNumber("102");
    if (stay102) {
      await request(app)
        .post(`/api/v1/checkout/stay/${stay102.id}/early-checkout`)
        .set("Cookie", receptionCookie)
        .send({ reason: "Leaving early" });
    }
    const diagEarly = await request(app).get("/api/v1/dev/job-diagnostics?roomNumber=102").set("Cookie", managerCookie);

    console.log("DIAGNOSTIC_REPORT:", JSON.stringify({
      pathA_checkout_101: {
        roomStatus: diagCheckout.body.room?.status,
        tasksCount: diagCheckout.body.tasks?.length,
        jobsCount: diagCheckout.body.jobs?.length,
        offersCount: diagCheckout.body.offers?.length,
        alarmsCount: diagCheckout.body.alarms?.length
      },
      pathB_manualDirty_103: {
        roomStatus: diagManual.body.room?.status,
        tasksCount: diagManual.body.tasks?.length,
        jobsCount: diagManual.body.jobs?.length,
        offersCount: diagManual.body.offers?.length,
        alarmsCount: diagManual.body.alarms?.length
      },
      pathC_earlyCheckout_102: {
        roomStatus: diagEarly.body.room?.status,
        tasksCount: diagEarly.body.tasks?.length,
        jobsCount: diagEarly.body.jobs?.length,
        offersCount: diagEarly.body.offers?.length,
        alarmsCount: diagEarly.body.alarms?.length
      },
      routingEligibility: diagCheckout.body.routingEligibility
    }, null, 2));

    expect(diagManual.status).toBe(200);
  });
});
