import { test, expect } from "@playwright/test";
import express from "express";
import http from "http";
import path from "path";
import { app } from "../apps/api/src/app.js";
import { db } from "../apps/api/src/db/client.js";
import { seedDatabase } from "../apps/api/src/db/seed.js";
import { setStaffShiftStatus, enqueueAndDispatchJob } from "../apps/api/src/modules/routing/routing.service.js";

const PORT = 4571;
const BASE_URL = `http://localhost:${PORT}`;
const ARTIFACT_DIR = "C:/Users/Suman chatterjee/.gemini/antigravity/brain/c6411440-72bc-4deb-9ea0-a87c0bcd8587";

let server: http.Server;

test.beforeAll(async () => {
  db.reset();
  await seedDatabase(db, { forceSeedUsers: true });

  const serverApp = express();
  serverApp.use(app);
  const distPath = path.resolve(process.cwd(), "apps/web/dist");
  serverApp.use(express.static(distPath));
  serverApp.get("*", (_req, res) => {
    res.sendFile(path.join(distPath, "index.html"));
  });

  await new Promise<void>((resolve) => {
    server = serverApp.listen(PORT, () => resolve());
  });
});

test.afterAll(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test.describe("Ring-Together E2E (360px Phone)", () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test("2 housekeepers, 2 waiters, 2 cooks online: checkout rings both HK, first accept shows Taken-by to other, order & KOT & pickup ring both, and Settings screenshot", async ({
    browser
  }) => {
    test.setTimeout(90000);

    for (const uid of [
      "usr_housekeeping",
      "usr_housekeeping2",
      "usr_waiter",
      "usr_waiter2",
      "usr_cook",
      "usr_cook2",
      "usr_reception",
      "usr_manager"
    ]) {
      await setStaffShiftStatus(uid, true, uid, db);
    }

    // 1. Open 2 housekeepers at 360px
    const ctxHk1 = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const pageHk1 = await ctxHk1.newPage();
    await pageHk1.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "housekeeping", password: "Staff@123456" },
      headers: { "x-device-id": "pw_rt_hk1" }
    });
    await pageHk1.goto(`${BASE_URL}/housekeeping`, { waitUntil: "domcontentloaded" });

    const ctxHk2 = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const pageHk2 = await ctxHk2.newPage();
    await pageHk2.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "housekeeping2", password: "Staff@123456" },
      headers: { "x-device-id": "pw_rt_hk2" }
    });
    await pageHk2.goto(`${BASE_URL}/housekeeping`, { waitUntil: "domcontentloaded" });

    // Reception checks out Room 101 -> rings BOTH housekeepers together
    const ctxRec = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const pageRec = await ctxRec.newPage();
    await pageRec.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "reception", password: "Staff@123456" },
      headers: { "x-device-id": "pw_rt_rec" }
    });
    const folioRes = await pageRec.request.get(`${BASE_URL}/api/v1/checkout/folio/101`);
    const folio = await folioRes.json();
    const settleRes = await pageRec.request.post(`${BASE_URL}/api/v1/checkout/settle`, {
      data: { stayId: folio.stayId, paymentMode: "cash", amountPaise: folio.balanceDuePaise || 0 }
    });
    expect(settleRes.status()).toBe(201);

    await pageHk1.reload({ waitUntil: "domcontentloaded" });
    await pageHk2.reload({ waitUntil: "domcontentloaded" });
    await expect(pageHk1.getByTestId("accept-offer-btn")).toBeVisible({ timeout: 10000 });
    await expect(pageHk2.getByTestId("accept-offer-btn")).toBeVisible({ timeout: 10000 });
    await pageHk1.screenshot({ path: `${ARTIFACT_DIR}/ring_together_offers_360px.png`, fullPage: false });

    // HK2 accepts first -> HK1 loses Accept button and sees "Taken by" grey card
    await pageHk2.getByTestId("accept-offer-btn").click();
    await pageHk1.reload({ waitUntil: "domcontentloaded" });
    await expect(pageHk1.locator("text=Taken by").first()).toBeVisible({ timeout: 10000 });
    await pageHk1.screenshot({ path: `${ARTIFACT_DIR}/ring_together_taken_by_360px.png`, fullPage: false });

    // 2. Two waiters & two cooks online -> guest order rings both waiters, KOT rings both cooks, pickup rings both waiters
    const ctxW1 = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const pageW1 = await ctxW1.newPage();
    await pageW1.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "waiter", password: "Staff@123456" },
      headers: { "x-device-id": "pw_rt_w1" }
    });
    const ctxW2 = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const pageW2 = await ctxW2.newPage();
    await pageW2.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "waiter2", password: "Staff@123456" },
      headers: { "x-device-id": "pw_rt_w2" }
    });

    const waiterJob = await enqueueAndDispatchJob({
      jobType: "guest_order_waiter",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_pw_1",
      weight: 0.3,
      metadata: { roomNumber: "102", title: "Order Room 102" }
    }, db);
    const wOffers = (db.data.jobOffers || []).filter(o => o.job_id === waiterJob.id && o.status === "offered");
    expect(wOffers.length).toBe(2);

    const cookJob = await enqueueAndDispatchJob({
      jobType: "kitchen_ticket",
      targetRole: "cook",
      subjectType: "kot",
      subjectId: "kot_pw_1",
      weight: 1.0,
      metadata: { tableNumber: "1", title: "Ticket KOT-PW-1" }
    }, db);
    const cOffers = (db.data.jobOffers || []).filter(o => o.job_id === cookJob.id && o.status === "offered");
    expect(cOffers.length).toBe(2);

    const pickupJob = await enqueueAndDispatchJob({
      jobType: "ready_for_pickup",
      targetRole: "waiter",
      subjectType: "order",
      subjectId: "ord_pw_pickup",
      weight: 1.0,
      preferredUserId: "usr_waiter",
      metadata: { roomNumber: "102", title: "Pickup Room 102" }
    }, db);
    const pOffers = (db.data.jobOffers || []).filter(o => o.job_id === pickupJob.id && o.status === "offered");
    expect(pOffers.length).toBe(2);

    // 3. Manager Settings screenshot at 360px
    db.updateUser("usr_manager", { totp_enabled: false, require_2fa_setup: false });
    const ctxMgr = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const pageMgr = await ctxMgr.newPage();
    const mgrLogin = await pageMgr.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "manager", password: "Manager@123456" },
      headers: { "x-device-id": "pw_rt_mgr" }
    });
    expect(mgrLogin.status()).toBe(200);
    db.updateUser("usr_manager", { totp_enabled: true });
    await pageMgr.goto(`${BASE_URL}/settings`, { waitUntil: "domcontentloaded" });
    await pageMgr.locator('button:has-text("Routing")').first().click({ timeout: 15000 });
    await expect(pageMgr.locator("text=Alarm Dispatch Rules").first()).toBeVisible({ timeout: 10000 });
    await pageMgr.screenshot({ path: `${ARTIFACT_DIR}/ring_together_settings_360px.png`, fullPage: false });

    await ctxHk1.close();
    await ctxHk2.close();
    await ctxRec.close();
    await ctxW1.close();
    await ctxW2.close();
    await ctxMgr.close();
  });
});
