import { test, expect } from "@playwright/test";
import express from "express";
import http from "http";
import path from "path";
import { app } from "../apps/api/src/app.js";
import { db } from "../apps/api/src/db/client.js";
import { seedDatabase } from "../apps/api/src/db/seed.js";

const PORT = 4567;
const BASE_URL = `http://localhost:${PORT}`;

let server: http.Server;

test.beforeAll(async () => {
  db.reset();
  await seedDatabase(db, { forceSeedUsers: true });

  // Setup sample room items in catalogue
  db.insertRoomItemCatalogue({
    name: "Extra Bath Towel",
    limit_per_request: 2,
    is_free: true,
    price_paise: 0,
    tax_category: "services",
    is_active: true
  });

  db.insertRoomItemCatalogue({
    name: "Dental Kit",
    limit_per_request: 3,
    is_free: true,
    price_paise: 0,
    tax_category: "services",
    is_active: true
  });

  const serverApp = express();
  serverApp.use(app);

  const distPath = path.resolve(process.cwd(), "apps/web/dist");
  serverApp.use(express.static(distPath));
  serverApp.get("*", (req, res) => {
    res.sendFile(path.join(distPath, "index.html"));
  });

  await new Promise<void>((resolve) => {
    server = serverApp.listen(PORT, () => {
      resolve();
    });
  });
});

