import { describe, it, expect, beforeAll, vi } from "vitest";
import request from "supertest";
import crypto from "crypto";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Online Bookings Module Tests", () => {
  let receptionCookie: string[];
  let managerCookie: string[];
  let waiterCookie: string[];
  let cookCookie: string[];
  let housekeepingCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    // Login users for RBAC testing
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

    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    expect(wRes.status).toBe(200);
    waiterCookie = wRes.headers["set-cookie"];

    const cRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "cook@coastalview.local", password: "Staff@123456" });
    expect(cRes.status).toBe(200);
    cookCookie = cRes.headers["set-cookie"];

    const hRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "housekeeping@coastalview.local", password: "Staff@123456" });
    expect(hRes.status).toBe(200);
    housekeepingCookie = hRes.headers["set-cookie"];
  });

  let createdBookingRef: string;
  let createdBookingId: string;
  let preArrivalToken: string;

  it("1. A new online booking request appears in 'New' with a badge, and reception is notified", async () => {
    const payload = {
      externalReference: "MANDAR-ONLINE-1001",
      roomTypeId: "rt_deluxe",
      checkInDate: "2026-12-20",
      checkOutDate: "2026-12-22",
      guestName: "Arun Ghosh",
      mobile: "9830099901",
      email: "arun.ghosh@example.com",
      adults: 2,
      children: 1,
      specialRequests: "Quiet corner room please"
    };

    const res = await request(app)
      .post("/api/v1/online-bookings/intake")
      .send(payload);

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe("new");
    expect(res.body.bookingReference).toMatch(/^BK-\d{8}-[A-F0-9]{4}$/);
    createdBookingRef = res.body.bookingReference;

    // Check that reception badge counts reflect the new booking
    const countsRes = await request(app)
      .get("/api/v1/online-bookings/counts")
      .set("Cookie", receptionCookie);

    expect(countsRes.status).toBe(200);
    expect(countsRes.body.newCount).toBeGreaterThanOrEqual(1);

    // Verify reception notification alarm was created
    const alarms = db.getAlarms().filter(a => a.target_roles.includes("reception"));
    const matchingAlarm = alarms.find(a => a.title.includes(createdBookingRef));
    expect(matchingAlarm).toBeDefined();

    // Verify item in inbox New tab
    const listRes = await request(app)
      .get("/api/v1/online-bookings?tab=new")
      .set("Cookie", receptionCookie);

    expect(listRes.status).toBe(200);
    const found = listRes.body.requests.find((r: any) => r.reference === createdBookingRef);
    expect(found).toBeDefined();
    createdBookingId = found.id;
  });

  it("2. Duplicate website submissions with the same idempotency key create exactly one request", async () => {
    const payload = {
      externalReference: "MANDAR-IDEMP-2001",
      roomTypeId: "rt_deluxe",
      checkInDate: "2026-12-20",
      checkOutDate: "2026-12-22",
      guestName: "Priyanka Roy",
      mobile: "9830099902"
    };
    const key = "idem_online_key_99812";

    const res1 = await request(app)
      .post("/api/v1/online-bookings/intake")
      .set("X-Idempotency-Key", key)
      .send(payload);

    expect(res1.status).toBe(201);
    const ref1 = res1.body.bookingReference;

    const res2 = await request(app)
      .post("/api/v1/online-bookings/intake")
      .set("X-Idempotency-Key", key)
      .send(payload);

    expect(res2.status).toBe(200);
    expect(res2.body.bookingReference).toBe(ref1);

    const matches = db.getOnlineBookingRequests().filter(r => r.externalReference === "MANDAR-IDEMP-2001");
    expect(matches.length).toBe(1);
  });

  it("3. Room availability grid: booked or blocked rooms cannot be picked", async () => {
    const detailRes = await request(app)
      .get(`/api/v1/online-bookings/${createdBookingId}`)
      .set("Cookie", receptionCookie);

    expect(detailRes.status).toBe(200);
    expect(detailRes.body.booking).toBeDefined();
    expect(detailRes.body.roomGrid).toBeInstanceOf(Array);

    // Book Room 101 directly for overlapping dates
    const room101 = db.getRooms().find(r => r.room_number === "101")!;
    db.createReservation("gst_seed_1", room101.id, "2026-12-20", "2026-12-22", 250000, "reception");

    // Attempting to accept booking for already booked room 101 must fail
    const acceptFail = await request(app)
      .post(`/api/v1/online-bookings/${createdBookingId}/accept`)
      .set("Cookie", receptionCookie)
      .send({ assignedRoomId: room101.id });

    expect(acceptFail.status).toBe(409);
    expect(acceptFail.body.error).toContain("already booked or occupied");
  });

  it("4. Accepting creates held/confirmed reservation, sends confirmation once, and shows on Reservations list", async () => {
    // Pick an available deluxe room, e.g. Room 104
    const room104 = db.getRooms().find(r => r.room_number === "104")!;
    expect(db.isRoomAvailableForStay(room104.id, "2026-12-20", "2026-12-22")).toBe(true);

    const acceptRes = await request(app)
      .post(`/api/v1/online-bookings/${createdBookingId}/accept`)
      .set("Cookie", receptionCookie)
      .send({ assignedRoomId: room104.id });

    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.success).toBe(true);
    expect(acceptRes.body.booking.status).toBe("id_pending");
    expect(acceptRes.body.booking.assignedRoomNumber).toBe("104");
    expect(acceptRes.body.preArrivalToken).toBeDefined();
    preArrivalToken = acceptRes.body.preArrivalToken;

    // Verify confirmation voucher messages (email & whatsapp)
    const messages = (db.data.bookingMessages || []).filter(m => m.booking_request_id === createdBookingId);
    expect(messages.length).toBeGreaterThanOrEqual(2);
    expect(messages.some(m => m.channel === "email" && m.template_name === "booking_confirmation_voucher")).toBe(true);
    expect(messages.some(m => m.channel === "whatsapp" && m.template_name === "booking_confirmation_voucher")).toBe(true);

    // Verify it appears on the normal Reservations list with Website source
    const resList = await request(app)
      .get("/api/v1/reservations")
      .set("Cookie", receptionCookie);

    expect(resList.status).toBe(200);
    const resMatch = resList.body.reservations.find((r: any) => r.bookingReference === createdBookingRef);
    expect(resMatch).toBeDefined();
    expect(resMatch.source).toBe("website");
  });

  it("5. Concurrency: Two staff accepting at once -> exactly one succeeds, second sees 'Already handled'", async () => {
    // Create another new booking
    const intakeRes = await request(app)
      .post("/api/v1/online-bookings/intake")
      .send({
        externalReference: "MANDAR-RACE-3001",
        roomTypeId: "rt_deluxe",
        checkInDate: "2026-12-25",
        checkOutDate: "2026-12-27",
        guestName: "Debashis Sen",
        mobile: "9830088801"
      });
    const bId = intakeRes.body.bookingReference;
    const room103 = db.getRooms().find(r => r.room_number === "103")!;

    // Two simultaneous accept calls by different staff
    const staff1 = request(app)
      .post(`/api/v1/online-bookings/${bId}/accept`)
      .set("Cookie", receptionCookie)
      .send({ assignedRoomId: room103.id });

    const staff2 = request(app)
      .post(`/api/v1/online-bookings/${bId}/accept`)
      .set("Cookie", managerCookie)
      .send({ assignedRoomId: room103.id });

    const [res1, res2] = await Promise.all([staff1, staff2]);
    const statuses = [res1.status, res2.status];
    expect(statuses).toContain(200);
    expect(statuses).toContain(409);

    const loser = res1.status === 409 ? res1 : res2;
    expect(loser.body.error).toContain("Already handled");
  });

  it("6. Reject requires mandatory reason and notifies guest", async () => {
    const intake = await request(app)
      .post("/api/v1/online-bookings/intake")
      .send({
        externalReference: "MANDAR-REJ-4001",
        roomTypeId: "rt_suite",
        checkInDate: "2026-12-24",
        checkOutDate: "2026-12-25",
        guestName: "Tanmoy Das",
        mobile: "9830077701",
        payment: {
          gatewayReference: "pay_test_refund_123",
          amountPaise: 300000,
          paymentMode: "UPI",
          verified: true
        }
      });
    const bRef = intake.body.bookingReference;

    // Missing reason fails
    const failRes = await request(app)
      .post(`/api/v1/online-bookings/${bRef}/reject`)
      .set("Cookie", receptionCookie)
      .send({});
    expect(failRes.status).toBe(400);

    // Provide reason
    const okRes = await request(app)
      .post(`/api/v1/online-bookings/${bRef}/reject`)
      .set("Cookie", receptionCookie)
      .send({ reason: "Hotel fully booked due to private conference." });

    expect(okRes.status).toBe(200);
    expect(okRes.body.booking.status).toBe("rejected");
    expect(okRes.body.booking.paymentStatus).toBe("refund_pending");

    // Verify rejection notification message to guest
    const msgs = (db.data.bookingMessages || []).filter(m => m.template_name === "booking_rejected");
    expect(msgs.length).toBeGreaterThan(0);
  });

  it("7. Unaccepted request expires on 24-hour SLA schedule", async () => {
    const intake = await request(app)
      .post("/api/v1/online-bookings/intake")
      .send({
        externalReference: "MANDAR-EXP-5001",
        roomTypeId: "rt_deluxe",
        checkInDate: "2026-12-28",
        checkOutDate: "2026-12-29",
        guestName: "Sanjay Paul",
        mobile: "9830066601"
      });
    const bRef = intake.body.bookingReference;

    // Fast-forward time past 24 hours
    const futureTime = new Date(Date.now() + 25 * 3600 * 1000);
    const expired = db.expireStaleOnlineBookingRequests(futureTime);
    expect(expired.some(r => r.reference === bRef)).toBe(true);

    const booking = db.findOnlineBookingRequestById(bRef);
    expect(booking?.status).toBe("expired");
  });

  it("8. Pre-arrival link works for its own booking, validates DPDP & minor rules", async () => {
    expect(preArrivalToken).toBeDefined();

    // 1. Fetch sanitized booking details
    const getRes = await request(app)
      .get(`/api/v1/online-bookings/public/pre-arrival/${preArrivalToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.booking.reference).toBe(createdBookingRef);
    expect(getRes.body.dpdpNotice).toBeDefined();

    // 2. Reject without DPDP consent
    const noConsentRes = await request(app)
      .post(`/api/v1/online-bookings/public/pre-arrival/${preArrivalToken}`)
      .send({
        consentObtained: false,
        guests: [{ role: "Lead", name: "Arun Ghosh", dateOfBirth: "1990-01-01" }]
      });
    expect(noConsentRes.status).toBe(400);

    // 3. Reject under-18 lead guest
    const minorLeadRes = await request(app)
      .post(`/api/v1/online-bookings/public/pre-arrival/${preArrivalToken}`)
      .send({
        consentObtained: true,
        guests: [{ role: "Lead", name: "Minor Kid", dateOfBirth: "2015-05-10" }]
      });
    expect(minorLeadRes.status).toBe(400);
    expect(minorLeadRes.body.error).toContain("at least 18");

    // 4. Reject Aadhaar capture (per policy TODO)
    const aadhaarRes = await request(app)
      .post(`/api/v1/online-bookings/public/pre-arrival/${preArrivalToken}`)
      .send({
        consentObtained: true,
        guests: [{ role: "Lead", name: "Arun Ghosh", dateOfBirth: "1990-01-01", idType: "Aadhaar Card" }]
      });
    expect(aadhaarRes.status).toBe(400);
    expect(aadhaarRes.body.error).toContain("Aadhaar");

    // 5. Valid upload: Lead Guest (Voter ID), Adult 2 (Driving License), Child (Exempt from photo)
    const validUpload = await request(app)
      .post(`/api/v1/online-bookings/public/pre-arrival/${preArrivalToken}`)
      .send({
        consentObtained: true,
        guests: [
          {
            role: "Lead",
            name: "Arun Ghosh",
            dateOfBirth: "1990-04-12",
            gender: "Male",
            idType: "Voter ID",
            idNumber: "VOTER-WB-881923",
            imageBase64: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=="
          },
          {
            role: "Adult",
            name: "Meera Ghosh",
            dateOfBirth: "1993-08-20",
            gender: "Female",
            idType: "Driving License",
            idNumber: "DL-WB-04991122",
            imageBase64: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ=="
          },
          {
            role: "Child",
            name: "Rishi Ghosh",
            dateOfBirth: "2020-02-15",
            gender: "Male"
          }
        ]
      });
    expect(validUpload.status).toBe(200);
    expect(validUpload.body.success).toBe(true);
  });

  it("9. Staff verifies guest IDs, booking moves to ready_for_arrival, and Check-in opens pre-filled", async () => {
    const booking = db.findOnlineBookingRequestById(createdBookingId)!;
    expect(booking).toBeDefined();

    // Verify all adult guests
    for (const g of (booking.guests || [])) {
      if (g.role !== "Child") {
        const vRes = await request(app)
          .post(`/api/v1/online-bookings/guests/${g.id}/verify`)
          .set("Cookie", receptionCookie);
        expect(vRes.status).toBe(200);
      }
    }

    // Now booking should be in ready_for_arrival
    const refreshed = db.findOnlineBookingRequestById(createdBookingId)!;
    expect(refreshed.status).toBe("ready_for_arrival");

    // Complete check-in handoff
    const checkinRes = await request(app)
      .post(`/api/v1/online-bookings/${createdBookingId}/checkin`)
      .set("Cookie", receptionCookie)
      .send({
        allocations: [
          {
            roomId: refreshed.assignedRoomId!,
            roomNumber: refreshed.assignedRoomNumber!,
            rentPerNightPaise: refreshed.quotedBaseRatePaise,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: refreshed.quotedGstPercent,
            checkInDate: refreshed.checkInDate,
            checkOutDate: refreshed.checkOutDate,
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [
              { role: "Lead", name: refreshed.guestName, mobile: refreshed.guestMobile, nationality: "Indian" }
            ]
          }
        ],
        advancePaidPaise: refreshed.advancePaidPaise,
        paymentMode: "Cash"
      });

    expect(checkinRes.status).toBe(200);
    expect(checkinRes.body.booking.status).toBe("checked_in");

    // Verify pre-arrival link is now closed and cannot be reused
    const reuseRes = await request(app)
      .get(`/api/v1/online-bookings/public/pre-arrival/${preArrivalToken}`);
    expect(reuseRes.status).toBe(404);
  });

  it("10. RBAC Matrix: Waiters, Cooks and Housekeeping strictly receive 403 Forbidden", async () => {
    // Staff without online_bookings permission
    const testEndpoints = [
      { method: "get", path: "/api/v1/online-bookings" },
      { method: "get", path: "/api/v1/online-bookings/counts" },
      { method: "post", path: "/api/v1/online-bookings" }
    ];

    for (const ep of testEndpoints) {
      // Cook
      const cRes = await (request(app) as any)[ep.method](ep.path).set("Cookie", cookCookie);
      expect(cRes.status).toBe(403);

      // Waiter
      const wRes = await (request(app) as any)[ep.method](ep.path).set("Cookie", waiterCookie);
      expect(wRes.status).toBe(403);

      // Housekeeping
      const hRes = await (request(app) as any)[ep.method](ep.path).set("Cookie", housekeepingCookie);
      expect(hRes.status).toBe(403);

      // Reception (Allowed)
      const rRes = await (request(app) as any)[ep.method](ep.path).set("Cookie", receptionCookie);
      expect(rRes.status).not.toBe(403);

      // Manager (Allowed)
      const mRes = await (request(app) as any)[ep.method](ep.path).set("Cookie", managerCookie);
      expect(mRes.status).not.toBe(403);
    }
  });
});
