import { test, expect } from "@playwright/test";
import { authenticator } from "otplib";
import express from "express";
import http from "http";
import path from "path";
import { app } from "../apps/api/src/app.js";
import { db } from "../apps/api/src/db/client.js";
import { seedDatabase } from "../apps/api/src/db/seed.js";
import { ensureInventorySeeded } from "../apps/api/src/modules/inventory/inventory.seed.js";

const PORT = 4579;
const BASE_URL = `http://localhost:${PORT}`;

let server: http.Server;

test.beforeAll(async () => {
  process.env.NODE_ENV = "test";
  db.reset();
  await seedDatabase(db, { forceSeedUsers: true });
  ensureInventorySeeded(db, { seedWorkedExample: true });

  for (const email of ["owner@coastalview.local", "manager@coastalview.local"]) {
    const u = db.findUserByEmail(email);
    if (u) {
      u.totp_enabled = false;
      u.require_2fa_setup = false;
    }
  }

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

test.describe("Inventory E2E @ 360px & Desktop", () => {
  test("360px: receive 2kg chicken, verify 8 plates, place 8 orders -> auto sold-out -> restock 1kg", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const page = await context.newPage();

    // Sign in through the real UI login form
    await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
    await page.getByPlaceholder("Enter your username, mobile or email").fill("manager@coastalview.local");
    await page.getByPlaceholder("Enter your password").fill("Manager@123456");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 10000 });

    // Complete 2FA enrollment if prompted by OnboardingGate
    const enrollHeading = page.getByRole("heading", { name: "Enroll Two-Factor Authentication" });
    if (await enrollHeading.isVisible({ timeout: 2000 }).catch(() => false)) {
      const secret = (await page.locator("code").first().textContent())?.trim() || "";
      const token = authenticator.generate(secret);
      await page.getByPlaceholder("000000").fill(token);
      await page.getByRole("button", { name: "Verify & Activate 2FA" }).click();
      await expect(enrollHeading).not.toBeVisible({ timeout: 10000 });
    }

    // Navigate to Inventory
    await page.goto(`${BASE_URL}/inventory`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Inventory & Recipes")).toBeVisible({ timeout: 10000 });

    // Check zero horizontal overflow at 360px
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);

    // Switch to Receive Stock tab & receive 2 kg Chicken (raw)
    await page.getByRole("button", { name: "Receive Stock" }).click();
    await page.getByRole("button", { name: /Post Receipt/i }).click();
    await expect(page.getByText(/Received 2 kg/i)).toBeVisible();

    // Verify Dishes tab shows 8 plates for Chilly Chicken
    await page.getByRole("button", { name: "Dishes" }).click();
    await expect(page.getByText("8 plates").first()).toBeVisible();

    // Place 8 orders via POS/API
    const menuRes = await page.request.get(`${BASE_URL}/api/v1/orders/menu`);
    const menuData = await menuRes.json();
    const chilliItem = menuData.items.find((i: any) => i.code === "chicken-chilly-manchurian-garlic");
    expect(chilliItem.isSoldOut).toBe(false);
    expect(chilliItem.portionsAvailable).toBe(8);

    for (let i = 0; i < 8; i++) {
      const ordRes = await page.request.post(`${BASE_URL}/api/v1/orders`, {
        data: { targetType: "takeaway", items: [{ menuItemId: chilliItem.id, quantity: 1 }] }
      });
      expect(ordRes.status()).toBe(201);
    }

    // Refresh Inventory UI -> Out of stock card = 1, Guest menu shows Back soon
    await page.reload();
    await expect(page.getByText("Out of Stock")).toBeVisible();
    const guestMenuRes = await page.request.get(`${BASE_URL}/api/v1/guest/menu`);
    const guestChilli = (await guestMenuRes.json()).items.find((i: any) => i.id === chilliItem.id);
    expect(guestChilli.isSoldOut).toBe(true);
    expect(guestChilli.guestAvailabilityBadge).toBe("Back soon");

    // Restock 1 kg -> 4 plates available again
    await page.getByRole("button", { name: "Receive Stock" }).click();
    await page.locator('input[type="number"]').first().fill("1");
    await page.getByRole("button", { name: /Post Receipt/i }).click();
    await expect(page.getByText(/Received 1 kg/i)).toBeVisible();

    const menuAfter = await (await page.request.get(`${BASE_URL}/api/v1/orders/menu`)).json();
    const chilliAfter = menuAfter.items.find((i: any) => i.id === chilliItem.id);
    expect(chilliAfter.isSoldOut).toBe(false);
    expect(chilliAfter.portionsAvailable).toBe(4);

    await context.close();
  });

  test("Desktop (1280x800): Dashboard Inventory tile opens /inventory cleanly", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
    await page.getByPlaceholder("Enter your username, mobile or email").fill("owner@coastalview.local");
    await page.getByPlaceholder("Enter your password").fill("Owner@123456");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 10000 });

    // Complete 2FA enrollment if prompted by OnboardingGate
    const enrollHeading = page.getByRole("heading", { name: "Enroll Two-Factor Authentication" });
    if (await enrollHeading.isVisible({ timeout: 2000 }).catch(() => false)) {
      const secret = (await page.locator("code").first().textContent())?.trim() || "";
      const token = authenticator.generate(secret);
      await page.getByPlaceholder("000000").fill(token);
      await page.getByRole("button", { name: "Verify & Activate 2FA" }).click();
      await expect(enrollHeading).not.toBeVisible({ timeout: 10000 });
    }
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    const invTile = page.getByRole("button", { name: /Inventory/i });
    await expect(invTile).toBeVisible({ timeout: 10000 });
    await invTile.click();
    await expect(page).toHaveURL(/\/inventory/);
    await expect(page.getByText("Inventory & Recipes")).toBeVisible();
    await context.close();
  });
});
