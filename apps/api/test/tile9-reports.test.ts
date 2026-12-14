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
      expect(Array.isArray(flash.collectionEntries)).toBe(true);
      const posEntry = flash.collectionEntries.find((e: any) => e.id === paidOrd.id);
      expect(posEntry).toBeTruthy();
      expect(posEntry.amountPaise).toBe(paidOrd.total_paise);
      expect(posEntry.recordedAt).toBeTruthy();
    });

    it("includes DD.MM.YYYY invoices in collectionEntries with timestamps and avoids group_settlement double-counting", async () => {
      const todayIso = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
      const dmyDate = db.formatDateDMY(new Date().toISOString());

      // Seed group booking + group advance + group checkout invoice (DD.MM.YYYY) + group_settlement row
      const grpId = "grp_flash_breakdown_1";
      db.data.groupBookings.push({
        id: grpId,
        group_code: "GRP-FLASH-01",
        group_name: "Flash Test Group",
        lead_guest_id: "gst_101",
        status: "checked_out",
        advance_paid_paise: 200000
      } as any);

      const nowIso = new Date().toISOString();
      db.data.invoices.push({
        id: "inv_flash_grp_1",
        invoice_number: "CV/26-27/009999",
        financial_year: "26-27",
        sequence_number: 9999,
        stay_id: null,
        group_booking_id: grpId,
        customer_name: "Flash Group Guest",
        customer_mobile: "9900112233",
        no_of_pax: "2",
        total_rooms: "02 Rooms",
        invoice_date: dmyDate,
        check_in_date: dmyDate,
        check_out_date: dmyDate,
        nights: 1,
        subtotal_paise: 500000,
        cgst_paise: 12500,
        sgst_paise: 12500,
        advance_paise: 200000,
        total_receipt_paise: 325000,
        total_paise: 325000,
        amount_in_words: "Test",
        payment_mode: "UPI",
        payment_status: "PAID",
        created_at: nowIso
      } as any);

      db.data.externalPayments.push(
        {
          id: "pay_grp_adv_1",
          group_booking_id: grpId,
          booking_reference: "GRP-FLASH-01",
          amount_paise: 200000,
          payment_mode: "Cash",
          type: "group_advance",
          created_at: nowIso
        } as any,
        {
          id: "pay_grp_settle_1",
          group_booking_id: grpId,
          booking_reference: "GRP-FLASH-01",
          amount_paise: 325000,
          payment_mode: "UPI",
          type: "group_settlement",
          created_at: nowIso
        } as any
      );

      const flashRes = await request(app)
        .get(`/api/v1/reports/daily-flash?date=${todayIso}`)
        .set("Cookie", managerCookie);
      expect(flashRes.status).toBe(200);
      const report = flashRes.body.report;

      const invEntry = report.collectionEntries.find((e: any) => e.id === "inv_flash_grp_1");
      const advEntry = report.collectionEntries.find((e: any) => e.id === "pay_grp_adv_1");
      const dupSettle = report.collectionEntries.find((e: any) => e.id === "pay_grp_settle_1");

      expect(invEntry).toBeTruthy();
      expect(invEntry.amountPaise).toBe(325000);
      expect(invEntry.reference).toBe("CV/26-27/009999");
      expect(invEntry.recordedAt).toBe(nowIso);

      expect(advEntry).toBeTruthy();
      expect(advEntry.amountPaise).toBe(200000);
      expect(advEntry.sourceLabel).toBe("Group Advance");

      expect(dupSettle).toBeUndefined();

      const entriesSum = report.collectionEntries.reduce((s: number, e: any) => s + e.amountPaise, 0);
      expect(entriesSum).toBe(report.collections.totalCollectionsPaise);
    });
  });
});
