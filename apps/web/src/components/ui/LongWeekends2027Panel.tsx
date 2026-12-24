import React, { useState } from "react";
import {
  LONG_WEEKEND_2027_CLUSTERS,
  LongWeekendCluster,
  SpecialCalendarDay,
  formatShortCalendarDate
} from "@coastal-view/shared";
import { CalendarHeart, ChevronDown, ChevronUp, Sparkles } from "lucide-react";

export interface SpecialDayVisuals {
  headerClass: string;
  cellClass: string;
  monthCardClass: string;
  badgeClass: string;
  tagText: string;
  kindLabel: string;
}

const KIND_STYLES: Record<SpecialCalendarDay["kind"], Omit<SpecialDayVisuals, "tagText">> = {
  holiday: {
    headerClass: "bg-rose-100/95 text-rose-950 font-black border-b-2 border-b-rose-500",
    cellClass: "bg-rose-50/45",
    monthCardClass: "border-rose-400 bg-rose-50/75 ring-1 ring-rose-200 hover:border-rose-600",
    badgeClass: "bg-rose-600 text-white",
    kindLabel: "2027 Holiday"
  },
  leave: {
    headerClass: "bg-sky-100/95 text-sky-950 font-bold border-b-2 border-b-sky-500",
    cellClass: "bg-sky-50/40",
    monthCardClass: "border-sky-400 bg-sky-50/70 ring-1 ring-sky-200 hover:border-sky-600",
    badgeClass: "bg-sky-600 text-white",
    kindLabel: "Take Leave (Bridge)"
  },
  weekend: {
    headerClass: "bg-amber-100/95 text-amber-950 font-bold border-b-2 border-b-amber-500",
    cellClass: "bg-amber-50/45",
    monthCardClass: "border-amber-400 bg-amber-50/70 hover:border-amber-600",
    badgeClass: "bg-amber-600 text-white",
    kindLabel: "2027 Long Weekend"
  }
};

export function getSpecialDayVisuals(special?: SpecialCalendarDay): SpecialDayVisuals | null {
  if (!special) return null;
  const base = KIND_STYLES[special.kind];
  return {
    ...base,
    tagText: special.shortLabel
  };
}

export function formatSpecialDayTooltip(special: SpecialCalendarDay): string {
  return `${special.date}: ${special.label} — ${special.clusterTitle} (${special.clusterRangeLabel}, ${special.clusterTotalDays}d break)`;
}

function computeEndIso(startDate: string, daysCount: number): string {
  const [yy, mm, dd] = startDate.split("-").map(Number);
  if (!yy || !mm || !dd) return startDate;
  const ms = Date.UTC(yy, mm - 1, dd) + (Math.max(1, daysCount) - 1) * 86400_000;
  return new Date(ms).toISOString().split("T")[0];
}

interface LongWeekends2027PanelProps {
  activeStartDate: string;
  activeDaysCount: number;
  onJumpToDate: (jumpDate: string, cluster?: LongWeekendCluster) => void;
  compact?: boolean;
}

