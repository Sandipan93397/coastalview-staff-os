import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Tile 6: Rooms & Room Types Management Tests", () => {
  let managerCookie: string[];
  let receptionCookie: string[];
  let housekeeperCookie: string[];
  let createdTypeId = "";
  let createdRoomId = "";

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];

    const hRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "housekeeping@coastalview.local", password: "Staff@123456" });
    expect(hRes.status).toBe(200);
    housekeeperCookie = hRes.headers["set-cookie"];
  });

  describe("1. RBAC Guards", () => {
    it("blocks unauthenticated access with 401", async () => {
      const res = await request(app).get("/api/v1/rooms/types");
      expect(res.status).toBe(401);
    });

    it("blocks reception and housekeeping from creating room types or rooms (403)", async () => {
      const r1 = await request(app)
        .post("/api/v1/rooms/types")
        .set("Cookie", receptionCookie)
        .send({ name: "Suite", baseRatePaise: 450000 });
      expect(r1.status).toBe(403);

      const r2 = await request(app)
        .post("/api/v1/rooms")
        .set("Cookie", housekeeperCookie)
        .send({ roomNumber: "301", floor: 3, roomTypeId: "rt_1" });
      expect(r2.status).toBe(403);
    });
  });

  describe("2. Room Types CRUD (Rates in Paise, Amenities, Photos)", () => {
    it("lists seeded room types with room counts", async () => {
      const res = await request(app)
        .get("/api/v1/rooms/types")
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.roomTypes.length).toBeGreaterThanOrEqual(2);
    });

    it("creates a new room type with integer paise, amenities, and photos", async () => {
      const res = await request(app)
        .post("/api/v1/rooms/types")
        .set("Cookie", managerCookie)
        .send({
          name: "Ocean Suite",
          baseRatePaise: 450000,
          extraBedRatePaise: 80000,
          baseOccupancy: 2,
          maxOccupancy: 4,
          description: "Corner suite with panoramic sea view",
          amenities: ["AC", "Ocean Balcony", "Mini Fridge", "Wi-Fi"],
          photos: ["https://example.com/ocean-suite-1.jpg"]
        });

      expect(res.status).toBe(201);
      expect(res.body.roomType.name).toBe("Ocean Suite");
      expect(res.body.roomType.base_rate_paise).toBe(450000);
      expect(res.body.roomType.amenities).toContain("Ocean Balcony");
      createdTypeId = res.body.roomType.id;
    });

    it("updates room type rate and amenities and writes audit log", async () => {
      const res = await request(app)
        .patch(`/api/v1/rooms/types/${createdTypeId}`)
        .set("Cookie", managerCookie)
        .send({
          baseRatePaise: 480000,
          amenities: ["AC", "Ocean Balcony", "Bathtub", "Wi-Fi"]
        });

      expect(res.status).toBe(200);
      expect(res.body.roomType.base_rate_paise).toBe(480000);
      expect(res.body.roomType.amenities).toContain("Bathtub");

      const audits = db.getAuditLogs().filter(a => a.action === "room_type:updated");
      expect(audits.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("3. Individual Rooms: Add, Rename, Block, Deactivate", () => {
    it("adds a new room and rejects duplicate room number", async () => {
      const res = await request(app)
        .post("/api/v1/rooms")
        .set("Cookie", managerCookie)
        .send({
          roomNumber: "210",
          floor: 2,
          roomTypeId: createdTypeId,
          customRatePaise: 500000,
          amenities: ["Balcony"],
          photos: ["https://example.com/room-210.jpg"]
        });

      expect(res.status).toBe(201);
      expect(res.body.room.room_number).toBe("210");
      expect(res.body.room.custom_rate_paise).toBe(500000);
      createdRoomId = res.body.room.id;

      const dupRes = await request(app)
        .post("/api/v1/rooms")
        .set("Cookie", managerCookie)
        .send({
          roomNumber: "210",
          floor: 2,
          roomTypeId: createdTypeId
        });
      expect(dupRes.status).toBe(409);
    });

    it("renames room and updates amenities", async () => {
      const res = await request(app)
        .patch(`/api/v1/rooms/${createdRoomId}`)
        .set("Cookie", managerCookie)
        .send({
          roomNumber: "210-VIP",
          amenities: ["Balcony", "Espresso Machine"]
        });

      expect(res.status).toBe(200);
      expect(res.body.room.room_number).toBe("210-VIP");
      expect(res.body.room.amenities).toContain("Espresso Machine");
    });

    it("blocks room for maintenance with reason and then unblocks it", async () => {
      const blockRes = await request(app)
        .post(`/api/v1/rooms/${createdRoomId}/block`)
        .set("Cookie", receptionCookie)
        .send({ reason: "AC compressor servicing" });

      expect(blockRes.status).toBe(200);
      expect(blockRes.body.room.status).toBe("maintenance");
      expect(blockRes.body.room.block_reason).toBe("AC compressor servicing");

      const unblockRes = await request(app)
        .post(`/api/v1/rooms/${createdRoomId}/unblock`)
        .set("Cookie", receptionCookie)
        .send({ targetStatus: "available" });

      expect(unblockRes.status).toBe(200);
      expect(unblockRes.body.room.status).toBe("available");
      expect(unblockRes.body.room.block_reason).toBeNull();
    });

    it("deactivates and reactivates a room with audit logs", async () => {
      const deactRes = await request(app)
        .post(`/api/v1/rooms/${createdRoomId}/deactivate`)
        .set("Cookie", managerCookie)
        .send({ isActive: false, reason: "Seasonal renovation" });

      expect(deactRes.status).toBe(200);
      expect(deactRes.body.room.is_active).toBe(false);

      const reactRes = await request(app)
        .post(`/api/v1/rooms/${createdRoomId}/deactivate`)
        .set("Cookie", managerCookie)
        .send({ isActive: true, reason: "Renovation complete" });

      expect(reactRes.status).toBe(200);
      expect(reactRes.body.room.is_active).toBe(true);

      const audits = db.getAuditLogs().filter(a => a.action === "room:deactivated" || a.action === "room:reactivated");
      expect(audits.length).toBe(2);
    });

    it("prevents blocking or deactivating an occupied room", async () => {
      const occupiedRoom = db.getRooms().find(r => r.status === "occupied");
      if (occupiedRoom) {
        const blockRes = await request(app)
          .post(`/api/v1/rooms/${occupiedRoom.id}/block`)
          .set("Cookie", managerCookie)
          .send({ reason: "Plumbing" });
        expect(blockRes.status).toBe(400);

        const deactRes = await request(app)
          .post(`/api/v1/rooms/${occupiedRoom.id}/deactivate`)
          .set("Cookie", managerCookie)
          .send({ isActive: false });
        expect(deactRes.status).toBe(400);
      }
    });
  });
});
