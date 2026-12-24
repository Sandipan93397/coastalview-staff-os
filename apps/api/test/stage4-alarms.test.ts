import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Stage 4: Notifications, Atomic Claim & Alarm Engine Tests", () => {
  let waiterCookie: string[];
  let housekeepingCookie: string[];
  let managerCookie: string[];
  let receptionCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    // Waiter login
    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    waiterCookie = wRes.headers["set-cookie"];

    // Housekeeping login
    const hkRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "housekeeping@coastalview.local", password: "Staff@123456" });
    housekeepingCookie = hkRes.headers["set-cookie"];

    // Reception login
    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    receptionCookie = rRes.headers["set-cookie"];

    // Manager login
    const mUser = db.findUserByEmail("manager@coastalview.local");
    db.updateUser(mUser!.id, { totp_enabled: false });
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    managerCookie = mRes.headers["set-cookie"];
  });

  it("POST /api/v1/alarms triggers an active alarm with audit trail", async () => {
    const res = await request(app)
      .post("/api/v1/alarms")
      .set("Cookie", receptionCookie)
      .send({
        title: "Room 102 Water Bottle Request",
        description: "Guest requested 2 extra mineral water bottles",
        category: "housekeeping",
        urgency: "medium",
        targetRoles: ["housekeeping"],
        roomNumber: "102"
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.alarm.status).toBe("active");
    expect(res.body.alarm.category).toBe("housekeeping");
    expect(res.body.alarm.targetRoles).toContain("housekeeping");

    // Verify audit log
    const auditLogs = db.getAuditLogs();
    const logged = auditLogs.find(a => a.entity_id === res.body.alarm.id && a.action === "alarm:triggered");
    expect(logged).toBeDefined();
  });

  it("Role filtering: Waiter does not see housekeeping alarm, but Manager sees all", async () => {
    // Waiter checks active alarms
    const wRes = await request(app)
      .get("/api/v1/alarms/active")
      .set("Cookie", waiterCookie);
    expect(wRes.status).toBe(200);
    const waiterAlarms = wRes.body.alarms.filter((a: any) => a.title.includes("Room 102 Water Bottle"));
    expect(waiterAlarms.length).toBe(0);

    // Housekeeping checks active alarms
    const hkRes = await request(app)
      .get("/api/v1/alarms/active")
      .set("Cookie", housekeepingCookie);
    expect(hkRes.status).toBe(200);
    const hkAlarms = hkRes.body.alarms.filter((a: any) => a.title.includes("Room 102 Water Bottle"));
    expect(hkAlarms.length).toBe(1);

    // Manager checks active alarms
    const mRes = await request(app)
      .get("/api/v1/alarms/active")
      .set("Cookie", managerCookie);
    expect(mRes.status).toBe(200);
    const mAlarms = mRes.body.alarms.filter((a: any) => a.title.includes("Room 102 Water Bottle"));
    expect(mAlarms.length).toBe(1);
  });

  it("Atomic Claim Concurrency: 10 simultaneous claims yield exactly 1 winner and 9 rejections", async () => {
    // 1. Create a dining alarm targeted to waiters
    const createRes = await request(app)
      .post("/api/v1/alarms")
      .set("Cookie", receptionCookie)
      .send({
        title: "Room 107 Guest Call Bell",
        description: "Guest assistance bell pressed in Room 107",
        category: "order",
        urgency: "high",
        targetRoles: ["waiter"],
        roomNumber: "107"
      });
    const alarmId = createRes.body.alarm.id;

    // 2. Fire 10 simultaneous claim requests
    const claimPromises = Array.from({ length: 10 }, (_, i) =>
      request(app)
        .post(`/api/v1/alarms/${alarmId}/claim`)
        .set("Cookie", waiterCookie)
    );

    const results = await Promise.all(claimPromises);

    const winners = results.filter(r => r.status === 200);
    const losers = results.filter(r => r.status === 409);

    expect(winners.length).toBe(1);
    expect(losers.length).toBe(9);

    expect(winners[0].body.success).toBe(true);
    expect(winners[0].body.alarm.status).toBe("claimed");
    expect(winners[0].body.alarm.claimedByName).toBe("Amit Halder");

    // All rejected attempts identify who won the claim
    for (const rejected of losers) {
      expect(rejected.body.alreadyClaimedBy).toBe("Amit Halder");
      expect(rejected.body.error).toContain("already claimed");
    }

    // Verify DB state
    const dbAlarm = db.findAlarmById(alarmId);
    expect(dbAlarm?.status).toBe("claimed");
    expect(dbAlarm?.claimed_by_name).toBe("Amit Halder");
  });

  it("Claimed alarm cannot be claimed again", async () => {
    const alarms = db.getAlarms().filter(a => a.status === "claimed");
    const claimedAlarm = alarms[0];

    const res = await request(app)
      .post(`/api/v1/alarms/${claimedAlarm.id}/claim`)
      .set("Cookie", managerCookie);

    expect(res.status).toBe(409);
    expect(res.body.error).toContain("already claimed");
  });

  it("Escalation Engine: Unclaimed alarms escalate to Tier 2 (reception) and Tier 3 (critical manager/reception, never owner)", async () => {
    // Create an old alarm
    const alarm = db.createAlarm({
      title: "Room 201 Maintenance Leak",
      description: "AC water leakage reported",
      category: "front_desk",
      urgency: "low",
      targetRoles: ["housekeeping"],
      roomNumber: "201"
    });

    // Artificially age the alarm by 200 seconds (> 180s Tier 2 threshold)
    alarm.created_at = new Date(Date.now() - 200 * 1000).toISOString();

    const tier2Escalated = db.escalateAlarms();
    const t2 = tier2Escalated.find(a => a.id === alarm.id);
    expect(t2).toBeDefined();
    expect(t2?.escalation_level).toBe(2);
    expect(t2?.target_roles).toContain("reception");

    // Artificially age the alarm by 350 seconds (> 300s Tier 3 threshold)
    alarm.created_at = new Date(Date.now() - 350 * 1000).toISOString();

    const tier3Escalated = db.escalateAlarms();
    const t3 = tier3Escalated.find(a => a.id === alarm.id);
    expect(t3).toBeDefined();
    expect(t3?.escalation_level).toBe(3);
    expect(t3?.urgency).toBe("critical");
    expect(t3?.target_roles).toContain("manager");
    expect(t3?.target_roles).not.toContain("owner");
  });

  it("POST /api/v1/alarms/:id/resolve marks alarm resolved and logs audit trail", async () => {
    const activeAlarm = db.createAlarm({
      title: "Room 104 Towel Delivery",
      description: "Deliver 2 fresh towels",
      category: "housekeeping",
      targetRoles: ["housekeeping"]
    });

    const res = await request(app)
      .post(`/api/v1/alarms/${activeAlarm.id}/resolve`)
      .set("Cookie", housekeepingCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.alarm.status).toBe("resolved");

    const inDb = db.findAlarmById(activeAlarm.id);
    expect(inDb?.status).toBe("resolved");
    expect(inDb?.resolved_by).toBeDefined();
  });
});
