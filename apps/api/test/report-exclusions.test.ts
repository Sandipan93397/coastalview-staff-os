import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { formatIstDateIso } from "../src/utils/ist.js";
import { createGroupBooking, checkInGroup } from "../src/modules/group-bookings/group-bookings.service.js";
import { updateReportsLockSettings } from "../src/modules/reports/reports-lock.service.js";

describe("Checkout Report Exclusions & Total Sales Adjustment", () => {
  let ownerCookie: string[];
  let managerCookie: string[];
  let receptionCookie: string[];
  let waiterCookie: string[];
  let managerUserId = "";
  const todayIst = formatIstDateIso(Date.now());
  const currentMonth = todayIst.slice(0, 7);

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    const [ownerRes, mgrRes, recRes, waiterRes] = await Promise.all([
      request(app).post("/api/v1/auth/login").send({ email: "owner@coastalview.local", password: "Owner@123456" }),
      request(app).post("/api/v1/auth/login").send({ email: "manager@coastalview.local", password: "Manager@123456" }),
      request(app).post("/api/v1/auth/login").send({ email: "reception@coastalview.local", password: "Staff@123456" }),
      request(app).post("/api/v1/auth/login").send({ email: "waiter@coastalview.local", password: "Staff@123456" })
    ]);

    expect(ownerRes.status).toBe(200);
    expect(mgrRes.status).toBe(200);
    expect(recRes.status).toBe(200);
    expect(waiterRes.status).toBe(200);

    ownerCookie = ownerRes.headers["set-cookie"];
    managerCookie = mgrRes.headers["set-cookie"];
    receptionCookie = recRes.headers["set-cookie"];
    waiterCookie = waiterRes.headers["set-cookie"];
    managerUserId = mgrRes.body.user.id;
  });

  afterAll(() => {
    db.reset();
  });

  it("1. Enforces mandatory reason ('why') and restricts exclusion actions to Owner and Manager", async () => {
    const emptyReasonRes = await request(app)
      .post("/api/v1/report-exclusions/exclude")
      .set("Cookie", managerCookie)
      .send({ targetKind: "group_booking", targetId: "grp_missing", reason: "  " });
    expect(emptyReasonRes.status).toBe(400);
    expect(String(emptyReasonRes.body.error || "").toLowerCase()).toContain("reason");

    const receptionBlockedRes = await request(app)
      .post("/api/v1/report-exclusions/exclude")
      .set("Cookie", receptionCookie)
      .send({ targetKind: "group_booking", targetId: "grp_missing", reason: "Internal bill" });
    expect(receptionBlockedRes.status).toBe(403);

    const waiterBlockedRes = await request(app)
      .post("/api/v1/report-exclusions/exclude")
      .set("Cookie", waiterCookie)
      .send({ targetKind: "group_booking", targetId: "grp_missing", reason: "Internal bill" });
    expect(waiterBlockedRes.status).toBe(403);

    // Even when Reports Lock is enabled, Manager can still trigger exclusions from Reservations/Group Bookings without 423 Locked
    updateReportsLockSettings({ enabled: true, ownerEmail: "owner@test.com", unlockDurationMinutes: 60 }, "test_owner", db);
    const unlockedByPassRes = await request(app)
      .post("/api/v1/report-exclusions/exclude")
      .set("Cookie", managerCookie)
      .send({ targetKind: "group_booking", targetId: "grp_missing", reason: "Internal bill" });
    expect(unlockedByPassRes.status).toBe(404); // Reached handler past lock (404 missing, not 423 Locked)
    updateReportsLockSettings({ enabled: false }, "test_owner", db);
  });

  it("2. Excludes checked-out Group Booking bill from Total Sales & all reports non-destructively and restores cleanly", async () => {
    const freeRoom = db.getRooms().find(r => r.status === "available");
    expect(freeRoom).toBeDefined();

    const yesterdayIst = formatIstDateIso(Date.now() - 86400_000);
    const created = createGroupBooking(
      {
        saveMode: "confirmed",
        groupName: "Poulami Family Test",
        leadGuest: { fullName: "POULAMI ROY TEST", mobile: "9830099887" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: `${yesterdayIst}T12:00:00+05:30`,
        checkOutAt: `${todayIst}T09:30:00+05:30`,
        advancePaidPaise: 50000,
        paymentMode: "Cash",
        rooms: [{ roomId: freeRoom!.id, ratePerNightPaise: 300000, adultsCount: 2, childrenCount: 0 }]
      },
      managerUserId
    );
    checkInGroup(created.group.id, { skipIdReason: "Desk check-in" }, managerUserId);

    const checkoutRes = await request(app)
      .post(`/api/v1/group-bookings/${created.group.id}/check-out`)
      .set("Cookie", managerCookie)
      .send({
        paymentMode: "UPI",
        paymentReference: "GRP-EXCL-TEST"
      });
    expect(checkoutRes.status).toBe(201);
    const grpInv = checkoutRes.body.invoice;
    const grpTaxPaise =
      Number(grpInv.cgst_paise || 0) + Number(grpInv.sgst_paise || 0) + Number(grpInv.igst_paise || 0);
    const grpInvoiceGrossPaise =
      Number(grpInv.subtotal_paise || 0) + grpTaxPaise + Number(grpInv.round_off_paise || 0);
    const grpInvoiceReceiptPaise = Number(grpInv.total_receipt_paise || 0);
    expect(grpInvoiceGrossPaise).toBeGreaterThan(200000);

    // Baseline report snapshot
    const [
      baseSalesRes,
      baseGstRes,
      baseFlashRes,
      basePnlRes,
      baseCheckoutInvRes,
      baseGroupReportRes,
      baseDashRes,
      baseTaxTreatRes
    ] = await Promise.all([
      request(app).get(`/api/v1/reports/total-sales?startDate=${yesterdayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/gst-compliance?startDate=${yesterdayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/daily-flash?date=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/pnl?month=${currentMonth}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/checkout-invoices?startDate=${yesterdayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get("/api/v1/group-bookings/reports").set("Cookie", managerCookie),
      request(app).get("/api/v1/rooms/dashboard-summary").set("Cookie", managerCookie),
      request(app).get(`/api/v1/reports/tax-treatment-summary?fromDate=${yesterdayIst}&toDate=${todayIst}`).set("Cookie", ownerCookie)
    ]);

    expect(baseSalesRes.status).toBe(200);
    const baseSales = baseSalesRes.body.report;
    const baseGst = baseGstRes.body.report;
    const baseFlash = baseFlashRes.body.report;
    const basePnl = basePnlRes.body.pnl;
    const baseCheckoutInv = baseCheckoutInvRes.body.report;
    const baseGroupReport = baseGroupReportRes.body.report;
    const baseDash = baseDashRes.body;
    const baseTaxTreat = baseTaxTreatRes.body;

    const invoicesCountBefore = db.getInvoices().length;
    const extPayCountBefore = (db.data.externalPayments || []).length;

    // Manager excludes this checked-out group from reports with mandatory reason
    const exclRes = await request(app)
      .post("/api/v1/report-exclusions/exclude")
      .set("Cookie", managerCookie)
      .send({
        targetKind: "group_booking",
        targetId: created.group.id,
        reason: "Owner family complimentary stay"
      });
    expect(exclRes.status).toBe(200);
    expect(exclRes.body.success).toBe(true);
    expect(exclRes.body.exclusion.reason).toBe("Owner family complimentary stay");

    // Non-destructive: database invoices & externalPayments rows remain completely intact (Postgres append-only safe)
    expect(db.getInvoices().length).toBe(invoicesCountBefore);
    expect((db.data.externalPayments || []).length).toBe(extPayCountBefore);

    // Group booking list shows excluded flag & reason while status stays checked_out
    const listRes = await request(app).get("/api/v1/group-bookings").set("Cookie", managerCookie);
    expect(listRes.status).toBe(200);
    const listedGrp = (listRes.body.groups || []).find((g: any) => g.id === created.group.id);
    expect(listedGrp.status).toBe("checked_out");
    expect(listedGrp.excludedFromReport).toBe(true);
    expect(listedGrp.excludeReportReason).toBe("Owner family complimentary stay");

    // Post-exclusion reports
    const [
      afterSalesRes,
      afterGstRes,
      afterFlashRes,
      afterPnlRes,
      afterCheckoutInvRes,
      afterCsvRes,
      afterGroupReportRes,
      afterDashRes,
      afterTaxTreatRes,
      exclusionsListRes
    ] = await Promise.all([
      request(app).get(`/api/v1/reports/total-sales?startDate=${yesterdayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/gst-compliance?startDate=${yesterdayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/daily-flash?date=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/pnl?month=${currentMonth}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/checkout-invoices?startDate=${yesterdayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/checkout-invoices/export-csv?startDate=${yesterdayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get("/api/v1/group-bookings/reports").set("Cookie", managerCookie),
      request(app).get("/api/v1/rooms/dashboard-summary").set("Cookie", managerCookie),
      request(app).get(`/api/v1/reports/tax-treatment-summary?fromDate=${yesterdayIst}&toDate=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get("/api/v1/reports/exclusions").set("Cookie", ownerCookie)
    ]);

    const afterSales = afterSalesRes.body.report;
    const afterGst = afterGstRes.body.report;
    const afterFlash = afterFlashRes.body.report;
    const afterPnl = afterPnlRes.body.pnl;
    const afterCheckoutInv = afterCheckoutInvRes.body.report;
    const afterGroupReport = afterGroupReportRes.body.report;
    const afterDash = afterDashRes.body;
    const afterTaxTreat = afterTaxTreatRes.body;

    // Exact subtraction assertions
    expect(afterSales.hotelInvoices.count).toBe(baseSales.hotelInvoices.count - 1);
    expect(afterSales.hotelInvoices.grandTotalPaise).toBe(baseSales.hotelInvoices.grandTotalPaise - grpInvoiceGrossPaise);
    expect(afterSales.combined.grandTotalSalesPaise).toBe(baseSales.combined.grandTotalSalesPaise - grpInvoiceGrossPaise);
    expect(afterSales.excludedSummary.count).toBe(1);
    expect(afterSales.excludedSummary.totalPaise).toBe(grpInvoiceGrossPaise);

    expect(afterGst.invoicesCount).toBe(baseGst.invoicesCount - 1);
    expect(afterGst.totals.grandTotalPaise).toBe(baseGst.totals.grandTotalPaise - grpInvoiceGrossPaise);

    // Daily flash & Dashboard must subtract BOTH the checkout receipt AND the Cash advance (since advance was recorded today too)
    expect(afterFlash.collections.upiPaise).toBe(baseFlash.collections.upiPaise - grpInvoiceReceiptPaise);
    expect(afterFlash.collections.cashPaise).toBe(baseFlash.collections.cashPaise - 50000);
    expect(afterDash.revenueTodayPaise).toBe(baseDash.revenueTodayPaise - grpInvoiceReceiptPaise - 50000);

    // P&L drops taxable & GST accurately
    expect(afterPnl.revenue.invoicesCount).toBe(basePnl.revenue.invoicesCount - 1);
    expect(afterPnl.revenue.totalRevenuePaise).toBe(basePnl.revenue.totalRevenuePaise - Number(grpInv.subtotal_paise || 0));

    // Checkout invoices report shows excluded row metadata but subtracts totals & omits from CSV
    expect(afterCheckoutInv.totalCount).toBe(baseCheckoutInv.totalCount - 1);
    expect(afterCheckoutInv.excludedCount).toBe(1);
    expect(afterCheckoutInv.grossInvoiceTotalPaise).toBe(baseCheckoutInv.grossInvoiceTotalPaise - grpInvoiceGrossPaise);
    expect(afterCheckoutInv.totalAmountPaise).toBe(baseCheckoutInv.totalAmountPaise - grpInvoiceReceiptPaise);
    const invRow = afterCheckoutInv.invoices.find((i: any) => i.invoiceNumber === grpInv.invoice_number);
    expect(invRow.excludedFromReport).toBe(true);
    expect(invRow.excludeReportReason).toBe("Owner family complimentary stay");
    expect(afterCsvRes.text).not.toContain(grpInv.invoice_number);

    // Group reports & Tax treatment summary
    expect(afterGroupReport.summary.excludedGroupsCount).toBe(1);
    expect(afterGroupReport.summary.totalRevenuePaise).toBeLessThan(baseGroupReport.summary.totalRevenuePaise);
    expect(afterTaxTreat.invoicesCount).toBe(baseTaxTreat.invoicesCount - 1);
    expect(exclusionsListRes.body.activeCount).toBe(1);

    // Audit log recorded
    const exclAudit = (db.data.auditLogs || []).find(a => a.action === "report_exclusion:excluded" && a.entity_id === created.group.id);
    expect(exclAudit).toBeDefined();

    // Restore back to reports & verify exact equality with baseline
    const restoreRes = await request(app)
      .post("/api/v1/report-exclusions/restore")
      .set("Cookie", ownerCookie)
      .send({ targetKind: "group_booking", targetId: created.group.id, note: "Verified with owner" });
    expect(restoreRes.status).toBe(200);

    const [restoredSalesRes, restoredFlashRes, restoredCheckoutInvRes] = await Promise.all([
      request(app).get(`/api/v1/reports/total-sales?startDate=${yesterdayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/daily-flash?date=${todayIst}`).set("Cookie", ownerCookie),
      request(app).get(`/api/v1/reports/checkout-invoices?startDate=${yesterdayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie)
    ]);

    expect(restoredSalesRes.body.report.combined.grandTotalSalesPaise).toBe(baseSales.combined.grandTotalSalesPaise);
    expect(restoredFlashRes.body.report.collections.totalCollectionsPaise).toBe(baseFlash.collections.totalCollectionsPaise);
    expect(restoredCheckoutInvRes.body.report.totalCount).toBe(baseCheckoutInv.totalCount);
    expect(restoredCheckoutInvRes.body.report.grossInvoiceTotalPaise).toBe(baseCheckoutInv.grossInvoiceTotalPaise);
  });

  it("3. Excludes checked-out Individual Reservation + billed room-service orders without leaking into Open Room Service", async () => {
    const freeRoom = db.getRooms().find(r => r.status === "available");
    expect(freeRoom).toBeDefined();
    const tomorrowIst = formatIstDateIso(Date.now() + 86400_000);

    const createRes = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionCookie)
      .send({
        guestName: "Individual Exclude Guest",
        mobile: "9830088776",
        roomId: freeRoom!.id,
        checkInDate: todayIst,
        checkOutDate: tomorrowIst,
        ratePerNightPaise: 250000
      });
    expect(createRes.status).toBe(201);
    const reservationId = createRes.body.reservation.id as string;

    const ciRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        reservationId,
        skipIdReason: "Desk verification",
        allocations: [
          {
            roomId: freeRoom!.id,
            roomNumber: freeRoom!.room_number,
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "₹",
            gstInclusive: false,
            checkInDate: todayIst,
            checkOutDate: tomorrowIst,
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [
              {
                role: "Lead",
                name: "Individual Exclude Guest",
                mobile: "9830088776",
                dob: "01/01/1990",
                nationality: "Indian",
                idType: "Aadhaar"
              }
            ]
          }
        ]
      });
    expect(ciRes.status).toBe(201);
    const stayId = ciRes.body.stayIds[0];

    // Add a room-service food order so we verify it doesn't resurface into Open Room Service after exclusion
    const menuItem = db.getMenuItems()[0];
    expect(menuItem).toBeDefined();
    const ordRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "room",
        roomNumber: freeRoom!.room_number,
        items: [{ menuItemId: menuItem.id, quantity: 2 }],
        paymentMethod: "room_bill"
      });
    expect(ordRes.status).toBe(201);

    const folioRes = await request(app)
      .get(`/api/v1/checkout/folio/${freeRoom!.room_number}`)
      .set("Cookie", receptionCookie);
    expect(folioRes.status).toBe(200);
    const due = folioRes.body.balanceDuePaise;

    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId,
        paymentMode: "Cash",
        advanceDeductedPaise: folioRes.body.advancePaidPaise,
        paymentReference: due > 0 ? "IND-EXCL-CASH" : undefined
      });
    expect(settleRes.status).toBe(201);
    const inv = settleRes.body.invoice;
    const invTaxPaise =
      inv.total_tax_paise !== undefined && inv.total_tax_paise !== null
        ? Number(inv.total_tax_paise || 0)
        : Number(inv.cgst_paise || inv.cgstPaise || 0) +
          Number(inv.sgst_paise || inv.sgstPaise || 0) +
          Number(inv.igst_paise || inv.igstPaise || 0);
    const invGrossPaise =
      Number(inv.subtotal_paise ?? inv.subtotalPaise ?? 0) +
      invTaxPaise +
      Number(inv.round_off_paise ?? inv.roundOffPaise ?? 0);

    const baseSales = (
      await request(app).get(`/api/v1/reports/total-sales?startDate=${todayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie)
    ).body.report;

    // Exclude individual reservation
    const exclRes = await request(app)
      .post("/api/v1/report-exclusions/exclude")
      .set("Cookie", managerCookie)
      .send({
        targetKind: "reservation",
        targetId: reservationId,
        reason: "Test checkout entry — do not count"
      });
    expect(exclRes.status).toBe(200);

    // Reservation list shows excluded status & reason
    const resList = await request(app).get("/api/v1/reservations").set("Cookie", managerCookie);
    expect(resList.status).toBe(200);
    const foundRes = (resList.body.reservations || []).find((r: any) => r.id === reservationId);
    expect(foundRes.excludedFromReport).toBe(true);
    expect(foundRes.excludeReportReason).toBe("Test checkout entry — do not count");

    // Total Sales drops by invoice gross AND openUnbilledCount does NOT rise (no room food leak!)
    const afterSales = (
      await request(app).get(`/api/v1/reports/total-sales?startDate=${todayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie)
    ).body.report;
    expect(afterSales.hotelInvoices.grandTotalPaise).toBe(baseSales.hotelInvoices.grandTotalPaise - invGrossPaise);
    expect(afterSales.combined.grandTotalSalesPaise).toBe(baseSales.combined.grandTotalSalesPaise - invGrossPaise);
    expect(afterSales.roomService.openUnbilledCount).toBe(baseSales.roomService.openUnbilledCount);

    // Restore from Checkout Invoices side by invoice targetId -> also clears reservation flag cleanly
    const restoreViaInvoice = await request(app)
      .post("/api/v1/report-exclusions/restore")
      .set("Cookie", ownerCookie)
      .send({ targetKind: "invoice", targetId: inv.id });
    expect(restoreViaInvoice.status).toBe(200);

    const restoredResList = await request(app).get("/api/v1/reservations").set("Cookie", managerCookie);
    const restoredRes = (restoredResList.body.reservations || []).find((r: any) => r.id === reservationId);
    expect(restoredRes.excludedFromReport).toBe(false);
  });

  it("4. Surfaces Walk-In Overnight & Hourly Individual checkouts in Individual list and excludes/restores cleanly via stay target", async () => {
    const tomorrowIst = formatIstDateIso(Date.now() + 86400_000);
    const hourlyStartIso = new Date(Date.now() + 60_000).toISOString();
    const hourlyEndIso = new Date(Date.now() + 3 * 3600_000 + 60_000).toISOString();
    const avail = db.getRooms().filter(
      r => r.status === "available" && db.checkRoomTimeWindowAvailability(r.id, hourlyStartIso, hourlyEndIso).available
    );
    expect(avail.length).toBeGreaterThanOrEqual(2);
    const walkinRoom = avail[0];
    const hourlyRoom = avail[1];

    // 4a. Direct Walk-In Overnight Check-in (no prior reservation) -> Check-out
    const walkinCi = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        advancePaidPaise: 0,
        paymentMode: "Cash",
        skipIdReason: "Desk check-in",
        allocations: [
          {
            roomId: walkinRoom.id,
            roomNumber: walkinRoom.room_number,
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "₹",
            gstInclusive: false,
            gstPercent: 5,
            checkInDate: todayIst,
            checkOutDate: tomorrowIst,
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [
              {
                role: "Lead",
                name: "WalkIn Individual Guest",
                mobile: "9830077661",
                dob: "01/01/1990",
                nationality: "Indian",
                idType: "Aadhaar"
              }
            ]
          }
        ]
      });
    expect(walkinCi.status).toBe(201);
    const walkinStayId = walkinCi.body.stayIds[0] as string;

    const walkinSettle = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: walkinStayId,
        paymentMode: "Cash"
      });
    expect(walkinSettle.status).toBe(201);
    const walkinInv = walkinSettle.body.invoice;
    const walkinTax =
      walkinInv.total_tax_paise !== undefined && walkinInv.total_tax_paise !== null
        ? Number(walkinInv.total_tax_paise || 0)
        : Number(walkinInv.cgst_paise || walkinInv.cgstPaise || 0) +
          Number(walkinInv.sgst_paise || walkinInv.sgstPaise || 0);
    const walkinGross = Number(walkinInv.subtotal_paise ?? walkinInv.subtotalPaise ?? 0) + walkinTax;

    // 4b. Hourly Day-Use Check-in -> Check-out
    const enableHourlyRes = await request(app)
      .put("/api/v1/settings/hourly-stay")
      .set("Cookie", ownerCookie)
      .send({ enabled: true });
    expect(enableHourlyRes.status).toBe(200);
    const hourlyCi = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "hourly",
        advancePaidPaise: 0,
        paymentMode: "Cash",
        skipIdReason: "Hourly desk verification",
        allocations: [
          {
            roomId: hourlyRoom.id,
            roomNumber: hourlyRoom.room_number,
            stayType: "hourly",
            hoursBooked: 3,
            expectedCheckInAt: hourlyStartIso,
            expectedCheckOutAt: hourlyEndIso,
            manualAmountPaise: 80000,
            rentPerNightPaise: 80000,
            priceReason: "Standard 3h package",
            discount: 0,
            discountType: "₹",
            gstInclusive: false,
            gstPercent: 5,
            checkInDate: todayIst,
            checkOutDate: todayIst,
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [
              {
                role: "Lead",
                name: "Hourly Individual Guest",
                mobile: "9830077662",
                dob: "01/01/1992",
                nationality: "Indian",
                idType: "Aadhaar"
              }
            ]
          }
        ]
      });
    expect(hourlyCi.status, JSON.stringify(hourlyCi.body)).toBe(201);
    const hourlyStayId = hourlyCi.body.stayIds[0] as string;

    const hourlySettle = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: hourlyStayId,
        paymentMode: "UPI"
      });
    expect(hourlySettle.status).toBe(201);
    const hourlyInv = hourlySettle.body.invoice;
    const hourlyTax =
      hourlyInv.total_tax_paise !== undefined && hourlyInv.total_tax_paise !== null
        ? Number(hourlyInv.total_tax_paise || 0)
        : Number(hourlyInv.cgst_paise || hourlyInv.cgstPaise || 0) +
          Number(hourlyInv.sgst_paise || hourlyInv.sgstPaise || 0);
    const hourlyGross = Number(hourlyInv.subtotal_paise ?? hourlyInv.subtotalPaise ?? 0) + hourlyTax;

    // Default /reservations remains backward-compatible; ?includeWalkInCheckouts=true includes both checked-out stays
    const defaultListRes = await request(app).get("/api/v1/reservations").set("Cookie", managerCookie);
    expect(defaultListRes.status).toBe(200);
    expect((defaultListRes.body.reservations || []).some((r: any) => r.id === walkinStayId)).toBe(false);

    const indWithWalkinsRes = await request(app)
      .get("/api/v1/reservations?includeWalkInCheckouts=true&status=checked_out")
      .set("Cookie", managerCookie);
    expect(indWithWalkinsRes.status).toBe(200);
    const walkinCard = (indWithWalkinsRes.body.reservations || []).find((r: any) => r.stayId === walkinStayId);
    const hourlyCard = (indWithWalkinsRes.body.reservations || []).find((r: any) => r.stayId === hourlyStayId);
    expect(walkinCard).toBeDefined();
    expect(walkinCard.recordKind).toBe("walkin_checkout");
    expect(walkinCard.invoiceTotalPaise).toBe(walkinGross);
    expect(hourlyCard).toBeDefined();
    expect(hourlyCard.source).toBe("hourly");
    expect(hourlyCard.invoiceTotalPaise).toBe(hourlyGross);

    // Baseline reports
    const baseSales = (
      await request(app).get(`/api/v1/reports/total-sales?startDate=${todayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie)
    ).body.report;
    const baseHourly = (
      await request(app).get(`/api/v1/reports/hourly-stays?fromDate=${todayIst}&toDate=${todayIst}`).set("Cookie", ownerCookie)
    ).body;

    // Exclude both via targetKind: "stay"
    const exclWalkin = await request(app)
      .post("/api/v1/report-exclusions/exclude")
      .set("Cookie", managerCookie)
      .send({ targetKind: "stay", targetId: walkinStayId, reason: "Walk-in complimentary adjustment" });
    expect(exclWalkin.status).toBe(200);

    const exclHourly = await request(app)
      .post("/api/v1/report-exclusions/exclude")
      .set("Cookie", managerCookie)
      .send({ targetKind: "stay", targetId: hourlyStayId, reason: "Hourly test bill" });
    expect(exclHourly.status).toBe(200);

    // Both show Excluded in Individual list & dropped from Total Sales + Hourly Stays report
    const afterList = (
      await request(app)
        .get("/api/v1/reservations?includeWalkInCheckouts=true&status=checked_out")
        .set("Cookie", managerCookie)
    ).body.reservations;
    expect(afterList.find((r: any) => r.stayId === walkinStayId).excludedFromReport).toBe(true);
    expect(afterList.find((r: any) => r.stayId === hourlyStayId).excludedFromReport).toBe(true);

    const afterSales = (
      await request(app).get(`/api/v1/reports/total-sales?startDate=${todayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie)
    ).body.report;
    expect(afterSales.hotelInvoices.grandTotalPaise).toBe(
      baseSales.hotelInvoices.grandTotalPaise - walkinGross - hourlyGross
    );

    const afterHourly = (
      await request(app).get(`/api/v1/reports/hourly-stays?fromDate=${todayIst}&toDate=${todayIst}`).set("Cookie", ownerCookie)
    ).body;
    expect(afterHourly.totalHourlyStays).toBe(baseHourly.totalHourlyStays - 1);

    // Restore both and confirm Total Sales & Hourly Stays return cleanly to baseline
    expect(
      (
        await request(app)
          .post("/api/v1/report-exclusions/restore")
          .set("Cookie", ownerCookie)
          .send({ targetKind: "stay", targetId: walkinStayId })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .post("/api/v1/report-exclusions/restore")
          .set("Cookie", ownerCookie)
          .send({ targetKind: "stay", targetId: hourlyStayId })
      ).status
    ).toBe(200);

    const restoredSales = (
      await request(app).get(`/api/v1/reports/total-sales?startDate=${todayIst}&endDate=${todayIst}`).set("Cookie", ownerCookie)
    ).body.report;
    expect(restoredSales.hotelInvoices.grandTotalPaise).toBe(baseSales.hotelInvoices.grandTotalPaise);
  });
});
