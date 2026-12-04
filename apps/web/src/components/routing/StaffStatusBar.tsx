import React, { useEffect, useState, useCallback } from "react";
import { useAlarm } from "../../context/AlarmContext";
import {
  StaffAvailabilityStatus,
  StaffStatusDTO,
  StaffLoadDTO,
  JobOfferDTO,
  JobAssignmentDTO,
  CookBoardResponseDTO
} from "@coastal-view/shared";
import {
  Power,
  CheckCircle2,
  Ban,
  Coffee,
  AlertTriangle,
  BellRing,
  X,
  ChevronRight
} from "lucide-react";

interface StaffStatusBarProps {
  onStatusChange?: (onDuty: boolean, status: StaffAvailabilityStatus) => void;
  onAfterStatusAction?: () => void;
  theme?: "light" | "dark";
  hideOffers?: boolean;
  statusOverride?: StaffStatusDTO | null;
  loadOverride?: CookBoardResponseDTO["load"] | null;
  onLoadClick?: () => void;
}

export const StaffStatusBar: React.FC<StaffStatusBarProps> = ({
  onStatusChange,
  onAfterStatusAction,
  theme = "light",
  hideOffers = false,
  statusOverride,
  loadOverride,
  onLoadClick
}) => {
  const [status, setStatus] = useState<StaffStatusDTO | null>(null);
  const [load, setLoad] = useState<StaffLoadDTO | null>(null);
  const [offers, setOffers] = useState<JobOfferDTO[]>([]);
  const [activeJobs, setActiveJobs] = useState<JobAssignmentDTO[]>([]);
  const [busyLoading, setBusyLoading] = useState(false);
  const [rejectOfferId, setRejectOfferId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<string>("with_another_guest");
  const [rejectOther, setRejectOther] = useState<string>("");
  const [toast, setToast] = useState<string | null>(null);
  const { activeAlarms } = useAlarm();

  const isDark = theme === "dark";

  const loadMyState = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/routing/my-status", { cache: "no-store" });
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
  }, [onStatusChange]);

  useEffect(() => {
    loadMyState();
    const timer = setInterval(loadMyState, hideOffers ? 15000 : 4000);
    return () => clearInterval(timer);
  }, [loadMyState, hideOffers]);

  // Refresh immediately whenever server-approved activeAlarms updates via SSE
  useEffect(() => {
    if (!hideOffers) {
      loadMyState();
    }
  }, [activeAlarms, hideOffers, loadMyState]);

  const effectiveStatus = statusOverride || status;
  const effectiveLoad = loadOverride || load;

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const handleToggleShift = async () => {
    if (!effectiveStatus) return;
    setBusyLoading(true);
    try {
      const res = await fetch("/api/v1/routing/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ onDuty: !effectiveStatus.onDuty })
      });
      if (res.ok) {
        await loadMyState();
        onAfterStatusAction?.();
        showToast(
          !effectiveStatus.onDuty
            ? "Shift started — you are Available"
            : "Shift ended — open jobs re-dispatched"
        );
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
        onAfterStatusAction?.();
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
      onAfterStatusAction?.();
    } finally {
      setBusyLoading(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectOfferId) return;
    const reason = rejectReason === "other" ? rejectOther.trim() || "other" : rejectReason;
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
      onAfterStatusAction?.();
    } finally {
      setBusyLoading(false);
    }
  };

  if (!effectiveStatus) return null;

  const isOnDuty = effectiveStatus.onDuty;
  const activeCount = loadOverride ? loadOverride.activeJobCount : activeJobs.length;
  const hasMismatch = Boolean(loadOverride?.hasMismatch);

  return (
    <div
      className={
        isDark
          ? "bg-gray-900 border border-gray-800 rounded-2xl p-3 shadow-lg space-y-2.5 text-gray-100"
          : "bg-white border border-slate-200 rounded-xl p-3 shadow-sm mb-3 space-y-3"
      }
      data-testid="staff-status-bar"
    >
      {toast && (
        <div
          className={
            isDark
              ? "text-xs font-semibold bg-indigo-950 text-indigo-200 border border-indigo-700 rounded-lg px-3 py-1.5"
              : "text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-lg px-3 py-1.5"
          }
        >
          {toast}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={busyLoading}
          onClick={handleToggleShift}
          data-testid="shift-toggle-btn"
          className={`flex items-center gap-2 px-3.5 py-2 min-h-[42px] rounded-xl font-bold text-xs transition shadow-sm cursor-pointer ${
            isOnDuty
              ? "bg-emerald-600 text-white hover:bg-emerald-500"
              : isDark
              ? "bg-gray-800 text-gray-200 border border-gray-700 hover:bg-gray-700"
              : "bg-slate-700 text-white hover:bg-slate-800"
          }`}
        >
          <Power className="w-4 h-4 shrink-0" />
          <span>{isOnDuty ? "On Duty (End Shift)" : "Off Duty (Start Shift)"}</span>
        </button>

        {isOnDuty && (
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={busyLoading}
              onClick={() => handleSetStatus("AVAILABLE")}
              data-testid="status-available-btn"
              className={`flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-lg text-xs font-bold border transition cursor-pointer ${
                effectiveStatus.status === "AVAILABLE"
                  ? isDark
                    ? "bg-emerald-950/80 text-emerald-300 border-emerald-500"
                    : "bg-emerald-100 text-emerald-800 border-emerald-400"
                  : isDark
                  ? "bg-gray-800 text-gray-300 border-gray-700 hover:bg-gray-700"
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
              className={`flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-lg text-xs font-bold border transition cursor-pointer ${
                effectiveStatus.status === "BUSY"
                  ? isDark
                    ? "bg-amber-950/80 text-amber-300 border-amber-500"
                    : "bg-amber-100 text-amber-900 border-amber-400"
                  : isDark
                  ? "bg-gray-800 text-gray-300 border-gray-700 hover:bg-gray-700"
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
              className={`flex items-center gap-1 px-2.5 py-1.5 min-h-[38px] rounded-lg text-xs font-bold border transition cursor-pointer ${
                effectiveStatus.status === "ON_BREAK"
                  ? isDark
                    ? "bg-sky-950/80 text-sky-300 border-sky-500"
                    : "bg-sky-100 text-sky-900 border-sky-400"
                  : isDark
                  ? "bg-gray-800 text-gray-300 border-gray-700 hover:bg-gray-700"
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
      <div className={`flex flex-wrap items-center justify-between gap-2 text-xs ${isDark ? "text-gray-300" : "text-slate-600"}`}>
        <div className="flex items-center gap-2 flex-wrap">
          {effectiveLoad && effectiveLoad.capacity > 0 && (
            onLoadClick ? (
              <button
                type="button"
                onClick={onLoadClick}
                data-testid="status-load-btn"
                className={`inline-flex items-center gap-1.5 font-bold px-3 py-1.5 rounded-lg border transition cursor-pointer ${
                  hasMismatch
                    ? "bg-red-950/80 text-red-200 border-red-500"
                    : isDark
                    ? "bg-gray-800 text-gray-100 border-gray-700 hover:bg-gray-700"
                    : "bg-slate-100 text-slate-800 border-slate-200 hover:bg-slate-200"
                }`}
              >
                <span>
                  Load {effectiveLoad.currentLoad} of {effectiveLoad.capacity}
                </span>
                {hasMismatch && <AlertTriangle className="w-3.5 h-3.5 text-red-400" />}
                <ChevronRight className="w-3.5 h-3.5 opacity-70" />
              </button>
            ) : (
              <span
                data-testid="status-load-text"
                className={`font-semibold px-2.5 py-1 rounded-md ${
                  isDark ? "bg-gray-800 text-gray-100" : "bg-slate-100"
                }`}
              >
                Load {effectiveLoad.currentLoad} of {effectiveLoad.capacity} ({activeCount} active)
              </span>
            )
          )}
          {effectiveLoad?.isCarryingOrder && (
            <span className="font-semibold bg-amber-100 text-amber-800 px-2 py-1 rounded-md">
              Carrying Order (Busy until delivered)
            </span>
          )}
          {effectiveStatus.manualFlag && effectiveStatus.status === "BUSY" && (
            <span className={isDark ? "text-amber-300 font-medium" : "text-amber-700 font-medium"}>
              Manual Busy by {effectiveStatus.setByName || effectiveStatus.setBy}
            </span>
          )}
        </div>

        {effectiveStatus.unreachable && (
          <span
            className={`flex items-center gap-1 px-2 py-1 rounded-md font-semibold border ${
              isDark
                ? "text-red-200 bg-red-950/70 border-red-600"
                : "text-red-700 bg-red-50 border-red-200"
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Unreachable / Not alarm-ready
          </span>
        )}
      </div>

      {/* Active Job Offers & Recently Taken Notices */}
      {!hideOffers && offers.length > 0 && (
        <div className="space-y-2 pt-1">
          {offers.map(off =>
            off.status === "cancelled" && off.takenByName ? (
              <div
                key={off.id}
                data-testid={`job-taken-${off.id}`}
                className="flex flex-wrap items-center justify-between gap-2 bg-slate-100 border border-slate-300 rounded-xl p-2.5 text-slate-600"
              >
                <div className="text-xs font-semibold">
                  Taken by <span className="font-bold text-slate-800">{off.takenByName}</span>
                  {off.takenAt ? ` · ${new Date(off.takenAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-slate-200 text-slate-700">
                  Taken
                </span>
              </div>
            ) : (
              <div
                key={off.id}
                data-testid={`job-offer-${off.id}`}
                className="flex flex-wrap items-center justify-between gap-2 bg-rose-50 border border-rose-300 rounded-xl p-2.5 text-slate-900"
              >
                <div className="flex items-center gap-2">
                  <BellRing className="w-4 h-4 text-rose-600 animate-bounce" />
                  <div>
                    <div className="text-xs font-bold text-rose-900 flex items-center gap-1.5 flex-wrap">
                      <span>{off.silentOnly ? "Queued Notice (Busy)" : "Incoming Job Offer"}</span>
                      {off.isOwnOrder && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 text-[10px] font-extrabold">
                          Your order
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-rose-700">
                      Expires at {new Date(off.expiresAt).toLocaleTimeString()}
                      {off.alsoAlertedNames && off.alsoAlertedNames.length > 0
                        ? ` · Also alerted: ${off.alsoAlertedNames.join(", ")}`
                        : ""}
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
            )
          )}
        </div>
      )}

      {/* Reject Reason Modal */}
      {rejectOfferId && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white text-slate-900 rounded-2xl max-w-sm w-full p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-900 text-sm">Reject Job Offer (Reason Required)</h3>
              <button
                type="button"
                onClick={() => setRejectOfferId(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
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
