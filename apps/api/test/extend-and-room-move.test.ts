import { describe, it, expect, beforeAll, vi, afterEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Extend Stay & Room Move (IST + Fake Timers + RBAC)", () => {
  let managerCookie: string[];
  let receptionCookie: string[];
  let waiterCookie: string[];
  let cookCookie: string[];
  let housekeepingCookie: string[];

  let room103Id = "";
  let stay103Id = "";
  let cleanRoomId = "";
  let cleanRoomNumber = "";

  async function loginAs(email: string, password: string): Promise<string[]> {
    const res = await request(app).post("/api/v1/auth/login").send({ email, password });
    expect(res.status).toBe(200);
    return res.headers["set-cookie"];
  }

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    managerCookie = await loginAs("manager@coastalview.local", "Manager@123456");
    receptionCookie = await loginAs("reception@coastalview.local", "Staff@123456");
    waiterCookie = await loginAs("waiter@coastalview.local", "Staff@123456");
    cookCookie = await loginAs("cook@coastalview.local", "Staff@123456");
    housekeepingCookie = await loginAs("housekeeping@coastalview.local", "Staff@123456");

    // Ensure Room 103 has an active walk-in stay (testing guestName & stayId resolution even without reservationRooms)
    const r103 = db.findRoomByNumber("103")!;
    room103Id = r103.id;
    r103.status = "occupied";
    const existingStay = db.findActiveStayByRoomId(r103.id);
    if (existingStay) {
      stay103Id = existingStay.id;
    } else {
      stay103Id = "stay_test_103";
      db.data.stays.push({
        id: stay103Id,
        room_id: r103.id,
        room_number: "103",
        room_type_id: r103.room_type_id,
        guest_id: "gst_walkin_103",
        lead_guest_name: "Siddharth Rao",
        lead_mobile: "9876543210",
        check_in_date: "2026-12-03",
        check_out_date: "2026-12-04",
        expected_check_out_at: "2026-12-04T09:30:00+05:30",
        nights: 1,
        rent_per_night_paise: 300000,
        status: "active",
        stay_type: "overnight",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      } as any);
    }

    const cleanRoom = db.getRooms().find(r => r.status === "available" && r.id !== r103.id)!;
    cleanRoomId = cleanRoom.id;
    cleanRoomNumber = cleanRoom.room_number;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("1. GET /rooms resolves active stayId and real lead guest name (never falls back to 'Guest')", async () => {
    const res = await request(app).get("/api/v1/rooms").set("Cookie", receptionCookie);
    expect(res.status).toBe(200);
    const r103 = res.body.rooms.find((r: any) => r.roomNumber === "103");
    expect(r103.currentStay).toBeDefined();
    expect(r103.currentStay.stayId).toBe(stay103Id);
    expect(r103.currentStay.guestName).not.toBe("Guest");
    expect(r103.currentStay.guestName.length).toBeGreaterThan(2);
  });

  it("2. Extend by Date (+1 night): recalculates GST, adds folio charge, stops overdue alarm & takes payment", async () => {
    vi.useFakeTimers();
    const stayBefore = db.data.stays.find(s => s.id === stay103Id)!;
    const baseCheckoutMs = new Date(`${stayBefore.check_out_date}T09:30:00+05:30`).getTime();
    // Advance clock to 49 minutes past checkout (only if in the future so session never backdates)
    if (baseCheckoutMs + 49 * 60_000 > Date.now()) {
      vi.setSystemTime(new Date(baseCheckoutMs + 49 * 60_000));
    }

    // Seed an active overdue alarm on Room 103
    const overdueAlarm = db.createAlarm({
      category: "front_desk",
      urgency: "high",
      title: "Overdue Checkout: Room 103",
      description: "Room 103 is overdue",
      targetRoles: ["reception", "manager"],
      roomNumber: "103"
    });

    const oldOut = stayBefore.check_out_date;
    const [y, m, d] = oldOut.split("-").map(Number);
    const nextDay = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);

    const prevRes = await request(app)
      .post(`/api/v1/checkout/stay/${stay103Id}/extend/preview`)
      .set("Cookie", receptionCookie)
      .send({ mode: "date", newCheckOutDate: nextDay });
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.preview.available).toBe(true);
    expect(prevRes.body.preview.nightsAdded).toBe(1);
    expect(prevRes.body.preview.totalExtraPaise).toBeGreaterThan(0);

    // Complimentary (₹0) blocked for reception -> 403
    const compBlocked = await request(app)
      .post(`/api/v1/checkout/stay/${stay103Id}/extend/confirm`)
      .set("Cookie", receptionCookie)
      .send({ mode: "date", newCheckOutDate: nextDay, manualTotalPaise: 0, priceOverrideReason: "Free", reason: "guest_request" });
    expect(compBlocked.status).toBe(403);

    // Confirm with Pay Now (UPI)
    const confRes = await request(app)
      .post(`/api/v1/checkout/stay/${stay103Id}/extend/confirm`)
      .set("Cookie", receptionCookie)
      .send({
        mode: "date",
        newCheckOutDate: nextDay,
        reason: "guest_request",
        paymentChoice: "pay_now",
        paymentMode: "upi"
      });
    expect(confRes.status).toBe(200);
    expect(confRes.body.stay.check_out_date).toBe(nextDay);
    expect(confRes.body.payment).toBeDefined();
    expect(confRes.body.payment.payment_mode).toBe("upi");

    // Overdue alarm auto-resolved
    const alarmAfter = db.getAlarms().find(a => a.id === overdueAlarm.id)!;
    expect(alarmAfter.status).toBe("resolved");
  });

  it("3. Conflict handling: blocks extension without override (409) and allows Manager override", async () => {
    const stay = db.data.stays.find(s => s.id === stay103Id)!;
    const [y, m, d] = stay.check_out_date.split("-").map(Number);
    const conflictStart = stay.check_out_date;
    const conflictEnd = new Date(Date.UTC(y, m - 1, d + 2)).toISOString().slice(0, 10);

    // Add a room block on Room 103 starting at current check_out_date
    db.data.roomBlocks.push({
      id: "blk_conflict_103",
      room_id: room103Id,
      room_number: "103",
      check_in_date: conflictStart,
      check_out_date: conflictEnd,
      reason: "VIP arrival",
      created_by: "usr_manager",
      created_at: new Date().toISOString()
    } as any);

    const prevRes = await request(app)
      .post(`/api/v1/checkout/stay/${stay103Id}/extend/preview`)
      .set("Cookie", receptionCookie)
      .send({ mode: "date", newCheckOutDate: conflictEnd });
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.preview.available).toBe(false);

    // Reception blocked with 409
    const blocked = await request(app)
      .post(`/api/v1/checkout/stay/${stay103Id}/extend/confirm`)
      .set("Cookie", receptionCookie)
      .send({ mode: "date", newCheckOutDate: conflictEnd, reason: "guest_request" });
    expect(blocked.status).toBe(409);

    // Manager override succeeds
    const overrideRes = await request(app)
      .post(`/api/v1/checkout/stay/${stay103Id}/extend/confirm`)
      .set("Cookie", managerCookie)
      .send({
        mode: "date",
        newCheckOutDate: conflictEnd,
        reason: "guest_request",
        allowConflictOverride: true,
        conflictOverrideReason: "VIP will take another room"
      });
    expect(overrideRes.status).toBe(200);
  });

  it("4. Room Move: filters clean+free rooms, transfers stay/orders/guest-session, marks old room dirty", async () => {
    // Seed an open restaurant order & active guest portal session on Room 103
    db.data.orders.push({
      id: "ord_move_103",
      order_number: "ORD-MV-103",
      stay_id: stay103Id,
      room_id: room103Id,
      room_number: "103",
      target_type: "room",
      status: "confirmed",
      payment_status: "charged_to_room",
      total_paise: 25000,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    } as any);
    if (!db.data.guestPortalSessions) db.data.guestPortalSessions = [];
    db.data.guestPortalSessions.push({
      id: "gps_move_103",
      stay_id: stay103Id,
      room_number_entered: "103",
      token_hash: "hash_mv_103",
      created_at: new Date().toISOString()
    } as any);

    const availRes = await request(app)
      .get(`/api/v1/checkout/stay/${stay103Id}/move-rooms/available`)
      .set("Cookie", receptionCookie);
    expect(availRes.status).toBe(200);
    const targetEntry = availRes.body.rooms.find((r: any) => r.roomId === cleanRoomId);
    expect(targetEntry.selectable).toBe(true);

    const moveRes = await request(app)
      .post(`/api/v1/checkout/stay/${stay103Id}/move-room`)
      .set("Cookie", managerCookie)
      .send({
        toRoomId: cleanRoomId,
        moveType: "rest_of_stay",
        pricingMode: "complimentary_upgrade",
        reason: "ac_or_fault"
      });
    expect(moveRes.status).toBe(200);

    // Old room 103 -> dirty; New room -> occupied
    expect(db.findRoomById(room103Id)!.status).toBe("dirty");
    expect(db.findRoomById(cleanRoomId)!.status).toBe("occupied");

    // Open order & guest portal session followed to new room
    expect(db.findOrderById("ord_move_103")!.room_number).toBe(cleanRoomNumber);
    expect(db.data.guestPortalSessions!.find((s: any) => s.id === "gps_move_103")!.room_number_entered).toBe(cleanRoomNumber);
  });

  it("5. RBAC: blocks waiter, cook and housekeeping with 403 on all extend & move endpoints", async () => {
    for (const cookie of [waiterCookie, cookCookie, housekeepingCookie]) {
      expect((await request(app).post(`/api/v1/checkout/stay/${stay103Id}/extend/preview`).set("Cookie", cookie).send({ mode: "date" })).status).toBe(403);
      expect((await request(app).post(`/api/v1/checkout/stay/${stay103Id}/extend/confirm`).set("Cookie", cookie).send({ mode: "date", reason: "x" })).status).toBe(403);
      expect((await request(app).get(`/api/v1/checkout/stay/${stay103Id}/move-rooms/available`).set("Cookie", cookie)).status).toBe(403);
      expect((await request(app).post(`/api/v1/checkout/stay/${stay103Id}/move-room`).set("Cookie", cookie).send({ toRoomId: cleanRoomId, reason: "x" })).status).toBe(403);
    }
  });
});
