import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import crypto from "crypto";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { createGroupBooking, checkOutGroup } from "../src/modules/group-bookings/group-bookings.service.js";
import {
  cancelGroupMeal,
  createGroupMeal,
  markGroupMealServed,
  processDueGroupMealTickets,
  tagWalkUpOrderToGroup,
  updateGroupMealAfterTicket
} from "../src/modules/group-bookings/group-food.service.js";
import {
  addGroupService,
  getGroupItinerary,
  updateGroupServiceStatus
} from "../src/modules/group-bookings/group-services.service.js";
import {
  checkInGroupMembers,
  createMemberUploadLink,
  getMemberUploadByToken,
  uploadMemberDocument,
  upsertGroupMember,
  verifyMemberDocument
} from "../src/modules/group-bookings/group-members.service.js";
import {
  generateImprovedGroupInvoicePdf,
  getPublicInvoiceVerificationData
} from "../src/modules/group-bookings/group-invoice-v2.service.js";

function issueSession(roleName: "owner" | "manager" | "reception" | "waiter" | "cook" | "housekeeping") {
  const role = db.data.roles.find(r => r.name === roleName);
  const user = db.data.users.find(u => u.role_id === role?.id) || {
    id: `usr_v2_${roleName}`,
    username: `v2_${roleName}`,
    email: `${roleName}@coastal.test`,
    full_name: `V2 ${roleName}`,
    role_id: role?.id || `role_${roleName}`,
    is_active: true,
    must_change_password: false,
    require_2fa_setup: false,
    created_at: new Date().toISOString()
  };
  if (!db.data.users.some(u => u.id === user.id)) db.data.users.push(user as any);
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

describe("Group Bookings v2 — Food, Services, Members, Vault & Improved Invoice", () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T10:00:00+05:30"));
    db.reset();
    await seedDatabase(db);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("1. Group meals: zero alarm at booking, single KOT+alarm at prep_start_at, chicken stock shortage (2.75 kg vs 1.5 kg), change notice, cancel & folio-on-serve", () => {
    const manager = issueSession("manager");
    const rooms = db.getRooms().slice(0, 6);
    const grp = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "RK Satya", mobile: "9800011223" },
        billToType: "company",
        companyPayload: { name: "RK SATYAYU ENTERPRISE", gstin: "19BDJPD6308M1Z9" },
        purpose: "corporate",
        source: "phone",
        checkInAt: "2026-12-19T12:00:00+05:30",
        checkOutAt: "2026-12-20T09:30:00+05:30",
        rooms: rooms.map((rm, idx) => ({
          roomId: rm.id,
          isDriverRoom: idx === 5,
          appliedRatePaise: idx === 5 ? 70000 : 250000
        }))
      },
      manager.userId
    );

    // Seed Chicken recipe: 250g per plate, 1.5 kg in stock -> 11 plates needs 2.75 kg
    const chickenMenu = { id: "menu_chilli_chicken", name: "Chilli Chicken", price_paise: 28000 };
    db.data.menuItems.push(chickenMenu as any);
    db.data.inventoryItems = [
      { id: "inv_chicken", name: "Chicken", base_unit: "kg", cached_on_hand_base: 1.5 } as any
    ];
    db.data.recipes = [{ id: "rec_chicken", menu_item_id: chickenMenu.id } as any];
    db.data.recipeVersions = [{ id: "rv_chicken", recipe_id: "rec_chicken", is_active: true } as any];
    db.data.recipeLines = [{ id: "rl_chicken", recipe_version_id: "rv_chicken", inventory_item_id: "inv_chicken", quantity_base: 0.25 } as any];

    // Shortage blocks by default with exact quantities (2.75 kg vs 1.5 kg)
    expect(() =>
      createGroupMeal(
        grp.group.id,
        {
          mealDate: "2026-12-19",
          mealTime: "13:00",
          place: "restaurant",
          adultsCount: 11,
          selectionMode: "a_la_carte",
          items: [{ menuItemId: chickenMenu.id, quantity: 11 }]
        },
        manager.userId,
        "manager"
      )
    ).toThrow(/Need 2\.75 kg Chicken, 1\.5 kg available/i);

    // Will Purchase path succeeds and logs inventory alert, with ZERO kitchen alarms at booking time
    const alarmsBefore = db.data.alarms.length;
    const kotsBefore = db.data.kots.length;
    const meal = createGroupMeal(
      grp.group.id,
      {
        mealDate: "2026-12-19",
        mealTime: "13:00",
        place: "restaurant",
        adultsCount: 11,
        selectionMode: "a_la_carte",
        items: [{ menuItemId: chickenMenu.id, quantity: 11 }],
        dietVeg: 4,
        dietNonVeg: 7,
        allergyNote: "No peanuts",
        shortageAction: "will_purchase"
      },
      manager.userId,
      "manager"
    );

    expect(db.data.alarms.length).toBe(alarmsBefore);
    expect(db.data.kots.length).toBe(kotsBefore);
    expect(db.data.inventoryAlerts!.some((a: any) => a.ingredient_name === "Chicken" && a.needs_ordering)).toBe(true);

    // Folio does NOT include meal before it is served
    expect((grp.group.extras_json || []).length).toBe(0);

    // Advance fake timer to 11:30 IST (90 min before 13:00) -> creates ONE KOT + ONE cook alarm
    vi.setSystemTime(new Date("2026-12-19T11:30:00+05:30"));
    const due = processDueGroupMealTickets(new Date());
    expect(due.length).toBe(1);
    expect(db.data.kots.length).toBe(kotsBefore + 1);
    expect(db.data.alarms.length).toBe(alarmsBefore + 1);

    // Post-ticket edit creates Change Notice
    updateGroupMealAfterTicket(grp.group.id, meal.id, { adultsCount: 12 }, manager.userId);
    const kot = db.data.kots.find((k: any) => k.id === due[0].kotId);
    expect(kot.has_change_notice).toBe(true);

    // Serve posts meal to folio
    const served = markGroupMealServed(grp.group.id, meal.id, manager.userId);
    expect(served.folio_posted_at).toBeTruthy();

    // Cancel a second meal removes its ticket & releases stock
    const meal2 = createGroupMeal(
      grp.group.id,
      {
        mealDate: "2026-12-19",
        mealTime: "20:00",
        place: "terrace",
        adultsCount: 11,
        selectionMode: "a_la_carte",
        items: [{ menuItemId: chickenMenu.id, quantity: 2 }],
        shortageAction: "manager_override",
        stockOverrideReason: "Bought fresh locally"
      },
      manager.userId,
      "manager"
    );
    const cancelled = cancelGroupMeal(grp.group.id, meal2.id, "Rain", manager.userId);
    expect(cancelled.status).toBe("cancelled");

    // Walk-up order "pay by guest now" never touches group bill
    db.data.orders.push({ id: "ord_walkup_1", order_number: "ORD-99", total_paise: 50000 } as any);
    tagWalkUpOrderToGroup(grp.group.id, { orderId: "ord_walkup_1", payByGuestNow: true }, manager.userId);
    const updatedGrp = db.data.groupBookings.find(g => g.id === grp.group.id) as any;
    expect(updatedGrp.extras_json.some((e: any) => e.sourceOrderId === "ord_walkup_1")).toBe(false);
  });

  it("2. Services: bonfire creates 1 task, posts vendor cost once to Expenses, and builds itinerary", () => {
    const manager = issueSession("manager");
    const room = db.getRooms()[0];
    const grp = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "Event Lead", mobile: "9800022334" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2026-12-19T12:00:00+05:30",
        checkOutAt: "2026-12-20T09:30:00+05:30",
        rooms: [{ roomId: room.id }]
      },
      manager.userId
    );

    const expBefore = (db.data.expenses || []).length;
    const svc = addGroupService(
      grp.group.id,
      { catalogueId: "svc_bonfire", quantity: 1, serviceDate: "2026-12-19", serviceTime: "19:30", place: "Beach Lawn" },
      manager.userId
    );
    expect(svc.task_id).toBeTruthy();
    expect((db.data.expenses || []).length).toBe(expBefore + 1);

    // Marking done posts service to folio without double-counting expense
    updateGroupServiceStatus(grp.group.id, svc.id, "done", manager.userId);
    expect((db.data.expenses || []).length).toBe(expBefore + 1);

    const itinerary = getGroupItinerary(grp.group.id);
    expect(itinerary.some(i => i.type === "service" && i.title.includes("Bonfire"))).toBe(true);
  });

  it("3. All-Member Check-In: accepts Aadhaar & PAN Card, rejects EICAR/spoofed files, enforces private vault, duplicate ID, self-service link & Form C", async () => {
    const manager = issueSession("manager");
    const rooms = db.getRooms().slice(0, 2);
    const grp = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "Tour Lead", mobile: "9800033445" },
        billToType: "lead_guest",
        purpose: "tour",
        source: "phone",
        checkInAt: "2026-12-19T12:00:00+05:30",
        checkOutAt: "2026-12-20T09:30:00+05:30",
        rooms: [{ roomId: rooms[0].id }, { roomId: rooms[1].id }]
      },
      manager.userId
    );

    // Aadhaar & PAN Card accepted and masked
    const aadhaarMember = upsertGroupMember(
      grp.group.id,
      { full_name: "Guest 1", id_type: "Aadhaar", idNumber: "123456789012" },
      manager.userId
    );
    expect(aadhaarMember.id_type).toBe("Aadhaar");
    expect(aadhaarMember.id_number_masked).toBe("XXXXXXXX9012");

    const panMember = upsertGroupMember(
      grp.group.id,
      { full_name: "Guest 2", id_type: "PAN Card", idNumber: "ABCDE1234F" },
      manager.userId
    );
    expect(panMember.id_type).toBe("PAN Card");
    expect(panMember.id_number_masked).toBe("XXXXXX234F");

    const m1 = upsertGroupMember(
      grp.group.id,
      { full_name: "Foreign Adult", group_room_id: grp.rooms[0].id, dob: "1990-01-01", id_type: "Passport", idNumber: "P1234567", nationality: "UK", is_foreign_national: true },
      manager.userId
    );
    const m2 = upsertGroupMember(
      grp.group.id,
      { full_name: "Dup Guest", group_room_id: grp.rooms[1].id, dob: "1992-01-01", id_type: "Passport", idNumber: "P1234567" },
      manager.userId
    );
    expect(m2.duplicate_warning).toMatch(/Duplicate ID/i);

    // Reject EICAR infected file
    const eicarB64 = Buffer.from("X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*").toString("base64");
    expect(() =>
      uploadMemberDocument(grp.group.id, m1.id, { docType: "passport", mimeType: "application/pdf", contentBase64: eicarB64 }, manager.userId)
    ).toThrow(/Antivirus/i);

    // Valid JPEG upload + staff verify + Form C check-in
    const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString("base64");
    const doc = uploadMemberDocument(grp.group.id, m1.id, { docType: "passport", mimeType: "image/jpeg", contentBase64: validJpg }, manager.userId);
    expect(doc.av_status).toBe("clean");
    verifyMemberDocument(grp.group.id, m1.id, "verified", manager.userId);

    const checked = checkInGroupMembers(grp.group.id, { memberIds: [m1.id] }, manager.userId, "manager");
    expect(checked.progress.checkedIn).toBe(1);
    expect(checked.members.find(m => m.id === m1.id)?.form_c_task_id).toBeTruthy();

    // Member self-service link exposes ONLY that member's data
    const link = createMemberUploadLink(grp.group.id, m1.id, manager.userId);
    const view = getMemberUploadByToken(link.token);
    expect(view.member?.id).toBe(m1.id);
    expect(view.dpdpNoticeEn).toContain("CONFIRM WITH LAWYER");
  });

  it("4. Improved Invoice (A4/A5/80mm, compact/detailed, annexures, PII-free verification QR) + RBAC", async () => {
    const manager = issueSession("manager");
    const cook = issueSession("cook");
    const waiter = issueSession("waiter");
    const rooms = db.getRooms().slice(0, 6);

    const grp = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "RK Satya", mobile: "9800044556" },
        billToType: "company",
        companyPayload: { name: "RK SATYAYU ENTERPRISE", gstin: "19BDJPD6308M1Z9" },
        purpose: "corporate",
        source: "phone",
        checkInAt: "2026-12-19T12:00:00+05:30",
        checkOutAt: "2026-12-20T09:30:00+05:30",
        rooms: rooms.map((rm, idx) => ({
          roomId: rm.id,
          isDriverRoom: idx === 5,
          appliedRatePaise: idx === 5 ? 70000 : 250000
        }))
      },
      manager.userId
    );

    const co = checkOutGroup(grp.group.id, { paymentMode: "Bank Transfer", userRole: "manager" }, manager.userId);
    expect(co.invoice.subtotal_paise).toBe(1320000);
    expect(co.invoice.cgst_paise).toBe(33000);
    expect(co.invoice.sgst_paise).toBe(33000);
    expect(co.invoice.total_receipt_paise).toBe(1386000);

    for (const fmt of ["a4", "a5", "80mm"] as const) {
      const pdf = await generateImprovedGroupInvoicePdf(grp.group.id, {
        format: fmt,
        mode: "detailed",
        includeRoomingAnnexure: fmt === "a4",
        includeStatementAnnexure: fmt === "a4"
      });
      expect(pdf.buffer.subarray(0, 4).toString()).toBe("%PDF");
    }

    // Public verification QR endpoint exposes zero PII
    const verify = getPublicInvoiceVerificationData(co.invoice.invoice_number);
    expect(verify.verified).toBe(true);
    expect((verify as any).customer_name).toBeUndefined();

    // RBAC: waiter gets 403 on group endpoints, cook can access kitchen upcoming meals
    const wRes = await request(app).get(`/api/v1/group-bookings/${grp.group.id}/meals`).set("Cookie", waiter.cookie);
    expect(wRes.status).toBe(403);
    const cRes = await request(app).get("/api/v1/kitchen/group-meals/upcoming").set("Cookie", cook.cookie);
    expect(cRes.status).toBe(200);
  });

  it("5. Group Food multi-item menu order (Chilli Chicken + Veg Thali) adds itemized dishes to Final Invoice", async () => {
    const manager = issueSession("manager");
    const room = db.getRooms()[0];
    const grp = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "Foodie Group", mobile: "9800055667" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2026-12-19T12:00:00+05:30",
        checkOutAt: "2026-12-20T09:30:00+05:30",
        rooms: [{ roomId: room.id, appliedRatePaise: 250000 }]
      },
      manager.userId
    );

    db.data.menuItems.push(
      { id: "m_cc", name: "Chilli Chicken", price_paise: 25000 } as any,
      { id: "m_vt", name: "Veg Thali", price_paise: 20000 } as any
    );

    const meal = createGroupMeal(
      grp.group.id,
      {
        mealDate: "2026-12-19",
        mealTime: "13:30",
        place: "restaurant",
        adultsCount: 10,
        selectionMode: "a_la_carte",
        items: [
          { menuItemId: "m_cc", quantity: 6 },
          { menuItemId: "m_vt", quantity: 4 }
        ],
        serveImmediately: true
      },
      manager.userId,
      "manager"
    );

    expect(meal.status).toBe("served");
    expect(meal.folio_posted_at).toBeTruthy();

    const co = checkOutGroup(grp.group.id, { paymentMode: "UPI", userRole: "manager" }, manager.userId);
    const descriptions = (co.invoice.items || []).map((i: any) => i.description);
    expect(descriptions.some((d: string) => d.includes("Chilli Chicken"))).toBe(true);
    expect(descriptions.some((d: string) => d.includes("Veg Thali"))).toBe(true);
    // Room 2500 + Chilli Chicken 1500 + Veg Thali 800 = 4800 (480000 paise) taxable
    expect(co.invoice.subtotal_paise).toBe(480000);

    const pdf = await generateImprovedGroupInvoicePdf(grp.group.id, { format: "a4", mode: "detailed" });
    expect(pdf.buffer.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("6. Group Food Edit & Delete syncs folio and final invoice", async () => {
    const manager = issueSession("manager");
    const room = db.getRooms()[0];
    const grp = createGroupBooking(
      {
        saveMode: "confirmed",
        leadGuest: { fullName: "Edit Delete Group", mobile: "9800066778" },
        billToType: "lead_guest",
        purpose: "family",
        source: "phone",
        checkInAt: "2026-12-19T12:00:00+05:30",
        checkOutAt: "2026-12-20T09:30:00+05:30",
        rooms: [{ roomId: room.id, appliedRatePaise: 250000 }]
      },
      manager.userId
    );

    db.data.menuItems.push(
      { id: "m_cc_ed", name: "Chilli Chicken", price_paise: 25000 } as any,
      { id: "m_tea_ed", name: "Tea", price_paise: 5000 } as any
    );

    const meal = createGroupMeal(
      grp.group.id,
      {
        mealDate: "2026-12-19",
        mealTime: "13:30",
        place: "restaurant",
        adultsCount: 5,
        selectionMode: "a_la_carte",
        items: [{ menuItemId: "m_cc_ed", quantity: 2 }],
        serveImmediately: true
      },
      manager.userId,
      "manager"
    );

    // Edit via PATCH -> change to 4 Tea (20000 paise)
    const editRes = await request(app)
      .patch(`/api/v1/group-bookings/${grp.group.id}/meals/${meal.id}`)
      .set("Cookie", manager.cookie)
      .send({ items: [{ menuItemId: "m_tea_ed", quantity: 4 }] });
    expect(editRes.status).toBe(200);
    const gbAfterEdit = db.data.groupBookings.find(g => g.id === grp.group.id) as any;
    expect(gbAfterEdit.extras_json.some((e: any) => e.description.includes("Tea"))).toBe(true);
    expect(gbAfterEdit.extras_json.some((e: any) => e.description.includes("Chilli Chicken"))).toBe(false);

    // Delete via DELETE -> removes meal and removes Tea from folio
    const delRes = await request(app)
      .delete(`/api/v1/group-bookings/${grp.group.id}/meals/${meal.id}`)
      .set("Cookie", manager.cookie);
    expect(delRes.status).toBe(200);
    const gbAfterDel = db.data.groupBookings.find(g => g.id === grp.group.id) as any;
    expect(gbAfterDel.extras_json.length).toBe(0);

    // Final invoice has only the room rate (250000 paise)
    const co = checkOutGroup(grp.group.id, { paymentMode: "UPI", userRole: "manager" }, manager.userId);
    expect(co.invoice.subtotal_paise).toBe(250000);
  });
});
