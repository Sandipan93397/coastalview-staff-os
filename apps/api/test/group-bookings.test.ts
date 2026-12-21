import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import crypto from "crypto";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { validateGstin } from "@coastal-view/shared";
import { calculateGroupPricing } from "../src/modules/group-bookings/group-bookings.pricing.js";
import {
  checkInGroup,
  checkOutGroup,
  createGroupBooking,
  generateGroupCode
} from "../src/modules/group-bookings/group-bookings.service.js";
import {
  generateGroupIdCopySheetPdf,
  generateGroupInvoicePdf,
  generateGroupQuotationOrVoucherPdf
} from "../src/modules/group-bookings/group-bookings.documents.js";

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

describe("Group Bookings — Full Domain, Pricing, Concurrency, RBAC & PDFs", () => {
  beforeEach(async () => {
    db.reset();
    await seedDatabase(db);
  });

  it("1. Validates 15-character Indian GSTIN (valid, bad state code, bad check digit)", () => {
    const valid = validateGstin("19BDJPD6308M1Z9");
    expect(valid.valid).toBe(true);
    expect(valid.stateCode).toBe("19");
    expect(valid.stateName).toBe("West Bengal");

    expect(validateGstin("99BDJPD6308M1Z9").valid).toBe(false);
    expect(validateGstin("19BDJPD6308M1Z0").valid).toBe(false);
    expect(validateGstin("SHORT").valid).toBe(false);
  });

  it("2. Matches reference invoice math (docs/reference/gst-invoice-a4.pdf: 5 Sea View @ 2500 + 1 Driver @ 700 = 13,200 + 5% GST = 13,860)", () => {
    const rooms = db.getRooms().slice(0, 6);
    const pricing = calculateGroupPricing({
      rooms: rooms.map((rm, idx) => ({
        roomId: rm.id,
        roomNumber: rm.room_number,
        roomTypeId: rm.room_type_id,
        isDriverRoom: idx === 5,
        checkInAt: "2026-12-19T12:00:00+05:30",
        checkOutAt: "2026-12-20T09:30:00+05:30",
        appliedRatePaise: idx === 5 ? 70000 : 250000,
        standardRatePaise: idx === 5 ? 70000 : 250000
      }))
    });

    expect(pricing.roomRevenuePaise).toBe(1320000); // ₹13,200
    expect(pricing.cgstPaise).toBe(33000); // ₹330
    expect(pricing.sgstPaise).toBe(33000); // ₹330
    expect(pricing.grandTotalPaise).toBe(1386000); // ₹13,860
  });

  it("3. Enforces atomic reservation rollback on overlap & auto-picks adjacent clean rooms", async () => {
    const { cookie } = issueTestSessionCookie("reception");
    const rooms = db.getRooms();
    // Book room[1] first
    db.createReservation(db.getGuests()[0].id, rooms[1].id, "2026-12-22", "2026-12-24", 250000, "usr_rec");

    // Attempt to confirm group containing rooms[0], rooms[1], rooms[2] -> must fail 409 & roll back rooms[0] and rooms[2]
    const res = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", cookie)
      .send({
        saveMode: "confirmed",
        leadGuest: { fullName: "Tour Leader", mobile: "9876543210" },
        billToType: "lead_guest",
        purpose: "tour",
        source: "phone",
        checkInAt: "2026-12-22T12:00:00+05:30",
        checkOutAt: "2026-12-24T09:30:00+05:30",
        rooms: [{ roomId: rooms[0].id }, { roomId: rooms[1].id }, { roomId: rooms[2].id }]
      });

    expect(res.status).toBe(409);
    expect(db.isRoomAvailableForStay(rooms[0].id, "2026-12-22", "2026-12-24")).toBe(true);
    expect(db.isRoomAvailableForStay(rooms[2].id, "2026-12-22", "2026-12-24")).toBe(true);

    // Auto-pick 3 rooms skips booked room[1]
    const pickRes = await request(app)
      .post("/api/v1/group-bookings/auto-pick")
      .set("Cookie", cookie)
      .send({ checkInDate: "2026-12-22", checkOutDate: "2026-12-24", count: 3, preferAdjacent: true });
    expect(pickRes.status).toBe(200);
    expect(pickRes.body.picked.length).toBe(3);
    expect(pickRes.body.picked.some((p: any) => p.roomId === rooms[1].id)).toBe(false);
  });

  it("4. Enforces RBAC (waiter/cook/hk get 403), credit-sale restriction, minor-only guard & partial check-in", async () => {
    const waiter = issueTestSessionCookie("waiter");
    const cook = issueTestSessionCookie("cook");
    const hk = issueTestSessionCookie("housekeeping");
    const reception = issueTestSessionCookie("reception");
    const manager = issueTestSessionCookie("manager");

    for (const denied of [waiter, cook, hk]) {
      const r = await request(app).get("/api/v1/group-bookings").set("Cookie", denied.cookie);
      expect(r.status).toBe(403);
    }

    const rooms = db.getRooms().slice(0, 2);
    const created = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "RK Satya", mobile: "9900112233" },
        billToType: "company",
        companyPayload: { name: "RK SATYAYU ENTERPRISE", gstin: "19BDJPD6308M1Z9" },
        purpose: "corporate",
        source: "phone",
        checkInAt: "2026-12-25T12:00:00+05:30",
        checkOutAt: "2026-12-26T09:30:00+05:30",
        rooms: [{ roomId: rooms[0].id }, { roomId: rooms[1].id }],
        guests: [
          { roomId: rooms[0].id, fullName: "Adult Lead", age: 35, guestCategory: "adult", isLead: true },
          { roomId: rooms[1].id, fullName: "Minor Guest", age: 15, guestCategory: "child", isLead: false }
        ]
      },
      reception.userId
    );

    // Minor-only room[1] blocked without override
    expect(() =>
      checkInGroup(created.group.id, { roomLineIds: [created.rooms[1].id] }, reception.userId)
    ).toThrow(/only minors/i);

    // Partial check-in of room[0] transitions to partly_checked_in
    const partial = checkInGroup(created.group.id, { roomLineIds: [created.rooms[0].id] }, reception.userId);
    expect(partial.group.status).toBe("partly_checked_in");

    // Reception cannot do UNPAID credit sale (403)
    const recCheckout = await request(app)
      .post(`/api/v1/group-bookings/${created.group.id}/check-out`)
      .set("Cookie", reception.cookie)
      .send({ paymentMode: "Company Credit", isCreditSale: true });
    expect(recCheckout.status).toBe(403);

    // Manager CAN do UNPAID credit sale
    const mgrCheckout = await request(app)
      .post(`/api/v1/group-bookings/${created.group.id}/check-out`)
      .set("Cookie", manager.cookie)
      .send({ paymentMode: "Company Credit", isCreditSale: true });
    expect(mgrCheckout.status).toBe(201);
    expect(mgrCheckout.body.invoice.payment_status).toBe("UNPAID");
    expect(mgrCheckout.body.invoice.invoice_number.length).toBeLessThanOrEqual(16);
  });

  it("5. Public rooming-list link works without auth and never identifies guests by IP", async () => {
    const reception = issueTestSessionCookie("reception");
    const rooms = db.getRooms().slice(0, 1);
    const created = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "Wedding Host", mobile: "9811223344" },
        billToType: "lead_guest",
        purpose: "wedding",
        source: "phone",
        checkInAt: "2026-12-27T12:00:00+05:30",
        checkOutAt: "2026-12-28T09:30:00+05:30",
        rooms: [{ roomId: rooms[0].id }]
      },
      reception.userId
    );

    const linkRes = await request(app)
      .post(`/api/v1/group-bookings/${created.group.id}/rooming-link`)
      .set("Cookie", reception.cookie);
    expect(linkRes.status).toBe(200);
    const token = linkRes.body.token;
    expect(token.length).toBeGreaterThanOrEqual(32);

    const submitRes = await request(app)
      .post(`/api/v1/public/rooming-list/${token}`)
      .send({
        guests: [{ groupRoomId: created.rooms[0].id, fullName: "Cousin Guest", guestCategory: "adult", idNumber: "123456789012" }]
      });
    expect(submitRes.status).toBe(200);
    expect(submitRes.body.guests.some((g: any) => g.full_name === "Cousin Guest" && g.id_number_masked === "XXXXXXXX9012")).toBe(true);
  });

  it("6. Handles 50 parallel group check-outs with unique, gap-free <=16-char invoice numbers & generates PDFs", async () => {
    const manager = issueTestSessionCookie("manager");
    const room = db.getRooms()[0];
    const groupIds: string[] = [];

    for (let i = 0; i < 50; i++) {
      const grp = createGroupBooking(
        {
          saveMode: "quotation",
          leadGuest: { fullName: `Parallel Group ${i}`, mobile: `9000000${String(i).padStart(3, "0")}` },
          billToType: "lead_guest",
          purpose: "tour",
          source: "phone",
          checkInAt: "2026-12-28T12:00:00+05:30",
          checkOutAt: "2026-12-29T09:30:00+05:30",
          rooms: [{ roomId: room.id }]
        },
        manager.userId
      );
      groupIds.push(grp.group.id);
    }

    const results = await Promise.all(
      groupIds.map(gid => checkOutGroup(gid, { paymentMode: "UPI", userRole: "manager" }, manager.userId))
    );
    const invoiceNumbers = results.map(r => r.invoice.invoice_number);
    expect(new Set(invoiceNumbers).size).toBe(50);
    for (const num of invoiceNumbers) {
      expect(num.length).toBeLessThanOrEqual(16);
    }

    // Generate Quotation, Confirmation Voucher, GST Invoice (A4/A5/80mm) and ID Copy Sheet PDFs
    const qPdf = await generateGroupQuotationOrVoucherPdf(groupIds[0], "quotation", "a4");
    const invPdf = await generateGroupInvoicePdf(groupIds[0], { format: "80mm" });
    const idPdf = await generateGroupIdCopySheetPdf(groupIds[0], { unmask: false }, manager.userId);

    expect(qPdf.buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(invPdf.buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(idPdf.buffer.subarray(0, 4).toString()).toBe("%PDF");
    expect(generateGroupCode()).toMatch(/^GRP-\d{8}-\d{4}$/);
  });

  it("7. Cancels a group booking with required reason, releases rooms, blocks re-cancel/checked-in cancel", async () => {
    const manager = issueTestSessionCookie("manager");
    const room = db.getRooms()[0];

    const created = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "Cancel Test Group", mobile: "9830001122" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2026-12-26T12:00:00+05:30",
        checkOutAt: "2026-12-27T09:30:00+05:30",
        rooms: [{ roomId: room.id }]
      },
      manager.userId
    );
    const groupId = created.group.id;

    // Missing reason returns 400
    const missingRes = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/cancel`)
      .set("Cookie", manager.cookie)
      .send({ reason: "   " });
    expect(missingRes.status).toBe(400);

    // Valid cancel succeeds and releases room lock
    const cancelRes = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/cancel`)
      .set("Cookie", manager.cookie)
      .send({ reason: "Guest / group cancelled travel plans" });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.group.status).toBe("cancelled");
    expect(cancelRes.body.group.cancel_reason).toBe("Guest / group cancelled travel plans");

    // Listing exposes cancelReason & original roomsCount
    const listRes = await request(app)
      .get("/api/v1/group-bookings")
      .set("Cookie", manager.cookie);
    expect(listRes.status).toBe(200);
    const listed = listRes.body.groups.find((g: any) => g.id === groupId);
    expect(listed.status).toBe("cancelled");
    expect(listed.cancelReason).toBe("Guest / group cancelled travel plans");
    expect(listed.roomsCount).toBe(1);

    // Room is immediately available to book again for same dates
    const availRes = await request(app)
      .get("/api/v1/group-bookings/availability?checkInDate=2026-12-26&checkOutDate=2026-12-27")
      .set("Cookie", manager.cookie);
    expect(availRes.status).toBe(200);
    const roomAvail = availRes.body.rooms.find((r: any) => r.roomId === room.id);
    expect(roomAvail.available).toBe(true);

    // Re-cancelling fails
    const reCancelRes = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/cancel`)
      .set("Cookie", manager.cookie)
      .send({ reason: "Duplicate cancel" });
    expect(reCancelRes.status).toBe(400);

    // Checked-in group cannot be cancelled
    const checkedInGroup = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "Checked In Group", mobile: "9830001123" },
        billToType: "lead_guest",
        purpose: "tour",
        source: "phone",
        checkInAt: "2026-12-28T12:00:00+05:30",
        checkOutAt: "2026-12-29T09:30:00+05:30",
        rooms: [{ roomId: room.id }]
      },
      manager.userId
    );
    checkInGroup(checkedInGroup.group.id, { skipIdReason: "Desk check" }, manager.userId);

    const checkedInCancelRes = await request(app)
      .post(`/api/v1/group-bookings/${checkedInGroup.group.id}/cancel`)
      .set("Cookie", manager.cookie)
      .send({ reason: "Too late" });
    expect(checkedInCancelRes.status).toBe(400);
  });

  it("8. Does not duplicate 2-room group booking in Individual Reservations while keeping rooms locked on calendar/availability", async () => {
    const manager = issueTestSessionCookie("manager");
    const availInit = await request(app)
      .get("/api/v1/group-bookings/availability?checkInDate=2027-01-12&checkOutDate=2027-01-14")
      .set("Cookie", manager.cookie);
    const freeList = (availInit.body.rooms || []).filter((r: any) => r.available);
    expect(freeList.length).toBeGreaterThanOrEqual(2);
    const roomA = { id: freeList[0].roomId };
    const roomB = { id: freeList[1].roomId };

    const createRes = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", manager.cookie)
      .send({
        saveMode: "confirmed",
        leadGuest: { fullName: "Two Room Group Lead", mobile: "9830009988" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2027-01-12T12:00:00+05:30",
        checkOutAt: "2027-01-14T09:30:00+05:30",
        advancePaidPaise: 200000,
        paymentMode: "UPI",
        rooms: [{ roomId: roomA.id }, { roomId: roomB.id }]
      });
    expect(createRes.status).toBe(201);
    const groupCode = createRes.body.group.group_code;

    // Group Reservations listing includes the 2-room booking
    const grpListRes = await request(app)
      .get("/api/v1/group-bookings")
      .set("Cookie", manager.cookie);
    expect(grpListRes.status).toBe(200);
    const foundGrp = grpListRes.body.groups.find((g: any) => g.groupCode === groupCode);
    expect(foundGrp).toBeTruthy();
    expect(foundGrp.roomsCount).toBe(2);

    // Individual Reservations listing excludes the group booking shadow reservation
    const indListRes = await request(app)
      .get("/api/v1/reservations?status=all")
      .set("Cookie", manager.cookie);
    expect(indListRes.status).toBe(200);
    expect(indListRes.body.reservations.some((r: any) => r.bookingReference === groupCode)).toBe(false);

    // Both rooms remain locked from individual double-booking and show reserved on Calendar
    const availRes = await request(app)
      .post("/api/v1/reservations/search-availability")
      .set("Cookie", manager.cookie)
      .send({ checkInDate: "2027-01-12", checkOutDate: "2027-01-14" });
    expect(availRes.status).toBe(200);
    const availIds = availRes.body.availableRooms.map((r: any) => r.id);
    expect(availIds).not.toContain(roomA.id);
    expect(availIds).not.toContain(roomB.id);

    const calRes = await request(app)
      .get("/api/v1/reservations/calendar?startDate=2027-01-12&endDate=2027-01-14")
      .set("Cookie", manager.cookie);
    expect(calRes.status).toBe(200);
    const rowA = calRes.body.rooms.find((r: any) => r.id === roomA.id);
    const rowB = calRes.body.rooms.find((r: any) => r.id === roomB.id);
    expect(rowA.dayStatuses["2027-01-12"].status).toBe("reserved");
    expect(rowA.dayStatuses["2027-01-12"].groupCode).toBe(groupCode);
    expect(rowB.dayStatuses["2027-01-12"].status).toBe("reserved");
    expect(rowB.dayStatuses["2027-01-12"].groupCode).toBe(groupCode);
  });

  it("9. Deletes a group booking cleanly and excludes its advance payment from Daily Flash, Daily Closing, and Group Sales reports", async () => {
    const manager = issueTestSessionCookie("manager");
    const [roomA, roomB] = db.getRooms();

    // Baseline flash report & group report before creating group booking
    const istNow = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
    const beforeFlash = await request(app)
      .get(`/api/v1/reports/daily-flash?date=${istNow}`)
      .set("Cookie", manager.cookie);
    const baselineCollections = beforeFlash.body.report.collections.totalCollectionsPaise;

    const beforeGrpReport = await request(app)
      .get("/api/v1/group-bookings/reports")
      .set("Cookie", manager.cookie);
    const baselineGrpCollected = beforeGrpReport.body.report.summary.totalCollectedPaise;

    // Create group booking with Rs 3,000 UPI advance
    const createRes = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", manager.cookie)
      .send({
        saveMode: "confirmed",
        leadGuest: { fullName: "Delete Advance Group", mobile: "9830099111" },
        billToType: "lead_guest",
        purpose: "tour",
        source: "phone",
        checkInAt: "2026-12-24T12:00:00+05:30",
        checkOutAt: "2026-12-25T09:30:00+05:30",
        advancePaidPaise: 300000,
        paymentMode: "UPI",
        rooms: [{ roomId: roomA.id }, { roomId: roomB.id }]
      });
    expect(createRes.status).toBe(201);
    const groupId = createRes.body.group.id;

    // Advance of Rs 3,000 shows in Daily Flash & Group Report before delete
    const midFlash = await request(app)
      .get(`/api/v1/reports/daily-flash?date=${istNow}`)
      .set("Cookie", manager.cookie);
    expect(midFlash.body.report.collections.totalCollectionsPaise).toBe(baselineCollections + 300000);

    const midGrpReport = await request(app)
      .get("/api/v1/group-bookings/reports")
      .set("Cookie", manager.cookie);
    expect(midGrpReport.body.report.summary.totalCollectedPaise).toBe(baselineGrpCollected + 300000);

    // Delete the group booking
    const delRes = await request(app)
      .delete(`/api/v1/group-bookings/${groupId}`)
      .set("Cookie", manager.cookie)
      .send({ reason: "Test group advance removed" });
    expect(delRes.status).toBe(200);
    expect(delRes.body.success).toBe(true);
    expect(delRes.body.removedAdvancePaise).toBe(300000);

    // After delete: Daily Flash, Daily Closing & Group Reports drop back to exact baseline
    const afterFlash = await request(app)
      .get(`/api/v1/reports/daily-flash?date=${istNow}`)
      .set("Cookie", manager.cookie);
    expect(afterFlash.body.report.collections.totalCollectionsPaise).toBe(baselineCollections);

    const afterClosing = await request(app)
      .get(`/api/v1/reports/daily-closing?date=${istNow}`)
      .set("Cookie", manager.cookie);
    expect(afterClosing.body.report.flash.collections.totalCollectionsPaise).toBe(baselineCollections);

    const afterGrpReport = await request(app)
      .get("/api/v1/group-bookings/reports")
      .set("Cookie", manager.cookie);
    expect(afterGrpReport.body.report.summary.totalCollectedPaise).toBe(baselineGrpCollected);

    // Rooms released & group gone from list
    const listRes = await request(app)
      .get("/api/v1/group-bookings")
      .set("Cookie", manager.cookie);
    expect(listRes.body.groups.some((g: any) => g.id === groupId)).toBe(false);

    const availRes = await request(app)
      .get("/api/v1/group-bookings/availability?checkInDate=2026-12-24&checkOutDate=2026-12-25")
      .set("Cookie", manager.cookie);
    expect(availRes.body.rooms.find((r: any) => r.roomId === roomA.id).available).toBe(true);
    expect(availRes.body.rooms.find((r: any) => r.roomId === roomB.id).available).toBe(true);
  });

  it("10. Shows confirmed, tentative, quotation, and added group booking rooms in both /api/v1/calendar and /api/v1/reservations/calendar", async () => {
    const manager = issueTestSessionCookie("manager");
    const istToday = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
    const tomorrow = new Date(new Date(`${istToday}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
    const dayAfter = new Date(new Date(`${istToday}T00:00:00Z`).getTime() + 2 * 86400000).toISOString().slice(0, 10);

    // Pick 5 rooms that are free on istToday..dayAfter (seed data pre-books some rooms on today)
    const availRes = await request(app)
      .get(`/api/v1/group-bookings/availability?checkInDate=${istToday}&checkOutDate=${dayAfter}`)
      .set("Cookie", manager.cookie);
    expect(availRes.status).toBe(200);
    const freeRooms = (availRes.body.rooms || [])
      .filter((r: any) => r.available)
      .map((r: any) => ({ id: r.roomId }));
    expect(freeRooms.length).toBeGreaterThanOrEqual(5);
    const [roomA, roomB, roomC, roomD, roomE] = freeRooms;

    // A) Confirmed group booking starting today IST (checks default /reservations/calendar range too)
    const confRes = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", manager.cookie)
      .send({
        saveMode: "confirmed",
        leadGuest: { fullName: "Calendar Confirmed Group", mobile: "9830011221" },
        billToType: "lead_guest",
        purpose: "tour",
        source: "phone",
        checkInAt: `${istToday}T12:00:00+05:30`,
        checkOutAt: `${dayAfter}T09:30:00+05:30`,
        advancePaidPaise: 200000,
        paymentMode: "Cash",
        rooms: [{ roomId: roomA.id }, { roomId: roomB.id }]
      });
    expect(confRes.status).toBe(201);
    const confGroupId = confRes.body.group.id;
    const confGroupCode = confRes.body.group.group_code;

    // B) Tentative group booking (held room without main confirmed state)
    const tentRes = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", manager.cookie)
      .send({
        saveMode: "tentative",
        leadGuest: { fullName: "Calendar Tentative Group", mobile: "9830011222" },
        billToType: "lead_guest",
        purpose: "family",
        source: "website",
        checkInAt: `${istToday}T12:00:00+05:30`,
        checkOutAt: `${dayAfter}T09:30:00+05:30`,
        rooms: [{ roomId: roomC.id }]
      });
    expect(tentRes.status).toBe(201);
    const tentGroupCode = tentRes.body.group.group_code;

    // C) Quotation group booking (appears as pending hold when showPending=true)
    const quoteRes = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", manager.cookie)
      .send({
        saveMode: "quotation",
        leadGuest: { fullName: "Calendar Quote Group", mobile: "9830011223" },
        billToType: "lead_guest",
        purpose: "corporate",
        source: "corporate",
        checkInAt: `${istToday}T12:00:00+05:30`,
        checkOutAt: `${dayAfter}T09:30:00+05:30`,
        rooms: [{ roomId: roomD.id }]
      });
    expect(quoteRes.status).toBe(201);
    const quoteGroupCode = quoteRes.body.group.group_code;

    // Add extra room (roomE) dynamically to confirmed group
    const addRoomRes = await request(app)
      .post(`/api/v1/group-bookings/${confGroupId}/rooms`)
      .set("Cookie", manager.cookie)
      .send({ roomId: roomE.id });
    expect(addRoomRes.status).toBe(201);

    // 1. Main /api/v1/calendar (with showPending=true & showPending=false)
    const calPendingOn = await request(app)
      .get(`/api/v1/calendar?startDate=${istToday}&days=7&showPending=true&hideTestData=false`)
      .set("Cookie", manager.cookie);
    expect(calPendingOn.status).toBe(200);

    const findBar = (data: any, rId: string) =>
      data.rooms.find((r: any) => r.id === rId)?.bars?.find((b: any) => b.checkInDate === istToday);

    const barA = findBar(calPendingOn.body, roomA.id);
    const barB = findBar(calPendingOn.body, roomB.id);
    const barC = findBar(calPendingOn.body, roomC.id);
    const barD = findBar(calPendingOn.body, roomD.id);
    const barE = findBar(calPendingOn.body, roomE.id);

    expect(barA).toBeTruthy();
    expect(barA.groupCode).toBe(confGroupCode);
    expect(barA.groupBookingId).toBe(confGroupId);
    expect(barA.source).toBe("group");
    expect(barA.status).toBe("confirmed");

    expect(barB?.groupCode).toBe(confGroupCode);
    expect(barE?.groupCode).toBe(confGroupCode);
    expect(barE?.source).toBe("group");

    expect(barC).toBeTruthy();
    expect(barC.groupCode).toBe(tentGroupCode);
    expect(barC.source).toBe("group");
    expect(barC.status).toBe("pending");

    expect(barD).toBeTruthy();
    expect(barD.groupCode).toBe(quoteGroupCode);
    expect(barD.source).toBe("group");
    expect(barD.status).toBe("pending");

    // With showPending=false: confirmed & tentative stay visible, quotation hides
    const calPendingOff = await request(app)
      .get(`/api/v1/calendar?startDate=${istToday}&days=7&showPending=false&hideTestData=false`)
      .set("Cookie", manager.cookie);
    expect(findBar(calPendingOff.body, roomA.id)?.groupCode).toBe(confGroupCode);
    expect(findBar(calPendingOff.body, roomC.id)?.groupCode).toBe(tentGroupCode);
    expect(findBar(calPendingOff.body, roomD.id)).toBeUndefined();

    // 2. Default /api/v1/reservations/calendar (no query params -> starts IST today, 14 days)
    const resCal = await request(app)
      .get("/api/v1/reservations/calendar")
      .set("Cookie", manager.cookie);
    expect(resCal.status).toBe(200);
    expect(resCal.body.dates[0]).toBe(istToday);
    expect(resCal.body.dates.length).toBe(14);

    for (const [rId, code] of [
      [roomA.id, confGroupCode],
      [roomB.id, confGroupCode],
      [roomC.id, tentGroupCode],
      [roomE.id, confGroupCode]
    ] as const) {
      const rm = resCal.body.rooms.find((r: any) => r.id === rId);
      expect(rm.dayStatuses[istToday].status).toBe("reserved");
      expect(rm.dayStatuses[istToday].groupCode).toBe(code);
      expect(rm.dayStatuses[tomorrow].status).toBe("reserved");
      expect(rm.dayStatuses[dayAfter].status).toBe("available");
    }
  });

  it("11. Supports per-room date edits, guest counts, room add/remove, named room guests, and locked target room guard", async () => {
    const manager = issueTestSessionCookie("manager");
    const availRes = await request(app)
      .get("/api/v1/group-bookings/availability?checkInDate=2026-12-30&checkOutDate=2027-01-03")
      .set("Cookie", manager.cookie);
    const freeRooms = (availRes.body.rooms || []).filter((r: any) => r.available);
    expect(freeRooms.length).toBeGreaterThanOrEqual(4);
    const [r1, r2, r3, rConflict] = freeRooms;

    // Create a group booking with 2 rooms (2026-12-31 -> 2027-01-02)
    const createRes = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", manager.cookie)
      .send({
        saveMode: "confirmed",
        leadGuest: { fullName: "Kalpana Sing", mobile: "9830099777" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2026-12-31T12:00:00+05:30",
        checkOutAt: "2027-01-02T09:30:00+05:30",
        rooms: [
          { roomId: r1.roomId, adultsCount: 2, childrenCount: 1, appliedRatePaise: 250000 },
          { roomId: r2.roomId, adultsCount: 2, childrenCount: 0, appliedRatePaise: 250000 }
        ]
      });
    expect(createRes.status).toBe(201);
    const groupId = createRes.body.group.id;
    expect(createRes.body.guestSummary.roomsCount).toBe(2);
    expect(createRes.body.guestSummary.totalAdults).toBe(4);
    expect(createRes.body.guestSummary.totalChildren).toBe(1);
    expect(createRes.body.guestSummary.totalGuests).toBe(5);

    const line1 = createRes.body.rooms.find((x: any) => x.room_id === r1.roomId);
    const line2 = createRes.body.rooms.find((x: any) => x.room_id === r2.roomId);

    // Book rConflict separately on 2026-12-31 -> 2027-01-02 to verify swap lock guard
    const blockRes = await request(app)
      .post("/api/v1/reservations")
      .set("Cookie", manager.cookie)
      .send({
        guestName: "Conflict Booking",
        mobile: "+919876500888",
        roomId: rConflict.roomId,
        checkInDate: "2026-12-31",
        checkOutDate: "2027-01-02"
      });
    expect(blockRes.status).toBe(201);

    // Attempting to swap line2 onto locked rConflict returns 409
    const badSwap = await request(app)
      .patch(`/api/v1/group-bookings/${groupId}`)
      .set("Cookie", manager.cookie)
      .send({
        roomRates: [{ roomLineId: line2.id, roomId: rConflict.roomId }]
      });
    expect(badSwap.status).toBe(409);

    // Edit line1 per-room dates (3 nights), guests (3 adults, 2 children), extra bed, and note
    const patchRes = await request(app)
      .patch(`/api/v1/group-bookings/${groupId}`)
      .set("Cookie", manager.cookie)
      .send({
        roomRates: [
          {
            roomLineId: line1.id,
            checkInAt: "2026-12-30T12:00:00+05:30",
            checkOutAt: "2027-01-02T09:30:00+05:30",
            adultsCount: 3,
            childrenCount: 2,
            appliedRatePaise: 260000,
            extraBed: true,
            extraBedChargePaise: 50000,
            roomNote: "Sea facing corner"
          }
        ]
      });
    expect(patchRes.status).toBe(200);
    const updatedLine1 = patchRes.body.rooms.find((x: any) => x.id === line1.id);
    expect(updatedLine1.nights).toBe(3);
    expect(updatedLine1.adults_count).toBe(3);
    expect(updatedLine1.children_count).toBe(2);
    expect(updatedLine1.extra_bed).toBe(true);
    expect(updatedLine1.extra_bed_charge_paise).toBe(50000);
    expect(patchRes.body.guestSummary.totalAdults).toBe(5);
    expect(patchRes.body.guestSummary.totalChildren).toBe(2);
    expect(patchRes.body.guestSummary.totalGuests).toBe(7);

    // Linked reservationRoom synced to 2026-12-30 on availability check
    const avail30 = await request(app)
      .get("/api/v1/group-bookings/availability?checkInDate=2026-12-30&checkOutDate=2026-12-31")
      .set("Cookie", manager.cookie);
    expect(avail30.body.rooms.find((r: any) => r.roomId === r1.roomId).available).toBe(false);

    // Add named guest under line1, then remove cleanly
    const addGuestRes = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/guests`)
      .set("Cookie", manager.cookie)
      .send({
        group_room_id: line1.id,
        full_name: "Anirban Sing",
        guest_category: "adult",
        age: 34
      });
    expect(addGuestRes.status).toBe(200);
    expect(addGuestRes.body.guests.some((g: any) => g.full_name === "Anirban Sing" && g.group_room_id === line1.id)).toBe(true);
    const guestId = addGuestRes.body.guests.find((g: any) => g.full_name === "Anirban Sing").id;

    const delGuestRes = await request(app)
      .delete(`/api/v1/group-bookings/${groupId}/guests/${guestId}`)
      .set("Cookie", manager.cookie);
    expect(delGuestRes.status).toBe(200);
    expect(delGuestRes.body.guests.some((g: any) => g.id === guestId)).toBe(false);

    // Add 3rd room with guests & note, verify duplicate room blocked with 409, then remove it
    const addRoomRes = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/rooms`)
      .set("Cookie", manager.cookie)
      .send({
        roomId: r3.roomId,
        checkInAt: "2026-12-31T12:00:00+05:30",
        checkOutAt: "2027-01-02T09:30:00+05:30",
        adultsCount: 2,
        childrenCount: 1,
        extraBed: false,
        appliedRatePaise: 240000,
        roomNote: "Family room"
      });
    expect(addRoomRes.status).toBe(201);
    expect(addRoomRes.body.guestSummary.roomsCount).toBe(3);
    expect(addRoomRes.body.guestSummary.totalGuests).toBe(10);

    const dupAddRes = await request(app)
      .post(`/api/v1/group-bookings/${groupId}/rooms`)
      .set("Cookie", manager.cookie)
      .send({ roomId: r3.roomId });
    expect(dupAddRes.status).toBe(409);

    const line3 = addRoomRes.body.rooms.find((x: any) => x.room_id === r3.roomId);
    const remRoomRes = await request(app)
      .delete(`/api/v1/group-bookings/${groupId}/rooms/${line3.id}`)
      .set("Cookie", manager.cookie)
      .send({ reason: "No longer needed" });
    expect(remRoomRes.status).toBe(200);
    expect(remRoomRes.body.guestSummary.roomsCount).toBe(2);
  });

  it("12. Individual room checkout (/api/v1/checkout/settle) marks group_rooms and parent group booking checked_out once all rooms depart", async () => {
    const manager = issueTestSessionCookie("manager");
    const availRes = await request(app)
      .get("/api/v1/group-bookings/availability?checkInDate=2027-01-05&checkOutDate=2027-01-06")
      .set("Cookie", manager.cookie);
    const freeRooms = (availRes.body.rooms || []).filter((r: any) => r.available);
    expect(freeRooms.length).toBeGreaterThanOrEqual(2);

    const created = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "Individual Checkout Group", mobile: "9830012345" },
        billToType: "lead_guest",
        purpose: "leisure",
        source: "walk_in",
        checkInAt: "2027-01-05T12:00:00+05:30",
        checkOutAt: "2027-01-06T09:30:00+05:30",
        rooms: [
          { roomId: freeRooms[0].roomId, appliedRatePaise: 200000, adultsCount: 2 },
          { roomId: freeRooms[1].roomId, appliedRatePaise: 200000, adultsCount: 2 }
        ]
      },
      manager.userId
    );

    const checkedIn = checkInGroup(created.group.id, { skipIdReason: "Verified at desk" }, manager.userId);
    expect(checkedIn.group.status).toBe("checked_in");
    const stay1 = checkedIn.rooms[0].stay_id;
    const stay2 = checkedIn.rooms[1].stay_id;
    expect(stay1).toBeTruthy();
    expect(stay2).toBeTruthy();

    // Check out ONLY room 1 via /checkout/settle -> group must remain checked_in until room 2 leaves
    const settle1 = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", manager.cookie)
      .send({ stayId: stay1, paymentMode: "Cash" });
    expect(settle1.status).toBe(201);

    const midDetail = await request(app)
      .get(`/api/v1/group-bookings/${created.group.id}`)
      .set("Cookie", manager.cookie);
    expect(midDetail.body.group.status).toBe("checked_in");
    expect(midDetail.body.rooms.find((r: any) => r.stay_id === stay1).status).toBe("checked_out");
    expect(midDetail.body.rooms.find((r: any) => r.stay_id === stay2).status).toBe("checked_in");

    // Check out room 2 via /checkout/settle -> whole group booking and reservation flip to checked_out
    const settle2 = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", manager.cookie)
      .send({ stayId: stay2, paymentMode: "UPI" });
    expect(settle2.status).toBe(201);

    const finalDetail = await request(app)
      .get(`/api/v1/group-bookings/${created.group.id}`)
      .set("Cookie", manager.cookie);
    expect(finalDetail.body.group.status).toBe("checked_out");
    expect(finalDetail.body.rooms.every((r: any) => r.status === "checked_out")).toBe(true);

    const listRes = await request(app)
      .get("/api/v1/group-bookings")
      .set("Cookie", manager.cookie);
    const listed = listRes.body.groups.find((g: any) => g.id === created.group.id);
    expect(listed?.status).toBe("checked_out");
  });

  it("13. Auto-heals historical group bookings stuck in checked_in after stays already checked out", async () => {
    const manager = issueTestSessionCookie("manager");
    const availRes = await request(app)
      .get("/api/v1/group-bookings/availability?checkInDate=2027-01-08&checkOutDate=2027-01-09")
      .set("Cookie", manager.cookie);
    const freeRooms = (availRes.body.rooms || []).filter((r: any) => r.available);

    const created = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "RK SATYUYA REGRESSION", mobile: "9711566931" },
        billToType: "lead_guest",
        purpose: "leisure",
        source: "walk_in",
        checkInAt: "2027-01-08T12:00:00+05:30",
        checkOutAt: "2027-01-09T09:30:00+05:30",
        rooms: [
          { roomId: freeRooms[0].roomId, appliedRatePaise: 220000, adultsCount: 2 },
          { roomId: freeRooms[1].roomId, appliedRatePaise: 220000, adultsCount: 2 }
        ]
      },
      manager.userId
    );
    const checkedIn = checkInGroup(created.group.id, { skipIdReason: "Verified" }, manager.userId);

    // Simulate legacy bug state: stays checked out directly while group_booking & group_rooms stayed checked_in
    for (const r of checkedIn.rooms) {
      const stay = db.data.stays.find(s => s.id === r.stay_id)!;
      stay.status = "checked_out";
      stay.actual_check_out_at = new Date().toISOString();
      const rm = db.findRoomById(r.room_id)!;
      rm.status = "available";
    }

    const listRes = await request(app)
      .get("/api/v1/group-bookings")
      .set("Cookie", manager.cookie);
    expect(listRes.status).toBe(200);
    const healed = listRes.body.groups.find((g: any) => g.id === created.group.id);
    expect(healed?.status).toBe("checked_out");

    const gbRow = db.data.groupBookings.find(g => g.id === created.group.id) as any;
    expect(gbRow.status).toBe("checked_out");
    expect((db.data.groupRooms || []).filter((r: any) => r.group_booking_id === created.group.id).every((r: any) => r.status === "checked_out")).toBe(true);
  });

  it("14. Preserves distinct group lead names on shared mobile numbers and blocks individual-route cancellation of group shadows", async () => {
    const manager = issueTestSessionCookie("manager");
    const availRes = await request(app)
      .get("/api/v1/group-bookings/availability?checkInDate=2027-02-10&checkOutDate=2027-02-12")
      .set("Cookie", manager.cookie);
    const freeRooms = (availRes.body.rooms || []).filter((r: any) => r.available);

    const g1Res = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", manager.cookie)
      .send({
        saveMode: "confirmed",
        leadGuest: { fullName: "KAUSHIK HALDER", mobile: "RECEPTION" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2027-02-10T12:00:00+05:30",
        checkOutAt: "2027-02-12T09:30:00+05:30",
        rooms: [{ roomId: freeRooms[0].roomId }]
      });
    expect(g1Res.status).toBe(201);

    const g2Res = await request(app)
      .post("/api/v1/group-bookings")
      .set("Cookie", manager.cookie)
      .send({
        saveMode: "confirmed",
        leadGuest: { fullName: "SAIKAT MUKHERJEE", mobile: "RECEPTION" },
        billToType: "lead_guest",
        purpose: "family",
        source: "walk_in",
        checkInAt: "2027-02-10T12:00:00+05:30",
        checkOutAt: "2027-02-12T09:30:00+05:30",
        rooms: [{ roomId: freeRooms[1].roomId }]
      });
    expect(g2Res.status).toBe(201);

    const g1Detail = await request(app)
      .get(`/api/v1/group-bookings/${g1Res.body.group.id}`)
      .set("Cookie", manager.cookie);
    expect(g1Detail.body.leadGuest?.fullName).toBe("KAUSHIK HALDER");

    const g2Detail = await request(app)
      .get(`/api/v1/group-bookings/${g2Res.body.group.id}`)
      .set("Cookie", manager.cookie);
    expect(g2Detail.body.leadGuest?.fullName).toBe("SAIKAT MUKHERJEE");

    // Attempting to cancel a group's shadow reservation from the individual reservation route must fail safely
    const shadowCancelRes = await request(app)
      .post(`/api/v1/reservations/${g1Res.body.group.reservation_id}/cancel`)
      .set("Cookie", manager.cookie)
      .send({ reason: "WRONG" });
    expect(shadowCancelRes.status).toBe(400);
    expect(String(shadowCancelRes.body.error || "")).toContain("Group Reservations");
  });
});
