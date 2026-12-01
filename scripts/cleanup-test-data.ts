import fs from "fs";
import path from "path";
import crypto from "crypto";

const TARGET_FILES = [
  path.resolve("apps/api/coastal_view.json"),
  path.resolve("coastal_view.json")
].filter(f => fs.existsSync(f));

function isTestRecord(item: any): boolean {
  if (!item) return false;
  if (item.is_test === true || item.isTest === true) return true;

  const extRef = (item.external_reference || item.externalReference || "").toString();
  if (extRef.startsWith("PW-DESK") || extRef.startsWith("PW-MOBI") || extRef.startsWith("WEB-DEMO")) {
    return true;
  }

  const email = (item.guest_email || item.guestEmail || item.email || item.customer_email || "").toString().toLowerCase();
  if (email.endsWith("@example.com") || email.includes("example.com")) {
    return true;
  }

  const mobile = (item.guest_mobile || item.guestMobile || item.mobile || "").toString();
  if (["9830099901", "9830077702", "9876543210"].includes(mobile)) {
    // If the booking reference is from the automated playwright suite
    const ref = (item.booking_reference || item.reference || "").toString();
    if (ref.startsWith("BK-20261128-") && (extRef.startsWith("PW-") || email.includes("example.com"))) {
      return true;
    }
  }

  const name = (item.guest_name || item.guestName || item.full_name || item.customer_name || "").toString();
  if (["Ananya Mukherjee", "Vikramaditya Roy", "Priya Sharma"].includes(name) && email.includes("example.com")) {
    return true;
  }

  return false;
}

export function tagTestData(filePath: string): { taggedReservations: number; taggedRequests: number } {
  console.log(`\n[Tagging Test Data] Checking ${filePath}...`);
  const raw = fs.readFileSync(filePath, "utf-8");
  const data = JSON.parse(raw);

  let taggedReservations = 0;
  let taggedRequests = 0;

  for (const r of data.reservations || []) {
    if (isTestRecord(r)) {
      r.is_test = true;
      taggedReservations++;
    }
  }

  for (const req of data.onlineBookingRequests || []) {
    if (isTestRecord(req)) {
      req.is_test = true;
      taggedRequests++;
    }
  }

  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
  console.log(`Tagged ${taggedReservations} reservations and ${taggedRequests} online booking requests with is_test: true.`);
  return { taggedReservations, taggedRequests };
}

export function cleanupTestData(filePath: string, dryRun: boolean = true): {
  deletedReservations: number;
  deletedRequests: number;
  backupPath?: string;
} {
  console.log(`\n[Cleanup Test Data] Target file: ${filePath}`);
  console.log(`Mode: ${dryRun ? "DRY-RUN (No changes will be saved)" : "LIVE EXECUTION"}`);

  const raw = fs.readFileSync(filePath, "utf-8");
  const data = JSON.parse(raw);

  const testResIds = new Set<string>();
  const testReqIds = new Set<string>();
  const testRefs = new Set<string>();

  for (const r of data.reservations || []) {
    if (isTestRecord(r)) {
      testResIds.add(r.id);
      if (r.booking_reference) testRefs.add(r.booking_reference);
    }
  }

  for (const req of data.onlineBookingRequests || []) {
    if (isTestRecord(req)) {
      testReqIds.add(req.id);
      if (req.reference) testRefs.add(req.reference);
    }
  }

  console.log(`Found matching test records:`);
  console.log(`- Reservations: ${testResIds.size}`);
  console.log(`- Online Booking Requests: ${testReqIds.size}`);
  console.log(`- Associated References: ${Array.from(testRefs).join(", ")}`);

  if (dryRun) {
    return {
      deletedReservations: testResIds.size,
      deletedRequests: testReqIds.size
    };
  }

  // Live cleanup: create timestamped backup
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = filePath.replace(".json", `.backup-${timestamp}.json`);
  fs.writeFileSync(backupPath, raw, "utf-8");
  console.log(`Created automated safety backup at: ${backupPath}`);

  // Filter reservations and reservationRooms
  const initialRes = (data.reservations || []).length;
  data.reservations = (data.reservations || []).filter((r: any) => !testResIds.has(r.id));
  const deletedRes = initialRes - data.reservations.length;

  data.reservationRooms = (data.reservationRooms || []).filter((rr: any) => !testResIds.has(rr.reservation_id));

  // Filter online booking requests and associated children
  const initialReqs = (data.onlineBookingRequests || []).length;
  data.onlineBookingRequests = (data.onlineBookingRequests || []).filter((req: any) => !testReqIds.has(req.id));
  const deletedReqs = initialReqs - data.onlineBookingRequests.length;

  data.bookingGuests = (data.bookingGuests || []).filter((bg: any) => !testReqIds.has(bg.booking_request_id));
  data.bookingStatusHistory = (data.bookingStatusHistory || []).filter((bsh: any) => !testReqIds.has(bsh.booking_request_id));
  data.bookingMessages = (data.bookingMessages || []).filter((bm: any) => !testReqIds.has(bm.booking_request_id));
  data.preArrivalLinks = (data.preArrivalLinks || []).filter((pal: any) => !testReqIds.has(pal.booking_request_id));

  // Filter test alarms
  data.alarms = (data.alarms || []).filter((a: any) => {
    return !Array.from(testRefs).some(ref => (a.title && a.title.includes(ref)) || (a.description && a.description.includes(ref)));
  });

  // Record audit log entry
  if (!data.auditLogs) data.auditLogs = [];
  data.auditLogs.push({
    id: "aud_" + crypto.randomUUID(),
    user_id: "sys_pre_launch_sanitizer",
    action: "data:test_records_purged",
    entity_type: "system_maintenance",
    entity_id: "launch_readiness",
    reason: `Pre-launch audited purge: removed ${deletedRes} test reservations and ${deletedReqs} test online requests.`,
    after_state: JSON.stringify({ deletedReservations: deletedRes, deletedRequests: deletedReqs, backupFile: path.basename(backupPath) }),
    created_at: new Date().toISOString()
  });

  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
  console.log(`Purged ${deletedRes} reservations and ${deletedReqs} online requests.`);
  return {
    deletedReservations: deletedRes,
    deletedRequests: deletedReqs,
    backupPath
  };
}

// CLI Runner
const args = process.argv.slice(2);
const isTagOnly = args.includes("--tag-only");
const isConfirmDelete = args.includes("--confirm-delete");
const isDryRun = !isConfirmDelete && !isTagOnly;

for (const f of TARGET_FILES) {
  if (isTagOnly) {
    tagTestData(f);
  } else {
    cleanupTestData(f, isDryRun);
  }
}

