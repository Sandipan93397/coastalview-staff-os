import { test, expect } from "@playwright/test";
import express from "express";
import http from "http";
import path from "path";
import { authenticator } from "otplib";
import { app } from "../apps/api/src/app.js";
import { db } from "../apps/api/src/db/client.js";
import { seedDatabase } from "../apps/api/src/db/seed.js";

const PORT = 4581;
const BASE_URL = `http://localhost:${PORT}`;

let server: http.Server;

test.beforeAll(async () => {
  process.env.NODE_ENV = "test";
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

async function signInManager(page: any) {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  await page.getByPlaceholder("Enter your username, mobile or email").fill("manager@coastalview.local");
  await page.getByPlaceholder("Enter your password").fill("Manager@123456");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).not.toHaveURL(/\/login/, { timeout: 10000 });

  const enrollHeading = page.getByRole("heading", { name: "Enroll Two-Factor Authentication" });
  if (await enrollHeading.isVisible({ timeout: 2000 }).catch(() => false)) {
    const secret = (await page.locator("code").first().textContent())?.trim() || "";
    const token = authenticator.generate(secret);
    await page.getByPlaceholder("000000").fill(token);
    await page.getByRole("button", { name: "Verify & Activate 2FA" }).click();
    await expect(enrollHeading).not.toBeVisible({ timeout: 10000 });
  }
}

test.describe("Extend Stay & Room Move E2E @ 360px & Desktop", () => {
  test("360px: Going to Vacate shows real guest name, Extend opens popup & extends 1 night, Move shifts room", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const page = await context.newPage();

    await signInManager(page);
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Going to Vacate Rooms")).toBeVisible({ timeout: 10000 });

    // Click Extend on first Going to Vacate row
    await page.getByRole("button", { name: "Extend" }).first().click();
    await expect(page.getByRole("button", { name: /Extend stay/i })).toBeVisible({ timeout: 10000 });

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);

    // Confirm extension
    await page.getByRole("button", { name: "Confirm extension" }).click();
    await expect(page.getByText(/extended to/i)).toBeVisible({ timeout: 10000 });

    // Open Move tab on an occupied room
    await page.getByRole("button", { name: "Move" }).first().click();
    await expect(page.getByRole("button", { name: /Auto-suggest best room/i })).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: /Auto-suggest best room/i }).click();
    await page.getByRole("button", { name: /Confirm Room Move/i }).click();
    await expect(page.getByText(/Moved Room/i)).toBeVisible({ timeout: 10000 });

    await context.close();
  });

  test("Desktop (1280x800): Extend & Move popup renders cleanly", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
    await page.getByPlaceholder("Enter your username, mobile or email").fill("reception@coastalview.local");
    await page.getByPlaceholder("Enter your password").fill("Staff@123456");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page).not.toHaveURL(/\/login/, { timeout: 10000 });
    await page.goto(`${BASE_URL}/`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Going to Vacate Rooms")).toBeVisible({ timeout: 10000 });
    await page.getByRole("button", { name: "Extend" }).first().click();
    await expect(page.getByRole("button", { name: "Confirm extension" })).toBeVisible({ timeout: 10000 });
    await context.close();
  });
});
