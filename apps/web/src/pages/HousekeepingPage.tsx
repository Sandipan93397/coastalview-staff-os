import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useAuth } from "../context/AuthContext";
import { WebAlarmAudio } from "../services/WebAlarmAudio";
import { StaffStatusBar } from "../components/routing/StaffStatusBar";
import { AlarmBanner } from "../components/ui/AlarmBanner";
import { AppUpdateButton } from "../components/ui/AppUpdateButton";
import { startVisibilityPoll } from "../utils/visibilityPoll";
import { HousekeepingTaskDTO } from "@coastal-view/shared";
import {
  ReadinessDonutDiagram,
  LifecyclePipelineDiagram,
  ArchitecturalFloorplanDiagram,
  ChecklistFlowStrip,
  FloorMapRoomNode,
  STAGE_META
} from "../components/housekeeping/HousekeepingDiagrams";
import {
  LayoutGrid,
  ClipboardList,
  PackageCheck,
  Search,
  Wrench,
  Volume2,
  VolumeX,
  LogOut,
  RefreshCw,
  CheckSquare,
  Square,
  X,
  BellOff,
  Clock,
  ShieldCheck,
  UserCheck,
  Globe,
  ArchiveRestore
} from "lucide-react";

type HkLang = "en" | "hi";

const HK_COPY = {
  en: {
    title: "Housekeeping Command",
    onShift: "On Shift",
    offShift: "Off Shift",
    alarmReady: "Alarm Ready",
    enableAlarm: "Enable Alarm Sound",
    tabs: {
      diagram: "Floor Diagram",
      tasks: "Tasks",
      supplies: "Supplies",
      lostFound: "Lost & Found"
    },
    claimStart: "Claim & Start",
    completeChecklist: "Complete Checklist",
    inspect: "Inspect",
    assign: "Assign",
    toggleDnd: "Toggle DND",
    reportMaint: "Maintenance",
    logLostFound: "Log Lost & Found",
    requestLinen: "Request Linen / Supplies"
  },
  hi: {
    title: "हाउसकीपिंग कमांड",
    onShift: "ड्यूटी पर",
    offShift: "शिफ्ट बंद",
    alarmReady: "अलार्म तैयार",
    enableAlarm: "अलार्म ध्वनि चालू करें",
    tabs: {
      diagram: "फ्लोर डायग्राम",
      tasks: "कार्य",
      supplies: "सप्लाई",
      lostFound: "खोया-पाया"
    },
    claimStart: "स्वीकारें व शुरू करें",
    completeChecklist: "चेकलिस्ट पूरी करें",
    inspect: "निरीक्षण",
    assign: "सौंपें",
    toggleDnd: "DND बदलें",
    reportMaint: "मेंटेनेंस",
    logLostFound: "खोया-पाया दर्ज करें",
    requestLinen: "लिनन / सप्लाई मांगें"
  }
};

