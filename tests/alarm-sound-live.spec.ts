import { test, expect } from "@playwright/test";
import express from "express";
import http from "http";
import path from "path";
import { app } from "../apps/api/src/app.js";
import { db } from "../apps/api/src/db/client.js";
import { seedDatabase } from "../apps/api/src/db/seed.js";
import { setStaffShiftStatus } from "../apps/api/src/modules/routing/routing.service.js";

const PORT = 4572;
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

test.describe("Real-Time SSE Alarm & Sound Verification", () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test("both housekeepers receive full-screen alarm + Accept/Reject + audio ring in real time without reload", async ({
    browser
  }) => {
    test.setTimeout(60000);
    for (const uid of ["usr_housekeeping", "usr_housekeeping2", "usr_reception"]) {
      await setStaffShiftStatus(uid, true, uid, db);
    }

    const setupPhone = async (username: string, deviceId: string) => {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 800 } });
      const page = await ctx.newPage();
      // Spy on Web Audio API oscillator creations to prove real sound synthesis runs
      await page.addInitScript(() => {
        (window as any).__oscillatorStarts = 0;
        const OrigAudioContext = window.AudioContext || (window as any).webkitAudioContext;
        if (OrigAudioContext) {
          const origCreateOsc = OrigAudioContext.prototype.createOscillator;
          OrigAudioContext.prototype.createOscillator = function () {
            const osc = origCreateOsc.apply(this, arguments as any);
            const origStart = osc.start;
            osc.start = function () {
              (window as any).__oscillatorStarts += 1;
              return origStart.apply(this, arguments as any);
            };
            return osc;
          };
        }
      });
      await page.request.post(`${BASE_URL}/api/v1/auth/login`, {
        data: { username, password: "Staff@123456" },
        headers: { "x-device-id": deviceId }
      });
      await page.goto(`${BASE_URL}/housekeeping`, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: "Housekeeping Command" })).toBeVisible({ timeout: 10000 });
      // Tap Enable Alarm Sound if visible
      const soundBtn = page.getByRole("button", { name: /Enable Alarm Sound/i });
      if (await soundBtn.isVisible().catch(() => false)) {
        await soundBtn.click();
      }
      return { ctx, page };
    };

    const hk1 = await setupPhone("housekeeping", "live_hk1");
    const hk2 = await setupPhone("housekeeping2", "live_hk2");

    // Reset oscillator count after unlock pulse
    await hk1.page.evaluate(() => { (window as any).__oscillatorStarts = 0; });
    await hk2.page.evaluate(() => { (window as any).__oscillatorStarts = 0; });

    // Reception checks out Room 101
    const ctxRec = await browser.newContext({ viewport: { width: 360, height: 800 } });
    const pageRec = await ctxRec.newPage();
    await pageRec.request.post(`${BASE_URL}/api/v1/auth/login`, {
      data: { username: "reception", password: "Staff@123456" },
      headers: { "x-device-id": "live_rec" }
    });
    const folio = await (await pageRec.request.get(`${BASE_URL}/api/v1/checkout/folio/101`)).json();
    const settle = await pageRec.request.post(`${BASE_URL}/api/v1/checkout/settle`, {
      data: { stayId: folio.stayId, paymentMode: "cash", amountPaise: folio.balanceDuePaise || 0 }
    });
    expect(settle.status()).toBe(201);

    // Wait up to 8s WITHOUT reload to verify real-time SSE delivery + sound!
    await expect(hk1.page.getByTestId("banner-accept-offer-btn")).toBeVisible({ timeout: 8000 });
    await expect(hk2.page.getByTestId("banner-accept-offer-btn")).toBeVisible({ timeout: 8000 });
    await expect(hk1.page.getByTestId("banner-reject-offer-btn")).toBeVisible({ timeout: 2000 });
    await expect(hk2.page.getByTestId("banner-reject-offer-btn")).toBeVisible({ timeout: 2000 });

    await hk1.page.waitForTimeout(1000);
    const osc1 = await hk1.page.evaluate(() => (window as any).__oscillatorStarts);
    const osc2 = await hk2.page.evaluate(() => (window as any).__oscillatorStarts);
    console.log("LIVE_ALARM_OSC_COUNTS:", { osc1, osc2 });
    expect(osc1).toBeGreaterThan(0);
    expect(osc2).toBeGreaterThan(0);

    await hk1.ctx.close();
    await hk2.ctx.close();
    await ctxRec.close();
  });
});