test.afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test.describe("Guest Order Flow E2E (Mobile Phone Viewport 390x844)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("1. Full Journey: Browse First -> Add to Cart -> Popup Verification -> Order Placed -> Staff Confirm -> Waiter Accept -> Cook Ready -> Waiter Deliver -> Guest Received & 5-Star Rating", async ({
    page,
    request
  }) => {
    // 1. GUEST OPENS PORTAL: Opens directly on menu, DOES NOT ask for room or name on entry
    await page.goto(`${BASE_URL}/order`, { waitUntil: "networkidle" });

    // Verify brand header and tabs are visible directly
    await expect(page.locator("text=Coastal View")).toBeVisible();
    await expect(page.getByTestId("tab-food")).toBeVisible();
    await expect(page.getByTestId("tab-room-items")).toBeVisible();

    // Verify room input is NOT on screen initially
    await expect(page.getByTestId("guest-room-input")).not.toBeVisible();

    // 2. BROWSE & ADD FOOD ITEM TO CART
    const addFoodBtn = page.locator("button[data-testid^='add-food-']").first();
    await expect(addFoodBtn).toBeVisible();
    await addFoodBtn.click();

    // 3. SWITCH TO ROOM ITEMS TAB & VERIFY ROOM ITEMS CATALOGUE
    await page.getByTestId("tab-room-items").click();
    await expect(page.locator("text=Fresh Bath Towel")).toBeVisible();
    await page.getByTestId("tab-food").click();

    // 4. VERIFY STICKY CART BAR AT BOTTOM (1 item)
    const viewTrayBtn = page.getByTestId("view-tray-btn");
    await expect(viewTrayBtn).toBeVisible();
    await expect(page.locator("text=items in tray")).toBeVisible();

    // 5. OPEN TRAY MODAL
    await viewTrayBtn.click();
    await expect(page.locator("text=Your Order Tray")).toBeVisible();

    // 6. TAP "PLACE ORDER" -> VERIFICATION POPUP APPEARS
    const placeOrderBtn = page.getByTestId("place-order-btn");
    await placeOrderBtn.click();

    // Verify popup asks for ROOM NUMBER, GUEST NAME, and Payment Choice
    await expect(page.getByTestId("guest-room-input")).toBeVisible();
    await expect(page.getByTestId("guest-name-input")).toBeVisible();
    await expect(page.getByTestId("pay-room-bill-btn")).toBeVisible();

    // Fill in room 101 and guest name "Rahul Sen" (lead guest on stay)
    await page.getByTestId("guest-room-input").fill("101");
    await page.getByTestId("guest-name-input").fill("Rahul Sen");
    await page.getByTestId("pay-room-bill-btn").click();

    // Submit order
    await page.getByTestId("submit-order-btn").click();

    // 7. GUEST TRACKER: Automatically transitions to My Orders with tracker card
    await expect(page.getByTestId("tab-my-orders")).toBeVisible();
    const orderCard = page.locator("div[data-testid^='order-card-']").first();
    await expect(orderCard).toBeVisible({ timeout: 10000 });
    await expect(orderCard).toContainText("Received");

    // Fetch the created order from DB for server state progression
    const orders = db.getOrders();
    const guestOrder = orders.find(o => o.room_number === "101" && o.source === "guest_portal");
    expect(guestOrder).toBeDefined();

    // 8. STAFF MANAGER CONFIRMS ORDER
    const manager = db.findUserByEmail("manager@coastalview.local")!;
    const confirmRes = db.confirmGuestOrder(guestOrder!.id, manager.id, manager.full_name, "manager");
    expect(confirmRes.success).toBe(true);

    // 9. WAITER ACCEPTS ORDER (Claims ownership)
    const waiter = db.findUserByEmail("waiter@coastalview.local")!;
    const waiterAcceptRes = db.waiterAcceptOrder(guestOrder!.id, waiter.id, waiter.full_name);
    expect(waiterAcceptRes.success).toBe(true);

    // Verify KOT created for Cook
    const kots = db.getKots();
    const kot = kots.find(k => k.order_id === guestOrder!.id);
    expect(kot).toBeDefined();

    // 10. COOK ACCEPTS & MARKS READY
    const cook = db.findUserByEmail("cook@coastalview.local")!;
    db.acceptKot(kot!.id, cook.id, cook.full_name);
    db.markKotReady(kot!.id);

    // 11. WAITER PICKS UP & DELIVERS
    db.markOrderPickup(guestOrder!.id, waiter.id, waiter.full_name);
    const deliverRes = db.markOrderDeliveredAndPostFolio(guestOrder!.id, waiter.id, waiter.full_name, "waiter");
    expect(deliverRes.success).toBe(true);

    // 12. GUEST TRACKER UPDATES TO "DELIVERED" & RATING
    // Reload/poll tracker on phone screen
    await page.waitForTimeout(4000); // Wait for poller to catch status
    await expect(orderCard).toContainText("Delivered");

    // Guest taps "Received"
    const markReceivedBtn = orderCard.locator("button:has-text('Received')");
    await expect(markReceivedBtn).toBeVisible();
    await markReceivedBtn.click();

    // Rating modal appears
    await expect(page.locator("text=Rate Your Experience")).toBeVisible();
    await page.locator("textarea").fill("Wonderful food and lightning-fast service!");
    await page.locator("button:has-text('Submit Rating')").click();

    // Rating saved
    await page.waitForTimeout(1000);
    const updatedOrder = db.findOrderById(guestOrder!.id);
    expect(updatedOrder?.guest_rating).toBe(5);
  });

  test("2. Staff Hold Flow: Order -> Hold with Reason -> Guest Tracker Shows Hold -> Confirm -> Done", async ({
    page
  }) => {
    // 1. Guest places order
    await page.goto(`${BASE_URL}/order`, { waitUntil: "networkidle" });
    const addFoodBtn = page.locator("button[data-testid^='add-food-']").first();
    await addFoodBtn.click();

    await page.getByTestId("view-tray-btn").click();
    await page.getByTestId("place-order-btn").click();

    await page.getByTestId("guest-room-input").fill("101");
    await page.getByTestId("guest-name-input").fill("Rahul Sen");
    await page.getByTestId("submit-order-btn").click();

    const orderCard = page.locator("div[data-testid^='order-card-']").first();
    await expect(orderCard).toBeVisible({ timeout: 10000 });

    const orders = db.getOrders();
    const guestOrder = orders.filter(o => o.room_number === "101").slice(-1)[0];
    expect(guestOrder).toBeDefined();

    // 2. Manager puts on Hold
    const manager = db.findUserByEmail("manager@coastalview.local")!;
    const holdUntil = new Date(Date.now() + 10 * 60000).toISOString();
    const holdRes = db.holdGuestOrder(guestOrder.id, manager.id, manager.full_name, "manager", "Kitchen busy", holdUntil, true);
    expect(holdRes.success).toBe(true);

    // 3. Guest tracker shows Hold notice with reason
    await page.waitForTimeout(4000);
    await expect(orderCard).toContainText("On Hold");
    await expect(orderCard).toContainText("Kitchen busy");

    // 4. Manager confirms from On Hold
    const confirmRes = db.confirmGuestOrder(guestOrder.id, manager.id, manager.full_name, "manager");
    expect(confirmRes.success).toBe(true);
    expect(confirmRes.order?.status).toBe("confirmed");
  });

  test("3. Staff Cancel Flow: Order -> Cancel with Reason -> Guest Tracker Shows Cancelled Reason", async ({
    page
  }) => {
    // 1. Guest places order
    await page.goto(`${BASE_URL}/order`, { waitUntil: "networkidle" });
    const addFoodBtn = page.locator("button[data-testid^='add-food-']").first();
    await addFoodBtn.click();

    await page.getByTestId("view-tray-btn").click();
    await page.getByTestId("place-order-btn").click();

    await page.getByTestId("guest-room-input").fill("101");
    await page.getByTestId("guest-name-input").fill("Rahul Sen");
    await page.getByTestId("submit-order-btn").click();

    const orderCard = page.locator("div[data-testid^='order-card-']").first();
    await expect(orderCard).toBeVisible({ timeout: 10000 });

    const orders = db.getOrders();
    const guestOrder = orders.filter(o => o.room_number === "101").slice(-1)[0];

    // 2. Manager cancels order
    const manager = db.findUserByEmail("manager@coastalview.local")!;
    const cancelRes = db.cancelGuestOrder(
      guestOrder.id,
      manager.id,
      manager.full_name,
      "manager",
      "Item is sold out tonight. Please try another selection.",
      true
    );
    expect(cancelRes.success).toBe(true);

    // 3. Guest tracker shows Cancelled with staff reason
    await page.waitForTimeout(4000);
    await expect(orderCard).toContainText("Cancelled");
    await expect(orderCard).toContainText("Item is sold out tonight");
  });
});
