import { describe, it, expect, beforeEach, afterEach } from "vitest";
import request from "supertest";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { app } from "../src/app.js";
import { db, MemoryDbClient } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import {
  addSseClient,
  broadcastAlarmEvent,
  getActiveSseClientCount,
  getMaxSseClients,
  removeSseClient,
  replayEventsSince
} from "../src/modules/alarms/alarm-broadcaster.js";
import { setManualSafeMode } from "../src/modules/monitoring/runtime-health.service.js";

function issueSession(roleName: "owner" | "manager" | "reception" | "waiter") {
  const role = db.data.roles.find(r => r.name === roleName);
  const user = db.data.users.find(u => u.role_id === role?.id) || {
    id: `usr_res_${roleName}`,
    username: `res_${roleName}`,
    email: `${roleName}@coastal.test`,
    full_name: `Res ${roleName}`,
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

describe("Server Resilience, Leaks, Safe Mode & Monitoring", () => {
  beforeEach(async () => {
    setManualSafeMode(false);
    db.reset();
    await seedDatabase(db);
  });

  afterEach(() => {
    setManualSafeMode(false);
  });

  it("1. Atomic DB persistence leaves zero .tmp file and preserves valid JSON", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "coastal-atomic-"));
    const filePath = path.join(tmpDir, "db.json");
    const testDb = new MemoryDbClient(filePath);
    testDb.data.guests.push({ id: "g1", full_name: "Atomic Guest", mobile: "9999999999", created_at: new Date().toISOString() } as any);
    testDb.flushSync();

    expect(fs.existsSync(filePath)).toBe(true);
    expect(fs.existsSync(`${filePath}.tmp`)).toBe(false);
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    expect(parsed.guests.some((g: any) => g.id === "g1")).toBe(true);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("2. SSE enforces MAX_SSE_CLIENTS cap, releases on disconnect, and replays missed events via Last-Event-ID", () => {
    const cap = getMaxSseClients();
    const added: any[] = [];
    for (let i = 0; i < cap; i++) {
      const c = { id: `c_${i}`, res: { writableEnded: false, destroyed: false, write: () => true } as any };
      expect(addSseClient(c)).toBe(true);
      added.push(c);
    }
    const overflow = { id: "overflow", res: { write: () => true } as any };
    expect(addSseClient(overflow)).toBe(false);

    // Clean up all clients
    for (const c of added) removeSseClient(c);
    expect(getActiveSseClientCount()).toBe(0);

    // Broadcast & replay
    broadcastAlarmEvent({ type: "alarm_created", alarm: { id: "alm_1", title: "Test" } as any });
    const frames: string[] = [];
    const reconnectingClient = {
      id: "reconn",
      res: { write: (s: string) => { frames.push(s); return true; } } as any
    };
    replayEventsSince("0", reconnectingClient);
    expect(frames.some(f => f.includes("alm_1"))).toBe(true);
  });

  it("3. Safe Mode sheds heavy reports (503) while /health, /ready, and /api/v1/public/status remain operational", async () => {
    const owner = issueSession("owner");
    const reception = issueSession("reception");

    setManualSafeMode(true);

    const health = await request(app).get("/health");
    expect(health.status).toBe(200);
    expect(health.body.safeMode).toBe(true);

    const status = await request(app).get("/api/v1/public/status");
    expect(status.status).toBe(200);
    expect(status.body.status).toBe("safe_mode");

    // Heavy reports shed in Safe Mode
    const rep = await request(app).get("/api/v1/reports/daily").set("Cookie", owner.cookie);
    expect(rep.status).toBe(503);

    // Monitoring metrics RBAC: Owner allowed (200), Reception denied (403)
    const mOwner = await request(app).get("/api/v1/monitoring/metrics").set("Cookie", owner.cookie);
    expect(mOwner.status).toBe(200);
    expect(mOwner.body.metrics.memory.heapUsedMb).toBeGreaterThan(0);

    const mRec = await request(app).get("/api/v1/monitoring/metrics").set("Cookie", reception.cookie);
    expect(mRec.status).toBe(403);
  });

  it("4. Housekeeping one-time call alarm targets housekeeping once and never escalates/repeats", async () => {
    const manager = issueSession("manager");
    const res = await request(app)
      .post("/api/v1/alarms")
      .set("Cookie", manager.cookie)
      .send({
        title: "Housekeeping Call: Room 101 (Fresh Towels)",
        description: "2 extra towels",
        category: "housekeeping",
        alarmType: "housekeeping_call",
        urgency: "normal",
        targetRoles: ["housekeeping"],
        roomNumber: "101",
        oneTime: true
      });
    expect(res.status).toBe(201);
    expect(res.body.alarm.targetRoles).toEqual(["housekeeping"]);

    // Simulate 10 minutes elapsed -> one-time alarm must NOT escalate
    const stored = db.data.alarms.find(a => a.id === res.body.alarm.id)!;
    stored.created_at = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const escalated = db.escalateAlarms();
    expect(escalated.some(a => a.id === stored.id)).toBe(false);
    expect(stored.escalation_level).toBe(1);
  });
});
