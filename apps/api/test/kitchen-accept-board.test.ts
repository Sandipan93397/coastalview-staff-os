import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { setStaffShiftStatus } from "../src/modules/routing/routing.service.js";
import { routingDispatcher } from "../src/modules/routing/routing.pgboss.js";
import { clearAlarmRuleRuntimeStateForTests } from "../src/modules/alarms/alarm-rules.service.js";

async function loginAs(identifier: string, password: string) {
  const agent = request.agent(app);
  const res = await agent.post("/api/v1/auth/login").send({ identifier, password });
  expect(res.status).toBe(200);
  return agent;
}

describe("Kitchen Accept -> Preparing Board Regression", () => {
  beforeEach(async () => {
    db.reset();
    routingDispatcher.clearStateForTests();
    clearAlarmRuleRuntimeStateForTests();
    await seedDatabase(db, { forceSeedUsers: true });

    for (const uid of ["usr_waiter", "usr_cook", "usr_cook2", "usr_manager"]) {
      await setStaffShiftStatus(uid, true, uid, db, Date.now());
    }
  });

  it("places accepted KOT (and Add-More-Items KOT) into preparingMine after claiming alarm", async () => {
    const waiterAgent = await loginAs("waiter@coastalview.local", "Staff@123456");
    const cookAgent = await loginAs("cook@coastalview.local", "Staff@123456");

    const menuItem = db.getMenuItems()[0];
    expect(menuItem).toBeDefined();

    // 1. Waiter places a table order
    const orderRes1 = await waiterAgent.post("/api/v1/orders").send({
      targetType: "table",
      tableNumber: "1",
      paymentMethod: "cash",
      items: [{ menuItemId: menuItem.id, quantity: 2 }]
    });
    expect(orderRes1.status).toBe(201);
    const kot1Id = orderRes1.body.kot?.id;
    expect(kot1Id).toBeTruthy();

    // 2. Cook receives an active alarm for this KOT and claims it via /api/v1/alarms/:id/claim
    const alarmsRes1 = await cookAgent.get("/api/v1/alarms/active");
    expect(alarmsRes1.status).toBe(200);
    const alarm1 = (alarmsRes1.body.alarms || []).find((a: any) => a.kotId === kot1Id);
    expect(alarm1).toBeDefined();

    const claimRes1 = await cookAgent.post(`/api/v1/alarms/${alarm1.id}/claim`).send({
      action: "accept",
      reason: "Accepted by staff on mobile"
    });
    expect(claimRes1.status).toBe(200);

    // 3. Kitchen board immediately shows the accepted KOT in preparingMine with load 1
    const boardRes1 = await cookAgent.get("/api/v1/kitchen/board");
    expect(boardRes1.status).toBe(200);
    expect(boardRes1.body.preparingMine.length).toBe(1);
    expect(boardRes1.body.preparingMine[0].id).toBe(kot1Id);
    expect(boardRes1.body.preparingMine[0].status).toBe("preparing");
    expect(boardRes1.body.preparingMine[0].items.length).toBeGreaterThan(0);
    expect(boardRes1.body.load.currentLoad).toBe(1);

    // 4. Waiter adds more items to the same occupied table -> creates a 2nd KOT
    const orderRes2 = await waiterAgent.post("/api/v1/orders").send({
      targetType: "table",
      tableNumber: "1",
      paymentMethod: "cash",
      items: [{ menuItemId: menuItem.id, quantity: 3 }]
    });
    expect(orderRes2.status).toBe(201);
    const kot2Id = orderRes2.body.kot?.id;
    expect(kot2Id).toBeTruthy();
    expect(kot2Id).not.toBe(kot1Id);

    const alarmsRes2 = await cookAgent.get("/api/v1/alarms/active");
    expect(alarmsRes2.status).toBe(200);
    const alarm2 = (alarmsRes2.body.alarms || []).find((a: any) => a.kotId === kot2Id);
    expect(alarm2).toBeDefined();

    const claimRes2 = await cookAgent.post(`/api/v1/alarms/${alarm2.id}/claim`).send({
      action: "accept",
      reason: "Accepted by staff on mobile"
    });
    expect(claimRes2.status).toBe(200);

    const boardRes2 = await cookAgent.get("/api/v1/kitchen/board");
    expect(boardRes2.status).toBe(200);
    expect(boardRes2.body.preparingMine.map((k: any) => k.id)).toEqual(
      expect.arrayContaining([kot1Id, kot2Id])
    );
    expect(boardRes2.body.load.currentLoad).toBe(2);
  });
});
