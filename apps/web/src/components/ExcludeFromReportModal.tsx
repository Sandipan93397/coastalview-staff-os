import React, { useEffect, useState } from "react";
import { formatPaiseToINR, ReportExclusionTargetKind } from "@coastal-view/shared";
import { EyeOff, RotateCcw } from "lucide-react";
import { Dialog } from "./ui/Dialog";
import { Button } from "./ui/Button";

export interface ExcludeFromReportTarget {
  mode: "exclude" | "restore";
  targetKind: ReportExclusionTargetKind;
  targetId: string;
  partyName: string;
  referenceLabel?: string | null;
  amountPaise?: number | null;
  existingReason?: string | null;
}

interface ExcludeFromReportModalProps {
  target: ExcludeFromReportTarget | null;
  onClose: () => void;
  onCompleted: (data: any, target: ExcludeFromReportTarget) => void | Promise<void>;
}

const QUICK_EXCLUSION_REASONS = [
  "Owner / family complimentary stay",
  "Test or training checkout entry",
  "Guest cancelled / did not stay after checkout",
  "Non-reportable internal settlement"
];

export const ExcludeFromReportModal: React.FC<ExcludeFromReportModalProps> = ({
  target,
  onClose,
  onCompleted
}) => {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (target) {
      setReason("");
      setNote("");
      setError(null);
      setSubmitting(false);
    }
  }, [target?.targetId, target?.targetKind, target?.mode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;

    if (target.mode === "exclude" && reason.trim().length < 2) {
      setError("Please enter why this checkout bill should be excluded from report totals.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const endpoint =
        target.mode === "exclude"
          ? "/api/v1/report-exclusions/exclude"
          : "/api/v1/report-exclusions/restore";
      const body =
        target.mode === "exclude"
          ? {
              targetKind: target.targetKind,
              targetId: target.targetId,
              reason: reason.trim()
            }
          : {
              targetKind: target.targetKind,
              targetId: target.targetId,
              note: note.trim() || undefined
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to update report exclusion.");
        return;
      }

      const completedTarget = target;
      await onCompleted(data, completedTarget);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to update report exclusion.");
    } finally {
      setSubmitting(false);
    }
  };

  const isRestore = target?.mode === "restore";
  const title = isRestore
    ? "↩️ Restore Bill to Report Totals"
    : "🚫 Not Include in Report Total";

  return (
    <Dialog isOpen={Boolean(target)} onClose={() => !submitting && onClose()} title={title}>
      {target && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {!isRestore ? (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-1.5">
              <div className="font-bold flex items-center gap-1.5 text-amber-900">
                <EyeOff className="w-4 h-4 text-amber-700" />
                Remove {target.partyName}
                {target.referenceLabel ? ` (${target.referenceLabel})` : ""} from Total Sales &amp; Reports
              </div>
              {target.amountPaise !== undefined && target.amountPaise !== null && target.amountPaise > 0 && (
                <div className="text-sm font-black text-rose-700">
                  Bill Amount to Remove: {formatPaiseToINR(target.amountPaise)}
                </div>
              )}
              <p className="text-[11px] text-amber-900 leading-relaxed">
                This will subtract the checkout bill price and linked receipts from Total Sales, GST Return,
                Daily Flash/Closing, Monthly P&amp;L, and Checkout Invoices totals. The guest checkout record
                and PDF invoice remain saved safely and can be restored anytime.
              </p>
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs space-y-1.5">
              <div className="font-bold flex items-center gap-1.5 text-emerald-900">
                <RotateCcw className="w-4 h-4 text-emerald-700" />
                Restore {target.partyName}
                {target.referenceLabel ? ` (${target.referenceLabel})` : ""} back to Reports
              </div>
              {target.amountPaise !== undefined && target.amountPaise !== null && target.amountPaise > 0 && (
                <div className="text-sm font-black text-emerald-800">
                  Bill Amount to Restore: {formatPaiseToINR(target.amountPaise)}
                </div>
              )}
              {target.existingReason && (
                <div className="text-[11px] text-emerald-900">
                  Previously excluded reason: <strong>{target.existingReason}</strong>
                </div>
              )}
              <p className="text-[11px] text-emerald-800">
                Restoring this bill adds its invoice and collections back into Total Sales &amp; all financial reports.
              </p>
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
              {error}
            </div>
          )}

          {!isRestore ? (
            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-800 block">
                Why do you want to exclude this bill from Report Total Sales? <span className="text-rose-600">*</span>
              </label>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_EXCLUSION_REASONS.map(sample => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => {
                      setReason(sample);
                      setError(null);
                    }}
                    className={`px-2 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                      reason === sample
                        ? "bg-amber-600 text-white border-amber-600"
                        : "bg-gray-50 hover:bg-amber-50 text-gray-700 border-gray-200"
                    }`}
                  >
                    {sample}
                  </button>
                ))}
              </div>
              <textarea
                rows={3}
                required
                value={reason}
                onChange={e => {
                  setReason(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Enter reason why this checkout bill should not be included in report total sales..."
                className="w-full p-2.5 text-xs border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          ) : (
            <div>
              <label className="text-xs font-bold text-gray-700 block mb-1">
                Restore Note (Optional)
              </label>
              <input
                type="text"
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder="e.g., Verified with Owner — include back in Sales"
                className="w-full p-2.5 text-xs border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="muted" disabled={submitting} onClick={onClose}>
              Cancel
            </Button>
            {!isRestore ? (
              <Button
                type="submit"
                variant="destructive"
                disabled={submitting || reason.trim().length < 2}
                className="bg-amber-700 hover:bg-amber-800 text-white"
              >
                {submitting ? "Excluding..." : "Exclude from Report Total"}
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                disabled={submitting}
                className="bg-emerald-700 hover:bg-emerald-800 text-white"
              >
                {submitting ? "Restoring..." : "Restore to Report Total"}
              </Button>
            )}
          </div>
        </form>
      )}
    </Dialog>
  );
};
