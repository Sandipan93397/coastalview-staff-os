import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Stage 1: Rooms, Rates & Concurrency Tests", () => {
  let receptionistCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    receptionistCookie = loginRes.headers["set-cookie"];
  });

  it("GET /api/v1/rooms returns all 16 rooms across 2 floors with statuses", async () => {
    const res = await request(app)
      .get("/api/v1/rooms")
      .set("Cookie", receptionistCookie);

    expect(res.status).toBe(200);
    expect(res.body.rooms.length).toBe(16);

    const floor1 = res.body.rooms.filter((r: any) => r.floor === 1);
    const floor2 = res.body.rooms.filter((r: any) => r.floor === 2);
    // Floor 1: 101 to 107 (7 rooms); Floor 2: 201 to 209 (9 rooms) = 16 rooms
    expect(floor1.length).toBe(7);
    expect(floor2.length).toBe(9);

    // Verify occupied room 101 has currentStay guest info
    const rm101 = res.body.rooms.find((r: any) => r.roomNumber === "101");
    expect(rm101.status).toBe("occupied");
    expect(rm101.currentStay).toBeDefined();
    expect(rm101.currentStay.guestName).toBe("Rahul Sen");
  });

  it("POST /api/v1/reservations/quote calculates correct base price and 12% GST", async () => {
    const res = await request(app)
      .post("/api/v1/reservations/quote")
      .send({
        checkInDate: "2026-12-01",
        checkOutDate: "2026-12-03", // 2 nights
        roomTypeId: "rt_deluxe",
        roomCount: 1
      });

    expect(res.status).toBe(200);
    expect(res.body.quote.nights).toBe(2);
    expect(res.body.quote.subtotalPaise).toBe(500000); // 2 * 250000 = ₹5,000.00
    expect(res.body.quote.gstPercent).toBe(5); // Dynamic 5% GST slab (tariff <= ₹7,500/night)
    expect(res.body.quote.gstPaise).toBe(25000); // 5% of 500000 = ₹250.00
    expect(res.body.quote.totalPaise).toBe(525000); // ₹5,250.00
  });

  it("Occupied room is LOCKED: manual status change to available/dirty fails", async () => {
    const rm101 = db.findRoomByNumber("101");
    expect(rm101?.status).toBe("occupied");

    const res = await request(app)
      .patch(`/api/v1/rooms/${rm101?.id}/status`)
      .set("Cookie", receptionistCookie)
      .send({ status: "available", reason: "Attempting manual unblock" });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("Occupied room is LOCKED");
  });

  it("Available room status can be toggled to dirty and maintenance", async () => {
    const rm103 = db.findRoomByNumber("103");
    expect(rm103?.status).toBe("available");

    // Set dirty
    const res1 = await request(app)
      .patch(`/api/v1/rooms/${rm103?.id}/status`)
      .set("Cookie", receptionistCookie)
      .send({ status: "dirty", reason: "Post-cleaning check required" });
    expect(res1.status).toBe(200);

    // Verify status updated in DB
    expect(db.findRoomByNumber("103")?.status).toBe("dirty");

    // Clean it back to available
    const res2 = await request(app)
      .patch(`/api/v1/rooms/${rm103?.id}/status`)
      .set("Cookie", receptionistCookie)
      .send({ status: "available", reason: "Room cleaned and inspected" });
    expect(res2.status).toBe(200);
    expect(db.findRoomByNumber("103")?.status).toBe("available");
  });

  it("Double booking prevention: overlapping stays for the same room are rejected", async () => {
    // Room 104 is free
    const rm104 = db.findRoomByNumber("104");

    // 1. First booking: 2026-12-10 to 2026-12-15
    const res1 = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionistCookie)
      .send({
        guestName: "Vikram Malhotra",
        mobile: "9988776655",
        roomId: rm104?.id,
        checkInDate: "2026-12-10",
        checkOutDate: "2026-12-15"
      });
    expect(res1.status).toBe(201);

    // 2. Overlapping booking: 2026-12-12 to 2026-12-18 (should fail)
    const res2 = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionistCookie)
      .send({
        guestName: "Arun Rao",
        mobile: "9911223344",
        roomId: rm104?.id,
        checkInDate: "2026-12-12",
        checkOutDate: "2026-12-18"
      });
    expect(res2.status).toBe(409);
    expect(res2.body.error).toContain("already booked or occupied");
  });

  it("Same-day turnover is allowed: checkout on Dec 15 allows new checkin on Dec 15", async () => {
    const rm104 = db.findRoomByNumber("104");

    const res = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", receptionistCookie)
      .send({
        guestName: "Sunita Roy",
        mobile: "9833445566",
        roomId: rm104?.id,
        checkInDate: "2026-12-15", // Begins exactly when previous booking ends
        checkOutDate: "2026-12-18"
      });
    expect(res.status).toBe(201);
  });

  it("Concurrency test: 20 simultaneous booking requests for the last room yield exactly ONE winner", async () => {
    const rm106 = db.findRoomByNumber("106");

    const requests = Array.from({ length: 20 }).map((_, i) =>
      request(app)
        .post("/api/v1/reservations")
        .set("Cookie", receptionistCookie)
        .send({
          guestName: `Concurrent Guest ${i}`,
          mobile: `90000000${String(i).padStart(2, "0")}`,
          roomId: rm106?.id,
          checkInDate: "2026-12-24",
          checkOutDate: "2026-12-26"
        })
    );

    const responses = await Promise.all(requests);
    const successes = responses.filter(r => r.status === 201);
    const failures = responses.filter(r => r.status === 409);

    expect(successes.length).toBe(1);
    expect(failures.length).toBe(19);
  });

  it("POST /api/v1/rooms/seed allows manager to seed/reset inventory to 16 rooms across 2 floors", async () => {
    // 1. Receptionist attempt should be rejected with 403
    const recRes = await request(app)
      .post("/api/v1/rooms/seed")
      .set("Cookie", receptionistCookie);
    expect(recRes.status).toBe(403);

    // 2. Manager login
    const managerUser = db.findUserByEmail("manager@coastalview.local");
    db.updateUser(managerUser!.id, { totp_enabled: false });
    const mgrLogin = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mgrLogin.status).toBe(200);
    const mgrCookie = mgrLogin.headers["set-cookie"];

    // 3. Manager seed
    const seedRes = await request(app)
      .post("/api/v1/rooms/seed")
      .set("Cookie", mgrCookie);
    expect(seedRes.status).toBe(200);
    expect(seedRes.body.count).toBe(16);

    // Verify 16 rooms returned from GET /api/v1/rooms
    const roomsRes = await request(app)
      .get("/api/v1/rooms")
      .set("Cookie", mgrCookie);
    expect(roomsRes.status).toBe(200);
    expect(roomsRes.body.rooms.length).toBe(16);

    const floor1 = roomsRes.body.rooms.filter((r: any) => r.floor === 1);
    const floor2 = roomsRes.body.rooms.filter((r: any) => r.floor === 2);
    expect(floor1.length).toBe(7);
    expect(floor2.length).toBe(9);
  });
});
