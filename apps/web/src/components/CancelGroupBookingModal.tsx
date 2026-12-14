import React, { useEffect, useState } from "react";
import { Dialog } from "./ui/Dialog";
import { Button } from "./ui/Button";

export const GROUP_CANCEL_REASON_OPTIONS = [
  "Guest / group cancelled travel plans",
  "Booking dates postponed / rescheduled",
  "Advance payment not received",
  "Rates / terms not finalized",
  "Duplicate booking",
  "Guest / group no-show"
] as const;

export interface CancelGroupTarget {
  id: string;
  groupCode?: string;
  groupName?: string | null;
  companyName?: string | null;
  leadGuestName?: string | null;
  roomsCount?: number;
}

interface CancelGroupBookingModalProps {
  group: CancelGroupTarget | null;
  onClose: () => void;
  onCancelled: (data: any, reason: string) => void | Promise<void>;
}

/**
 * Shared confirmation modal for cancelling a group booking with preset reason options
 * and custom reason details.
 */
export const CancelGroupBookingModal: React.FC<CancelGroupBookingModalProps> = ({
  group,
  onClose,
  onCancelled
}) => {
  const [selectedOption, setSelectedOption] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (group) {
      setSelectedOption("");
      setReason("");
      setError(null);
      setSubmitting(false);
    }
  }, [group?.id]);

  const handleOptionChange = (val: string) => {
    setSelectedOption(val);
    setError(null);
    if (val && val !== "__other__") {
      setReason(val);
    } else if (val === "__other__") {
      setReason("");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!group) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setError("Please select or enter a cancellation reason.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/group-bookings/${group.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: trimmed })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Failed to cancel group booking.");
        return;
      }
      await onCancelled(data, trimmed);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to cancel group booking.");
    } finally {
      setSubmitting(false);
    }
  };

  const displayName = group?.companyName || group?.leadGuestName || group?.groupName || group?.groupCode || "this group";

  return (
    <Dialog
      isOpen={Boolean(group)}
      onClose={onClose}
      title={`❌ Cancel Group Booking${group?.groupCode ? ` (${group.groupCode})` : ""}`}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-gray-600">
          Are you sure you want to cancel the group booking for <strong>{displayName}</strong>
          {typeof group?.roomsCount === "number" && group.roomsCount > 0
            ? ` (${group.roomsCount} room${group.roomsCount === 1 ? "" : "s"})`
            : ""}
          ? All held/confirmed rooms in this group will be immediately released back to available inventory.
        </p>

        {error && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
            {error}
          </div>
        )}

        <div>
          <label className="text-xs font-bold text-gray-700 block mb-1">Reason Option</label>
          <select
            value={selectedOption}
            onChange={e => handleOptionChange(e.target.value)}
            className="w-full p-2 text-xs border border-gray-300 rounded-xl bg-white"
          >
            <option value="">-- Choose a reason option --</option>
            {GROUP_CANCEL_REASON_OPTIONS.map(opt => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
            <option value="__other__">Other (write custom reason)</option>
          </select>
        </div>

        <div>
          <label className="text-xs font-bold text-gray-700 block mb-1">Cancellation Reason *</label>
          <textarea
            required
            value={reason}
            onChange={e => {
              setReason(e.target.value);
              setError(null);
            }}
            className="w-full p-2.5 text-xs border border-gray-300 rounded-xl"
            placeholder="Select a reason option above or write details here..."
            rows={3}
          />
        </div>

        <div className="flex justify-end gap-2.5 pt-2">
          <Button type="button" variant="muted" onClick={onClose} disabled={submitting}>
            Back
          </Button>
          <Button type="submit" variant="destructive" disabled={submitting}>
            {submitting ? "Cancelling..." : "Confirm Group Cancellation"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};
