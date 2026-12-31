import { beforeEach, describe, expect, it } from "vitest";
import crypto from "crypto";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  checkInGroup,
  createGroupBooking
} from "../src/modules/group-bookings/group-bookings.service.js";

function issueTestSessionCookie(roleName: "owner" | "manager" | "reception" | "waiter" | "cook" | "housekeeping") {
  const role = db.data.roles.find(r => r.name === roleName);
  const user = db.data.users.find(u => u.role_id === role?.id) || {
    id: `usr_test_${roleName}`,
    username: `test_${roleName}`,
    email: `${roleName}@coastal.test`,
    full_name: `Test ${roleName}`,
    role_id: role?.id || `role_${roleName}`,
    is_active: true,
    must_change_password: false,
    require_2fa_setup: false,
    created_at: new Date().toISOString()
  };
  if (!db.data.users.some(u => u.id === user.id)) {
    db.data.users.push(user as any);
  }
  const rawToken = crypto.randomBytes(24).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  db.data.userSessions.push({
    id: "ses_" + crypto.randomUUID(),
    user_id: user.id,
    token_hash: tokenHash,
    is_revoked: false,
    expires_at: new Date(Date.now() + 86400_000).toISOString(),
    absolute_expires_at: new Date(Date.now() + 86400_000).toISOString(),
    created_at: new Date().toISOString()
  } as any);
  return { cookie: `coastal_session=${rawToken}`, userId: user.id };
}

