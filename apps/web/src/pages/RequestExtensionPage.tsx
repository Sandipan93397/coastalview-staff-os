import React, { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Calendar, Clock, CheckCircle, AlertTriangle, Send } from "lucide-react";

export const RequestExtensionPage: React.FC = () => {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<any>(null);

  const [requestMode, setRequestMode] = useState<"extension" | "late_checkout">("extension");
  const [requestedDate, setRequestedDate] = useState("");
  const [requestedTime, setRequestedTime] = useState("14:00");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch(`/api/v1/reminders/public/extension-request/${token}`);
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "Invalid or expired link.");
        } else {
          setInfo(data);
          // Default next date
          if (data.currentCheckOutDate) {
            const d = new Date(data.currentCheckOutDate);
            d.setDate(d.getDate() + 1);
            setRequestedDate(d.toISOString().split("T")[0]);
          }
        }
      } catch {
        setError("Unable to reach server. Please contact reception.");
      } finally {
        setLoading(false);
      }
    };
    if (token) load();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const payload =
        requestMode === "extension"
          ? { requestedCheckOutDate: requestedDate, guestNotes: notes }
          : { requestedCheckOutTime: requestedTime, guestNotes: notes };

      const res = await fetch(`/api/v1/reminders/public/extension-request/${token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to submit request");
      } else {
        setSubmittedMsg(data.message || "Request sent to reception.");
        setInfo((prev: any) => ({ ...prev, status: "pending", ...data.request }));
      }
    } catch {
      setError("Network error while submitting request.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#f9f7f2] flex items-center justify-center p-4 text-xs text-neutral-600">
        Loading stay details...
      </div>
    );
  }

  if (error && !info) {
    return (
      <div className="min-h-screen bg-[#f9f7f2] flex items-center justify-center p-4">
        <Card className="max-w-md w-full p-6 text-center space-y-3">
          <AlertTriangle className="mx-auto text-amber-600" size={32} />
          <h2 className="text-base font-bold text-neutral-900">Link Unavailable</h2>
          <p className="text-xs text-neutral-600">{error}</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f9f7f2] flex items-center justify-center p-4">
      <Card className="max-w-md w-full p-6 space-y-5 bg-white border border-[#e1d8c6] rounded-2xl shadow-sm">
        <div className="text-center border-b border-[#e1d8c6] pb-4">
          <span className="text-[11px] uppercase tracking-wider font-bold text-[#14307a] bg-[#eff6ff] px-3 py-1 rounded-full">
            Room {info.roomNumber} · Guest Request
          </span>
          <h1 className="text-lg font-bold text-neutral-900 mt-2">
            Hello, {info.guestName}
          </h1>
          <p className="text-xs text-neutral-600 mt-1">
            Scheduled Check-Out: <b>{info.currentCheckOutDate}</b> at <b>{info.currentCheckOutTime} IST</b>
          </p>
        </div>

        {submittedMsg && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-800 text-xs flex items-start gap-2">
            <CheckCircle className="shrink-0 mt-0.5" size={16} />
            <div>
              <b className="block font-bold">Request Sent to Reception</b>
              <span>{submittedMsg}</span>
            </div>
          </div>
        )}

        {info.status && info.status !== "pending" ? (
          <div className="p-4 bg-neutral-50 border border-neutral-200 rounded-xl text-xs space-y-1 text-center">
            <b className="block text-sm capitalize text-[#14307a]">Request {info.status}</b>
            {info.decisionReason && <p className="text-neutral-600">{info.decisionReason}</p>}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-2 bg-[#f9f7f2] p-1 rounded-xl border border-[#e1d8c6]">
              <button
                type="button"
                onClick={() => setRequestMode("extension")}
                className={`py-2 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  requestMode === "extension"
                    ? "bg-[#14307a] text-white"
                    : "text-neutral-700 hover:bg-white/60"
                }`}
              >
                <Calendar size={14} /> Extend Stay
              </button>
              <button
                type="button"
                onClick={() => setRequestMode("late_checkout")}
                className={`py-2 rounded-lg font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  requestMode === "late_checkout"
                    ? "bg-[#14307a] text-white"
                    : "text-neutral-700 hover:bg-white/60"
                }`}
              >
                <Clock size={14} /> Late Check-Out
              </button>
            </div>

            {requestMode === "extension" ? (
              <div>
                <label className="font-semibold text-neutral-700 block mb-1">
                  New Check-Out Date
                </label>
                <input
                  type="date"
                  required
                  min={info.currentCheckOutDate}
                  value={requestedDate}
                  onChange={(e) => setRequestedDate(e.target.value)}
                  className="w-full p-2.5 border border-[#e1d8c6] rounded-xl font-medium"
                />
              </div>
            ) : (
              <div>
                <label className="font-semibold text-neutral-700 block mb-1">
                  Requested Check-Out Time (IST)
                </label>
                <input
                  type="time"
                  required
                  value={requestedTime}
                  onChange={(e) => setRequestedTime(e.target.value)}
                  className="w-full p-2.5 border border-[#e1d8c6] rounded-xl font-medium"
                />
                <span className="text-[11px] text-neutral-500 mt-1 block">
                  Note: Late check-out may be subject to standard hotel policy charges.
                </span>
              </div>
            )}

            <div>
              <label className="font-semibold text-neutral-700 block mb-1">
                Notes for Reception (optional)
              </label>
              <textarea
                rows={2}
                placeholder="e.g. Evening train departure..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full p-2.5 border border-[#e1d8c6] rounded-xl"
              />
            </div>

            {error && (
              <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-lg font-semibold">
                {error}
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              disabled={submitting}
              className="w-full py-2.5 font-bold flex items-center justify-center gap-2"
            >
              <Send size={14} />
              {submitting ? "Sending Request..." : "Send Request to Reception"}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
};
