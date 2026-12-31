import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import zlib from "zlib";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { formatIstDateIso } from "../src/utils/ist.js";
import { createGroupBooking, checkInGroup } from "../src/modules/group-bookings/group-bookings.service.js";
import { generateInvoicePdfWithPdfKit } from "../src/modules/printing/pdf-generator.service.js";
import { generateEscPosInvoice, formatPaymentModeDisplay } from "@coastal-view/shared";

function extractPdfText(buf: Buffer): string {
  let decoded = buf.toString("latin1");
  let pos = 0;
  while (true) {
    const sIdx = buf.indexOf("stream\n", pos, "latin1");
    if (sIdx === -1) break;
    const eIdx = buf.indexOf("\nendstream", sIdx + 7, "latin1");
    if (eIdx === -1) break;
    try {
      const rawStream = zlib.inflateSync(buf.subarray(sIdx + 7, eIdx)).toString("latin1");
      decoded += "\n" + rawStream;
      // Reconstruct PdfKit TJ hex glyph arrays like `[<5273> 15 <2e> 60 <2036322e3530> 0] TJ`
      for (const match of rawStream.matchAll(/\[([^\]]+)\]\s*TJ/g)) {
        const hexParts = [...match[1].matchAll(/<([0-9a-fA-F]+)>/g)].map((m) =>
          Buffer.from(m[1], "hex").toString("latin1")
        );
        if (hexParts.length > 0) {
          decoded += "\n" + hexParts.join("");
        }
      }
    } catch {}
    pos = eIdx + 10;
  }
  return decoded;
}

