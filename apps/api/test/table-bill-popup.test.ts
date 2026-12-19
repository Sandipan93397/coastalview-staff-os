import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Table Request Bill Popup (Preview, Print PDF, Attach to Room & Settle)", () => {
  let managerCookie: string[];
  let waiterCookie: string[];
  let menuItemId = "";
  let occupiedRoomNumber = "";
  let vacantRoomNumber = "";

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db, { forceSeedUsers: true });

    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    const wRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "waiter@coastalview.local", password: "Staff@123456" });
    expect(wRes.status).toBe(200);
    waiterCookie = wRes.headers["set-cookie"];

    menuItemId = db.getMenuItems(false, false)[0].id;
    occupiedRoomNumber = db.getRooms().find(r => r.status === "occupied")!.room_number;
    vacantRoomNumber = db.getRooms().find(r => r.status === "available")!.room_number;
  });

  it("1. Returns KOT bill preview with occupied rooms and generates 80mm PDF", async () => {
    // Place table order on Table 1
    const ordRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "1",
        items: [{ menuItemId, quantity: 2 }]
      });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order.id;

    const prevRes = await request(app)
      .get("/api/v1/tables/1/bill-preview")
      .set("Cookie", waiterCookie);
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.order.id).toBe(orderId);
    expect(prevRes.body.items.length).toBe(1);
    expect(prevRes.body.occupiedRooms.some((r: any) => r.roomNumber === occupiedRoomNumber)).toBe(true);

    const pdfRes = await request(app)
      .get(`/api/v1/orders/${orderId}/bill-pdf?format=80mm`)
      .set("Cookie", waiterCookie);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers["content-type"]).toContain("application/pdf");

    // Verify printable/downloaded HTML contains real item names & exact exclusive totals matching bill-preview
    const previewHtmlRes = await request(app)
      .get(`/api/v1/orders/${orderId}/bill-pdf?format=80mm&output=html&splitCount=2`)
      .set("Cookie", waiterCookie);
    expect(previewHtmlRes.status).toBe(200);
    expect(previewHtmlRes.body.totalPaise).toBe(prevRes.body.order.totalPaise);
    expect(previewHtmlRes.body.subtotalPaise).toBe(prevRes.body.order.subtotalPaise);
    expect(previewHtmlRes.body.html).toContain(prevRes.body.items[0].itemName);
    expect(previewHtmlRes.body.html).not.toContain("undefined");
    expect(previewHtmlRes.body.html).toContain("Split (2 guests)");
  });

  it("2. Attaches table bill to an occupied room and frees the table", async () => {
    const prevRes = await request(app)
      .get("/api/v1/tables/1/bill-preview")
      .set("Cookie", waiterCookie);
    const orderId = prevRes.body.order.id;

    // Reject vacant room
    const badRes = await request(app)
      .post(`/api/v1/orders/${orderId}/attach-room`)
      .set("Cookie", waiterCookie)
      .send({ roomNumber: vacantRoomNumber });
    expect(badRes.status).toBe(400);

    // Attach to occupied room
    const okRes = await request(app)
      .post(`/api/v1/orders/${orderId}/attach-room`)
      .set("Cookie", waiterCookie)
      .send({ roomNumber: occupiedRoomNumber });
    expect(okRes.status).toBe(200);
    expect(okRes.body.roomNumber).toBe(occupiedRoomNumber);
    expect(okRes.body.freedTable).toBe("1");

    const updatedOrder = db.findOrderById(orderId)!;
    expect(updatedOrder.target_type).toBe("room");
    expect(updatedOrder.payment_status).toBe("charged_to_room");

    const table1 = db.getRestaurantTables().find((t: any) => t.table_number === "1")!;
    expect(table1.status).toBe("free");
  });

  it("3. Settles table bill directly with discount RBAC guard and frees the table", async () => {
    const ordRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "2",
        items: [{ menuItemId, quantity: 3 }]
      });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order.id;

    // Waiter cannot give > ₹500 discount
    const blockedDisc = await request(app)
      .post(`/api/v1/orders/${orderId}/settle`)
      .set("Cookie", waiterCookie)
      .send({ paymentMode: "cash", discountPaise: 60000, discountReason: "VIP" });
    expect(blockedDisc.status).toBe(403);

    // Manager settles via UPI
    const settleRes = await request(app)
      .post(`/api/v1/orders/${orderId}/settle`)
      .set("Cookie", managerCookie)
      .send({ paymentMode: "upi", discountPaise: 1000, discountReason: "Loyalty" });
    expect(settleRes.status).toBe(200);
    expect(settleRes.body.paymentStatus).toBe("paid_upi");
    expect(settleRes.body.freedTable).toBe("2");

    const table2 = db.getRestaurantTables().find((t: any) => t.table_number === "2")!;
    expect(table2.status).toBe("free");
  });

  it("4. Adjusts existing order item quantities (- / + / remove) and updates bill-preview and printable bill totals", async () => {
    const items = db.getMenuItems(false, false);
    const secondMenuItemId = items[1].id;

    const ordRes = await request(app)
      .post("/api/v1/orders")
      .set("Cookie", waiterCookie)
      .send({
        targetType: "table",
        tableNumber: "3",
        items: [
          { menuItemId, quantity: 3 },
          { menuItemId: secondMenuItemId, quantity: 2 }
        ]
      });
    expect(ordRes.status).toBe(201);
    const orderId = ordRes.body.order.id;

    const prevBefore = await request(app)
      .get("/api/v1/tables/3/bill-preview")
      .set("Cookie", managerCookie);
    expect(prevBefore.status).toBe(200);
    expect(prevBefore.body.items).toHaveLength(2);
    const line1 = prevBefore.body.items.find((i: any) => i.menuItemId === menuItemId);
    const line2 = prevBefore.body.items.find((i: any) => i.menuItemId === secondMenuItemId);
    expect(line1.quantity).toBe(3);
    expect(line2.quantity).toBe(2);

    // Minus line1 (3 -> 1) and Plus line2 (2 -> 4)
    const editRes = await request(app)
      .patch(`/api/v1/orders/${orderId}/items`)
      .set("Cookie", managerCookie)
      .send({
        items: [
          { orderItemId: line1.id, quantity: 1 },
          { orderItemId: line2.id, quantity: 4 }
        ]
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.success).toBe(true);

    const prevAfter = await request(app)
      .get("/api/v1/tables/3/bill-preview")
      .set("Cookie", managerCookie);
    expect(prevAfter.status).toBe(200);
    const updated1 = prevAfter.body.items.find((i: any) => i.id === line1.id);
    const updated2 = prevAfter.body.items.find((i: any) => i.id === line2.id);
    expect(updated1.quantity).toBe(1);
    expect(updated2.quantity).toBe(4);
    expect(prevAfter.body.order.totalPaise).toBe(editRes.body.order.totalPaise);

    // Remove line2 completely (qty -> 0) while keeping line1
    const removeRes = await request(app)
      .patch(`/api/v1/orders/${orderId}/items`)
      .set("Cookie", managerCookie)
      .send({
        items: [{ orderItemId: line2.id, quantity: 0 }]
      });
    expect(removeRes.status).toBe(200);

    // Cannot reduce last remaining item to 0
    const emptyBlocked = await request(app)
      .patch(`/api/v1/orders/${orderId}/items`)
      .set("Cookie", managerCookie)
      .send({
        items: [{ orderItemId: line1.id, quantity: 0 }]
      });
    expect(emptyBlocked.status).toBe(400);

    // Request bill & verify printable bill matches reduced total
    const reqBillRes = await request(app)
      .post("/api/v1/tables/3/request-bill")
      .set("Cookie", managerCookie);
    expect(reqBillRes.status).toBe(200);

    const htmlRes = await request(app)
      .get(`/api/v1/orders/${orderId}/bill-pdf?format=80mm&output=html`)
      .set("Cookie", managerCookie);
    expect(htmlRes.status).toBe(200);
    expect(htmlRes.body.totalPaise).toBe(removeRes.body.order.totalPaise);
    expect(htmlRes.body.subtotalPaise).toBe(removeRes.body.order.subtotalPaise);

    // Settle and confirm settled orders reject further item edits
    const settleRes = await request(app)
      .post(`/api/v1/orders/${orderId}/settle`)
      .set("Cookie", managerCookie)
      .send({ paymentMode: "cash" });
    expect(settleRes.status).toBe(200);
    expect(settleRes.body.totalPaise).toBe(removeRes.body.order.totalPaise);

    const afterSettleEdit = await request(app)
      .patch(`/api/v1/orders/${orderId}/items`)
      .set("Cookie", managerCookie)
      .send({ items: [{ orderItemId: line1.id, quantity: 5 }] });
    expect(afterSettleEdit.status).toBe(400);
  });
});
