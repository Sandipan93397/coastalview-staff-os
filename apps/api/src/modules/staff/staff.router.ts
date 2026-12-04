import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { logAudit } from "../audit/audit.service.js";
import { getAllDevices } from "../devices/devices.service.js";
import { setStaffShiftStatus } from "../routing/routing.service.js";
import { isDemoUser } from "../../utils/demo-users.js";

export const staffRouter = Router();

// Shift Management
staffRouter.get("/shift", requireAuth, (req: Request, res: Response) => {
  const userId = req.user!.id;
  const shift = db.getStaffShift(userId);
  res.json({ success: true, shift });
});

staffRouter.post("/shift/toggle", requireAuth, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const { onDuty } = req.body || {};
  const current = db.getStaffShift(userId);
  const nextOnDuty = typeof onDuty === "boolean" ? onDuty : !(current?.on_duty ?? false);
  await setStaffShiftStatus(userId, nextOnDuty, userId, db);
  const shift = db.getStaffShift(userId);

  logAudit({
    userId,
    action: "staff:shift_toggled",
    entityType: "staff_shift",
    entityId: userId,
    afterState: { onDuty: shift?.on_duty ?? nextOnDuty },
    ipAddress: null
  });

  res.json({ success: true, shift });
});

// Manager/Owner: Consolidated Staff Roster with live shift & device counts
staffRouter.get("/roster", requireAuth, requireRole(["owner", "manager"]), (_req: Request, res: Response) => {
  const allUsers = db.getUsers();
  const placeholderNames = new Set(["hotel owner", "hotel manager", "lead cook", "second cook"]);
  const hasRealStaff = allUsers.some(u => !placeholderNames.has((u.full_name || "").trim().toLowerCase()));
  const users = hasRealStaff
    ? allUsers.filter(u => !placeholderNames.has((u.full_name || "").trim().toLowerCase()))
    : allUsers;
  const roles = db.getRoles();
  const roleMap = new Map(roles.map(r => [r.id, r.name]));
  const shifts = db.getStaffShifts();
  const shiftMap = new Map(shifts.map(s => [s.staff_id, s]));
  const devices = getAllDevices();

  const roster = users.map(u => {
    const roleName = roleMap.get(u.role_id) || "staff";
    const shift = shiftMap.get(u.id);
    const boundDevices = devices.filter(d => d.userId === u.id);
    return {
      id: u.id,
      username: (u.username || u.email.split("@")[0]).toLowerCase(),
      fullName: u.full_name,
      email: u.email,
      mobile: u.mobile || null,
      role: roleName,
      roleId: u.role_id,
      leadCook: Boolean(u.lead_cook),
      totpEnabled: Boolean(u.totp_enabled),
      mustChangePassword: Boolean(u.must_change_password),
      isDemo: isDemoUser(u),
      isActive: u.is_active !== false,
      hasPin: Boolean(u.pin_hash),
      onDuty: shift ? shift.on_duty : false,
      shiftStart: shift?.shift_start || null,
      shiftEnd: shift?.shift_end || null,
      deviceCount: boundDevices.length,
      lastLoginAt: u.last_login_at || null
    };
  });

  res.json({ success: true, staff: roster, roles });
});

// Manager/Owner: Toggle any staff member's On-Duty shift
staffRouter.post("/:staffId/shift/toggle", requireAuth, requireRole(["owner", "manager"]), async (req: Request, res: Response) => {
  const staffId = String(req.params.staffId);
  const user = db.findUserById(staffId);
  if (!user) {
    return res.status(404).json({ error: "Staff user not found." });
  }

  const { onDuty } = req.body || {};
  const current = db.getStaffShift(staffId);
  const nextOnDuty = typeof onDuty === "boolean" ? onDuty : !(current?.on_duty ?? false);
  await setStaffShiftStatus(staffId, nextOnDuty, req.user!.id, db);
  const shift = db.getStaffShift(staffId);

  logAudit({
    userId: req.user?.id,
    action: "staff:shift_toggled_by_manager",
    entityType: "staff_shift",
    entityId: staffId,
    afterState: { staffName: user.full_name, onDuty: shift?.on_duty ?? nextOnDuty },
    ipAddress: null
  });

  res.json({ success: true, shift });
});

