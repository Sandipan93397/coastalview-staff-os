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

describe("With GST / Without GST Universal Toggle & Billing Parity", () => {
  let ownerCookie: string[];
  let managerCookie: string[];
  let receptionCookie: string[];
  let waiterCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    const login = async (email: string, password: string) => {
      const res = await request(app).post("/api/v1/auth/login").send({ email, password });
      expect(res.status).toBe(200);
      return res.headers["set-cookie"];
    };

    ownerCookie = await login("owner@coastalview.local", "Owner@123456");
    managerCookie = await login("manager@coastalview.local", "Manager@123456");
    receptionCookie = await login("reception@coastalview.local", "Staff@123456");
    waiterCookie = await login("waiter@coastalview.local", "Staff@123456");

    const hsRes = await request(app)
      .put("/api/v1/settings/hourly-stay")
      .set("Cookie", ownerCookie)
      .send({ enabled: true });
    expect(hsRes.status).toBe(200);
  });

  it("1. Individual reservation preserves Without GST ('0') across quote, create, list, calendar & edit toggle", async () => {
    const quoteZero = await request(app)
      .post("/api/v1/reservations/quote")
      .set("Cookie", receptionCookie)
      .send({
        roomId: "rm_104",
        checkInDate: "2027-01-10",
        checkOutDate: "2027-01-12",
        ratePerNightPaise: 300000,
        gstRateMode: "0",
        gstOverridePercent: 0
      });
    expect(quoteZero.status).toBe(200);
    expect(quoteZero.body.quote.gstPaise).toBe(0);
    expect(quoteZero.body.quote.gstPercent).toBe(0);

    const createRes = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionCookie)
      .send({
        roomId: "rm_104",
        checkInDate: "2027-01-10",
        checkOutDate: "2027-01-12",
        guestName: "Exempt Reservation Guest",
        mobile: "9830011104",
        ratePerNightPaise: 300000,
        gstRateMode: "0",
        gstOverridePercent: 0
      });
    expect(createRes.status).toBe(201);
    const resId = createRes.body.reservationId;

    const listRes = await request(app)
      .get("/api/v1/reservations")
      .set("Cookie", receptionCookie);
    expect(listRes.status).toBe(200);
    const createdItem = listRes.body.reservations.find((r: any) => r.id === resId);
    expect(createdItem.gstRateMode).toBe("0");
    expect(createdItem.gstRatePercent).toBe(0);

    const calRes = await request(app)
      .get("/api/v1/reservations/calendar?from=2027-01-10&to=2027-01-12")
      .set("Cookie", receptionCookie);
    expect(calRes.status).toBe(200);
    const room104 = calRes.body.rooms.find((r: any) => r.roomNumber === "104");
    expect(room104.dayStatuses["2027-01-10"].status).toBe("reserved");
    expect(room104.dayStatuses["2027-01-10"].gstRateMode).toBe("0");
    expect(room104.dayStatuses["2027-01-10"].gstRatePercent).toBe(0);

    // Edit toggle to With GST (5%)
    const patchWithGst = await request(app)
      .patch(`/api/v1/reservations/${resId}`)
      .set("Cookie", receptionCookie)
      .send({
        gstRateMode: "5",
        gstOverridePercent: 5
      });
    expect(patchWithGst.status).toBe(200);

    const listAfterWith = await request(app).get("/api/v1/reservations").set("Cookie", receptionCookie);
    const afterWithItem = listAfterWith.body.reservations.find((r: any) => r.id === resId);
    expect(afterWithItem.gstRateMode).toBe("5");
    expect(afterWithItem.gstRatePercent).toBe(5);

    // Edit toggle back to Without GST ('0')
    const patchWithoutGst = await request(app)
      .patch(`/api/v1/reservations/${resId}`)
      .set("Cookie", receptionCookie)
      .send({
        gstRateMode: "0",
        gstOverridePercent: 0
      });
    expect(patchWithoutGst.status).toBe(200);

    const listAfterZero = await request(app).get("/api/v1/reservations").set("Cookie", receptionCookie);
    const afterZeroItem = listAfterZero.body.reservations.find((r: any) => r.id === resId);
    expect(afterZeroItem.gstRateMode).toBe("0");
    expect(afterZeroItem.gstRatePercent).toBe(0);
  });

  it("2. Website booking confirm stores chosen Without GST ('0') on confirmed reservation", async () => {
    const cryptoMod = await import("crypto");
    const payload = {
      externalReference: "WEB-GST-TOGGLE-1",
      roomTypeId: "rt_deluxe",
      checkInDate: "2027-02-01",
      checkOutDate: "2027-02-03",
      guestName: "Website Zero GST Guest",
      guestPhone: "9830022105",
      guestEmail: "web.zero@example.com",
      adults: 2,
      children: 0,
      roomsCount: 1,
      payment: { gatewayReference: "PAY-GST-1", amountPaise: 200000, paymentMode: "UPI", verified: true }
    };
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = cryptoMod
      .createHmac("sha256", "sec_coastal_view_hmac_secret_mandarmani_991823")
      .update(`${ts}.${JSON.stringify(payload)}`)
      .digest("hex");

    const wbRes = await request(app)
      .post("/api/v1/integrations/website/bookings")
      .set("X-Api-Key", "cv_live_sk_mandarmani_website_2026")
      .set("X-Timestamp", ts)
      .set("X-Signature", sig)
      .send(payload);
    expect(wbRes.status).toBe(201);

    const confirmRes = await request(app)
      .post("/api/v1/calendar/confirm")
      .set("Cookie", managerCookie)
      .send({
        bookingId: wbRes.body.id,
        roomId: "rm_105",
        gstRateMode: "0",
        gstOverridePercent: 0
      });
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.success).toBe(true);

    const listRes = await request(app).get("/api/v1/reservations").set("Cookie", managerCookie);
    const confirmedRes = listRes.body.reservations.find((r: any) => r.id === confirmRes.body.reservationId);
    expect(confirmedRes).toBeDefined();
    expect(confirmedRes.gstRateMode).toBe("0");
    expect(confirmedRes.gstRatePercent).toBe(0);
  });

  it("3. Check-in Without GST ('0') + POS room food order produces ₹0 GST at folio preview & settle, or previews With GST cleanly", async () => {
    const today = new Date().toISOString().split("T")[0];
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split("T")[0];

    const ciRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "overnight",
        advancePaidPaise: 0,
        paymentMode: "Cash",
        allocations: [{
          roomId: "rm_103",
          roomNumber: "103",
          rentPerNightPaise: 250000,
          discount: 0,
          discountType: "₹",
          gstInclusive: false,
          gstPercent: 0,
          gstRateMode: "0",
          gstOverridePercent: 0,
          checkInDate: today,
          checkOutDate: tomorrow,
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ role: "Lead", name: "Exempt Checkin Guest", mobile: "9830033103", dob: "01/01/1990", nationality: "Indian", idType: "Aadhaar" }]
        }]
      });
    expect(ciRes.status).toBe(201);
    const stayId = ciRes.body.stayIds[0];

    const ordRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "room",
        roomNumber: "103",
        items: [{ menuItemId: "item_tea", quantity: 2 }],
        paymentMethod: "room_bill"
      });
    expect(ordRes.status).toBe(201);

    // Folio inherits Without GST ('0') and zeroes BOTH room and food GST
    const folioZero = await request(app)
      .get("/api/v1/checkout/folio/103")
      .set("Cookie", receptionCookie);
    expect(folioZero.status).toBe(200);
    expect(folioZero.body.gstMode).toBe("0");
    expect(folioZero.body.cgstPaise).toBe(0);
    expect(folioZero.body.sgstPaise).toBe(0);
    expect(folioZero.body.totalGstPaise).toBe(0);

    // Settle with Without GST ('0') -> final invoice has ₹0 GST and NO GSTIN numbers/headers
    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId,
        paymentMode: "upi",
        customerGstin: "19AAACH1234F1Z5",
        gstMode: "0",
        gstOverridePercent: 0
      });
    expect(settleRes.status).toBe(201);
    expect(settleRes.body.invoice.cgstPaise).toBe(0);
    expect(settleRes.body.invoice.sgstPaise).toBe(0);
    expect(settleRes.body.invoice.hotelGstin).toBe("");
    expect(settleRes.body.invoice.gstin).toBe("");
    expect(settleRes.body.invoice.isWithoutGst).toBe(true);
    expect(settleRes.body.invoice.documentTitle).toBe("INVOICE");
    for (const item of settleRes.body.invoice.items) {
      expect(item.taxRatePercent).toBe(0);
      expect(item.cgstPaise).toBe(0);
      expect(item.sgstPaise).toBe(0);
    }

    for (const fmt of ["a4", "a5", "80mm"]) {
      const prevRes = await request(app)
        .get(`/api/v1/printing/preview/${settleRes.body.invoice.id}?format=${fmt}`)
        .set("Cookie", receptionCookie);
      expect(prevRes.status).toBe(200);
      expect(prevRes.body.html).toContain(settleRes.body.invoice.invoiceNumber);
      expect(prevRes.body.html).toContain("INVOICE");
      expect(prevRes.body.html).not.toContain("19BDJPD6308M1Z9");
      expect(prevRes.body.html).not.toContain("19AAACH1234F1Z5");
      expect(prevRes.body.html).not.toContain("GSTIN");
      expect(prevRes.body.html).not.toContain("CGST");
      expect(prevRes.body.html).not.toContain("SGST");
      expect(prevRes.body.html).not.toContain("GST INVOICE");
    }

    const escRes = await request(app)
      .get(`/api/v1/printing/escpos/${settleRes.body.invoice.id}`)
      .set("Cookie", receptionCookie);
    expect(escRes.status).toBe(200);
    const escText = Buffer.from(escRes.body).toString("latin1");
    expect(escText).not.toContain("19BDJPD6308M1Z9");
    expect(escText).not.toContain("GSTIN");
    expect(escText).not.toContain("CGST");
    expect(escText).not.toContain("SGST");
  });

  it("4. Stay checked in Without GST ('0') can be switched to With GST ('5') right at Checkout", async () => {
    const today = new Date().toISOString().split("T")[0];
    const tomorrow = new Date(Date.now() + 86400000).toISOString().split("T")[0];

    const ciRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "overnight",
        advancePaidPaise: 0,
        paymentMode: "Cash",
        allocations: [{
          roomId: "rm_106",
          roomNumber: "106",
          rentPerNightPaise: 300000,
          discount: 0,
          discountType: "₹",
          gstInclusive: false,
          gstPercent: 0,
          gstRateMode: "0",
          gstOverridePercent: 0,
          checkInDate: today,
          checkOutDate: tomorrow,
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ role: "Lead", name: "Switch To GST Guest", mobile: "9830066106", dob: "01/01/1991", nationality: "Indian", idType: "Aadhaar" }]
        }]
      });
    expect(ciRes.status).toBe(201);
    const stayId = ciRes.body.stayIds[0];

    const ordRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "room",
        roomNumber: "106",
        items: [{ menuItemId: "item_tea", quantity: 2 }],
        paymentMethod: "room_bill"
      });
    expect(ordRes.status).toBe(201);

    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId,
        paymentMode: "cash",
        gstMode: "5",
        gstOverridePercent: 5
      });
    expect(settleRes.status).toBe(201);
    expect(settleRes.body.invoice.cgstPaise).toBeGreaterThan(0);
    expect(settleRes.body.invoice.sgstPaise).toBeGreaterThan(0);
    expect(settleRes.body.invoice.hotelGstin).toBe("19BDJPD6308M1Z9");
    expect(settleRes.body.invoice.isWithoutGst).toBe(false);
    for (const item of settleRes.body.invoice.items) {
      expect(item.taxRatePercent).toBeGreaterThan(0);
    }

    const withGstPrev = await request(app)
      .get(`/api/v1/printing/preview/${settleRes.body.invoice.id}?format=a4`)
      .set("Cookie", receptionCookie);
    expect(withGstPrev.status).toBe(200);
    expect(withGstPrev.body.html).toContain("19BDJPD6308M1Z9");
    expect(withGstPrev.body.html).toContain("GSTIN");
    expect(withGstPrev.body.html).toContain("CGST");
  });

  it("5. Hourly stay Without GST ('0') produces ₹0 GST at folio preview and Checkout settlement", async () => {
    const startAt = "2027-02-15T08:30:00.000Z";
    const endAt = "2027-02-15T11:30:00.000Z";

    const ciRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "hourly",
        advancePaidPaise: 0,
        paymentMode: "Cash",
        allocations: [{
          roomId: "rm_107",
          roomNumber: "107",
          stayType: "hourly",
          hoursBooked: 3,
          expectedCheckInAt: startAt,
          expectedCheckOutAt: endAt,
          manualAmountPaise: 100000,
          rentPerNightPaise: 100000,
          discount: 0,
          discountType: "₹",
          gstInclusive: false,
          gstPercent: 0,
          gstRateMode: "0",
          gstOverridePercent: 0,
          checkInDate: "2027-02-15",
          checkOutDate: "2027-02-15",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ role: "Lead", name: "Hourly Exempt Guest", mobile: "9830077107", dob: "01/01/1992", nationality: "Indian", idType: "Aadhaar" }]
        }]
      });
    expect(ciRes.status).toBe(201);
    const stayId = ciRes.body.stayIds[0];

    const folioZero = await request(app).get("/api/v1/checkout/folio/107").set("Cookie", receptionCookie);
    expect(folioZero.status).toBe(200);
    expect(folioZero.body.gstMode).toBe("0");
    expect(folioZero.body.totalGstPaise).toBe(0);

    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId,
        paymentMode: "cash",
        gstMode: "0",
        gstOverridePercent: 0
      });
    expect(settleRes.status).toBe(201);
    expect(settleRes.body.invoice.cgstPaise).toBe(0);
    expect(settleRes.body.invoice.sgstPaise).toBe(0);
    for (const item of settleRes.body.invoice.items) {
      expect(item.taxRatePercent).toBe(0);
      expect(item.cgstPaise).toBe(0);
      expect(item.sgstPaise).toBe(0);
    }
  });

  it("6. Group booking Without GST ('0') zeroes meal plans & extras, propagates to check-in stays, and settles ₹0 GST", async () => {
    const grpCreate = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", managerCookie)
      .send({
        saveMode: "confirmed",
        groupName: "Exempt Tour Group",
        leadGuest: { fullName: "Group Exempt Leader", mobile: "9830088108" },
        billToType: "company",
        companyPayload: { name: "Exempt Travel Co", gstin: "19AABCS1429B1ZR" },
        purpose: "tour",
        source: "phone",
        checkInAt: "2027-03-10T12:00:00+05:30",
        checkOutAt: "2027-03-12T09:30:00+05:30",
        gstRateMode: "0",
        gstOverridePercent: 0,
        rooms: [
          {
            roomId: "rm_201",
            appliedRatePaise: 300000,
            mealPlan: "MAP",
            mealPlanChargePaise: 50000
          }
        ],
        extras: [
          {
            description: "Bonfire & Music",
            categoryId: "other_services",
            unitPricePaise: 100000,
            quantity: 1
          }
        ],
        guests: [
          {
            roomId: "rm_201",
            fullName: "Group Exempt Leader",
            mobile: "9830088108",
            age: 35,
            guestCategory: "adult",
            isLead: true
          }
        ]
      });
    expect(grpCreate.status).toBe(201);
    const groupId = grpCreate.body.group.id;
    const roomLineId = grpCreate.body.rooms[0].id;
    expect(grpCreate.body.pricing.cgstPaise).toBe(0);
    expect(grpCreate.body.pricing.sgstPaise).toBe(0);
    expect(grpCreate.body.pricing.totalTaxPaise).toBe(0);

    const ciRes = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/check-in`)
      .set("Cookie", managerCookie)
      .send({ roomLineIds: [roomLineId] });
    expect(ciRes.status).toBe(200);
    const groupStay = db.data.stays.find((s: any) => s.group_booking_id === groupId);
    expect(groupStay).toBeDefined();
    expect((groupStay as any).gst_rate_mode).toBe("0");
    expect((groupStay as any).gst_override_percent).toBe(0);

    const coRes = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/check-out`)
      .set("Cookie", managerCookie)
      .send({
        paymentMode: "UPI",
        gstRateMode: "0",
        gstOverridePercent: 0
      });
    expect(coRes.status).toBe(201);
    expect(coRes.body.invoice.cgst_paise).toBe(0);
    expect(coRes.body.invoice.sgst_paise).toBe(0);
    expect(coRes.body.invoice.hotel_gstin).toBe("");
    expect(coRes.body.invoice.customer_gstin).toBeNull();
    expect(coRes.body.invoice.is_without_gst).toBe(true);
    expect(coRes.body.invoice.document_title).toBe("INVOICE");
    for (const item of coRes.body.invoice.items) {
      expect(item.taxRatePercent).toBe(0);
    }

    const grpPrev = await request(app)
      .get(`/api/v1/printing/preview/${coRes.body.invoice.id}?format=a4`)
      .set("Cookie", managerCookie);
    expect(grpPrev.status).toBe(200);
    expect(grpPrev.body.html).toContain(coRes.body.invoice.invoice_number);
    expect(grpPrev.body.html).toContain("INVOICE");
    expect(grpPrev.body.html).not.toContain("19BDJPD6308M1Z9");
    expect(grpPrev.body.html).not.toContain("19AABCS1429B1ZR");
    expect(grpPrev.body.html).not.toContain("GSTIN");
    expect(grpPrev.body.html).not.toContain("CGST");
    expect(grpPrev.body.html).not.toContain("SGST");

    for (const docUrl of [
      `/api/v1/group-bookings/${groupId}/documents/gst_invoice?format=a4`,
      `/api/v1/group-bookings/${groupId}/documents/gst_invoice?format=80mm`,
      `/api/v1/group-bookings/${groupId}/documents/gst_invoice?format=a4&v2=false`
    ]) {
      const pdfRes = await request(app).get(docUrl).set("Cookie", managerCookie);
      expect(pdfRes.status).toBe(200);
      expect(Buffer.from(pdfRes.body).subarray(0, 4).toString()).toBe("%PDF");
    }
  });

  it("7. Individual reservation Download Invoice PDF works across confirmed, checked-in, and checked-out states (and blocks waiter/cancelled)", async () => {
    const today = new Date().toISOString().split("T")[0];
    const twoDaysLater = new Date(Date.now() + 2 * 86400000).toISOString().split("T")[0];

    const createRes = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionCookie)
      .send({
        roomId: "rm_202",
        checkInDate: today,
        checkOutDate: twoDaysLater,
        guestName: "Individual PDF Guest",
        mobile: "9830022202",
        ratePerNightPaise: 130000,
        advancePaidPaise: 260000,
        paymentMode: "UPI",
        gstRateMode: "0",
        gstOverridePercent: 0
      });
    expect(createRes.status).toBe(201);
    const resId = createRes.body.reservationId;

    // Waiter is denied by RESERVATIONS_MANAGE RBAC
    const waiterDenied = await request(app)
      .get(`/api/v1/reservations/${resId}/invoice/pdf`)
      .set("Cookie", waiterCookie);
    expect(waiterDenied.status).toBe(403);

    // 1) Confirmed booking -> downloads booking invoice PDF
    const confPdf = await request(app)
      .get(`/api/v1/reservations/${resId}/invoice/pdf?format=a4`)
      .set("Cookie", receptionCookie);
    expect(confPdf.status).toBe(200);
    expect(confPdf.headers["content-type"]).toContain("application/pdf");
    expect(Buffer.from(confPdf.body).subarray(0, 4).toString()).toBe("%PDF");

    // 2) Checked-in stay linked to reservation -> downloads stay folio PDF
    const ciRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "overnight",
        reservationId: resId,
        advancePaidPaise: 260000,
        paymentMode: "UPI",
        allocations: [{
          roomId: "rm_202",
          roomNumber: "202",
          rentPerNightPaise: 130000,
          discount: 0,
          discountType: "₹",
          gstInclusive: false,
          gstPercent: 0,
          gstRateMode: "0",
          gstOverridePercent: 0,
          checkInDate: today,
          checkOutDate: twoDaysLater,
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ role: "Lead", name: "Individual PDF Guest", mobile: "9830022202", dob: "01/01/1990", nationality: "Indian", idType: "Aadhaar" }]
        }]
      });
    expect(ciRes.status).toBe(201);
    const stayId = ciRes.body.stayIds[0];

    const ciPdf = await request(app)
      .get(`/api/v1/reservations/${resId}/invoice/pdf?format=a4`)
      .set("Cookie", receptionCookie);
    expect(ciPdf.status).toBe(200);
    expect(ciPdf.headers["content-type"]).toContain("application/pdf");
    expect(Buffer.from(ciPdf.body).subarray(0, 4).toString()).toBe("%PDF");

    // 3) Checked-out reservation -> GET /reservations exposes invoiceId/invoiceNumber and downloads official settled PDF
    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId,
        paymentMode: "upi",
        gstMode: "0",
        gstOverridePercent: 0
      });
    expect(settleRes.status).toBe(201);
    const invNum = settleRes.body.invoice.invoiceNumber as string;

    const listRes = await request(app).get("/api/v1/reservations").set("Cookie", receptionCookie);
    expect(listRes.status).toBe(200);
    const resItem = listRes.body.reservations.find((r: any) => r.id === resId);
    expect(resItem.invoiceId).toBe(settleRes.body.invoice.id);
    expect(resItem.invoiceNumber).toBe(invNum);

    const coPdf = await request(app)
      .get(`/api/v1/reservations/${resId}/invoice/pdf?format=a4`)
      .set("Cookie", receptionCookie);
    expect(coPdf.status).toBe(200);
    expect(coPdf.headers["content-disposition"]).toContain(invNum.replace(/[^a-zA-Z0-9-_]/g, "_"));
    expect(Buffer.from(coPdf.body).subarray(0, 4).toString()).toBe("%PDF");

    // 4) Cancelled reservation cannot download invoice
    const cancelRes = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionCookie)
      .send({
        roomId: "rm_203",
        checkInDate: "2027-04-10",
        checkOutDate: "2027-04-12",
        guestName: "Cancelled PDF Guest",
        mobile: "9830022203"
      });
    expect(cancelRes.status).toBe(201);
    await request(app)
      .post(`/api/v1/reservations/${cancelRes.body.reservationId}/cancel`)
      .set("Cookie", receptionCookie)
      .send({ reason: "Guest cancelled" });
    const cancelledPdf = await request(app)
      .get(`/api/v1/reservations/${cancelRes.body.reservationId}/invoice/pdf`)
      .set("Cookie", receptionCookie);
    expect(cancelledPdf.status).toBe(400);
  });

  it("8. Legacy pre-fix 0%-GST invoice records (with stored hotel_gstin & missing flags) also hide GSTIN, GST title & CGST/SGST across DTO, preview & PdfKit", async () => {
    const legRes = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionCookie)
      .send({
        roomId: "rm_205",
        checkInDate: "2027-05-01",
        checkOutDate: "2027-05-03",
        guestName: "Legacy Bapi Guest",
        mobile: "6290018647",
        ratePerNightPaise: 100000,
        advancePaidPaise: 200000,
        paymentMode: "UPI",
        gstRateMode: "0",
        gstOverridePercent: 0
      });
    expect(legRes.status).toBe(201);
    const legResId = legRes.body.reservationId as string;

    const stayId = "sty_legacy_zero_1";
    db.data.stays.push({
      id: stayId,
      reservation_id: legResId,
      room_id: "rm_205",
      room_number: "205",
      stay_type: "overnight",
      rent_per_night_paise: 100000,
      discount_value: 0,
      discount_type: "%" as any,
      gst_inclusive: false,
      gst_percent: 0,
      gst_rate_mode: "0",
      check_in_date: "2027-05-01",
      check_out_date: "2027-05-03",
      bed_charge_paise: 0,
      bed_charge_mode: "fixed",
      other_charge_paise: 0,
      other_charge_mode: "fixed",
      status: "checked_out",
      created_at: new Date().toISOString()
    } as any);

    const legacyInvId = "inv_legacy_zero_1";
    db.data.invoices.push({
      id: legacyInvId,
      invoice_number: "CV/2026-27/000999",
      financial_year: "2026-27",
      sequence_number: 999,
      stay_id: stayId,
      room_number: "205",
      checkout_type: "individual",
      customer_name: "Legacy Bapi Guest",
      customer_mobile: "6290018647",
      customer_gstin: "19AABCS1429B1ZR",
      no_of_pax: "1 Person",
      total_rooms: "01 Room (Executive Suite)",
      invoice_date: "03.05.2027",
      check_in_date: "01.05.2027",
      check_out_date: "03.05.2027",
      stay_type: "overnight",
      nights: 2,
      items: [
        {
          description: "Accommodation Charges — Executive Suite",
          subtext: "01 Executive Suite × 2 Night (01.05.2027 to 03.05.2027)",
          ratePaise: 100000,
          quantity: 2,
          amountPaise: 200000,
          taxRatePercent: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          sacCode: "996311"
        }
      ],
      subtotal_paise: 200000,
      cgst_paise: 0,
      sgst_paise: 0,
      igst_paise: 0,
      advance_paise: 200000,
      guest_charges_paise: 0,
      cancellation_charges_paise: 0,
      total_receipt_paise: 0,
      total_in_words: "Rupees Zero Only",
      payment_mode: "upi",
      hotel_name: "Hotel Coastal View Manage by Ani's",
      hotel_address: "PLOT NO.:- Rina Rd, Mandarmani, West Bengal 721455",
      hotel_phones: "78120 27551",
      hotel_email: "coastalviewbyanis@gmail.com",
      hotel_gstin: "19BDJPD6308M1Z9",
      checkout_time: "9:30 A.M.",
      created_at: new Date().toISOString()
    } as any);

    const dtoRes = await request(app)
      .get(`/api/v1/checkout/invoice/${legacyInvId}`)
      .set("Cookie", receptionCookie);
    expect(dtoRes.status).toBe(200);
    expect(dtoRes.body.invoice.isWithoutGst).toBe(true);
    expect(dtoRes.body.invoice.hotelGstin).toBe("");
    expect(dtoRes.body.invoice.gstin).toBe("");
    expect(dtoRes.body.invoice.customerGstin).toBeUndefined();
    expect(dtoRes.body.invoice.documentTitle).toBe("INVOICE");

    const prevRes = await request(app)
      .get(`/api/v1/printing/preview/${legacyInvId}?format=a4`)
      .set("Cookie", receptionCookie);
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.invoice.isWithoutGst).toBe(true);
    expect(prevRes.body.invoice.hotel.gstin).toBe("");
    expect(prevRes.body.invoice.customer.gstin).toBeUndefined();
    expect(prevRes.body.invoice.taxBreakdown).toEqual([]);
    expect(prevRes.body.html).toContain("CV/2026-27/000999");
    expect(prevRes.body.html).toContain("INVOICE");
    expect(prevRes.body.html).not.toContain("19BDJPD6308M1Z9");
    expect(prevRes.body.html).not.toContain("19AABCS1429B1ZR");
    expect(prevRes.body.html).not.toContain("GSTIN");
    expect(prevRes.body.html).not.toContain("CGST");
    expect(prevRes.body.html).not.toContain("SGST");
    expect(prevRes.body.html).not.toContain("GST INVOICE");

    const pdfKitMod = await import("../src/modules/printing/pdf-generator.service.js");
    const pdfKitBuf = await pdfKitMod.generateInvoicePdfWithPdfKit(prevRes.body.invoice, "a4");
    expect(pdfKitBuf.subarray(0, 4).toString()).toBe("%PDF");

    // Decompress PdfKit content streams to confirm zero GSTIN/GST/CGST/SGST text in actual PDF
    const zlib = await import("zlib");
    let decodedPdfText = pdfKitBuf.toString("latin1");
    let pos = 0;
    while (true) {
      const sIdx = pdfKitBuf.indexOf("stream\n", pos, "latin1");
      if (sIdx === -1) break;
      const eIdx = pdfKitBuf.indexOf("\nendstream", sIdx + 7, "latin1");
      if (eIdx === -1) break;
      try {
        decodedPdfText += "\n" + zlib.inflateSync(pdfKitBuf.subarray(sIdx + 7, eIdx)).toString("latin1");
      } catch {}
      pos = eIdx + 10;
    }
    expect(decodedPdfText).not.toContain("19BDJPD6308M1Z9");
    expect(decodedPdfText).not.toContain("19AABCS1429B1ZR");
    expect(decodedPdfText).not.toContain("GSTIN");
    expect(decodedPdfText).not.toContain("CGST");
    expect(decodedPdfText).not.toContain("SGST");
    expect(decodedPdfText).not.toContain("GST INVOICE");

    const dlRes = await request(app)
      .get(`/api/v1/reservations/${legResId}/invoice/pdf?format=a4`)
      .set("Cookie", receptionCookie);
    expect(dlRes.status).toBe(200);
    expect(Buffer.from(dlRes.body).subarray(0, 4).toString()).toBe("%PDF");
  });
});
