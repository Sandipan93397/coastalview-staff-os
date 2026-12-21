import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Tile 1: Reservations Module & Availability Matrix Tests", () => {
  let receptionCookie: string[];
  let managerCookie: string[];
  let waiterCookie: string[];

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
  });

  describe("1. Badge Count & Listing with Search and Filters", () => {
    it("returns active confirmed reservations count for badge", async () => {
      const res = await request(app)
        .get("/api/v1/reservations/badge-count")
        .set("Cookie", receptionCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.badgeCount).toBe("number");
      expect(res.body.badgeCount).toBeGreaterThanOrEqual(0);
    });

    it("lists reservations with query search and filters", async () => {
      const listRes = await request(app)
        .get("/api/v1/reservations?status=all")
        .set("Cookie", receptionCookie);

      expect(listRes.status).toBe(200);
      expect(listRes.body.success).toBe(true);
      expect(Array.isArray(listRes.body.reservations)).toBe(true);

      // Search by specific string
      const searchRes = await request(app)
        .get("/api/v1/reservations?search=test")
        .set("Cookie", receptionCookie);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.success).toBe(true);
    });

    it("enforces RBAC on reservations endpoints", async () => {
      const forbiddenRes = await request(app)
        .get("/api/v1/reservations")
        .set("Cookie", waiterCookie);

      expect(forbiddenRes.status).toBe(403);
    });
  });

  describe("2. Room Calendar & Availability Matrix (16 rooms across 2 floors)", () => {
    it("returns 30-day timeline matrix across all 16 rooms", async () => {
      const today = new Date().toISOString().split("T")[0];
      const res = await request(app)
        .get(`/api/v1/reservations/calendar?startDate=${today}&days=30`)
        .set("Cookie", receptionCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.calendar).toBeDefined();
      expect(Array.isArray(res.body.calendar.dates)).toBe(true);

      // Verify all 16 rooms are present
      const roomRows = res.body.calendar.rooms;
      expect(roomRows.length).toBe(16);

      const roomNumbers = roomRows.map((r: any) => r.roomNumber);
      // Floor 1: 101 to 107
      for (let i = 101; i <= 107; i++) {
        expect(roomNumbers).toContain(String(i));
      }
      // Floor 2: 201 to 209
      for (let i = 201; i <= 209; i++) {
        expect(roomNumbers).toContain(String(i));
      }

      // Check cell properties
      const firstRow = roomRows[0];
      expect(firstRow.dayStatuses).toBeDefined();
      expect(firstRow.dayStatuses[today]).toBeDefined();
      expect(["available", "reserved", "occupied", "blocked"]).toContain(firstRow.dayStatuses[today].status);
    });
  });

  describe("3. Create Direct Reservation with Collision Prevention", () => {
    let createdReservationId: string;
    let targetRoom: any;

    it("creates a direct reservation successfully with advance payment", async () => {
      const rooms = db.getRooms();
      targetRoom = rooms.find((r) => r.room_number === "105") || rooms[0];

      const checkIn = "2026-12-10";
      const checkOut = "2026-12-13";

      const createRes = await request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionCookie)
        .send({
          guestName: "Priya Sharma",
          guestMobile: "+919876543210",
          guestEmail: "priya@example.com",
          checkInDate: checkIn,
          checkOutDate: checkOut,
          roomId: targetRoom.id,
          roomTypeId: targetRoom.room_type_id,
          numAdults: 2,
          numChildren: 0,
          advancePaise: 300000, // Rs. 3000
          advancePaymentMode: "UPI",
          specialRequests: "Quiet corner room please"
        });

      expect(createRes.status).toBe(201);
      expect(createRes.body.success).toBe(true);
      expect(createRes.body.reservation).toBeDefined();
      expect(createRes.body.reservation.guestName).toBe("Priya Sharma");
      expect(createRes.body.reservation.status).toBe("confirmed");
      createdReservationId = createRes.body.reservation.id;

      // Check audit log
      const audit = db.getAuditLogs().filter((l) => l.action.includes("reservation:created"));
      expect(audit.length).toBeGreaterThan(0);
      expect(audit[0].entity_id).toBe(createdReservationId);
    });

    it("prevents double-booking / date collision on the same room", async () => {
      const collisionRes = await request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionCookie)
        .send({
          guestName: "Another Guest",
          guestMobile: "+919876543211",
          checkInDate: "2026-12-11", // Overlaps with 2026-12-10 to 2026-12-13
          checkOutDate: "2026-12-14",
          roomId: targetRoom.id,
          roomTypeId: targetRoom.room_type_id,
          numAdults: 1
        });

      expect(collisionRes.status).toBe(409);
      expect(collisionRes.body.error).toMatch(/already booked|not available/i);
    });
  });

  describe("4. Edit Reservation Guest Info", () => {
    it("edits guest details and logs audit entry", async () => {
      const list = await request(app)
        .get("/api/v1/reservations")
        .set("Cookie", receptionCookie);
      const resv = list.body.reservations[0];

      const patchRes = await request(app)
        .patch(`/api/v1/reservations/${resv.id}`)
        .set("Cookie", receptionCookie)
        .send({
          guestName: "Priya Sharma-Roy",
          guestMobile: "+919876500000",
          guestEmail: "priya.roy@example.com",
          notes: "High floor requested"
        });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.success).toBe(true);
      expect(patchRes.body.reservation.guestName).toBe("Priya Sharma-Roy");
      expect(patchRes.body.reservation.guestMobile).toBe("+919876500000");

      const audit = db.getAuditLogs().filter((l) => l.action.includes("reservation:updated"));
      expect(audit.length).toBeGreaterThan(0);
    });
  });

  describe("5. Extend Stay with Collision Detection", () => {
    it("extends stay dates when new dates are available", async () => {
      const list = await request(app)
        .get("/api/v1/reservations")
        .set("Cookie", receptionCookie);
      const resv = list.body.reservations.find((r: any) => r.guestName.includes("Priya"));
      expect(resv).toBeDefined();

      const extendRes = await request(app)
        .post(`/api/v1/reservations/${resv.id}/extend`)
        .set("Cookie", receptionCookie)
        .send({
          newCheckOutDate: "2026-12-15"
        });

      expect(extendRes.status).toBe(200);
      expect(extendRes.body.success).toBe(true);
      expect(extendRes.body.newCheckOutDate).toBe("2026-12-15");

      const audit = db.getAuditLogs().filter((l) => l.action.includes("reservation:extended"));
      expect(audit.length).toBeGreaterThan(0);
    });
  });

  describe("6. Room Change (Move Room)", () => {
    it("moves reservation to another available room", async () => {
      const list = await request(app)
        .get("/api/v1/reservations")
        .set("Cookie", receptionCookie);
      const resv = list.body.reservations.find((r: any) => r.guestName.includes("Priya"));
      const availableRoom = db.getRooms().find((r) => r.room_number === "106");
      expect(availableRoom).toBeDefined();

      const moveRes = await request(app)
        .post(`/api/v1/reservations/${resv.id}/change-room`)
        .set("Cookie", receptionCookie)
        .send({
          newRoomId: availableRoom!.id,
          reason: "Guest requested garden view"
        });

      expect(moveRes.status).toBe(200);
      expect(moveRes.body.success).toBe(true);
      expect(moveRes.body.newRoomNumber).toBe("106");

      const audit = db.getAuditLogs().filter((l) => l.action.includes("reservation:room_changed"));
      expect(audit.length).toBeGreaterThan(0);
    });
  });

  describe("7. Cancel Reservation with Policy-Based Fee Calculation", () => {
    it("cancels reservation, computes cancellation fee, and releases room lock", async () => {
      const list = await request(app)
        .get("/api/v1/reservations")
        .set("Cookie", receptionCookie);
      const resv = list.body.reservations.find((r: any) => r.guestName.includes("Priya"));

      const cancelRes = await request(app)
        .post(`/api/v1/reservations/${resv.id}/cancel`)
        .set("Cookie", receptionCookie)
        .send({
          reason: "Guest personal emergency"
        });

      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.success).toBe(true);
      expect(cancelRes.body.reservation.status).toBe("cancelled");
      expect(cancelRes.body.reservation.cancellationReason).toBe("Guest personal emergency");
      expect(typeof cancelRes.body.cancellationFeePaise).toBe("number");

      // Verify room is released: booking room 106 for the same dates should now succeed
      const rebookRes = await request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionCookie)
        .send({
          guestName: "New Guest After Cancellation",
          guestMobile: "+919876543299",
          checkInDate: "2026-12-10",
          checkOutDate: "2026-12-15",
          roomId: resv.rooms[0].roomId,
          roomTypeId: resv.rooms[0].roomTypeId || "rt_deluxe",
          numAdults: 2
        });

      expect(rebookRes.status).toBe(201);
      expect(rebookRes.body.success).toBe(true);

      const audit = db.getAuditLogs().filter((l) => l.action.includes("reservation:cancelled"));
      expect(audit.length).toBeGreaterThan(0);
    });
  });

  describe("8. Delete Reservation and Exclude Advance from Sales Reports", () => {
    it("deletes individual reservation, removes linked advance payment from flash report, and releases room lock", async () => {
      const listRes = await request(app).get("/api/v1/reservations").set("Cookie", receptionCookie);
      const roomId = listRes.body.reservations.find((r: any) => r.rooms?.length > 0)?.rooms?.[0]?.roomId || "rm_106";

      // Create fresh reservation with advance and external payment record
      const createRes = await request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionCookie)
        .send({
          guestName: "Delete Individual Test",
          mobile: "+919876500111",
          roomId,
          checkInDate: "2026-12-27",
          checkOutDate: "2026-12-29",
          advancePaidPaise: 150000,
          paymentMode: "UPI"
        });
      expect(createRes.status).toBe(201);
      const reservationId = createRes.body.reservationId;

      db.data.externalPayments.push({
        id: "pay_ind_delete_test",
        reservation_id: reservationId,
        gateway_reference: "upi_ind_1500",
        amount_paise: 150000,
        payment_mode: "UPI",
        verified: true,
        created_at: new Date().toISOString()
      } as any);

      const istToday = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
      const beforeFlash = await request(app)
        .get(`/api/v1/reports/daily-flash?date=${istToday}`)
        .set("Cookie", managerCookie);
      const beforeTotal = beforeFlash.body.report.collections.totalCollectionsPaise;
      expect(beforeTotal).toBeGreaterThanOrEqual(150000);

      // Delete individual reservation
      const delRes = await request(app)
        .delete(`/api/v1/reservations/${reservationId}`)
        .set("Cookie", receptionCookie)
        .send({ reason: "Duplicate test booking" });
      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);
      expect(delRes.body.removedAdvancePaise).toBe(150000);
      expect(delRes.body.removedPaymentsCount).toBe(1);

      // Verify advance payment is removed from Daily Flash collections & reservation list
      const afterFlash = await request(app)
        .get(`/api/v1/reports/daily-flash?date=${istToday}`)
        .set("Cookie", managerCookie);
      expect(afterFlash.body.report.collections.totalCollectionsPaise).toBe(beforeTotal - 150000);

      const afterList = await request(app).get("/api/v1/reservations?status=all").set("Cookie", receptionCookie);
      expect(afterList.body.reservations.some((r: any) => r.id === reservationId)).toBe(false);

      // Verify room is released cleanly
      const rebookRes = await request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionCookie)
        .send({
          guestName: "Rebooked After Delete",
          mobile: "+919876500112",
          roomId,
          checkInDate: "2026-12-27",
          checkOutDate: "2026-12-29"
        });
      expect(rebookRes.status).toBe(201);
    });
  });

  describe("9. Room Locking & Time-Window Availability across Reservations, Group Bookings, Blocks, and Calendar", () => {
    it("locks Room 206 on 26 Dec across search-availability, group availability, calendar picker, blocks, and time overlaps", async () => {
      const room206 = db.getRooms().find(r => r.room_number === "206")!;
      const room207 = db.getRooms().find(r => r.room_number === "207")!;
      const room208 = db.getRooms().find(r => r.room_number === "208")!;
      const room209 = db.getRooms().find(r => r.room_number === "209")!;
      expect(room206).toBeTruthy();

      // 1. Reserve Room 206 for Dec 26 -> Dec 27
      const book206 = await request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionCookie)
        .send({
          guestName: "Dec 26 Guest",
          mobile: "+919876501206",
          roomId: room206.id,
          checkInDate: "2026-12-26",
          checkOutDate: "2026-12-27"
        });
      expect(book206.status).toBe(201);
      const res206Id = book206.body.reservationId;

      // Search availability on same dates: Room 206 MUST NOT be in availableRooms & MUST show locked in allRooms
      const searchSame = await request(app)
        .post("/api/v1/reservations/search-availability")
        .set("Cookie", receptionCookie)
        .send({ checkInDate: "2026-12-26", checkOutDate: "2026-12-27" });
      expect(searchSame.status).toBe(200);
      expect(searchSame.body.availableRooms.some((r: any) => r.id === room206.id)).toBe(false);
      const room206Meta = searchSame.body.allRooms.find((r: any) => r.id === room206.id);
      expect(room206Meta.available).toBe(false);
      expect(room206Meta.lockReason).toMatch(/Reserved.*Dec 26 Guest/i);

      // Search with excludeReservationId (Edit mode): Room 206 becomes selectable for its own booking
      const searchEdit = await request(app)
        .post("/api/v1/reservations/search-availability")
        .set("Cookie", receptionCookie)
        .send({ checkInDate: "2026-12-26", checkOutDate: "2026-12-27", excludeReservationId: res206Id });
      expect(searchEdit.body.availableRooms.some((r: any) => r.id === room206.id)).toBe(true);

      // Group availability & Calendar room picker also lock Room 206 on Dec 26
      const grpAvail = await request(app)
        .get("/api/v1/group-bookings/availability?checkInDate=2026-12-26&checkOutDate=2026-12-27")
        .set("Cookie", receptionCookie);
      expect(grpAvail.status).toBe(200);
      expect(grpAvail.body.rooms.find((r: any) => r.roomId === room206.id).available).toBe(false);

      const calPicker = await request(app)
        .get("/api/v1/calendar/available-rooms?checkInDate=2026-12-26&checkOutDate=2026-12-27")
        .set("Cookie", receptionCookie);
      expect(calPicker.status).toBe(200);
      expect(calPicker.body.rooms.find((r: any) => r.id === room206.id).selectable).toBe(false);

      // Standard changeover on Dec 27 (12:00 check-in after 09:30 checkout) -> Allowed
      const searchChangeover = await request(app)
        .post("/api/v1/reservations/search-availability")
        .set("Cookie", receptionCookie)
        .send({ checkInDate: "2026-12-27", checkOutDate: "2026-12-28", checkInTime: "12:00", checkOutTime: "09:30" });
      expect(searchChangeover.body.availableRooms.some((r: any) => r.id === room206.id)).toBe(true);

      // Early check-in at 08:00 on Dec 27 overlaps 09:30 checkout -> LOCKED
      const searchEarly = await request(app)
        .post("/api/v1/reservations/search-availability")
        .set("Cookie", receptionCookie)
        .send({ checkInDate: "2026-12-27", checkOutDate: "2026-12-28", checkInTime: "08:00", checkOutTime: "09:30" });
      expect(searchEarly.body.availableRooms.some((r: any) => r.id === room206.id)).toBe(false);

      // 2. Same-day timed reservation in Room 207 (Dec 26 10:00 -> 16:00)
      const timedRes = await request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionCookie)
        .send({
          guestName: "Same Day Guest",
          mobile: "+919876501207",
          roomId: room207.id,
          checkInDate: "2026-12-26",
          checkOutDate: "2026-12-26",
          checkInTime: "10:00",
          checkOutTime: "16:00"
        });
      expect(timedRes.status).toBe(201);

      // Overnight Dec 26 (12:00 check-in) or overlapping 14:00->18:00 on Dec 26 locks Room 207
      const overlapTimed = await request(app)
        .post("/api/v1/reservations/search-availability")
        .set("Cookie", receptionCookie)
        .send({ checkInDate: "2026-12-26", checkOutDate: "2026-12-27" });
      expect(overlapTimed.body.availableRooms.some((r: any) => r.id === room207.id)).toBe(false);

      // Checking in after 16:00 + cleaning buffer (17:00) succeeds
      const afterTimed = await request(app)
        .post("/api/v1/reservations/search-availability")
        .set("Cookie", receptionCookie)
        .send({ checkInDate: "2026-12-26", checkOutDate: "2026-12-27", checkInTime: "17:00", checkOutTime: "09:30" });
      expect(afterTimed.body.availableRooms.some((r: any) => r.id === room207.id)).toBe(true);

      // 3. Manager block on Room 208 locks BOTH individual & group availability
      const blk = await request(app)
        .post("/api/v1/calendar/blocks")
        .set("Cookie", managerCookie)
        .send({ roomId: room208.id, checkInDate: "2026-12-26", checkOutDate: "2026-12-27", reason: "owner_use" });
      expect(blk.status).toBe(201);

      const grpAfterBlk = await request(app)
        .get("/api/v1/group-bookings/availability?checkInDate=2026-12-26&checkOutDate=2026-12-27")
        .set("Cookie", managerCookie);
      expect(grpAfterBlk.body.rooms.find((r: any) => r.roomId === room208.id).available).toBe(false);

      // 4. Tentative group booking on Room 209 locks Room 209, and moving group dates onto booked Room 206 returns 409
      const grpCreate = await request(app)
        .post("/api/v1/group-bookings")
        .set("Cookie", managerCookie)
        .send({
          saveMode: "tentative",
          leadGuest: { fullName: "Group Dec 26", mobile: "9876501209" },
          billToType: "lead_guest",
          purpose: "tour",
          source: "phone",
          checkInAt: "2026-12-26T12:00:00+05:30",
          checkOutAt: "2026-12-27T09:30:00+05:30",
          rooms: [{ roomId: room209.id }]
        });
      expect(grpCreate.status).toBe(201);
      const grpId = grpCreate.body.group.id;

      const searchAfterGrp = await request(app)
        .post("/api/v1/reservations/search-availability")
        .set("Cookie", receptionCookie)
        .send({ checkInDate: "2026-12-26", checkOutDate: "2026-12-27" });
      expect(searchAfterGrp.body.availableRooms.some((r: any) => r.id === room209.id)).toBe(false);

      // Group booked on Room 206 for Dec 29 cannot move dates to already-booked Dec 26
      const freeGrp = await request(app)
        .post("/api/v1/group-bookings")
        .set("Cookie", managerCookie)
        .send({
          saveMode: "confirmed",
          leadGuest: { fullName: "Move Conflict Group", mobile: "9876501299" },
          billToType: "lead_guest",
          purpose: "tour",
          source: "phone",
          checkInAt: "2026-12-29T12:00:00+05:30",
          checkOutAt: "2026-12-30T09:30:00+05:30",
          rooms: [{ roomId: room206.id }]
        });
      expect(freeGrp.status).toBe(201);

      const badMove = await request(app)
        .patch(`/api/v1/group-bookings/${freeGrp.body.group.id}`)
        .set("Cookie", managerCookie)
        .send({
          checkInAt: "2026-12-26T12:00:00+05:30",
          checkOutAt: "2026-12-27T09:30:00+05:30"
        });
      expect(badMove.status).toBe(409);

      // Clean unused variable warning check
      expect(grpId).toBeTruthy();
    });

    it("preserves distinct guest names when multiple individual bookings share a placeholder mobile and isolates rename edits", async () => {
      const rooms = db.getRooms();
      const rmA = rooms.find(r => r.room_number === "101") || rooms[0];
      const rmB = rooms.find(r => r.room_number === "102") || rooms[1];
      const rmC = rooms.find(r => r.room_number === "103") || rooms[2];

      const r1 = await request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionCookie)
        .send({
          guestName: "KAUSHIK HALDER",
          guestMobile: "RECEPTION",
          roomId: rmA.id,
          checkInDate: "2027-02-01",
          checkOutDate: "2027-02-02"
        });
      expect(r1.status).toBe(201);

      const r2 = await request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionCookie)
        .send({
          guestName: "SAIKAT MUKHERJEE",
          guestMobile: "RECEPTION",
          roomId: rmB.id,
          checkInDate: "2027-02-01",
          checkOutDate: "2027-02-02"
        });
      expect(r2.status).toBe(201);
      expect(r2.body.reservation.guest_id).not.toBe(r1.body.reservation.guest_id);

      // Repeat booking with exact same (mobile, name) reuses guest, then renaming one copy isolates it
      const r3 = await request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionCookie)
        .send({
          guestName: "KAUSHIK HALDER",
          guestMobile: "RECEPTION",
          roomId: rmC.id,
          checkInDate: "2027-02-03",
          checkOutDate: "2027-02-04"
        });
      expect(r3.status).toBe(201);
      expect(r3.body.reservation.guest_id).toBe(r1.body.reservation.guest_id);

      const patchR3 = await request(app)
        .patch(`/api/v1/reservations/${r3.body.reservationId}`)
        .set("Cookie", receptionCookie)
        .send({ guestName: "BISWAJIT DAS" });
      expect(patchR3.status).toBe(200);
      expect(patchR3.body.reservation.guestName).toBe("BISWAJIT DAS");

      const listRes = await request(app)
        .get("/api/v1/reservations?status=all")
        .set("Cookie", receptionCookie);
      const firstAfter = listRes.body.reservations.find((x: any) => x.id === r1.body.reservationId);
      const secondAfter = listRes.body.reservations.find((x: any) => x.id === r2.body.reservationId);
      const thirdAfter = listRes.body.reservations.find((x: any) => x.id === r3.body.reservationId);

      expect(firstAfter?.guestName).toBe("KAUSHIK HALDER");
      expect(secondAfter?.guestName).toBe("SAIKAT MUKHERJEE");
      expect(thirdAfter?.guestName).toBe("BISWAJIT DAS");
    });
  });
});