// Manager/Owner: Attendance Log (punch-in / punch-out history)
staffRouter.get("/attendance", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const date = typeof req.query.date === "string" && req.query.date ? req.query.date : undefined;
  const staffId = typeof req.query.staffId === "string" && req.query.staffId ? req.query.staffId : undefined;

  const records = db.getStaffAttendance({ date, staffId });
  res.json({ success: true, attendance: records });
});

// Manager/Owner: Staff Workload & Daily/Monthly Order-Taking Records
staffRouter.get("/workload", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const dateFilter = typeof req.query.date === "string" && req.query.date ? req.query.date : undefined;
  const monthFilter = typeof req.query.month === "string" && /^\d{4}-\d{2}$/.test(req.query.month) ? req.query.month : undefined;
  const staffIdFilter = typeof req.query.staffId === "string" && req.query.staffId ? req.query.staffId : undefined;
  const matchesPeriod = (iso?: string | null) => {
    if (!iso) return !dateFilter && !monthFilter;
    if (dateFilter) return iso.slice(0, 10) === dateFilter;
    if (monthFilter) return iso.slice(0, 7) === monthFilter;
    return true;
  };

  const nowMs = Date.now();
  const allUsers = db.getUsers();
  const userNameMap = new Map(allUsers.map(u => [u.id, u.full_name]));
  const users = allUsers.filter(u => u.is_active !== false);
  const roles = db.getRoles();
  const roleMap = new Map(roles.map(r => [r.id, r.name]));
  const shifts = db.getStaffShifts();
  const shiftMap = new Map(shifts.map(s => [s.staff_id, s]));
  const allAttendance = db.getStaffAttendance({}).filter(a => matchesPeriod(a.punch_in_at));
  const allOrders = db.getOrders().filter(o => matchesPeriod(o.created_at));
  const allHkTasks = db.getHousekeepingTasks().filter((t: any) => matchesPeriod(t.created_at));
  const allKots = (db.data.kots || []).filter((k: any) => matchesPeriod(k.created_at));
  const allOffers = (db.data.jobOffers || []).filter((j: any) => matchesPeriod(j.offered_at));
  const allStays = (db.data.stays || []).filter((s: any) => matchesPeriod(s.check_in_at));
  const kotByOrderId = new Map<string, any>();
  for (const k of allKots) {
    if (k.order_id && !kotByOrderId.has(k.order_id)) kotByOrderId.set(k.order_id, k);
  }

  const orderTakenByUser = (o: any, uid: string) =>
    o.created_by_user_id === uid || o.created_by === uid || o.placed_by === uid;

  const rows = users.map(u => {
    const role = roleMap.get(u.role_id) || "staff";
    const shift = shiftMap.get(u.id);
    const punches = allAttendance.filter(a => a.staff_id === u.id);
    let totalDutyMinutes = 0;
    for (const p of punches) {
      if (typeof p.duration_minutes === "number") {
        totalDutyMinutes += p.duration_minutes;
      } else if (p.punch_in_at && !p.punch_out_at) {
        totalDutyMinutes += Math.max(0, Math.round((nowMs - new Date(p.punch_in_at).getTime()) / 60000));
      }
    }

    const ordersTakenList = allOrders.filter(o => orderTakenByUser(o, u.id));
    const ordersTaken = ordersTakenList.length;
    const ordersDelivered = allOrders.filter(o => o.assigned_waiter_id === u.id && o.status === "delivered").length;
    const ordersApproved = allOrders.filter(o => o.approved_by === u.full_name || o.approved_by === u.id).length;
    const kotsPrepared = allKots.filter((k: any) => (k.completed_by === u.id || k.accepted_by === u.id) && ["ready", "served", "completed"].includes(k.status)).length;
    const totalOrderRevenuePaise = ordersTakenList
      .filter(o => o.status !== "cancelled" && o.status !== "rejected")
      .reduce((sum, o) => sum + (Number(o.total_paise) || 0), 0);

    let completedWork = 0;
    let inProgressWork = 0;
    let workSummary = "";

    if (role === "waiter") {
      const myOrders = allOrders.filter(o => o.assigned_waiter_id === u.id || orderTakenByUser(o, u.id));
      const delivered = myOrders.filter(o => o.status === "delivered").length;
      const active = myOrders.filter(o => !["delivered", "cancelled", "rejected"].includes(o.status)).length;
      completedWork = Math.max(delivered, ordersTaken);
      inProgressWork = active;
      workSummary = `${ordersTaken} taken, ${delivered} delivered, ${active} active`;
    } else if (role === "housekeeping") {
      const myTasks = allHkTasks.filter((t: any) => t.accepted_by === u.id);
      const done = myTasks.filter((t: any) => t.status === "done" || t.status === "completed").length;
      const active = myTasks.filter((t: any) => t.status === "in_progress" || t.status === "accepted").length;
      const lf = (db.data.lostAndFoundItems || []).filter((l: any) => l.reported_by === u.id).length;
      completedWork = done + lf;
      inProgressWork = active;
      workSummary = `${done} rooms cleaned${lf ? `, ${lf} L&F` : ""}`;
    } else if (role === "cook") {
      const doneKots = allKots.filter((k: any) => (k.completed_by === u.id || k.accepted_by === u.id || !k.completed_by) && ["ready", "served", "completed"].includes(k.status)).length;
      const activeKots = allKots.filter((k: any) => ["new", "preparing", "accepted"].includes(k.status)).length;
      completedWork = kotsPrepared || doneKots;
      inProgressWork = activeKots;
      workSummary = `${completedWork} KOTs ready/done`;
    } else if (role === "reception") {
      const checkins = allStays.filter((s: any) => s.checked_in_by === u.id).length;
      completedWork = checkins + ordersApproved + ordersTaken;
      workSummary = `${checkins} check-ins, ${ordersTaken} orders taken, ${ordersApproved} approved`;
    } else {
      completedWork = ordersApproved + ordersTaken;
      workSummary = `${ordersTaken} orders taken, ${ordersApproved} approvals`;
    }

    const myOffers = allOffers.filter((j: any) => j.staff_id === u.id || j.user_id === u.id);
    const ringingCount = myOffers.filter((j: any) => j.status === "offered").length;
    const acceptedOffers = myOffers.filter((j: any) => j.status === "accepted");
    const acceptedCount = acceptedOffers.length;
    const takenByOtherCount = myOffers.filter(
      (j: any) => j.status === "cancelled" && j.cancel_reason === "taken_by_other"
    ).length;
    const rejectedCount = myOffers.filter((j: any) => j.status === "rejected").length;
    const timedOutCount = myOffers.filter((j: any) => j.status === "expired").length;
    const acceptTimes = acceptedOffers
      .map((j: any) => Number(j.time_to_accept_ms))
      .filter((ms: number) => Number.isFinite(ms) && ms >= 0);
    const avgAcceptTimeSec =
      acceptTimes.length > 0
        ? Math.round(acceptTimes.reduce((s: number, v: number) => s + v, 0) / acceptTimes.length / 1000)
        : null;
    const rejectedOrMissed = rejectedCount + timedOutCount;

    return {
      staffId: u.id,
      fullName: u.full_name,
      role,
      onDuty: Boolean(shift?.on_duty),
      punchCount: punches.length,
      totalDutyMinutes,
      completedWork,
      inProgressWork,
      rejectedOrMissed,
      ringingCount,
      acceptedCount,
      takenByOtherCount,
      rejectedCount,
      timedOutCount,
      avgAcceptTimeSec,
      ordersTaken,
      ordersDelivered,
      ordersApproved,
      kotsPrepared,
      totalOrderRevenuePaise,
      workSummary
    };
  });

  rows.sort((a, b) => b.completedWork - a.completedWork || b.ordersTaken - a.ordersTaken || b.totalDutyMinutes - a.totalDutyMinutes);
  const maxWork = Math.max(0, ...rows.map(r => r.completedWork));

  const ranked = rows.map((r, idx) => ({
    ...r,
    rank: idx + 1,
    activityStatus:
      r.completedWork > 0 && r.completedWork === maxWork
        ? "top"
        : r.completedWork > 0 || r.inProgressWork > 0
          ? "active"
          : "idle"
  }));

  const allOrderItems = db.data.orderItems || [];
  const orderRecords = allOrders
    .filter(o => {
      if (!staffIdFilter) return true;
      const kot = kotByOrderId.get(o.id);
      return (
        orderTakenByUser(o, staffIdFilter) ||
        o.assigned_waiter_id === staffIdFilter ||
        o.approved_by === staffIdFilter ||
        o.approved_by === userNameMap.get(staffIdFilter) ||
        kot?.accepted_by === staffIdFilter ||
        kot?.completed_by === staffIdFilter
      );
    })
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 250)
    .map(o => {
      const kot = kotByOrderId.get(o.id);
      const takenUid = o.created_by_user_id || o.created_by || o.placed_by || null;
      const takenByName =
        o.placed_by_name ||
        (takenUid ? userNameMap.get(takenUid) : null) ||
        (o.source === "guest_portal" ? "Guest Portal" : "Staff");
      const takenByRole = o.placed_by_role || (takenUid ? roleMap.get(allUsers.find(u => u.id === takenUid)?.role_id || "") : null) || o.source || "";
      const items = allOrderItems
        .filter((it: any) => it.order_id === o.id)
        .map((it: any) => `${it.quantity}× ${it.item_name || it.name || "Item"}`)
        .join(", ");
      const location =
        o.target_type === "room" && o.room_number
          ? `Room ${o.room_number}`
          : o.target_type === "table" && o.table_number
            ? `Table ${o.table_number}`
            : "Takeaway";
      const cookId = kot?.completed_by || kot?.accepted_by || null;
      return {
        id: o.id,
        orderNumber: o.order_number,
        createdAt: o.created_at,
        location,
        itemsSummary: items || "Order items",
        totalPaise: Number(o.total_paise) || 0,
        status: o.status,
        source: o.source || "staff",
        takenByUserId: takenUid,
        takenByName,
        takenByRole,
        approvedBy: o.approved_by || null,
        assignedWaiterId: o.assigned_waiter_id || null,
        assignedWaiterName: o.assigned_waiter_id ? userNameMap.get(o.assigned_waiter_id) || "Waiter" : null,
        cookId,
        cookName: cookId ? userNameMap.get(cookId) || "Cook" : null
      };
    });

  res.json({ success: true, workload: ranked, orderRecords });
});

