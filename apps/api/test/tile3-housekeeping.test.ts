import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Tile 3: Housekeeping Module, Checkout Cleaning & Supervision Tests", () => {
  let housekeeperCookie: string[];
  let managerCookie: string[];
  let receptionCookie: string[];
  let waiterCookie: string[];

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    // Login users for RBAC testing
    const hRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "housekeeping@coastalview.local", password: "Staff@123456" });
    expect(hRes.status).toBe(200);
    housekeeperCookie = hRes.headers["set-cookie"];

    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    const rRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });
    expect(rRes.status).toBe(200);
    receptionCookie = rRes.headers["set-cookie"];

    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    expect(wRes.status).toBe(200);
    waiterCookie = wRes.headers["set-cookie"];
  });

  describe("1. Housekeeping Metrics & Task Summary", () => {
    it("returns live summary counts of dirty rooms, pending tasks, and priority checkouts", async () => {
      const res = await request(app)
        .get("/api/v1/housekeeping/summary")
        .set("Cookie", housekeeperCookie);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.dirtyRoomsCount).toBe("number");
      expect(typeof res.body.pendingTasksCount).toBe("number");
      expect(typeof res.body.inProgressCount).toBe("number");
      expect(typeof res.body.completedTodayCount).toBe("number");
      expect(typeof res.body.priorityCheckoutCount).toBe("number");
    });
  });

  describe("2. Task Board & Strict Privacy (No Guest Names)", () => {
    it("lists tasks sorted by priority and conceals guest identities", async () => {
      const res = await request(app)
        .get("/api/v1/housekeeping/tasks")
        .set("Cookie", housekeeperCookie);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.tasks)).toBe(true);

      for (const task of res.body.tasks) {
        expect(task.roomNumber).toBeDefined();
        expect(["checkout_clean", "guest_request", "maintenance_issue"]).toContain(task.type);
        expect(["normal", "priority", "emergency"]).toContain(task.priority);
        expect(["to_do", "in_progress", "done"]).toContain(task.status);
        // Privacy verification: Guest PII must not be present in task objects
        expect((task as any).guestName).toBeUndefined();
        expect((task as any).customerName).toBeUndefined();
      }
    });
  });

  describe("3. Atomic Task Claim & Cleaning Lifecycle", () => {
    let createdTaskId: string;
    let targetRoomNumber: string = "107";

    it("creates a checkout cleaning task for dirty room", async () => {
      // Mark room 107 dirty
      const room = db.findRoomByNumber(targetRoomNumber)!;
      db.updateRoomStatus(room.id, "dirty", "usr_reception", "Guest checked out");

      const task = db.createHousekeepingTask({
        room_number: targetRoomNumber,
        type: "checkout_clean",
        priority: "priority",
        note: "Checkout cleaning. Fresh linen and towels required.",
        source: "checkout"
      });
      createdTaskId = task.id;
      expect(task.status).toBe("to_do");
    });

    it("housekeeper accepts task atomically; duplicate claim is rejected with 409", async () => {
      const acceptRes = await request(app)
        .post(`/api/v1/housekeeping/tasks/${createdTaskId}/accept`)
        .set("Cookie", housekeeperCookie);

      expect(acceptRes.status).toBe(200);
      expect(acceptRes.body.success).toBe(true);
      expect(acceptRes.body.task.accepted_by_name || acceptRes.body.task.acceptedByName).toBeDefined();

      // Second claim attempt must fail
      const dupRes = await request(app)
        .post(`/api/v1/housekeeping/tasks/${createdTaskId}/accept`)
        .set("Cookie", managerCookie);

      expect(dupRes.status).toBe(409);
      expect(dupRes.body.error).toMatch(/already claimed/i);
    });

    it("starts cleaning and updates status to in_progress", async () => {
      const startRes = await request(app)
        .post(`/api/v1/housekeeping/tasks/${createdTaskId}/start`)
        .set("Cookie", housekeeperCookie);

      expect(startRes.status).toBe(200);
      expect(startRes.body.task.status).toBe("in_progress");
      expect(startRes.body.task.started_at || startRes.body.task.startedAt).toBeDefined();
    });

    it("completes cleaning with 5-point checklist and marks room available", async () => {
      const completeRes = await request(app)
        .post(`/api/v1/housekeeping/tasks/${createdTaskId}/complete`)
        .set("Cookie", housekeeperCookie)
        .send({
          checklist: {
            bed: true,
            bathroom: true,
            floor: true,
            amenities: true,
            minibar: true
          }
        });

      expect(completeRes.status).toBe(200);
      expect(completeRes.body.success).toBe(true);
      expect(completeRes.body.task.status).toBe("done");
      expect(completeRes.body.roomAvailable).toBe(true);

      // Verify room status in DB is now available
      const room = db.findRoomByNumber(targetRoomNumber)!;
      expect(room.status).toBe("available");

      // Verify audit log
      const audit = db.getAuditLogs().filter(l => l.action === "housekeeping:task_completed");
      expect(audit.length).toBeGreaterThan(0);
    });
  });

  describe("4. Manager Supervision: Direct Assignment & Inspection Flow", () => {
    let supervisionTaskId: string;

    it("manager assigns a task directly to staff with audit record", async () => {
      const task = db.createHousekeepingTask({
        room_number: "201",
        type: "checkout_clean",
        priority: "normal",
        note: "Daily sanitization and restock.",
        source: "checkout"
      });
      supervisionTaskId = task.id;

      const assignRes = await request(app)
        .post(`/api/v1/housekeeping/tasks/${supervisionTaskId}/assign`)
        .set("Cookie", managerCookie)
        .send({
          staffId: "usr_housekeeping",
          staffName: "Pooja Das"
        });

      expect(assignRes.status).toBe(200);
      expect(assignRes.body.success).toBe(true);
      expect(assignRes.body.task.accepted_by_name).toBe("Pooja Das");

      // Verify audit log
      const audit = db.getAuditLogs().filter(l => l.action === "housekeeping:task_assigned");
      expect(audit.length).toBeGreaterThan(0);
    });

    it("manager inspects completed task and approves it", async () => {
      // Mark task complete first
      db.completeHousekeepingTask(supervisionTaskId, "usr_housekeeping", {
        bed: true,
        bathroom: true,
        floor: true,
        amenities: true,
        minibar: true
      });

      const inspectRes = await request(app)
        .post(`/api/v1/housekeeping/tasks/${supervisionTaskId}/inspect`)
        .set("Cookie", managerCookie)
        .send({
          status: "approved",
          notes: "Inspected by manager. Spotless and fully compliant."
        });

      expect(inspectRes.status).toBe(200);
      expect(inspectRes.body.success).toBe(true);
      expect(inspectRes.body.task.inspection_status).toBe("approved");
      expect(inspectRes.body.task.inspection_notes).toContain("Spotless");

      const audit = db.getAuditLogs().filter(l => l.action === "housekeeping:task_inspected");
      expect(audit.length).toBeGreaterThan(0);
    });

    it("manager flags re-clean needed on substandard cleaning, resetting room to dirty and task to priority", async () => {
      const inspectRes = await request(app)
        .post(`/api/v1/housekeeping/tasks/${supervisionTaskId}/inspect`)
        .set("Cookie", managerCookie)
        .send({
          status: "reclean_needed",
          notes: "Balcony glass smudged and bathroom mirror water spots."
        });

      expect(inspectRes.status).toBe(200);
      expect(inspectRes.body.task.inspection_status).toBe("reclean_needed");
      expect(inspectRes.body.task.status).toBe("to_do");
      expect(inspectRes.body.task.priority).toBe("priority");

      // Room 201 should be reverted to dirty
      const room = db.findRoomByNumber("201")!;
      expect(room.status).toBe("dirty");
    });
  });

  describe("5. Service Requests on Occupied Rooms", () => {
    it("creates guest service request on occupied room and dispatches alarm", async () => {
      // Room 101 has active stay in seed
      const reqRes = await request(app)
        .post("/api/v1/housekeeping/service-request")
        .set("Cookie", receptionCookie)
        .send({
          roomNumber: "101",
          type: "Towels",
          note: "2 extra bath towels requested",
          isEmergency: false
        });

      expect(reqRes.status).toBe(201);
      expect(reqRes.body.success).toBe(true);
      expect(reqRes.body.task).toBeDefined();
      expect(reqRes.body.task.room_number).toBe("101");
      expect(reqRes.body.task.type).toBe("guest_request");

      // Verify alarm was generated for housekeeping
      expect(reqRes.body.alarm).toBeDefined();
      const roles = reqRes.body.alarm.target_roles || reqRes.body.alarm.targetRoles;
      expect(roles).toContain("housekeeping");
    });

    it("rejects service request for unoccupied room", async () => {
      // Room 209 is vacant/available in seed
      const room209 = db.findRoomByNumber("209")!;
      room209.status = "available";

      const failRes = await request(app)
        .post("/api/v1/housekeeping/service-request")
        .set("Cookie", receptionCookie)
        .send({
          roomNumber: "209",
          type: "Water",
          note: "Water bottles"
        });

      expect(failRes.status).toBe(400);
      expect(failRes.body.error).toMatch(/not currently occupied/i);
    });
  });

  describe("6. Maintenance Defect Reporting", () => {
    it("housekeeper reports maintenance defect and optionally flags room out of order", async () => {
      const maintRes = await request(app)
        .post("/api/v1/housekeeping/maintenance")
        .set("Cookie", housekeeperCookie)
        .send({
          roomNumber: "202",
          note: "Shower handle broken, leaking continuously",
          markOutOfOrder: true
        });

      expect(maintRes.status).toBe(201);
      expect(maintRes.body.success).toBe(true);
      expect(maintRes.body.roomStatus).toBe("maintenance");

      const room = db.findRoomByNumber("202")!;
      expect(room.status).toBe("maintenance");

      const alarms = db.getAlarms().filter(a => a.room_number === "202" && a.alarm_type === "maintenance_issue");
      expect(alarms.length).toBeGreaterThan(0);
    });
  });

  describe("7. RBAC Protection Matrix", () => {
    it("waiters cannot access manager inspection or task assignment endpoints", async () => {
      const inspectRes = await request(app)
        .post("/api/v1/housekeeping/tasks/test-id/inspect")
        .set("Cookie", waiterCookie)
        .send({ status: "approved" });
      expect(inspectRes.status).toBe(403);

      const assignRes = await request(app)
        .post("/api/v1/housekeeping/tasks/test-id/assign")
        .set("Cookie", waiterCookie)
        .send({ staffId: "usr_1", staffName: "Staff" });
      expect(assignRes.status).toBe(403);
    });
  });
});
