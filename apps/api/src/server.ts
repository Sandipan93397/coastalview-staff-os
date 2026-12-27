import { app } from "./app.js";
import { config } from "./config/env.js";
import { seedDatabase } from "./db/seed.js";
import { routingDispatcher } from "./modules/routing/routing.pgboss.js";
import { recoverDispatcherOnStartup, tickDispatcher } from "./modules/routing/routing.service.js";
import { db } from "./db/client.js";
import { closePostgresRuntimeStore, flushPostgresWrites, initPostgresRuntimeStore } from "./db/pg-store.js";
import { assertProductionSafeStartup } from "./utils/demo-users.js";
import { getReportsLockSettings } from "./modules/reports/reports-lock.service.js";
import { mailProvider } from "./modules/email/nodemailer.provider.js";
import { maskEmail } from "./modules/email/masking.util.js";
import {
  getRuntimeMetrics,
  recordIncident,
  setLastRestartReason,
  setManualSafeMode
} from "./modules/monitoring/runtime-health.service.js";

let httpServer: ReturnType<typeof app.listen> | null = null;
let shuttingDown = false;

async function gracefulExit(reason: string, code: number): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  setLastRestartReason(reason);
  console.error(`[API] Initiating graceful shutdown (${reason}, exit=${code})...`);
  try {
    if (httpServer) httpServer.close();
    db.flushSync();
    await routingDispatcher.stop().catch(() => {});
    await Promise.race([
      closePostgresRuntimeStore(db).catch(() => {}),
      new Promise<void>(resolve => setTimeout(resolve, 8500))
    ]);
  } finally {
    process.exit(code);
  }
}

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception in server:", err);
  recordIncident({
    startedAt: new Date().toISOString(),
    severity: "critical",
    component: "api_process",
    cause: `uncaughtException: ${err?.message || String(err)}`
  });
  void gracefulExit("uncaughtException", 1);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled rejection in server:", reason);
  recordIncident({
    startedAt: new Date().toISOString(),
    severity: "critical",
    component: "api_process",
    cause: `unhandledRejection: ${(reason as Error)?.message || String(reason)}`
  });
  void gracefulExit("unhandledRejection", 1);
});

async function main() {
  await initPostgresRuntimeStore(db);
  await seedDatabase(undefined);
  await flushPostgresWrites(db);
  assertProductionSafeStartup(db, { devRoleSwitcherEnabled: config.ENABLE_DEV_ROLE_SWITCHER });

  const lockCfg = getReportsLockSettings(db);
  console.log(
    `[ReportsLock] enabled=${lockCfg.enabled} ownerEmail=${lockCfg.ownerEmail ? maskEmail(lockCfg.ownerEmail) : "unset"} smtpConfigured=${mailProvider.isConfigured()} emailDryRun=${config.EMAIL_DRY_RUN}`
  );

  if (process.env.DISABLE_IN_PROCESS_WORKER !== "true") {
    await recoverDispatcherOnStartup(db);
    await routingDispatcher.start((nowMs) => tickDispatcher(db, nowMs));
  } else {
    console.log("[API] In-process worker disabled (DISABLE_IN_PROCESS_WORKER=true).");
  }

  httpServer = app.listen(config.PORT, "0.0.0.0", () => {
    console.log(`Coastal View OS API server listening on 0.0.0.0:${config.PORT} (env=${config.NODE_ENV})`);
  });

  // Memory watchdog: enter Safe Mode at 90% heap, graceful restart at 105% MAX_HEAP_MB
  const heapWatchdog = setInterval(() => {
    const metrics = getRuntimeMetrics();
    if (metrics.memory.heapUsedMb > metrics.memory.maxHeapMb * 1.05) {
      recordIncident({
        startedAt: new Date().toISOString(),
        severity: "critical",
        component: "memory_watchdog",
        cause: `Heap ${metrics.memory.heapUsedMb}MB exceeded cap ${metrics.memory.maxHeapMb}MB`
      });
      void gracefulExit("memory_limit_exceeded", 1);
    } else if (metrics.autoSafeMode) {
      setManualSafeMode(false); // autoSafeMode is already active in getRuntimeMetrics()
    }
  }, 30_000);
  if (heapWatchdog.unref) heapWatchdog.unref();

  process.on("SIGTERM", () => void gracefulExit("SIGTERM", 0));
  process.on("SIGINT", () => void gracefulExit("SIGINT", 0));
}

main().catch(err => {
  console.error("Failed to start server:", err);
  db.flushSync();
  process.exit(1);
});
