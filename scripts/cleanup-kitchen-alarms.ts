/**
 * Guarded, audited cleanup script for apps/api/coastal_view.dev.json ONLY.
 *
 * SAFETY GUARDRAILS (Changes A & B):
 * - Touches ONLY apps/api/coastal_view.dev.json.
 * - NEVER reads or writes coastal_view.json (tracked in git).
 * - Defaults to --dry-run (makes ZERO changes).
 * - --apply creates a timestamped backup BEFORE writing, and records an auditLogs entry.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";

const DEV_DB_PATH = path.resolve(process.cwd(), "apps/api/coastal_view.dev.json");

function assertSafeTarget(targetPath: string) {
  const base = path.basename(targetPath).toLowerCase();
  if (base !== "coastal_view.dev.json") {
    throw new Error(`REFUSED: Cleanup script may ONLY operate on coastal_view.dev.json, not ${targetPath}`);
  }
}

function toIst(iso?: string | null): string {
  if (!iso) return "";
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return "";
  return new Date(ms + 330 * 60 * 1000).toISOString().replace("T", " ").slice(0, 19) + " IST";
}

function main() {
  const args = process.argv.slice(2);
  const applyMode = args.includes("--apply");
  const cancelRoom102TestOrders = args.includes("--cancel-room-102-tests");

  assertSafeTarget(DEV_DB_PATH);
  if (!fs.existsSync(DEV_DB_PATH)) {
    throw new Error(`Dev DB file not found: ${DEV_DB_PATH}`);
  }

  const raw = fs.readFileSync(DEV_DB_PATH, "utf8");
  const db = JSON.parse(raw);

  const users = new Map<string, string>((db.users || []).map((u: any) => [u.id, u.full_name]));
  const itemsByOrder = new Map<string, any[]>();
  for (const oi of db.orderItems || []) {
    const arr = itemsByOrder.get(oi.order_id) || [];
    arr.push(oi);
    itemsByOrder.set(oi.order_id, arr);
  }

  const kotsByOrder = new Map<string, any>((db.kots || []).map((k: any) => [k.order_id, k]));

  // 1. Identify existing orders without KOTs (including Room 102 orders)
  const ordersMissingKots = (db.orders || []).filter(
    (o: any) =>
      o.type !== "room_items" &&
      !["pending_approval", "new", "on_hold", "cancelled", "rejected", "delivered", "settled"].includes(o.status) &&
      !kotsByOrder.has(o.id)
  );

  // 2. Identify orphan workQueue kitchen jobs (no KOT or closed order)
  const orphanWorkQueueJobs = (db.workQueue || []).filter((j: any) => {
    if (j.job_type !== "kitchen_ticket" || !["queued", "offered", "assigned"].includes(j.status)) return false;
    const hasKot = (db.kots || []).some((k: any) => k.id === j.subject_id || k.order_id === j.subject_id);
    const ord = (db.orders || []).find((o: any) => o.id === j.subject_id || o.id === j.metadata?.orderId);
    const orderClosed = ord && ["cancelled", "rejected", "delivered", "settled"].includes(ord.status);
    return !hasKot || orderClosed || cancelRoom102TestOrders;
  });

  // 3. Identify orphan/expired offers & orphan active kitchen assignments
  const orphanOffers = (db.jobOffers || []).filter((o: any) => {
    if (o.status !== "offered") return false;
    const job = (db.workQueue || []).find((j: any) => j.id === o.job_id);
    if (!job || ["completed", "cancelled"].includes(job.status)) return true;
    return orphanWorkQueueJobs.some((oj: any) => oj.id === job.id);
  });

  const orphanAssignments = (db.jobAssignments || []).filter((a: any) => {
    if (a.status !== "active" || a.job_type !== "kitchen_ticket") return false;
    const hasKot = (db.kots || []).some((k: any) => k.id === a.subject_id || k.order_id === a.subject_id);
    return !hasKot || cancelRoom102TestOrders;
  });

  // 4. Identify test alarms & stale/unnecessary alarms linked to missing KOTs or test runs
  const staleOrTestAlarms = (db.alarms || []).filter((a: any) => {
    if (a.is_test || a.title?.toLowerCase().includes("test alarm")) return true;
    if (a.alarm_type === "order_for_kitchen" && a.order_id && !kotsByOrder.has(a.order_id)) return true;
    if (a.title?.startsWith("Waiting for a free cook") || a.title?.startsWith("ESCALATED")) {
      return ordersMissingKots.length > 0 && (db.kots || []).length === 0;
    }
    return false;
  });

  const summary = {
    mode: applyMode ? "APPLY" : "DRY-RUN (no files modified)",
    targetFile: DEV_DB_PATH,
    ordersMissingKots: ordersMissingKots.map((o: any) => ({
      id: o.id,
      orderNumber: o.order_number,
      room: o.room_number,
      status: o.status,
      createdAtIst: toIst(o.created_at),
      createdBy: users.get(o.created_by) || o.created_by,
      items: (itemsByOrder.get(o.id) || []).map((i: any) => `${i.quantity}x ${i.item_name}`)
    })),
    orphanWorkQueueJobs: orphanWorkQueueJobs.map((j: any) => ({
      id: j.id,
      status: j.status,
      subjectId: j.subject_id,
      title: j.metadata?.title
    })),
    orphanOffers: orphanOffers.map((o: any) => ({ id: o.id, user: users.get(o.user_id) || o.user_id, status: o.status })),
    orphanAssignments: orphanAssignments.map((a: any) => ({
      id: a.id,
      user: users.get(a.user_id) || a.user_id,
      subjectId: a.subject_id,
      title: a.title
    })),
    staleOrTestAlarms: staleOrTestAlarms.map((a: any) => ({
      id: a.id,
      title: a.title,
      status: a.status,
      urgency: a.urgency,
      createdAtIst: toIst(a.created_at)
    }))
  };

  console.log(JSON.stringify(summary, null, 2));

  if (!applyMode) {
    console.log("\nDry-run complete. Re-run with --apply (and optionally --cancel-room-102-tests) after user confirmation.");
    return;
  }

  // Backup before modifying coastal_view.dev.json
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = DEV_DB_PATH.replace(/\.json$/, `.backup.${stamp}.json`);
  fs.writeFileSync(backupPath, raw, "utf8");
  console.log(`Backup written to: ${backupPath}`);

  const nowIso = new Date().toISOString();
  const jobIdsToRemove = new Set(orphanWorkQueueJobs.map((j: any) => j.id));
  const offerIdsToRemove = new Set(orphanOffers.map((o: any) => o.id));
  const asgnIdsToRemove = new Set(orphanAssignments.map((a: any) => a.id));
  const alarmIdsToRemove = new Set(staleOrTestAlarms.map((a: any) => a.id));

  if (cancelRoom102TestOrders) {
    for (const o of db.orders || []) {
      if (ordersMissingKots.some((mo: any) => mo.id === o.id)) {
        o.status = "cancelled";
        o.cancel_reason = "Cancelled stale dev test order during kitchen cleanup";
        o.updated_at = nowIso;
      }
    }
    const cancelledOrderIds = new Set(ordersMissingKots.map((o: any) => o.id));
    db.folioCharges = (db.folioCharges || []).filter((fc: any) => !cancelledOrderIds.has(fc.order_id));
  }

  db.workQueue = (db.workQueue || []).filter((j: any) => !jobIdsToRemove.has(j.id));
  db.jobOffers = (db.jobOffers || []).filter((o: any) => !offerIdsToRemove.has(o.id) && !jobIdsToRemove.has(o.job_id));
  db.jobAssignments = (db.jobAssignments || []).filter((a: any) => !asgnIdsToRemove.has(a.id));
  db.alarms = (db.alarms || []).filter((a: any) => !alarmIdsToRemove.has(a.id));
  db.alarmEvents = (db.alarmEvents || []).filter((e: any) => !alarmIdsToRemove.has(e.alarm_id));
  db.alarmDeliveries = (db.alarmDeliveries || []).filter((d: any) => !alarmIdsToRemove.has(d.alarm_id));

  // Recompute staffLoads cleanly from remaining active assignments
  for (const loadRec of db.staffLoads || []) {
    const active = (db.jobAssignments || []).filter((a: any) => a.user_id === loadRec.user_id && a.status === "active");
    loadRec.active_job_count = active.length;
    loadRec.current_load = Number(active.reduce((s: number, a: any) => s + (Number(a.weight) || 0), 0).toFixed(2));
    loadRec.updated_at = nowIso;
  }

  db.auditLogs = db.auditLogs || [];
  db.auditLogs.push({
    id: "aud_" + crypto.randomUUID(),
    user_id: "usr_owner",
    action: "maintenance:kitchen_alarm_cleanup",
    entity_type: "dev_database",
    entity_id: "coastal_view.dev.json",
    after_state: {
      removedJobs: jobIdsToRemove.size,
      removedOffers: offerIdsToRemove.size,
      removedAssignments: asgnIdsToRemove.size,
      removedAlarms: alarmIdsToRemove.size,
      cancelledRoom102Orders: cancelRoom102TestOrders ? ordersMissingKots.length : 0,
      backupPath
    },
    created_at: nowIso
  });

  fs.writeFileSync(DEV_DB_PATH, JSON.stringify(db, null, 2), "utf8");
  console.log("Cleanup applied successfully.");
}

main();
