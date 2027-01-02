import { Router, Request, Response } from "express";
import { db, ReportExclusionRecord } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { ReportExclusionDTO, ReportExclusionTargetKind } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";

export const reportExclusionsRouter = Router();

const VALID_KINDS = new Set<ReportExclusionTargetKind>(["group_booking", "reservation", "invoice", "stay"]);

export function mapReportExclusionToDto(rec: ReportExclusionRecord): ReportExclusionDTO {
  return {
    id: rec.id,
    targetKind: rec.target_kind,
    targetId: rec.target_id,
    bookingReference: rec.booking_reference || null,
    partyName: rec.party_name,
    invoiceIds: rec.invoice_ids || [],
    stayIds: rec.stay_ids || [],
    groupBookingId: rec.group_booking_id || null,
    reservationId: rec.reservation_id || null,
    excludedAmountPaise: Number(rec.excluded_amount_paise || 0),
    reason: rec.reason,
    active: rec.active !== false,
    excludedByUserId: rec.excluded_by_user_id || null,
    excludedByName: rec.excluded_by_name || null,
    excludedAt: rec.excluded_at,
    restoredByUserId: rec.restored_by_user_id || null,
    restoredByName: rec.restored_by_name || null,
    restoredAt: rec.restored_at || null
  };
}

reportExclusionsRouter.post(
  "/exclude",
  requireAuth,
  requireRole(["owner", "manager"]),
  async (req: Request, res: Response) => {
    const rawKind = String(req.body?.targetKind || "").trim() as ReportExclusionTargetKind;
    const targetId = String(req.body?.targetId || "").trim();
    const reason = String(req.body?.reason || "").trim();

    if (!VALID_KINDS.has(rawKind)) {
      return res.status(400).json({ error: "Invalid exclusion targetKind. Expected group_booking, reservation, invoice, or stay." });
    }
    if (!targetId) {
      return res.status(400).json({ error: "targetId is required." });
    }
    if (reason.length < 2) {
      return res.status(400).json({ error: "Please enter a reason explaining why this checkout bill should be excluded from Total Sales & reports." });
    }

    try {
      const result = db.excludeFromReports({
        targetKind: rawKind,
        targetId,
        reason,
        userId: req.user?.id,
        userName: req.user?.fullName || req.user?.username || "Staff"
      });

      logAudit({
        userId: req.user?.id,
        action: "report_exclusion:excluded",
        entityType: rawKind,
        entityId: result.exclusion.target_id,
        reason: `${result.exclusion.reason} — Ref: ${result.exclusion.booking_reference || result.exclusion.target_id} (Removed ₹${(result.exclusion.excluded_amount_paise / 100).toFixed(2)} from reports)`
      });

      await flushPostgresWrites(db, { timeoutMs: 2500 });

      res.json({
        success: true,
        updatedExisting: result.updatedExisting,
        exclusion: mapReportExclusionToDto(result.exclusion),
        message: `Excluded ${result.exclusion.party_name} (${result.exclusion.booking_reference || targetId}) from Total Sales & financial reports.`
      });
    } catch (err: any) {
      const msg = err?.message || "Failed to exclude checkout bill from reports.";
      res.status(msg.toLowerCase().includes("not found") ? 404 : 400).json({ error: msg });
    }
  }
);

reportExclusionsRouter.post(
  "/restore",
  requireAuth,
  requireRole(["owner", "manager"]),
  async (req: Request, res: Response) => {
    const rawKind = String(req.body?.targetKind || "").trim() as ReportExclusionTargetKind;
    const targetId = String(req.body?.targetId || "").trim();
    const note = String(req.body?.note || "").trim();

    if (!VALID_KINDS.has(rawKind)) {
      return res.status(400).json({ error: "Invalid exclusion targetKind. Expected group_booking, reservation, invoice, or stay." });
    }
    if (!targetId) {
      return res.status(400).json({ error: "targetId is required." });
    }

    try {
      const result = db.restoreToReports({
        targetKind: rawKind,
        targetId,
        userId: req.user?.id,
        userName: req.user?.fullName || req.user?.username || "Staff"
      });

      const first = result.restored[0];
      logAudit({
        userId: req.user?.id,
        action: "report_exclusion:restored",
        entityType: rawKind,
        entityId: first?.target_id || targetId,
        reason: note || `Restored ${first?.party_name || targetId} (${first?.booking_reference || targetId}) into Total Sales & reports`
      });

      await flushPostgresWrites(db, { timeoutMs: 2500 });

      res.json({
        success: true,
        restored: result.restored.map(mapReportExclusionToDto),
        message: `Restored ${first?.party_name || targetId} to Total Sales & financial reports.`
      });
    } catch (err: any) {
      const msg = err?.message || "Failed to restore checkout bill to reports.";
      res.status(msg.toLowerCase().includes("not found") ? 404 : 400).json({ error: msg });
    }
  }
);