// 1. Get consolidated staff tasks based on role
staffRouter.get("/tasks", requireAuth, (req: Request, res: Response) => {
  const roleName = (req as any).user?.role || "waiter";
  const userId = (req as any).user?.id || "usr_staff";
  const isMgmt = ["owner", "manager", "reception"].includes(roleName);

  // A. Housekeeping tasks
  const dirtyRooms = isMgmt || roleName === "housekeeping"
    ? db.getRooms()
        .filter(r => r.status === "dirty")
        .map(r => ({
          id: r.id,
          roomNumber: r.room_number,
          floor: r.floor,
          status: r.status,
          type: "room_cleaning",
          priority: "high",
          title: `Clean Room ${r.room_number}`,
          description: `Room ${r.room_number} (Floor ${r.floor}) checked out or marked dirty. Requires cleaning & sanitization.`
        }))
    : [];

  const serviceRequests = isMgmt || roleName === "housekeeping"
    ? db.getServiceRequests()
        .filter(s => s.status !== "completed")
        .map(s => ({
          id: s.id,
          roomNumber: s.room_number,
          status: s.status,
          type: "guest_request",
          priority: "medium",
          title: `Guest Service: ${s.request_type.toUpperCase()} for Room ${s.room_number}`,
          description: s.notes || `Guest requested ${s.request_type}`,
          createdAt: s.created_at
        }))
    : [];

  // B. Food delivery tasks (Waiter)
  const readyOrders = isMgmt || roleName === "waiter"
    ? db.getOrders()
        .filter(o => o.status === "ready")
        .filter(o => isMgmt || o.placed_by === userId || o.assigned_waiter_id === userId || !o.assigned_waiter_id)
        .map(o => ({
          id: o.id,
          orderNumber: o.order_number,
          roomNumber: o.room_number,
          status: o.status,
          type: "food_delivery",
          priority: "urgent",
          title: `Deliver Order #${o.order_number} to Room ${o.room_number || "Takeaway"}`,
          description: `Cook has finished preparing. Pick up from Kitchen immediately.`,
          ...(isMgmt ? { subtotalPaise: o.subtotal_paise } : {}),
          createdAt: o.created_at
        }))
    : [];

  // C. Kitchen cook tickets
  const kitchenTickets = isMgmt || roleName === "cook"
    ? db.getOrders()
        .filter(o => o.status === "placed" || o.status === "preparing")
        .map(o => ({
          id: o.id,
          orderNumber: o.order_number,
          roomNumber: o.room_number,
          status: o.status,
          type: "kitchen_ticket",
          priority: o.status === "placed" ? "urgent" : "medium",
          title: `Kitchen KOT #${o.order_number}`,
          description: `Destination: ${o.room_number ? `Room ${o.room_number}` : "Dine-in"}`,
          createdAt: o.created_at
        }))
    : [];

  // D. Role-targeted active alarms
  const activeAlarms = db.getAlarms()
    .filter(a => a.status === "active")
    .filter(a => a.target_roles.length === 0 || a.target_roles.includes(roleName))
    .map(a => ({
      id: a.id,
      title: a.title,
      description: a.description,
      category: a.category,
      urgency: a.urgency,
      roomNumber: a.room_number,
      escalationLevel: a.escalation_level,
      status: a.status,
      claimedBy: a.claimed_by,
      createdAt: a.created_at
    }));

  res.json({
    role: roleName,
    userId,
    dirtyRooms,
    serviceRequests,
    readyOrders,
    kitchenTickets,
    activeAlarms
  });
});

