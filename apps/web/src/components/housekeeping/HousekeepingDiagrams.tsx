import React from "react";
import {
  Sparkles,
  CheckCircle2,
  Clock,
  Wrench,
  Eye,
  BellOff,
  BedDouble,
  ArrowRight
} from "lucide-react";

export interface FloorMapRoomNode {
  id: string;
  roomNumber: string;
  floor: number;
  roomTypeName: string;
  roomStatus: string;
  dndActive: boolean;
  diagramStage: "clean" | "occupied" | "dirty" | "in_progress" | "inspection" | "maintenance" | "dnd";
  activeTask: {
    id: string;
    type: string;
    priority: string;
    status: string;
    acceptedByName: string | null;
    startedAt: string | null;
    checklist: Record<string, boolean>;
  } | null;
}

export const STAGE_META: Record<
  FloorMapRoomNode["diagramStage"],
  { label: string; bg: string; border: string; text: string; dot: string; icon: React.ComponentType<any> }
> = {
  clean: {
    label: "Clean",
    bg: "bg-emerald-50",
    border: "border-emerald-500",
    text: "text-emerald-900",
    dot: "#10B981",
    icon: CheckCircle2
  },
  occupied: {
    label: "Occupied",
    bg: "bg-sky-50",
    border: "border-sky-500",
    text: "text-sky-900",
    dot: "#0284C7",
    icon: BedDouble
  },
  dirty: {
    label: "Dirty",
    bg: "bg-rose-50",
    border: "border-rose-500",
    text: "text-rose-900",
    dot: "#E11D48",
    icon: Sparkles
  },
  in_progress: {
    label: "Cleaning",
    bg: "bg-amber-50",
    border: "border-amber-500",
    text: "text-amber-900",
    dot: "#D97706",
    icon: Clock
  },
  inspection: {
    label: "Inspect",
    bg: "bg-violet-50",
    border: "border-violet-500",
    text: "text-violet-900",
    dot: "#7C3AED",
    icon: Eye
  },
  maintenance: {
    label: "Maint.",
    bg: "bg-slate-200",
    border: "border-slate-500",
    text: "text-slate-900",
    dot: "#475569",
    icon: Wrench
  },
  dnd: {
    label: "DND",
    bg: "bg-orange-50",
    border: "border-orange-500",
    text: "text-orange-900",
    dot: "#EA580C",
    icon: BellOff
  }
};

