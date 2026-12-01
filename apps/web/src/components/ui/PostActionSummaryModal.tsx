import React from "react";
import { Dialog } from "./Dialog";
import { Button } from "./Button";
import { CalendarAlertDTO } from "@coastal-view/shared";
import { CheckCircle2, AlertTriangle, Bell } from "lucide-react";

interface PostActionSummaryModalProps {
  open: boolean;
  summary: string;
  alerts: CalendarAlertDTO[];
  onClose: () => void;
}

export const PostActionSummaryModal: React.FC<PostActionSummaryModalProps> = ({
  open,
  summary,
  alerts,
  onClose
}) => {
  return (
    <Dialog isOpen={open} onClose={onClose} title="Action Summary & Date Alerts">
      <div className="space-y-4 text-xs">
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 flex items-start gap-2.5 text-emerald-900">
          <CheckCircle2 size={18} className="shrink-0 text-emerald-700 mt-0.5" />
          <div>
            <div className="font-bold text-sm">Dates Updated</div>
            <div className="mt-0.5 font-medium">{summary}</div>
          </div>
        </div>

        <div>
          <div className="font-bold text-[#14307a] mb-2 flex items-center gap-1.5">
            <Bell size={14} /> Active Date Alerts ({alerts.length})
          </div>
          {alerts.length === 0 ? (
            <div className="p-4 bg-[#f3ece0]/50 rounded-lg text-center text-[#6b7468]">
              No active date alerts triggered for these dates.
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {alerts.map(a => (
                <div
                  key={a.id}
                  className={`p-2.5 rounded-lg border flex items-start gap-2 ${
                    a.severity === "critical"
                      ? "bg-red-50 border-red-300 text-red-900"
                      : a.severity === "warning"
                      ? "bg-amber-50 border-amber-300 text-amber-900"
                      : "bg-blue-50 border-blue-200 text-blue-900"
                  }`}
                >
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  <div className="flex-1 min-w-0">
                    <div className="font-bold flex items-center justify-between gap-2">
                      <span>{a.title}</span>
                      <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-white/70 font-bold">
                        {a.severity}
                      </span>
                    </div>
                    <div className="text-[11px] mt-0.5">{a.message}</div>
                    <div className="text-[10px] opacity-80 mt-0.5">
                      {a.startDate}{a.endDate && a.endDate !== a.startDate ? ` → ${a.endDate}` : ""}
                      {a.roomNumber ? ` · Room ${a.roomNumber}` : ""}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-end pt-2 border-t border-[#e1d8c6]">
          <Button onClick={onClose} className="bg-[#14307a] text-white">
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  );
};
