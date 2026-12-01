import { chromium } from "playwright";
import { spawn, ChildProcess } from "child_process";
import path from "path";

async function waitForUrl(url: string, timeoutMs = 20000): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {}
    await new Promise(r => setTimeout(r, 400));
  }
  return false;
}

async function runGuestOrderE2E() {
  const rootDir = path.resolve(process.cwd());
  const spawned: ChildProcess[] = [];
  const apiPort = "4010";
  const webPort = "5183";
  const apiUrl = `http://127.0.0.1:${apiPort}`;
  const webUrl = `http://127.0.0.1:${webPort}`;

  try {
    console.log(`Starting isolated API server (NODE_ENV=test) on port ${apiPort}...`);
    const apiProc = spawn("node", ["apps/api/dist/server.js"], {
      cwd: rootDir,
      env: { ...process.env, NODE_ENV: "test", PORT: apiPort },
      stdio: "ignore"
    });
    spawned.push(apiProc);
    const apiOk = await waitForUrl(`${apiUrl}/health`, 15000);
    if (!apiOk) throw new Error(`API server failed to start on port ${apiPort}`);

    console.log(`Starting isolated Web dev server on port ${webPort}...`);
    const viteBin = path.join(rootDir, "node_modules", "vite", "bin", "vite.js");
    const webProc = spawn(
      "node",
      [viteBin, "--port", webPort, "--host", "127.0.0.1", "--strictPort"],
      {
        cwd: path.join(rootDir, "apps", "web"),
        env: { ...process.env, VITE_API_URL: apiUrl },
        stdio: "ignore"
      }
    );
    spawned.push(webProc);
    const webOk = await waitForUrl(webUrl, 20000);
    if (!webOk) throw new Error(`Web dev server failed to start on port ${webPort}`);

    console.log("Launching Playwright (phone viewport 390x844)...");
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true
    });

    try {
      // 1. Guest Phone Context (390x844)
      const guestCtx = await browser.newContext({
        viewport: { width: 390, height: 844 }
      });
      const guestPage = await guestCtx.newPage();

      await guestPage.goto(`${webUrl}/order`, { waitUntil: "networkidle" });

      // Verify food-only scope & reception help line & privacy notice
      const entryBody = await guestPage.textContent("body");
      if (!entryBody?.includes("Need help? Call reception")) {
        throw new Error("Reception help line missing on /order");
      }
      if (!entryBody?.includes("Privacy notice")) {
        throw new Error("Privacy notice missing on /order");
      }

      // Test EN / HI language toggle
      await guestPage.click('[data-testid="lang-hi"]');
      await guestPage.waitForSelector('text=कोस्टल व्यू डाइनिंग');
      await guestPage.click('[data-testid="lang-en"]');
      await guestPage.waitForSelector('text=Coastal View Dining');

      // Enter Room 101 + fuzzy name "Mr. Sen Rahul"
      await guestPage.fill('[data-testid="guest-room-input"]', "101");
      await guestPage.fill('[data-testid="guest-name-input"]', "Mr. Sen Rahul");
      await guestPage.click('[data-testid="guest-submit-btn"]');

      // Menu opens; verify NO cleaning / maintenance / water / emergency buttons exist
      await guestPage.waitForSelector('[data-testid="add-item-menu_chai"]');
      const menuBody = await guestPage.textContent("body");
      for (const forbidden of ["Room Cleaning", "1-Tap Room Assistance", "Maintenance", "Emergency"]) {
        if (menuBody?.includes(forbidden)) {
          throw new Error(`Forbidden non-food control found in /order: ${forbidden}`);
        }
      }

      // Add Masala Chai & place Room Bill order
      await guestPage.click('[data-testid="add-item-menu_chai"]');
      await guestPage.click('[data-testid="view-tray-btn"]');
      await guestPage.click('[data-testid="pay-room-bill-btn"]');
      await guestPage.click('[data-testid="place-order-btn"]');

      await guestPage.waitForSelector('[data-testid^="order-status-"]');
      const initialStatus = await guestPage.textContent('[data-testid^="order-status-"]');
      console.log("Guest order placed, tracker status:", initialStatus?.trim());

      // 2. Manager Context -> Accept Order
      const mgrCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const mgrPage = await mgrCtx.newPage();
      await mgrPage.goto(`${webUrl}/login`, { waitUntil: "networkidle" });
      await mgrPage.fill('input[placeholder*="username"]', "manager@coastalview.local");
      await mgrPage.fill('input[type="password"]', "Manager@123456");
      await mgrPage.click('button[type="submit"]');
      await mgrPage.waitForURL(`${webUrl}/`);

      const card = mgrPage.locator('[data-testid^="manager-order-card-"]').first();
      await card.waitFor({ timeout: 10000 });
      const cardText = await card.textContent();
      if (!cardText?.includes("VERIFIED") || !cardText?.includes("Mr. Sen Rahul") || !cardText?.includes("Rahul Sen")) {
        throw new Error(`Manager card missing expected badges/names: ${cardText}`);
      }
      await card.locator('button:has-text("Accept & Send to Kitchen")').click();
      await mgrPage.waitForTimeout(500);
      console.log("Manager accepted order.");

      // 3. Cook Context -> Preparing -> Ready
      const cookCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const cookPage = await cookCtx.newPage();
      await cookPage.goto(`${webUrl}/login`, { waitUntil: "networkidle" });
      await cookPage.fill('input[placeholder*="username"]', "cook@coastalview.local");
      await cookPage.fill('input[type="password"]', "Staff@123456");
      await cookPage.click('button[type="submit"]');
      await cookPage.waitForURL("**/kitchen-kds");

      await cookPage.locator('button:has-text("Start Cooking")').first().click();
      await cookPage.locator('button:has-text("Mark Ready")').first().click();
      await cookPage.waitForTimeout(400);
      console.log("Cook prepared & marked order ready.");

      // 4. Waiter Context -> Delivered
      const waiterCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const waiterPage = await waiterCtx.newPage();
      await waiterPage.goto(`${webUrl}/login`, { waitUntil: "networkidle" });
      await waiterPage.fill('input[placeholder*="username"]', "waiter@coastalview.local");
      await waiterPage.fill('input[type="password"]', "Staff@123456");
      await waiterPage.click('button[type="submit"]');
      await waiterPage.waitForURL("**/pos");

      await waiterPage.locator('button:has-text("1-Tap Delivered to Guest")').first().click();
      await waiterPage.waitForTimeout(400);
      console.log("Waiter marked order delivered.");

      // 5. Verify Guest Phone Tracker Updates to Delivered
      await guestPage.waitForSelector('text=Delivered to your room. Enjoy your meal!', { timeout: 10000 });
      const finalStatus = await guestPage.textContent('[data-testid^="order-status-"]');
      console.log("Guest tracker updated to:", finalStatus?.trim());
      console.log("E2E PASS: Full phone-size guest order -> manager -> cook -> waiter -> tracker flow verified!");
    } finally {
      await browser.close();
    }
  } finally {
    for (const p of spawned) {
      try {
        p.kill();
      } catch {}
    }
  }
}

runGuestOrderE2E().catch(err => {
  console.error("E2E FAILED:", err);
  process.exit(1);
});
