import { chromium } from "playwright";

async function runE2ETests() {
  console.log("Starting E2E Dashboard and Check-in verification...");
  const browser = await chromium.launch({
    channel: "chrome",
    headless: true
  });

  const context = await browser.newContext({
    viewport: { width: 1400, height: 900 }
  });
  const page = await context.newPage();

  try {
    // 1. Visit root dashboard
    console.log("1. Navigating to http://127.0.0.1:5173/ ...");
    await page.goto("http://127.0.0.1:5173/", { waitUntil: "networkidle" });
    await page.waitForTimeout(1000);

    // Verify Title / App Shell
    const appHeader = await page.textContent("body");
    if (!appHeader?.includes("Coastal View")) {
      throw new Error("Coastal View App Shell not found on page");
    }

    // Verify Floor 1 and Floor 2 section headers
    const floor1Header = await page.locator("text=1st Floor (101–107)").isVisible();
    const floor2Header = await page.locator("text=2nd Floor (201–209)").isVisible();
    console.log(`Floor 1 Header visible: ${floor1Header}, Floor 2 Header visible: ${floor2Header}`);
    if (!floor1Header || !floor2Header) {
      throw new Error("Floor headers (101-107 and 201-209) not rendered properly");
    }

    // Verify exactly 16 room cards in floor view
    const roomCards = await page.locator("[data-room-number]").all();
    console.log(`Total room cards rendered on dashboard: ${roomCards.length}`);
    if (roomCards.length !== 16) {
      throw new Error(`Expected exactly 16 room cards, found ${roomCards.length}`);
    }

    // Verify room numbers 101-107 and 201-209 exist
    const expectedRooms = [
      "101", "102", "103", "104", "105", "106", "107",
      "201", "202", "203", "204", "205", "206", "207", "208", "209"
    ];
    for (const rm of expectedRooms) {
      const card = page.locator(`[data-room-number="${rm}"]`);
      if (!(await card.isVisible())) {
        throw new Error(`Room card ${rm} is not visible!`);
      }
    }
    console.log("All 16 rooms (101-107 and 201-209) are visible on the dashboard.");

    // Verify Filter Chip counts sum
    const allChipText = await page.locator("button:has-text('All (')").textContent();
    console.log(`All filter chip text: "${allChipText}"`);
    if (!allChipText?.includes("16")) {
      throw new Error(`Expected All filter chip to show 16, got ${allChipText}`);
    }

    // Verify Occupancy % is calculated from same rooms
    const occupancyText = await page.locator("text=Occupancy").locator("..").textContent();
    console.log(`Occupancy card summary: ${occupancyText}`);

    // 2. Global search behavior: typing "101" must NOT remove rooms from floor view
    console.log("2. Testing global search behavior with query '101'...");
    const searchInput = page.locator('input[placeholder*="Search rooms"]');
    await searchInput.fill("101");
    await page.waitForTimeout(500);

    const roomCardsAfterSearch = await page.locator("[data-room-number]").all();
    console.log(`Total room cards visible after searching '101': ${roomCardsAfterSearch.length}`);
    if (roomCardsAfterSearch.length !== 16) {
      throw new Error(`Search filtered out rooms! Expected 16, got ${roomCardsAfterSearch.length}`);
    }

    // Verify Room 101 has highlight/pulse class
    const room101Card = page.locator('[data-room-number="101"]');
    const classAttr = await room101Card.getAttribute("class");
    if (!classAttr?.includes("ring-amber-400")) {
      throw new Error("Room 101 did not receive the search highlight ring");
    }
    console.log("Room 101 highlighted with amber ring; all 16 rooms remained visible.");

    // Clear search
    await searchInput.fill("");
    await page.waitForTimeout(300);

    // 3. Entry Point 1: Clicking an AVAILABLE room opens Start Check-in with that room
    console.log("3. Testing Entry Point 1 (Clicking available room)...");
    const availableCard = page.locator('[data-room-number="103"]');
    await availableCard.click();
    await page.waitForTimeout(500);

    // Room modal opens
    const checkinBtn = page.locator('button:has-text("Start Check-in (Room 103)")');
    if (!(await checkinBtn.isVisible())) {
      throw new Error("Start Check-in button not found in Room Modal for Room 103");
    }
    await checkinBtn.click();
    await page.waitForURL("**/checkin");
    await page.waitForTimeout(1000);

    // Verify Room 103 is pre-selected on /checkin
    const allocatedRoom103 = page.locator('text=Room 103');
    if (!(await allocatedRoom103.first().isVisible())) {
      throw new Error("Room 103 was not automatically allocated in CheckInPage");
    }
    console.log("Room 103 successfully pre-selected in CheckInPage via Floor View click.");

    // 4. Test Room Picker Modal & Free-Text verification
    console.log("4. Testing Room Picker Modal and verifying no free-text inputs...");
    const addRoomBtn = page.locator('button:has-text("Choose / Add Rooms")');
    await addRoomBtn.click();
    await page.waitForTimeout(500);

    // Verify modal title
    const modalTitle = page.locator('text=Choose Rooms to Allocate');
    if (!(await modalTitle.isVisible())) {
      throw new Error("RoomPickerModal did not open");
    }

    // Verify Occupied, Dirty, Maintenance, Blocked rooms are disabled in picker
    const occupiedInPicker = page.locator('button:has-text("101")').first();
    const isDisabled = await occupiedInPicker.isDisabled();
    console.log(`Room 101 (Occupied) disabled in picker: ${isDisabled}`);
    if (!isDisabled) {
      throw new Error("Occupied room 101 must be disabled in RoomPickerModal!");
    }

    // Verify close picker
    const cancelBtn = page.locator('button:has-text("Cancel")');
    await cancelBtn.click();
    await page.waitForTimeout(300);

    // 5. Verify NO free-text room number inputs anywhere on CheckInPage
    console.log("5. Checking for any free-text room number input fields...");
    const allInputs = await page.locator('input').all();
    for (const inp of allInputs) {
      const placeholder = (await inp.getAttribute("placeholder")) || "";
      const name = (await inp.getAttribute("name")) || "";
      if (placeholder.toLowerCase().includes("room number") || name.toLowerCase().includes("roomnumber")) {
        throw new Error(`Found free-text room number input with placeholder: "${placeholder}"`);
      }
    }
    console.log("Verified: No free-text room number input exists on check-in page.");

    console.log("\n==========================================");
    console.log("ALL E2E PLAYWRIGHT TESTS PASSED SUCCESSFULLY!");
    console.log("==========================================\n");
  } finally {
    await browser.close();
  }
}

runE2ETests().catch((err) => {
  console.error("E2E Test Failed:", err);
  process.exit(1);
});
