import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  resolveAccommodationGstRateFromTariff,
  buildTaxBreakdownFromInvoice
} from "@coastal-view/shared";
import { mapInvoiceRecordToPrintData } from "../src/modules/printing/invoice-mapper.js";

describe("GST ₹7,000 Slab Threshold (<=7000: 5%, >7000: 18%) & Manual Overrides", () => {
  let managerCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(loginRes.status).toBe(200);
    managerCookie = loginRes.headers["set-cookie"];
  });

  it("shared helpers apply 5% at <=₹7,000, 18% over ₹7,000, and support manual overrides", () => {
    expect(resolveAccommodationGstRateFromTariff(700000)).toBe(5);
    expect(resolveAccommodationGstRateFromTariff(700100)).toBe(18);
    expect(resolveAccommodationGstRateFromTariff(700000, "18")).toBe(18);
    expect(resolveAccommodationGstRateFromTariff(900000, "5")).toBe(5);
    expect(resolveAccommodationGstRateFromTariff(900000, "0")).toBe(0);

    const mixedBreakdown = buildTaxBreakdownFromInvoice([
      { amountPaise: 800000, taxRatePercent: 18, cgstPaise: 72000, sgstPaise: 72000 },
      { amountPaise: 100000, taxRatePercent: 5, cgstPaise: 2500, sgstPaise: 2500 }
    ]);
    expect(mixedBreakdown).toHaveLength(2);
    expect(mixedBreakdown[0].ratePercent).toBe(5);
    expect(mixedBreakdown[1].ratePercent).toBe(18);
    expect(mixedBreakdown[1].cgstPercent).toBe(9);
  });

  it("db slabs and getEffectiveTaxRate switch at ₹7,000 boundary", () => {
    expect(db.getEffectiveTaxRate("room_accommodation", 250000)).toBe(5);
    expect(db.getEffectiveTaxRate("room_accommodation", 700000)).toBe(5);
    expect(db.getEffectiveTaxRate("room_accommodation", 700100)).toBe(18);
    expect(db.getEffectiveTaxRate("room_accommodation", 1000000)).toBe(18);
    expect(db.getEffectiveTaxRate("restaurant_food", 1000000)).toBe(5);
  });

  it("individual checkout applies 18% GST for tariff >₹7,000 and allows manual GST change in final invoice", async () => {
    const cleanFreeRooms = db.getRooms().filter(
      r => r.status === "available" && !db.findActiveStayByRoomNumber(r.room_number)
    );
    const targetRoom8000 = cleanFreeRooms[0];
    const targetRoom5000 = cleanFreeRooms[1];
    expect(targetRoom8000).toBeDefined();
    expect(targetRoom5000).toBeDefined();

    // Check in Room A at ₹8,000/night (exceeds ₹7,000 -> 18% GST)
    const ciHigh = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", managerCookie)
      .send({
        stayType: "overnight",
        paymentMode: "cash",
        advancePaidPaise: 0,
        allocations: [
          {
            roomId: targetRoom8000.id,
            roomNumber: targetRoom8000.room_number,
            rentPerNightPaise: 800000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 18,
            gstRateMode: "auto",
            checkInDate: "2027-01-10",
            checkOutDate: "2027-01-11",
            guests: [{ role: "Lead", name: "Luxury Guest", mobile: "9830099111" }]
          }
        ]
      });
    expect(ciHigh.status).toBe(201);

    // Folio preview for ₹8,000/night room should show 18% (9% CGST + 9% SGST = 72000 + 72000)
    const folioRes = await request(app)
      .get(`/api/v1/checkout/folio/${targetRoom8000.room_number}`)
      .set("Cookie", managerCookie);
    expect(folioRes.status).toBe(200);
    expect(folioRes.body.roomGstPercent).toBe(18);
    expect(folioRes.body.cgstPaise).toBe(72000);
    expect(folioRes.body.sgstPaise).toBe(72000);

    // Settle Room A with Auto rule -> 18% GST on Final Invoice & Print Data
    const settleHigh = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", managerCookie)
      .send({
        stayId: folioRes.body.stayId,
        paymentMode: "upi",
        gstMode: "auto",
        customerName: "Luxury Guest"
      });
    expect(settleHigh.status).toBe(201);
    const invHigh = settleHigh.body.invoice;
    expect(invHigh.subtotalPaise).toBe(800000);
    expect(invHigh.cgstPaise).toBe(72000);
    expect(invHigh.sgstPaise).toBe(72000);
    expect(invHigh.items[0].taxRatePercent).toBe(18);

    const storedHigh = db.findInvoiceById(invHigh.id)!;
    const printHigh = mapInvoiceRecordToPrintData(storedHigh);
    expect(printHigh.taxBreakdown[0].ratePercent).toBe(18);
    expect(printHigh.taxBreakdown[0].cgstPercent).toBe(9);
    expect(printHigh.taxBreakdown[0].sgstPercent).toBe(9);

    // Check in Room B at ₹5,000/night, then override GST to 18% at checkout
    const ciLow = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", managerCookie)
      .send({
        stayType: "overnight",
        paymentMode: "cash",
        advancePaidPaise: 0,
        allocations: [
          {
            roomId: targetRoom5000.id,
            roomNumber: targetRoom5000.room_number,
            rentPerNightPaise: 500000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 5,
            gstRateMode: "auto",
            checkInDate: "2027-01-10",
            checkOutDate: "2027-01-11",
            guests: [{ role: "Lead", name: "Override Guest", mobile: "9830099222" }]
          }
        ]
      });
    expect(ciLow.status).toBe(201);
    const folioLow = await request(app)
      .get(`/api/v1/checkout/folio/${targetRoom5000.room_number}`)
      .set("Cookie", managerCookie);
    expect(folioLow.status).toBe(200);
    expect(folioLow.body.roomGstPercent).toBe(5);

    const settleOverride = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", managerCookie)
      .send({
        stayId: folioLow.body.stayId,
        paymentMode: "cash",
        gstMode: "18",
        gstOverridePercent: 18,
        customerName: "Override Guest"
      });
    expect(settleOverride.status).toBe(201);
    const invOverride = settleOverride.body.invoice;
    expect(invOverride.cgstPaise).toBe(45000); // 9% of 500000
    expect(invOverride.sgstPaise).toBe(45000);
    expect(invOverride.items[0].taxRatePercent).toBe(18);
  });

  it("group bookings apply <=₹7,000 -> 5% / >₹7,000 -> 18% and allow manual GST change at group checkout", async () => {
    const cleanFreeRooms = db.getRooms().filter(
      r => r.status === "available" && !db.findActiveStayByRoomNumber(r.room_number)
    );
    const rLow = cleanFreeRooms[2] || cleanFreeRooms[0];
    const rHigh = cleanFreeRooms[3] || cleanFreeRooms[1];
    expect(rLow).toBeDefined();
    expect(rHigh).toBeDefined();

    // 1. Price preview with mixed slabs: 700000 -> 5% (35000), 800000 -> 18% (144000)
    const previewRes = await request(app)
      .post("/api/v1/group-bookings/price-preview")
      .set("Cookie", managerCookie)
      .send({
        gstRateMode: "auto",
        rooms: [
          {
            roomId: rLow.id,
            roomNumber: rLow.room_number,
            roomTypeName: "Standard",
            checkInAt: "2027-02-15T12:00:00+05:30",
            checkOutAt: "2027-02-16T09:30:00+05:30",
            appliedRatePaise: 700000
          },
          {
            roomId: rHigh.id,
            roomNumber: rHigh.room_number,
            roomTypeName: "Suite",
            checkInAt: "2027-02-15T12:00:00+05:30",
            checkOutAt: "2027-02-16T09:30:00+05:30",
            appliedRatePaise: 800000
          }
        ]
      });
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.summary.totalTaxPaise).toBe(35000 + 144000);
    expect(previewRes.body.summary.rateSummaries.map((s: any) => s.ratePercent)).toEqual([5, 18]);

    // 2. Create group booking, check in, then override GST to 5% at Group Checkout
    const createRes = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", managerCookie)
      .send({
        saveMode: "confirmed",
        groupName: "Slab Boundary Group",
        purpose: "corporate",
        source: "walk_in",
        billToType: "lead_guest",
        leadGuest: { fullName: "Group Lead", mobile: "9830088111" },
        checkInAt: "2027-02-18T12:00:00+05:30",
        checkOutAt: "2027-02-19T09:30:00+05:30",
        gstRateMode: "auto",
        rooms: [
          {
            roomId: rHigh.id,
            roomNumber: rHigh.room_number,
            appliedRatePaise: 800000,
            adultsCount: 2
          }
        ]
      });
    expect(createRes.status).toBe(201);
    const groupId = createRes.body.group.id;
    expect(createRes.body.pricing.totalTaxPaise).toBe(144000); // Auto 18%

    const checkInRes = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/check-in`)
      .set("Cookie", managerCookie)
      .send({ skipIdReason: "Test verified" });
    expect(checkInRes.status).toBe(200);

    // Override GST to 5% right at Group Check-out
    const coRes = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/check-out`)
      .set("Cookie", managerCookie)
      .send({
        paymentMode: "UPI",
        gstRateMode: "5",
        gstOverridePercent: 5
      });
    expect(coRes.status).toBe(201);
    expect(coRes.body.invoice.cgst_paise).toBe(20000); // 2.5% of 800000
    expect(coRes.body.invoice.sgst_paise).toBe(20000);
    expect(coRes.body.invoice.items[0].taxRatePercent).toBe(5);
  });
});
