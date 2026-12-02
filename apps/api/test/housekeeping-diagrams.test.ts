import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Housekeeping Diagram API, DND, Lost & Found, Linen & Privacy", () => {
  let hkCookie: string[];
  let waiterCookie: string[];

  beforeEach(async () => {
    db.reset();
    await seedDatabase(db);
    const hk = db.findUserByEmail("housekeeping@coastalview.local");
    if (hk) db.updateUser(hk.id, { totp_enabled: false });
    const w = db.findUserByEmail("waiter@coastalview.local");
    if (w) db.updateUser(w.id, { totp_enabled: false });

    hkCookie = (await request(app).post("/api/v1/auth/login").send({ email: "housekeeping@coastalview.local", password: "Staff@123456" })).headers["set-cookie"];
    waiterCookie = (await request(app).post("/api/v1/auth/login").send({ email: "waiter@coastalview.local", password: "Staff@123456" })).headers["set-cookie"];
  });

  it("returns floor-map with diagram stages and ZERO guest names", async () => {
    const res = await request(app).get("/api/v1/housekeeping/floor-map").set("Cookie", hkCookie);
    expect(res.status).toBe(200);
    expect(res.body.rooms.length).toBeGreaterThanOrEqual(16);
    expect(JSON.stringify(res.body)).not.toContain("Rahul Sen");
    expect((await request(app).get("/api/v1/housekeeping/floor-map").set("Cookie", waiterCookie)).status).toBe(403);
  });

  it("toggles DND, logs Lost & Found, and sends Linen restock request", async () => {
    const dnd = await request(app).post("/api/v1/housekeeping/dnd").set("Cookie", hkCookie).send({ roomNumber: "101" });
    expect(dnd.status).toBe(200);
    expect(dnd.body.dndActive).toBe(true);

    const lf = await request(app).post("/api/v1/housekeeping/lost-found").set("Cookie", hkCookie).send({
      roomNumber: "105",
      itemDescription: "Silver Watch",
      locationFound: "Bathroom counter"
    });
    expect(lf.status).toBe(201);

    const lin = await request(app).post("/api/v1/housekeeping/linen-request").set("Cookie", hkCookie).send({
      floor: 1,
      items: ["Bath Towels", "Bedsheets (King)"]
    });
    expect(lin.status).toBe(201);
  });
});
