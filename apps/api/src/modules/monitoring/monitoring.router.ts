import { Router, Request, Response } from "express";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import {
  getIncidents,
  getRuntimeMetrics,
  recordIncident,
  setManualSafeMode
} from "./runtime-health.service.js";
import { checkPostgresHealth } from "../../db/pg-health.js";
import { config } from "../../config/env.js";

export const monitoringRouter = Router();
export const publicStatusRouter = Router();

// Public status endpoint (zero PII, zero secrets)
publicStatusRouter.get("/", async (_req: Request, res: Response) => {
  const metrics = getRuntimeMetrics();
  const dbOk =
    config.DATABASE_DIALECT === "postgres"
      ? (await checkPostgresHealth({ maxCacheMs: 15 * 60 * 1000 })).ok
      : true;

  res.json({
    status: !dbOk ? "degraded" : metrics.safeMode ? "safe_mode" : "operational",
    uptimeSeconds: metrics.uptimeSeconds,
    lastRestartReason: metrics.lastRestartReason,
    safeMode: metrics.safeMode,
    database: dbOk ? "connected" : "unreachable",
    workerHealthy: metrics.worker.healthy,
    incidents: getIncidents().slice(0, 20)
  });
});

// Staff Metrics & Safe-Mode Controls (Owner/Manager only)
monitoringRouter.get("/metrics", requireAuth, requireRole(["owner", "manager"]), (_req: Request, res: Response) => {
  res.json({ success: true, metrics: getRuntimeMetrics() });
});

monitoringRouter.post("/safe-mode", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const enabled = Boolean(req.body?.enabled);
  setManualSafeMode(enabled);
  if (enabled) {
    recordIncident({
      startedAt: new Date().toISOString(),
      severity: "warning",
      component: "safe_mode",
      cause: `Manual Safe Mode enabled by ${(req as any).user?.username || "manager"}`
    });
  }
  res.json({ success: true, safeMode: enabled });
});
