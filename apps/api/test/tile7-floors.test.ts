import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Tile 7: Floors & Room Assignment Tests", () => {
  let managerCookie: string[];
  let receptionCookie: string[];
  let housekeeperCookie: string[];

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
    it("blocks unauthenticated requests with 401", async () => {
      const res = await request(app).get("/api/v1/floors");
      expect(res.status).toBe(401);
    });

    it("blocks reception and housekeeping from adding or renaming floors (403)", async () => {
      const r1 = await request(app)
        .post("/api/v1/floors")
        .set("Cookie", receptionCookie)
        .send({ floorNumber: 3, name: "Third Floor" });
      expect(r1.status).toBe(403);

      const r2 = await request(app)
        .patch("/api/v1/floors/1")
        .set("Cookie", housekeeperCookie)
        .send({ name: "Ground Floor" });
      expect(r2.status).toBe(403);
    });
  });

  describe("2. Default 2 Floors & 16 Rooms (101-107, 201-209)", () => {
    it("lists Floor 1 (7 rooms: 101-107) and Floor 2 (9 rooms: 201-209)", async () => {
      const res = await request(app)
        .get("/api/v1/floors")
        .set("Cookie", managerCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.floors.length).toBe(2);

      const f1 = res.body.floors.find((f: any) => f.floorNumber === 1);
      const f2 = res.body.floors.find((f: any) => f.floorNumber === 2);

      expect(f1.roomCount).toBe(7);
      expect(f1.rooms.map((r: any) => r.roomNumber)).toEqual(["101", "102", "103", "104", "105", "106", "107"]);

      expect(f2.roomCount).toBe(9);
      expect(f2.rooms.map((r: any) => r.roomNumber)).toEqual(["201", "202", "203", "204", "205", "206", "207", "208", "209"]);
    });
  });

  describe("3. Add, Rename Floors & Assign Rooms", () => {
    it("adds a new floor and rejects duplicate floor number", async () => {
      const res = await request(app)
        .post("/api/v1/floors")
        .set("Cookie", managerCookie)
        .send({
          floorNumber: 3,
          name: "Terrace Suites",
          description: "Sea-facing top floor"
        });

      expect(res.status).toBe(201);
      expect(res.body.floor.floor_number).toBe(3);
      expect(res.body.floor.name).toBe("Terrace Suites");

      const dupRes = await request(app)
        .post("/api/v1/floors")
        .set("Cookie", managerCookie)
        .send({ floorNumber: 3, name: "Duplicate" });
      expect(dupRes.status).toBe(409);
    });

    it("renames Floor 1 and writes audit log", async () => {
      const res = await request(app)
        .patch("/api/v1/floors/1")
        .set("Cookie", managerCookie)
        .send({ name: "Ground & Sea Breeze Floor" });

      expect(res.status).toBe(200);
      expect(res.body.floor.name).toBe("Ground & Sea Breeze Floor");

      const audits = db.getAuditLogs().filter(a => a.action === "floor:updated");
      expect(audits.length).toBeGreaterThanOrEqual(1);
    });

    it("assigns rooms to Floor 3 and moves them back to Floor 2", async () => {
      const room209 = db.findRoomByNumber("209")!;
      expect(room209).toBeDefined();

      const assignRes = await request(app)
        .post("/api/v1/floors/3/assign-rooms")
        .set("Cookie", managerCookie)
        .send({ roomIds: [room209.id] });

      expect(assignRes.status).toBe(200);
      expect(assignRes.body.updatedCount).toBe(1);
      expect(db.findRoomByNumber("209")?.floor).toBe(3);

      // Move back to Floor 2
      const restoreRes = await request(app)
        .post("/api/v1/floors/2/assign-rooms")
        .set("Cookie", managerCookie)
        .send({ roomIds: [room209.id] });

      expect(restoreRes.status).toBe(200);
      expect(db.findRoomByNumber("209")?.floor).toBe(2);

      const audits = db.getAuditLogs().filter(a => a.action === "floor:rooms_assigned");
      expect(audits.length).toBe(2);
    });
  });
});
