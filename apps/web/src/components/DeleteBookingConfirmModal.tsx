import React, { useEffect, useState } from "react";
import { formatPaiseToINR } from "@coastal-view/shared";
import { Trash2 } from "lucide-react";
import { Dialog } from "./ui/Dialog";
import { Button } from "./ui/Button";

export interface DeleteBookingTarget {
  kind: "individual" | "group";
  id: string;
  label: string;
  advancePaise?: number;
}

interface DeleteBookingConfirmModalProps {
  target: DeleteBookingTarget | null;
  onClose: () => void;
  onDeleted: (data: any, target: DeleteBookingTarget) => void | Promise<void>;
}

/**
 * Shared confirmation modal for permanently deleting an individual reservation
 * or group booking along with its room locks and advance payment ledger entries.
 */
export const DeleteBookingConfirmModal: React.FC<DeleteBookingConfirmModalProps> = ({
  target,
  onClose,
  onDeleted
}) => {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (target) {
      setReason("");
      setError(null);
      setDeleting(false);
    }
  }, [target?.id, target?.kind]);

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target) return;

    setDeleting(true);
    setError(null);
    const endpoint =
      target.kind === "group"
        ? `/api/v1/group-bookings/${target.id}`
        : `/api/v1/reservations/${target.id}`;

    try {
      const res = await fetch(endpoint, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() || undefined })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to delete booking.");
        return;
      }
      const deletedTarget = target;
      await onDeleted(data, deletedTarget);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to delete booking.");
    } finally {
      setDeleting(false);
    }
  };

  const title =
    target?.kind === "group" ? "🗑️ Delete Group Reservation" : "🗑️ Delete Reservation";

  return (
    <Dialog isOpen={Boolean(target)} onClose={onClose} title={title}>
      <form onSubmit={handleConfirm} className="space-y-4">
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-xs space-y-1.5">
          <div className="font-bold flex items-center gap-1.5">
            <Trash2 className="w-4 h-4 text-rose-600" />
            Permanently delete {target?.label}?
          </div>
          <p className="text-rose-800">
            This will completely remove the booking and release its room lock(s) immediately.
            {(target?.advancePaise || 0) > 0 && (
              <>
                {" "}
                Its recorded advance of{" "}
                <strong>{formatPaiseToINR(target?.advancePaise || 0)}</strong> will also be
                removed and excluded from Sales &amp; Collections reports.
              </>
            )}
          </p>
        </div>

        {error && (
          <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
            {error}
          </div>
        )}

        <div>
          <label className="text-xs font-bold text-gray-700 block mb-1">
            Deletion Note (Optional)
          </label>
          <input
            type="text"
            value={reason}
            onChange={e => setReason(e.target.value)}
            className="w-full p-2.5 text-xs border border-gray-300 rounded-xl"
            placeholder="e.g. Duplicate entry, test booking removed"
          />
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <Button type="button" variant="muted" onClick={onClose} disabled={deleting}>
            Back
          </Button>
          <Button type="submit" variant="destructive" disabled={deleting}>
            {deleting ? "Deleting..." : "Confirm Permanent Delete"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};
