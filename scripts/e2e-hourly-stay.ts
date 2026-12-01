import { chromium } from "playwright";
import * as fs from "fs";
import * as path from "path";

async function runHourlyStayE2E() {
  const outDir = path.resolve("docs/screenshots");
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch({ channel: "chrome", headless: true });

  try {
    // 1. Desktop (1440x900) — Owner logs in, configures Settings > Hourly Stay, screenshots Settings
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await desktopCtx.newPage();

    await page.goto("http://127.0.0.1:5173/login", { waitUntil: "networkidle" });
    await page.locator('input[placeholder*="username"]').fill("owner@coastalview.local");
    await page.locator('input[type="password"]').fill("Owner@123456");
    await page.locator('button[type="submit"]').click();
    await page.waitForTimeout(1500);

    // Navigate to Settings -> Hourly Stay
    await page.goto("http://127.0.0.1:5173/settings", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: /Hourly Stay/i }).click();
    await page.waitForSelector('[data-testid="hourly-stay-settings-panel"]', { timeout: 10000 });

    const checkbox = page.locator('[data-testid="hourly-stay-settings-panel"] input[type="checkbox"]').first();
    if (!(await checkbox.isChecked())) {
      await checkbox.check();
    }
    await page.getByRole("button", { name: /Save Hourly Settings/i }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(outDir, "hourly-settings.png"), fullPage: true });

    // 2. Desktop — Hourly Check-In Form
    await page.goto("http://127.0.0.1:5173/hourly-checkin", { waitUntil: "networkidle" });
    await page.waitForSelector('[data-testid="hourly-checkin-controls"]', { timeout: 10000 });
    await page.locator('[data-testid="hourly-manual-price-input"]').fill("850");
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(outDir, "hourly-checkin-desktop.png"), fullPage: false });

    // 3. Phone (390x844) — Hourly Check-In Form
    const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const phonePage = await phoneCtx.newPage();
    await phonePage.goto("http://127.0.0.1:5173/login", { waitUntil: "networkidle" });
    await phonePage.locator('input[placeholder*="username"]').fill("reception@coastalview.local");
    await phonePage.locator('input[type="password"]').fill("Staff@123456");
    await phonePage.locator('button[type="submit"]').click();
    await phonePage.waitForTimeout(1500);

    await phonePage.goto("http://127.0.0.1:5173/hourly-checkin", { waitUntil: "networkidle" });
    await phonePage.waitForSelector('[data-testid="hourly-checkin-controls"]', { timeout: 10000 });
    await phonePage.waitForTimeout(400);
    await phonePage.screenshot({ path: path.join(outDir, "hourly-checkin-phone.png"), fullPage: false });

    // 4. End-to-End API flow via authenticated desktop page context: check-in 3h -> extend 1h -> settle -> render sample A4 invoice
    const roomsRes = await page.evaluate(async () => {
      const r = await fetch("/api/v1/rooms");
      return r.json();
    });
    const availRoom = (roomsRes.rooms || []).find((r: any) => r.status === "available");
    if (!availRoom) throw new Error("No available room for E2E hourly check-in");

    const now = new Date();
    const startAt = now.toISOString();
    const endAt = new Date(now.getTime() + 3 * 3600 * 1000).toISOString();
    const todayIst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);

    const checkinRes = await page.evaluate(async (payload) => {
      const r = await fetch("/api/v1/checkin/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      return { status: r.status, body: await r.json() };
    }, {
      stayType: "hourly",
      advancePaidPaise: 50000,
      paymentMode: "UPI",
      allocations: [{
        roomId: availRoom.id,
        roomNumber: availRoom.roomNumber || availRoom.room_number,
        stayType: "hourly",
        hoursBooked: 3,
        expectedCheckInAt: startAt,
        expectedCheckOutAt: endAt,
        manualAmountPaise: 85000,
        rentPerNightPaise: 85000,
        discount: 0,
        discountType: "₹",
        gstInclusive: false,
        gstPercent: 5,
        checkInDate: todayIst,
        checkOutDate: todayIst,
        bedChargePaise: 0,
        bedChargeMode: "fixed",
        otherChargePaise: 0,
        otherChargeMode: "fixed",
        guests: [{ name: "E2E Hourly Guest", mobile: "9876501234", dob: "15/08/1990", role: "Lead", nationality: "Indian", idType: "Aadhaar" }]
      }]
    });
    if (checkinRes.status !== 201) throw new Error("Check-in failed: " + JSON.stringify(checkinRes.body));
    const stayId = checkinRes.body.stayIds[0];

    // Extend by 1 hour
    const extRes = await page.evaluate(async ({ stayId }) => {
      const r = await fetch(`/api/v1/checkout/stay/${stayId}/extend-hourly`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ extraHours: 1, pricePaise: 30000, reason: "E2E extend 1h" })
      });
      return { status: r.status, body: await r.json() };
    }, { stayId });
    if (extRes.status !== 200) throw new Error("Extend failed: " + JSON.stringify(extRes.body));

    // Settle & get invoice
    const settleRes = await page.evaluate(async ({ stayId }) => {
      const r = await fetch("/api/v1/checkout/settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stayId, paymentMode: "upi" })
      });
      return { status: r.status, body: await r.json() };
    }, { stayId });
    if (settleRes.status !== 201) throw new Error("Settle failed: " + JSON.stringify(settleRes.body));

    const invoiceId = settleRes.body.invoice.id;
    const printHtml = await page.evaluate(async ({ invoiceId }) => {
      const r = await fetch(`/api/v1/printing/invoice/${invoiceId}/html?format=a4`);
      return r.text();
    }, { invoiceId });

    await page.setContent(printHtml, { waitUntil: "networkidle" });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(outDir, "hourly-invoice-sample.png"), fullPage: true });

    console.log("E2E Hourly Stay Playwright verification PASSED! Screenshots saved to docs/screenshots/");
  } finally {
    await browser.close();
  }
}

runHourlyStayE2E().catch(err => {
  console.error(err);
  process.exit(1);
});
