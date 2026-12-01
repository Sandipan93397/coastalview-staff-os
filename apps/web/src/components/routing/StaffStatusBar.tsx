import React, { useEffect, useState } from "react";
import {
  StaffAvailabilityStatus,
  StaffStatusDTO,
  StaffLoadDTO,
  JobOfferDTO,
  JobAssignmentDTO
} from "@coastal-view/shared";
import {
  Power,
  CheckCircle2,
  Ban,
  Coffee,
  AlertTriangle,
  BellRing,
  X
} from "lucide-react";

interface StaffStatusBarProps {
  onStatusChange?: (onDuty: boolean, status: StaffAvailabilityStatus) => void;
}

export const StaffStatusBar: React.FC<StaffStatusBarProps> = ({ onStatusChange }) => {
  const [status, setStatus] = useState<StaffStatusDTO | null>(null);
  const [load, setLoad] = useState<StaffLoadDTO | null>(null);
  const [offers, setOffers] = useState<JobOfferDTO[]>([]);
  const [activeJobs, setActiveJobs] = useState<JobAssignmentDTO[]>([]);
  const [busyLoading, setBusyLoading] = useState(false);
  const [rejectOfferId, setRejectOfferId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>("with_another_guest");
  const [rejectOther, setRejectOther] = useState<string>("");
  const [toast, setToast] = useState<string | null>(null);

  const loadMyState = async () => {
    try {
      const res = await fetch("/api/v1/routing/my-status");
      if (!res.ok) return;
      const data = await res.json();
      setStatus(data.status);
      setLoad(data.load);
      setOffers(data.activeOffers || []);
      setActiveJobs(data.activeJobs || []);
      if (data.status && onStatusChange) {
        onStatusChange(data.status.onDuty, data.status.status);
      }
    } catch {
      // ignore transient network error
    }
  };

  useEffect(() => {
    loadMyState();
    const timer = setInterval(loadMyState, 4000);
    return () => clearInterval(timer);
  }, []);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const handleToggleShift = async () => {
    if (!status) return;
    setBusyLoading(true);
    try {
      const res = await fetch("/api/v1/routing/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onDuty: !status.onDuty })
      });
      if (res.ok) {
        await loadMyState();
        showToast(!status.onDuty ? "Shift started — you are Available" : "Shift ended — open jobs re-dispatched");
      }
    } finally {
      setBusyLoading(false);
    }
  };

  const handleSetStatus = async (next: StaffAvailabilityStatus) => {
    setBusyLoading(true);
    try {
      const res = await fetch("/api/v1/routing/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next })
      });
      if (res.ok) {
        await loadMyState();
        showToast(`Status updated to ${next.replace("_", " ")}`);
      }
    } finally {
      setBusyLoading(false);
    }
  };

  const handleAcceptOffer = async (offerId: string) => {
    setBusyLoading(true);
    try {
      const res = await fetch(`/api/v1/routing/offers/${offerId}/accept`, {
        method: "POST"
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || "Already taken");
      } else {
        showToast("Job accepted!");
      }
      await loadMyState();
    } finally {
      setBusyLoading(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectOfferId) return;
    const reason = rejectReason === "other" ? (rejectOther.trim() || "other") : rejectReason;
    setBusyLoading(true);
    try {
      await fetch(`/api/v1/routing/offers/${rejectOfferId}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason })
      });
      setRejectOfferId(null);
      setRejectOther("");
      showToast("Offer passed to next available staff");
      await loadMyState();
    } finally {
      setBusyLoading(false);
    }
  };

  if (!status) return null;

  const isOnDuty = status.onDuty;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-sm mb-3 space-y-3" data-testid="staff-status-bar">
      {toast && (
        <div className="text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-lg px-3 py-1.5">
          {toast}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Big Shift Switch */}
        <button
          type="button"
          disabled={busyLoading}
          onClick={handleToggleShift}
          data-testid="shift-toggle-btn"
          className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-sm transition shadow-sm ${
            isOnDuty
              ? "bg-emerald-600 text-white hover:bg-emerald-700"
              : "bg-slate-700 text-white hover:bg-slate-800"
          }`}
        >
          <Power className="w-4 h-4" />
          {isOnDuty ? "On Duty (End Shift)" : "Off Duty (Start Shift)"}
        </button>

        {/* Available / Busy / Break buttons */}
        {isOnDuty && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={busyLoading}
              onClick={() => handleSetStatus("AVAILABLE")}
              data-testid="status-available-btn"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                status.status === "AVAILABLE"
                  ? "bg-emerald-100 text-emerald-800 border-emerald-400"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Available
            </button>
            <button
              type="button"
              disabled={busyLoading}
              onClick={() => handleSetStatus("BUSY")}
              data-testid="status-busy-btn"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                status.status === "BUSY"
                  ? "bg-amber-100 text-amber-900 border-amber-400"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Ban className="w-3.5 h-3.5" />
              Busy
            </button>
            <button
              type="button"
              disabled={busyLoading}
              onClick={() => handleSetStatus("ON_BREAK")}
              data-testid="status-break-btn"
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                status.status === "ON_BREAK"
                  ? "bg-sky-100 text-sky-900 border-sky-400"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Coffee className="w-3.5 h-3.5" />
              Break
            </button>
          </div>
        )}
      </div>

      {/* Load & Readiness Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <div className="flex items-center gap-2">
          {load && load.capacity > 0 && (
            <span className="font-semibold bg-slate-100 px-2.5 py-1 rounded-md">
              Load: {load.currentLoad} / {load.capacity} ({activeJobs.length} active)
            </span>
          )}
          {load?.isCarryingOrder && (
            <span className="font-semibold bg-amber-100 text-amber-800 px-2 py-1 rounded-md">
              Carrying Order (Busy until delivered)
            </span>
          )}
          {status.manualFlag && status.status === "BUSY" && (
            <span className="text-amber-700 font-medium">
              Manual Busy by {status.setByName || status.setBy}
            </span>
          )}
        </div>

        {status.unreachable && (
          <span className="flex items-center gap-1 text-red-700 bg-red-50 border border-red-200 px-2 py-1 rounded-md font-semibold">
            <AlertTriangle className="w-3.5 h-3.5" />
            Unreachable / Not alarm-ready
          </span>
        )}
      </div>

      {/* Active Job Offers */}
      {offers.length > 0 && (
        <div className="space-y-2 pt-1">
          {offers.map(off => (
            <div
              key={off.id}
              data-testid={`job-offer-${off.id}`}
              className="flex flex-wrap items-center justify-between gap-2 bg-rose-50 border border-rose-300 rounded-xl p-2.5"
            >
              <div className="flex items-center gap-2">
                <BellRing className="w-4 h-4 text-rose-600 animate-bounce" />
                <div>
                  <div className="text-xs font-bold text-rose-900">Incoming Job Offer</div>
                  <div className="text-[11px] text-rose-700">
                    Expires at {new Date(off.expiresAt).toLocaleTimeString()}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAcceptOffer(off.id)}
                  data-testid="accept-offer-btn"
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
                >
                  Accept
                </button>
                <button
                  type="button"
                  onClick={() => setRejectOfferId(off.id)}
                  data-testid="reject-offer-btn"
                  className="px-3 py-1.5 rounded-lg bg-white border border-rose-300 text-rose-700 text-xs font-bold hover:bg-rose-100"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectOfferId && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm">Reject Job Offer (Reason Required)</h3>
              <button type="button" onClick={() => setRejectOfferId(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              {[
                { value: "with_another_guest", label: "With another guest" },
                { value: "out_of_stock", label: "Out of stock" },
                { value: "other", label: "Other" }
              ].map(opt => (
                <label key={opt.value} className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="rejectReason"
                    value={opt.value}
                    checked={rejectReason === opt.value}
                    onChange={() => setRejectReason(opt.value)}
                  />
                  {opt.label}
                </label>
              ))}
              {rejectReason === "other" && (
                <input
                  type="text"
                  value={rejectOther}
                  onChange={e => setRejectOther(e.target.value)}
                  placeholder="Enter reason..."
                  className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectOfferId(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold"
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
