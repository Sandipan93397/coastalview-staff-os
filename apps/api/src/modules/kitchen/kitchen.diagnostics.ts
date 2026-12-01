import { Router, Request, Response } from "express";
import { config } from "../../config/env.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { db } from "../../db/client.js";
import { getKitchenDiagnostics } from "./kitchen.service.js";

export const kitchenDiagnosticsRouter = Router();

// Development-only guard: never active in production unless ENABLE_DEV_DIAGNOSTICS === "true"
kitchenDiagnosticsRouter.use((_req: Request, res: Response, next) => {
  const enabled = config.NODE_ENV !== "production" || process.env.ENABLE_DEV_DIAGNOSTICS === "true";
  if (!enabled) {
    return res.status(404).json({ error: "Not available in production" });
  }
  next();
});

// Owner and Manager only (403 for cook, waiter, housekeeping, reception)
kitchenDiagnosticsRouter.get(
  "/kitchen-diagnostics",
  requireAuth,
  requireRole(["owner", "manager"]),
  (req: Request, res: Response) => {
    const cookId = typeof req.query.cookId === "string" ? req.query.cookId : undefined;
    const report = getKitchenDiagnostics(cookId, db, Date.now());
    res.json({ success: true, ...report });
  }
);
