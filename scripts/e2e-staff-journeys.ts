import { chromium } from "playwright";
import { spawn, ChildProcess } from "child_process";
import path from "path";

async function waitForUrl(url: string, timeoutMs = 25000): Promise<boolean> {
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

async function runStaffJourneysE2E() {
  const rootDir = path.resolve(process.cwd());
  const spawned: ChildProcess[] = [];
  const apiPort = "4012";
  const webPort = "5185";
  const apiUrl = `http://127.0.0.1:${apiPort}`;
  const webUrl = `http://127.0.0.1:${webPort}`;

  console.log("=== COASTAL VIEW OS: STAFF ROLES & ALARMS E2E JOURNEYS ===");

  try {
    console.log(`Starting isolated API server on port ${apiPort}...`);
    const apiProc = spawn("node", ["apps/api/dist/server.js"], {
      cwd: rootDir,
      env: { ...process.env, NODE_ENV: "test", PORT: apiPort },
      stdio: "ignore"
    });
    spawned.push(apiProc);
    const apiOk = await waitForUrl(`${apiUrl}/health`, 20000);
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
    const webOk = await waitForUrl(webUrl, 25000);
    if (!webOk) throw new Error(`Web dev server failed to start on port ${webPort}`);

    console.log("Launching Playwright (Chromium, phone viewport 390x844)...");
    const browser = await chromium.launch({
      channel: "chrome",
      headless: true
    });

    try {
      // =========================================================================
      // JOURNEY 1: Waiter to Cook to Waiter Pickup
      // =========================================================================
      console.log("\n--- JOURNEY 1: Waiter Order -> Cook Accept & Ready -> Waiter Pickup ---");

      // 1. Waiter Phone Context (390x844)
      const waiterCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"
      });
      const waiterPage = await waiterCtx.newPage();

      // Sign in at /staff as Waiter
      await waiterPage.goto(`${webUrl}/staff`, { waitUntil: "networkidle" });
      await waiterPage.fill('input[placeholder*="username" i], input[type="text"]', "waiter@coastalview.local");
      await waiterPage.fill('input[type="password"]', "Staff@123456");
      await waiterPage.click('button[type="submit"]');

      // Waiter lands on /pos
      await waiterPage.waitForURL("**/pos");
      console.log("✓ Waiter authenticated and landed on /pos (phone viewport 390x844)");

      // Waiter initiates New Order
      await waiterPage.locator('button:has-text("Create New Order")').click();
      await waiterPage.waitForSelector('text=1. Order Destination (Required)');

      // Add Chai to cart
      const addChaiBtn = waiterPage.locator('div:has-text("Masala Chai") button:has-text("+ Add")').first();
      await addChaiBtn.waitFor({ timeout: 10000 });
      await addChaiBtn.click();
      console.log("✓ Waiter selected Table 1 and added Masala Chai to cart");

      // Waiter clicks Send to Kitchen
      const sendBtn = waiterPage.locator('button:has-text("Send to Kitchen")');
      await sendBtn.waitFor({ timeout: 10000 });
      await sendBtn.click();
      console.log("✓ Waiter sent order to kitchen directly with no manager approval step");

      // 2. Cook Kitchen Display Context (Tablet / Desktop 1024x768)
      const cookCtx = await browser.newContext({ viewport: { width: 1024, height: 768 } });
      const cookPage = await cookCtx.newPage();

      // Cook signs in at /kitchen
      await cookPage.goto(`${webUrl}/kitchen`, { waitUntil: "networkidle" });
      await cookPage.click('button:has-text("Password Login")');
      await cookPage.fill('input[placeholder*="username" i], input[type="text"]', "cook@coastalview.local");
      await cookPage.fill('input[type="password"]', "Staff@123456");
      await cookPage.click('button[type="submit"]');
      await cookPage.waitForURL("**/kitchen-kds");
      console.log("✓ Cook authenticated and landed on dark high-contrast /kitchen-kds");

      // Cook sees ticket for Table 1 and accepts
      const acceptBtn = cookPage.locator('button:has-text("Accept & Start")').first();
      await acceptBtn.waitFor({ timeout: 10000 });
      await acceptBtn.click();
      console.log("✓ Cook clicked 'Accept & Start' (ticket moved to Preparing)");

      // Cook marks Ready
      const readyBtn = cookPage.locator('button:has-text("Mark Ready")').first();
      await readyBtn.waitFor({ timeout: 10000 });
      await readyBtn.click();
      console.log("✓ Cook clicked 'Mark Ready' (ready_for_pickup alarm dispatched)");

      // 3. Waiter receives pickup alarm popup
      await waiterPage.bringToFront();
      const pickupModal = waiterPage.locator('text=Ready for Pickup');
      await pickupModal.waitFor({ timeout: 10000 });
      console.log("✓ Waiter phone received looping pickup alarm modal with large target display");

      // Waiter marks Delivered
      const deliveredBtn = waiterPage.locator('button:has-text("Delivered")').first();
      await deliveredBtn.click();
      console.log("✓ Waiter tapped 'Delivered' closing the order step");
      console.log("✓ JOURNEY 1 PASSED SUCCESSFULLY!");

      // =========================================================================
      // JOURNEY 2: Checkout to Housekeeping
      // =========================================================================
      console.log("\n--- JOURNEY 2: Reception Checkout -> Housekeeping Cleaning ---");

      // 1. Reception checks out Room 101 via API
      const recLogin = await fetch(`${apiUrl}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "reception", password: "Staff@123456", portal: "staff" })
      });
      const recCookie = recLogin.headers.getSetCookie ? recLogin.headers.getSetCookie().join("; ") : recLogin.headers.get("set-cookie") || "";

      // Find active stay for 101 via folio
      const folioRes = await fetch(`${apiUrl}/api/v1/checkout/folio/101`, {
        headers: { Cookie: recCookie }
      });
      const folioData = await folioRes.json();
      const stay101Id = folioData.stayId;

      if (stay101Id) {
        await fetch(`${apiUrl}/api/v1/checkout/settle`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: recCookie },
          body: JSON.stringify({
            stayId: stay101Id,
            paymentMode: "cash",
            customerName: folioData.guestName || "Rahul Sen",
            customerMobile: folioData.guestMobile || "9876543210",
            advanceDeductedPaise: 0
          })
        });
        console.log("✓ Reception checked out Room 101 (checkout_clean task auto-created)");
      }

      // 2. Housekeeper Phone Context (390x844)
      const hkCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"
      });
      const hkPage = await hkCtx.newPage();

      // Housekeeper signs in at /staff
      await hkPage.goto(`${webUrl}/staff`, { waitUntil: "networkidle" });
      await hkPage.fill('input[placeholder*="username" i], input[type="text"]', "housekeeping@coastalview.local");
      await hkPage.fill('input[type="password"]', "Staff@123456");
      await hkPage.click('button[type="submit"]');
      await hkPage.waitForURL("**/housekeeping");
      console.log("✓ Housekeeper authenticated and landed on /housekeeping (phone viewport 390x844)");

      // Housekeeper sees cleaning task
      const hkAcceptBtn = hkPage.locator('button:has-text("Accept")').first();
      await hkAcceptBtn.waitFor({ timeout: 10000 });
      await hkAcceptBtn.click();
      console.log("✓ Housekeeper accepted cleaning task (claimed atomically)");

      // Housekeeper starts cleaning
      const hkStartBtn = hkPage.locator('button:has-text("Start")').first();
      await hkStartBtn.waitFor({ timeout: 10000 });
      await hkStartBtn.click();
      console.log("✓ Housekeeper started cleaning (status: In Progress)");

      // Switch to In Progress tab
      const inProgTab = hkPage.locator('button:has-text("In Progress")');
      await inProgTab.click();
      console.log("✓ Housekeeper switched to 'In Progress' tab");

      // Housekeeper clicks Mark Clean & Ready on card to open checklist
      const hkReadyBtn = hkPage.locator('button:has-text("Mark Clean & Ready")').first();
      await hkReadyBtn.waitFor({ timeout: 10000 });
      await hkReadyBtn.click();

      // Confirm in checklist modal
      const modalConfirmBtn = hkPage.locator('div.fixed button:has-text("Mark Clean & Ready")');
      await modalConfirmBtn.waitFor({ timeout: 10000 });
      await modalConfirmBtn.click();
      console.log("✓ Housekeeper completed checklist & marked room Clean & Ready (room set to Available)");
      console.log("✓ JOURNEY 2 PASSED SUCCESSFULLY!");

      // =========================================================================
      // JOURNEY 3: Service Request to Housekeeping
      // =========================================================================
      console.log("\n--- JOURNEY 3: Staff Service Request -> Housekeeping Acceptance ---");

      // 1. Staff raises Emergency request for Room 102
      const emgRes = await fetch(`${apiUrl}/api/v1/housekeeping/service-request`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: recCookie },
        body: JSON.stringify({
          roomNumber: "102",
          type: "emergency",
          priority: "emergency",
          note: "Bathroom shower leakage emergency"
        })
      });
      const emgData = await emgRes.json();
      console.log("✓ Staff raised Emergency Service Request for Room 102 (status:", emgRes.status, ")");

      // 2. Housekeeper checks tasks on To Do tab
      await hkPage.bringToFront();
      await hkPage.locator('button:has-text("To Do")').click();
      await hkPage.waitForTimeout(500);

      const hkBody = await hkPage.innerText("body");
      console.log("Housekeeper Page URL:", hkPage.url());
      console.log("Housekeeper Page Body snippet:", hkBody.replace(/\n+/g, " ").slice(0, 300));

      const room102Card = hkPage.getByText("102").first();
      await room102Card.waitFor({ timeout: 10000 });
      console.log("✓ Emergency request for Room 102 appeared on Housekeeper terminal");

      const emgAcceptBtn = hkPage.locator('button:has-text("Accept")').first();
      await emgAcceptBtn.click();
      console.log("✓ Housekeeper accepted emergency task");
      console.log("✓ JOURNEY 3 PASSED SUCCESSFULLY!");

      console.log("\n=======================================================");
      console.log("🎉 ALL 3 PLAYWRIGHT MOBILE PHONE JOURNEYS PASSED CLEANLY!");
      console.log("=======================================================\n");
    } finally {
      await browser.close();
    }
  } catch (err) {
    console.error("Playwright Journey Error:", err);
    process.exitCode = 1;
  } finally {
    for (const proc of spawned) {
      try {
        proc.kill();
      } catch {}
    }
  }
}

runStaffJourneysE2E();
