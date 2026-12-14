import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { createGroupBooking, checkInGroup, checkOutGroup } from "../src/modules/group-bookings/group-bookings.service.js";

describe("Automatic Settlement Bills History & Checkout Invoices Archive", () => {
  let ownerCookie: string[];
  let managerCookie: string[];
  let waiterCookie: string[];
  let receptionCookie: string[];
  let menuItemId = "";

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    const oRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "owner@coastalview.local", password: "Owner@123456" });
    expect(oRes.status).toBe(200);
    ownerCookie = oRes.headers["set-cookie"];

    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    expect(wRes.status).toBe(200);
    waiterCookie = wRes.headers["set-cookie"];

    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];

    menuItemId = db.getMenuItems(false, false)[0].id;
  });

  it("1. Automatically saves a settlement bill when a table order is settled", async () => {
    const ordRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "3",
        items: [{ menuItemId, quantity: 2 }]
      });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order.id;

    const settleRes = await request(app)
      .post(`/api/v1/orders/${orderId}/settle`)
      .set("Cookie", managerCookie)
      .send({ paymentMode: "upi", discountPaise: 500, discountReason: "Test discount" });
    expect(settleRes.status).toBe(200);
    expect(settleRes.body.settlementBill).toBeDefined();
    expect(settleRes.body.settlementBill.bill_number).toMatch(/^BILL-/);

    const histRes = await request(app)
      .get("/api/v1/orders/settlement-bills")
      .set("Cookie", managerCookie);
    expect(histRes.status).toBe(200);
    expect(histRes.body.success).toBe(true);
    const saved = histRes.body.bills.find((b: any) => b.orderId === orderId);
    expect(saved).toBeDefined();
    expect(saved.tableNumber).toBe("3");
    expect(saved.paymentMode).toBe("upi");
    expect(saved.discountPaise).toBe(500);
    expect(saved.totalPaise).toBe(settleRes.body.totalPaise);
    expect(saved.items.length).toBe(1);
  });

  it("2. Automatically saves a settlement bill for direct paid takeaway orders", async () => {
    const ordRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", managerCookie)
      .send({
        targetType: "takeaway",
        paymentMethod: "cash",
        items: [{ menuItemId, quantity: 1 }]
      });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order.id;

    const histRes = await request(app)
      .get("/api/v1/orders/settlement-bills")
      .set("Cookie", managerCookie);
    expect(histRes.status).toBe(200);
    const saved = histRes.body.bills.find((b: any) => b.orderId === orderId);
    expect(saved).toBeDefined();
    expect(saved.targetType).toBe("takeaway");
    expect(saved.paymentMode).toBe("cash");

    // Verify open/unsettled table order does NOT inflate Direct Dine-In Sales vs Settlement Bills History
    const openOrdRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "4",
        items: [{ menuItemId, quantity: 2 }]
      });
    expect(openOrdRes.status).toBe(201);

    const posRes = await request(app)
      .get("/api/v1/reports/pos-analytics")
      .set("Cookie", managerCookie)
      .query({ startDate: "2020-01-01", endDate: "2030-12-31" });
    expect(posRes.status).toBe(200);
    const analytics = posRes.body.analytics;
    const totalSettledPaise = histRes.body.bills.reduce((s: number, b: any) => s + b.totalPaise, 0);
    expect(analytics.directDineInCount).toBe(histRes.body.bills.length);
    expect(analytics.directDineInRevenuePaise).toBe(totalSettledPaise);
    expect(analytics.openTableOrdersCount).toBeGreaterThanOrEqual(1);
    expect(analytics.openTableOrdersPaise).toBeGreaterThan(0);
  });

  it("3. Automatically saves checkout invoice in Reports when individual guest checks out", async () => {
    const stay = db.getStays().find(s => s.status === "active");
    expect(stay).toBeDefined();

    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay!.id,
        paymentMode: "card",
        customerName: "Auto Saved Checkout Guest",
        customerMobile: "9876500001"
      });
    expect(settleRes.status).toBe(201);
    const invoice = settleRes.body.invoice;
    expect(invoice).toBeDefined();

    const repRes = await request(app)
      .get("/api/v1/reports/checkout-invoices")
      .set("Cookie", receptionCookie)
      .query({ startDate: "2020-01-01", endDate: "2030-12-31" });
    expect(repRes.status).toBe(200);
    expect(repRes.body.success).toBe(true);
    const found = repRes.body.report.invoices.find(
      (i: any) => i.invoiceNumber === invoice.invoiceNumber
    );
    expect(found).toBeDefined();
    expect(found.guestName).toBe("Auto Saved Checkout Guest");
    expect(found.roomNumber).toBe(stay!.room_number);
    expect(found.paymentMode).toBe("card");
    expect(found.totalReceiptPaise).toBe(invoice.totalReceiptPaise);
    expect(found.grossTotalPaise).toBe(found.subtotalPaise + found.totalTaxPaise);
    expect(repRes.body.report.grossInvoiceTotalPaise).toBeGreaterThanOrEqual(found.grossTotalPaise);

    const csvRes = await request(app)
      .get("/api/v1/reports/checkout-invoices/export-csv")
      .set("Cookie", receptionCookie)
      .query({ startDate: "2020-01-01", endDate: "2030-12-31" });
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers["content-type"]).toContain("text/csv");
    expect(csvRes.text).toContain(invoice.invoiceNumber);
    expect(csvRes.text).toContain("Auto Saved Checkout Guest");
  });

  it("4. Automatically saves checkout invoice in Reports when a group booking checks out", async () => {
    const freeRoom = db.getRooms().find(r => r.status === "available");
    expect(freeRoom).toBeDefined();
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    const created = createGroupBooking(
      {
        saveMode: "confirmed",
        groupName: "Auto Archive Corp",
        leadGuest: { fullName: "Group Lead Auto", mobile: "9988776655" },
        billToType: "lead_guest",
        purpose: "leisure",
        source: "phone",
        checkInAt: `${today}T12:00:00+05:30`,
        checkOutAt: `${tomorrow}T09:30:00+05:30`,
        rooms: [{ roomId: freeRoom!.id, ratePerNightPaise: 300000, adultsCount: 2, childrenCount: 0 }]
      },
      "usr_manager"
    );
    checkInGroup(created.group.id, { skipIdReason: "Desk check-in" }, "usr_manager");
    const checkoutRes = await checkOutGroup(
      created.group.id,
      { paymentMode: "UPI", userRole: "manager" },
      "usr_manager"
    );
    expect((checkoutRes as any).invoice).toBeDefined();
    const groupInvNum = (checkoutRes as any).invoice.invoice_number;

    const repRes = await request(app)
      .get("/api/v1/reports/checkout-invoices")
      .set("Cookie", managerCookie)
      .query({ startDate: "2020-01-01", endDate: "2030-12-31" });
    expect(repRes.status).toBe(200);
    const found = repRes.body.report.invoices.find((i: any) => i.invoiceNumber === groupInvNum);
    expect(found).toBeDefined();
    expect(found.checkoutType).toBe("group");
  });

  it("5. Owner-only mistaken checkout deletion removes invoice, resets sequence, and adjusts all sales/GST/flash reports accurately", async () => {
    const freeRoom = db.getRooms().find(r => r.status === "available");
    expect(freeRoom).toBeDefined();
    const todayIst = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);

    // Baseline sales & collections before mistaken checkout
    const [bInv, bGst, bSales, bFlash] = await Promise.all([
      request(app).get("/api/v1/reports/checkout-invoices?startDate=2020-01-01&endDate=2030-12-31").set("Cookie", ownerCookie),
      request(app).get("/api/v1/reports/gst-compliance?startDate=2020-01-01&endDate=2030-12-31").set("Cookie", ownerCookie),
      request(app).get("/api/v1/reports/total-sales?startDate=2020-01-01&endDate=2030-12-31").set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/daily-flash?date=${todayIst}`).set("Cookie", ownerCookie)
    ]);

    const created = createGroupBooking(
      {
        saveMode: "confirmed",
        groupName: "Mistaken Checkout Group",
        leadGuest: { fullName: "Mistake Guest", mobile: "9911223344" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2026-12-24T12:00:00+05:30",
        checkOutAt: "2026-12-25T09:30:00+05:30",
        advancePaidPaise: 50000,
        paymentMode: "UPI",
        rooms: [{ roomId: freeRoom!.id, ratePerNightPaise: 170000, adultsCount: 2, childrenCount: 0 }]
      },
      "usr_manager"
    );
    checkInGroup(created.group.id, { skipIdReason: "Mistake" }, "usr_manager");
    const chk = await checkOutGroup(
      created.group.id,
      { paymentMode: "UPI", userRole: "owner" },
      "usr_owner"
    );
    const inv = (chk as any).invoice;
    const prevSeq = inv.sequence_number;

    // Non-owner (manager) gets 403
    const forbiddenDel = await request(app)
      .delete(`/api/v1/reports/checkout-invoices/${inv.id}`)
      .set("Cookie", managerCookie)
      .send({ mode: "delete_booking", reason: "Try" });
    expect(forbiddenDel.status).toBe(403);

    // First test revert_booking mode on a second booking
    const freeRoom2 = db.getRooms().find(r => r.status === "available" && r.id !== freeRoom!.id)!;
    const futureGrp = createGroupBooking(
      {
        saveMode: "confirmed",
        groupName: "Revert Future Group",
        leadGuest: { fullName: "Revert Guest", mobile: "9911223355" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2026-12-26T12:00:00+05:30",
        checkOutAt: "2026-12-27T09:30:00+05:30",
        rooms: [{ roomId: freeRoom2.id, ratePerNightPaise: 200000, adultsCount: 2, childrenCount: 0 }]
      },
      "usr_manager"
    );
    checkInGroup(futureGrp.group.id, { skipIdReason: "Premature" }, "usr_manager");
    const chk2 = await checkOutGroup(futureGrp.group.id, { paymentMode: "Cash", userRole: "owner" }, "usr_owner");
    const inv2 = (chk2 as any).invoice;

    const revertRes = await request(app)
      .delete(`/api/v1/reports/checkout-invoices/${inv2.id}`)
      .set("Cookie", ownerCookie)
      .send({ mode: "revert_booking", reason: "Future booking checked out early" });
    expect(revertRes.status).toBe(200);
    expect(revertRes.body.mode).toBe("revert_booking");

    const grpAfterRevert = await request(app).get(`/api/v1/group-bookings/${futureGrp.group.id}`).set("Cookie", ownerCookie);
    expect(grpAfterRevert.status).toBe(200);
    expect(grpAfterRevert.body.group.status).toBe("confirmed");

    // Delete the first mistaken checkout completely (mode: delete_booking)
    const delRes = await request(app)
      .delete(`/api/v1/reports/checkout-invoices/${inv.id}`)
      .set("Cookie", ownerCookie)
      .send({ mode: "delete_booking", reason: "Mistaken checkout test" });
    expect(delRes.status).toBe(200);
    expect(delRes.body.success).toBe(true);
    expect(delRes.body.invoiceNumber).toBe(inv.invoice_number);

    // All sales & collection reports return to exact pre-mistake numbers
    const [aInv, aGst, aSales, aFlash] = await Promise.all([
      request(app).get("/api/v1/reports/checkout-invoices?startDate=2020-01-01&endDate=2030-12-31").set("Cookie", ownerCookie),
      request(app).get("/api/v1/reports/gst-compliance?startDate=2020-01-01&endDate=2030-12-31").set("Cookie", ownerCookie),
      request(app).get("/api/v1/reports/total-sales?startDate=2020-01-01&endDate=2030-12-31").set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/daily-flash?date=${todayIst}`).set("Cookie", ownerCookie)
    ]);

    expect(aInv.body.report.totalCount).toBe(bInv.body.report.totalCount);
    expect(aInv.body.report.totalAmountPaise).toBe(bInv.body.report.totalAmountPaise);
    expect(aGst.body.report.totals.grandTotalPaise).toBe(bGst.body.report.totals.grandTotalPaise);
    expect(aSales.body.report.combined.grandTotalSalesPaise).toBe(bSales.body.report.combined.grandTotalSalesPaise);
    expect(aFlash.body.report.collections.totalCollectionsPaise).toBe(bFlash.body.report.collections.totalCollectionsPaise);

    // Sequence number resets to avoid gap after deletion
    const nextSeq = db.getNextInvoiceSequence(inv.financial_year);
    expect(nextSeq.sequenceNumber).toBe(prevSeq);
  });
});
