import { test, expect } from "@playwright/test";
import express from "express";
import http from "http";
import path from "path";
import { app } from "../apps/api/src/app.js";
import { db } from "../apps/api/src/db/client.js";
import { seedDatabase } from "../apps/api/src/db/seed.js";
import { setStaffShiftStatus, setStaffAvailabilityStatus, enqueueAndDispatchJob } from "../apps/api/src/modules/routing/routing.service.js";

const PORT = 4568;
const BASE_URL = `http://localhost:${PORT}`;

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

test.describe("Smart Job Routing E2E (Phone 390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Full flow: 2 waiters, 2 cooks, 2 housekeepers — order confirmed, waiter A busy, waiter B offered, cook assigned, ready, pickup routed, delivered, then checkout cleaning routed to free housekeeper", async ({
    browser
  }) => {
    test.setTimeout(60000);
    // Put 2 waiters, 2 cooks, 2 housekeepers, 1 manager on duty
    for (const uid of ["usr_waiter", "usr_waiter2", "usr_cook", "usr_cook2", "usr_housekeeping", "usr_housekeeping2", "usr_manager"]) {
      await setStaffShiftStatus(uid, true, uid, db);
    }

    // Waiter A goes BUSY on UI
    const ctxWaiterA = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pageWaiterA = await ctxWaiterA.newPage();
    await pageWaiterA.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "waiter", password: "Staff@123456" }
    });
    await pageWaiterA.goto(`${BASE_URL}/pos`, { waitUntil: "domcontentloaded" });
    await expect(pageWaiterA.getByTestId("staff-status-bar")).toBeVisible();
    await pageWaiterA.getByTestId("status-busy-btn").click();
    await expect(pageWaiterA.getByTestId("status-busy-btn")).toHaveClass(/bg-amber-100/);

    // Waiter B context
    const ctxWaiterB = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pageWaiterB = await ctxWaiterB.newPage();
    await pageWaiterB.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "waiter2", password: "Staff@123456" }
    });
    await pageWaiterB.goto(`${BASE_URL}/pos`, { waitUntil: "domcontentloaded" });
    await expect(pageWaiterB.getByTestId("staff-status-bar")).toBeVisible();

    // Manager context creates & confirms a guest order
    const ctxMgr = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pageMgr = await ctxMgr.newPage();
    await pageMgr.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "manager", password: "Manager@123456" }
    });

    // Place guest order directly into DB & confirm via API
    const menuItem = db.getMenuItems()[0];
    const stay = db.data.stays.find(s => s.status === "active" || s.status === "checked_in") || db.data.stays[0];
    const room = (stay ? db.findRoomById(stay.room_id) : null) || db.getRooms()[0];
    const activeStay = stay || ({
      id: "stay_e2e_1",
      room_id: room.id,
      status: "active",
      check_in_date: "2026-11-30",
      check_out_date: "2026-12-01"
    } as any);
    const { order } = db.createGuestPortalOrder({
      session: {
        id: "gsess_e2e_1",
        room_number_entered: room.room_number,
        entered_name: "Test Guest",
        entered_mobile: "9999999999",
        verification_status: "verified",
        stay_id: activeStay.id
      } as any,
      items: [{ menuItemId: menuItem.id, quantity: 1 }],
      paymentChoice: "room_bill",
      type: "food_and_drinks",
      activeStay,
      room
    });

    const confirmRes = await pageMgr.request.post(`${BASE_URL}/api/v1/orders/${order.id}/confirm`);
    expect(confirmRes.ok()).toBe(true);

    // Waiter B sees the offer and accepts it
    await expect(pageWaiterB.getByTestId("accept-offer-btn")).toBeVisible({ timeout: 8000 });
    await pageWaiterB.getByTestId("accept-offer-btn").click({ force: true });

    // Waiter B accepts order to create KOT
    const acceptOrderRes = await pageWaiterB.request.post(`${BASE_URL}/api/v1/orders/${order.id}/waiter-accept`);
    expect(acceptOrderRes.ok()).toBe(true);
    const { kot } = await acceptOrderRes.json();

    // Cook 1 accepts KOT on KDS
    const ctxCook = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pageCook = await ctxCook.newPage();
    await pageCook.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "cook", password: "Staff@123456" }
    });
    await pageCook.goto(`${BASE_URL}/kitchen-kds`, { waitUntil: "domcontentloaded" });
    await expect(pageCook.getByTestId("staff-status-bar")).toBeVisible();

    const cookAcceptRes = await pageCook.request.post(`${BASE_URL}/api/v1/kitchen/kots/${kot.id}/accept`);
    expect(cookAcceptRes.ok()).toBe(true);

    // Cook marks KOT ready -> routes pickup to Waiter B
    const cookReadyRes = await pageCook.request.post(`${BASE_URL}/api/v1/kitchen/kots/${kot.id}/ready`);
    expect(cookReadyRes.ok()).toBe(true);

    // Waiter B receives pickup offer, picks up & delivers
    await expect(pageWaiterB.getByTestId("accept-offer-btn")).toBeVisible({ timeout: 8000 });
    await pageWaiterB.getByTestId("accept-offer-btn").click({ force: true });

    const pickupRes = await pageWaiterB.request.post(`${BASE_URL}/api/v1/orders/${order.id}/waiter-pickup`);
    expect(pickupRes.ok()).toBe(true);
    const deliverRes = await pageWaiterB.request.post(`${BASE_URL}/api/v1/orders/${order.id}/delivered`);
    expect(deliverRes.ok()).toBe(true);

    // Housekeeping: HK1 is Busy, so checkout cleaning routes to HK2
    await setStaffAvailabilityStatus("usr_housekeeping", "BUSY", true, "usr_housekeeping", db);

    const ctxHk2 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pageHk2 = await ctxHk2.newPage();
    await pageHk2.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "housekeeping2", password: "Staff@123456" }
    });
    await pageHk2.goto(`${BASE_URL}/housekeeping`, { waitUntil: "domcontentloaded" });
    await expect(pageHk2.getByTestId("staff-status-bar")).toBeVisible();

    const hkTask = db.createHousekeepingTask({
      room_number: room.room_number,
      type: "checkout_clean" as any,
      priority: "priority",
      source: "checkout"
    });
    await enqueueAndDispatchJob({
      jobType: "housekeeping_clean",
      targetRole: "housekeeping",
      subjectType: "housekeeping_task",
      subjectId: hkTask.id,
      weight: 1.0,
      priority: "priority",
      metadata: { title: `Checkout Clean Room ${room.room_number}`, roomNumber: room.room_number }
    }, db);

    await expect(pageHk2.getByTestId("accept-offer-btn")).toBeVisible({ timeout: 8000 });
    await pageHk2.getByTestId("accept-offer-btn").click({ force: true });

    // Manager opens Team Board on mobile
    await pageMgr.goto(`${BASE_URL}/team`, { waitUntil: "domcontentloaded" });
    await expect(pageMgr.getByText("Team Live Board")).toBeVisible();

    await ctxWaiterA.close();
    await ctxWaiterB.close();
    await ctxMgr.close();
    await ctxCook.close();
    await ctxHk2.close();
  });
});
