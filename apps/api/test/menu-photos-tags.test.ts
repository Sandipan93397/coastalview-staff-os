import { describe, it, expect, beforeEach } from "vitest";
import request from "supertest";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("Menu Dish WebP Photos & Popular / Chef's Pick Tags", () => {
  let managerCookie: string[];
  let waiterCookie: string[];

  beforeEach(async () => {
    db.reset();
    await seedDatabase(db);
    for (const email of ["manager@coastalview.local", "waiter@coastalview.local"]) {
      const u = db.findUserByEmail(email);
      if (u) db.updateUser(u.id, { totp_enabled: false });
    }
    managerCookie = (await request(app).post("/api/v1/auth/login").send({ email: "manager@coastalview.local", password: "Manager@123456" })).headers["set-cookie"];
    waiterCookie = (await request(app).post("/api/v1/auth/login").send({ email: "waiter@coastalview.local", password: "Staff@123456" })).headers["set-cookie"];
  });

  it("uploads WebP photo, toggles Popular & Chef's pick tags, and exposes them in guest menu", async () => {
    const tea = db.getMenuItems().find(m => m.name === "Tea")!;

    // Update tags
    const tagRes = await request(app)
      .put(`/api/v1/settings/menu/items/${tea.id}`)
      .set("Cookie", managerCookie)
      .send({ isPopular: true, isChefsPick: true });
    expect(tagRes.status).toBe(200);
    expect(tagRes.body.item.isPopular).toBe(true);
    expect(tagRes.body.item.isChefsPick).toBe(true);

    // Upload tiny 1x1 WebP
    const tinyWebp = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=";
    const photoRes = await request(app)
      .post(`/api/v1/settings/menu/items/${tea.id}/photo`)
      .set("Cookie", managerCookie)
      .send({ dataUrl: tinyWebp });
    expect(photoRes.status).toBe(200);
    expect(photoRes.body.photoUrl).toContain("/api/v1/guest/menu-photos/");

    // Guest menu reflects photo & tags
    const guestMenu = await request(app).get("/api/v1/guest/menu");
    const teaGuest = guestMenu.body.items.find((i: any) => i.id === tea.id);
    expect(teaGuest.isPopular).toBe(true);
    expect(teaGuest.isChefsPick).toBe(true);
    expect(teaGuest.photoUrl).toBe(photoRes.body.photoUrl);

    // Public photo endpoint serves image/webp
    const imgRes = await request(app).get(photoRes.body.photoUrl);
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers["content-type"]).toContain("image/webp");

    // Waiter blocked from uploading
    expect(
      (await request(app).post(`/api/v1/settings/menu/items/${tea.id}/photo`).set("Cookie", waiterCookie).send({ dataUrl: tinyWebp })).status
    ).toBe(403);
  });
});
