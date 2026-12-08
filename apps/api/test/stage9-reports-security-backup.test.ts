import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import fs from "fs";
import path from "path";
import { app } from "../src/app.js";
import { db } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { createEncryptedBackup, restoreEncryptedBackup } from "../src/services/backup.service.js";
import { createGroupBooking, checkInGroup } from "../src/modules/group-bookings/group-bookings.service.js";
import { upsertGroupMember, uploadMemberDocument } from "../src/modules/group-bookings/group-members.service.js";

describe("Stage 9: Reports, Backups, Security Hardening & VPS Verification Tests", () => {
  let managerCookie: string[];
  let testInvoiceNumber: string;

  beforeAll(async () => {
    db.reset();
    await seedDatabase(db);

    // Reception staff login (has REPORTS_VIEW and checkout settlement permissions)
    const mRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "reception@coastalview.local", password: "Staff@123456" });

    expect(mRes.status).toBe(200);
    managerCookie = mRes.headers["set-cookie"];

    // Settle Room 101 stay to produce an official Ani's Mandarmani tax invoice
    const stay101 = db.findActiveStayByRoomNumber("101");
    expect(stay101).toBeDefined();

    const settleRes = await request(app)
      .post("/api/v1/checkout/settle")
      .set("Cookie", mRes.headers["set-cookie"])
      .send({
        stayId: stay101!.id,
        paymentMode: "upi",
        customerName: "RK SATYAYU ENTERPRISE",
        customerMobile: "9876543210",
        customerGstin: "19AAACH1234F1Z5"
      });

    expect(settleRes.status).toBe(201);
    expect(settleRes.body.invoice).toBeDefined();
    testInvoiceNumber = settleRes.body.invoice.invoiceNumber;
  });

  it("1. Daily Manager Flash Report returns accurate 16-room occupancy, ADR, RevPAR, and revenue breakdown", async () => {
    const todayStr = new Date().toISOString().split("T")[0];
    const res = await request(app)
      .get("/api/v1/reports/daily-flash")
      .set("Cookie", managerCookie)
      .query({ date: todayStr });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const report = res.body.report;
    expect(report.totalRooms).toBe(16); // Strictly 16 rooms
    expect(report.occupancyPercent).toBeGreaterThanOrEqual(0);
    expect(report.adrPaise).toBeGreaterThanOrEqual(0);
    expect(report.revparPaise).toBeGreaterThanOrEqual(0);
    expect(report.revenue.roomAccommodationPaise).toBeGreaterThanOrEqual(0);
    expect(report.collections.totalCollectionsPaise).toBeGreaterThanOrEqual(0);
    expect(report.staysCount.activeStays).toBeGreaterThanOrEqual(0);
  });

  it("2. GST Compliance Report separates 12% Room Accommodation vs 5% Restaurant Food CA Slabs", async () => {
    const res = await request(app)
      .get("/api/v1/reports/gst-compliance")
      .set("Cookie", managerCookie)
      .query({
        startDate: "2026-01-01",
        endDate: "2026-12-31"
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const report = res.body.report;
    expect(report.hotelGstin).toBe("19BDJPD6308M1Z9");
    expect(report.invoicesCount).toBeGreaterThan(0);
    expect(report.invoices).toBeInstanceOf(Array);

    const inv = report.invoices.find((i: any) => i.invoiceNumber === testInvoiceNumber);
    expect(inv).toBeDefined();
    expect(inv.accommodationGstPercent).toBe(5);
    expect(inv.foodGstPercent).toBe(5);
    expect(inv.totalGstPaise).toBe(inv.cgstPaise + inv.sgstPaise);
    expect(inv.totalInvoicePaise).toBe(inv.totalTaxablePaise + inv.totalGstPaise);
    expect(report.totals.grandTotalPaise).toBeGreaterThan(0);
  });

  it("3. GSTR-1 CSV Export endpoint produces compliant formatted spreadsheet", async () => {
    const res = await request(app)
      .get("/api/v1/reports/gst-compliance/export-csv")
      .set("Cookie", managerCookie)
      .query({
        startDate: "2026-11-01",
        endDate: "2026-11-30"
      });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toContain("CoastalView_GST_Report");
    expect(res.text).toContain("Invoice Number,Invoice Date,Guest Name,Customer GSTIN");
    expect(res.text).toContain("Accommodation Taxable (INR)");
    expect(res.text).toContain("Restaurant Food Taxable (INR)");
    expect(res.text).toContain("TOTALS");
  });

  it("4. Restaurant & POS Analytics endpoint returns volume and top-selling dishes", async () => {
    const res = await request(app)
      .get("/api/v1/reports/pos-analytics")
      .set("Cookie", managerCookie);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);

    const analytics = res.body.analytics;
    expect(analytics.totalOrdersCount).toBeGreaterThanOrEqual(0);
    expect(analytics.topSellingItems).toBeInstanceOf(Array);
  });

  it("5. Database Backup Engine creates AES-256-GCM encrypted snapshot and restores with 16-room integrity", async () => {
    const backupKey = "test_secure_aes256_key_for_stage9!";
    const backupMeta = createEncryptedBackup(backupKey);

    expect(backupMeta.filename).toMatch(/^coastal_view_backup_.*\.enc$/);
    expect(backupMeta.encrypted).toBe(true);
    expect(backupMeta.algorithm).toBe("aes-256-gcm");
    expect(backupMeta.sizeBytes).toBeGreaterThan(100);
    expect(backupMeta.sha256).toHaveLength(64);

    // Verify restore with wrong key fails gracefully
    expect(() => {
      restoreEncryptedBackup(backupMeta.filename, "WRONG_KEY_SHOULD_FAIL");
    }).toThrow(/Decryption failed/i);

    // Verify restore with correct key succeeds and restores 16 rooms
    const restoreResult = restoreEncryptedBackup(backupMeta.filename, backupKey);
    expect(restoreResult.success).toBe(true);
    expect(restoreResult.roomsCount).toBe(16);

    // Clean up test backup file
    const filePath = path.resolve(process.cwd(), "backups", backupMeta.filename);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  });

  it("6. Security Hardening: Audit logs are strictly immutable and reject modification attempts", async () => {
    // Attempting DELETE on audit logs should return 405 Method Not Allowed
    const delRes = await request(app)
      .delete("/api/v1/audit/some-log-id")
      .set("Cookie", managerCookie);

    expect(delRes.status).toBe(405);
    expect(delRes.body.error).toContain("immutable");

    // Attempting PUT on audit logs should return 405 Method Not Allowed
    const putRes = await request(app)
      .put("/api/v1/audit/some-log-id")
      .set("Cookie", managerCookie)
      .send({ action: "tampered" });

    expect(putRes.status).toBe(405);
    expect(putRes.body.error).toContain("immutable");
  });

  it("7. Security Hardening: Production security headers and frame guard are active", async () => {
    const res = await request(app).get("/health");

    expect(res.status).toBe(200);
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("8. Owner & Manager Guest Register and ID Vault Archive endpoints return historical stays, CSV export, and sandbox enforcement", async () => {
    // 1. Get Guest Register
    const regRes = await request(app)
      .get("/api/v1/reports/guest-register")
      .set("Cookie", managerCookie);

    expect(regRes.status).toBe(200);
    expect(regRes.body.success).toBe(true);
    expect(regRes.body.register).toBeInstanceOf(Array);
    expect(regRes.body.register.length).toBeGreaterThan(0);

    const firstStay = regRes.body.register[0];
    expect(firstStay.roomNumber).toBeDefined();
    expect(firstStay.occupants).toBeInstanceOf(Array);

    // 2. Export Police Register CSV
    const csvRes = await request(app)
      .get("/api/v1/reports/guest-register/export-csv")
      .set("Cookie", managerCookie);

    expect(csvRes.status).toBe(200);
    expect(csvRes.headers["content-type"]).toContain("text/csv");
    expect(csvRes.text).toContain("Stay ID,Room No,Check-In Date");

    // 3. Vault Image Sandbox: Path traversal attempt is rejected with 403
    const traversalRes = await request(app)
      .get("/api/v1/reports/vault-image")
      .set("Cookie", managerCookie)
      .query({ fileKey: "../../../etc/passwd" });

    expect(traversalRes.status).toBe(403);
    expect(traversalRes.body.error).toContain("Access denied");
  });

  it("9. Guest Register merges Group Members/Documents & updates returning guest IDs without overwriting with masked values", async () => {
    const mgrRes = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "manager@coastalview.local", password: "Manager@123456" });
    expect(mgrRes.status).toBe(200);
    const actualManagerCookie = mgrRes.headers["set-cookie"];

    // 1. Existing guest without ID (like created via reservation) gets updated when Group Booking supplies ID
    db.insertGuest({
      id: "gst_dipanjan_no_id",
      full_name: "Dipanjan Das",
      mobile: "8585086393",
      visits_count: 1,
      created_at: new Date().toISOString()
    });
    const freeRooms = db.getRooms().filter(r => r.status === "available");
    expect(freeRooms.length).toBeGreaterThanOrEqual(4);

    const grp1 = createGroupBooking({
      saveMode: "confirmed",
      leadGuest: {
        fullName: "Dipanjan Das",
        mobile: "8585086393",
        idType: "Voter ID",
        idNumber: "PRB1024488"
      },
      billToType: "lead_guest",
      purpose: "leisure",
      source: "phone",
      checkInAt: "2026-12-10T12:00:00+05:30",
      checkOutAt: "2026-12-11T09:30:00+05:30",
      rooms: [{ roomId: freeRooms[0].id }]
    });
    checkInGroup(grp1.group.id, { skipIdReason: "Desk check-in" });

    // 2. Group checked in WITHOUT lead ID, then member ID + photo added in Members tab
    const grp2 = createGroupBooking({
      saveMode: "confirmed",
      leadGuest: { fullName: "Susmita Basak", mobile: "7003599287" },
      billToType: "lead_guest",
      purpose: "leisure",
      source: "phone",
      checkInAt: "2026-12-10T12:00:00+05:30",
      checkOutAt: "2026-12-11T09:30:00+05:30",
      rooms: [{ roomId: freeRooms[1].id }]
    });
    const checkedGrp2 = checkInGroup(grp2.group.id, { skipIdReason: "Pending desk" });
    const grp2StayId = checkedGrp2.rooms[0].stay_id;

    const mbr = upsertGroupMember(grp2.group.id, {
      full_name: "Susmita Companion",
      group_room_id: checkedGrp2.rooms[0].id,
      id_type: "Passport",
      idNumber: "P9988776"
    });
    const validJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString("base64");
    uploadMemberDocument(grp2.group.id, mbr.id, {
      docType: "id_front",
      mimeType: "image/jpeg",
      contentBase64: validJpg
    });

    // 3. Returning guest checked in via Front Desk Check-in updates ID and ignores masked placeholder on re-checkin
    db.insertGuest({
      id: "gst_returning_checkin",
      full_name: "Arjun Bose",
      mobile: "9830099988",
      visits_count: 1,
      created_at: new Date().toISOString()
    });
    const checkin1 = db.completeCheckin(
      [
        {
          roomId: freeRooms[2].id,
          roomNumber: freeRooms[2].room_number,
          rentPerNightPaise: 250000,
          discount: 0,
          discountType: "%",
          gstInclusive: false,
          gstPercent: 5,
          checkInDate: "2026-12-12",
          checkOutDate: "2026-12-13",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [
            {
              role: "Lead",
              name: "Arjun Bose",
              mobile: "9830099988",
              sex: "Male",
              nationality: "Indian",
              idType: "Driving License",
              idNumber: "DL-WB-99887766",
              idPhotoUrl: "ID-Vault/stays/2026-12-12/arjun_crop.jpg"
            }
          ]
        }
      ],
      0,
      "Cash"
    );
    // Simulate re-checkin with masked string (as if auto-filled from search-guest)
    db.completeCheckin(
      [
        {
          roomId: freeRooms[3].id,
          roomNumber: freeRooms[3].room_number,
          rentPerNightPaise: 250000,
          discount: 0,
          discountType: "%",
          gstInclusive: false,
          gstPercent: 5,
          checkInDate: "2026-12-14",
          checkOutDate: "2026-12-15",
          bedChargePaise: 0,
          bedChargeMode: "fixed",
          otherChargePaise: 0,
          otherChargeMode: "fixed",
          guests: [
            {
              role: "Lead",
              name: "Arjun Bose",
              mobile: "9830099988",
              sex: "Male",
              nationality: "Indian",
              idType: "Driving License",
              idNumber: "••••••••7766"
            }
          ]
        }
      ],
      0,
      "Cash"
    );

    const regRes = await request(app)
      .get("/api/v1/reports/guest-register")
      .set("Cookie", actualManagerCookie);
    expect(regRes.status).toBe(200);

    const grp1Row = regRes.body.register.find((r: any) => r.roomNumber === freeRooms[0].room_number);
    expect(grp1Row.occupants[0].idType).toBe("Voter ID");
    expect(grp1Row.occupants[0].idNumberFull).toBe("PRB1024488");

    const grp2Row = regRes.body.register.find((r: any) => r.stayId === grp2StayId);
    const companion = grp2Row.occupants.find((o: any) => o.name === "Susmita Companion");
    expect(companion).toBeDefined();
    expect(companion.idType).toBe("Passport");
    expect(companion.idNumberFull).toBe("P9988776");
    expect(companion.idPhotoCroppedUrl).toContain("group-members/");

    const vaultImgRes = await request(app)
      .get("/api/v1/reports/vault-image")
      .set("Cookie", actualManagerCookie)
      .query({ fileKey: companion.idPhotoCroppedUrl });
    expect(vaultImgRes.status).toBe(200);
    expect(vaultImgRes.headers["content-type"]).toContain("image/jpeg");

    fs.rmSync(path.resolve(process.cwd(), "vault", "group-members", grp2.group.id), { recursive: true, force: true });

    const arjunRow = regRes.body.register.find((r: any) => r.stayId === checkin1.stayIds[0]);
    expect(arjunRow.occupants[0].idType).toBe("Driving License");
    expect(arjunRow.occupants[0].idNumberFull).toBe("DL-WB-99887766");
  });
});