export const LongWeekends2027Panel: React.FC<LongWeekends2027PanelProps> = ({
  activeStartDate,
  activeDaysCount,
  onJumpToDate,
  compact = false
}) => {
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [showAllDates, setShowAllDates] = useState(false);

  const windowEndDate = computeEndIso(activeStartDate, activeDaysCount);

  return (
    <div className="rounded-xl border border-rose-200/90 bg-gradient-to-r from-rose-50/70 via-amber-50/50 to-sky-50/70 px-3 py-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-black text-[#14307a]">
            <CalendarHeart size={15} className="text-rose-600" />
            2027 Long Weekend Calendar
          </span>
          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/90 border border-rose-200 text-rose-800">
            57 Highlighted Dates · Click to Jump
          </span>
          <span className="hidden sm:inline-flex items-center gap-2 text-[10px] font-semibold text-[#5b6458]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-600 inline-block" /> Holiday
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-600 inline-block" /> Take Leave
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-600 inline-block" /> Long Wknd
            </span>
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {!panelCollapsed && (
            <button
              type="button"
              onClick={() => setShowAllDates(prev => !prev)}
              className="px-2.5 py-1 rounded-md border border-[#14307a]/25 bg-white hover:bg-[#14307a] hover:text-white text-[#14307a] font-bold text-[11px] transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              <Sparkles size={11} />
              {showAllDates ? "Compact Chips" : "Show All 57 Dates"}
            </button>
          )}
          <button
            type="button"
            onClick={() => setPanelCollapsed(prev => !prev)}
            className="px-2 py-1 rounded-md border border-[#e1d8c6] bg-white hover:bg-neutral-50 text-[#1b2a22] font-semibold text-[11px] cursor-pointer inline-flex items-center gap-1"
          >
            {panelCollapsed ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
            {panelCollapsed ? "Show 2027 Dates" : "Hide"}
          </button>
        </div>
      </div>

      {!panelCollapsed && (
        <div className={compact ? "mt-2 space-y-2" : "mt-2.5 space-y-2.5"}>
          {/* Quick-jump pills for every 2027 long-weekend break */}
          <div className="flex flex-wrap gap-1.5">
            {LONG_WEEKEND_2027_CLUSTERS.map(cluster => {
              const isInWindow = cluster.endDate >= activeStartDate && cluster.startDate <= windowEndDate;
              return (
                <button
                  key={cluster.id}
                  type="button"
                  onClick={() => onJumpToDate(cluster.jumpDate, cluster)}
                  title={cluster.days.map(d => `${formatShortCalendarDate(d.date)} - ${d.label}`).join("\n")}
                  className={`px-2 py-1 rounded-lg border text-[11px] font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                    isInWindow
                      ? "bg-[#14307a] text-white border-[#14307a] shadow-xs"
                      : "bg-white/95 text-[#1b2a22] border-[#e1d8c6] hover:border-rose-400 hover:bg-rose-50/80"
                  }`}
                >
                  <span className={isInWindow ? "text-amber-300" : "text-rose-700"}>{cluster.rangeLabel}</span>
                  <span>· {cluster.title}</span>
                  {cluster.leaveDaysCount > 0 && (
                    <span
                      className={`text-[9px] px-1.5 py-0.2 rounded-full font-extrabold ${
                        isInWindow ? "bg-sky-500 text-white" : "bg-sky-100 text-sky-800"
                      }`}
                    >
                      {cluster.leaveDaysCount}L
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Expanded full 2027 reference cards listing all 57 dates verbatim */}
          {showAllDates && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 pt-2 border-t border-rose-200/80">
              {LONG_WEEKEND_2027_CLUSTERS.map(cluster => {
                const isInWindow = cluster.endDate >= activeStartDate && cluster.startDate <= windowEndDate;
                return (
                  <div
                    key={cluster.id}
                    className={`rounded-lg border p-2.5 bg-white transition-all ${
                      isInWindow ? "border-[#14307a] ring-1 ring-[#14307a]/40" : "border-[#e1d8c6]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-[#f3ece0]">
                      <div>
                        <div className="font-black text-[#14307a] text-xs">{cluster.rangeLabel} · {cluster.title}</div>
                        {cluster.note && (
                          <div className="text-[10px] text-[#6b7468]">{cluster.note}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onJumpToDate(cluster.jumpDate, cluster)}
                        className="px-2 py-0.5 rounded bg-[#f3ece0] hover:bg-[#14307a] hover:text-white text-[#14307a] text-[10px] font-bold shrink-0 cursor-pointer transition-colors"
                      >
                        Open
                      </button>
                    </div>
                    <div className="space-y-1">
                      {cluster.days.map(day => {
                        const visuals = KIND_STYLES[day.kind];
                        return (
                          <button
                            key={day.date}
                            type="button"
                            onClick={() => onJumpToDate(day.date, cluster)}
                            className="w-full flex items-center justify-between gap-2 text-left text-[11px] px-1.5 py-0.5 rounded hover:bg-[#f8fafc] cursor-pointer"
                          >
                            <span className="font-semibold text-[#1b2a22]">
                              {formatShortCalendarDate(day.date)} - {day.label}
                            </span>
                            <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full shrink-0 ${visuals.badgeClass}`}>
                              {day.kind === "holiday" ? "Holiday" : day.kind === "leave" ? "Leave" : "Wknd"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
