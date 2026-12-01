import { app } from "./app.js";
import { config } from "./config/env.js";
import { seedDatabase } from "./db/seed.js";
import { routingDispatcher } from "./modules/routing/routing.pgboss.js";
import { recoverDispatcherOnStartup, tickDispatcher } from "./modules/routing/routing.service.js";
import { db } from "./db/client.js";
import { closePostgresRuntimeStore, flushPostgresWrites, initPostgresRuntimeStore } from "./db/pg-store.js";
import { assertProductionSafeStartup } from "./utils/demo-users.js";

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception in server:", err);
});
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection in server:", reason);
});

async function main() {
  await initPostgresRuntimeStore(db);
  await seedDatabase(undefined);
  await flushPostgresWrites(db);
  assertProductionSafeStartup(db, { devRoleSwitcherEnabled: config.ENABLE_DEV_ROLE_SWITCHER });
  await recoverDispatcherOnStartup(db);
  await routingDispatcher.start((nowMs) => tickDispatcher(db, nowMs));

  const server = app.listen(config.PORT, "0.0.0.0", () => {
    console.log(`Coastal View OS API server listening on 0.0.0.0:${config.PORT} (env=${config.NODE_ENV})`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[API] Received ${signal}, flushing writes and shutting down...`);
    server.close();
    await routingDispatcher.stop().catch(() => {});
    await closePostgresRuntimeStore(db).catch(() => {});
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch(err => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
