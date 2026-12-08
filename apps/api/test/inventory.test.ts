import { describe, it, expect, beforeAll, vi, afterEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db, MemoryDbClient } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { ensureInventorySeeded } from "../src/modules/inventory/inventory.seed.js";
import {
  appendStockLedger,
  computeMenuAvailability,
  consumeOrderStock,
  deductRoomItemOnDelivery,
  getIngredientStockSummary,
  releaseOrderStock,
  reserveOrderStock
} from "../src/modules/inventory/inventory.engine.js";
import { reconcileInventoryAlerts } from "../src/modules/inventory/inventory.alerts.js";
import { toBaseUnitInteger } from "../src/modules/inventory/inventory.units.js";

describe("Inventory Management (Recipe-Based Stock & Automatic Sold-Out)", () => {
  let ownerCookie: string[];
  let managerCookie: string[];
  let leadCookCookie: string[];
  let cookCookie: string[];
  let waiterCookie: string[];
  let housekeepingCookie: string[];
  let receptionCookie: string[];

  let chickenId = "";
  let paneerId = "";
  let chilliChickenMenuId = "";
  let chickenFriedRiceId = "";
  let plainRiceId = "";
  let sandwichId = "";
  let sandwichChickenVariantId = "";
  let sandwichVegVariantId = "";
  let pomfretMenuId = "";
  let pomfretIngId = "";

  async function loginAs(email: string, password: string): Promise<string[]> {
    const res = await request(app).post("/api/v1/auth/login").send({ email, password });
    expect(res.status).toBe(200);
    return res.headers["set-cookie"];
  }

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });
    ensureInventorySeeded(db, { seedWorkedExample: true });

    // Ensure cook@coastalview.local is marked lead_cook = true and cook2 is regular cook
    const leadCookUser = db.findUserByEmail("cook@coastalview.local");
    if (leadCookUser) leadCookUser.lead_cook = true;

    const cookRole = db.getRoles().find(r => r.name === "cook")!;
    const { hashPassword } = await import("../src/utils/password.js");
    if (!db.findUserByEmail("cook2@coastalview.local")) {
      await db.createUser({
        username: "cook2",
        email: "cook2@coastalview.local",
        full_name: "Helper Cook",
        role_id: cookRole.id,
        lead_cook: false,
        password_hash: await hashPassword("Staff@123456"),
        must_change_password: false,
        require_2fa_setup: false
      });
    }

    // Ensure menu items exist for tests
    let cat = db.getMenuCategories(false)[0];
    if (!cat) {
      cat = db.createMenuCategory({ name: "Non Veg", code: "non-veg", station: "kitchen", sort_order: 1 });
    }
    const ensureMenu = (code: string, name: string, pricePaise: number, byWeight = false) => {
      let item = db.data.menuItems.find(m => m.code === code);
      if (!item) {
        item = {
          id: `item_${code.replace(/[^a-z0-9]/gi, "_")}`,
          code,
          category_id: cat.id,
          name,
          is_veg: false,
          diet: "N",
          price_paise: pricePaise,
          tax_percent: 5,
          is_sold_out: false,
          prep_time_minutes: 15,
          by_weight: byWeight,
          is_active: true
        };
        db.data.menuItems.push(item);
      }
      return item;
    };

    chilliChickenMenuId = ensureMenu("chicken-chilly-manchurian-garlic", "Chilli Chicken", 20000).id;
    chickenFriedRiceId = ensureMenu("chicken-fried-rice", "Chicken Fried Rice", 15000).id;
    plainRiceId = ensureMenu("rice-plain", "Rice (Plain)", 7000).id;
    sandwichId = ensureMenu("sandwich", "Sandwich", 8000).id;
    pomfretMenuId = ensureMenu("pomfret-weight", "Pomfret (By Weight)", 25000, true).id;

    // Variants on Sandwich (use seeded variant IDs if present)
    if (!db.data.menuVariants?.some(v => v.item_id === sandwichId)) {
      db.data.menuVariants!.push(
        { id: "var_sw_veg", item_id: sandwichId, code: "sandwich-veg", name: "Veg", price_paise: 8000, diet: "V", is_active: true, sort_order: 1 },
        { id: "var_sw_chk", item_id: sandwichId, code: "sandwich-chicken", name: "Chicken", price_paise: 12000, diet: "N", is_active: true, sort_order: 2 }
      );
    }
    sandwichVegVariantId = db.data.menuVariants!.find(v => v.item_id === sandwichId && v.name.toLowerCase().includes("veg"))!.id;
    sandwichChickenVariantId = db.data.menuVariants!.find(v => v.item_id === sandwichId && v.name.toLowerCase().includes("chicken"))!.id;

    // Re-seed so Chilli Chicken CONFIRM recipe binds to chilliChickenMenuId
    db.data.recipes = [];
    db.data.recipeVersions = [];
    db.data.recipeLines = [];
    ensureInventorySeeded(db, { seedWorkedExample: true });

    chickenId = db.data.inventoryItems!.find(i => i.code === "ing-chicken-raw")!.id;
    paneerId = db.data.inventoryItems!.find(i => i.code === "ing-paneer")!.id;
    pomfretIngId = db.data.inventoryItems!.find(i => i.code === "ing-pomfret")!.id;

    ownerCookie = await loginAs("owner@coastalview.local", "Owner@123456");
    managerCookie = await loginAs("manager@coastalview.local", "Manager@123456");
    leadCookCookie = await loginAs("cook@coastalview.local", "Staff@123456");
    cookCookie = await loginAs("cook2@coastalview.local", "Staff@123456");
    waiterCookie = await loginAs("waiter@coastalview.local", "Staff@123456");
    housekeepingCookie = await loginAs("housekeeping@coastalview.local", "Staff@123456");
    receptionCookie = await loginAs("reception@coastalview.local", "Staff@123456");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("1. WORKED EXAMPLE (Automated Acceptance Test)", () => {
    it("executes the complete 2kg -> 8 plates -> sold out -> override -> 1kg restock cycle", async () => {
      // Also link Chicken Fried Rice to 250g Chicken (raw) to verify shared ingredient behavior
      const recRes = await request(app)
        .post("/api/v1/inventory/recipes")
        .set("Cookie", managerCookie)
        .send({
          menuItemId: chickenFriedRiceId,
          lines: [{ inventoryItemId: chickenId, quantity: 250, unit: "g" }]
        });
      expect(recRes.status).toBe(201);

      // Step 1: Buy 2 kg Chicken (raw)
      const buyRes = await request(app)
        .post("/api/v1/inventory/purchases")
        .set("Cookie", managerCookie)
        .send({
          receiptDate: "2026-12-04",
          paymentStatus: "paid",
          lines: [{ inventoryItemId: chickenId, quantity: 2, unit: "kg", unitPricePaise: 24000 }]
        });
      expect(buyRes.status).toBe(201);

      // Verify 8 plates available for Chilli Chicken and Chicken Fried Rice
      const availRes = await request(app)
        .get("/api/v1/inventory/availability")
        .set("Cookie", managerCookie);
      expect(availRes.status).toBe(200);
      const chilli = availRes.body.dishes.find((d: any) => d.menuItemId === chilliChickenMenuId && !d.variantId);
      const friedRice = availRes.body.dishes.find((d: any) => d.menuItemId === chickenFriedRiceId && !d.variantId);
      expect(chilli.portionsAvailable).toBe(8);
      expect(friedRice.portionsAvailable).toBe(8);
      expect(chilli.effectiveSoldOut).toBe(false);

      // Step 2: Place 8 confirmed orders of 1 plate each
      for (let i = 1; i <= 8; i++) {
        const ordRes = await request(app)
          .post("/api/v1/orders")
          .set("Cookie", waiterCookie)
          .send({
            targetType: "takeaway",
            items: [{ menuItemId: chilliChickenMenuId, quantity: 1 }]
          });
        expect(ordRes.status).toBe(201);
      }

      // After 8th: chicken available is 0, portions 0, 1 "Out of stock: Chicken (raw)" alert, sold out everywhere
      const summaryAfter8 = getIngredientStockSummary(db, chickenId);
      expect(summaryAfter8.availableBase).toBe(0);

      const outAlarms = db.getAlarms().filter(a => a.title.includes("Out of stock: Chicken (raw)"));
      expect(outAlarms.length).toBe(1);
      expect(outAlarms[0].description).toContain("Chilly Chicken");
      expect(outAlarms[0].description).toContain("Chicken Fried Rice");

      // POS menu & Guest Portal menu both show auto-sold-out
      const posMenu = await request(app).get("/api/v1/orders/menu").set("Cookie", waiterCookie);
      const posChilli = posMenu.body.items.find((m: any) => m.id === chilliChickenMenuId);
      const posFriedRice = posMenu.body.items.find((m: any) => m.id === chickenFriedRiceId);
      expect(posChilli.isSoldOut).toBe(true);
      expect(posFriedRice.isSoldOut).toBe(true);

      const guestMenu = await request(app).get("/api/v1/guest/menu");
      const guestChilli = guestMenu.body.items.find((m: any) => m.id === chilliChickenMenuId);
      expect(guestChilli.isSoldOut).toBe(true);
      expect(guestChilli.guestAvailabilityBadge).toBe("Back soon");
      // Guests NEVER see exact stock figures
      expect(guestChilli.portionsAvailable).toBeUndefined();

      // Step 3: 9th order is blocked (409)
      const ord9Blocked = await request(app)
        .post("/api/v1/orders")
        .set("Cookie", waiterCookie)
        .send({
          targetType: "takeaway",
          items: [{ menuItemId: chilliChickenMenuId, quantity: 1 }]
        });
      expect(ord9Blocked.status).toBe(409);
      expect(ord9Blocked.body.code).toBe("INSUFFICIENT_STOCK");

      // Manager override works with a reason and records negative stock
      const ord9Override = await request(app)
        .post("/api/v1/orders")
        .set("Cookie", managerCookie)
        .send({
          targetType: "takeaway",
          items: [{ menuItemId: chilliChickenMenuId, quantity: 1 }],
          overrideReason: "VIP guest promise"
        });
      expect(ord9Override.status).toBe(201);
      expect(getIngredientStockSummary(db, chickenId).availableBase).toBe(-250);

      // Step 4: Buy 1.25 kg more (to clear -250g override and leave 1 kg = 4 plates)
      const restockRes = await request(app)
        .post("/api/v1/inventory/purchases")
        .set("Cookie", managerCookie)
        .send({
          receiptDate: "2026-12-04",
          paymentStatus: "paid",
          lines: [{ inventoryItemId: chickenId, quantity: 1.25, unit: "kg", unitPricePaise: 24000 }]
        });
      expect(restockRes.status).toBe(201);

      const availRestocked = await request(app).get("/api/v1/inventory/availability").set("Cookie", managerCookie);
      const chilliRestocked = availRestocked.body.dishes.find((d: any) => d.menuItemId === chilliChickenMenuId && !d.variantId);
      expect(chilliRestocked.portionsAvailable).toBe(4);
      expect(chilliRestocked.effectiveSoldOut).toBe(false);

      // Alert re-armed (state === "ok")
      const alertRec = db.data.inventoryAlerts?.find(a => a.inventory_item_id === chickenId && a.alert_type === "out_of_stock");
      expect(alertRec?.state).toBe("ok");
    });
  });

  describe("2. Concurrency & Multi-Item Aggregation", () => {
    it("allows only 1 of 2 simultaneous orders for the last plate and prevents oversell across 20 parallel orders", async () => {
      // Clear ledger/reservations for clean test
      db.data.stockLedger = [];
      db.data.stockReservations = [];
      db.data.inventoryAlerts = [];

      // Add 250g chicken (exactly 1 plate)
      appendStockLedger(db, {
        inventory_item_id: chickenId,
        location_id: "main_store",
        entry_type: "opening",
        quantity_base: 250,
        cost_per_base_paise: 24,
        total_cost_paise: 6000,
        is_override: false
      });

      const [r1, r2] = await Promise.all([
        request(app).post("/api/v1/orders").set("Cookie", waiterCookie).send({ targetType: "takeaway", items: [{ menuItemId: chilliChickenMenuId, quantity: 1 }] }),
        request(app).post("/api/v1/orders").set("Cookie", waiterCookie).send({ targetType: "takeaway", items: [{ menuItemId: chilliChickenMenuId, quantity: 1 }] })
      ]);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([201, 409]);

      // Reset to 1000g (4 plates) and fire 20 parallel orders
      db.data.stockLedger = [];
      db.data.stockReservations = [];
      appendStockLedger(db, {
        inventory_item_id: chickenId,
        location_id: "main_store",
        entry_type: "opening",
        quantity_base: 1000,
        cost_per_base_paise: 24,
        total_cost_paise: 24000,
        is_override: false
      });

      const batch = await Promise.all(
        Array.from({ length: 20 }, () =>
          request(app).post("/api/v1/orders").set("Cookie", waiterCookie).send({ targetType: "takeaway", items: [{ menuItemId: chilliChickenMenuId, quantity: 1 }] })
        )
      );
      expect(batch.filter(r => r.status === 201).length).toBe(4);
      expect(batch.filter(r => r.status === 409).length).toBe(16);
      expect(getIngredientStockSummary(db, chickenId).availableBase).toBe(0);

      // Multi-item order sharing Chicken checked in total (add 250g -> 1 plate total, order 1 Chilli Chicken + 1 Chicken Fried Rice = 500g -> must fail)
      appendStockLedger(db, {
        inventory_item_id: chickenId,
        location_id: "main_store",
        entry_type: "opening",
        quantity_base: 250,
        cost_per_base_paise: 24,
        total_cost_paise: 6000,
        is_override: false
      });
      const multiFail = await request(app)
        .post("/api/v1/orders")
        .set("Cookie", waiterCookie)
        .send({
          targetType: "takeaway",
          items: [
            { menuItemId: chilliChickenMenuId, quantity: 1 },
            { menuItemId: chickenFriedRiceId, quantity: 1 }
          ]
        });
      expect(multiFail.status).toBe(409);
    });
  });

  describe("3. Reserve, Consume, Release, Limiting Ingredient & Variants", () => {
    it("reports limiting ingredient, handles reserve/consume/release lifecycle, and supports variants & weight items", async () => {
      db.data.stockLedger = [];
      db.data.stockReservations = [];
      db.data.inventoryAlerts = [];

      // Recipe with 2 ingredients: Chicken 250g + Paneer 100g
      await request(app)
        .post("/api/v1/inventory/recipes")
        .set("Cookie", managerCookie)
        .send({
          menuItemId: chickenFriedRiceId,
          lines: [
            { inventoryItemId: chickenId, quantity: 250, unit: "g" },
            { inventoryItemId: paneerId, quantity: 100, unit: "g" }
          ]
        });

      // 2000g Chicken (8 plates), 200g Paneer (2 plates) -> limited by Paneer
      appendStockLedger(db, { inventory_item_id: chickenId, location_id: "main_store", entry_type: "opening", quantity_base: 2000, cost_per_base_paise: 24, total_cost_paise: 48000, is_override: false });
      appendStockLedger(db, { inventory_item_id: paneerId, location_id: "main_store", entry_type: "opening", quantity_base: 200, cost_per_base_paise: 30, total_cost_paise: 6000, is_override: false });

      const avail = computeMenuAvailability(db);
      const fr = avail.dishes.find(d => d.menuItemId === chickenFriedRiceId && !d.variantId)!;
      expect(fr.portionsAvailable).toBe(2);
      expect(fr.limitingIngredientName).toBe("Paneer");

      // Dish with no recipe is never auto-sold-out
      const plain = avail.dishes.find(d => d.menuItemId === plainRiceId && !d.variantId)!;
      expect(plain.hasRecipe).toBe(false);
      expect(plain.effectiveSoldOut).toBe(false);
      expect(avail.dishesWithNoRecipe.some(d => d.menuItemId === plainRiceId)).toBe(true);

      // Variant recipes: Sandwich (Chicken) uses 100g Chicken, Sandwich (Veg) has no chicken
      await request(app).post("/api/v1/inventory/recipes").set("Cookie", managerCookie).send({
        menuItemId: sandwichId,
        variantId: sandwichChickenVariantId,
        lines: [{ inventoryItemId: chickenId, quantity: 100, unit: "g" }]
      });
      const availVar = computeMenuAvailability(db);
      const swChk = availVar.dishes.find(d => d.menuItemId === sandwichId && d.variantId === sandwichChickenVariantId)!;
      expect(swChk.portionsAvailable).toBe(20);

      // Weight-based item deducts ordered weight directly
      await request(app).post("/api/v1/inventory/recipes").set("Cookie", managerCookie).send({
        menuItemId: pomfretMenuId,
        lines: [{ inventoryItemId: pomfretIngId, quantity: 1000, unit: "g" }]
      });
      appendStockLedger(db, { inventory_item_id: pomfretIngId, location_id: "main_store", entry_type: "opening", quantity_base: 1500, cost_per_base_paise: 80, total_cost_paise: 120000, is_override: false });

      const weightOrd = await request(app)
        .post("/api/v1/orders")
        .set("Cookie", waiterCookie)
        .send({ targetType: "takeaway", items: [{ menuItemId: pomfretMenuId, quantity: 1, weightGrams: 600 }] });
      expect(weightOrd.status).toBe(201);
      expect(getIngredientStockSummary(db, pomfretIngId).availableBase).toBe(900);

      // Release reservation on cancel before consumption
      releaseOrderStock(db, weightOrd.body.order.id, "guest_changed_mind");
      expect(getIngredientStockSummary(db, pomfretIngId).availableBase).toBe(1500);

      // Consume on Preparing
      const resvOrd = reserveOrderStock(db, { orderId: "ord_test_consume", lines: [{ menuItemId: pomfretMenuId, itemName: "Pomfret", quantity: 1, weightGrams: 500 }] });
      expect(resvOrd.reservedCount).toBe(1);
      expect(getIngredientStockSummary(db, pomfretIngId).availableBase).toBe(1000);
      consumeOrderStock(db, { orderId: "ord_test_consume", userId: "cook_1" });
      expect(getIngredientStockSummary(db, pomfretIngId).onHandBase).toBe(1000);
      expect(getIngredientStockSummary(db, pomfretIngId).reservedBase).toBe(0);

      // Room item deduction on delivery
      const towel = db.data.inventoryItems!.find(i => i.code === "room-towel")!;
      appendStockLedger(db, { inventory_item_id: towel.id, location_id: "main_store", entry_type: "opening", quantity_base: 10, cost_per_base_paise: 0, total_cost_paise: 0, is_override: false });
      expect(deductRoomItemOnDelivery(db, { roomItemName: "Towel", quantity: 2, referenceId: "hk_1" })).toBe(true);
      expect(getIngredientStockSummary(db, towel.id).onHandBase).toBe(8);
    });
  });

  describe("4. Units, Integer Rounding (1000+ orders), Alerts Hysteresis & Offline Sync", () => {
    it("has zero floating-point drift over 1,000 orders and enforces alert hysteresis + offline idempotency", async () => {
      const eggs = db.data.inventoryItems!.find(i => i.code === "ing-eggs")!;
      expect(toBaseUnitInteger(2, "tray", eggs)).toBe(60);
      expect(toBaseUnitInteger(3, "dozen", eggs)).toBe(36);

      // 1,000 orders x 125g = 125,000g exact integer arithmetic
      db.data.stockLedger = [];
      db.data.stockReservations = [];
      appendStockLedger(db, { inventory_item_id: chickenId, location_id: "main_store", entry_type: "opening", quantity_base: 250000, cost_per_base_paise: 24, total_cost_paise: 6000000, is_override: false });
      for (let i = 0; i < 1000; i++) {
        appendStockLedger(db, { inventory_item_id: chickenId, location_id: "main_store", entry_type: "consumption", quantity_base: -125, cost_per_base_paise: 24, total_cost_paise: 3000, is_override: false });
      }
      expect(getIngredientStockSummary(db, chickenId).onHandBase).toBe(125000);
      expect(Number.isInteger(getIngredientStockSummary(db, chickenId).onHandBase)).toBe(true);

      // Append-only ledger: records are frozen
      expect(Object.isFrozen(db.data.stockLedger[0])).toBe(true);

      // Alert hysteresis with fake timers
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-04T10:00:00.000Z"));
      db.data.inventoryAlerts = [];
      const chickenRec = db.data.inventoryItems!.find(i => i.id === chickenId)!;
      chickenRec.reorder_level_base = 1000; // 1 kg
      // Drop stock to 800g -> low_stock alert fires once
      appendStockLedger(db, { inventory_item_id: chickenId, location_id: "main_store", entry_type: "consumption", quantity_base: -124200, cost_per_base_paise: 24, total_cost_paise: 0, is_override: false });
      const alert1 = reconcileInventoryAlerts(db, Date.now());
      expect(alert1.newLowStockItems).toContain("Chicken (raw)");
      // Second reconcile at same level does NOT duplicate
      const alert2 = reconcileInventoryAlerts(db, Date.now() + 60_000);
      expect(alert2.newLowStockItems).not.toContain("Chicken (raw)");

      // Offline stock count syncs once without duplicates
      const cntRes = await request(app).post("/api/v1/inventory/counts").set("Cookie", leadCookCookie).send({ notes: "Shift end" });
      expect(cntRes.status).toBe(201);
      const countId = cntRes.body.count.id;
      const key = "offline-sync-key-001";
      const l1 = await request(app).post(`/api/v1/inventory/counts/${countId}/lines`).set("Cookie", leadCookCookie).send({ inventoryItemId: chickenId, countedBase: 750, idempotencyKey: key });
      const l2 = await request(app).post(`/api/v1/inventory/counts/${countId}/lines`).set("Cookie", leadCookCookie).send({ inventoryItemId: chickenId, countedBase: 750, idempotencyKey: key });
      expect(l1.status).toBe(201);
      expect(l2.status).toBe(200);
      expect(l2.body.deduplicated).toBe(true);
    });
  });

  describe("5. RBAC Enforcement Across All Roles", () => {
    it("enforces server-side RBAC on every role", async () => {
      // Waiter, Housekeeping, Reception, non-lead Cook -> 403 on inventory
      expect((await request(app).get("/api/v1/inventory/items").set("Cookie", waiterCookie)).status).toBe(403);
      expect((await request(app).get("/api/v1/inventory/items").set("Cookie", housekeepingCookie)).status).toBe(403);
      expect((await request(app).get("/api/v1/inventory/items").set("Cookie", receptionCookie)).status).toBe(403);
      expect((await request(app).get("/api/v1/inventory/items").set("Cookie", cookCookie)).status).toBe(403);

      // Lead cook -> 200 on items (with costs hidden), 403 on recipes/settings/reports
      const lcItems = await request(app).get("/api/v1/inventory/items").set("Cookie", leadCookCookie);
      expect(lcItems.status).toBe(200);
      expect(lcItems.body.items[0].stockValuePaise).toBe(0);
      expect((await request(app).post("/api/v1/inventory/recipes").set("Cookie", leadCookCookie).send({ menuItemId: plainRiceId, lines: [] })).status).toBe(403);
      expect((await request(app).patch("/api/v1/inventory/settings").set("Cookie", leadCookCookie).send({ portionAlertLevel: 5 })).status).toBe(403);
      expect((await request(app).get("/api/v1/inventory/reports").set("Cookie", leadCookCookie)).status).toBe(403);

      // Owner & Manager -> 200 on all
      expect((await request(app).get("/api/v1/inventory/reports").set("Cookie", ownerCookie)).status).toBe(200);
      expect((await request(app).get("/api/v1/inventory/reports").set("Cookie", managerCookie)).status).toBe(200);
    });
  });

  describe("6. Recipe Deletion & Manual-Only Seeding", () => {
    it("allows manager/owner to delete single or all recipes, blocks other roles, and skips auto-seeding when disabled", async () => {
      // Ensure we have at least 2 recipes with 0 stock -> both auto-sold-out
      db.data.stockLedger = [];
      db.data.stockReservations = [];
      await request(app)
        .post("/api/v1/inventory/recipes")
        .set("Cookie", managerCookie)
        .send({ menuItemId: chilliChickenMenuId, lines: [{ inventoryItemId: chickenId, quantity: 250, unit: "g" }] });
      await request(app)
        .post("/api/v1/inventory/recipes")
        .set("Cookie", managerCookie)
        .send({ menuItemId: chickenFriedRiceId, lines: [{ inventoryItemId: chickenId, quantity: 250, unit: "g" }] });

      const recipesBefore = await request(app).get("/api/v1/inventory/recipes").set("Cookie", managerCookie);
      expect(recipesBefore.status).toBe(200);
      expect(recipesBefore.body.recipes.length).toBeGreaterThanOrEqual(2);
      const frRecipe = recipesBefore.body.recipes.find((r: any) => r.menu_item_id === chickenFriedRiceId);
      expect(frRecipe).toBeDefined();

      // Non-manager/owner blocked (even lead cook)
      const freshLeadCookCookie = await loginAs("cook@coastalview.local", "Staff@123456");
      expect((await request(app).delete(`/api/v1/inventory/recipes/${frRecipe.id}`).set("Cookie", freshLeadCookCookie)).status).toBe(403);
      expect((await request(app).delete("/api/v1/inventory/recipes").set("Cookie", waiterCookie)).status).toBe(403);

      // 404 on unknown recipe ID
      expect((await request(app).delete("/api/v1/inventory/recipes/non_existent_id").set("Cookie", managerCookie)).status).toBe(404);

      // Delete single recipe
      const delOne = await request(app).delete(`/api/v1/inventory/recipes/${frRecipe.id}`).set("Cookie", managerCookie);
      expect(delOne.status).toBe(200);
      expect(delOne.body.deletedId).toBe(frRecipe.id);

      const menuAfterOne = await request(app).get("/api/v1/orders/menu").set("Cookie", waiterCookie);
      const frAfterOne = menuAfterOne.body.items.find((m: any) => m.id === chickenFriedRiceId);
      expect(frAfterOne.hasRecipe).toBe(false);
      expect(frAfterOne.isSoldOut).toBe(false);

      // Clear all remaining recipes
      const delAll = await request(app).delete("/api/v1/inventory/recipes").set("Cookie", ownerCookie);
      expect(delAll.status).toBe(200);
      expect(delAll.body.deletedCount).toBeGreaterThanOrEqual(1);
      expect(db.data.recipes?.length).toBe(0);
      expect(db.data.recipeVersions?.length).toBe(0);
      expect(db.data.recipeLines?.length).toBe(0);

      // ensureInventorySeeded with default options does not re-create recipes
      ensureInventorySeeded(db);
      expect(db.data.recipes?.length).toBe(0);

      const menuAfterAll = await request(app).get("/api/v1/orders/menu").set("Cookie", waiterCookie);
      const chilliAfterAll = menuAfterAll.body.items.find((m: any) => m.id === chilliChickenMenuId);
      expect(chilliAfterAll.hasRecipe).toBe(false);
      expect(chilliAfterAll.isSoldOut).toBe(false);
    });

    it("clears pre-existing recipes once outside test mode and preserves recipes created manually later", async () => {
      const isolatedDb = new MemoryDbClient(":memory:");
      isolatedDb.data.recipes = [
        {
          id: "rec_old_seed",
          menu_item_id: "item_dry_chilly_chicken_6_pc",
          variant_id: null,
          option_id: null,
          name: "CHILLI CHICKEN",
          is_sub_recipe: false,
          is_active: true,
          needs_confirm: true,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        }
      ];
      isolatedDb.data.recipeVersions = [
        {
          id: "recv_old_1",
          recipe_id: "rec_old_seed",
          version_number: 1,
          effective_from: new Date().toISOString(),
          created_by: "system-seed",
          created_at: new Date().toISOString()
        }
      ];
      isolatedDb.data.recipeLines = [
        {
          id: "recl_old_1",
          recipe_version_id: "recv_old_1",
          inventory_item_id: "ing_chicken",
          sub_recipe_id: null,
          quantity_base: 250,
          unit_label: "g",
          needs_confirm: true
        }
      ];

      const prevEnv = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = "development";
        await seedDatabase(isolatedDb);
        expect(isolatedDb.data.recipes?.length).toBe(0);
        expect(isolatedDb.data.recipeVersions?.length).toBe(0);
        expect(isolatedDb.data.recipeLines?.length).toBe(0);

        // Manually created recipe after first startup survives subsequent restarts
        isolatedDb.data.recipes!.push({
          id: "rec_manual_1",
          menu_item_id: "item_mutton_curry_kasa_4_pc",
          variant_id: null,
          option_id: null,
          name: "Mutton Curry Kasa (4 pc.)",
          is_sub_recipe: false,
          is_active: true,
          needs_confirm: false,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        });
        await seedDatabase(isolatedDb);
        expect(isolatedDb.data.recipes?.length).toBe(1);
        expect(isolatedDb.data.recipes?.[0].id).toBe("rec_manual_1");
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });
  });
});
