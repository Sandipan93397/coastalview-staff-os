import { app } from "./app.js";
import { config } from "./config/env.js";
import { seedDatabase } from "./db/seed.js";
import { routingDispatcher } from "./modules/routing/routing.pgboss.js";
import { recoverDispatcherOnStartup, tickDispatcher } from "./modules/routing/routing.service.js";
import { db } from "./db/client.js";
import { assertProductionSafeStartup } from "./utils/demo-users.js";

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception in server:", err);
});
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection in server:", reason);
});

async function main() {
  await seedDatabase(undefined);
  assertProductionSafeStartup(db, { devRoleSwitcherEnabled: config.ENABLE_DEV_ROLE_SWITCHER });
  await recoverDispatcherOnStartup(db);
  await routingDispatcher.start((nowMs) => tickDispatcher(db, nowMs));

  app.listen(config.PORT, "0.0.0.0", () => {
    console.log(`Coastal View OS API server running on port ${config.PORT}`);
    console.log(`Health endpoint: http://192.168.0.100:${config.PORT}/health`);
  });
}

main().catch(err => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
