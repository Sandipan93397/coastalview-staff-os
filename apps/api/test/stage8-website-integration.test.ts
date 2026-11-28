import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import crypto from "crypto";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Stage 8: Website Integration Tests (HMAC, Idempotency, Concurrency Exclusion)", () => {
  let receptionCookie: string[];
  const API_KEY = "cv_live_sk_mandarmani_website_2026";
  const API_SECRET = "sec_coastal_view_hmac_secret_mandarmani_991823";

  function createSignedHeaders(payload: any, idempotencyKey?: string, timestampOffsetSec = 0) {
    const timestamp = (Math.floor(Date.now() / 1000) + timestampOffsetSec).toString();
    const serialized = JSON.stringify(payload);
    const signature = crypto
      .createHmac("sha256", API_SECRET)
      .update(`${timestamp}.${serialized}`)
      .digest("hex");

    const headers: Record<string, string> = {
      "X-Api-Key": API_KEY,
      "X-Timestamp": timestamp,
      "X-Signature": signature
    };

    if (idempotencyKey) {
      headers["X-Idempotency-Key"] = idempotencyKey;
    }

    return headers;
  }

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    // Login as reception staff for receptionist-facing verification
    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });

    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];
  });

  it("1. Availability query returns dynamic DB inventory and GST quote for overlapping dates", async () => {
    const res = await request(app)
      .get("/api/v1/integrations/website/availability")
      .query({
        checkIn: "2026-12-25",
        checkOut: "2026-12-27",
        guests: 2
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.nights).toBe(2);
    expect(res.body.roomTypes).toBeInstanceOf(Array);
    expect(res.body.roomTypes.length).toBeGreaterThan(0);

    const deluxe = res.body.roomTypes.find((r: any) => r.id === "rt_deluxe");
    expect(deluxe).toBeDefined();
    expect(deluxe.baseRatePaisePerNight).toBe(250000);
    expect(deluxe.gstPercent).toBe(12); // Under CA GST slabs (> ₹1000 and <= ₹7500 = 12%)
    expect(deluxe.totalWithGstPaise).toBe(250000 * 2 + Math.round((250000 * 2 * 12) / 100));
    expect(deluxe.availableRoomsCount).toBeGreaterThan(0);
  });

  it("2. Replay attack and invalid signature are strictly rejected", async () => {
    const payload = {
      guestName: "Hacker Request",
      mobile: "9999999999",
      roomTypeId: "rt_deluxe",
      checkInDate: "2026-12-25",
      checkOutDate: "2026-12-27"
    };

    // Stale timestamp (> 300 seconds ago)
    const staleHeaders = createSignedHeaders(payload, "stale_key_1", -400);
    const staleRes = await request(app)
      .post("/api/v1/integrations/website/bookings")
      .set(staleHeaders)
      .send(payload);

    expect(staleRes.status).toBe(401);
    expect(staleRes.body.error).toContain("skewed");

    // Invalid signature
    const validHeaders = createSignedHeaders(payload, "bad_sig_key");
    const badSigRes = await request(app)
      .post("/api/v1/integrations/website/bookings")
      .set({ ...validHeaders, "X-Signature": "0000000000000000000000000000000000000000000000000000000000000000" })
      .send(payload);

    expect(badSigRes.status).toBe(401);
    expect(badSigRes.body.error).toContain("Invalid signature");

    // Missing API Key
    const missingKeyRes = await request(app)
      .post("/api/v1/integrations/website/bookings")
      .send(payload);

    expect(missingKeyRes.status).toBe(401);
  });

  it("3. Idempotent submission: Duplicate submit with same idempotency key creates exactly one booking", async () => {
    const payload = {
      externalReference: "MANDAR-ONLINE-8801",
      guestName: "Anirban Banerjee",
      mobile: "9830012345",
      email: "anirban@example.com",
      roomTypeId: "rt_deluxe",
      checkInDate: "2026-12-10",
      checkOutDate: "2026-12-12",
      roomsCount: 1,
      adults: 2,
      specialRequests: "Sea facing room preferred"
    };

    const idempotencyKey = "idemp_test_mandarmani_unique_01";
    const headers = createSignedHeaders(payload, idempotencyKey);

    // First submission
    const res1 = await request(app)
      .post("/api/v1/integrations/website/bookings")
      .set(headers)
      .send(payload);

    expect(res1.status).toBe(201);
    expect(res1.body.success).toBe(true);
    expect(res1.body.bookingReference).toMatch(/^BK-\d{8}-[A-F0-9]{4}$/);
    const firstRef = res1.body.bookingReference;

    // Second submission with exact same idempotency key
    const res2 = await request(app)
      .post("/api/v1/integrations/website/bookings")
      .set(headers)
      .send(payload);

    // Must return 200 with the exact same booking reference without creating duplicate records
    expect(res2.status).toBe(200);
    expect(res2.body.success).toBe(true);
    expect(res2.body.bookingReference).toBe(firstRef);

    // Verify DB count
    const reservations = db.getReservations().filter(r => r.external_reference === "MANDAR-ONLINE-8801");
    expect(reservations.length).toBe(1);
  });

  it("4. Concurrency exclusion: Website vs Reception booking for the last room -> exactly one wins", async () => {
    // Pick an available deluxe room, say 108
    const room108 = db.getRooms().find(r => r.room_number === "108")!;
    expect(room108).toBeDefined();

    // Fill all other deluxe rooms (101-107) for dates 2026-12-15 to 2026-12-16
    const testDates = { checkIn: "2026-12-15", checkOut: "2026-12-16" };
    const deluxeRooms = db.getRooms().filter(r => r.room_type_id === "rt_deluxe");

    for (const rm of deluxeRooms) {
      if (rm.room_number !== "108") {
        try {
          db.createReservation("gst_seed_1", rm.id, testDates.checkIn, testDates.checkOut, 250000, "usr_admin");
        } catch {}
      }
    }

    // Now Room 108 is the ONLY remaining deluxe room for those dates
    const availRes = await request(app)
      .get("/api/v1/integrations/website/availability")
      .query({ checkIn: testDates.checkIn, checkOut: testDates.checkOut });

    const deluxeAvail = availRes.body.roomTypes.find((r: any) => r.id === "rt_deluxe");
    expect(deluxeAvail.availableRoomsCount).toBe(1);

    // Competing requests for that last room:
    // Request A: Website booking
    const websitePayload = {
      externalReference: "MANDAR-RACE-001",
      guestName: "Contender Website",
      mobile: "9831199991",
      roomTypeId: "rt_deluxe",
      checkInDate: testDates.checkIn,
      checkOutDate: testDates.checkOut,
      roomsCount: 1
    };
    const websiteHeaders = createSignedHeaders(websitePayload, "race_key_web");

    // Request B: Reception direct walk-in reservation for room 108
    const receptionPromise = request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionCookie)
      .send({
        guestName: "Contender Reception",
        mobile: "9831199992",
        roomId: room108.id,
        checkInDate: testDates.checkIn,
        checkOutDate: testDates.checkOut
      });

    const websitePromise = request(app)
      .post("/api/v1/integrations/website/bookings")
      .set(websiteHeaders)
      .send(websitePayload);

    // Fire both simultaneously
    const [resultA, resultB] = await Promise.all([receptionPromise, websitePromise]);

    const statuses = [resultA.status, resultB.status];
    // Exactly one must succeed (201) and the other must be rejected with Conflict (409)
    expect(statuses).toContain(201);
    expect(statuses).toContain(409);

    if (resultA.status === 201) {
      expect(resultB.status).toBe(409);
      expect(resultB.body.error || resultB.body.message).toMatch(/available|booked/i);
    } else {
      expect(resultA.status).toBe(409);
      expect(resultB.status).toBe(201);
    }
  });

  it("5. External payment callback is recorded once with gateway reference", async () => {
    // Create a website reservation to receive payment callback
    const bookingPayload = {
      externalReference: "MANDAR-PAID-9901",
      guestName: "Subrata Roy",
      mobile: "9831000000",
      roomTypeId: "rt_suite",
      checkInDate: "2026-12-28",
      checkOutDate: "2026-12-30",
      roomsCount: 1
    };
    const bHeaders = createSignedHeaders(bookingPayload, "pay_res_key");
    const bookRes = await request(app)
      .post("/api/v1/integrations/website/bookings")
      .set(bHeaders)
      .send(bookingPayload);

    expect(bookRes.status).toBe(201);
    const bookingRef = bookRes.body.bookingReference;

    const paymentPayload = {
      bookingReference: bookingRef,
      transactionId: "pay_rzp_mock_stage8_12345",
      amountPaise: 150000,
      mode: "razorpay_upi",
      status: "success",
      notes: "20% advance payment from website checkout"
    };

    const pHeaders = createSignedHeaders(paymentPayload, "pay_cb_key_1");

    // First callback
    const payRes1 = await request(app)
      .post("/api/v1/integrations/website/payments/callback")
      .set(pHeaders)
      .send(paymentPayload);

    expect(payRes1.status).toBe(200);
    expect(payRes1.body.success).toBe(true);
    expect(payRes1.body.alreadyRecorded).toBe(false);

    // Duplicate callback with identical transaction ID
    const payRes2 = await request(app)
      .post("/api/v1/integrations/website/payments/callback")
      .set(pHeaders)
      .send(paymentPayload);

    expect(payRes2.status).toBe(200);
    expect(payRes2.body.success).toBe(true);
    expect(payRes2.body.alreadyRecorded).toBe(true);

    // Verify external payments in DB
    const extPayments = db.getExternalPayments().filter(p => p.gateway_reference === "pay_rzp_mock_stage8_12345");
    expect(extPayments.length).toBe(1);
    expect(extPayments[0].amount_paise).toBe(150000);
  });

  it("6. Website bookings appear on the reception dashboard with Website badge & external reference", async () => {
    const res = await request(app)
      .get("/api/v1/reservations")
      .set("Cookie", receptionCookie);

    expect(res.status).toBe(200);
    expect(res.body.reservations).toBeInstanceOf(Array);

    const websiteReservations = res.body.reservations.filter((r: any) => r.source === "website");
    expect(websiteReservations.length).toBeGreaterThan(0);

    const firstWebsite = websiteReservations[0];
    expect(firstWebsite.source).toBe("website");
    expect(firstWebsite.bookingReference).toBeDefined();
    expect(firstWebsite.externalReference).toBeDefined();
    expect(firstWebsite.guestName).toBeDefined();
    expect(firstWebsite.rooms.length).toBeGreaterThan(0);
  });

  it("7. Printable confirmation voucher endpoint returns valid document", async () => {
    const reservations = db.getReservations().filter(r => r.source === "website");
    expect(reservations.length).toBeGreaterThan(0);
    const bookingRef = reservations[0].booking_reference!;

    const vRes = await request(app)
      .get(`/api/v1/integrations/website/vouchers/${bookingRef}`);

    expect(vRes.status).toBe(200);
    expect(vRes.headers["content-type"]).toContain("text/html");
    expect(vRes.text).toContain("HOTEL COASTAL VIEW");
    expect(vRes.text).toContain(bookingRef);
    expect(vRes.text).toContain("Official Booking Confirmation Voucher");
  });
});