// 2. Offline Sync Queue Endpoint: Flushes queued actions from Android local queue
staffRouter.post("/sync", requireAuth, (req: Request, res: Response) => {
  const { actions } = req.body;
  const staffUserId = (req as any).user?.id || "usr_staff";

  if (!Array.isArray(actions)) {
    return res.status(400).json({ error: "actions must be an array" });
  }

  const results: { actionId: string; success: boolean; error?: string }[] = [];

  for (const item of actions) {
    try {
      if (item.type === "clean_room") {
        const room = db.findRoomByNumber(item.payload.roomNumber) || db.findRoomById(item.payload.roomId);
        if (room && room.status === "dirty") {
          db.updateRoomStatus(room.id, "available", staffUserId, "Cleaned by housekeeping (Synced offline)");
          results.push({ actionId: item.id, success: true });
        } else {
          results.push({ actionId: item.id, success: true }); // already clean
        }
      } else if (item.type === "deliver_order") {
        const order = db.findOrderById(item.payload.orderId);
        if (order) {
          db.updateOrderStatus(order.id, "delivered");
          results.push({ actionId: item.id, success: true });
        } else {
          results.push({ actionId: item.id, success: false, error: "Order not found" });
        }
      } else if (item.type === "complete_service_request") {
        const reqRecord = db.getServiceRequests().find(s => s.id === item.payload.requestId);
        if (reqRecord) {
          reqRecord.status = "completed";
          db.save();
          results.push({ actionId: item.id, success: true });
        } else {
          results.push({ actionId: item.id, success: false, error: "Service request not found" });
        }
      } else if (item.type === "claim_alarm") {
        const claimed = db.claimAlarm(item.payload.alarmId, staffUserId, (req as any).user?.fullName || "Staff");
        results.push({ actionId: item.id, success: !!claimed });
      } else {
        results.push({ actionId: item.id, success: false, error: `Unknown action type: ${item.type}` });
      }
    } catch (err: any) {
      results.push({ actionId: item.id, success: false, error: err.message });
    }
  }

  res.json({
    syncedCount: results.filter(r => r.success).length,
    totalCount: actions.length,
    results
  });
});