describe("Check-Out Bill Settlement — Split Payment (Cash + UPI + Card)", () => {
  let receptionCookie: string[];
  let managerCookie: string[];
  let managerUserId = "usr_manager";

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];

    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];
    if (mRes.body?.user?.id) {
      managerUserId = mRes.body.user.id;
    }
  });

  it("1. Individual Check-Out validates Split Payment sum and settles Cash + UPI + Card cleanly without sequence leak", async () => {
    const stay101 = db.findActiveStayByRoomNumber("101");
    expect(stay101).toBeDefined();

    const folioRes = await request(app)
      .get("/api/v1/checkout/folio/101")
      .set("Cookie", receptionCookie);
    expect(folioRes.status).toBe(200);
    const balanceDuePaise = folioRes.body.balanceDuePaise;
    expect(balanceDuePaise).toBeGreaterThan(20000);

    const invCountBefore = db.getInvoices().length;

    // 1a. Mismatched split sum must reject with 400 and leave stay active + sequence untouched
    const badRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay101!.id,
        paymentMode: "split",
        splitPayment: { cashPaise: 10000, upiPaise: 5000, cardPaise: 0 },
        advanceDeductedPaise: folioRes.body.advancePaidPaise
      });
    expect(badRes.status).toBe(400);
    expect(badRes.body.error).toContain("must equal balance due");
    expect(db.getInvoices().length).toBe(invCountBefore);
    expect(db.findActiveStayByRoomNumber("101")).toBeDefined();

    // 1b. Negative split amount must reject with 400
    const negRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay101!.id,
        paymentMode: "split",
        splitPayment: { cashPaise: -100, upiPaise: balanceDuePaise + 100, cardPaise: 0 },
        advanceDeductedPaise: folioRes.body.advancePaidPaise
      });
    expect(negRes.status).toBe(400);
    expect(negRes.body.error).toContain("negative");

    // 1c. Exact split across Cash + UPI + Card succeeds
    const cashPart = Math.floor(balanceDuePaise * 0.4);
    const upiPart = Math.floor(balanceDuePaise * 0.4);
    const cardPart = balanceDuePaise - cashPart - upiPart;

    const okRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId: stay101!.id,
        paymentMode: "split",
        splitPayment: { cashPaise: cashPart, upiPaise: upiPart, cardPaise: cardPart },
        paymentReference: "CASH+GPAY+POS",
        advanceDeductedPaise: folioRes.body.advancePaidPaise
      });
    expect(okRes.status).toBe(201);
    const inv = okRes.body.invoice;
    expect(inv.paymentMode).toBe("split");
    expect(inv.splitPayment).toEqual({ cashPaise: cashPart, upiPaise: upiPart, cardPaise: cardPart });

    // Invoice fetch DTO retains splitPayment
    const dtoRes = await request(app).get(`/api/v1/checkout/invoice/${inv.id}`);
    expect(dtoRes.status).toBe(200);
    expect(dtoRes.body.invoice.paymentMode).toBe("split");
    expect(dtoRes.body.invoice.splitPayment).toEqual({ cashPaise: cashPart, upiPaise: upiPart, cardPaise: cardPart });

    // Printing preview HTML (A4 & 80mm) includes Split breakdown
    const prevA4 = await request(app)
      .get(`/api/v1/printing/preview/${inv.id}?format=a4`)
      .set("Cookie", receptionCookie);
    expect(prevA4.status).toBe(200);
    expect(prevA4.body.invoice.splitPayment).toEqual({ cashPaise: cashPart, upiPaise: upiPart, cardPaise: cardPart });
    const expectedLabel = formatPaymentModeDisplay("split", inv.splitPayment);
    expect(prevA4.body.html).toContain(expectedLabel);

    const prev80 = await request(app)
      .get(`/api/v1/printing/preview/${inv.id}?format=80mm`)
      .set("Cookie", receptionCookie);
    expect(prev80.status).toBe(200);
    expect(prev80.body.html).toContain(expectedLabel);

    // PdfKit PDF output & ESC/POS receipt both contain readable Split breakdown
    const pdfBuf = await generateInvoicePdfWithPdfKit(prevA4.body.invoice, "a4");
    const pdfText = extractPdfText(pdfBuf);
    const expectedAscii = formatPaymentModeDisplay("split", inv.splitPayment, { ascii: true });
    expect(pdfText).toContain("Payment Mode:");
    expect(pdfText).toContain("Cash Rs.");

    const escPosText = Buffer.from(generateEscPosInvoice(prevA4.body.invoice)).toString("latin1");
    expect(escPosText).toContain(expectedAscii);
  });

  it("2. Group Booking Check-Out validates Split Payment and persists exact split breakdown to invoice & PDF", async () => {
    const freeRoom = db.getRooms().find(r => r.status === "available");
    expect(freeRoom).toBeDefined();

    const created = createGroupBooking(
      {
        saveMode: "confirmed",
        groupName: "Split Group Test",
        leadGuest: { fullName: "Split Group Lead", mobile: "9830011223" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2026-12-28T12:00:00+05:30",
        checkOutAt: "2026-12-29T09:30:00+05:30",
        advancePaidPaise: 50000,
        paymentMode: "Cash",
        rooms: [{ roomId: freeRoom!.id, ratePerNightPaise: 300000, adultsCount: 2, childrenCount: 0 }]
      },
      managerUserId
    );
    checkInGroup(created.group.id, { skipIdReason: "Desk check-in" }, managerUserId);
    const duePaise = created.pricing.balanceDuePaise;
    expect(duePaise).toBeGreaterThan(100000);

    // 2a. Mismatched group split fails with 400 without checking out group
    const badGroupRes = await request(app)
      .post(`/api/v1/group-bookings/${created.group.id}/check-out`)
      .set("Cookie", managerCookie)
      .send({
        paymentMode: "split",
        splitPayment: { cashPaise: 10000, upiPaise: 10000, cardPaise: 0 }
      });
    expect(badGroupRes.status).toBe(400);
    expect(badGroupRes.body.error).toContain("must equal balance due");

    // 2b. Exact group split (Cash + UPI) succeeds
    const grpCash = 100000;
    const grpUpi = duePaise - grpCash;
    const okGroupRes = await request(app)
      .post(`/api/v1/group-bookings/${created.group.id}/check-out`)
      .set("Cookie", managerCookie)
      .send({
        paymentMode: "split",
        splitPayment: { cashPaise: grpCash, upiPaise: grpUpi, cardPaise: 0 },
        paymentReference: "SPLIT-GRP-1"
      });
    expect(okGroupRes.status).toBe(201);
    const grpInv = okGroupRes.body.invoice;
    expect(grpInv.payment_mode).toBe("split");
    expect(grpInv.split_payment).toEqual({ cashPaise: grpCash, upiPaise: grpUpi, cardPaise: 0 });

    // Improved Group Invoice PDF (v2) displays split breakdown cleanly
    const pdfRes = await request(app)
      .get(`/api/v1/group-bookings/${created.group.id}/documents/gst_invoice?v2=true&format=a4`)
      .set("Cookie", managerCookie);
    expect(pdfRes.status).toBe(200);
    const pdfText = extractPdfText(pdfRes.body);
    expect(pdfText).toContain("Split: Cash Rs.");
    expect(pdfText).toContain("SPLIT (Cash Rs.");
  });

  it("3. Daily Flash Report & Checkout Invoices Report reconcile split Cash/UPI/Card collections accurately", async () => {
    const todayIst = formatIstDateIso(Date.now());
    const flashRes = await request(app)
      .get(`/api/v1/reports/daily-flash?date=${todayIst}`)
      .set("Cookie", managerCookie);
    expect(flashRes.status).toBe(200);

    const chkRepRes = await request(app)
      .get("/api/v1/reports/checkout-invoices?startDate=2020-01-01&endDate=2030-12-31")
      .set("Cookie", managerCookie);
    expect(chkRepRes.status).toBe(200);
    const rep = chkRepRes.body.report;

    // Both individual and group split invoices should be recorded in Checkout Invoices report
    const splitRows = rep.invoices.filter((r: any) => r.splitPayment);
    expect(splitRows.length).toBe(2);
    for (const r of splitRows) {
      expect(r.paymentMode).toContain("SPLIT (");
    }

    // Exact cash/upi/card totals across Checkout Invoices report must equal totalAmountPaise (none unpaid here)
    const sumModes = rep.cashPaise + rep.upiPaise + rep.cardPaise + rep.creditPaise;
    expect(sumModes).toBe(rep.totalAmountPaise);
    expect(rep.cashPaise).toBeGreaterThan(0);
    expect(rep.upiPaise).toBeGreaterThan(0);
    expect(rep.cardPaise).toBeGreaterThan(0);

    // Search filter for "upi" or "card" matches split invoices too
    const cardSearchRes = await request(app)
      .get("/api/v1/reports/checkout-invoices?search=card")
      .set("Cookie", managerCookie);
    expect(cardSearchRes.status).toBe(200);
    expect(cardSearchRes.body.report.invoices.some((r: any) => r.checkoutType === "individual")).toBe(true);

    // CSV Export contains formatted Split breakdown
    const csvRes = await request(app)
      .get("/api/v1/reports/checkout-invoices/export-csv?startDate=2020-01-01&endDate=2030-12-31")
      .set("Cookie", managerCookie);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("SPLIT (Cash");
  });

  it("4. Check-In & Bill Now validates and records Split Payment (Cash + UPI + Card)", async () => {
    const cleanRoom = db.getRooms().find(r => r.status === "available");
    expect(cleanRoom).toBeDefined();

    const basePayload = {
      stayType: "overnight" as const,
      advancePaidPaise: 200000,
      paymentMode: "Split" as const,
      saveMode: "bill_now" as const,
      allocations: [
        {
          roomId: cleanRoom!.id,
          roomNumber: cleanRoom!.room_number,
          stayType: "overnight" as const,
          rentPerNightPaise: 200000,
          discount: 0,
          discountType: "₹" as const,
          gstInclusive: false,
          gstPercent: 5,
          checkInDate: "2027-02-10",
          checkOutDate: "2027-02-11",
          nights: 1,
          bedChargePaise: 0,
          bedChargeMode: "fixed" as const,
          otherChargePaise: 0,
          otherChargeMode: "fixed" as const,
          guests: [
            {
              name: "Split Checkin Guest",
              mobile: "9812345678",
              dob: "15/06/1992",
              role: "Lead" as const,
              nationality: "Indian",
              idType: "Driving License",
              idNumber: "DL-WB-SPLIT-1001"
            }
          ]
        }
      ]
    };

    // 4a. Mismatched split sum must return 400 and keep room available
    const badCheckin = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        ...basePayload,
        splitPayment: { cashPaise: 50000, upiPaise: 50000, cardPaise: 0 }
      });
    expect(badCheckin.status).toBe(400);
    expect(badCheckin.body.error).toContain("must equal balance due");
    expect(db.findRoomById(cleanRoom!.id)?.status).toBe("available");

    // 4b. Matching Cash + UPI + Card split succeeds and saves split_payment
    const okCheckin = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        ...basePayload,
        splitPayment: { cashPaise: 80000, upiPaise: 70000, cardPaise: 50000 }
      });
    expect(okCheckin.status).toBe(201);
    expect(db.findRoomById(cleanRoom!.id)?.status).toBe("occupied");
    const gb = (db.data.groupBookings || []).find((g: any) => g.id === okCheckin.body.groupBookingId) as any;
    expect(gb?.payment_mode).toBe("split");
    expect(gb?.split_payment).toEqual({ cashPaise: 80000, upiPaise: 70000, cardPaise: 50000 });
  });

  it("5. Extend Stay Pay Now & Group Payments Tab support Split Payment and appear formatted in Daily Flash Report", async () => {
    const stayRoom = db.getRooms().find(r => r.status === "occupied");
    expect(stayRoom).toBeDefined();
    const activeStay = db.findActiveStayByRoomNumber(stayRoom!.room_number);
    expect(activeStay).toBeDefined();

    const [y, m, d] = activeStay!.check_out_date.split("-").map(Number);
    const nextDay = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);

    const prevRes = await request(app)
      .post(`/api/v1/checkout/stay/${activeStay!.id}/extend/preview`)
      .set("Cookie", receptionCookie)
      .send({ mode: "date", newCheckOutDate: nextDay });
    expect(prevRes.status).toBe(200);
    const extDue = Number(prevRes.body.preview.totalExtraPaise || 0);
    expect(extDue).toBeGreaterThan(10000);

    // 5a. Mismatched extension split fails cleanly (400)
    const badExt = await request(app)
      .post(`/api/v1/checkout/stay/${activeStay!.id}/extend/confirm`)
      .set("Cookie", receptionCookie)
      .send({
        mode: "date",
        newCheckOutDate: nextDay,
        reason: "guest_request",
        paymentChoice: "pay_now",
        paymentMode: "split",
        splitPayment: { cashPaise: 1000, upiPaise: 1000, cardPaise: 0 }
      });
    expect(badExt.status).toBe(400);

    // 5b. Matching extension split succeeds
    const extCash = Math.floor(extDue / 2);
    const extUpi = extDue - extCash;
    const okExt = await request(app)
      .post(`/api/v1/checkout/stay/${activeStay!.id}/extend/confirm`)
      .set("Cookie", receptionCookie)
      .send({
        mode: "date",
        newCheckOutDate: nextDay,
        reason: "guest_request",
        paymentChoice: "pay_now",
        paymentMode: "split",
        splitPayment: { cashPaise: extCash, upiPaise: extUpi, cardPaise: 0 }
      });
    expect(okExt.status).toBe(200);
    expect(okExt.body.payment.payment_mode).toBe("split");
    expect(okExt.body.payment.split_payment).toEqual({ cashPaise: extCash, upiPaise: extUpi, cardPaise: 0 });

    // 5c. Group Payments tab endpoint rejects mismatched split and saves valid split
    const avail2 = db.getRooms().find(r => r.status === "available");
    expect(avail2).toBeDefined();
    const grp = createGroupBooking(
      {
        saveMode: "confirmed",
        groupName: "Group Installment Split Test",
        leadGuest: { fullName: "Installment Lead", mobile: "9830099887" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2027-03-01T12:00:00+05:30",
        checkOutAt: "2027-03-02T09:30:00+05:30",
        advancePaidPaise: 0,
        paymentMode: "Cash",
        rooms: [{ roomId: avail2!.id, ratePerNightPaise: 250000, adultsCount: 2, childrenCount: 0 }]
      },
      managerUserId
    );

    const badPay = await request(app)
      .post(`/api/v1/group-bookings/${grp.group.id}/payments`)
      .set("Cookie", managerCookie)
      .send({
        amountPaise: 100000,
        paymentMode: "Split",
        splitPayment: { cashPaise: 40000, upiPaise: 40000, cardPaise: 0 }
      });
    expect(badPay.status).toBe(400);

    const okPay = await request(app)
      .post(`/api/v1/group-bookings/${grp.group.id}/payments`)
      .set("Cookie", managerCookie)
      .send({
        amountPaise: 100000,
        paymentMode: "Split",
        splitPayment: { cashPaise: 40000, upiPaise: 60000, cardPaise: 0 }
      });
    expect(okPay.status).toBe(201);
    expect(okPay.body.payment.payment_mode).toBe("split");
    expect(okPay.body.payment.split_payment).toEqual({ cashPaise: 40000, upiPaise: 60000, cardPaise: 0 });
    expect(okPay.body.detail.group.advance_paid_paise).toBe(100000);

    // Daily Flash Report shows formatted SPLIT entry for externalPayments
    const todayIst = formatIstDateIso(Date.now());
    const flashRes = await request(app)
      .get(`/api/v1/reports/daily-flash?date=${todayIst}`)
      .set("Cookie", managerCookie);
    expect(flashRes.status).toBe(200);
    const hasFormattedSplitExt = (flashRes.body.report?.collectionEntries || []).some(
      (e: any) => String(e.paymentMode || "").includes("SPLIT (Cash")
    );
    expect(hasFormattedSplitExt).toBe(true);
  });
});