export const HousekeepingPage: React.FC = () => {
  const { user, logout } = useAuth();
  const isManagerOrOwner = ["owner", "manager"].includes(user?.role || "");
  const [lang, setLang] = useState<HkLang>("en");
  const copy = HK_COPY[lang];

  const [activeTab, setActiveTab] = useState<"diagram" | "tasks" | "supplies" | "lost_found">("diagram");
  const [stageFilter, setStageFilter] = useState<string>("all");
  const [taskStatusTab, setTaskStatusTab] = useState<"to_do" | "in_progress" | "done">("to_do");
  const [searchQuery, setSearchQuery] = useState("");
  const [isOnDuty, setIsOnDuty] = useState(true);
  const [audioUnlocked, setAudioUnlocked] = useState(WebAlarmAudio.isAudioUnlocked());

  useEffect(() => WebAlarmAudio.subscribeUnlockState(setAudioUnlocked), []);
  const [toast, setToast] = useState<string | null>(null);

  // Data
  const [floorRooms, setFloorRooms] = useState<FloorMapRoomNode[]>([]);
  const [tasks, setTasks] = useState<HousekeepingTaskDTO[]>([]);
  const [lostFound, setLostFound] = useState<any[]>([]);
  const [usersList, setUsersList] = useState<Array<{ id: string; fullName: string; role: string }>>([]);

  // Modals
  const [selectedRoomNode, setSelectedRoomNode] = useState<FloorMapRoomNode | null>(null);
  const [checklistTask, setChecklistTask] = useState<HousekeepingTaskDTO | null>(null);
  const [checklist, setChecklist] = useState<Record<string, boolean>>({
    bed: false,
    bathroom: false,
    floor: false,
    amenities: false,
    minibar: false
  });
  const [maintModalRoom, setMaintModalRoom] = useState<string | null>(null);
  const [maintNote, setMaintNote] = useState("");
  const [maintOoo, setMaintOoo] = useState(false);

  const [inspectTask, setInspectTask] = useState<HousekeepingTaskDTO | null>(null);
  const [inspectStatus, setInspectStatus] = useState<"approved" | "reclean_needed">("approved");
  const [inspectNotes, setInspectNotes] = useState("");

  const [assignTask, setAssignTask] = useState<HousekeepingTaskDTO | null>(null);
  const [assignStaffId, setAssignStaffId] = useState("");

  // Lost & Found form
  const [lfRoom, setLfRoom] = useState("");
  const [lfDesc, setLfDesc] = useState("");
  const [lfLoc, setLfLoc] = useState("Bedside / Drawer");

  // Linen / Supply form
  const [linenFloor, setLinenFloor] = useState(1);
  const [linenSelected, setLinenSelected] = useState<string[]>([]);
  const [linenNote, setLinenNote] = useState("");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const refreshData = useCallback(async () => {
    try {
      const [sRes, fRes, tRes, lfRes] = await Promise.all([
        fetch("/api/v1/staff/shift", { credentials: "include" }),
        fetch("/api/v1/housekeeping/floor-map", { credentials: "include" }),
        fetch("/api/v1/housekeeping/tasks", { credentials: "include" }),
        fetch("/api/v1/housekeeping/lost-found", { credentials: "include" })
      ]);
      if (sRes.ok) {
        const d = await sRes.json();
        setIsOnDuty(d.shift?.on_duty ?? true);
      }
      if (fRes.ok) {
        const d = await fRes.json();
        setFloorRooms(d.rooms || []);
      }
      if (tRes.ok) {
        const d = await tRes.json();
        setTasks(d.tasks || []);
      }
      if (lfRes.ok) {
        const d = await lfRes.json();
        setLostFound(d.items || []);
      }
      if (isManagerOrOwner && usersList.length === 0) {
        const uRes = await fetch("/api/v1/users", { credentials: "include" });
        if (uRes.ok) {
          const ud = await uRes.json();
          setUsersList(ud.users || []);
        }
      }
    } catch {}
  }, [isManagerOrOwner, usersList.length]);

  useEffect(() => {
    return startVisibilityPoll(refreshData, 4000);
  }, [refreshData]);

  const toggleShift = async () => {
    await fetch("/api/v1/staff/shift/toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ onDuty: !isOnDuty })
    });
    refreshData();
  };

  const claimAndStartTask = async (taskId: string) => {
    const aRes = await fetch(`/api/v1/housekeeping/tasks/${taskId}/accept`, {
      method: "POST",
      credentials: "include"
    });
    if (!aRes.ok) {
      const err = await aRes.json().catch(() => ({}));
      showToast(err.error || "Could not claim task");
      refreshData();
      return;
    }
    await fetch(`/api/v1/housekeeping/tasks/${taskId}/start`, {
      method: "POST",
      credentials: "include"
    });
    showToast("Task claimed & started");
    setSelectedRoomNode(null);
    refreshData();
  };

  const submitChecklistComplete = async () => {
    if (!checklistTask) return;
    const res = await fetch(`/api/v1/housekeeping/tasks/${checklistTask.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ checklist })
    });
    if (res.ok) {
      showToast(`Room ${checklistTask.roomNumber} marked Clean!`);
      setChecklistTask(null);
      refreshData();
    }
  };

  const toggleDnd = async (roomNumber: string) => {
    const res = await fetch("/api/v1/housekeeping/dnd", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ roomNumber })
    });
    if (res.ok) {
      const d = await res.json();
      showToast(`Room ${roomNumber} DND ${d.dndActive ? "ON" : "OFF"}`);
      setSelectedRoomNode(null);
      refreshData();
    }
  };

  const submitMaintenance = async () => {
    if (!maintModalRoom || !maintNote.trim()) return;
    const res = await fetch("/api/v1/housekeeping/maintenance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        roomNumber: maintModalRoom,
        note: maintNote.trim(),
        markOutOfOrder: maintOoo
      })
    });
    if (res.ok) {
      showToast(`Maintenance reported for Room ${maintModalRoom}`);
      setMaintModalRoom(null);
      setMaintNote("");
      setMaintOoo(false);
      refreshData();
    }
  };

  const submitLostFound = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lfRoom.trim() || !lfDesc.trim()) return;
    const res = await fetch("/api/v1/housekeeping/lost-found", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ roomNumber: lfRoom, itemDescription: lfDesc, locationFound: lfLoc })
    });
    if (res.ok) {
      showToast("Lost & Found logged and reception notified.");
      setLfRoom("");
      setLfDesc("");
      refreshData();
    }
  };

  const submitLinenRequest = async () => {
    if (linenSelected.length === 0) return;
    const res = await fetch("/api/v1/housekeeping/linen-request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ floor: linenFloor, items: linenSelected, note: linenNote })
    });
    if (res.ok) {
      showToast(`Restock request sent for Floor ${linenFloor}`);
      setLinenSelected([]);
      setLinenNote("");
    }
  };

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tasks.filter(t => {
      if (taskStatusTab === "to_do" && t.status !== "to_do") return false;
      if (taskStatusTab === "in_progress" && t.status !== "in_progress") return false;
      if (taskStatusTab === "done" && t.status !== "done") return false;
      if (q && !`${t.roomNumber} ${t.type} ${t.note || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tasks, taskStatusTab, searchQuery]);

  return (
    <div className="min-h-screen bg-[#FDFBF7] text-[#122B4A] pb-24 overflow-x-hidden">
      <AlarmBanner />
      {toast ? (
        <div role="status" className="fixed top-3 inset-x-4 z-50 max-w-md mx-auto rounded-2xl bg-[#122B4A] text-white px-4 py-3 text-sm font-bold shadow-xl text-center">
          {toast}
        </div>
      ) : null}

      {/* HEADER */}
      <header className="bg-gradient-to-r from-[#122B4A] to-[#0E5A68] text-white px-4 py-3 sticky top-0 z-30 shadow-md">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-extrabold">{copy.title}</h1>
            <p className="text-xs text-white/80">{user?.fullName}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={toggleShift}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-extrabold ${
                isOnDuty ? "bg-emerald-500 text-slate-950" : "bg-slate-600 text-white"
              }`}
            >
              {isOnDuty ? copy.onShift : copy.offShift}
            </button>
            <button
              type="button"
              onClick={async () => {
                await WebAlarmAudio.unlockAudio();
                setAudioUnlocked(WebAlarmAudio.isAudioUnlocked());
              }}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1 ${
                audioUnlocked ? "bg-emerald-500/25 text-emerald-100" : "bg-red-600 text-white"
              }`}
            >
              {audioUnlocked ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{audioUnlocked ? copy.alarmReady : copy.enableAlarm}</span>
            </button>
            <button
              type="button"
              onClick={() => setLang(l => (l === "en" ? "hi" : "en"))}
              aria-label="Toggle language"
              className="min-h-[40px] px-2.5 rounded-xl bg-white/15 text-xs font-bold inline-flex items-center gap-1"
            >
              <Globe className="w-3.5 h-3.5" /> {lang === "en" ? "हिन्दी" : "EN"}
            </button>
            <AppUpdateButton variant="light" />
            <button
              type="button"
              onClick={refreshData}
              aria-label="Refresh"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/15 flex items-center justify-center"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={logout}
              aria-label="Logout"
              className="min-h-[40px] min-w-[40px] rounded-xl bg-white/15 flex items-center justify-center"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="max-w-5xl mx-auto px-3 sm:px-4 pt-4 space-y-4">
        <StaffStatusBar onStatusChange={refreshData} />
        {/* Always show Readiness Donut Diagram at top */}
        <ReadinessDonutDiagram rooms={floorRooms} />

        {/* TAB 1: FLOORPLAN & FLOW DIAGRAM */}
        {activeTab === "diagram" ? (
          <div className="space-y-4">
            <LifecyclePipelineDiagram
              rooms={floorRooms}
              selectedStage={stageFilter}
              onSelectStage={setStageFilter}
            />
            <ArchitecturalFloorplanDiagram
              rooms={floorRooms}
              stageFilter={stageFilter}
              onSelectRoom={setSelectedRoomNode}
            />
          </div>
        ) : null}

        {/* TAB 2: TASKS BOARD */}
        {activeTab === "tasks" ? (
          <section className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#4B5E73]" />
              <input
                type="search"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Search room number or task..."
                className="w-full min-h-[48px] pl-10 pr-4 rounded-2xl bg-white border border-[#D4C7B2] text-sm"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(["to_do", "in_progress", "done"] as const).map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setTaskStatusTab(st)}
                  className={`min-h-[44px] rounded-xl text-xs font-extrabold ${
                    taskStatusTab === st ? "bg-[#122B4A] text-white" : "bg-white border border-[#D4C7B2]"
                  }`}
                >
                  {st === "to_do" ? "Pending" : st === "in_progress" ? "In Progress" : "Completed"}
                </button>
              ))}
            </div>

            {filteredTasks.length === 0 ? (
              <div className="rounded-2xl bg-white border border-[#E6DCCB] p-8 text-center text-sm text-[#4B5E73]">
                No tasks in this view.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredTasks.map(t => {
                  const elapsedMin = t.startedAt
                    ? Math.max(0, Math.floor((Date.now() - new Date(t.startedAt).getTime()) / 60000))
                    : null;
                  return (
                    <article key={t.id} className="rounded-2xl bg-white border border-[#E6DCCB] shadow-sm p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-2xl font-black text-[#122B4A]">Room {t.roomNumber}</span>
                          <p className="text-xs font-bold uppercase text-[#0E5A68]">{t.type} · {t.priority}</p>
                        </div>
                        {elapsedMin !== null ? (
                          <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-extrabold tabular-nums">
                            <Clock className="w-3 h-3 inline mr-1" /> {elapsedMin}m
                          </span>
                        ) : null}
                      </div>

                      {t.note ? <p className="text-xs text-[#4B5E73]">{t.note}</p> : null}

                      <ChecklistFlowStrip checklist={t.checklist} />

                      <div className="flex flex-wrap gap-2 pt-1">
                        {t.status === "to_do" ? (
                          <button
                            type="button"
                            onClick={() => claimAndStartTask(t.id)}
                            className="flex-1 min-h-[48px] px-3 rounded-xl bg-[#D95D14] text-white font-bold text-sm"
                          >
                            {copy.claimStart}
                          </button>
                        ) : null}
                        {t.status === "in_progress" ? (
                          <button
                            type="button"
                            onClick={() => {
                              setChecklistTask(t);
                              setChecklist({
                                bed: Boolean(t.checklist?.bed),
                                bathroom: Boolean(t.checklist?.bathroom),
                                floor: Boolean(t.checklist?.floor),
                                amenities: Boolean(t.checklist?.amenities),
                                minibar: Boolean(t.checklist?.minibar)
                              });
                            }}
                            className="flex-1 min-h-[48px] px-3 rounded-xl bg-[#0E5A68] text-white font-bold text-sm"
                          >
                            {copy.completeChecklist}
                          </button>
                        ) : null}
                        {isManagerOrOwner && t.status === "done" && t.inspectionStatus !== "approved" ? (
                          <button
                            type="button"
                            onClick={() => setInspectTask(t)}
                            className="min-h-[48px] px-3 rounded-xl bg-violet-700 text-white font-bold text-xs inline-flex items-center gap-1"
                          >
                            <ShieldCheck className="w-4 h-4" /> {copy.inspect}
                          </button>
                        ) : null}
                        {isManagerOrOwner && t.status !== "done" ? (
                          <button
                            type="button"
                            onClick={() => setAssignTask(t)}
                            className="min-h-[48px] px-3 rounded-xl border border-[#D4C7B2] text-xs font-bold inline-flex items-center gap-1"
                          >
                            <UserCheck className="w-4 h-4" /> {copy.assign}
                          </button>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* TAB 3: LINEN & SUPPLY RESTOCK */}
        {activeTab === "supplies" ? (
          <section className="rounded-2xl bg-white border border-[#E6DCCB] shadow-sm p-4 space-y-4">
            <h2 className="text-base font-extrabold">{copy.requestLinen}</h2>
            <div className="flex items-center gap-2">
              <label htmlFor="linen-floor" className="text-sm font-bold">Floor:</label>
              <select
                id="linen-floor"
                value={linenFloor}
                onChange={e => setLinenFloor(Number(e.target.value))}
                className="min-h-[44px] rounded-xl border border-[#D4C7B2] px-3 text-sm font-bold"
              >
                {[1, 2, 3].map(f => <option key={f} value={f}>Floor {f}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {["Bath Towels", "Hand Towels", "Bedsheets (King)", "Pillow Covers", "Soap & Shampoo", "Cleaning Spray & Mop"].map(item => {
                const on = linenSelected.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() =>
                      setLinenSelected(p => (p.includes(item) ? p.filter(x => x !== item) : [...p, item]))
                    }
                    className={`min-h-[48px] px-3 rounded-xl border text-xs font-bold text-left ${
                      on ? "border-[#0E5A68] bg-[#E6F4F6] text-[#0E5A68]" : "border-[#D4C7B2]"
                    }`}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
            <input
              type="text"
              value={linenNote}
              onChange={e => setLinenNote(e.target.value)}
              placeholder="Extra note (optional)..."
              className="w-full min-h-[48px] rounded-xl border border-[#D4C7B2] px-3 text-sm"
            />
            <button
              type="button"
              disabled={linenSelected.length === 0}
              onClick={submitLinenRequest}
              className="w-full min-h-[48px] rounded-xl bg-[#D95D14] disabled:bg-slate-300 text-white font-bold text-sm"
            >
              Send Supply Request
            </button>
          </section>
        ) : null}

        {/* TAB 4: LOST & FOUND */}
        {activeTab === "lost_found" ? (
          <section className="space-y-4">
            <form onSubmit={submitLostFound} className="rounded-2xl bg-white border border-[#E6DCCB] shadow-sm p-4 space-y-3">
              <h2 className="text-base font-extrabold">{copy.logLostFound}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  value={lfRoom}
                  onChange={e => setLfRoom(e.target.value)}
                  placeholder="Room number (e.g. 105)"
                  className="min-h-[48px] rounded-xl border border-[#D4C7B2] px-3 text-sm"
                />
                <input
                  type="text"
                  value={lfLoc}
                  onChange={e => setLfLoc(e.target.value)}
                  placeholder="Where found (e.g. Under pillow)"
                  className="min-h-[48px] rounded-xl border border-[#D4C7B2] px-3 text-sm"
                />
              </div>
              <input
                type="text"
                value={lfDesc}
                onChange={e => setLfDesc(e.target.value)}
                placeholder="Item description (e.g. Black phone charger)..."
                className="w-full min-h-[48px] rounded-xl border border-[#D4C7B2] px-3 text-sm"
              />
              <button type="submit" className="w-full min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm">
                Log Item & Notify Reception
              </button>
            </form>

            <div className="space-y-2">
              {lostFound.map(it => (
                <div key={it.id} className="rounded-2xl bg-white border border-[#E6DCCB] p-3.5 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-bold">Room {it.room_number} · {it.item_description}</p>
                    <p className="text-xs text-[#4B5E73]">{it.location_found} · by {it.reported_by_name}</p>
                  </div>
                  <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-900">{it.status}</span>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </main>

      {/* BOTTOM NAVIGATION BAR */}
      <nav aria-label="Housekeeping Navigation" className="fixed bottom-0 inset-x-0 z-40 bg-white border-t border-[#E6DCCB]">
        <div className="max-w-3xl mx-auto grid grid-cols-4">
          {(
            [
              { id: "diagram", label: copy.tabs.diagram, icon: LayoutGrid },
              { id: "tasks", label: copy.tabs.tasks, icon: ClipboardList },
              { id: "supplies", label: copy.tabs.supplies, icon: PackageCheck },
              { id: "lost_found", label: copy.tabs.lostFound, icon: ArchiveRestore }
            ] as const
          ).map(t => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                data-testid={`hk-tab-${t.id}`}
                className={`min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-bold ${
                  active ? "text-[#D95D14]" : "text-[#4B5E73]"
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ROOM NODE ACTION MODAL */}
      {selectedRoomNode ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <div role="dialog" aria-modal="true" className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-black">Room {selectedRoomNode.roomNumber}</h2>
                <p className="text-xs text-[#4B5E73]">
                  Floor {selectedRoomNode.floor} · {selectedRoomNode.roomTypeName} · {STAGE_META[selectedRoomNode.diagramStage].label}
                </p>
              </div>
              <button type="button" onClick={() => setSelectedRoomNode(null)} aria-label="Close" className="min-h-[44px] min-w-[44px] flex items-center justify-center">
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedRoomNode.activeTask ? (
              <div className="rounded-xl bg-[#FAF6EE] border border-[#E6DCCB] p-3 space-y-2">
                <p className="text-xs font-bold uppercase text-[#0E5A68]">
                  Active Task: {selectedRoomNode.activeTask.type} ({selectedRoomNode.activeTask.status})
                </p>
                <ChecklistFlowStrip checklist={selectedRoomNode.activeTask.checklist} />
                {selectedRoomNode.activeTask.status === "pending" ? (
                  <button
                    type="button"
                    onClick={() => claimAndStartTask(selectedRoomNode.activeTask!.id)}
                    className="w-full min-h-[48px] rounded-xl bg-[#D95D14] text-white font-bold text-sm"
                  >
                    {copy.claimStart}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const fullTask = tasks.find(x => x.id === selectedRoomNode.activeTask!.id);
                      if (fullTask) {
                        setChecklistTask(fullTask);
                        setSelectedRoomNode(null);
                      }
                    }}
                    className="w-full min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm"
                  >
                    {copy.completeChecklist}
                  </button>
                )}
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => toggleDnd(selectedRoomNode.roomNumber)}
                className="min-h-[48px] px-3 rounded-xl border border-orange-500 text-orange-700 font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <BellOff className="w-4 h-4" /> {copy.toggleDnd}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMaintModalRoom(selectedRoomNode.roomNumber);
                  setSelectedRoomNode(null);
                }}
                className="min-h-[48px] px-3 rounded-xl border border-slate-400 text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <Wrench className="w-4 h-4" /> {copy.reportMaint}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* CHECKLIST MODAL */}
      {checklistTask ? (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <div role="dialog" aria-modal="true" className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold">Room {checklistTask.roomNumber} · 5-Point Checklist</h2>
              <button type="button" onClick={() => setChecklistTask(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            {[
              { key: "bed", label: "Bed Linen & Pillows Fresh" },
              { key: "bathroom", label: "Bathroom Sanitized & Towels Replaced" },
              { key: "floor", label: "Floor Vacuumed & Mopped" },
              { key: "amenities", label: "Water, Tea/Coffee & Toiletries Stocked" },
              { key: "minibar", label: "Minibar Checked & AC/Lights Reset" }
            ].map(row => (
              <button
                key={row.key}
                type="button"
                onClick={() => setChecklist(p => ({ ...p, [row.key]: !p[row.key] }))}
                className={`w-full min-h-[48px] px-3 rounded-xl border flex items-center gap-3 text-left text-sm font-semibold ${
                  checklist[row.key] ? "border-[#0E5A68] bg-[#E6F4F6]" : "border-[#D4C7B2]"
                }`}
              >
                {checklist[row.key] ? <CheckSquare className="w-5 h-5 text-[#0E5A68]" /> : <Square className="w-5 h-5 text-slate-400" />}
                <span>{row.label}</span>
              </button>
            ))}
            <button type="button" onClick={submitChecklistComplete} className="w-full min-h-[48px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm">
              Mark Room Clean & Ready
            </button>
          </div>
        </div>
      ) : null}

      {/* MAINTENANCE MODAL */}
      {maintModalRoom ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-3xl bg-white p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold">Maintenance · Room {maintModalRoom}</h2>
              <button type="button" onClick={() => setMaintModalRoom(null)} aria-label="Close"><X className="w-5 h-5" /></button>
            </div>
            <textarea value={maintNote} onChange={e => setMaintNote(e.target.value)} rows={3} placeholder="Describe plumbing, AC, electrical issue..." className="w-full rounded-xl border border-[#D4C7B2] p-3 text-sm" />
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={maintOoo} onChange={e => setMaintOoo(e.target.checked)} className="w-5 h-5" />
              Mark Room Out of Order (Maintenance)
            </label>
            <button type="button" onClick={submitMaintenance} className="w-full min-h-[48px] rounded-xl bg-red-600 text-white font-bold text-sm">
              Submit Maintenance Report
            </button>
          </div>
        </div>
      ) : null}

      {/* MANAGER INSPECT MODAL */}
      {inspectTask ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-3xl bg-white p-5 space-y-3">
            <h2 className="text-lg font-extrabold">Inspect Room {inspectTask.roomNumber}</h2>
            <select value={inspectStatus} onChange={e => setInspectStatus(e.target.value as any)} className="w-full min-h-[44px] rounded-xl border px-3 text-sm">
              <option value="approved">Approved (Guest Ready)</option>
              <option value="reclean_needed">Re-clean Needed</option>
            </select>
            <input type="text" value={inspectNotes} onChange={e => setInspectNotes(e.target.value)} placeholder="Inspection notes..." className="w-full min-h-[44px] rounded-xl border px-3 text-sm" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setInspectTask(null)} className="min-h-[44px] px-4 rounded-xl border font-bold text-sm">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  await fetch(`/api/v1/housekeeping/tasks/${inspectTask.id}/inspect`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    credentials: "include",
                    body: JSON.stringify({ status: inspectStatus, notes: inspectNotes })
                  });
                  setInspectTask(null);
                  refreshData();
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-violet-700 text-white font-bold text-sm"
              >
                Save Inspection
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* MANAGER ASSIGN MODAL */}
      {assignTask ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-3xl bg-white p-5 space-y-3">
            <h2 className="text-lg font-extrabold">Assign Room {assignTask.roomNumber}</h2>
            <select value={assignStaffId} onChange={e => setAssignStaffId(e.target.value)} className="w-full min-h-[44px] rounded-xl border px-3 text-sm">
              <option value="">Select staff...</option>
              {usersList.filter(u => u.role === "housekeeping").map(u => (
                <option key={u.id} value={u.id}>{u.fullName}</option>
              ))}
            </select>
            <div className="flex gap-2">
              <button type="button" onClick={() => setAssignTask(null)} className="min-h-[44px] px-4 rounded-xl border font-bold text-sm">Cancel</button>
              <button
                type="button"
                disabled={!assignStaffId}
                onClick={async () => {
                  const selected = usersList.find(u => u.id === assignStaffId);
                  try {
                    const res = await fetch(`/api/v1/housekeeping/tasks/${assignTask.id}/assign`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      credentials: "include",
                      body: JSON.stringify({
                        staffId: assignStaffId,
                        staffName: selected?.fullName || "Housekeeping Staff"
                      })
                    });
                    if (!res.ok) {
                      const err = await res.json().catch(() => ({}));
                      alert(err.error || "Failed to assign housekeeping task.");
                      return;
                    }
                    setAssignTask(null);
                    refreshData();
                  } catch {
                    alert("Network error while assigning task.");
                  }
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-[#0E5A68] text-white font-bold text-sm"
              >
                Assign
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
export default HousekeepingPage;
