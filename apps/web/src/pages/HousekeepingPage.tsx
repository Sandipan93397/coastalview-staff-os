import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useAlarm } from "../context/AlarmContext";
import { WebAlarmAudio } from "../services/WebAlarmAudio";
import { StaffStatusBar } from "../components/routing/StaffStatusBar";
import { HousekeepingTaskDTO } from "@coastal-view/shared";
import {
  Sparkles,
  CheckCircle,
  AlertTriangle,
  Wrench,
  Volume2,
  VolumeX,
  LogOut,
  CheckSquare,
  Square,
  Plus,
  X,
  ArrowLeft,
  UserCheck,
  ShieldCheck,
  RotateCcw,
  Search
} from "lucide-react";

export const HousekeepingPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { activeAlarms } = useAlarm();
  const isManagerOrOwner = ["owner", "manager"].includes(user?.role || "");

  // Shift & Audio State
  const [isOnDuty, setIsOnDuty] = useState(true);
  const [audioUnlocked, setAudioUnlocked] = useState(WebAlarmAudio.isAudioUnlocked());

  // Task Board & Summary State
  const [tasks, setTasks] = useState<HousekeepingTaskDTO[]>([]);
  const [summary, setSummary] = useState<{
    dirtyRoomsCount: number;
    pendingTasksCount: number;
    inProgressCount: number;
    completedTodayCount: number;
    priorityCheckoutCount: number;
  }>({
    dirtyRoomsCount: 0,
    pendingTasksCount: 0,
    inProgressCount: 0,
    completedTodayCount: 0,
    priorityCheckoutCount: 0
  });

  const [categoryFilter, setCategoryFilter] = useState<"all" | "checkout" | "service" | "history">("all");
  const [activeTab, setActiveTab] = useState<"to_do" | "in_progress" | "done">("to_do");
  const [searchQuery, setSearchQuery] = useState("");

  // Users List for Staff Assignment
  const [usersList, setUsersList] = useState<{ id: string; fullName: string; role: string }[]>([]);

  // Assign Modal
  const [assignModalTask, setAssignModalTask] = useState<HousekeepingTaskDTO | null>(null);
  const [selectedStaffId, setSelectedStaffId] = useState("");
  const [assigning, setAssigning] = useState(false);

  // Inspection Modal
  const [inspectModalTask, setInspectModalTask] = useState<HousekeepingTaskDTO | null>(null);
  const [inspectStatus, setInspectStatus] = useState<"approved" | "reclean_needed">("approved");
  const [inspectNotes, setInspectNotes] = useState("");
  const [inspecting, setInspecting] = useState(false);

  // Checklist Modal State
  const [checklistModalTask, setChecklistModalTask] = useState<HousekeepingTaskDTO | null>(null);
  const [checklist, setChecklist] = useState<{
    bed: boolean;
    bathroom: boolean;
    floor: boolean;
    amenities: boolean;
    minibar: boolean;
  }>({
    bed: false,
    bathroom: false,
    floor: false,
    amenities: false,
    minibar: false
  });

  // Maintenance Report Modal
  const [showMaintenanceModal, setShowMaintenanceModal] = useState(false);
  const [maintRoomNumber, setMaintRoomNumber] = useState("");
  const [maintNote, setMaintNote] = useState("");
  const [maintPhoto, setMaintPhoto] = useState<string | null>(null);
  const [maintOutOfOrder, setMaintOutOfOrder] = useState(false);
  const [maintLoading, setMaintLoading] = useState(false);

  // Service Request Modal
  const [showServiceModal, setShowServiceModal] = useState(false);
  const [serviceRoomNumber, setServiceRoomNumber] = useState("");
  const [serviceType, setServiceType] = useState("Towels");
  const [serviceNote, setServiceNote] = useState("");
  const [serviceIsEmergency, setServiceIsEmergency] = useState(false);

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // 1. Fetch live tasks, shift & summary
  const fetchTasks = async () => {
    try {
      // Shift
      const shiftRes = await fetch("/api/v1/staff/shift");
      if (shiftRes.ok) {
        const data = await shiftRes.json();
        setIsOnDuty(data.shift?.on_duty ?? true);
      }

      // Housekeeping Tasks
      const res = await fetch("/api/v1/housekeeping/tasks");
      if (res.ok) {
        const data = await res.json();
        setTasks(data.tasks || []);
      }

      // Summary Counts
      const sumRes = await fetch("/api/v1/housekeeping/summary");
      if (sumRes.ok) {
        const sumData = await sumRes.json();
        setSummary(sumData);
      }

      // Fetch users for assignment (if manager/owner)
      if (isManagerOrOwner && usersList.length === 0) {
        try {
          const uRes = await fetch("/api/v1/users");
          if (uRes.ok) {
            const uData = await uRes.json();
            setUsersList((uData.users || []).filter((u: any) => ["housekeeping", "manager", "reception", "owner"].includes(u.role)));
          }
        } catch {}
      }
    } catch (err) {
      console.warn("Failed to fetch housekeeping tasks:", err);
    }
  };

  useEffect(() => {
    fetchTasks();
    const interval = setInterval(fetchTasks, 4000);
    return () => clearInterval(interval);
  }, []);

  // 2. Alarm Looping for Emergency & Housekeeping Requests
  useEffect(() => {
    const hasEmergency = activeAlarms.some(
      a => a.status === "active" && (a.alarmType === "housekeeping_emergency" || a.urgency === "critical")
    );
    if (hasEmergency && isOnDuty) {
      WebAlarmAudio.startAlarm(true);
    } else {
      const hasNormal = activeAlarms.some(
        a => a.status === "active" && a.category === "housekeeping"
      );
      if (hasNormal && isOnDuty) {
        // play alert chime
      } else {
        WebAlarmAudio.stopAlarm();
      }
    }
  }, [activeAlarms, isOnDuty]);

  // 3. Audio Unlock
  const handleUnlockAudio = async () => {
    const ok = await WebAlarmAudio.unlockAudio();
    setAudioUnlocked(ok);
    if (ok) showToast("Audio alerts active!");
  };

  // 4. Shift Toggle
  const handleToggleShift = async () => {
    try {
      const res = await fetch("/api/v1/staff/shift/toggle", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setIsOnDuty(data.shift.on_duty);
        showToast(data.shift.on_duty ? "Housekeeping: ON DUTY" : "Housekeeping: OFF DUTY");
      }
    } catch {
      showToast("Failed to toggle shift");
    }
  };

  // 5. Accept Task (Atomic Claim)
  const handleAcceptTask = async (taskId: string) => {
    try {
      const res = await fetch(`/api/v1/housekeeping/tasks/${taskId}/accept`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Claim failed. Already accepted by another housekeeper.");
        fetchTasks();
        return;
      }
      showToast(`Task claimed for Room ${data.task.room_number}`);
      WebAlarmAudio.stopAlarm();
      fetchTasks();
    } catch {
      alert("Error claiming task.");
    }
  };

  // 5b. Deliver Guest Room Items (Housekeeping only)
  const handleDeliverRoomItems = async (orderId: string, _alarmId?: string) => {
    try {
      const res = await fetch(`/api/v1/orders/${orderId}/delivered`, { method: "POST" });
      if (res.ok) {
        showToast("Room items delivered! Folio updated if charged.");
        fetchTasks();
      }
    } catch {
      showToast("Error delivering room items");
    }
  };

  // 6. Start Cleaning
  const handleStartCleaning = async (taskId: string) => {
    try {
      const res = await fetch(`/api/v1/housekeeping/tasks/${taskId}/start`, { method: "POST" });
      if (res.ok) {
        showToast("Cleaning started!");
        fetchTasks();
      }
    } catch {
      showToast("Error starting task");
    }
  };

  // 7. Complete Task & Mark Clean & Ready
  const handleCompleteTask = async (taskId: string) => {
    try {
      const res = await fetch(`/api/v1/housekeeping/tasks/${taskId}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checklist })
      });
      const data = await res.json();
      if (res.ok) {
        if (data.roomAvailable) {
          showToast(`Room ${data.task.room_number} marked CLEAN & AVAILABLE for reception!`);
        } else {
          showToast(`Service request on Room ${data.task.room_number} completed!`);
        }
        setChecklistModalTask(null);
        setChecklist({ bed: false, bathroom: false, floor: false, amenities: false, minibar: false });
        fetchTasks();
      }
    } catch {
      showToast("Error completing task");
    }
  };

  // 8. Assign Staff (Manager Direct Assignment)
  const handleAssignStaff = async () => {
    if (!assignModalTask || !selectedStaffId) return;
    const staff = usersList.find(u => u.id === selectedStaffId);
    if (!staff) return;

    setAssigning(true);
    try {
      const res = await fetch(`/api/v1/housekeeping/tasks/${assignModalTask.id}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ staffId: staff.id, staffName: staff.fullName })
      });
      if (res.ok) {
        showToast(`Task for Room ${assignModalTask.roomNumber} assigned to ${staff.fullName}`);
        setAssignModalTask(null);
        setSelectedStaffId("");
        fetchTasks();
      } else {
        const d = await res.json();
        alert(d.error || "Failed to assign task");
      }
    } catch {
      alert("Error assigning task");
    } finally {
      setAssigning(false);
    }
  };

  // 9. Inspect Completed Task (Manager Inspection)
  const handleInspectTask = async () => {
    if (!inspectModalTask) return;
    setInspecting(true);
    try {
      const res = await fetch(`/api/v1/housekeeping/tasks/${inspectModalTask.id}/inspect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: inspectStatus, notes: inspectNotes.trim() })
      });
      if (res.ok) {
        showToast(
          inspectStatus === "approved"
            ? `Room ${inspectModalTask.roomNumber} inspection approved!`
            : `Re-clean requested for Room ${inspectModalTask.roomNumber}`
        );
        setInspectModalTask(null);
        setInspectNotes("");
        fetchTasks();
      } else {
        const d = await res.json();
        alert(d.error || "Failed to submit inspection");
      }
    } catch {
      alert("Error submitting inspection");
    } finally {
      setInspecting(false);
    }
  };

  // 10. Submit Maintenance Defect
  const handleSubmitMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!maintRoomNumber || !maintNote) return;
    setMaintLoading(true);

    try {
      const res = await fetch("/api/v1/housekeeping/maintenance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomNumber: maintRoomNumber,
          note: maintNote,
          photoUrl: maintPhoto,
          markOutOfOrder: maintOutOfOrder
        })
      });

      if (res.ok) {
        showToast(`Maintenance reported for Room ${maintRoomNumber}. Manager alerted!`);
        setShowMaintenanceModal(false);
        setMaintRoomNumber("");
        setMaintNote("");
        setMaintPhoto(null);
        setMaintOutOfOrder(false);
        fetchTasks();
      }
    } catch {
      alert("Error reporting maintenance.");
    } finally {
      setMaintLoading(false);
    }
  };

  // 11. Submit Service Request
  const handleSubmitServiceRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serviceRoomNumber) return;

    try {
      const res = await fetch("/api/v1/housekeeping/service-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          roomNumber: serviceRoomNumber,
          type: serviceType,
          note: serviceNote,
          isEmergency: serviceIsEmergency
        })
      });

      const data = await res.json();
      if (!res.ok) {
        alert(data.error || "Failed to create service request");
        return;
      }

      showToast(`Created service request for Room ${serviceRoomNumber}`);
      setShowServiceModal(false);
      setServiceRoomNumber("");
      setServiceNote("");
      setServiceIsEmergency(false);
      fetchTasks();
    } catch {
      alert("Error creating service request");
    }
  };

  // Filter tasks by category & search query
  let filteredTasks = tasks;
  if (categoryFilter === "checkout") {
    filteredTasks = filteredTasks.filter(t => t.type === "checkout_clean");
  } else if (categoryFilter === "service") {
    filteredTasks = filteredTasks.filter(t => t.type === "guest_request");
  } else if (categoryFilter === "history") {
    filteredTasks = filteredTasks.filter(t => t.status === "done");
  }

  if (searchQuery.trim()) {
    const q = searchQuery.trim().toLowerCase();
    filteredTasks = filteredTasks.filter(
      t =>
        t.roomNumber.toLowerCase().includes(q) ||
        (t.note && t.note.toLowerCase().includes(q)) ||
        (t.acceptedByName && t.acceptedByName.toLowerCase().includes(q))
    );
  }

  // Partition tasks by status
  const todoTasks = filteredTasks.filter(t => t.status === "to_do");
  const inProgressTasks = filteredTasks.filter(t => t.status === "in_progress");
  const doneTasks = filteredTasks.filter(t => t.status === "done");

  const displayedTasks =
    categoryFilter === "history"
      ? doneTasks
      : activeTab === "to_do"
      ? todoTasks
      : activeTab === "in_progress"
      ? inProgressTasks
      : doneTasks;

  return (
    <div className="min-h-screen bg-[#f4f7f6] text-gray-900 font-sans pb-24">
      {/* Sound Warning Banner */}
      {!audioUnlocked && (
        <div
          onClick={handleUnlockAudio}
          className="bg-blue-600 text-white text-xs px-4 py-2 font-bold flex items-center justify-between cursor-pointer shadow"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle size={18} className="animate-pulse" />
            <span>Sound alerts are paused. Tap to enable live housekeeping chimes.</span>
          </div>
          <button className="bg-white text-blue-900 px-3 py-1 rounded-full text-xs font-black uppercase">
            Enable Alerts
          </button>
        </div>
      )}

      {/* Header */}
      <div className="max-w-5xl mx-auto px-4 pt-3">
        <StaffStatusBar onStatusChange={(onDuty) => setIsOnDuty(onDuty)} />
      </div>
      <header className="bg-white border-b border-gray-200 px-4 py-3 sticky top-0 z-40 shadow-sm">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => navigate("/")}
              title="Return to Dashboard"
              className="p-2 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-xl transition-colors flex items-center gap-1 text-xs font-bold"
            >
              <ArrowLeft size={18} />
              <span className="hidden sm:inline">Dashboard</span>
            </button>

            <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center font-bold shadow">
              <Sparkles size={22} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-base text-gray-900 leading-tight">Housekeeping</h1>
                <span className="text-[10px] bg-teal-100 text-teal-800 font-bold px-2 py-0.5 rounded-full uppercase">
                  {user?.role || "Staff"} · {user?.fullName || "User"}
                </span>
              </div>
              <p className="text-xs text-gray-500">Rooms Turnaround & Sanitization Hub</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Shift Switch */}
            <button
              onClick={handleToggleShift}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold transition-all shadow-sm ${
                isOnDuty
                  ? "bg-teal-700 text-white ring-2 ring-teal-500/50"
                  : "bg-gray-200 text-gray-700 hover:bg-gray-300"
              }`}
            >
              <div className={`w-2 h-2 rounded-full ${isOnDuty ? "bg-white animate-pulse" : "bg-gray-400"}`} />
              {isOnDuty ? "On Duty" : "Off Duty"}
            </button>

            {/* Audio Toggle */}
            <button
              onClick={handleUnlockAudio}
              className={`p-2 rounded-full transition-colors ${
                audioUnlocked ? "text-teal-700 hover:bg-teal-50" : "text-gray-400 hover:bg-gray-100"
              }`}
            >
              {audioUnlocked ? <Volume2 size={20} /> : <VolumeX size={20} />}
            </button>

            {/* Logout */}
            <button
              onClick={() => logout()}
              className="p-2 text-gray-400 hover:text-red-600 rounded-full transition-colors"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-4xl mx-auto px-4 py-4 space-y-4">
        {/* Toast */}
        {toastMessage && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-teal-900 text-white px-5 py-2.5 rounded-2xl shadow-xl text-sm font-semibold flex items-center gap-2 animate-bounce">
            <Sparkles size={16} className="text-teal-400" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Incoming Guest Room Item Requests (Housekeeping Only) */}
        {activeAlarms.filter(a => a.status === "active" && a.alarmType === "housekeeping_request").length > 0 && (
          <div className="bg-teal-50 border-2 border-teal-500 rounded-2xl p-4 shadow-md space-y-3 animate-pulse">
            <div className="flex justify-between items-center">
              <b className="text-sm font-black text-teal-900 flex items-center gap-2">
                <span>🛎️</span>
                <span>Incoming Guest Room Items Request</span>
              </b>
              <span className="bg-teal-600 text-white text-xs font-bold px-2.5 py-0.5 rounded-full">
                Action Required
              </span>
            </div>

            {activeAlarms
              .filter(a => a.status === "active" && a.alarmType === "housekeeping_request")
              .map(alarm => (
                <div key={alarm.id} className="bg-white p-3.5 rounded-xl border border-teal-200 flex justify-between items-center gap-3">
                  <div>
                    <span className="font-mono text-sm font-black bg-teal-800 text-white px-2.5 py-0.5 rounded-lg">
                      Room {alarm.roomNumber}
                    </span>
                    <p className="text-xs font-semibold text-neutral-800 mt-1">
                      {alarm.itemsSummary || alarm.description}
                    </p>
                  </div>
                  <button
                    data-testid={`hk-deliver-btn-${alarm.orderId || alarm.id}`}
                    onClick={() => handleDeliverRoomItems(alarm.orderId || "", alarm.id)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black px-4 py-2.5 rounded-xl shadow-md cursor-pointer flex items-center gap-1.5"
                  >
                    <CheckCircle size={15} />
                    <span>Delivered</span>
                  </button>
                </div>
              ))}
          </div>
        )}

        {/* Manager & Staff Metric Badges */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-white p-3 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
              🧹
            </div>
            <div>
              <p className="text-[10px] uppercase font-bold text-gray-500 tracking-wider">Dirty Rooms</p>
              <p className="text-lg font-black text-amber-700">{summary.dirtyRoomsCount}</p>
            </div>
          </div>
          <div className="bg-white p-3 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-red-100 text-red-800 flex items-center justify-center font-bold">
              🚪
            </div>
            <div>
              <p className="text-[10px] uppercase font-bold text-gray-500 tracking-wider">Priority Turns</p>
              <p className="text-lg font-black text-red-600">{summary.priorityCheckoutCount}</p>
            </div>
          </div>
          <div className="bg-white p-3 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center font-bold">
              ⏳
            </div>
            <div>
              <p className="text-[10px] uppercase font-bold text-gray-500 tracking-wider">In Progress</p>
              <p className="text-lg font-black text-blue-700">{summary.inProgressCount}</p>
            </div>
          </div>
          <div className="bg-white p-3 rounded-2xl border border-gray-200 shadow-sm flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold">
              ✅
            </div>
            <div>
              <p className="text-[10px] uppercase font-bold text-gray-500 tracking-wider">Cleaned Today</p>
              <p className="text-lg font-black text-emerald-700">{summary.completedTodayCount}</p>
            </div>
          </div>
        </div>

        {/* Quick Actions Row */}
        <div className="flex gap-2">
          <button
            onClick={() => setShowMaintenanceModal(true)}
            className="flex-1 bg-white hover:bg-gray-50 border border-gray-200 text-gray-800 p-3 rounded-2xl shadow-sm text-xs font-extrabold flex items-center justify-center gap-2"
          >
            <Wrench size={16} className="text-amber-600" />
            Report Room Defect
          </button>

          <button
            onClick={() => setShowServiceModal(true)}
            className="flex-1 bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-900 p-3 rounded-2xl shadow-sm text-xs font-extrabold flex items-center justify-center gap-2"
          >
            <Plus size={16} className="text-teal-700" />
            Request Service
          </button>
        </div>

        {/* Category Queue Switcher */}
        <div className="flex border-b border-gray-200 overflow-x-auto gap-2 pb-1 text-xs">
          {[
            { id: "all", label: "📋 All Tasks", count: tasks.filter(t => t.status !== "done").length },
            { id: "checkout", label: "🚪 Checkout Cleaning", count: tasks.filter(t => t.type === "checkout_clean" && t.status !== "done").length },
            { id: "service", label: "🛎️ Service Requests", count: tasks.filter(t => t.type === "guest_request" && t.status !== "done").length },
            { id: "history", label: "📜 History & Inspection", count: doneTasks.length }
          ].map(cat => (
            <button
              key={cat.id}
              onClick={() => setCategoryFilter(cat.id as any)}
              className={`px-3.5 py-2 font-bold rounded-xl whitespace-nowrap transition-all flex items-center gap-1.5 ${
                categoryFilter === cat.id
                  ? "bg-teal-800 text-white shadow-sm"
                  : "bg-white text-gray-600 border border-gray-200 hover:bg-gray-50"
              }`}
            >
              <span>{cat.label}</span>
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                  categoryFilter === cat.id ? "bg-white/20 text-white" : "bg-gray-100 text-gray-700"
                }`}
              >
                {cat.count}
              </span>
            </button>
          ))}
        </div>

        {/* Search & Sub-tabs */}
        <div className="flex flex-col sm:flex-row gap-2 justify-between items-stretch sm:items-center">
          {categoryFilter !== "history" && (
            <div className="grid grid-cols-3 gap-2 bg-gray-200/80 p-1.5 rounded-2xl flex-1">
              <button
                onClick={() => setActiveTab("to_do")}
                className={`py-2 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 ${
                  activeTab === "to_do" ? "bg-white text-teal-900 shadow" : "text-gray-600 hover:text-gray-900"
                }`}
              >
                <span>To Do</span>
                <span className="bg-teal-100 text-teal-800 px-2 py-0.5 rounded-full text-[10px]">
                  {todoTasks.length}
                </span>
              </button>

              <button
                onClick={() => setActiveTab("in_progress")}
                className={`py-2 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 ${
                  activeTab === "in_progress" ? "bg-white text-blue-900 shadow" : "text-gray-600 hover:text-gray-900"
                }`}
              >
                <span>In Progress</span>
                <span className="bg-blue-100 text-blue-800 px-2 py-0.5 rounded-full text-[10px]">
                  {inProgressTasks.length}
                </span>
              </button>

              <button
                onClick={() => setActiveTab("done")}
                className={`py-2 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 ${
                  activeTab === "done" ? "bg-white text-emerald-900 shadow" : "text-gray-600 hover:text-gray-900"
                }`}
              >
                <span>Done</span>
                <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full text-[10px]">
                  {doneTasks.length}
                </span>
              </button>
            </div>
          )}

          {/* Quick Room Search */}
          <div className="relative min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search room or note..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full bg-white border border-gray-300 rounded-xl pl-8 pr-3 py-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        </div>

        {/* Tasks List */}
        <div className="space-y-3">
          {displayedTasks.length === 0 ? (
            <div className="text-center py-16 text-gray-400 text-sm font-medium bg-white rounded-2xl border border-gray-200">
              No tasks found in this section.
            </div>
          ) : (
            displayedTasks.map(task => {
              const isEmergency = task.priority === "emergency";
              const isPriority = task.priority === "priority";

              return (
                <div
                  key={task.id}
                  className={`bg-white border-2 rounded-3xl p-5 shadow-sm space-y-3.5 transition-all ${
                    isEmergency
                      ? "border-red-500 shadow-red-500/20 animate-pulse bg-red-50/20"
                      : isPriority
                      ? "border-amber-400 bg-amber-50/10"
                      : "border-gray-200"
                  }`}
                >
                  {/* Task Header: BIG ROOM NUMBER & Priority Badge */}
                  <div className="flex items-center justify-between border-b border-gray-100 pb-3 flex-wrap gap-2">
                    <div className="flex items-center gap-3">
                      <div className="text-3xl font-black text-gray-900">
                        ROOM {task.roomNumber}
                      </div>

                      {/* Type Badge */}
                      <span className="text-[10px] bg-gray-100 text-gray-700 font-bold px-2.5 py-1 rounded-full uppercase">
                        {task.type === "checkout_clean"
                          ? "Checkout Clean"
                          : task.type === "guest_request"
                          ? "Service Request"
                          : "Maintenance"}
                      </span>
                    </div>

                    {/* Priority & Due Time */}
                    <div className="text-right">
                      {isEmergency ? (
                        <span className="bg-red-600 text-white text-xs font-black px-3 py-1 rounded-full uppercase tracking-wider animate-bounce inline-block">
                          Emergency
                        </span>
                      ) : isPriority ? (
                        <div className="inline-block bg-amber-500 text-white text-xs font-bold px-3 py-0.5 rounded-full uppercase">
                          Priority {task.neededBy ? `· Needed by ${task.neededBy}` : ""}
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400 font-medium">Standard</span>
                      )}
                    </div>
                  </div>

                  {/* Task Request Content — STRICT PRIVACY: NO GUEST NAMES */}
                  <div className="text-sm font-semibold text-gray-800">
                    {task.note ||
                      (task.type === "checkout_clean"
                        ? "Sanitize room, change linen and restock amenities."
                        : "Standard cleaning request")}
                  </div>

                  {/* Inspection Status Badge for Completed Tasks */}
                  {task.status === "done" && (
                    <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 flex items-center justify-between flex-wrap gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        {task.inspectionStatus === "approved" ? (
                          <span className="bg-emerald-100 text-emerald-800 font-bold px-2.5 py-1 rounded-lg flex items-center gap-1">
                            <ShieldCheck size={14} /> Inspected & Approved by {task.inspectedByName || "Manager"}
                          </span>
                        ) : task.inspectionStatus === "reclean_needed" ? (
                          <span className="bg-red-100 text-red-800 font-bold px-2.5 py-1 rounded-lg flex items-center gap-1">
                            <RotateCcw size={14} /> Re-clean requested: {task.inspectionNotes || "Needs attention"}
                          </span>
                        ) : (
                          <span className="bg-amber-100 text-amber-800 font-bold px-2.5 py-1 rounded-lg">
                            ⏳ Pending Manager Inspection
                          </span>
                        )}
                        {task.inspectedAt && (
                          <span className="text-gray-400 text-[11px]">
                            {new Date(task.inspectedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </span>
                        )}
                      </div>

                      {/* Checklist Summary */}
                      {task.checklist && Object.keys(task.checklist).length > 0 && (
                        <div className="flex items-center gap-1.5 text-[11px] text-gray-500">
                          <CheckCircle size={12} className="text-emerald-600" />
                          <span>Checklist verified (5 items)</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Photo if maintenance */}
                  {task.photoUrl && (
                    <div className="mt-2">
                      <img
                        src={task.photoUrl}
                        alt="Defect"
                        className="w-32 h-24 object-cover rounded-xl border border-gray-300"
                      />
                    </div>
                  )}

                  {/* Footer & Actions */}
                  <div className="flex items-center justify-between pt-1 flex-wrap gap-2">
                    <div className="text-xs text-gray-400">
                      {task.acceptedByName ? (
                        <span>
                          Assigned to: <span className="font-bold text-gray-700">{task.acceptedByName}</span>
                        </span>
                      ) : (
                        <span>Unclaimed</span>
                      )}
                    </div>

                    {/* Action Buttons based on status */}
                    <div className="flex items-center gap-2">
                      {/* Manager Staff Assignment Button */}
                      {isManagerOrOwner && task.status === "to_do" && (
                        <button
                          onClick={() => {
                            setAssignModalTask(task);
                            setSelectedStaffId(task.acceptedBy || "");
                          }}
                          className="bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold text-xs px-3 py-2 rounded-xl flex items-center gap-1"
                        >
                          <UserCheck size={14} />
                          Assign
                        </button>
                      )}

                      {task.status === "to_do" && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => handleAcceptTask(task.id)}
                            className="bg-teal-700 hover:bg-teal-800 text-white font-extrabold text-xs px-4 py-2.5 rounded-xl shadow transition-transform active:scale-95"
                          >
                            Accept
                          </button>
                          <button
                            onClick={() => handleStartCleaning(task.id)}
                            className="bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs px-3 py-2.5 rounded-xl shadow transition-transform active:scale-95"
                          >
                            Start
                          </button>
                        </div>
                      )}

                      {task.status === "in_progress" && (
                        <button
                          onClick={() => {
                            setChecklistModalTask(task);
                            setChecklist({ bed: false, bathroom: false, floor: false, amenities: false, minibar: false });
                          }}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs px-5 py-2.5 rounded-xl shadow transition-transform active:scale-95 flex items-center gap-1.5"
                        >
                          <CheckCircle size={15} />
                          Mark Clean & Ready
                        </button>
                      )}

                      {/* Manager Inspect Button on Done Tasks */}
                      {task.status === "done" && isManagerOrOwner && (
                        <button
                          onClick={() => {
                            setInspectModalTask(task);
                            setInspectStatus(task.inspectionStatus === "reclean_needed" ? "reclean_needed" : "approved");
                            setInspectNotes(task.inspectionNotes || "");
                          }}
                          className="bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs px-3 py-1.5 rounded-xl shadow flex items-center gap-1"
                        >
                          <ShieldCheck size={14} />
                          Inspect Room
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </main>

      {/* Manager Assign Modal */}
      {assignModalTask && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-extrabold text-gray-900 text-base flex items-center gap-2">
                <UserCheck size={18} className="text-teal-700" />
                Assign Staff: Room {assignModalTask.roomNumber}
              </h3>
              <button
                onClick={() => setAssignModalTask(null)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Select Team Member:</label>
              <select
                value={selectedStaffId}
                onChange={e => setSelectedStaffId(e.target.value)}
                className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-xs font-bold"
              >
                <option value="">-- Choose Staff Member --</option>
                {usersList.map(u => (
                  <option key={u.id} value={u.id}>
                    {u.fullName} ({u.role})
                  </option>
                ))}
              </select>
            </div>

            <div className="pt-2 flex gap-2">
              <button
                onClick={() => setAssignModalTask(null)}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-gray-100 text-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={handleAssignStaff}
                disabled={assigning || !selectedStaffId}
                className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-teal-700 hover:bg-teal-800 text-white shadow disabled:opacity-50"
              >
                {assigning ? "Assigning..." : "Confirm Assignment"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manager Inspection Modal */}
      {inspectModalTask && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-extrabold text-gray-900 text-base flex items-center gap-2">
                <ShieldCheck size={18} className="text-teal-700" />
                Inspect Cleaning: Room {inspectModalTask.roomNumber}
              </h3>
              <button
                onClick={() => setInspectModalTask(null)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-gray-700">Inspection Decision:</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setInspectStatus("approved")}
                  className={`p-3 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                    inspectStatus === "approved"
                      ? "border-emerald-500 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-500/30"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <CheckCircle size={18} className="text-emerald-600" />
                  <span>Approved & Clean</span>
                </button>

                <button
                  type="button"
                  onClick={() => setInspectStatus("reclean_needed")}
                  className={`p-3 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all ${
                    inspectStatus === "reclean_needed"
                      ? "border-red-500 bg-red-50 text-red-800 ring-2 ring-red-500/30"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <RotateCcw size={18} className="text-red-600" />
                  <span>Re-Clean Needed</span>
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Inspection Feedback / Notes:</label>
              <textarea
                rows={3}
                placeholder="e.g. Balcony glass smudged, please wipe down / All spotless!"
                value={inspectNotes}
                onChange={e => setInspectNotes(e.target.value)}
                className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-xs"
              />
            </div>

            <div className="pt-2 flex gap-2">
              <button
                onClick={() => setInspectModalTask(null)}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-gray-100 text-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={handleInspectTask}
                disabled={inspecting}
                className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-teal-700 hover:bg-teal-800 text-white shadow disabled:opacity-50"
              >
                {inspecting ? "Saving..." : "Submit Inspection"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cleaning Checklist Modal */}
      {checklistModalTask && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-2">
              <div>
                <h3 className="font-black text-gray-900 text-base">
                  Finish Cleaning: ROOM {checklistModalTask.roomNumber}
                </h3>
                <p className="text-xs text-gray-500">5-Point Sanitization Quality Checklist</p>
              </div>
              <button
                onClick={() => setChecklistModalTask(null)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2.5 text-xs font-semibold text-gray-700">
              {[
                { key: "bed", label: "Bed made & fresh linen changed" },
                { key: "bathroom", label: "Bathroom scrubbed & sanitized" },
                { key: "floor", label: "Floor swept & mopped" },
                { key: "amenities", label: "Toiletries, towels & water replenished" },
                { key: "minibar", label: "Minibar checked" }
              ].map(item => {
                const isChecked = (checklist as any)[item.key];
                return (
                  <label
                    key={item.key}
                    onClick={() =>
                      setChecklist(prev => ({ ...prev, [item.key]: !isChecked }))
                    }
                    className="flex items-center gap-3 p-2 rounded-xl border border-gray-100 hover:bg-gray-50 cursor-pointer"
                  >
                    {isChecked ? (
                      <CheckSquare size={18} className="text-emerald-600" />
                    ) : (
                      <Square size={18} className="text-gray-300" />
                    )}
                    <span>{item.label}</span>
                  </label>
                );
              })}
            </div>

            <div className="pt-2 flex gap-2">
              <button
                onClick={() => setChecklistModalTask(null)}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-gray-100 text-gray-600"
              >
                Cancel
              </button>
              <button
                onClick={() => handleCompleteTask(checklistModalTask.id)}
                className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-emerald-600 hover:bg-emerald-700 text-white shadow"
              >
                Mark Clean & Ready
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Maintenance Defect Modal */}
      {showMaintenanceModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitMaintenance}
            className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-extrabold text-amber-900 text-base flex items-center gap-2">
                <Wrench size={18} />
                Report Room Maintenance
              </h3>
              <button
                type="button"
                onClick={() => setShowMaintenanceModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Room Number:</label>
              <input
                type="text"
                required
                placeholder="e.g. 104"
                value={maintRoomNumber}
                onChange={e => setMaintRoomNumber(e.target.value)}
                className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-xs font-bold"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Problem Description:</label>
              <textarea
                required
                rows={3}
                placeholder="e.g. AC leaking water on floor / Balcony door lock jammed"
                value={maintNote}
                onChange={e => setMaintNote(e.target.value)}
                className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-xs"
              />
            </div>

            {/* Photo Capture / Sample */}
            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Photo Proof (Optional):</label>
              <input
                type="file"
                accept="image/*"
                onChange={e => {
                  const file = e.target.files?.[0];
                  if (file) {
                    const reader = new FileReader();
                    reader.onload = ev => setMaintPhoto(ev.target?.result as string);
                    reader.readAsDataURL(file);
                  }
                }}
                className="text-xs text-gray-500 w-full"
              />
              {maintPhoto && (
                <img src={maintPhoto} alt="Preview" className="w-20 h-16 object-cover rounded-lg border mt-1" />
              )}
            </div>

            {/* Mark Out of Order Toggle */}
            <label className="flex items-center gap-2 cursor-pointer bg-amber-50 p-2.5 rounded-xl border border-amber-200">
              <input
                type="checkbox"
                checked={maintOutOfOrder}
                onChange={e => setMaintOutOfOrder(e.target.checked)}
                className="rounded text-amber-600"
              />
              <span className="text-xs font-bold text-amber-900">
                Mark Room Out of Order immediately
              </span>
            </label>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMaintenanceModal(false)}
                className="flex-1 py-2 text-xs font-bold bg-gray-100 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={maintLoading}
                className="flex-1 py-2 text-xs font-extrabold bg-amber-600 hover:bg-amber-700 text-white rounded-xl shadow"
              >
                {maintLoading ? "Sending..." : "Submit to Manager"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Service Request Modal */}
      {showServiceModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitServiceRequest}
            className="bg-white rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-extrabold text-teal-900 text-base flex items-center gap-2">
                <Plus size={18} />
                Request Service on Room
              </h3>
              <button
                type="button"
                onClick={() => setShowServiceModal(false)}
                className="text-gray-400 hover:text-gray-600 p-1"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Occupied Room Number:</label>
              <input
                type="text"
                required
                placeholder="e.g. 101"
                value={serviceRoomNumber}
                onChange={e => setServiceRoomNumber(e.target.value)}
                className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-xs font-bold"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Service Category:</label>
              <select
                value={serviceType}
                onChange={e => setServiceType(e.target.value)}
                className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-xs"
              >
                {["Cleaning", "Towels", "Water", "Extra bed", "Amenities", "Laundry pickup", "Other"].map(opt => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-gray-700">Note / Instructions:</label>
              <input
                type="text"
                placeholder="e.g. 2 extra bath towels requested"
                value={serviceNote}
                onChange={e => setServiceNote(e.target.value)}
                className="w-full bg-gray-50 border border-gray-300 rounded-xl px-3 py-2 text-xs"
              />
            </div>

            {/* Emergency Toggle */}
            <label className="flex items-center gap-2 cursor-pointer bg-red-50 p-2.5 rounded-xl border border-red-200">
              <input
                type="checkbox"
                checked={serviceIsEmergency}
                onChange={e => setServiceIsEmergency(e.target.checked)}
                className="rounded text-red-600"
              />
              <span className="text-xs font-extrabold text-red-900">
                Emergency Request (Looping continuous alarm)
              </span>
            </label>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowServiceModal(false)}
                className="flex-1 py-2 text-xs font-bold bg-gray-100 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 py-2 text-xs font-extrabold bg-teal-700 hover:bg-teal-800 text-white rounded-xl shadow"
              >
                Dispatch
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
