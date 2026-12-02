import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("/dev/verify-lab diagnostic trace", () => {
  let ownerCookie = "";

  beforeAll(async () => {
    await seedDatabase(undefined, { forceSeedUsers: true });
    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ identifier: "owner", password: "Owner@123456" });
    const setCookie = loginRes.headers["set-cookie"]?.[0] || "";
    ownerCookie = setCookie.split(";")[0];
  });

  it("traces room/name edge cases and prints lab diagnostics", async () => {
    const cases = [
      { label: "Baseline Lead Guest (101, Rahul Sen)", roomNumber: "101", guestName: "Rahul Sen" },
      { label: "Room prefix (Room 101, Rahul Sen)", roomNumber: "Room 101", guestName: "Rahul Sen" },
      { label: "Second guest (101, Ananya Sen)", roomNumber: "101", guestName: "Ananya Sen" },
      { label: "Hindi script (101, राहुल सेन)", roomNumber: "101", guestName: "राहुल सेन" },
      { label: "Bengali script (101, রাহুল সেন)", roomNumber: "101", guestName: "রাহুল সেন" },
      { label: "Single first name (101, Rahul)", roomNumber: "101", guestName: "Rahul" }
    ];

    const outputs: any[] = [];
    for (const c of cases) {
      const res = await request(app)
        .post("/api/v1/dev/verify-lab")
        .set("Cookie", ownerCookie)
        .send({ roomNumber: c.roomNumber, guestName: c.guestName });
      expect(res.status).toBe(200);
      outputs.push({ label: c.label, ...res.body });
    }
    console.log("VERIFY_LAB_OUTPUT:", JSON.stringify(outputs, null, 2));
  });
});
