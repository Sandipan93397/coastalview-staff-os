import { test, expect } from "@playwright/test";

const ARTIFACT_DIR = "C:/Users/Suman chatterjee/.gemini/antigravity/brain/8b47c15a-63fd-42f3-bc63-1ff086b6d11d";

test.describe("Check-Out Date on Check-In & Check-Out Reminders E2E", () => {
  test("Desktop (1280x800): Check-in stay dates, quick buttons, Dashboard vacate badges & Settings tab", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });

    // 1. Login as manager (has access to check-in, dashboard, AND settings)
    await page.goto("http://localhost:5173/login");
    await page.getByPlaceholder("Enter your username, mobile or email").fill("manager@coastalview.local");
    await page.getByPlaceholder("Enter your password").fill("Manager@123456");
    await page.getByRole("button", { name: "Sign In" }).click();
    await page.waitForURL("http://localhost:5173/");

    // 2. Verify Dashboard KPI cards & Going to Vacate badges
    await expect(page.getByText("Departures Today")).toBeVisible();
    await expect(page.getByText("Overdue")).toBeVisible();
    await expect(page.getByText("Going to Vacate Rooms")).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/dashboard-vacate-desktop.png`, fullPage: false });

    // 3. Navigate to Check-In page
    await page.goto("http://localhost:5173/checkin");
    await page.waitForSelector('text="Stay Schedule & Stay Length"');

    // Room picker modal auto-opens on empty check-in; select first available room and confirm
    const availBtn = page.locator('button:has-text("AVAILABLE")').first();
    await availBtn.waitFor({ state: "visible", timeout: 10000 });
    await availBtn.click();
    await page.locator('button:has-text("Confirm")').click();

    // Verify Stay Schedule card is rendered
    await expect(page.getByText("Stay Schedule & Stay Length")).toBeVisible();
    await expect(page.getByText("+1 Night")).toBeVisible();
    await expect(page.getByText("+2 Nights")).toBeVisible();
    await expect(page.getByText("+1 Week")).toBeVisible();

    // Verify nights input starts at 1, click +2 Nights and verify it becomes 3
    const nightsInput = page.locator('input[type="number"]').first();
    await expect(nightsInput).toHaveValue("1");
    await page.click('button:has-text("+2 Nights")');
    await expect(nightsInput).toHaveValue("3");

    await page.screenshot({ path: `${ARTIFACT_DIR}/checkin-stay-dates-desktop.png`, fullPage: false });

    // 4. Navigate to Settings > Check-out & Reminders
    await page.goto("http://localhost:5173/settings");
    await page.click('button:has-text("Check-out & Reminders")');
    await expect(page.getByText("Standard Stay Timing & Policies")).toBeVisible();
    await expect(page.getByText("Guest Check-Out Reminder Schedule & Templates")).toBeVisible();

    // Click Preview EN
    await page.locator('button:has-text("Preview EN")').first().click();
    await expect(page.getByText("Sample Preview (Step 1")).toBeVisible();

    await page.screenshot({ path: `${ARTIFACT_DIR}/settings-checkout-reminders-desktop.png`, fullPage: false });
  });

  test("Mobile (375x667): Check-in stay dates responsive layout", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });

    await page.goto("http://localhost:5173/login");
    await page.getByPlaceholder("Enter your username, mobile or email").fill("reception@coastalview.local");
    await page.getByPlaceholder("Enter your password").fill("Staff@123456");
    await page.getByRole("button", { name: "Sign In" }).click();
    await page.waitForURL("http://localhost:5173/");

    await page.goto("http://localhost:5173/checkin");
    await page.waitForSelector('text="Stay Schedule & Stay Length"');
    const availBtn = page.locator('button:has-text("AVAILABLE")').first();
    await availBtn.waitFor({ state: "visible", timeout: 10000 });
    await availBtn.click();
    await page.locator('button:has-text("Confirm")').click();

    await expect(page.getByText("Stay Schedule & Stay Length")).toBeVisible();
    await page.screenshot({ path: `${ARTIFACT_DIR}/checkin-stay-dates-mobile.png`, fullPage: false });
  });
});
