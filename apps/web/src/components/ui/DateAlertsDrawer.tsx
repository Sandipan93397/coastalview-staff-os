import React from "react";
import { CalendarAlertDTO } from "@coastal-view/shared";
import { Button } from "./Button";
import { AlertTriangle, Check, Clock, CheckCircle2, X } from "lucide-react";

interface DateAlertsDrawerProps {
  open: boolean;
  alerts: CalendarAlertDTO[];
  onClose: () => void;
  onRefresh: () => void;
}

export const DateAlertsDrawer: React.FC<DateAlertsDrawerProps> = ({
  open,
  alerts,
  onClose,
  onRefresh
}) => {
  if (!open) return null;

  const handleAction = async (id: string, action: "acknowledge" | "snooze" | "resolve") => {
    await fetch(`/api/v1/calendar/alerts/${id}/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: action === "snooze" ? JSON.stringify({ durationMinutes: 60 }) : "{}"
    });
    onRefresh();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30">
      <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-[#e1d8c6] flex flex-col">
        <div className="px-4 py-3 border-b border-[#e1d8c6] flex items-center justify-between bg-[#f3ece0]/60">
          <div className="font-black text-sm text-[#14307a] flex items-center gap-2">
            <AlertTriangle size={16} className="text-red-600" /> Date Alerts ({alerts.length})
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-white text-[#6b7468] cursor-pointer">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          {alerts.length === 0 ? (
            <div className="p-8 text-center text-[#6b7468]">
              <CheckCircle2 size={32} className="mx-auto text-emerald-500 mb-2" />
              <div className="font-bold">All clear!</div>
              <div className="text-[11px] mt-1">No open date alerts for the selected calendar window.</div>
            </div>
          ) : (
            alerts.map(a => (
              <div
                key={a.id}
                className={`p-3 rounded-xl border space-y-2 ${
                  a.severity === "critical"
                    ? "bg-red-50 border-red-300"
                    : a.severity === "warning"
                    ? "bg-amber-50 border-amber-300"
                    : "bg-blue-50 border-blue-200"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-bold text-neutral-900">{a.title}</div>
                  <span
                    className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                      a.severity === "critical"
                        ? "bg-red-600 text-white"
                        : a.severity === "warning"
                        ? "bg-amber-500 text-white"
                        : "bg-blue-600 text-white"
                    }`}
                  >
                    {a.severity}
                  </span>
                </div>
                <div className="text-[11px] text-neutral-700">{a.message}</div>
                <div className="text-[10px] font-semibold text-neutral-500">
                  Dates: {a.startDate}{a.endDate && a.endDate !== a.startDate ? ` → ${a.endDate}` : ""}
                  {a.roomNumber ? ` · Room ${a.roomNumber}` : ""}
                  {a.bookingReference ? ` · Ref: ${a.bookingReference}` : ""}
                </div>
                <div className="flex items-center gap-1.5 pt-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleAction(a.id, "acknowledge")}
                    className="text-[10px] px-2 py-1 min-h-[26px] flex items-center gap-1"
                  >
                    <Check size={11} /> Ack
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleAction(a.id, "snooze")}
                    className="text-[10px] px-2 py-1 min-h-[26px] flex items-center gap-1"
                  >
                    <Clock size={11} /> Snooze 1h
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => handleAction(a.id, "resolve")}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] px-2 py-1 min-h-[26px] flex items-center gap-1"
                  >
                    <CheckCircle2 size={11} /> Resolve
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
