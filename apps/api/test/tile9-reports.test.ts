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
  });
});
