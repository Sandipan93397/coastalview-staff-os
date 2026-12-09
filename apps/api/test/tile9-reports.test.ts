import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Tile 9: Reports Enhancements (GST PDF, Outstanding Folios, Voids & Discounts, Daily Closing)", () => {
  let managerCookie: string[];
  let housekeeperCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    const hRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "housekeeping@coastalview.local", password: "Staff@123456" });
    expect(hRes.status).toBe(200);
    housekeeperCookie = hRes.headers["set-cookie"];
  });

  describe("1. RBAC Guards", () => {
    it("blocks unauthenticated requests with 401", async () => {
      const res = await request(app).get("/api/v1/reports/outstanding-folios");
      expect(res.status).toBe(401);
    });

    it("blocks housekeeping from viewing reports with 403", async () => {
      const res = await request(app)
        .get("/api/v1/reports/daily-closing")
        .set("Cookie", housekeeperCookie);
      expect(res.status).toBe(403);
    });
  });

  describe("2. Outstanding Folios, Voids & Discounts, Daily Closing", () => {
    it("returns active outstanding folios in integer paise", async () => {
      const res = await request(app)
        .get("/api/v1/reports/outstanding-folios")
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.report.count).toBe("number");
      expect(typeof res.body.report.totalOutstandingPaise).toBe("number");
      expect(Array.isArray(res.body.report.folios)).toBe(true);
    });

    it("returns voids and discounts report", async () => {
      const res = await request(app)
        .get("/api/v1/reports/voids-discounts")
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.report.totalVoidedPaise).toBe("number");
      expect(typeof res.body.report.totalDiscountedPaise).toBe("number");
      expect(Array.isArray(res.body.report.voids)).toBe(true);
      expect(Array.isArray(res.body.report.discounts)).toBe(true);
    });

    it("returns consolidated daily closing report with GST summary by rate", async () => {
      const res = await request(app)
        .get("/api/v1/reports/daily-closing")
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.report.flash).toBeDefined();
      expect(Array.isArray(res.body.report.gstByRate)).toBe(true);
      expect(res.body.report.gstByRate.length).toBe(2);
      expect(res.body.report.outstandingSummary).toBeDefined();
      expect(res.body.report.voidsAndDiscounts).toBeDefined();
    });

    it("exports GST Compliance Accountant PDF (application/pdf)", async () => {
      const res = await request(app)
        .get("/api/v1/reports/gst-compliance/export-pdf?startDate=2026-01-01&endDate=2026-12-31")
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("application/pdf");
      expect(Buffer.isBuffer(res.body) || res.body.length > 500).toBeTruthy();
    }, 30000);

    it("exports Daily Closing Report PDF (application/pdf)", async () => {
      const res = await request(app)
        .get("/api/v1/reports/daily-closing/export-pdf")
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("application/pdf");
    }, 30000);

    it("exports Hourly Stays Report PDF (application/pdf)", async () => {
      const res = await request(app)
        .get("/api/v1/reports/hourly-stays/export-pdf?fromDate=2026-01-01&toDate=2026-12-31")
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("application/pdf");
    }, 30000);

    it("exports CSVs for Outstanding Folios, Voids & Discounts, and POS Analytics with UTF-8 BOM", async () => {
      const [outRes, voidRes, posRes] = await Promise.all([
        request(app).get("/api/v1/reports/outstanding-folios/export-csv").set("Cookie", managerCookie),
        request(app).get("/api/v1/reports/voids-discounts/export-csv").set("Cookie", managerCookie),
        request(app).get("/api/v1/reports/pos-analytics/export-csv").set("Cookie", managerCookie)
      ]);

      for (const res of [outRes, voidRes, posRes]) {
        expect(res.status).toBe(200);
        expect(res.headers["content-type"]).toContain("text/csv");
        expect(res.text.startsWith("\uFEFF")).toBe(true);
      }
      expect(outRes.text).toContain("Room,Guest Name,Mobile");
      expect(voidRes.text).toContain("Type,Reference,Target / Guest");
      expect(posRes.text).toContain("Item Name,Category,Quantity Sold");
    });

    it("aligns Dashboard Collected/Booked summary 1-to-1 with Daily Flash, counts paid POS in collections, excludes rejected, and avoids food folio double-count", async () => {
      const paneer = db.getMenuItems(false, false)[0];
      const nowIso = new Date().toISOString();

      // 1. Paid direct takeaway order via UPI (should appear in collections.upiPaise AND revenue)
      const { order: paidOrd } = db.createOrder({
        source: "waiter_pos",
        target_type: "takeaway",
        items: [{ menuItemId: paneer.id, quantity: 1 }],
        payment_method: "upi"
      });
      paidOrd.payment_status = "paid_upi";
      paidOrd.payment_mode = "upi";
      paidOrd.created_at = nowIso;

      // 2. Unpaid table order (should appear in Total Booked/Total Day Revenue, NOT Collected Today)
      const { order: unpaidOrd } = db.createOrder({
        source: "waiter_pos",
        target_type: "table",
        table_number: "1",
        items: [{ menuItemId: paneer.id, quantity: 2 }],
        payment_method: "cash"
      });
      unpaidOrd.payment_status = "pending";
      unpaidOrd.created_at = nowIso;

      // 3. Rejected order (must be excluded from both revenue and collections)
      const { order: rejOrd } = db.createOrder({
        source: "guest_portal",
        target_type: "room",
        room_number: "101",
        items: [{ menuItemId: paneer.id, quantity: 1 }],
        payment_method: "room_bill"
      });
      rejOrd.status = "rejected";
      rejOrd.created_at = nowIso;

      // 4. Duplicate food folio charge linked to an order (must NOT double-count in extraChargesPaise)
      if (!db.data.folioCharges) db.data.folioCharges = [];
      db.data.folioCharges.push({
        id: "fc_dup_test",
        stay_id: "stay_101",
        order_id: unpaidOrd.id,
        description: "In-Room Dining",
        amount_paise: unpaidOrd.total_paise,
        charge_type: "food",
        created_at: nowIso
      } as any);

      const [sumRes, flashRes] = await Promise.all([
        request(app).get("/api/v1/rooms/dashboard-summary").set("Cookie", managerCookie),
        request(app).get("/api/v1/reports/daily-flash").set("Cookie", managerCookie)
      ]);

      expect(sumRes.status).toBe(200);
      expect(flashRes.status).toBe(200);

      const summary = sumRes.body;
      const flash = flashRes.body.report;

      expect(summary.revenueTodayPaise).toBe(flash.collections.totalCollectionsPaise);
      expect(summary.totalBookedTodayPaise).toBe(flash.revenue.totalRevenuePaise);
      expect(flash.collections.upiPaise).toBeGreaterThanOrEqual(paidOrd.total_paise);
      expect(flash.revenue.extraChargesPaise).toBe(0);
    });
  });
});