export const ReadinessDonutDiagram: React.FC<{ rooms: FloorMapRoomNode[] }> = ({ rooms }) => {
  const total = Math.max(1, rooms.length);
  const cleanCount = rooms.filter(r => r.diagramStage === "clean" || r.diagramStage === "occupied").length;
  const pct = Math.round((cleanCount / total) * 100);
  const r = 34;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (pct / 100) * circ;

  const counts = {
    clean: rooms.filter(x => x.diagramStage === "clean").length,
    occupied: rooms.filter(x => x.diagramStage === "occupied").length,
    dirty: rooms.filter(x => x.diagramStage === "dirty").length,
    in_progress: rooms.filter(x => x.diagramStage === "in_progress").length,
    inspection: rooms.filter(x => x.diagramStage === "inspection").length,
    maintenance: rooms.filter(x => x.diagramStage === "maintenance").length,
    dnd: rooms.filter(x => x.diagramStage === "dnd").length
  };

  return (
    <div className="rounded-2xl bg-white border border-[#E6DCCB] shadow-sm p-4 flex flex-col sm:flex-row items-center gap-4">
      <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 88 88" className="w-24 h-24 -rotate-90" aria-hidden="true">
          <circle cx="44" cy="44" r={r} stroke="#E2E8F0" strokeWidth="9" fill="none" />
          <circle
            cx="44"
            cy="44"
            r={r}
            stroke="#0E5A68"
            strokeWidth="9"
            fill="none"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={dashOffset}
            className="transition-all duration-300"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-lg font-black text-[#122B4A] tabular-nums">{pct}%</span>
          <span className="text-[10px] font-bold text-[#4B5E73]">Ready</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2.5">
        <div className="flex items-center justify-between text-xs font-bold text-[#122B4A]">
          <span>Room Readiness Breakdown ({rooms.length} Rooms)</span>
          <span className="tabular-nums text-[#0E5A68]">{cleanCount}/{rooms.length} Ready/Occupied</span>
        </div>

        {/* Proportional stacked bar */}
        <div className="w-full h-3.5 rounded-full overflow-hidden flex bg-slate-100" role="img" aria-label="Room status breakdown bar">
          {(Object.keys(counts) as Array<keyof typeof counts>).map(stage => {
            const c = counts[stage];
            if (c === 0) return null;
            return (
              <div
                key={stage}
                style={{ width: `${(c / total) * 100}%`, backgroundColor: STAGE_META[stage].dot }}
                title={`${STAGE_META[stage].label}: ${c}`}
              />
            );
          })}
        </div>

        {/* Legend chips */}
        <div className="flex flex-wrap gap-2 text-[11px] font-bold">
          {(Object.keys(counts) as Array<keyof typeof counts>).map(stage => (
            <span key={stage} className="inline-flex items-center gap-1 text-[#334155]">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: STAGE_META[stage].dot }} />
              {STAGE_META[stage].label}: <span className="tabular-nums">{counts[stage]}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};

export const LifecyclePipelineDiagram: React.FC<{
  rooms: FloorMapRoomNode[];
  selectedStage: string;
  onSelectStage: (stage: string) => void;
}> = ({ rooms, selectedStage, onSelectStage }) => {
  const stages: Array<{ key: FloorMapRoomNode["diagramStage"]; title: string; sub: string }> = [
    { key: "dirty", title: "1. Dirty", sub: "Needs clean" },
    { key: "in_progress", title: "2. Cleaning", sub: "In progress" },
    { key: "inspection", title: "3. Inspect", sub: "QC check" },
    { key: "clean", title: "4. Clean", sub: "Guest ready" }
  ];

  return (
    <div className="rounded-2xl bg-white border border-[#E6DCCB] shadow-sm p-3.5 overflow-x-auto no-scrollbar">
      <p className="text-xs font-extrabold uppercase tracking-wider text-[#4B5E73] mb-2.5">
        Room Turnover Flow Diagram (Tap stage to filter)
      </p>
      <div className="flex items-center gap-1.5 min-w-[520px]">
        {stages.map((st, idx) => {
          const count = rooms.filter(r => r.diagramStage === st.key).length;
          const meta = STAGE_META[st.key];
          const Icon = meta.icon;
          const active = selectedStage === st.key;
          return (
            <React.Fragment key={st.key}>
              <button
                type="button"
                onClick={() => onSelectStage(active ? "all" : st.key)}
                className={`flex-1 min-h-[64px] rounded-xl border-2 p-2.5 text-left transition-all ${
                  active ? `${meta.border} ${meta.bg} ring-2 ring-[#122B4A]/30` : "border-[#E6DCCB] bg-[#FAF6EE] hover:bg-white"
                }`}
              >
                <div className="flex items-center justify-between">
                  <Icon className="w-4 h-4" style={{ color: meta.dot }} />
                  <span className="text-base font-black tabular-nums text-[#122B4A]">{count}</span>
                </div>
                <p className="text-xs font-extrabold text-[#122B4A] mt-1">{st.title}</p>
                <p className="text-[10px] text-[#4B5E73]">{st.sub}</p>
              </button>
              {idx < stages.length - 1 ? (
                <ArrowRight className="w-4 h-4 text-[#0E5A68] shrink-0" aria-hidden="true" />
              ) : null}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

export const ArchitecturalFloorplanDiagram: React.FC<{
  rooms: FloorMapRoomNode[];
  stageFilter: string;
  onSelectRoom: (room: FloorMapRoomNode) => void;
}> = ({ rooms, stageFilter, onSelectRoom }) => {
  const floors = Array.from(new Set(rooms.map(r => r.floor))).sort((a, b) => a - b);

  return (
    <div className="space-y-4">
      {floors.map(floor => {
        const floorRooms = rooms
          .filter(r => r.floor === floor && (stageFilter === "all" || r.diagramStage === stageFilter))
          .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
        const topWing = floorRooms.filter((_, i) => i % 2 === 0);
        const bottomWing = floorRooms.filter((_, i) => i % 2 === 1);

        const renderRoomNode = (room: FloorMapRoomNode) => {
          const meta = STAGE_META[room.diagramStage];
          const Icon = meta.icon;
          const elapsedMin = room.activeTask?.startedAt
            ? Math.max(0, Math.floor((Date.now() - new Date(room.activeTask.startedAt).getTime()) / 60000))
            : null;
          const isUrgent =
            room.activeTask?.priority === "emergency" || room.activeTask?.type === "checkout";

          return (
            <button
              key={room.id}
              type="button"
              onClick={() => onSelectRoom(room)}
              data-testid={`floor-room-node-${room.roomNumber}`}
              className={`min-h-[86px] rounded-xl border-2 p-2.5 text-left flex flex-col justify-between transition-transform active:scale-95 ${meta.bg} ${meta.border} ${meta.text}`}
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <span className="text-lg font-black tabular-nums">{room.roomNumber}</span>
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              </div>
              <div className="space-y-0.5">
                <p className="text-[11px] font-extrabold leading-tight">{meta.label}</p>
                {elapsedMin !== null ? (
                  <p className="text-[10px] font-bold tabular-nums opacity-80">{elapsedMin}m elapsed</p>
                ) : isUrgent ? (
                  <p className="text-[10px] font-extrabold uppercase text-rose-700">
                    {room.activeTask?.priority === "emergency" ? "Emergency" : "Checkout"}
                  </p>
                ) : (
                  <p className="text-[10px] opacity-75 truncate">{room.roomTypeName}</p>
                )}
              </div>
            </button>
          );
        };

        return (
          <section key={floor} className="rounded-2xl bg-white border border-[#E6DCCB] shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#122B4A]">
                Floor {floor} Architectural Map
              </h3>
              <span className="text-xs font-semibold text-[#4B5E73]">{floorRooms.length} rooms</span>
            </div>

            {floorRooms.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4 text-center">No rooms match this stage on Floor {floor}.</p>
            ) : (
              <div className="space-y-2">
                {/* North Wing */}
                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                  {topWing.map(renderRoomNode)}
                </div>

                {/* Central Corridor Diagram Divider */}
                <div className="relative py-1.5 flex items-center justify-center">
                  <div className="w-full border-t-2 border-dashed border-[#CBD5E1]" />
                  <span className="absolute px-3 bg-white text-[10px] font-extrabold uppercase tracking-widest text-[#64748B]">
                    Floor {floor} Corridor
                  </span>
                </div>

                {/* South Wing */}
                {bottomWing.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                    {bottomWing.map(renderRoomNode)}
                  </div>
                ) : null}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
};

export const ChecklistFlowStrip: React.FC<{ checklist?: Record<string, boolean> }> = ({ checklist = {} }) => {
  const steps = [
    { key: "bed", label: "Bed" },
    { key: "bathroom", label: "Bath" },
    { key: "floor", label: "Floor" },
    { key: "amenities", label: "Amen." },
    { key: "minibar", label: "Bar" }
  ];
  return (
    <div className="flex items-center gap-1 pt-1" aria-label="Checklist progress">
      {steps.map((s, idx) => {
        const done = Boolean(checklist[s.key]);
        return (
          <React.Fragment key={s.key}>
            <div
              className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                done ? "bg-emerald-600 border-emerald-600 text-white" : "bg-slate-50 border-slate-300 text-slate-500"
              }`}
            >
              {s.label}
            </div>
            {idx < steps.length - 1 ? <span className="text-slate-300 text-[10px]">─</span> : null}
          </React.Fragment>
        );
      })}
    </div>
  );
};