// 3. Verify room cleaning with photo proof
staffRouter.post("/verify-cleaning", requireAuth, requireRole(["housekeeping", "manager", "owner", "reception"]), (req: Request, res: Response) => {
  const { roomNumber, photoData, notes } = req.body;
  const staffUserId = (req as any).user?.id || "usr_housekeeping";

  if (!roomNumber) {
    return res.status(400).json({ error: "roomNumber is required" });
  }

  const room = db.findRoomByNumber(roomNumber);
  if (!room) {
    return res.status(404).json({ error: `Room ${roomNumber} not found` });
  }

  try {
    const prevStatus = room.status;
    db.updateRoomStatus(room.id, "available", staffUserId, `Cleaned & verified with photo proof. Notes: ${notes || "None"}`);

    // Resolve any active housekeeping alarms for this room
    const relatedAlarms = db.getAlarms().filter(a => a.status === "active" && a.room_number === roomNumber && a.category === "housekeeping");
    for (const a of relatedAlarms) {
      db.resolveAlarm(a.id, staffUserId);
    }

    logAudit({
      userId: staffUserId,
      action: "housekeeping_verified_cleaning",
      entityType: "room",
      entityId: room.id,
      beforeState: { status: prevStatus },
      afterState: { status: "available", hasPhotoProof: !!photoData },
      reason: notes || "Housekeeping photo verification complete",
      ipAddress: req.ip
    });

    res.json({
      success: true,
      roomNumber,
      newStatus: "available",
      message: `Room ${roomNumber} cleaning verified with photo proof and made Available.`
    });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});
