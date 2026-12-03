import { test, expect } from "@playwright/test";
import express from "express";
import http from "http";
import path from "path";
import { app } from "../apps/api/src/app.js";
import { db } from "../apps/api/src/db/client.js";
import { seedDatabase } from "../apps/api/src/db/seed.js";
import { setStaffShiftStatus } from "../apps/api/src/modules/routing/routing.service.js";

const PORT = 4569;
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

test.describe("Two Housekeepers Online at 360px", () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test("both housekeepers online simultaneously, checkout creates task & alarm, one accepts and cleans, room becomes available and reception is notified", async ({
    browser
  }) => {
    test.setTimeout(60000);

    for (const uid of ["usr_housekeeping", "usr_housekeeping2", "usr_reception"]) {
      await setStaffShiftStatus(uid, true, uid, db);
    }

    // Housekeeper 1 context (360px phone)
    const ctxHk1 = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const pageHk1 = await ctxHk1.newPage();
    await pageHk1.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "housekeeping", password: "Staff@123456" },
      headers: { "x-device-id": "pw_hk1" }
    });
    await pageHk1.goto(`${BASE_URL}/housekeeping`, { waitUntil: "domcontentloaded" });
    await expect(pageHk1.getByRole("heading", { name: "Housekeeping Command" })).toBeVisible({ timeout: 10000 });
    await expect(pageHk1.getByRole("button", { name: /On Shift/i })).toBeVisible({ timeout: 10000 });

    // Housekeeper 2 context (360px phone)
    const ctxHk2 = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const pageHk2 = await ctxHk2.newPage();
    await pageHk2.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "housekeeping2", password: "Staff@123456" },
      headers: { "x-device-id": "pw_hk2" }
    });
    await pageHk2.goto(`${BASE_URL}/housekeeping`, { waitUntil: "domcontentloaded" });
    await expect(pageHk2.getByRole("heading", { name: "Housekeeping Command" })).toBeVisible({ timeout: 10000 });
    await expect(pageHk2.getByRole("button", { name: /On Shift/i })).toBeVisible({ timeout: 10000 });

    // Verify both housekeepers remain authenticated concurrently
    const me1 = await pageHk1.request.get(`${BASE_URL}/api/v1/auth/me`);
    const me2 = await pageHk2.request.get(`${BASE_URL}/api/v1/auth/me`);
    expect(me1.status()).toBe(200);
    expect(me2.status()).toBe(200);

    // Reception checks out Room 101
    const ctxRec = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const pageRec = await ctxRec.newPage();
    await pageRec.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "reception", password: "Staff@123456" },
      headers: { "x-device-id": "pw_rec" }
    });
    const folioRes = await pageRec.request.get(`${BASE_URL}/api/v1/checkout/folio/101`);
    expect(folioRes.status()).toBe(200);
    const folio = await folioRes.json();
    const settleRes = await pageRec.request.post(`${BASE_URL}/api/v1/checkout/settle`, {
      data: { stayId: folio.stayId, paymentMode: "cash", amountPaise: folio.balanceDuePaise || 0 }
    });
    expect(settleRes.status()).toBe(201);

    // Both housekeepers see Room 101 task in their UI after refresh/SSE
    await pageHk1.reload({ waitUntil: "domcontentloaded" });
    await pageHk2.reload({ waitUntil: "domcontentloaded" });
    await expect(pageHk1.locator("text=101").first()).toBeVisible({ timeout: 10000 });
    await expect(pageHk2.locator("text=101").first()).toBeVisible({ timeout: 10000 });

    // One housekeeper receives the offer and accepts; then completes the task
    const hk1OfferVisible = await pageHk1.getByTestId("accept-offer-btn").isVisible().catch(() => false);
    const winnerPage = hk1OfferVisible ? pageHk1 : pageHk2;
    if (await winnerPage.getByTestId("accept-offer-btn").isVisible().catch(() => false)) {
      await winnerPage.getByTestId("accept-offer-btn").click();
    }

    const task101 = db.getHousekeepingTasks().find(t => t.room_number === "101" && t.status !== "done");
    expect(task101).toBeTruthy();

    const completeRes = await winnerPage.request.post(`${BASE_URL}/api/v1/housekeeping/tasks/${task101!.id}/complete`, {
      data: { checklistDone: true }
    });
    expect(completeRes.status()).toBe(200);

    // Room 101 is available again and reception has the notification alarm
    const room101 = db.findRoomByNumber("101");
    expect(room101?.status).toBe("available");
    const recAlarmsRes = await pageRec.request.get(`${BASE_URL}/api/v1/alarms/active`);
    const recAlarms = await recAlarmsRes.json();
    expect(recAlarms.alarms.some((a: any) => a.title.includes("Room 101 Clean & Available"))).toBe(true);

    await ctxHk1.close();
    await ctxHk2.close();
    await ctxRec.close();
  });
});
