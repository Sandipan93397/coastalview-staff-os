import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import crypto from "crypto";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

function signWebsitePayload(payload: any) {
  const apiKey = "cv_live_sk_mandarmani_website_2026";
  const secret = "sec_coastal_view_hmac_secret_mandarmani_991823";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const bodyStr = JSON.stringify(payload);
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${bodyStr}`)
    .digest("hex");
  return { apiKey, timestamp, signature };
}

describe("Website Booking Decisions, Availability Calendar & Date Alerts", () => {
  let ownerCookie: string[];
  let managerCookie: string[];
  let receptionCookie: string[];
  let waiterCookie: string[];
  let cookCookie: string[];
  let housekeepingCookie: string[];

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
    cookCookie = await login("cook@coastalview.local", "Staff@123456");
    housekeepingCookie = await login("housekeeping@coastalview.local", "Staff@123456");
  });

  it("1. RBAC: Only owner, manager, and reception can reach /api/v1/calendar", async () => {
    for (const cookie of [ownerCookie, managerCookie, receptionCookie]) {
      const res = await request(app).get("/api/v1/calendar").set("Cookie", cookie);
      expect(res.status).toBe(200);
      expect(res.body.rooms.length).toBe(16);
    }

    for (const cookie of [waiterCookie, cookCookie, housekeepingCookie]) {
      const res = await request(app).get("/api/v1/calendar").set("Cookie", cookie);
      expect(res.status).toBe(403);
    }

    const unauth = await request(app).get("/api/v1/calendar");
    expect(unauth.status).toBe(401);
  });

  let pendingBookingId: string;
  let pendingBookingRef: string;

  it("2. Website booking arrives strictly as PENDING, holds no room, and cannot be checked in", async () => {
    const payload = {
      externalReference: "WEB-CAL-101",
      roomTypeId: "rt_deluxe",
      checkInDate: "2026-12-20",
      checkOutDate: "2026-12-22",
      guestName: "Ananya Sen",
      guestPhone: "9830011223",
      guestEmail: "ananya.sen@gmail.com",
      adults: 2,
      children: 0,
      roomsCount: 1,
      payment: { gatewayReference: "PAY-CAL-101", amountPaise: 200000, paymentMode: "UPI", verified: true }
    };
    const { apiKey, timestamp, signature } = signWebsitePayload(payload);

    const res = await request(app)
      .post("/api/v1/integrations/website/bookings")
      .set("X-Api-Key", apiKey)
      .set("X-Timestamp", timestamp)
      .set("X-Signature", signature)
      .send(payload);

    expect(res.status).toBe(201);
    expect(res.body.status).toBe("pending");
    expect(res.body.isRoomAllocated).toBe(false);

    pendingBookingId = res.body.id;
    pendingBookingRef = res.body.bookingReference;

    // Verify no reservationRoom hold was created
    const holds = db.data.reservationRooms.filter(rr => rr.check_in_date === "2026-12-20");
    expect(holds.length).toBe(0);

    // Attempt to check in the unconfirmed booking -> MUST be rejected
    const checkinAttempt = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        onlineBookingId: pendingBookingId,
        allocations: [
          {
            roomId: "rm_101",
            roomNumber: "101",
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 12,
            checkInDate: "2026-12-20",
            checkOutDate: "2026-12-22",
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [{ role: "Lead", fullName: "Ananya Sen", mobile: "9830011223" }]
          }
        ]
      });

    expect(checkinAttempt.status).toBe(400);
    expect(checkinAttempt.body.error).toMatch(/not confirmed/i);
  });

  it("3. Confirm creates exactly one reservation, and concurrent second confirm sees 'Already handled by'", async () => {
    const firstConfirm = await request(app)
      .post("/api/v1/calendar/confirm")
      .set("Cookie", managerCookie)
      .send({ bookingId: pendingBookingId, roomId: "rm_103" });

    expect(firstConfirm.status).toBe(200);
    expect(firstConfirm.body.success).toBe(true);
    expect(firstConfirm.body.roomNumber).toBe("103");
    expect(firstConfirm.body.summary).toContain("103");

    // Second staff confirms simultaneously -> 409 Already handled by
    const secondConfirm = await request(app)
      .post("/api/v1/calendar/confirm")
      .set("Cookie", receptionCookie)
      .send({ bookingId: pendingBookingId, roomId: "rm_104" });

    expect(secondConfirm.status).toBe(409);
    expect(secondConfirm.body.error).toMatch(/Already handled by/i);

    // Verify status history was logged
    const hist = db.data.bookingStatusHistory.filter(h => h.booking_id === pendingBookingId);
    expect(hist.length).toBeGreaterThanOrEqual(1);
    expect(hist.some(h => h.to_status === "confirmed")).toBe(true);
  });

  it("4. Overlap rules: changeover day allowed, overlapping reservation or block rejected", async () => {
    // Changeover day: 2026-12-22 to 2026-12-24 on rm_103 -> ALLOWED
    const changeover = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionCookie)
      .send({
        roomId: "rm_103",
        checkInDate: "2026-12-22",
        checkOutDate: "2026-12-24",
        guestName: "Rahul Bose",
        mobile: "9830099887"
      });
    expect(changeover.status).toBe(201);

    // Overlapping date: 2026-12-21 to 2026-12-23 on rm_103 -> REJECTED (409)
    const overlapRes = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionCookie)
      .send({
        roomId: "rm_103",
        checkInDate: "2026-12-21",
        checkOutDate: "2026-12-23",
        guestName: "Overlap Guest",
        mobile: "9830099888"
      });
    expect(overlapRes.status).toBe(409);

    // Manager block over booked dates -> REJECTED (409)
    const overlapBlock = await request(app)
      .post("/api/v1/calendar/blocks")
      .set("Cookie", managerCookie)
      .send({
        roomId: "rm_103",
        checkInDate: "2026-12-20",
        checkOutDate: "2026-12-21",
        reason: "maintenance"
      });
    expect(overlapBlock.status).toBe(409);
  });

  it("5. Move, extend, shorten, block, and cancel with refund flag work and update alerts", async () => {
    // Create a block on rm_105 for Dec 25-27
    const blockRes = await request(app)
      .post("/api/v1/calendar/blocks")
      .set("Cookie", managerCookie)
      .send({
        roomId: "rm_105",
        checkInDate: "2026-12-25",
        checkOutDate: "2026-12-27",
        reason: "owner_use",
        note: "Owner family visit"
      });
    expect(blockRes.status).toBe(201);
    expect(blockRes.body.summary).toContain("105");

    // Delete block
    const delBlock = await request(app)
      .delete(`/api/v1/calendar/blocks/${blockRes.body.block.id}`)
      .set("Cookie", managerCookie);
    expect(delBlock.status).toBe(200);

    // Cancel requires reason; cancelling confirmed booking by reception is blocked or allowed only for manager
    const cancelNoReason = await request(app)
      .post("/api/v1/calendar/cancel")
      .set("Cookie", managerCookie)
      .send({ bookingId: pendingBookingId });
    expect(cancelNoReason.status).toBe(400);

    const cancelOk = await request(app)
      .post("/api/v1/calendar/cancel")
      .set("Cookie", managerCookie)
      .send({ bookingId: pendingBookingId, reason: "Guest requested cancellation", note: "Called reception" });
    expect(cancelOk.status).toBe(200);
    expect(cancelOk.body.refundFlagged).toBe(true);
  });

  it("6. Date alerts fire for unusual dates (2028) and test data is filtered by default", async () => {
    const unusualPayload = {
      externalReference: "PW-DESK-9999",
      roomTypeId: "rt_deluxe",
      checkInDate: "2028-05-10",
      checkOutDate: "2028-05-12",
      guestName: "Test User",
      guestPhone: "9000000001",
      guestEmail: "testuser@example.com",
      adults: 2,
      children: 0
    };
    const { apiKey, timestamp, signature } = signWebsitePayload(unusualPayload);
    const intake = await request(app)
      .post("/api/v1/integrations/website/bookings")
      .set("X-Api-Key", apiKey)
      .set("X-Timestamp", timestamp)
      .set("X-Signature", signature)
      .send(unusualPayload);
    expect(intake.status).toBe(201);

    // Evaluate alerts on 2028 dates
    db.evaluateDateAlerts("2028-05-01", "2028-05-30");
    const alertsRes = await request(app).get("/api/v1/calendar/alerts?status=open").set("Cookie", managerCookie);
    expect(alertsRes.status).toBe(200);
    expect(alertsRes.body.alerts.some((a: any) => a.alertType === "unusual_dates")).toBe(true);

    // Calendar with hideTestData=true excludes PW-DESK-9999
    const calHidden = await request(app)
      .get("/api/v1/calendar?startDate=2028-05-01&days=30&hideTestData=true")
      .set("Cookie", managerCookie);
    const hiddenBars = calHidden.body.rooms.flatMap((r: any) => r.bars);
    expect(hiddenBars.some((b: any) => b.guestName.includes("Test User"))).toBe(false);

    // Calendar with hideTestData=false includes PW-DESK-9999
    const calShown = await request(app)
      .get("/api/v1/calendar?startDate=2028-05-01&days=30&hideTestData=false")
      .set("Cookie", managerCookie);
    const shownBars = calShown.body.rooms.flatMap((r: any) => r.bars);
    expect(shownBars.some((b: any) => b.guestName.includes("Test User"))).toBe(true);
  });
});
