import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Reservation Status Synchronization Across Check-In & Check-Out", () => {
  let receptionCookie: string[];
  let managerCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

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
  });

  it("1. Direct Reservation -> Check-In (same room & dates) updates status to checked_in, then Check-Out updates to checked_out", async () => {
    const cleanRoom = db.getRooms().find(
      r => r.status === "available" && !db.findActiveStayByRoomNumber(r.room_number)
    )!;
    expect(cleanRoom).toBeDefined();

    // Create reservation for 2027-03-10 to 2027-03-12
    const createRes = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionCookie)
      .send({
        guestName: "Arijit Bose",
        guestMobile: "9830011220",
        roomId: cleanRoom.id,
        checkInDate: "2027-03-10",
        checkOutDate: "2027-03-12"
      });
    expect(createRes.status).toBe(201);
    const reservationId = createRes.body.reservationId;
    expect(db.findReservationById(reservationId)?.status).toBe("confirmed");

    // Check-in with explicit reservationId & identical room/dates (must NOT 409)
    const ciRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        reservationId,
        stayType: "overnight",
        paymentMode: "Cash",
        advancePaidPaise: 0,
        allocations: [
          {
            roomId: cleanRoom.id,
            roomNumber: cleanRoom.room_number,
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 5,
            checkInDate: "2027-03-10",
            checkOutDate: "2027-03-12",
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [{ role: "Lead", name: "Arijit Bose", mobile: "9830011220" }]
          }
        ]
      });
    expect(ciRes.status).toBe(201);
    expect(db.findReservationById(reservationId)?.status).toBe("checked_in");
    expect(db.findReservationRoomByReservationId(reservationId)?.status).toBe("checked_in");

    // Settle folio / check-out
    const stayId = ciRes.body.stayIds[0];
    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({
        stayId,
        paymentMode: "cash",
        customerName: "Arijit Bose"
      });
    expect(settleRes.status).toBe(201);
    expect(db.findReservationById(reservationId)?.status).toBe("checked_out");
    expect(db.findReservationRoomByReservationId(reservationId)?.status).toBe("checked_out");
  });

  it("2. Same-guest Check-In on reserved room without reservationId auto-links and updates reservation status through check-out", async () => {
    const cleanRoom = db.getRooms().find(
      r => r.status === "available" && !db.findActiveStayByRoomNumber(r.room_number)
    )!;
    expect(cleanRoom).toBeDefined();

    const createRes = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionCookie)
      .send({
        guestName: "Sohini Dutta",
        guestMobile: "9830044556",
        roomId: cleanRoom.id,
        checkInDate: "2027-04-05",
        checkOutDate: "2027-04-07"
      });
    expect(createRes.status).toBe(201);
    const reservationId = createRes.body.reservationId;

    // Desk performs check-in for same guest & room without reservationId passed
    const ciRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionCookie)
      .send({
        stayType: "overnight",
        paymentMode: "Cash",
        allocations: [
          {
            roomId: cleanRoom.id,
            roomNumber: cleanRoom.room_number,
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 5,
            checkInDate: "2027-04-05",
            checkOutDate: "2027-04-07",
            guests: [{ role: "Lead", name: "Sohini Dutta", mobile: "9830044556" }]
          }
        ]
      });
    expect(ciRes.status).toBe(201);
    expect(db.findReservationById(reservationId)?.status).toBe("checked_in");

    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionCookie)
      .send({ stayId: ciRes.body.stayIds[0], paymentMode: "upi" });
    expect(settleRes.status).toBe(201);
    expect(db.findReservationById(reservationId)?.status).toBe("checked_out");
  });

  it("3. Group Reservation transitions linked reservation confirmed -> checked_in -> checked_out", async () => {
    const cleanRoom = db.getRooms().find(
      r => r.status === "available" && !db.findActiveStayByRoomNumber(r.room_number)
    )!;
    expect(cleanRoom).toBeDefined();

    const createGrp = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", managerCookie)
      .send({
        saveMode: "confirmed",
        groupName: "Status Lifecycle Group",
        purpose: "family",
        source: "walk_in",
        billToType: "lead_guest",
        leadGuest: { fullName: "Pratik Roy", mobile: "9830066778" },
        checkInAt: "2027-05-10T12:00:00+05:30",
        checkOutAt: "2027-05-12T09:30:00+05:30",
        rooms: [{ roomId: cleanRoom.id, roomNumber: cleanRoom.room_number, appliedRatePaise: 250000 }]
      });
    expect(createGrp.status).toBe(201);
    const groupId = createGrp.body.group.id;
    const resId = createGrp.body.group.reservation_id;
    expect(resId).toBeTruthy();
    expect(db.findReservationById(resId)?.status).toBe("confirmed");

    const ciGrp = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/check-in`)
      .set("Cookie", managerCookie)
      .send({ skipIdReason: "ID verified" });
    expect(ciGrp.status).toBe(200);
    expect(db.findReservationById(resId)?.status).toBe("checked_in");

    const coGrp = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/check-out`)
      .set("Cookie", managerCookie)
      .send({ paymentMode: "Cash" });
    expect(coGrp.status).toBe(201);
    expect(db.findReservationById(resId)?.status).toBe("checked_out");
  });
});
