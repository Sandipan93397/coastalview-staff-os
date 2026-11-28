import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requirePermission } from "../../middleware/auth.js";
import { PermissionCode } from "@coastal-view/shared";

export const auditRouter = Router();

// Audit log viewer (Manager/Owner only)
auditRouter.get("/", requireAuth, requirePermission(PermissionCode.AUDIT_VIEW), (req: Request, res: Response) => {
  const logs = db.getAuditLogs(100);
  res.json({ logs });
});