describe("Checked-In Guests List (Individual & Group) & Live In-House Editing", () => {
  beforeEach(async () => {
    db.reset();
    await seedDatabase(db);
  });

  it("1. Enforces RBAC on list and edit endpoints", async () => {
    const waiter = issueTestSessionCookie("waiter").cookie;
    const cook = issueTestSessionCookie("cook").cookie;
    const hk = issueTestSessionCookie("housekeeping").cookie;
    const reception = issueTestSessionCookie("reception").cookie;

    expect((await request(app).get("/api/v1/checkin/checked-in").set("Cookie", waiter)).status).toBe(403);
    expect((await request(app).get("/api/v1/checkin/checked-in").set("Cookie", cook)).status).toBe(403);
    expect((await request(app).get("/api/v1/checkin/checked-in").set("Cookie", hk)).status).toBe(403);
    expect((await request(app).patch("/api/v1/checkin/stays/sty_x").set("Cookie", waiter).send({})).status).toBe(403);

    const okRes = await request(app).get("/api/v1/checkin/checked-in").set("Cookie", reception);
    expect(okRes.status).toBe(200);
    expect(Array.isArray(okRes.body.individual)).toBe(true);
    expect(Array.isArray(okRes.body.groups)).toBe(true);
  });

  it("2. Cleanly separates synthetic Individual walk-in stays from real Group checked-in bookings", async () => {
    const manager = issueTestSessionCookie("manager");

    // Create two available rooms via walk-in checkin (which creates a synthetic GRP- wrapper)
    const availRooms = db.getRooms().filter(r => r.status === "available");
    expect(availRooms.length).toBeGreaterThanOrEqual(4);
    const rInd1 = availRooms[0];
    const rGrp1 = availRooms[1];
    const rGrp2 = availRooms[2];

    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);

    const indCheckinRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", manager.cookie)
      .send({
        allocations: [
          {
            roomId: rInd1.id,
            roomNumber: rInd1.room_number,
            rentPerNightPaise: 300000,
            discount: 0,
            discountType: "%",
            gstInclusive: false,
            gstPercent: 5,
            checkInDate: today,
            checkOutDate: tomorrow,
            bedChargePaise: 0,
            bedChargeMode: "one_time",
            otherChargePaise: 0,
            otherChargeMode: "one_time",
            guests: [
              {
                role: "Lead",
                name: "Saurav Ganguly",
                mobile: "9830011223",
                sex: "Male",
                nationality: "Indian",
                idType: "Driving License",
                idNumber: "WB-01-20190011"
              }
            ]
          }
        ],
        advancePaidPaise: 100000,
        paymentMode: "UPI"
      });
    expect(indCheckinRes.status).toBe(201);

    // Create a real Group Booking and check it in
    const grpDetail = createGroupBooking(
      {
        groupName: "Coastal Retreat Group",
        purpose: "family",
        source: "walk_in",
        status: "confirmed",
        checkInAt: `${today}T12:00:00+05:30`,
        checkOutAt: `${tomorrow}T09:30:00+05:30`,
        leadGuest: { fullName: "Pampa Bhattachariya", mobile: "9903388014", email: "pampa@example.com" },
        rooms: [
          { roomId: rGrp1.id, appliedRatePaise: 250000, adultsCount: 2, childrenCount: 0 },
          { roomId: rGrp2.id, appliedRatePaise: 250000, adultsCount: 2, childrenCount: 0 }
        ],
        guests: [
          {
            roomId: rGrp1.id,
            fullName: "Pampa Bhattachariya",
            mobile: "9903388014",
            isLead: true,
            guestCategory: "adult",
            idType: "Voter ID",
            idNumber: "VTR998877"
          }
        ]
      },
      manager.userId
    );
    checkInGroup(grpDetail.group.id, {}, manager.userId);

    const listRes = await request(app)
      .get("/api/v1/checkin/checked-in")
      .set("Cookie", manager.cookie);
    expect(listRes.status).toBe(200);

    const indNames = listRes.body.individual.map((x: any) => x.leadGuest?.fullName);
    expect(indNames).toContain("Saurav Ganguly");
    expect(indNames).not.toContain("Pampa Bhattachariya");

    expect(listRes.body.groups.length).toBe(1);
    expect(listRes.body.groups[0].groupName).toBe("Coastal Retreat Group");
    expect(listRes.body.groups[0].checkedInRoomsCount).toBe(2);

    // Search filter check
    const searchRes = await request(app)
      .get(`/api/v1/checkin/checked-in?q=${encodeURIComponent("Saurav")}`)
      .set("Cookie", manager.cookie);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.individual.some((i: any) => i.leadGuest?.fullName === "Saurav Ganguly")).toBe(true);
    expect(searchRes.body.groups.length).toBe(0);
  });

  it("3. Edits Individual checked-in guest data, occupants, GST option, extras, and enforces guards", async () => {
    const reception = issueTestSessionCookie("reception");
    const manager = issueTestSessionCookie("manager");

    const availRooms = db.getRooms().filter(r => r.status === "available");
    const rTest = availRooms[0];
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const dayAfter = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);
    const day3 = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10);

    const ciRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", reception.cookie)
      .send({
        allocations: [
          {
            roomId: rTest.id,
            roomNumber: rTest.room_number,
            rentPerNightPaise: 300000,
            discount: 0,
            discountType: "%",
            gstInclusive: false,
            gstPercent: 5,
            checkInDate: today,
            checkOutDate: tomorrow,
            bedChargePaise: 0,
            bedChargeMode: "one_time",
            otherChargePaise: 0,
            otherChargeMode: "one_time",
            guests: [
              {
                role: "Lead",
                name: "Rohan Das",
                mobile: "9811122233",
                dob: "1992-04-10",
                sex: "Male",
                nationality: "Indian",
                idType: "Driving License",
                idNumber: "DL-12345678"
              }
            ]
          }
        ],
        advancePaidPaise: 50000,
        paymentMode: "Cash"
      });
    expect(ciRes.status).toBe(201);
    const stayId = ciRes.body.stayIds[0];

    // Aadhaar policy block check
    const aadhaarErr = await request(app)
      .patch(`/api/v1/checkin/stays/${stayId}`)
      .set("Cookie", reception.cookie)
      .send({
        guests: [
          {
            role: "Lead",
            fullName: "Rohan Das",
            mobile: "9811122233",
            idType: "Aadhaar Card",
            idNumber: "123456789012"
          }
        ]
      });
    expect(aadhaarErr.status).toBe(400);
    expect(aadhaarErr.body.error).toContain("Aadhaar");

    // Minor lead guard check
    const minorErr = await request(app)
      .patch(`/api/v1/checkin/stays/${stayId}`)
      .set("Cookie", reception.cookie)
      .send({
        guests: [
          {
            role: "Lead",
            fullName: "Kid Guest",
            mobile: "9811122233",
            age: 14
          }
        ]
      });
    expect(minorErr.status).toBe(400);
    expect(minorErr.body.error).toContain("under 18");

    // Reception cannot override room tariff
    const tariffDenied = await request(app)
      .patch(`/api/v1/checkin/stays/${stayId}`)
      .set("Cookie", reception.cookie)
      .send({ rentPerNightPaise: 220000, priceReason: "Discount" });
    expect(tariffDenied.status).toBe(403);

    // Reception updates Lead details, adds accompanying guest, toggles Without GST, adds extra bed + remarks
    const patchOk = await request(app)
      .patch(`/api/v1/checkin/stays/${stayId}`)
      .set("Cookie", reception.cookie)
      .send({
        guests: [
          {
            role: "Lead",
            fullName: "Rohan Kumar Das",
            mobile: "9811122299",
            email: "rohan.das@example.com",
            dob: "1992-04-10",
            gender: "Male",
            nationality: "Indian",
            address: "Salt Lake, Kolkata",
            idType: "Passport",
            idNumber: "Z9988776"
          },
          {
            role: "Guest",
            fullName: "Priya Das",
            mobile: "9811122200",
            dob: "1995-08-20",
            gender: "Female",
            nationality: "Indian"
          }
        ],
        checkOutDate: dayAfter,
        gstRateMode: "0",
        bedChargePaise: 50000,
        bedChargeMode: "daily",
        remarks: "Need baby crib",
        editReason: "Guest requested correction & extra bed"
      });
    expect(patchOk.status).toBe(200);
    expect(patchOk.body.stay.leadGuest.fullName).toBe("Rohan Kumar Das");
    expect(patchOk.body.stay.leadGuest.mobile).toBe("9811122299");
    expect(patchOk.body.stay.leadGuest.email).toBe("rohan.das@example.com");
    expect(patchOk.body.stay.leadGuest.idNumberMasked).toBe("XXXX8776");
    expect(patchOk.body.stay.occupants.length).toBe(2);
    expect(patchOk.body.stay.isWithoutGst).toBe(true);
    expect(patchOk.body.stay.gstPercent).toBe(0);
    expect(patchOk.body.stay.nights).toBe(2);
    expect(patchOk.body.stay.bedChargePaise).toBe(50000);
    expect(patchOk.body.stay.remarks).toBe("Need baby crib");

    // Overlapping reservation should trigger 409 on extending checkout date
    const otherGuest = db.resolveOrCreateGuest({ fullName: "Next Guest", mobile: "9999900000" });
    db.createReservation(otherGuest.id, rTest.id, dayAfter, day3, 300000, manager.userId);
    const conflictRes = await request(app)
      .patch(`/api/v1/checkin/stays/${stayId}`)
      .set("Cookie", manager.cookie)
      .send({ checkOutDate: day3 });
    expect(conflictRes.status).toBe(409);

    // Manager can update room tariff with reason
    const mgrTariffOk = await request(app)
      .patch(`/api/v1/checkin/stays/${stayId}`)
      .set("Cookie", manager.cookie)
      .send({ rentPerNightPaise: 260000, priceReason: "Corporate negotiated rate" });
    expect(mgrTariffOk.status).toBe(200);
    expect(mgrTariffOk.body.stay.rentPerNightPaise).toBe(260000);
  });

  it("4. Editing checked-in guest forks shared GuestRecord instead of mutating older stays", async () => {
    const manager = issueTestSessionCookie("manager");

    // Create a historical checked-out stay referencing shared guest
    const oldGuest = db.resolveOrCreateGuest({ fullName: "Old Historical Name", mobile: "9000011111" });
    const oldRoom = db.getRooms()[4];
    const pastStayId = "sty_past_shared";
    db.data.stays.push({
      id: pastStayId,
      room_id: oldRoom.id,
      room_number: oldRoom.room_number,
      lead_guest_id: oldGuest.id,
      status: "checked_out",
      check_in_date: "2026-10-01",
      check_out_date: "2026-10-02",
      created_at: "2026-10-01T10:00:00.000Z"
    } as any);
    db.data.stayOccupants.push({
      id: "occ_past_shared",
      stay_id: pastStayId,
      guest_id: oldGuest.id,
      role: "Lead"
    });

    const curRoom = db.getRooms().find(r => r.status === "available")!;
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);

    const ciRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", manager.cookie)
      .send({
        allocations: [
          {
            roomId: curRoom.id,
            roomNumber: curRoom.room_number,
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "%",
            gstInclusive: false,
            gstPercent: 5,
            checkInDate: today,
            checkOutDate: tomorrow,
            bedChargePaise: 0,
            bedChargeMode: "one_time",
            otherChargePaise: 0,
            otherChargeMode: "one_time",
            guests: [
              { role: "Lead", name: "Old Historical Name", mobile: "9000011111", sex: "Male", nationality: "Indian" }
            ]
          }
        ],
        advancePaidPaise: 0,
        paymentMode: "Cash"
      });
    expect(ciRes.status).toBe(201);
    const activeStayId = ciRes.body.stayIds[0];

    const editRes = await request(app)
      .patch(`/api/v1/checkin/stays/${activeStayId}`)
      .set("Cookie", manager.cookie)
      .send({
        guests: [{ guestId: oldGuest.id, role: "Lead", fullName: "Updated Active Name", mobile: "9000022222" }]
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.stay.leadGuest.fullName).toBe("Updated Active Name");

    // Verify historical stay's guest record is intact!
    const preservedOld = db.findGuestById(oldGuest.id);
    expect(preservedOld?.full_name).toBe("Old Historical Name");
    expect(preservedOld?.mobile).toBe("9000011111");
  });

  it("5. Editing a checked-in Group Booking & rooming list syncs active stays, guests, and members", async () => {
    const manager = issueTestSessionCookie("manager");
    const availRooms = db.getRooms().filter(r => r.status === "available");
    const r1 = availRooms[0];
    const r2 = availRooms[1];

    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const dayAfter = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);

    const grp = createGroupBooking(
      {
        groupName: "Bhattachariya Group",
        purpose: "family",
        source: "phone",
        status: "confirmed",
        checkInAt: `${today}T12:00:00+05:30`,
        checkOutAt: `${tomorrow}T09:30:00+05:30`,
        leadGuest: { fullName: "Pampa Bhattachariya", mobile: "9903388014" },
        rooms: [
          { roomId: r1.id, appliedRatePaise: 250000, adultsCount: 2, childrenCount: 0 },
          { roomId: r2.id, appliedRatePaise: 250000, adultsCount: 2, childrenCount: 0 }
        ],
        guests: [
          {
            roomId: r1.id,
            fullName: "Pampa Bhattachariya",
            mobile: "9903388014",
            isLead: true,
            guestCategory: "adult",
            idType: "Driving License",
            idNumber: "DL-GRP-001"
          }
        ]
      },
      manager.userId
    );
    checkInGroup(grp.group.id, {}, manager.userId);

    // Update top-level group dates, Without GST, lead guest, and room note
    const roomLine1 = grp.rooms[0];
    const patchGrpRes = await request(app)
      .patch(`/api/v1/group-bookings/${grp.group.id}`)
      .set("Cookie", manager.cookie)
      .send({
        groupName: "Bhattachariya Family VIP",
        checkOutAt: `${dayAfter}T09:30:00+05:30`,
        gstRateMode: "0",
        gstOverridePercent: 0,
        leadGuest: {
          fullName: "Pampa S. Bhattachariya",
          mobile: "9903388014",
          email: "pampa.vip@example.com"
        },
        roomRates: [
          {
            roomLineId: roomLine1.id,
            appliedRatePaise: 270000,
            roomNote: "Extra pillows needed"
          }
        ]
      });
    expect(patchGrpRes.status).toBe(200);

    // Add a second guest directly to checked-in roomLine1
    const addGuestRes = await request(app)
      .post(`/api/v1/group-bookings/${grp.group.id}/guests`)
      .set("Cookie", manager.cookie)
      .send({
        full_name: "Arjun Bhattachariya",
        mobile: "9903388099",
        group_room_id: roomLine1.id,
        guest_category: "adult",
        age: 32,
        id_type: "Passport",
        idNumber: "PASS-4455"
      });
    expect(addGuestRes.status).toBe(200);

    // Verify synced via Checked-In Guests API and active stays
    const listRes = await request(app)
      .get("/api/v1/checkin/checked-in?type=group")
      .set("Cookie", manager.cookie);
    expect(listRes.status).toBe(200);
    const groupItem = listRes.body.groups[0];
    expect(groupItem.groupName).toBe("Bhattachariya Family VIP");
    expect(groupItem.isWithoutGst).toBe(true);
    expect(groupItem.leadGuest.fullName).toBe("Pampa S. Bhattachariya");
    expect(groupItem.guests.some((g: any) => g.fullName === "Arjun Bhattachariya")).toBe(true);

    const activeStayForR1 = db.data.stays.find(
      (s: any) => s.group_booking_id === grp.group.id && s.room_id === r1.id && s.status === "active"
    ) as any;
    expect(activeStayForR1.check_out_date).toBe(dayAfter);
    expect(activeStayForR1.nights).toBe(2);
    expect(activeStayForR1.gst_rate_mode).toBe("0");
    expect(activeStayForR1.remarks).toBe("Extra pillows needed");

    // Verify lead guest cannot be deleted
    const leadGg = groupItem.guests.find((g: any) => g.isLead);
    const delLeadRes = await request(app)
      .delete(`/api/v1/group-bookings/${grp.group.id}/guests/${leadGg.id}`)
      .set("Cookie", manager.cookie);
    expect(delLeadRes.status).toBe(400);
  });

  it("6. Today's Check-In filter shows active today check-ins + DB/Calendar expected arrivals and preserves legacy Aadhaar edits", async () => {
    const reception = issueTestSessionCookie("reception");
    const manager = issueTestSessionCookie("manager");

    const istToday = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const istYesterday = new Date(Date.now() + 5.5 * 3600_000 - 86400_000).toISOString().slice(0, 10);
    const istTomorrow = new Date(Date.now() + 5.5 * 3600_000 + 86400_000).toISOString().slice(0, 10);
    const istDay2 = new Date(Date.now() + 5.5 * 3600_000 + 2 * 86400_000).toISOString().slice(0, 10);

    const availRooms = db.getRooms().filter(r => r.status === "available");
    const rTodayWalkin = availRooms[0];
    const rYesterdayWalkin = availRooms[1];
    const rTodayRes = availRooms[2];
    const rTomorrowRes = availRooms[3];

    // Seed legacy Aadhaar guest checked in TODAY
    const todayCiRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", reception.cookie)
      .send({
        allocations: [
          {
            roomId: rTodayWalkin.id,
            roomNumber: rTodayWalkin.room_number,
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "%",
            gstInclusive: false,
            gstPercent: 5,
            checkInDate: istToday,
            checkOutDate: istTomorrow,
            bedChargePaise: 0,
            bedChargeMode: "one_time",
            otherChargePaise: 0,
            otherChargeMode: "one_time",
            guests: [
              {
                role: "Lead",
                name: "Rima Das",
                mobile: "8334084163",
                sex: "Female",
                nationality: "Indian",
                idType: "Voter ID",
                idNumber: "VTR111222"
              }
            ]
          }
        ],
        advancePaidPaise: 100000,
        paymentMode: "Cash"
      });
    expect(todayCiRes.status).toBe(201);
    const todayStayId = todayCiRes.body.stayIds[0];

    // Simulate legacy Aadhaar stored in DB from an earlier build
    const rimaGuest = db.findGuestByMobileAndName("8334084163", "Rima Das")!;
    rimaGuest.id_type = "Aadhaar";
    rimaGuest.id_number_masked = "••••••••8927";
    db.save();

    // Updating name/mobile/remarks while preserving legacy Aadhaar metadata succeeds cleanly
    const legacyPatchOk = await request(app)
      .patch(`/api/v1/checkin/stays/${todayStayId}`)
      .set("Cookie", reception.cookie)
      .send({
        guests: [
          {
            guestId: rimaGuest.id,
            role: "Lead",
            fullName: "Rima Das Updated",
            mobile: "8334084199",
            idType: "Aadhaar"
          }
        ],
        remarks: "Updated contact"
      });
    expect(legacyPatchOk.status).toBe(200);
    expect(legacyPatchOk.body.stay.leadGuest.fullName).toBe("Rima Das Updated");
    expect(legacyPatchOk.body.stay.leadGuest.idNumberMasked).toBe("••••••••8927");

    // Seed check-in from YESTERDAY (should NOT appear under type=today)
    const yestCiRes = await request(app)
      .post("/api/v1/checkin/complete")
      .set("Cookie", reception.cookie)
      .send({
        allocations: [
          {
            roomId: rYesterdayWalkin.id,
            roomNumber: rYesterdayWalkin.room_number,
            rentPerNightPaise: 250000,
            discount: 0,
            discountType: "%",
            gstInclusive: false,
            gstPercent: 5,
            checkInDate: istYesterday,
            checkOutDate: istTomorrow,
            bedChargePaise: 0,
            bedChargeMode: "one_time",
            otherChargePaise: 0,
            otherChargeMode: "one_time",
            guests: [{ role: "Lead", name: "Yesterday Guest", mobile: "9111122222", sex: "Male", nationality: "Indian" }]
          }
        ],
        advancePaidPaise: 0,
        paymentMode: "Cash"
      });
    expect(yestCiRes.status).toBe(201);

    // Seed Confirmed Reservation arriving TODAY (on Calendar/DB) + Reservation arriving TOMORROW
    const todayArrGuest = db.resolveOrCreateGuest({ fullName: "Calendar Arrival Today", mobile: "9888877777" });
    db.createReservation(todayArrGuest.id, rTodayRes.id, istToday, istTomorrow, 260000, manager.userId);

    const tomArrGuest = db.resolveOrCreateGuest({ fullName: "Future Arrival Tomorrow", mobile: "9777766666" });
    db.createReservation(tomArrGuest.id, rTomorrowRes.id, istTomorrow, istDay2, 260000, manager.userId);

    // Query type=today
    const todayListRes = await request(app)
      .get("/api/v1/checkin/checked-in?type=today")
      .set("Cookie", reception.cookie);
    expect(todayListRes.status).toBe(200);
    expect(todayListRes.body.summary.todayIstDate).toBe(istToday);

    const checkedInNamesToday = todayListRes.body.individual.map((i: any) => i.leadGuest?.fullName);
    expect(checkedInNamesToday).toContain("Rima Das Updated");
    expect(checkedInNamesToday).not.toContain("Yesterday Guest");

    const arrivalNamesToday = todayListRes.body.todayArrivals.map((a: any) => a.guestName);
    expect(arrivalNamesToday).toContain("Calendar Arrival Today");
    expect(arrivalNamesToday).not.toContain("Future Arrival Tomorrow");
  });
});
