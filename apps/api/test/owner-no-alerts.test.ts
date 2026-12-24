import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  addSseClient,
  broadcastAlarmEvent,
  removeSseClient,
  replayEventsSince
} from "../src/modules/alarms/alarm-broadcaster.js";
import {
  shouldRingAlarmForUser,
  applyBurstAndDecisionFilter,
  clearAlarmRuleRuntimeStateForTests
} from "../src/modules/alarms/alarm-rules.service.js";
import { enqueueAndDispatchJob, setStaffShiftStatus } from "../src/modules/routing/routing.service.js";
import { updateRoutingSettings } from "../src/modules/routing/routing.settings.js";
import { routingDispatcher } from "../src/modules/routing/routing.pgboss.js";
import { ensureInventorySeeded } from "../src/modules/inventory/inventory.seed.js";
import { appendStockLedger } from "../src/modules/inventory/inventory.engine.js";
import { reconcileInventoryAlerts } from "../src/modules/inventory/inventory.alerts.js";
import { checkoutReminderEngine } from "../src/modules/reminders/checkout-reminders.service.js";

async function loginAs(email: string, password: string) {
  const res = await request(app).post("/api/v1/auth/login").send({ email, password });
  expect(res.status).toBe(200);
  return res.headers["set-cookie"] as string[];
}

