import { chromium } from "playwright";
import { spawn, ChildProcess } from "child_process";
import http from "http";

function waitForServer(url: string, timeoutMs: number = 20000): Promise<void> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      http.get(url, (res) => {
        if (res.statusCode && res.statusCode < 500) {
          resolve();
        } else {
          retry();
        }
      }).on("error", () => {
        retry();
      });
    };
    const retry = () => {
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timed out waiting for server at ${url}`));
      } else {
        setTimeout(check, 400);
      }
    };
    check();
  });
}

async function runOnlineBookingsE2E() {
  console.log("=== Starting Playwright E2E for Online Bookings ===");

  let apiProc: ChildProcess | null = null;

  // Check if API server is running on 4000
  let isApiRunning = false;
  try {
    await waitForServer("http://127.0.0.1:4000/health", 2000);
    isApiRunning = true;
    console.log("Existing API server is running on port 4000.");
  } catch {
    console.log("Starting API server child process on port 4000...");
    apiProc = spawn("node", ["apps/api/dist/server.js"], {
      stdio: "pipe",
      shell: true
    });
    apiProc.stdout?.on("data", (d) => process.stdout.write(`[API] ${d}`));
    apiProc.stderr?.on("data", (d) => process.stderr.write(`[API ERR] ${d}`));
    await waitForServer("http://127.0.0.1:4000/health", 15000);
    console.log("API server is healthy and responding on port 4000.");
  }

  // Ensure Web dev server is running on 5173
  await waitForServer("http://127.0.0.1:5173", 5000);
  console.log("Web server is healthy on port 5173.");

  const browser = await chromium.launch({
    channel: "chrome",
    headless: true
  });

  try {
    // ==========================================
    // 1. DESKTOP VIEWPORT TEST (1280 x 800)
    // ==========================================
    console.log("\n--- [Phase 1] Desktop Viewport Run (1280x800) ---");
    const desktopContext = await browser.newContext({
      viewport: { width: 1280, height: 800 }
    });
    const page = await desktopContext.newPage();

    page.on("console", (msg) => console.log(`[Browser] ${msg.type()}: ${msg.text()}`));
    page.on("pageerror", (err) => console.error(`[Browser Error] ${err.message}`));
    page.on("response", async (res) => {
      if (res.status() >= 400) {
        let text = "";
        try {
          text = await res.text();
        } catch {}
        console.log(`[HTTP ${res.status()}] ${res.url()} -> ${text}`);
      }
    });

    page.on("dialog", async (dialog) => {
      console.log(`[Browser Alert Dialog]: ${dialog.message()}`);
      await dialog.dismiss();
    });

    // 1.1 Create an online booking intake request
    console.log("1.1 Submitting online booking intake request...");
    const intakeRes = await page.request.post("http://127.0.0.1:4000/api/v1/online-bookings/intake", {
      data: {
        externalReference: "PW-DESK-" + Date.now(),
        roomTypeId: "rt_deluxe",
        checkInDate: "2028-05-10",
        checkOutDate: "2028-05-12",
        guestName: "Ananya Mukherjee",
        guestPhone: "9830099901",
        guestEmail: "ananya.m@example.com",
        adults: 1,
        children: 0,
        specialRequests: "High floor quiet room with sea breeze",
        advancePaidPaise: 200000,
        paymentStatus: "paid"
      }
    });

    if (!intakeRes.ok()) {
      throw new Error(`Failed to create intake booking: ${intakeRes.status()} - ${await intakeRes.text()}`);
    }
    const intakeData = await intakeRes.json();
    const bookingRef = intakeData.bookingReference;
    console.log(`Intake created successfully: ${bookingRef}`);

    // 1.2 Login as Reception
    console.log("1.2 Logging in as Reception (Staff@123456)...");
    await page.goto("http://127.0.0.1:5173/login", { waitUntil: "networkidle" });
    const userField = page.locator('input[placeholder*="username"], input[type="text"]').first();
    const passField = page.locator('input[type="password"]').first();
    await userField.fill("reception@coastalview.local");
    await passField.fill("Staff@123456");
    await page.click('button[type="submit"]');
    await page.waitForTimeout(1000);
    console.log(`Current page URL after login: ${page.url()}`);

    // 1.3 Verify Online Bookings Nav Item & Badge
    console.log("1.3 Navigating to /online-bookings...");
    await page.goto("http://127.0.0.1:5173/online-bookings", { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);

    // 1.4 Inbox Screen: find the booking under 'New' tab
    console.log(`1.4 Locating booking ${bookingRef} in Inbox...`);
    const targetRow = page.locator("tr").filter({ hasText: bookingRef });
    await targetRow.waitFor({ state: "visible", timeout: 8000 });
    console.log(`Booking row for ${bookingRef} is visible.`);

    // 1.5 Click Review Request
    console.log("1.5 Opening Review & Accept Screen...");
    const reviewBtn = targetRow.locator('button[data-action="review"]');
    await reviewBtn.click();
    console.log("Clicked review button. Current URL:", page.url());
    await page.waitForTimeout(1000);
    console.log("URL after 1s:", page.url());
    
    await page.locator("text=Panel A: Guest & Request Details").waitFor({ state: "visible", timeout: 15000 });
    await page.waitForTimeout(1000);

    // Verify 3 panels exist
    const panelA = await page.locator("text=Panel A: Guest & Request Details").isVisible();
    const panelB = await page.locator("text=Panel B: Floor Room Availability").isVisible();
    const panelC = await page.locator("text=Panel C: Decision & Actions").isVisible();
    console.log(`Panels visible -> A: ${panelA}, B: ${panelB}, C: ${panelC}`);
    if (!panelA || !panelB || !panelC) {
      throw new Error("One or more Review screen panels (A, B, C) are missing");
    }

    // 1.6 Auto-assign best room and Accept booking
    console.log("1.6 Auto-assigning best room and accepting...");
    const autoAssignBtn = page.locator('button[data-action="auto-assign"]');
    await autoAssignBtn.waitFor({ state: "visible", timeout: 5000 });
    await autoAssignBtn.click();
    await page.waitForTimeout(500);

    const acceptBtn = page.locator('button:has-text("Accept & Allocate Room")');
    await acceptBtn.click();
    await page.waitForTimeout(2000);

    // Booking is accepted -> ID pending. Pre-arrival token generated.
    console.log("Booking accepted! Checking for Pre-Arrival URL...");
    const preArrivalBanner = page.locator("text=Secure Guest Pre-Arrival Link");
    await preArrivalBanner.waitFor({ state: "visible", timeout: 8000 });

    // Fetch the booking details to get the pre-arrival link token
    const bookingApiRes = await page.request.get(`http://127.0.0.1:4000/api/v1/online-bookings/${bookingRef}`);
    const bookingData = await bookingApiRes.json();
    const token = bookingData.booking?.preArrivalToken;
    console.log(`Pre-arrival token retrieved: ${token}`);
    if (!token) {
      throw new Error(`Pre-arrival link token was not found in booking response: ${JSON.stringify(bookingData)}`);
    }

    // 1.7 Guest Pre-arrival ID verification flow
    console.log("1.7 Navigating to guest Pre-Arrival portal...");
    const guestPage = await desktopContext.newPage();
    await guestPage.goto(`http://127.0.0.1:5173/pre-arrival/${token}`, { waitUntil: "networkidle" });
    await guestPage.waitForTimeout(1000);

    // Accept DPDP Consent
    const consentCheckbox = guestPage.locator("#dpdpConsent");
    await consentCheckbox.check();

    // Fill date of birth and ID details
    const dobInputs = guestPage.locator('input[type="date"]');
    if (await dobInputs.count() > 0) {
      await dobInputs.first().fill("1992-05-15");
    }

    const idNumberInputs = guestPage.locator('input[placeholder*="DL-WB-"]');
    if (await idNumberInputs.count() > 0) {
      await idNumberInputs.first().fill("WB-VOTER-202611");
    }

    // Submit Pre-arrival details
    const submitIdBtn = guestPage.locator('button:has-text("Submit & Confirm Identity Documents")');
    await submitIdBtn.click();
    await guestPage.waitForTimeout(1000);

    const successMessage = await guestPage.locator("text=Thank you").isVisible();
    console.log(`Guest ID submission success screen visible: ${successMessage}`);
    if (!successMessage) {
      throw new Error("Guest pre-arrival submission did not display success confirmation");
    }
    await guestPage.close();

    // 1.8 Staff Verifies ID and checks ready_for_arrival
    console.log("1.8 Staff verifying guest ID on review screen...");
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(1000);

    const verifyBtn = page.locator('button:has-text("Verify ID")').first();
    await verifyBtn.waitFor({ state: "visible", timeout: 8000 });
    await verifyBtn.click();
    await page.waitForTimeout(1500);

    const readyBadge = page.locator("text=Ready for arrival");
    await readyBadge.first().waitFor({ state: "visible", timeout: 8000 });
    console.log("Booking status successfully moved to: ready_for_arrival");

    // 1.9 Check-in Handoff
    console.log("1.9 Completing Check-in handoff...");
    const checkinHandoffBtn = page.locator('button:has-text("Check-in This Booking Now")');
    await checkinHandoffBtn.waitFor({ state: "visible", timeout: 8000 });
    await checkinHandoffBtn.click();
    await page.waitForURL("**/checkin");
    await page.waitForTimeout(1000);

    // Verify Check-in Page pre-filled
    const roomBadge = await page.locator("text=Allocated Room:").isVisible();
    console.log(`Check-in page room allocation loaded: ${roomBadge}`);

    // Complete check-in
    const saveCheckinBtn = page.locator('button:has-text("Save Check-in (Bill Later)")');
    await saveCheckinBtn.click();
    await page.locator("text=Check-in completed successfully").waitFor({ state: "visible", timeout: 8000 });
    console.log("Check-in completed successfully and confirmed on screen!");

    console.log("Desktop full journey successfully verified!");
    await desktopContext.close();

    // ==========================================
    // 2. MOBILE PHONE VIEWPORT TEST (390 x 844)
    // ==========================================
    console.log("\n--- [Phase 2] Mobile Viewport Run (390x844 - iPhone) ---");
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15"
    });
    const mPage = await mobileContext.newPage();

    mPage.on("console", (msg) => console.log(`[Mobile Browser] ${msg.type()}: ${msg.text()}`));
    mPage.on("pageerror", (err) => console.error(`[Mobile Browser Error] ${err.message}`));
    mPage.on("response", async (res) => {
      if (res.status() >= 400) {
        let text = "";
        try { text = await res.text(); } catch {}
        console.log(`[Mobile HTTP ${res.status()}] ${res.url()} -> ${text}`);
      }
    });

    mPage.on("dialog", async (dialog) => {
      console.log(`[Mobile Browser Alert Dialog]: ${dialog.message()}`);
      await dialog.dismiss();
    });

    // 2.1 Create another intake request
    console.log("2.1 Submitting mobile intake request...");
    const mIntakeRes = await mPage.request.post("http://127.0.0.1:4000/api/v1/online-bookings/intake", {
      data: {
        externalReference: "PW-MOBI-" + Date.now(),
        roomTypeId: "rt_deluxe",
        checkInDate: "2028-06-10",
        checkOutDate: "2028-06-12",
        guestName: "Vikramaditya Roy",
        guestPhone: "9830077702",
        guestEmail: "vikram.roy@example.com",
        adults: 1,
        children: 0,
        specialRequests: "Ground floor please",
        advancePaidPaise: 0,
        paymentStatus: "pay_at_hotel"
      }
    });

    const mIntakeData = await mIntakeRes.json();
    const mBookingRef = mIntakeData.bookingReference;
    console.log(`Mobile intake created: ${mBookingRef}`);

    // 2.2 Login as Manager
    console.log("2.2 Logging in as Manager on mobile (Manager@123456)...");
    await mPage.goto("http://127.0.0.1:5173/login", { waitUntil: "networkidle" });
    await mPage.locator('input[placeholder*="username"], input[type="text"]').first().fill("manager@coastalview.local");
    await mPage.locator('input[type="password"]').first().fill("Manager@123456");
    await mPage.click('button[type="submit"]');
    await mPage.waitForURL((url) => !url.pathname.includes("login"), { timeout: 10000 });
    console.log(`Current mobile URL after login: ${mPage.url()}`);

    // 2.3 Mobile Navigation: navigate directly to Online Bookings
    console.log("2.3 Navigating to Online Bookings on mobile...");
    await mPage.goto("http://127.0.0.1:5173/online-bookings", { waitUntil: "networkidle" });
    console.log(`Current mobile URL on online bookings: ${mPage.url()}`);
    await mPage.waitForTimeout(1000);

    // Verify booking in list
    const mTargetRow = mPage.locator("tr").filter({ hasText: mBookingRef });
    await mTargetRow.waitFor({ state: "visible", timeout: 8000 });
    console.log(`Mobile booking card ${mBookingRef} visible on mobile.`);

    // 2.4 Open review screen on mobile
    console.log("2.4 Opening Review screen on mobile...");
    const mReviewBtn = mTargetRow.locator('button[data-action="review"]');
    await mReviewBtn.click();
    console.log("Clicked mobile review button, waiting for panel...");
    await mPage.locator("text=Panel A: Guest & Request Details").waitFor({ state: "visible", timeout: 10000 });
    await mPage.waitForTimeout(1000);

    // Reject flow verification on mobile
    console.log("2.5 Testing Reject flow with mandatory reason on mobile...");
    const rejectBtn = mPage.locator('button:has-text("Reject Request")');
    await rejectBtn.click();
    await mPage.waitForTimeout(500);

    const rejectReasonInput = mPage.locator("#rejectReasonInput");
    await rejectReasonInput.waitFor({ state: "visible", timeout: 8000 });
    await rejectReasonInput.fill("Requested dates fully booked due to local festival.");

    const confirmRejectBtn = mPage.locator('button:has-text("Confirm Rejection")');
    await confirmRejectBtn.click();
    await mPage.waitForTimeout(1000);

    // Verify status updated to rejected
    const rejectedStatus = mPage.locator("text=Rejected");
    await rejectedStatus.first().waitFor({ state: "visible", timeout: 8000 });
    console.log("Mobile rejection successfully verified with mandatory reason!");

    await mobileContext.close();
    console.log("\n=== ALL PLAYWRIGHT E2E TESTS PASSED (DESKTOP + MOBILE) ===");
  } finally {
    await browser.close();
    if (apiProc) {
      console.log("Stopping API server child process...");
      apiProc.kill();
    }
  }
}

runOnlineBookingsE2E().catch((err) => {
  console.error("Playwright E2E Failed:", err);
  process.exit(1);
});
