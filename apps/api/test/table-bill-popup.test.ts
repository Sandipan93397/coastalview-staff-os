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
});