describe("Owner Receives Zero Alerts Across All Channels", () => {
  let ownerCookie: string[];
  let managerCookie: string[];
  let waiterCookie: string[];
  let hkCookie: string[];

  beforeEach(async () => {
    db.reset();
    routingDispatcher.clearStateForTests();
    clearAlarmRuleRuntimeStateForTests();
    await seedDatabase(db, { forceSeedUsers: true });
    for (const u of db.getUsers()) {
      db.updateUser(u.id, { totp_enabled: false });
    }
    ownerCookie = await loginAs("owner@coastalview.local", "Owner@123456");
    managerCookie = await loginAs("manager@coastalview.local", "Manager@123456");
    waiterCookie = await loginAs("waiter@coastalview.local", "Staff@123456");
    hkCookie = await loginAs("housekeeping@coastalview.local", "Staff@123456");
    await setStaffShiftStatus("usr_manager", true, "usr_manager", db, Date.now());
  });

  it("blocks /alarms/active, /alarms/:id/verify, /alarms/call-staff, and shouldRingAlarmForUser for Owner (including emergencies)", async () => {
    // Direct alarm + emergency alarm + escalated alarm + online booking alarm
    const a1 = db.createAlarm({
      title: "General Front Desk Alert",
      description: "Test",
      category: "front_desk",
      urgency: "medium"
    });
    expect(a1.target_roles).not.toContain("owner");

    const emg = db.createAlarm({
      title: "CRITICAL FIRE EMERGENCY",
      description: "Evacuate",
      category: "emergency",
      alarmType: "emergency",
      urgency: "critical",
      targetRoles: ["manager", "owner"]
    });
    expect(emg.target_roles).toEqual(["manager"]);

    const directToOwner = db.createAlarm({
      title: "Forced Offered To Owner",
      description: "Should still be blocked",
      category: "emergency",
      urgency: "critical",
      targetRoles: ["owner"],
      offeredToUserId: "usr_owner"
    });

    expect(shouldRingAlarmForUser(a1, "usr_owner", db).allow).toBe(false);
    expect(shouldRingAlarmForUser(emg, "usr_owner", db).allow).toBe(false);
    expect(shouldRingAlarmForUser(directToOwner, "usr_owner", db).allow).toBe(false);
    expect(applyBurstAndDecisionFilter([a1, emg, directToOwner], "usr_owner", db).visibleAlarms).toEqual([]);

    // API GET /active returns 0 alarms for Owner, while Manager receives the manager alarms
    const ownerActive = await request(app).get("/api/v1/alarms/active").set("Cookie", ownerCookie);
    expect(ownerActive.status).toBe(200);
    expect(ownerActive.body.alarms).toEqual([]);
    expect(ownerActive.body.count).toBe(0);

    const mgrActive = await request(app).get("/api/v1/alarms/active").set("Cookie", managerCookie);
    expect(mgrActive.status).toBe(200);
    expect(mgrActive.body.alarms.some((x: any) => x.id === emg.id)).toBe(true);

    // API GET /:id/verify returns allowRing: false for Owner
    const ownerVerify = await request(app).get(`/api/v1/alarms/${emg.id}/verify`).set("Cookie", ownerCookie);
    expect(ownerVerify.status).toBe(200);
    expect(ownerVerify.body.allowRing).toBe(false);
    expect(ownerVerify.body.reason).toBe("owner_alerts_disabled");

    // Direct staff call targeting Owner is rejected
    const callOwner = await request(app)
      .post("/api/v1/alarms/call-staff")
      .set("Cookie", managerCookie)
      .send({ targetUserId: "usr_owner", message: "Please check" });
    expect(callOwner.status).toBe(400);

    // Owner still has view access to Alarm Log & Reports
    const logRes = await request(app).get("/api/v1/alarms/log").set("Cookie", ownerCookie);
    expect(logRes.status).toBe(200);
    expect(logRes.body.success).toBe(true);
  });

  it("never delivers alarm SSE events (live or replayed) to Owner even when targetUserIds is omitted", () => {
    const ownerFrames: string[] = [];
    const mgrFrames: string[] = [];

    const ownerClient = {
      id: "sse_owner_test",
      userId: "usr_owner",
      role: "owner",
      res: {
        writableEnded: false,
        destroyed: false,
        write: (chunk: string) => {
          ownerFrames.push(chunk);
          return true;
        }
      } as any
    };
    const mgrClient = {
      id: "sse_mgr_test",
      userId: "usr_manager",
      role: "manager",
      res: {
        writableEnded: false,
        destroyed: false,
        write: (chunk: string) => {
          mgrFrames.push(chunk);
          return true;
        }
      } as any
    };

    addSseClient(ownerClient);
    addSseClient(mgrClient);
    try {
      broadcastAlarmEvent({
        type: "alarm_created",
        alarm: {
          id: "alm_sse_untargeted",
          title: "Untargeted Broadcast",
          description: "Should never reach owner",
          category: "emergency",
          urgency: "critical",
          targetRoles: ["manager"],
          status: "active",
          escalationLevel: 1,
          createdAt: new Date().toISOString()
        }
      });

      expect(mgrFrames.some(f => f.includes("alm_sse_untargeted"))).toBe(true);
      expect(ownerFrames.some(f => f.includes("alm_sse_untargeted"))).toBe(false);

      // Replay must also skip Owner
      const replayFrames: string[] = [];
      replayEventsSince("0", {
        ...ownerClient,
        res: {
          writableEnded: false,
          destroyed: false,
          write: (chunk: string) => {
            replayFrames.push(chunk);
            return true;
          }
        } as any
      });
      expect(replayFrames.some(f => f.includes("alm_sse_untargeted"))).toBe(false);
    } finally {
      removeSseClient(ownerClient);
      removeSseClient(mgrClient);
    }
  });

  it("ignores ownerAlwaysNotify and excludes Owner from module alerts (waiter, housekeeping, inventory, online bookings, overdue checkout)", async () => {
    updateRoutingSettings({ ownerAlwaysNotify: true }, "usr_owner", db);

    const ownerFrames: string[] = [];
    const ownerClient = {
      id: "sse_owner_always",
      userId: "usr_owner",
      role: "owner",
      res: {
        writableEnded: false,
        destroyed: false,
        write: (chunk: string) => {
          ownerFrames.push(chunk);
          return true;
        }
      } as any
    };
    addSseClient(ownerClient);

    try {
      // Routing job with ownerAlwaysNotify=true must not notify Owner
      await enqueueAndDispatchJob({
        jobType: "guest_order_waiter",
        targetRole: "waiter",
        subjectType: "order",
        subjectId: "ord_no_owner_copy",
        weight: 0.3,
        metadata: { title: "Room 101 Order" }
      }, db);
      expect(ownerFrames).toHaveLength(0);

      // Waiter emergency call-manager
      const cmRes = await request(app)
        .post("/api/v1/waiter/call-manager")
        .set("Cookie", waiterCookie)
        .send({ reason: "Urgent table help", emergency: true, tableOrRoom: "Table 1" });
      expect(cmRes.status).toBe(201);

      // Housekeeping maintenance & linen request
      await request(app)
        .post("/api/v1/housekeeping/maintenance")
        .set("Cookie", hkCookie)
        .send({ roomNumber: "101", note: "AC leaking" });
      await request(app)
        .post("/api/v1/housekeeping/linen-request")
        .set("Cookie", hkCookie)
        .send({ floor: 1, items: ["Towels"] });

      // Inventory stockout
      ensureInventorySeeded(db, { seedWorkedExample: true });
      const chicken = db.data.inventoryItems!.find(i => i.code === "ing-chicken-raw")!;
      appendStockLedger(db, {
        inventory_item_id: chicken.id,
        location_id: "main_store",
        entry_type: "wastage",
        quantity_base: -100,
        cost_per_base_paise: 10,
        total_cost_paise: 1000,
        is_override: true
      });
      reconcileInventoryAlerts(db);

      // Overdue checkout >60m
      db.data.stays.push({
        id: "stay_overdue_owner_test",
        room_id: "rm_102",
        room_number: "102",
        check_in_date: "2026-12-01",
        check_out_date: "2026-12-02",
        expected_check_out_at: "2026-12-02T09:30:00+05:30",
        status: "active",
        created_at: "2026-12-01T12:00:00+05:30"
      } as any);
      await checkoutReminderEngine.processStaffAlerts("2026-12-02T11:00:00+05:30");

      // Online booking request
      db.createOnlineBookingRequest({
        roomTypeId: db.getRoomTypes()[0].id,
        checkInDate: "2026-12-10",
        checkOutDate: "2026-12-12",
        guestName: "Test Guest",
        guestPhone: "9876543210",
        source: "website"
      });

      // Verify NO alarm anywhere targets "owner" and SSE stayed empty for Owner
      const anyOwnerTarget = db.getAlarms().filter(a => (a.target_roles || []).includes("owner"));
      expect(anyOwnerTarget).toHaveLength(0);
      expect(ownerFrames).toHaveLength(0);

      const ownerActive = await request(app).get("/api/v1/alarms/active").set("Cookie", ownerCookie);
      expect(ownerActive.status).toBe(200);
      expect(ownerActive.body.alarms).toEqual([]);
    } finally {
      removeSseClient(ownerClient);
    }
  });
});
