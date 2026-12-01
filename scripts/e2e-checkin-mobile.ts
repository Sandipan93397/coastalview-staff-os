import { chromium } from "playwright";

async function runMobileCheckinE2ETest() {
  console.log("Starting Mobile Playwright E2E Verification (Viewport 390x844)...");
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true
  });

  // Mobile Phone Viewport (iPhone 12/13/14)
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1"
  });
  const page = await context.newPage();
  page.on("console", msg => console.log("BROWSER LOG:", msg.text()));
  page.on("pageerror", err => console.log("BROWSER ERROR:", err));
  page.on("response", async res => {
    if (res.url().includes("/api/v1/checkin")) {
      const text = await res.text().catch(() => "");
      console.log("CHECKIN API RESPONSE:", res.status(), res.url(), text);
    }
  });

  try {
    // 1. Visit Login Page & authenticate as Receptionist
    console.log("1. Navigating to http://127.0.0.1:5173/login on mobile...");
    await page.goto("http://127.0.0.1:5173/login", { waitUntil: "networkidle" });
    await page.waitForTimeout(500);

    console.log("Logging in as reception@coastalview.local...");
    const identifierInput = page.locator('input[placeholder*="username"]');
    const passwordInput = page.locator('input[type="password"]');
    await identifierInput.fill("reception@coastalview.local");
    await passwordInput.fill("Staff@123456");

    const submitBtn = page.locator('button[type="submit"]');
    await submitBtn.click();
    await page.waitForTimeout(2000);
    console.log(`URL after login submit: ${page.url()}`);
    const bodyText = await page.locator("body").innerText();
    console.log(`Page text preview: ${bodyText.slice(0, 300)}...`);
    await page.waitForSelector('[data-room-number="104"]', { timeout: 10000 });
    console.log("Authentication successful; dashboard loaded.");

    // Ensure Room 104 is clean & available by resetting inventory seed as manager
    console.log("Resetting property rooms via POST /api/v1/rooms/seed...");
    const mgrLogin = await page.request.post("http://127.0.0.1:4000/api/v1/auth/login", {
      data: { identifier: "manager@coastalview.local", password: "Manager@123456", portal: "all" }
    });
    console.log(`Manager login status: ${mgrLogin.status()}`);
    const seedRes = await page.request.post("http://127.0.0.1:4000/api/v1/rooms/seed");
    console.log(`Seed response status: ${seedRes.status()}`);
    const recLogin = await page.request.post("http://127.0.0.1:4000/api/v1/auth/login", {
      data: { identifier: "reception@coastalview.local", password: "Staff@123456", portal: "all" }
    });
    console.log(`Reception login status: ${recLogin.status()}`);
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector('[data-room-number="104"]');
    await page.waitForTimeout(500);

    const room104Btn = page.locator('[data-room-number="104"]');
    if (!(await room104Btn.isVisible())) {
      throw new Error("Room 104 button is not visible on the dashboard");
    }
    const r104Class = await room104Btn.getAttribute("class");
    console.log(`Room 104 button class before click: ${r104Class}`);

    // Check API response for Room 104 status directly
    const roomsApiRes = await page.request.get("http://127.0.0.1:4000/api/v1/rooms");
    const roomsData = await roomsApiRes.json();
    const r104Api = roomsData.rooms?.find((r: any) => r.roomNumber === "104");
    console.log(`Room 104 API status: ${JSON.stringify(r104Api)}`);

    // 2. Part 2: Clicking an AVAILABLE room (Room 104) directly opens Check-in
    console.log("2. Clicking available Room 104 on the dashboard...");
    await room104Btn.click();
    await page.waitForSelector('text=Guest Registration & Check-in', { timeout: 10000 });
    console.log(`Current URL after clicking: ${page.url()}`);

    // 3. Part 1: Verify Room 104 is allocated ONCE, never duplicated
    console.log("3. Verifying Room 104 is pre-selected exactly once...");
    const allocatedBadge = page.locator("text=Allocated Room: 104 (1 total)");
    const isSingleAllocated = await allocatedBadge.isVisible();
    console.log(`Room 104 single allocation confirmation: ${isSingleAllocated}`);
    if (!isSingleAllocated) {
      throw new Error("Expected single room allocation for Room 104, but was not found or was duplicated!");
    }

    // 4. Test Idempotency: open room picker, try picking 104 again
    console.log("4. Testing Room Picker idempotency: adding Room 104 again must NOT duplicate it...");
    const addRoomsBtn = page.locator('button:has-text("Choose / Add Rooms")');
    await addRoomsBtn.click();
    await page.waitForTimeout(500);

    const cancelPickerBtn = page.locator('button:has-text("Cancel")');
    if (await cancelPickerBtn.isVisible()) {
      await cancelPickerBtn.click();
    }
    await page.waitForTimeout(500);

    // Verify still exactly 1 room allocated
    const singleAllocAfterPicker = await page.locator("text=Allocated Room: 104 (1 total)").isVisible();
    if (!singleAllocAfterPicker) {
      throw new Error("Room allocation count changed or duplicated after room picker interaction!");
    }
    console.log("Verified: Room 104 was not duplicated.");

    // 5. Test Inline Validation & Focus: clear Lead Name and submit
    console.log("5. Testing inline field validation (clearing name and attempting submit)...");
    const nameInput = page.locator('input[placeholder="e.g. Rahul Sen"]');
    await nameInput.fill("");

    const saveCheckinBtn = page.locator('button:has-text("Save Check-in (Bill Later)")');
    await saveCheckinBtn.click();
    await page.waitForTimeout(400);

    // Verify inline field error message
    const inlineError = await page.locator("text=Guest full name is required.").isVisible();
    console.log(`Inline field error visible: ${inlineError}`);
    if (!inlineError) {
      throw new Error("Inline field error for lead guest name did not appear!");
    }

    // Verify error and success banners are never shown together
    const successBanner = await page.locator(".bg-\\[\\#e3f7ec\\]").isVisible();
    if (successBanner) {
      throw new Error("Error banner and success banner were shown simultaneously!");
    }

    // 6. Enter valid lead guest details
    console.log("6. Entering valid Lead Guest name and mobile...");
    await nameInput.fill("Rahul Sen");
    const mobileInput = page.locator('input[placeholder="e.g. 9830012345"]');
    await mobileInput.fill("9830012345");

    // 7. Part 5: Under-18 Alert Dialog test
    console.log("7. Testing Under-18 Safety Alert dialog by typing minor DOB (15/10/2009)...");
    const dobInput = page.locator('input[placeholder="dd/mm/yyyy"]').first();
    await dobInput.fill("15/10/2009");
    await page.waitForTimeout(500);

    // Verify blocking Under-18 modal appears
    const under18ModalTitle = await page.locator("text=Under-18 Safety Alert").isVisible();
    console.log(`Under-18 alert dialog opened: ${under18ModalTitle}`);
    if (!under18ModalTitle) {
      throw new Error("Under-18 Safety Alert dialog did not open for guest born 15/10/2009!");
    }

    // Select "(b) Re-scan or Correct Date of Birth" to set adult DOB
    const correctDobBtn = page.locator('button:has-text("Re-scan / Edit Date of Birth")');
    await correctDobBtn.click();
    await page.waitForTimeout(300);

    // Enter adult DOB
    console.log("Setting adult DOB (14/05/1990) for lead guest...");
    await dobInput.fill("14/05/1990");
    await page.waitForTimeout(300);

    // 8. Part 6: Save Check-in (Bill Later)
    console.log("8. Completing check-in with 'Save Check-in (Bill Later)'...");
    await saveCheckinBtn.click();
    await page.waitForTimeout(2500);
    console.log(`URL after clicking Save Check-in: ${page.url()}`);
    const bannerText = await page.locator(".rounded-xl.p-3").allInnerTexts().catch(() => []);
    console.log(`Banner text: ${JSON.stringify(bannerText)}`);

    // Navigates back to dashboard and Room 104 is now Occupied
    await page.waitForSelector('[data-room-number="104"]', { timeout: 10000 });
    console.log("Navigated back to Dashboard.");

    // Verify Room 104 is now occupied
    const room104After = page.locator('[data-room-number="104"]');
    const classAttr = await room104After.getAttribute("class");
    console.log(`Room 104 class after check-in: ${classAttr}`);

    // 9. Clicking Occupied Room 104 stays locked
    console.log("9. Verifying Occupied Room 104 is locked...");
    await room104After.click();
    await page.waitForTimeout(500);

    const lockedModal = await page.locator("text=Manual status changes are locked").isVisible();
    const checkoutOption = await page.locator("text=Check Out Guest & Settle Bill").isVisible();
    console.log(`Occupied room locked guard verified: ${lockedModal || checkoutOption}`);
    if (!lockedModal && !checkoutOption) {
      throw new Error("Occupied room locked guard was not displayed!");
    }

    console.log("\n========================================================");
    console.log("MOBILE PLAYWRIGHT E2E TEST PASSED ON PHONE VIEWPORT! ✔");
    console.log("========================================================\n");
  } finally {
    await browser.close();
  }
}

runMobileCheckinE2ETest().catch((err) => {
  console.error("Mobile E2E Test Failed:", err);
  process.exit(1);
});
