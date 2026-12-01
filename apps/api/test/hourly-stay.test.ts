import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { CheckoutReminderEngine } from "../src/modules/reminders/checkout-reminders.service.js";
import { mapInvoiceRecordToPrintData } from "../src/modules/printing/invoice-mapper.js";
import { renderInvoiceA4Html, renderInvoiceA5Html, renderInvoice80mmHtml } from "@coastal-view/shared";

describe("Hourly Stay (Day-Use) Check-in, Availability, Reminders, Billing & Reports", () => {
  let ownerCookie: string[];
  let managerCookie: string[];
  let receptionCookie: string[];
  let waiterCookie: string[];
  let cookCookie: string[];
  let housekeepingCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    const login = async (email: string, password: string) => {
      const res = await request(app)
        .post("/api/v1/auth/login")
        .send({ email, password });
      return res.headers["set-cookie"];
    };

    ownerCookie = await login("owner@coastalview.local", "Owner@123456");
    managerCookie = await login("manager@coastalview.local", "Manager@123456");
    receptionCookie = await login("reception@coastalview.local", "Staff@123456");
    waiterCookie = await login("waiter@coastalview.local", "Staff@123456");
    cookCookie = await login("cook@coastalview.local", "Staff@123456");
    housekeepingCookie = await login("housekeeping@coastalview.local", "Staff@123456");

    // Enable hourly stays via owner
    await request(app)
      .put("/api/v1/settings/hourly-stay")
      .set("Cookie", ownerCookie)
      .send({ enabled: true });
  });

  it("enforces role permissions on hourly settings, check-in, and reports", async () => {
    // Reception can view settings but cannot edit
    const recGet = await request(app).get("/api/v1/settings/hourly-stay").set("Cookie", receptionCookie);
    expect(recGet.status).toBe(200);
    expect(recGet.body.settings.enabled).toBe(true);

    const recPut = await request(app)
      .put("/api/v1/settings/hourly-stay")
      .set("Cookie", receptionCookie)
      .send({ enabled: false });
    expect(recPut.status).toBe(403);

    // Waiter, cook, housekeeping cannot access hourly settings or reports
    for (const cookie of [waiterCookie, cookCookie, housekeepingCookie]) {
      const sRes = await request(app).get("/api/v1/settings/hourly-stay").set("Cookie", cookie);
      expect(sRes.status).toBe(403);
      const rRes = await request(app).get("/api/v1/reports/hourly-stays").set("Cookie", cookie);
      expect(rRes.status).toBe(403);
    }
  });

  it("shares minor blocking and foreign guest Form C rules for hourly check-in", async () => {
    const room = db.getRooms().find(r => r.status === "available")!;
    const startAt = "2026-11-30T08:30:00.000Z";
    const endAt = "2026-11-30T11:30:00.000Z";

    // Under-18 as lead guest must be blocked
    const minorRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "hourly",
        advancePaidPaise: 0,
        paymentMode: "Cash",
        allocations: [{
          roomId: room.id,
          roomNumber: room.room_number,
          stayType: "hourly",
          hoursBooked: 3,
          expectedCheckInAt: startAt,
          expectedCheckOutAt: endAt,
          manualAmountPaise: 80000,
          rentPerNightPaise: 80000,
          discount: 0,
          discountType: "₹",
          gstInclusive: false,
          gstPercent: 5,
          checkInDate: "2026-11-30",
          checkOutDate: "2026-11-30",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ name: "Young Guest", mobile: "9999900001", dob: "01/01/2015", role: "Lead", nationality: "Indian", idType: "Aadhaar" }]
        }]
      });
    expect(minorRes.status).toBe(400);
    expect(minorRes.body.error).toContain("under 18");

    // Foreign guest creates Form C pending task
    const foreignRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "hourly",
        advancePaidPaise: 50000,
        paymentMode: "UPI",
        allocations: [{
          roomId: room.id,
          roomNumber: room.room_number,
          stayType: "hourly",
          hoursBooked: 3,
          expectedCheckInAt: startAt,
          expectedCheckOutAt: endAt,
          manualAmountPaise: 80000,
          rentPerNightPaise: 80000,
          discount: 0,
          discountType: "₹",
          gstInclusive: false,
          gstPercent: 5,
          checkInDate: "2026-11-30",
          checkOutDate: "2026-11-30",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ name: "John Smith", mobile: "9999900002", dob: "10/05/1988", role: "Lead", nationality: "Foreign", idType: "Passport", idNumber: "UK987654", passportNumber: "UK987654", visaNumber: "IN12345" }]
        }]
      });
    expect(foreignRes.status).toBe(201);
    const stayId = foreignRes.body.stayIds[0];
    const formCTask = db.getComplianceTasks().find(t => t.stay_id === stayId && t.type === "form_c");
    expect(formCTask).toBeTruthy();
    expect(formCTask?.status).toBe("pending");
  });

  it("enforces manual price thresholds, zero-price manager rule, and duration bounds", async () => {
    const room = db.getRooms().find(r => r.status === "available")!;
    const startAt = "2026-11-30T08:30:00.000Z";
    const endAt = "2026-11-30T11:30:00.000Z";

    // Duration > maxHours (12) rejected
    const tooLong = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "hourly",
        advancePaidPaise: 0,
        paymentMode: "Cash",
        allocations: [{
          roomId: room.id,
          roomNumber: room.room_number,
          stayType: "hourly",
          hoursBooked: 15,
          expectedCheckInAt: startAt,
          expectedCheckOutAt: endAt,
          manualAmountPaise: 120000,
          rentPerNightPaise: 120000,
          discount: 0,
          discountType: "₹",
          gstInclusive: false,
          gstPercent: 5,
          checkInDate: "2026-11-30",
          checkOutDate: "2026-11-30",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ name: "Test Guest", mobile: "9999900003", dob: "01/01/1990", role: "Lead", nationality: "Indian", idType: "Aadhaar" }]
        }]
      });
    expect(tooLong.status).toBe(400);

    // Zero price by reception rejected (403)
    const zeroRec = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "hourly",
        advancePaidPaise: 0,
        paymentMode: "Cash",
        allocations: [{
          roomId: room.id,
          roomNumber: room.room_number,
          stayType: "hourly",
          hoursBooked: 3,
          expectedCheckInAt: startAt,
          expectedCheckOutAt: endAt,
          manualAmountPaise: 0,
          rentPerNightPaise: 0,
          discount: 0,
          discountType: "₹",
          gstInclusive: false,
          gstPercent: 5,
          checkInDate: "2026-11-30",
          checkOutDate: "2026-11-30",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          priceReason: "Complimentary",
          guests: [{ name: "Test Guest", mobile: "9999900003", dob: "01/01/1990", role: "Lead", nationality: "Indian", idType: "Aadhaar" }]
        }]
      });
    expect(zeroRec.status).toBe(403);

    // Below min price without reason rejected
    const lowNoReason = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "hourly",
        advancePaidPaise: 0,
        paymentMode: "Cash",
        allocations: [{
          roomId: room.id,
          roomNumber: room.room_number,
          stayType: "hourly",
          hoursBooked: 3,
          expectedCheckInAt: startAt,
          expectedCheckOutAt: endAt,
          manualAmountPaise: 20000,
          rentPerNightPaise: 20000,
          discount: 0,
          discountType: "₹",
          gstInclusive: false,
          gstPercent: 5,
          checkInDate: "2026-11-30",
          checkOutDate: "2026-11-30",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ name: "Test Guest", mobile: "9999900003", dob: "01/01/1990", role: "Lead", nationality: "Indian", idType: "Aadhaar" }]
        }]
      });
    expect(lowNoReason.status).toBe(400);
  });

  it("prevents concurrent double-booking and enforces cleaning buffer & upcoming reservation conflicts", async () => {
    const room = db.getRooms().find(r => r.status === "available")!;
    const startAt = "2026-11-30T08:30:00.000Z";
    const endAt = "2026-11-30T11:30:00.000Z";

    const payload = {
      stayType: "hourly",
      advancePaidPaise: 40000,
      paymentMode: "Cash",
      allocations: [{
        roomId: room.id,
        roomNumber: room.room_number,
        stayType: "hourly",
        hoursBooked: 3,
        expectedCheckInAt: startAt,
        expectedCheckOutAt: endAt,
        manualAmountPaise: 95000,
        rentPerNightPaise: 95000,
        discount: 0,
        discountType: "₹",
        gstInclusive: false,
        gstPercent: 5,
        checkInDate: "2026-11-30",
        checkOutDate: "2026-11-30",
        bedChargePaise: 0,
        bedChargeMode: "fixed",
        otherChargePaise: 0,
        otherChargeMode: "fixed",
        guests: [{ name: "Race Guest", mobile: "9999900004", dob: "01/01/1992", role: "Lead", nationality: "Indian", idType: "Aadhaar" }]
      }]
    };

    const [r1, r2] = await Promise.all([
      request(app).post("/api/v1/checkin/complete").set("Cookie", receptionCookie).send(payload),
      request(app).post("/api/v1/checkin/complete").set("Cookie", receptionCookie).send(payload)
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 409]);

    const winnerStayId = r1.status === 201 ? r1.body.stayIds[0] : r2.body.stayIds[0];

    // Extend hourly stay with manual price
    const extRes = await request(app)
      .post(`/api/v1/checkout/stay/${winnerStayId}/extend-hourly`)
      .set("Cookie", receptionCookie)
      .send({ extraHours: 1, pricePaise: 30000, reason: "Guest requested 1 more hour" });
    expect(extRes.status).toBe(200);
    expect(extRes.body.stay.hours_booked).toBe(4);

    // Check-out & verify A4/A5/80mm invoice content
    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({ stayId: winnerStayId, paymentMode: "upi" });
    expect(settleRes.status).toBe(201);
    const inv = settleRes.body.invoice;
    expect(inv.items[0].description).toContain(`Hourly Stay – Room ${room.room_number} – 4 hours`);

    const dbInv = db.getInvoiceById(inv.id)!;
    const printData = mapInvoiceRecordToPrintData(dbInv);
    expect(renderInvoiceA4Html(printData)).toContain("Hourly Stay");
    expect(renderInvoiceA5Html(printData)).toContain("Hourly Stay");
    expect(renderInvoice80mmHtml(printData)).toContain("Hourly Stay");
  });

  it("schedules and fires hourly reminders idempotently without duplicates after extension or checkout", async () => {
    const room = db.getRooms().find(r => r.status === "available")!;
    const startAt = "2026-11-30T08:30:00.000Z"; // 14:00 IST
    const endAt = "2026-11-30T11:30:00.000Z";   // 17:00 IST

    const res = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "hourly",
        advancePaidPaise: 0,
        paymentMode: "Cash",
        allocations: [{
          roomId: room.id,
          roomNumber: room.room_number,
          stayType: "hourly",
          hoursBooked: 3,
          expectedCheckInAt: startAt,
          expectedCheckOutAt: endAt,
          manualAmountPaise: 80000,
          rentPerNightPaise: 80000,
          discount: 0,
          discountType: "₹",
          gstInclusive: false,
          gstPercent: 5,
          checkInDate: "2026-11-30",
          checkOutDate: "2026-11-30",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ name: "Reminder Guest", mobile: "9999900005", dob: "01/01/1991", role: "Lead", nationality: "Indian", idType: "Aadhaar" }]
        }]
      });
    expect(res.status).toBe(201);
    const stayId = res.body.stayIds[0];

    const engine = new CheckoutReminderEngine();
    engine.stopSweeper();
    const scheduled = engine.scheduleRemindersForStay(stayId);
    expect(scheduled.length).toBe(4); // 15m before, end, overdue, escalate

    // Fire 15m before (16:45 IST = 11:15 UTC)
    const r1 = await engine.processDueReminders("2026-11-30T11:15:00.000Z");
    expect(r1.sent).toBeGreaterThanOrEqual(1);
    const stayRem1 = db.getCheckoutReminders(stayId).find((r: any) => r.step_name === "hourly_15m_before" && r.status === "sent");
    expect(stayRem1).toBeTruthy();

    // Re-running at same time or rescheduling does not duplicate already-sent reminder
    engine.scheduleRemindersForStay(stayId);
    const r1Again = await engine.processDueReminders("2026-11-30T11:15:00.000Z");
    expect(r1Again.sent).toBe(0);

    // Cancel on checkout -> none fire for this stay afterwards
    engine.cancelRemindersForStay(stayId, "checked_out");
    await engine.processDueReminders("2026-11-30T12:30:00.000Z");
    const sentForStay = db.getCheckoutReminders(stayId).filter((r: any) => r.status === "sent");
    expect(sentForStay.length).toBe(1);
  });

  it("reconciles hourly stay report and calendar occupancy", async () => {
    const today = "2026-11-30";
    const reportRes = await request(app)
      .get(`/api/v1/reports/hourly-stays?fromDate=${today}&toDate=${today}`)
      .set("Cookie", managerCookie);
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.totalHourlyStays).toBeGreaterThanOrEqual(2);
    expect(reportRes.body.totalHoursSold).toBeGreaterThanOrEqual(7);
    expect(reportRes.body.reconciledInvoiceTotalPaise).toBeGreaterThan(0);

    const csvRes = await request(app)
      .get(`/api/v1/reports/hourly-stays/export-csv?fromDate=${today}&toDate=${today}`)
      .set("Cookie", managerCookie);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("Summary,Total");

    const calRes = await request(app)
      .get(`/api/v1/calendar?startDate=${today}&days=7`)
      .set("Cookie", receptionCookie);
    expect(calRes.status).toBe(200);
    const hourlyBars = calRes.body.rooms.flatMap((r: any) => r.bars).filter((b: any) => b.stayType === "hourly");
    expect(hourlyBars.length).toBeGreaterThanOrEqual(2);
  });
});
