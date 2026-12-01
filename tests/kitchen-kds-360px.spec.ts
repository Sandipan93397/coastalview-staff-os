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

  await new Promise<void>(resolve => {
    server = serverApp.listen(PORT, () => resolve());
  });
});

test.afterAll(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test.describe("Cook Kitchen Display @ 360px", () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test("Ticket appears with all items, Accept works, status card Load equals board, dark screen & zero horizontal overflow", async ({
    browser
  }) => {
    test.setTimeout(60000);
    await setStaffShiftStatus("usr_waiter", true, "usr_waiter", db);
    await setStaffShiftStatus("usr_cook", true, "usr_cook", db);
    await setStaffShiftStatus("usr_cook2", false, "usr_cook2", db);

    // Waiter places an order via API
    const waiterCtx = await browser.newContext();
    const waiterPage = await waiterCtx.newPage();
    const wLogin = await waiterPage.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { identifier: "waiter@coastalview.local", password: "Staff@123456" }
    });
    expect(wLogin.status()).toBe(200);

    const menuItem = db.getMenuItems(false, false)[0];
    const orderResp = await waiterPage.request.post(`${BASE_URL}/api/v1/orders`, {
      data: {
        targetType: "room",
        roomNumber: "101",
        paymentMethod: "room_bill",
        items: [{ menuItemId: menuItem.id, quantity: 2, modifiers: ["Extra spicy"], notes: "Serve hot" }]
      }
    });
    expect(orderResp.status()).toBe(201);
    const orderJson = await orderResp.json();
    const kotId = orderJson.kot.id;
    await waiterCtx.close();

    // Open Cook KDS at 360px
    const cookCtx = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const cookPage = await cookCtx.newPage();
    const cLogin = await cookPage.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { identifier: "cook@coastalview.local", password: "Staff@123456", portal: "kitchen" }
    });
    expect(cLogin.status()).toBe(200);
    const cLoginJson = await cLogin.json();

    await cookPage.goto(`${BASE_URL}/kitchen`, { waitUntil: "domcontentloaded" });
    await cookPage.evaluate(u => localStorage.setItem("coastal_user", JSON.stringify(u)), cLoginJson.user);
    await cookPage.goto(`${BASE_URL}/kitchen-kds`, { waitUntil: "networkidle" });

    // Assert ticket appears in Incoming For You with all items and modifiers
    const incomingCard = cookPage.getByTestId(`incoming-ticket-${kotId}`);
    await expect(incomingCard).toBeVisible({ timeout: 10000 });
    await expect(incomingCard).toContainText(menuItem.name);
    await expect(incomingCard).toContainText("2x");
    await expect(incomingCard).toContainText("Extra spicy");

    // Assert dark status card (not white!) and Load 0 of 4 before accepting
    const statusBar = cookPage.getByTestId("staff-status-bar");
    const statusBg = await statusBar.evaluate(el => getComputedStyle(el).backgroundColor);
    expect(statusBg).not.toBe("rgb(255, 255, 255)");
    await expect(cookPage.getByTestId("status-load-btn")).toContainText("Load 0 of 4");

    // Assert zero horizontal overflow at 360px
    const overflowBefore = await cookPage.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth
    }));
    expect(overflowBefore.scrollWidth).toBeLessThanOrEqual(overflowBefore.innerWidth);

    // Tap ACCEPT & START (48px+ touch target)
    const acceptBtn = cookPage.getByTestId(`accept-ticket-${kotId}`);
    const box = await acceptBtn.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(48);
    await acceptBtn.click();

    // Ticket moves to PREPARING and Load becomes "Load 1 of 4"
    await expect(cookPage.getByTestId(`preparing-ticket-${kotId}`)).toBeVisible({ timeout: 10000 });
    await expect(cookPage.getByTestId("status-load-btn")).toContainText("Load 1 of 4");

    const overflowAfter = await cookPage.evaluate(() => ({
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth
    }));
    expect(overflowAfter.scrollWidth).toBeLessThanOrEqual(overflowAfter.innerWidth);

    await cookCtx.close();
  });
});
