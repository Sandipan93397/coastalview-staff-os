import { config } from "./config/env.js";
import { db } from "./db/client.js";
import { closePostgresRuntimeStore, flushPostgresWrites, initPostgresRuntimeStore } from "./db/pg-store.js";
import { seedDatabase } from "./db/seed.js";
import { routingDispatcher } from "./modules/routing/routing.pgboss.js";
import { recoverDispatcherOnStartup, tickDispatcher } from "./modules/routing/routing.service.js";
import { assertProductionSafeStartup } from "./utils/demo-users.js";

process.on("uncaughtException", (err) => {
  console.error("[Worker] Uncaught exception:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("[Worker] Unhandled rejection:", reason);
});

async function startWorker() {
  await initPostgresRuntimeStore(db);
  await seedDatabase(undefined);
  await flushPostgresWrites(db);
  assertProductionSafeStartup(db, { devRoleSwitcherEnabled: config.ENABLE_DEV_ROLE_SWITCHER });
  await recoverDispatcherOnStartup(db);
  await routingDispatcher.start((nowMs) => tickDispatcher(db, nowMs));
  console.log(`[Worker] Coastal View background worker started (env=${config.NODE_ENV}, pgboss=${config.ENABLE_PGBOSS})`);
}

const shutdown = async (signal: string) => {
  console.log(`[Worker] Received ${signal}, shutting down cleanly...`);
  await routingDispatcher.stop();
  await closePostgresRuntimeStore(db).catch(() => {});
  process.exit(0);
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

startWorker().catch((err) => {
  console.error("[Worker] Fatal startup error:", err);
  process.exit(1);
});
