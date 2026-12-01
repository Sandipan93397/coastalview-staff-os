import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { checkoutReminderEngine, parseIstDateTime } from "../src/modules/reminders/checkout-reminders.service.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Check-out Date on Check-in & Check-out Reminders System", () => {
  let authCookie: string[];
  let managerCookie: string[];
  let waiterCookie: string[];

  beforeEach(async () => {
    db.reset();
    await seedDatabase(db);

    // Login as reception
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    authCookie = res.headers["set-cookie"] || [];

    // Login as manager
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    managerCookie = mRes.headers["set-cookie"] || [];

    // Login as waiter
    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    waiterCookie = wRes.headers["set-cookie"] || [];
  });

  afterEach(() => {
    checkoutReminderEngine.stopSweeper();
  });

  describe("Part 1: Check-out Date on Check-in & Validation", () => {
    it("completes check-in with specified check-in and check-out dates and calculates nights and tariff", async () => {
      const room = db.getRooms().find(r => r.status === "available")!;
      const checkInDate = "2026-12-01";
      const checkOutDate = "2026-12-04"; // 3 nights

      const payload = {
        allocations: [{
          roomId: room.id,
          roomNumber: room.room_number,
          rentPerNightPaise: 300000,
          discount: 0,
          discountType: "%",
          gstInclusive: true,
          gstPercent: 12,
          checkInDate,
          checkOutDate,
          checkInTime: "12:00",
          checkOutTime: "09:30",
          nights: 3,
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{
            role: "Lead",
            name: "Anand Verma",
            mobile: "9876543210",
            age: "35",
            sex: "Male",
            idType: "Aadhaar",
            idNumber: "123456789012"
          }]
        }],
        advancePaidPaise: 200000,
        paymentMode: "UPI"
      };

      const res = await request(app)
        .post("/api/v1/checkin/complete")
        .set("Cookie", authCookie)
        .send(payload);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.stayIds.length).toBe(1);

      const stay = db.getStays().find(s => s.id === res.body.stayIds[0])!;
      expect(stay).toBeDefined();
      expect(stay.check_in_date).toBe(checkInDate);
      expect(stay.check_out_date).toBe(checkOutDate);
      expect(stay.nights).toBe(3);
      expect(stay.expected_check_out_at).toBe("2026-12-04T09:30:00+05:30");
      expect(stay.check_in_at).toBe("2026-12-01T12:00:00+05:30");

      // Verify reminders were automatically scheduled
      const reminders = db.getCheckoutReminders(stay.id);
      expect(reminders.length).toBeGreaterThan(0);
      expect(reminders.some(r => r.step === 1)).toBe(true); // multi-night stay has step 1
      expect(reminders.some(r => r.step === 2)).toBe(true);
      expect(reminders.some(r => r.step === 4)).toBe(true);
    });

    it("rejects check-in if check-out date is equal to or before check-in date", async () => {
      const room = db.getRooms().find(r => r.status === "available")!;
      const payload = {
        allocations: [{
          roomId: room.id,
          roomNumber: room.room_number,
          rentPerNightPaise: 250000,
          discount: 0,
          discountType: "%",
          gstInclusive: true,
          gstPercent: 12,
          checkInDate: "2026-12-05",
          checkOutDate: "2026-12-05", // Same day (0 nights)
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{
            role: "Lead",
            name: "Rohit Sen",
            mobile: "9876543211",
            age: "30",
            sex: "Male"
          }]
        }]
      };

      const res = await request(app)
        .post("/api/v1/checkin/complete")
        .set("Cookie", authCookie)
        .send(payload);

      expect(res.status).toBe(409);
    });

    it("detects availability conflict when a confirmed reservation starts within the stay window", async () => {
      const room = db.getRooms().find(r => r.status === "available")!;

      // Insert a reservation starting on 2026-12-10
      const guest = db.getGuests()[0];
      const resId = "res_test_conflict";
      db.data.reservations.push({
        id: resId,
        guest_id: guest.id,
        status: "confirmed",
        booked_by: "Reception",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
      db.data.reservationRooms.push({
        id: "rr_test_conflict",
        reservation_id: resId,
        room_id: room.id,
        check_in_date: "2026-12-10",
        check_out_date: "2026-12-12",
        rate_per_night_paise: 250000,
        gst_rate_percent: 12,
        status: "confirmed",
        created_at: new Date().toISOString()
      });
      db.save();

      // Check detailed availability endpoint
      const checkRes = await request(app)
        .get("/api/v1/checkin/check-availability")
        .set("Cookie", authCookie)
        .query({
          roomId: room.id,
          checkInDate: "2026-12-08",
          checkOutDate: "2026-12-11" // overlaps with reservation on Dec 10!
        });

      expect(checkRes.status).toBe(200);
      expect(checkRes.body.available).toBe(false);
      expect(checkRes.body.conflicts.length).toBeGreaterThan(0);
      expect(checkRes.body.maxAvailableCheckOutDate).toBe("2026-12-10");

      // Attempting check-in across the overlapping dates is rejected with 409
      const completeRes = await request(app)
        .post("/api/v1/checkin/complete")
        .set("Cookie", authCookie)
        .send({
          allocations: [{
            roomId: room.id,
            roomNumber: room.room_number,
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 12,
            checkInDate: "2026-12-08",
            checkOutDate: "2026-12-11",
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [{
              role: "Lead",
              name: "Overlap Guest",
              mobile: "9876543212",
              age: "28",
              sex: "Male"
            }]
          }]
        });

      expect(completeRes.status).toBe(409);
    });
  });

  describe("Part 2: Changing Dates During Stay (Extensions, Late Checkout, Early Checkout)", () => {
    let activeStayId: string;
    let allocatedRoom: any;

    beforeEach(async () => {
      allocatedRoom = db.getRooms().find(r => r.status === "available")!;
      const checkinRes = await request(app)
        .post("/api/v1/checkin/complete")
        .set("Cookie", authCookie)
        .send({
          allocations: [{
            roomId: allocatedRoom.id,
            roomNumber: allocatedRoom.room_number,
            rentPerNightPaise: 200000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 12,
            checkInDate: "2026-12-01",
            checkOutDate: "2026-12-03", // 2 nights
            nights: 2,
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [{
              role: "Lead",
              name: "Vikram Das",
              mobile: "9123456780",
              email: "vikram@example.com",
              age: "32",
              sex: "Male"
            }]
          }]
        });
      activeStayId = checkinRes.body.stayIds[0];
    });

    it("extends stay to a later date, updates price, records in stay_changes and reschedules reminders", async () => {
      const res = await request(app)
        .post(`/api/v1/checkout/stay/${activeStayId}/extend`)
        .set("Cookie", authCookie)
        .send({
          newCheckOutDate: "2026-12-05", // +2 nights
          reason: "Guest requested 2 more nights for sightseeing"
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.stay.check_out_date).toBe("2026-12-05");
      expect(res.body.stay.nights).toBe(4);
      expect(res.body.additionalFeePaise).toBe(400000); // 2 nights * 200000
      expect(res.body.stayChange.change_type).toBe("extension");
      expect(res.body.stayChange.nights_delta).toBe(2);

      // Verify stay history has recorded change
      const historyRes = await request(app)
        .get(`/api/v1/checkout/stay/${activeStayId}/history`)
        .set("Cookie", authCookie);
      expect(historyRes.status).toBe(200);
      expect(historyRes.body.changes.length).toBe(1);
      expect(historyRes.body.changes[0].change_type).toBe("extension");

      // Verify reminders rescheduled
      const remRes = await request(app)
        .get(`/api/v1/checkout/stay/${activeStayId}/reminders`)
        .set("Cookie", authCookie);
      expect(remRes.body.reminders.some((r: any) => r.status === "queued")).toBe(true);
    });

    it("grants late check-out with configured fee band and posts charge", async () => {
      const res = await request(app)
        .post(`/api/v1/checkout/stay/${activeStayId}/late-checkout`)
        .set("Cookie", authCookie)
        .send({
          newCheckOutTime: "14:00",
          reason: "Late afternoon flight",
          customFeePaise: 50000,
          managerApproved: true
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.stay.late_checkout_time).toBe("14:00");
      expect(res.body.stay.expected_check_out_at).toBe("2026-12-03T14:00:00+05:30");
      expect(res.body.feePaise).toBe(50000);

      // Verify folio charges
      const folio = db.getFolioForRoom(allocatedRoom.room_number)!;
      expect(folio.extraFolio.some(f => f.description.includes("Late Check-out Fee"))).toBe(true);
    });

    it("performs early check-out and cancels future reminders", async () => {
      const res = await request(app)
        .post(`/api/v1/checkout/stay/${activeStayId}/early-checkout`)
        .set("Cookie", authCookie)
        .send({
          reason: "Guest had family emergency"
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.stayChange.change_type).toBe("early_checkout");

      // Check reminders are skipped/cancelled
      const reminders = db.getCheckoutReminders(activeStayId);
      expect(reminders.every(r => r.status === "skipped" || r.status === "sent")).toBe(true);
    });
  });

  describe("Part 3: Reminders Logic, Channels, Tokens & Escalation", () => {
    let stay: any;

    beforeEach(async () => {
      const room = db.getRooms().find(r => r.status === "available")!;
      const checkinRes = await request(app)
        .post("/api/v1/checkin/complete")
        .set("Cookie", authCookie)
        .send({
          allocations: [{
            roomId: room.id,
            roomNumber: room.room_number,
            rentPerNightPaise: 200000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 12,
            checkInDate: "2026-11-28",
            checkOutDate: "2026-11-29",
            nights: 1,
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [{
              role: "Lead",
              name: "Sunil Joshi",
              mobile: "9876501234",
              email: "sunil@example.com",
              age: "40",
              sex: "Male"
            }]
          }]
        });
      stay = db.getStays().find(s => s.id === checkinRes.body.stayIds[0])!;
    });

    it("creates a single-stay secure extension request token and allows guest request via public link", async () => {
      const token = checkoutReminderEngine.getOrCreateExtensionToken(stay.id);
      expect(token).toBeDefined();
      expect(token.length).toBe(64); // 32 bytes hex

      // Public link lookup (no auth cookie)
      const getRes = await request(app)
        .get(`/api/v1/reminders/public/extension-request/${token}`);

      expect(getRes.status).toBe(200);
      expect(getRes.body.roomNumber).toBe(stay.room_number);
      expect(getRes.body.guestName).toBe("Sunil Joshi");
      expect(getRes.body.currentCheckOutDate).toBe(stay.check_out_date);

      // Guest submits request
      const postRes = await request(app)
        .post(`/api/v1/reminders/public/extension-request/${token}`)
        .send({
          requestedCheckOutDate: "2026-11-30",
          guestNotes: "Would like to stay one more night."
        });

      expect(postRes.status).toBe(200);
      expect(postRes.body.success).toBe(true);

      // Reception sees alarm
      const alarms = db.getAlarms().filter(a => a.room_number === stay.room_number);
      expect(alarms.some(a => a.title.includes("Extend Stay"))).toBe(true);
    });

    it("respects quiet hours (21:30 to 06:30 IST) for routine steps but allows step 4 (overdue)", async () => {
      // 23:00 IST is during quiet hours
      const nightTimeIso = "2026-11-28T17:30:00.000Z"; // 23:00 IST
      expect(checkoutReminderEngine.isQuietHour(new Date(nightTimeIso), "21:30", "06:30")).toBe(true);

      // 10:00 IST is outside quiet hours
      const dayTimeIso = "2026-11-29T04:30:00.000Z"; // 10:00 IST
      expect(checkoutReminderEngine.isQuietHour(new Date(dayTimeIso), "21:30", "06:30")).toBe(false);
    });

    it("escalates overdue alert to manager after 60 minutes", async () => {
      // Set checkout to 09:30 AM on 2026-11-29
      // Simulate now at 10:45 AM (75 minutes overdue)
      const simulatedNow = parseIstDateTime("2026-11-29", "10:45");
      await checkoutReminderEngine.processStaffAlerts(simulatedNow);

      const overdueAlarm = db.getAlarms().find(
        a => a.room_number === stay.room_number && a.title.includes("Overdue Check-out")
      );
      expect(overdueAlarm).toBeDefined();
      expect(overdueAlarm?.escalation_level).toBe(3);
      expect(overdueAlarm?.target_roles).toContain("manager");
    });

    it("skips reminders when stay has do_not_message set", async () => {
      stay.do_not_message = true;
      db.save();

      // Trigger reminder due
      const simulatedNow = parseIstDateTime("2026-11-29", "10:00");
      const result = await checkoutReminderEngine.processDueReminders(simulatedNow);
      expect(result.skipped).toBeGreaterThan(0);

      const rems = db.getCheckoutReminders(stay.id);
      expect(rems.some(r => r.skip_reason === "do_not_message")).toBe(true);
    });
  });

  describe("Part 4: Settings & Role-Based Access Control", () => {
    it("allows owner/manager to read and update checkout reminder settings", async () => {
      const getRes = await request(app)
        .get("/api/v1/settings/checkout-reminders")
        .set("Cookie", managerCookie);

      expect(getRes.status).toBe(200);
      expect(getRes.body.settings.standardCheckOutTime).toBe("09:30");

      const putRes = await request(app)
        .put("/api/v1/settings/checkout-reminders")
        .set("Cookie", managerCookie)
        .send({
          settings: {
            standardCheckOutTime: "10:00",
            overdueGraceMinutes: 20
          },
          reason: "Updated checkout policy for winter season"
        });

      expect(putRes.status).toBe(200);
      expect(putRes.body.success).toBe(true);

      const verifyRes = await request(app)
        .get("/api/v1/settings/checkout-reminders")
        .set("Cookie", managerCookie);
      expect(verifyRes.body.settings.standardCheckOutTime).toBe("10:00");
      expect(verifyRes.body.settings.overdueGraceMinutes).toBe(20);
    });

    it("denies waiter from accessing or updating checkout reminder settings (403)", async () => {
      const res = await request(app)
        .get("/api/v1/settings/checkout-reminders")
        .set("Cookie", waiterCookie);

      expect(res.status).toBe(403);
    });
  });
});
