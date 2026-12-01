import React, { useState } from "react";
import { Dialog } from "./Dialog";
import { Button } from "./Button";
import { formatPaiseToINR } from "@coastal-view/shared";
import { XCircle, AlertTriangle } from "lucide-react";

interface CancelBookingModalProps {
  open: boolean;
  booking: {
    id: string;
    reference: string;
    guestName: string;
    status: string;
    advancePaidPaise?: number;
  } | null;
  onClose: () => void;
  onCancelled: (result: { summary: string; alerts?: any[] }) => void;
}

const CANCEL_REASONS = [
  "Guest requested cancellation",
  "No room available for requested dates",
  "Payment not verified / failed",
  "Duplicate or test booking",
  "Overbooking / maintenance issue",
  "Other"
];

export const CancelBookingModal: React.FC<CancelBookingModalProps> = ({
  open,
  booking,
  onClose,
  onCancelled
}) => {
  const [reason, setReason] = useState(CANCEL_REASONS[0]);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!booking) return null;

  const isConfirmed = booking.status === "confirmed" || booking.status === "accepted";

  const handleCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) {
      setError("Please add a short note explaining the cancellation.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/calendar/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: booking.id,
          reason,
          note: note.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to cancel booking");
        return;
      }
      onCancelled({
        summary: data.summary || `Booking ${booking.reference} cancelled (${reason})`,
        alerts: data.alerts || []
      });
    } catch (err: any) {
      setError(err.message || "Network error cancelling booking");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog isOpen={open} onClose={onClose} title={`Cancel Booking · ${booking.reference}`}>
      <form onSubmit={handleCancel} className="space-y-4 text-xs">
        <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-red-900">
          <div className="font-bold">Cancelling {booking.reference} ({booking.guestName})</div>
          {isConfirmed && (
            <div className="text-[11px] mt-1 font-semibold">
              Note: Cancelling a confirmed booking requires Manager or Owner authorization and frees the allocated room dates.
            </div>
          )}
          {(booking.advancePaidPaise || 0) > 0 && (
            <div className="text-[11px] mt-1 bg-amber-100 text-amber-900 px-2 py-1 rounded font-bold">
              Advance recorded: {formatPaiseToINR(booking.advancePaidPaise || 0)} — Will be flagged for Refund Approval per cancellation policy.
            </div>
          )}
        </div>

        <div>
          <label className="block font-bold text-[#14307a] mb-1">Cancellation Reason *</label>
          <select
            value={reason}
            onChange={e => setReason(e.target.value)}
            className="w-full px-2.5 py-2 border border-[#e1d8c6] rounded-lg bg-white text-xs font-semibold"
          >
            {CANCEL_REASONS.map(r => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-bold text-[#14307a] mb-1">Required Note *</label>
          <textarea
            rows={3}
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder="Details for audit log and guest notification…"
            className="w-full px-2.5 py-2 border border-[#e1d8c6] rounded-lg bg-white text-xs"
            required
          />
        </div>

        {error && (
          <div className="bg-red-50 border border-red-300 text-red-800 p-2.5 rounded-lg flex items-start gap-2 font-semibold">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-[#e1d8c6]">
          <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
            Keep Booking
          </Button>
          <Button type="submit" disabled={submitting} className="bg-red-600 hover:bg-red-700 text-white flex items-center gap-1.5">
            <XCircle size={14} />
            {submitting ? "Cancelling…" : "Confirm Cancellation"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
};
