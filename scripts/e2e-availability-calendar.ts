import { chromium } from "playwright";
import { spawn, ChildProcess } from "child_process";
import http from "http";
import crypto from "crypto";
import fs from "fs";
import path from "path";

function waitForServer(url: string, timeoutMs = 25000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      http
        .get(url, res => {
          if (res.statusCode && res.statusCode < 500) resolve();
          else retry();
        })
        .on("error", retry);
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) reject(new Error(`Timed out waiting for ${url}`));
      else setTimeout(check, 400);
    };
    check();
  });
}

async function run() {
  console.log("=== Starting Playwright E2E: Availability Calendar & Website Booking Decisions ===");
  fs.mkdirSync(path.resolve("docs/screenshots"), { recursive: true });

  let apiProc: ChildProcess | null = null;
  let webProc: ChildProcess | null = null;

  try {
    try {
      await waitForServer("http://127.0.0.1:4000/health", 1500);
    } catch {
      console.log("Starting API server on 4000...");
      apiProc = spawn("node", ["apps/api/dist/server.js"], {
        stdio: "pipe",
        shell: true,
        env: { ...process.env, PORT: "4000", NODE_ENV: "development" }
      });
      await waitForServer("http://127.0.0.1:4000/health");
    }

    try {
      await waitForServer("http://127.0.0.1:5173", 1500);
    } catch {
      console.log("Starting Vite dev server on 5173...");
      webProc = spawn("cmd", ["/c", "npm --workspace=@coastal-view/web run dev -- --port 5173 --strictPort"], {
        stdio: "pipe",
        shell: true
      });
      await waitForServer("http://127.0.0.1:5173");
    }

    // 1. Send signed website booking for today -> +2 days so it's immediately visible on the default 14d tape chart
    const today = new Date();
    const checkInDate = new Date(today.getTime() + 86400000).toISOString().split("T")[0];
    const checkOutDate = new Date(today.getTime() + 3 * 86400000).toISOString().split("T")[0];
    const guestName = "Priya Chatterjee";

    const payload = {
      externalReference: `E2E-CAL-${Date.now()}`,
      roomTypeId: "rt_deluxe",
      checkInDate,
      checkOutDate,
      guestName,
      guestPhone: "9830055441",
      guestEmail: "priya.chatterjee@gmail.com",
      adults: 2,
      children: 0
    };
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = crypto
      .createHmac("sha256", "sec_coastal_view_hmac_secret_mandarmani_991823")
      .update(`${ts}.${JSON.stringify(payload)}`)
      .digest("hex");

    const intakeRes = await fetch("http://127.0.0.1:4000/api/v1/integrations/website/bookings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Api-Key": "cv_live_sk_mandarmani_website_2026",
        "X-Timestamp": ts,
        "X-Signature": sig
      },
      body: JSON.stringify(payload)
    });
    const intakeJson: any = await intakeRes.json();
    if (intakeRes.status !== 201 || intakeJson.status !== "pending") {
      throw new Error(`Expected 201 pending intake, got ${intakeRes.status}: ${JSON.stringify(intakeJson)}`);
    }
    console.log("1. Signed website booking arrived as PENDING:", intakeJson.bookingReference);

    // 2. Launch browser & login as Manager
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    await page.goto("http://127.0.0.1:5173/login", { waitUntil: "networkidle" });
    await page.fill('input[type="text"]', "manager@coastalview.local");
    await page.fill('input[type="password"]', "Manager@123456");
    await page.click('button[type="submit"]');
    await page.waitForURL("http://127.0.0.1:5173/", { timeout: 10000 });
    console.log("2. Logged in as Manager.");

    // 3. Go to /online-bookings, confirm Priya Chatterjee with a room picker
    await page.goto("http://127.0.0.1:5173/online-bookings", { waitUntil: "networkidle" });
    await page.waitForSelector(`text=${guestName}`, { timeout: 10000 });
    const row = page.locator("tr", { hasText: guestName }).first();
    await row.locator('button[data-action="confirm"]').click();

    await page.waitForSelector("text=Auto-pick Best Room", { timeout: 5000 });
    await page.click("text=Auto-pick Best Room");
    await page.click("text=Confirm & Allocate Room");

    await page.waitForSelector("text=Action Summary & Date Alerts", { timeout: 10000 });
    const summaryText = await page.locator("text=Room").first().textContent();
    console.log("3. Confirmed booking via modal. Summary:", summaryText?.trim());
    await page.click("button:has-text('Done')");

    // 4. Navigate to /calendar & verify 16 rooms + booking bar + desktop screenshot
    await page.goto("http://127.0.0.1:5173/calendar", { waitUntil: "networkidle" });
    await page.waitForSelector('[data-testid="tape-chart-container"]', { timeout: 10000 });
    const roomRowsCount = await page.locator('tr[data-testid^="room-row-"]').count();
    if (roomRowsCount !== 16) {
      throw new Error(`Expected 16 rooms on calendar, found ${roomRowsCount}`);
    }
    await page.waitForSelector(`text=${guestName}`, { timeout: 10000 });
    console.log("4. Calendar shows all 16 rooms and confirmed bar for", guestName);

    await page.screenshot({ path: "docs/screenshots/calendar-desktop.png", fullPage: true });
    console.log("   Saved docs/screenshots/calendar-desktop.png");

    // 5. Try to create a conflicting manual reservation on the same room & dates -> blocked
    // Pick Room 103 (first deluxe room usually picked) or click "Reserve / Block Room" and pick the same room
    await page.click("button:has-text('Reserve / Block Room')");
    await page.waitForSelector("text=Manual Reservation", { timeout: 5000 });
    // Select Room 103 (or whichever room Priya got — let's find which row has Priya)
    const priyaRow = page.locator('tr[data-testid^="room-row-"]', { hasText: guestName }).first();
    const priyaRoomTestId = await priyaRow.getAttribute("data-testid");
    const priyaRoomNum = priyaRoomTestId?.replace("room-row-", "") || "103";

    await page.selectOption('form select', { value: `rm_${priyaRoomNum}` });
    const dateInputs = page.locator('form input[type="date"]');
    await dateInputs.nth(0).fill(checkInDate);
    await dateInputs.nth(1).fill(checkOutDate);
    const textInputs = page.locator('form input[type="text"]');
    await textInputs.nth(0).fill("Conflict Tester");
    await textInputs.nth(1).fill("9830012345");
    await page.click("button:has-text('Create Reservation')");

    await page.waitForSelector("text=/not available|conflict|already booked/i", { timeout: 5000 });
    console.log("5. Conflicting manual reservation blocked cleanly with alert message.");
    await page.click("button:has-text('Cancel')");

    // 6. Phone viewport layout + screenshot
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForSelector('[data-testid="mobile-calendar-feed"]', { timeout: 5000 });
    await page.screenshot({ path: "docs/screenshots/calendar-mobile.png", fullPage: true });
    console.log("6. Saved docs/screenshots/calendar-mobile.png");

    await browser.close();
    console.log("=== ALL PLAYWRIGHT E2E CHECKS PASSED ===");
  } finally {
    if (apiProc) apiProc.kill();
    if (webProc) webProc.kill();
  }
}

run().catch(err => {
  console.error("E2E Failed:", err);
  process.exit(1);
});
