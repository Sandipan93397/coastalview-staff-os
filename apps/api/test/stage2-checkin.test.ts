import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Stage 2: Guest Check-in, ID Scan & Compliance Tests", () => {
  let receptionistCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    const loginRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    receptionistCookie = loginRes.headers["set-cookie"];
  });

  it("GET /api/v1/checkin/search-guest finds returning guests by mobile", async () => {
    const res = await request(app)
      .get("/api/v1/checkin/search-guest?q=9876543210")
      .set("Cookie", receptionistCookie);

    expect(res.status).toBe(200);
    expect(res.body.guests.length).toBeGreaterThan(0);
    expect(res.body.guests[0].fullName).toBe("Rahul Sen");
  });

  it("POST /api/v1/checkin/scan-id simulates document reading and masks ID numbers", async () => {
    const res = await request(app)
      .post("/api/v1/checkin/scan-id")
      .set("Cookie", receptionistCookie)
      .send({
        imageData: "data:image/jpeg;base64,mockImageScanPayload",
        roomNumber: "103"
      });

    expect(res.status).toBe(200);
    expect(res.body.parsed.name).toBeDefined();
    expect(res.body.parsed.idNumberMasked).toContain("•");
    expect(res.body.vaultPath).toContain("ID-Vault");
  });

  it("Atomic Multi-room Checkin: fails if any selected room is already occupied", async () => {
    const rm101 = db.findRoomByNumber("101"); // Occupied
    const rm103 = db.findRoomByNumber("103"); // Available

    const res = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [
          {
            roomId: rm103?.id,
            roomNumber: "103",
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 12,
            checkInDate: "2026-11-28",
            checkOutDate: "2026-11-29",
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [{ role: "Lead", name: "Kunal Ghosh", mobile: "9833445566", sex: "Male", nationality: "Indian" }]
          },
          {
            roomId: rm101?.id, // Should trigger rollback
            roomNumber: "101",
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 12,
            checkInDate: "2026-11-28",
            checkOutDate: "2026-11-29",
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [{ role: "Lead", name: "Second Guest", mobile: "9833445577", sex: "Male", nationality: "Indian" }]
          }
        ],
        advancePaidPaise: 200000,
        paymentMode: "UPI"
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("already occupied");

    // Verify room 103 stayed available due to rollback
    expect(db.findRoomByNumber("103")?.status).toBe("available");
  });

  it("Completing check-in marks rooms occupied, stores advance ledger, and creates Form C for foreigners", async () => {
    const rm103 = db.findRoomByNumber("103");
    const rm104 = db.findRoomByNumber("104");

    const res = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [
          {
            roomId: rm103?.id,
            roomNumber: "103",
            rentPerNightPaise: 250000,
            discount: 10, // 10% discount
            discountType: "%",
            gstInclusive: true,
            gstPercent: 12,
            checkInDate: "2026-11-28",
            checkOutDate: "2026-11-30", // 2 nights
            bedChargePaise: 0,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [
              {
                role: "Lead",
                name: "Johnathan Smith",
                mobile: "9811223344",
                sex: "Male",
                nationality: "Foreign",
                passportNumber: "US-PASS-99887766"
              }
            ]
          },
          {
            roomId: rm104?.id,
            roomNumber: "104",
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "%",
            gstInclusive: true,
            gstPercent: 12,
            checkInDate: "2026-11-28",
            checkOutDate: "2026-11-30",
            bedChargePaise: 50000,
            bedChargeMode: "fixed",
            otherChargePaise: 0,
            otherChargeMode: "fixed",
            guests: [
              {
                role: "Lead",
                name: "Ananya Roy",
                mobile: "9877001122",
                sex: "Female",
                nationality: "Indian"
              }
            ]
          }
        ],
        advancePaidPaise: 300000,
        paymentMode: "Card"
      });

    expect(res.status).toBe(201);
    expect(res.body.groupBookingId).toBeDefined();
    expect(res.body.stayIds.length).toBe(2);

    // Verify both rooms are now occupied
    expect(db.findRoomByNumber("103")?.status).toBe("occupied");
    expect(db.findRoomByNumber("104")?.status).toBe("occupied");

    // Verify foreign guest triggered Form C compliance task
    const complianceTasks = db.getComplianceTasks();
    const formCTask = complianceTasks.find(t => t.guest_name === "Johnathan Smith" && t.type === "form_c");
    expect(formCTask).toBeDefined();
  });
});
