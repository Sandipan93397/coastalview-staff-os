import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Tile 10: Expenses, Vendors, Monthly P&L & GST Summary Tests", () => {
  let managerCookie: string[];
  let receptionCookie: string[];
  let createdCategoryId = "";
  let createdVendorId = "";
  let createdExpenseId = "";
  const currentMonth = new Date().toISOString().slice(0, 7);
  const today = new Date().toISOString().slice(0, 10);

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];
  });

  describe("1. RBAC Guards", () => {
    it("blocks unauthenticated access with 401", async () => {
      const res = await request(app).get("/api/v1/expenses/pnl");
      expect(res.status).toBe(401);
    });

    it("blocks non-manager roles (reception) from Expenses & P&L with 403", async () => {
      const res = await request(app)
        .get("/api/v1/expenses")
        .set("Cookie", receptionCookie);
      expect(res.status).toBe(403);
    });
  });

  describe("2. Categories & Vendors Management", () => {
    it("lists default categories and creates a new category", async () => {
      const listRes = await request(app)
        .get("/api/v1/expenses/categories")
        .set("Cookie", managerCookie);
      expect(listRes.status).toBe(200);
      expect(listRes.body.categories.length).toBeGreaterThanOrEqual(5);

      const createRes = await request(app)
        .post("/api/v1/expenses/categories")
        .set("Cookie", managerCookie)
        .send({ name: "Generator Diesel", description: "DG backup fuel" });

      expect(createRes.status).toBe(201);
      expect(createRes.body.category.name).toBe("Generator Diesel");
      createdCategoryId = createRes.body.category.id;
    });

    it("lists default vendors and creates a new vendor with GSTIN", async () => {
      const listRes = await request(app)
        .get("/api/v1/expenses/vendors")
        .set("Cookie", managerCookie);
      expect(listRes.status).toBe(200);
      expect(listRes.body.vendors.length).toBeGreaterThanOrEqual(2);

      const createRes = await request(app)
        .post("/api/v1/expenses/vendors")
        .set("Cookie", managerCookie)
        .send({
          name: "Digha Fuel Station",
          mobile: "9830099887",
          gstin: "19AAACD1234E1Z9",
          category: "Generator Diesel"
        });

      expect(createRes.status).toBe(201);
      expect(createRes.body.vendor.gstin).toBe("19AAACD1234E1Z9");
      createdVendorId = createRes.body.vendor.id;
    });
  });

  describe("3. Daily Expense Entry, Monthly P&L & GST Summary Exports", () => {
    it("creates a daily expense in integer paise with receipt photo and audit log", async () => {
      const res = await request(app)
        .post("/api/v1/expenses")
        .set("Cookie", managerCookie)
        .send({
          date: today,
          categoryId: createdCategoryId,
          vendorId: createdVendorId,
          amountPaise: 450000,
          gstPaise: 81000,
          paymentMode: "upi",
          receiptPhoto: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
          description: "50L Diesel for hotel DG set"
        });

      expect(res.status).toBe(201);
      expect(res.body.expense.amount_paise).toBe(450000);
      expect(res.body.expense.gst_paise).toBe(81000);
      expect(res.body.expense.receipt_photo).toContain("data:image/png");
      createdExpenseId = res.body.expense.id;

      const audits = db.getAuditLogs().filter(a => a.action === "expense:created");
      expect(audits.length).toBeGreaterThanOrEqual(1);
    });

    it("returns masked expense-only summary (total expenses real; sales/profit/GST hidden as XXXXX)", async () => {
      const sumRes = await request(app)
        .get(`/api/v1/expenses/summary?month=${currentMonth}`)
        .set("Cookie", managerCookie);

      expect(sumRes.status).toBe(200);
      expect(sumRes.body.summary.totalExpensesPaise).toBe(450000);
      expect(sumRes.body.summary.count).toBeGreaterThanOrEqual(1);
      expect(sumRes.body.summary.masked).toEqual({
        monthlyRevenue: "XXXXX",
        netProfitLoss: "XXXXX",
        netGstPayable: "XXXXX"
      });
      expect(sumRes.body.summary.revenue).toBeUndefined();
      expect(sumRes.body.summary.netProfitPaise).toBeUndefined();
      expect(sumRes.body.summary.gstSummary).toBeUndefined();
    });

    it("computes Monthly P&L (Revenue - Expenses = Net Profit) and GST Input vs Output in Reports & legacy route", async () => {
      const repRes = await request(app)
        .get(`/api/v1/reports/pnl?month=${currentMonth}`)
        .set("Cookie", managerCookie);
      expect(repRes.status).toBe(200);
      expect(repRes.body.pnl.expenses.totalExpensesPaise).toBe(450000);

      const res = await request(app)
        .get(`/api/v1/expenses/pnl?month=${currentMonth}`)
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      const pnl = res.body.pnl;
      expect(pnl.month).toBe(currentMonth);
      expect(pnl.expenses.totalExpensesPaise).toBe(450000);
      expect(pnl.gstSummary.inputGstPaise).toBe(81000);
      expect(pnl.netProfitPaise).toBe(pnl.revenue.totalRevenuePaise - pnl.expenses.totalExpensesPaise);
      expect(pnl.gstSummary.netGstPayablePaise).toBe(pnl.gstSummary.outputGstPaise - pnl.gstSummary.inputGstPaise);
    });

    it("exports P&L & GST Summary CSV and PDF via Reports and legacy route", async () => {
      const repCsv = await request(app)
        .get(`/api/v1/reports/pnl/export-csv?month=${currentMonth}`)
        .set("Cookie", managerCookie);
      expect(repCsv.status).toBe(200);
      expect(repCsv.headers["content-type"]).toContain("text/csv");
      expect(repCsv.text).toContain("Digha Fuel Station");

      const csvRes = await request(app)
        .get(`/api/v1/expenses/gst-summary/export-csv?month=${currentMonth}`)
        .set("Cookie", managerCookie);
      expect(csvRes.status).toBe(200);
      expect(csvRes.headers["content-type"]).toContain("text/csv");
      expect(csvRes.text).toContain("Digha Fuel Station");
      expect(csvRes.text).toContain("4500.00");

      const repPdf = await request(app)
        .get(`/api/v1/reports/pnl/export-pdf?month=${currentMonth}`)
        .set("Cookie", managerCookie);
      expect(repPdf.status).toBe(200);
      expect(repPdf.headers["content-type"]).toContain("application/pdf");

      const pdfRes = await request(app)
        .get(`/api/v1/expenses/gst-summary/export-pdf?month=${currentMonth}`)
        .set("Cookie", managerCookie);
      expect(pdfRes.status).toBe(200);
      expect(pdfRes.headers["content-type"]).toContain("application/pdf");
    }, 30000);

    it("deletes an erroneous expense entry and writes audit log", async () => {
      const delRes = await request(app)
        .delete(`/api/v1/expenses/${createdExpenseId}`)
        .set("Cookie", managerCookie);

      expect(delRes.status).toBe(200);
      const audits = db.getAuditLogs().filter(a => a.action === "expense:deleted");
      expect(audits.length).toBe(1);
    });
  });
});
