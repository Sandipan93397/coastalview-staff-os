import { config } from "./config/env.js";
import { db } from "./db/client.js";
import { closePostgresRuntimeStore, flushPostgresWrites, initPostgresRuntimeStore } from "./db/pg-store.js";
import { seedDatabase } from "./db/seed.js";
import { routingDispatcher } from "./modules/routing/routing.pgboss.js";
import { recoverDispatcherOnStartup, tickDispatcher } from "./modules/routing/routing.service.js";
import { assertProductionSafeStartup } from "./utils/demo-users.js";
import { recordWorkerHeartbeat } from "./modules/monitoring/runtime-health.service.js";

let shuttingDown = false;

async function shutdown(signal: string, code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Worker] Received ${signal}, shutting down cleanly...`);
  db.flushSync();
  await routingDispatcher.stop().catch(() => {});
  await Promise.race([
    closePostgresRuntimeStore(db).catch(() => {}),
    new Promise<void>(resolve => setTimeout(resolve, 3000))
  ]);
  process.exit(code);
}

process.on("uncaughtException", (err) => {
  console.error("[Worker] Uncaught exception:", err);
  void shutdown("uncaughtException", 1);
});

process.on("unhandledRejection", (reason) => {
  console.error("[Worker] Unhandled rejection:", reason);
  void shutdown("unhandledRejection", 1);
});

async function startWorker() {
  await initPostgresRuntimeStore(db);
  await seedDatabase(undefined);
  await flushPostgresWrites(db);
  assertProductionSafeStartup(db, { devRoleSwitcherEnabled: config.ENABLE_DEV_ROLE_SWITCHER });
  await recoverDispatcherOnStartup(db);
  await routingDispatcher.start(async (nowMs) => {
    recordWorkerHeartbeat();
    await tickDispatcher(db, nowMs);
  });
  recordWorkerHeartbeat();
  const hbTimer = setInterval(() => recordWorkerHeartbeat(), 15_000);
  if (hbTimer.unref) hbTimer.unref();
  console.log(`[Worker] Coastal View background worker started (env=${config.NODE_ENV}, pgboss=${config.ENABLE_PGBOSS})`);
}

process.on("SIGTERM", () => void shutdown("SIGTERM", 0));
process.on("SIGINT", () => void shutdown("SIGINT", 0));

startWorker().catch((err) => {
  console.error("[Worker] Fatal startup error:", err);
  db.flushSync();
  process.exit(1);
});
