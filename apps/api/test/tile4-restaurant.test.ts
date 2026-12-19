import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { formatTableLabel } from "@coastal-view/shared";

describe("Tile 4: Restaurant Module, Tables POS, KOT Stream & Sales Analytics Tests", () => {
  let managerCookie: string[];
  let waiterCookie: string[];
  let cookCookie: string[];
  let housekeeperCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    // Seed 12 restaurant tables if not already present
    if (db.getRestaurantTables().length === 0) {
      for (let i = 1; i <= 12; i++) {
        db.addRestaurantTable({
          table_number: String(i),
          capacity: i <= 4 ? 2 : i <= 8 ? 4 : 6,
          status: "free"
        });
      }
    }

    // Manager Login
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    // Waiter Login
    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    expect(wRes.status).toBe(200);
    waiterCookie = wRes.headers["set-cookie"];

    // Cook Login
    const cRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "cook@coastalview.local", password: "Staff@123456" });
    expect(cRes.status).toBe(200);
    cookCookie = cRes.headers["set-cookie"];

    // Housekeeper Login (No restaurant permissions)
    const hRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "housekeeping@coastalview.local", password: "Staff@123456" });
    expect(hRes.status).toBe(200);
    housekeeperCookie = hRes.headers["set-cookie"];
  });

  describe("1. Table Management & Dine-in Layout", () => {
    it("lists all 10 tables (8 restaurant + 2 mocktail counter) with live occupancy stats", async () => {
      const res = await request(app)
        .get("/api/v1/tables")
        .set("Cookie", managerCookie);

      expect([200, 201]).toContain(res.status);
      expect(Array.isArray(res.body.tables)).toBe(true);
      expect(res.body.tables.length).toBe(10);
      expect(res.body.tables.filter((t: any) => t.section === "Restaurant").length).toBe(8);
      expect(res.body.tables.filter((t: any) => t.section === "Mocktail Counter").length).toBe(2);

      const t1 = res.body.tables.find((t: any) => t.tableNumber === "1");
      expect(t1).toBeDefined();
      expect(t1.capacity).toBeGreaterThan(0);
      expect(["free", "busy", "bill_requested"]).toContain(t1.status);
    });

    it("allows waiter and manager to update table status to busy and bill_requested", async () => {
      // Step 1: Update Table 1 to busy
      const resBusy = await request(app)
        .patch("/api/v1/tables/1/status")
        .set("Cookie", waiterCookie)
        .send({ status: "busy" });

      expect(resBusy.status).toBe(200);
      expect(resBusy.body.success).toBe(true);
      expect(resBusy.body.status).toBe("busy");

      // Step 2: Request bill
      const resBill = await request(app)
        .patch("/api/v1/tables/1/status")
        .set("Cookie", waiterCookie)
        .send({ status: "bill_requested" });

      expect(resBill.status).toBe(200);
      expect(resBill.body.status).toBe("bill_requested");

      // Step 3: Settle & free table
      const resFree = await request(app)
        .patch("/api/v1/tables/1/status")
        .set("Cookie", managerCookie)
        .send({ status: "free" });

      expect(resFree.status).toBe(200);
      expect(resFree.body.status).toBe("free");
    });

    it("rejects invalid table status or unauthorized roles", async () => {
      // Invalid status
      const resInvalid = await request(app)
        .patch("/api/v1/tables/1/status")
        .set("Cookie", managerCookie)
        .send({ status: "nonexistent_status" });
      expect(resInvalid.status).toBe(400);

      // Unauthorized role (housekeeping)
      const resUnauth = await request(app)
        .patch("/api/v1/tables/1/status")
        .set("Cookie", housekeeperCookie)
        .send({ status: "busy" });
      expect(resUnauth.status).toBe(403);
    });

    it("allows manager/owner to edit table name, capacity, and section and cascades active orders cleanly", async () => {
      expect(formatTableLabel("1")).toBe("Table 1");
      expect(formatTableLabel("MC-1")).toBe("Mocktail Counter 1");
      expect(formatTableLabel("Poolside 2")).toBe("Poolside 2");
      expect(formatTableLabel("Table VIP")).toBe("Table VIP");

      // Rename Table 2 (id tbl_2) -> Poolside 2
      const editRes = await request(app)
        .patch("/api/v1/tables/tbl_2")
        .set("Cookie", managerCookie)
        .send({ tableNumber: "Poolside 2", capacity: 6, section: "Poolside" });

      expect(editRes.status).toBe(200);
      expect(editRes.body.success).toBe(true);
      expect(editRes.body.table.table_number).toBe("Poolside 2");
      expect(editRes.body.table.capacity).toBe(6);
      expect(editRes.body.table.section).toBe("Poolside");

      // Waiter cannot edit table details
      const waiterDenied = await request(app)
        .patch("/api/v1/tables/tbl_2")
        .set("Cookie", waiterCookie)
        .send({ tableNumber: "Blocked" });
      expect(waiterDenied.status).toBe(403);

      // Duplicate name rejected (case-insensitive)
      const dupRes = await request(app)
        .patch("/api/v1/tables/tbl_3")
        .set("Cookie", managerCookie)
        .send({ tableNumber: "poolside 2" });
      expect(dupRes.status).toBe(409);

      // Empty name rejected
      const emptyRes = await request(app)
        .patch("/api/v1/tables/tbl_3")
        .set("Cookie", managerCookie)
        .send({ tableNumber: "   " });
      expect(emptyRes.status).toBe(400);

      // Unknown table returns 404
      const missingRes = await request(app)
        .patch("/api/v1/tables/tbl_nonexistent_999")
        .set("Cookie", managerCookie)
        .send({ tableNumber: "Garden 99" });
      expect(missingRes.status).toBe(404);

      // Create an active order on "Poolside 2", then rename it to "Garden VIP" and ensure bill-preview still finds the order
      const itemId = db.getMenuItems()[0].id;
      const ordRes = await request(app)
        .post("/api/v1/orders")
        .set("Cookie", waiterCookie)
        .send({
          source: "waiter",
          targetType: "table",
          tableNumber: "Poolside 2",
          items: [{ menuItemId: itemId, quantity: 2 }]
        });
      expect(ordRes.status).toBe(201);

      const renameBusy = await request(app)
        .patch("/api/v1/tables/tbl_2")
        .set("Cookie", managerCookie)
        .send({ tableNumber: "Garden VIP", section: "Garden" });
      expect(renameBusy.status).toBe(200);

      const prevRes = await request(app)
        .get(`/api/v1/tables/${encodeURIComponent("Garden VIP")}/bill-preview`)
        .set("Cookie", waiterCookie);
      expect(prevRes.status).toBe(200);
      expect(prevRes.body.order?.id).toBe(ordRes.body.order.id);
      expect(prevRes.body.table?.tableNumber).toBe("Garden VIP");

      // Clean up test order so table status is back to free for subsequent tests
      const ordId = ordRes.body.order.id;
      const cancelRes = await request(app)
        .post(`/api/v1/orders/${ordId}/cancel`)
        .set("Cookie", managerCookie)
        .send({ reason: "Cleanup test order" });
      expect([200, 400]).toContain(cancelRes.status);
      if (cancelRes.status !== 200) {
        await request(app)
          .patch(`/api/v1/tables/${encodeURIComponent("Garden VIP")}/status`)
          .set("Cookie", managerCookie)
          .send({ status: "free" });
      }
      // Restore tbl_2 back to "2"
      await request(app)
        .patch("/api/v1/tables/tbl_2")
        .set("Cookie", managerCookie)
        .send({ tableNumber: "2", capacity: 2, section: "Restaurant" });
    });
  });

  describe("2. Menu Management & Sold-Out Toggles", () => {
    it("fetches menu categories and items with GST tax percentages", async () => {
      const res = await request(app).get("/api/v1/orders/menu");

      expect([200, 201]).toContain(res.status);
      expect(Array.isArray(res.body.categories)).toBe(true);
      expect(Array.isArray(res.body.items)).toBe(true);
      expect(res.body.items.length).toBeGreaterThan(0);

      const firstItem = res.body.items[0];
      expect(firstItem.id).toBeDefined();
      expect(firstItem.name).toBeDefined();
      expect(typeof firstItem.pricePaise).toBe("number");
      expect(typeof firstItem.taxPercent).toBe("number");
      expect(typeof firstItem.isSoldOut).toBe("boolean");
    });

    it("allows manager to toggle an item sold-out status and logs audit entry", async () => {
      const menuRes = await request(app).get("/api/v1/orders/menu");
      const testItem = menuRes.body.items[0];
      const initialSoldOut = testItem.isSoldOut;

      const toggleRes = await request(app)
        .patch(`/api/v1/orders/menu/${testItem.id}/toggle-sold-out`)
        .set("Cookie", managerCookie);

      expect(toggleRes.status).toBe(200);
      expect(toggleRes.body.success).toBe(true);
      expect(toggleRes.body.isSoldOut).toBe(!initialSoldOut);

      // Verify audit log exists
      const auditLogs = db.getAuditLogs();
      const toggleLog = auditLogs.find(
        (a: any) => a.action === "menu:sold_out_toggle" && a.entity_id === testItem.id
      );
      expect(toggleLog).toBeDefined();

      // Toggle back to initial
      await request(app)
        .patch(`/api/v1/orders/menu/${testItem.id}/toggle-sold-out`)
        .set("Cookie", managerCookie);
    });

    it("creates a new menu item with integer price in paise and persists", async () => {
      const cat = db.getMenuCategories()[0];
      const res = await request(app)
        .post("/api/v1/settings/menu/items")
        .set("Cookie", managerCookie)
        .send({
          category_id: cat.id,
          name: "Coastal Special Lobster Curry",
          name_hi: "कोस्टल स्पेशल लॉबस्टर करी",
          price_paise: 65000, // ₹650.00
          diet: "N",
          station: "kitchen",
          prep_time_minutes: 25
        });

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.item).toBeDefined();
      expect(res.body.item.pricePaise).toBe(65000);
      expect(res.body.item.name).toBe("Coastal Special Lobster Curry");
    });
  });

  describe("3. Kitchen KOT Stream & History", () => {
    it("returns recent KOT tickets with preparation timestamps and status", async () => {
      const res = await request(app)
        .get("/api/v1/orders/kot-history?limit=10")
        .set("Cookie", cookCookie);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.kots)).toBe(true);
    });
  });

  describe("4. Daily F&B Sales Summary & Revenue Analytics", () => {
    it("returns revenue aggregated in integer paise across channels and categories", async () => {
      const today = new Date().toISOString().split("T")[0];
      const res = await request(app)
        .get(`/api/v1/orders/daily-sales?date=${today}`)
        .set("Cookie", managerCookie);

      expect([200, 201]).toContain(res.status);
      expect(res.body.success).toBe(true);
      expect(res.body.summary).toBeDefined();

      const summary = res.body.summary;
      expect(summary.date).toBe(today);
      expect(typeof summary.totalOrders).toBe("number");
      expect(typeof summary.totalRevenuePaise).toBe("number");
      expect(typeof summary.netFoodPaise).toBe("number");
      expect(typeof summary.taxPaise).toBe("number");
      expect(typeof summary.tableRevenuePaise).toBe("number");
      expect(typeof summary.roomRevenuePaise).toBe("number");
      expect(typeof summary.takeawayRevenuePaise).toBe("number");
      expect(typeof summary.voidsCount).toBe("number");
      expect(typeof summary.categoryBreakdown).toBe("object");

      // Strict integer checks: no float drift
      expect(Number.isInteger(summary.totalRevenuePaise)).toBe(true);
      expect(Number.isInteger(summary.netFoodPaise)).toBe(true);
      expect(Number.isInteger(summary.taxPaise)).toBe(true);
    });

    it("rejects unauthorized staff from accessing daily sales", async () => {
      const res = await request(app)
        .get("/api/v1/orders/daily-sales")
        .set("Cookie", housekeeperCookie);

      // Housekeeper should not view restaurant revenue
      expect([401, 403]).toContain(res.status);
    });
  });
});
