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

    expect(res.status).toBe(409);
    expect(res.body.error).toContain("is not available for check-in");

    // Verify room 103 stayed available due to rollback
    expect(db.findRoomByNumber("103")?.status).toBe("available");
  });

  it("Check-in Guard: Fails with 409 if a room is dirty, maintenance or blocked", async () => {
    const dirtyRoom = db.getRooms().find(r => r.status === "dirty") || db.findRoomByNumber("105")!;
    expect(dirtyRoom).toBeDefined();

    const res = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [
          {
            roomId: dirtyRoom.id,
            roomNumber: dirtyRoom.room_number,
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
            guests: [{ role: "Lead", name: "Dirty Room Guest", mobile: "9811002233", sex: "Male", nationality: "Indian" }]
          }
        ],
        advancePaidPaise: 100000,
        paymentMode: "Cash"
      });

    expect(res.status).toBe(409);
    expect(res.body.error).toContain("is not available for check-in");
  });

  it("Concurrency exclusion: Two receptionists picking the same room at the same moment -> exactly 1 succeeds and 1 receives 409", async () => {
    const targetRoom = db.findRoomByNumber("106")!;
    expect(targetRoom.status).toBe("available");

    const req1 = request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [{
          roomId: targetRoom.id,
          roomNumber: targetRoom.room_number,
          rentPerNightPaise: 250000,
          discount: 0,
          discountType: "%",
          gstInclusive: true,
          gstPercent: 12,
          checkInDate: "2026-12-05",
          checkOutDate: "2026-12-06",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ role: "Lead", name: "Guest A", mobile: "9811221122", sex: "Male", nationality: "Indian" }]
        }],
        advancePaidPaise: 100000,
        paymentMode: "Cash"
      });

    const req2 = request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [{
          roomId: targetRoom.id,
          roomNumber: targetRoom.room_number,
          rentPerNightPaise: 250000,
          discount: 0,
          discountType: "%",
          gstInclusive: true,
          gstPercent: 12,
          checkInDate: "2026-12-05",
          checkOutDate: "2026-12-06",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{ role: "Lead", name: "Guest B", mobile: "9811223344", sex: "Female", nationality: "Indian" }]
        }],
        advancePaidPaise: 100000,
        paymentMode: "UPI"
      });

    const [res1, res2] = await Promise.all([req1, req2]);
    const statuses = [res1.status, res2.status];

    expect(statuses).toContain(201);
    expect(statuses).toContain(409);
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

  it("Duplicate room rejection: Submitting the same room twice in allocations is rejected with 409", async () => {
    const rm107 = db.findRoomByNumber("107")!;
    expect(rm107.status).toBe("available");

    const res = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [
          {
            roomId: rm107.id,
            roomNumber: "107",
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
            guests: [{ role: "Lead", name: "Guest One", mobile: "9811002201", sex: "Male", nationality: "Indian" }]
          },
          {
            roomId: rm107.id, // Duplicate room!
            roomNumber: "107",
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
            guests: [{ role: "Adult", name: "Guest Two", mobile: "9811002202", sex: "Female", nationality: "Indian" }]
          }
        ],
        advancePaidPaise: 0,
        paymentMode: "Cash"
      });

    expect(res.status).toBe(409);
    expect(res.body.error).toContain("Duplicate room");
    // Verify room 107 stayed available
    expect(db.findRoomByNumber("107")?.status).toBe("available");
  });

  it("ID scan auto-crops, preserves original and cropped files in vault, and flags low confidence fields", async () => {
    const res = await request(app)
      .post("/api/v1/checkin/scan-id")
      .set("Cookie", receptionistCookie)
      .send({
        imageData: "data:image/jpeg;base64,mockRawCaptureData",
        croppedImageData: "data:image/jpeg;base64,mockCroppedCardData",
        roomNumber: "107",
        mockScenario: "low_confidence"
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.parsed.name).toBe("Siddharth Rao");
    expect(res.body.parsed.dob).toBe("08/12/1988");
    expect(res.body.parsed.confidence.dob).toBeLessThan(0.8);
    expect(res.body.parsed.lowConfidenceFields).toContain("dob");
    expect(res.body.vaultOriginalPath).toContain("raw.jpg");
    expect(res.body.vaultCroppedPath).toContain("cropped.jpg");
  });

  it("Minor Rules: Lead guest under 18 is strictly rejected", async () => {
    const rm107 = db.findRoomByNumber("107")!;
    expect(rm107.status).toBe("available");

    const res = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [{
          roomId: rm107.id,
          roomNumber: "107",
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
          guests: [{
            role: "Lead",
            name: "Minor Lead",
            mobile: "9822334455",
            dob: "15/10/2009", // Age 17
            sex: "Male",
            nationality: "Indian"
          }]
        }],
        advancePaidPaise: 0,
        paymentMode: "Cash"
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("A minor can never be the lead guest");
  });

  it("Minor Rules: Room with minor requires at least one adult with scanned ID", async () => {
    const rm107 = db.findRoomByNumber("107")!;
    expect(rm107.status).toBe("available");

    const res = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [{
          roomId: rm107.id,
          roomNumber: "107",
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
          guests: [
            {
              role: "Lead",
              name: "Adult No ID",
              mobile: "9822334466",
              dob: "15/10/1985", // Adult
              sex: "Male",
              nationality: "Indian"
              // No ID provided
            },
            {
              role: "Child",
              name: "Minor Child",
              mobile: "9822334466",
              dob: "10/05/2012", // Minor
              sex: "Female",
              nationality: "Indian"
            }
          ]
        }],
        advancePaidPaise: 0,
        paymentMode: "Cash"
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("must have at least one adult with a scanned ID");
  });

  it("Minor Rules: Child under 12 needs no ID photo but needs DOB and linked adult", async () => {
    const rm107 = db.findRoomByNumber("107")!;
    expect(rm107.status).toBe("available");

    const res = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [{
          roomId: rm107.id,
          roomNumber: "107",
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
          guests: [
            {
              role: "Lead",
              name: "Pooja Verma",
              mobile: "9822334477",
              dob: "15/10/1985",
              sex: "Female",
              nationality: "Indian",
              idNumber: "VOTER-WB-112233",
              idPhotoUrl: "data:image/jpeg;base64,mockAdultPhoto"
            },
            {
              role: "Child",
              name: "Baby Verma",
              mobile: "9822334477",
              dob: "10/05/2018", // Age 8 (< 12)
              sex: "Female",
              nationality: "Indian",
              linkedAdultGuestName: "Pooja Verma"
              // No ID photo required
            }
          ]
        }],
        advancePaidPaise: 0,
        paymentMode: "Cash",
        saveMode: "save_later"
      });

    expect(res.status).toBe(201);
    expect(db.findRoomByNumber("107")?.status).toBe("occupied");
  });

  it("Save Check-in vs Check-in & Bill Now: Save Check-in takes no payment; Bill Now records advance", async () => {
    const rm201 = db.findRoomByNumber("201")!;
    expect(rm201.status).toBe("available");

    // 1. Save Check-in (advance = 0)
    const saveRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [{
          roomId: rm201.id,
          roomNumber: "201",
          rentPerNightPaise: 300000,
          discount: 0,
          discountType: "%",
          gstInclusive: true,
          gstPercent: 12,
          checkInDate: "2026-12-10",
          checkOutDate: "2026-12-11",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{
            role: "Lead",
            name: "Save Later Guest",
            mobile: "9833001122",
            sex: "Male",
            nationality: "Indian"
          }]
        }],
        advancePaidPaise: 0,
        paymentMode: "Cash",
        saveMode: "save_later"
      });

    expect(saveRes.status).toBe(201);
    expect(saveRes.body.advancePaidPaise).toBe(0);
    expect(db.findRoomByNumber("201")?.status).toBe("occupied");

    // 2. Check-in & Bill Now (advance = 300000)
    const rm202 = db.findRoomByNumber("202")!;
    const billNowRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", receptionistCookie)
      .send({
        allocations: [{
          roomId: rm202.id,
          roomNumber: "202",
          rentPerNightPaise: 300000,
          discount: 0,
          discountType: "%",
          gstInclusive: true,
          gstPercent: 12,
          checkInDate: "2026-12-10",
          checkOutDate: "2026-12-11",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [{
            role: "Lead",
            name: "Bill Now Guest",
            mobile: "9833001133",
            sex: "Male",
            nationality: "Indian"
          }]
        }],
        advancePaidPaise: 300000,
        paymentMode: "UPI",
        saveMode: "bill_now"
      });

    expect(billNowRes.status).toBe(201);
    expect(billNowRes.body.advancePaidPaise).toBe(300000);
    expect(billNowRes.body.balanceDuePaise).toBe(0);
  });

  it("Check-out Folio shows Lead Guest as customer and lists others under occupants", async () => {
    const res = await request(app)
      .get("/api/v1/checkout/folio/107")
      .set("Cookie", receptionistCookie);

    expect(res.status).toBe(200);
    expect(res.body.guestName).toBe("Pooja Verma");
    expect(res.body.occupants).toBeDefined();
    expect(res.body.occupants.length).toBe(2);
    // Occupants should not reveal private encrypted ID numbers
    expect(res.body.occupants[0].name).toBe("Pooja Verma");
    expect(res.body.occupants[1].name).toBe("Baby Verma");
    expect(res.body.occupants[1].isUnder18).toBe(true);
  });

  it("Check-out settlement rejects Under-18 guest as Bill-to customer", async () => {
    const stay107 = db.findActiveStayByRoomNumber("107");
    expect(stay107).toBeDefined();

    const res = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", receptionistCookie)
      .send({
        stayId: stay107!.id,
        paymentMode: "cash",
        customerName: "Baby Verma" // Minor occupant!
      });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain("Under-18 guests are never the bill customer");
  });
});
