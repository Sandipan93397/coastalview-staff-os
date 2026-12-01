const fs = require('fs');

let code = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// Ensure DatabaseState initialization in load/constructor
const initArraysCode = `    if (!this.data.roomBlocks) this.data.roomBlocks = [];
    if (!this.data.calendarAlerts) this.data.calendarAlerts = [];
    if (!this.data.restaurantTables) this.data.restaurantTables = [];
    if (!this.data.staffShifts) this.data.staffShifts = [];
    if (!this.data.housekeepingTasks) this.data.housekeepingTasks = [];
    if (!this.data.serviceCatalogue) this.data.serviceCatalogue = [];
    if (!this.data.settingHistory) this.data.settingHistory = [];
    if (!this.data.emailLogs) this.data.emailLogs = [];
    if (!this.data.taxCategories) this.data.taxCategories = [];
    if (!this.data.accommodationSlabs) this.data.accommodationSlabs = [];`;

if (!code.includes("this.data.roomBlocks = [];")) {
  const loadTarget = "if (!this.data.idempotencyRecords) this.data.idempotencyRecords = {};";
  if (code.includes(loadTarget)) {
    code = code.replace(loadTarget, loadTarget + "\n" + initArraysCode);
    console.log("Added array initializations in load()");
  }
}

// Check if isRoomAvailableForStay includes RoomBlock check
const isRoomAvailableOld = `  isRoomAvailableForStay(
    roomId: string,
    checkInDate: string,
    checkOutDate: string,
    excludeReservationId?: string | null,
    excludeBlockId?: string | null
  ): boolean {
    const checkIn = new Date(checkInDate).getTime();
    const checkOut = new Date(checkOutDate).getTime();
    if (isNaN(checkIn) || isNaN(checkOut) || checkOut <= checkIn) {
      return false;
    }

    const room = this.findRoomById(roomId);
    if (!room || room.status === "maintenance" || room.status === "out_of_order") {
      return false;
    }`;

const isRoomAvailableNew = `  isRoomAvailableForStay(
    roomId: string,
    checkInDate: string,
    checkOutDate: string,
    excludeReservationId?: string | null,
    excludeBlockId?: string | null
  ): boolean {
    const checkIn = new Date(checkInDate).getTime();
    const checkOut = new Date(checkOutDate).getTime();
    if (isNaN(checkIn) || isNaN(checkOut) || checkOut <= checkIn) {
      return false;
    }

    const room = this.findRoomById(roomId);
    if (!room || room.status === "maintenance" || room.status === "out_of_order") {
      return false;
    }

    // 1. Check Manager Blocks & Maintenance Blocks
    const blocks = (this.data.roomBlocks || []).filter(b => b.room_id === roomId && b.id !== excludeBlockId);
    for (const b of blocks) {
      const bIn = new Date(b.check_in_date).getTime();
      const bOut = new Date(b.check_out_date).getTime();
      // Overlap condition: stays touching on changeover day (checkIn === bOut or checkOut === bIn) are allowed
      if (checkIn < bOut && checkOut > bIn) {
        return false;
      }
    }

    // 2. Check Active Stays
    const activeStays = (this.data.stays || []).filter(s => s.room_number === room.room_number && s.status === "active");
    for (const s of activeStays) {
      const sIn = new Date(s.check_in_date).getTime();
      const sOut = new Date(s.check_out_date).getTime();
      if (checkIn < sOut && checkOut > sIn) {
        return false;
      }
    }

    // 3. Check Reservation Rooms (confirmed or held)
    const resRooms = (this.data.reservationRooms || []).filter(
      rr => rr.room_id === roomId &&
        (rr.status === "confirmed" || rr.status === "held" || rr.status === "checked_in") &&
        rr.reservation_id !== excludeReservationId
    );
    for (const rr of resRooms) {
      const rIn = new Date(rr.check_in_date).getTime();
      const rOut = new Date(rr.check_out_date).getTime();
      if (checkIn < rOut && checkOut > rIn) {
        return false;
      }
    }

    // 4. Check Setting "Hold dates for pending requests"
    const holdSetting = this.getSetting("hold_pending_requests");
    const holdEnabled = holdSetting && (holdSetting.value === "true" || holdSetting.value === "1");
    if (holdEnabled) {
      const holdHoursSetting = this.getSetting("hold_pending_hours");
      const holdHours = holdHoursSetting ? parseInt(holdHoursSetting.value, 10) || 2 : 2;
      const now = Date.now();
      const pendingOnline = (this.data.onlineBookingRequests || []).filter(
        obr => (obr.status === "new" || obr.status === "pending") &&
          obr.assigned_room_id === roomId &&
          obr.id !== excludeReservationId
      );
      for (const obr of pendingOnline) {
        const createdAt = new Date(obr.created_at).getTime();
        if (now - createdAt < holdHours * 3600 * 1000) {
          const oIn = new Date(obr.check_in_date).getTime();
          const oOut = new Date(obr.check_out_date).getTime();
          if (checkIn < oOut && checkOut > oIn) {
            return false;
          }
        }
      }
    }

    return true;
  }`;

if (code.includes(isRoomAvailableOld)) {
  const endIdx = code.indexOf("return true;\n  }", code.indexOf(isRoomAvailableOld));
  if (endIdx !== -1) {
    code = code.slice(0, code.indexOf(isRoomAvailableOld)) + isRoomAvailableNew + code.slice(endIdx + "return true;\n  }".length);
    console.log("Updated isRoomAvailableForStay");
  }
}

// Read helper code from all_edits
const edit185 = JSON.parse(fs.readFileSync('scripts/all_edits/006_line_185.json', 'utf8')).replacement;
const edit838 = JSON.parse(fs.readFileSync('scripts/all_edits/015_line_838.json', 'utf8')).replacement;
const edit1123 = JSON.parse(fs.readFileSync('scripts/all_edits/017_line_1123.json', 'utf8')).replacement;
const edit1302 = JSON.parse(fs.readFileSync('scripts/all_edits/019_line_1302.json', 'utf8')).replacement;

// Methods to append to MemoryDbClient
const allNewMethods = `
  // ==========================================
  // SETTINGS & GST TAX ENGINE HELPERS
  // ==========================================
${edit185}

  // ==========================================
  // RESERVATION MANAGEMENT HELPERS
  // ==========================================
${edit838}

  // ==========================================
  // HOUSEKEEPING TASK HELPERS
  // ==========================================
${edit1123}

  // ==========================================
  // RESTAURANT, TABLES & SALES HELPERS
  // ==========================================
${edit1302}

  // ==========================================
  // STAFF SHIFT MANAGEMENT
  // ==========================================
  getStaffShift(userId: string): StaffShiftRecord {
    if (!this.data.staffShifts) this.data.staffShifts = [];
    let shift = this.data.staffShifts.find(s => s.staff_id === userId);
    if (!shift) {
      const user = this.findUserById(userId);
      shift = {
        id: "shf_" + crypto.randomUUID(),
        staff_id: userId,
        staff_name: user?.full_name || "Staff",
        role: user ? this.findRoleById(user.role_id)?.name || "staff" : "staff",
        on_duty: true,
        shift_start: new Date().toISOString(),
        shift_end: null,
        updated_at: new Date().toISOString()
      };
      this.data.staffShifts.push(shift);
      this.save();
    }
    return shift;
  }

  toggleStaffShift(userId: string, onDuty?: boolean): StaffShiftRecord {
    const shift = this.getStaffShift(userId);
    const newStatus = onDuty !== undefined ? onDuty : !shift.on_duty;
    shift.on_duty = newStatus;
    shift.updated_at = new Date().toISOString();
    if (newStatus) {
      shift.shift_start = new Date().toISOString();
      shift.shift_end = null;
    } else {
      shift.shift_end = new Date().toISOString();
    }
    this.save();
    return shift;
  }

  // ==========================================
  // RESTAURANT TABLES
  // ==========================================
  getRestaurantTables(): RestaurantTableRecord[] {
    if (!this.data.restaurantTables || this.data.restaurantTables.length === 0) {
      this.ensureTables();
    }
    return [...this.data.restaurantTables];
  }

  ensureTables(tables?: any[]) {
    if (!this.data.restaurantTables) this.data.restaurantTables = [];
    if (this.data.restaurantTables.length === 0) {
      for (let i = 1; i <= 12; i++) {
        this.data.restaurantTables.push({
          id: "tbl_" + i,
          table_number: "T" + String(i).padStart(2, "0"),
          capacity: i <= 4 ? 2 : (i <= 8 ? 4 : 6),
          status: "available",
          current_order_id: null,
          current_guest_name: null,
          occupied_at: null
        });
      }
      this.save();
    }
  }

  updateTableStatus(tableNumber: string, status: any, guestName?: string, orderId?: string) {
    if (!this.data.restaurantTables) this.data.restaurantTables = [];
    const tbl = this.data.restaurantTables.find(t => t.table_number === tableNumber || t.id === tableNumber);
    if (tbl) {
      tbl.status = status;
      if (status === "occupied") {
        tbl.current_guest_name = guestName || null;
        tbl.current_order_id = orderId || null;
        tbl.occupied_at = new Date().toISOString();
      } else if (status === "available") {
        tbl.current_guest_name = null;
        tbl.current_order_id = null;
        tbl.occupied_at = null;
      }
      this.save();
    }
    return tbl;
  }

  // ==========================================
  // EMAIL LOGS
  // ==========================================
  insertEmailLog(log: EmailLogRecord): EmailLogRecord {
    if (!this.data.emailLogs) this.data.emailLogs = [];
    this.data.emailLogs.push(log);
    this.save();
    return log;
  }

  getEmailLogsForRelatedId(relatedId: string): EmailLogRecord[] {
    return (this.data.emailLogs || []).filter(l => l.related_id === relatedId);
  }

  // ==========================================
  // ROOM BLOCKS (AVAILABILITY CALENDAR)
  // ==========================================
  getRoomBlocks(): RoomBlockDTO[] {
    const rooms = this.getRooms();
    const roomTypes = this.getRoomTypes();
    const users = this.getUsers();

    return (this.data.roomBlocks || []).map(b => {
      const room = rooms.find(r => r.id === b.room_id);
      const rt = room ? roomTypes.find(t => t.id === room.room_type_id) : undefined;
      const u = users.find(usr => usr.id === b.created_by);

      return {
        id: b.id,
        roomId: b.room_id,
        roomNumber: room?.room_number || "???",
        floor: room?.floor || 1,
        roomTypeId: room?.room_type_id || "",
        roomTypeName: rt?.name || "Room",
        checkInDate: b.check_in_date,
        checkOutDate: b.check_out_date,
        reason: b.reason,
        note: b.note || null,
        createdBy: b.created_by,
        createdByName: u?.full_name || "Manager",
        createdAt: b.created_at
      };
    });
  }

  createRoomBlock(payload: CreateRoomBlockPayload, staffUserId: string) {
    const room = this.findRoomById(payload.roomId);
    if (!room) {
      throw new Error("Target room does not exist.");
    }

    const checkIn = new Date(payload.checkInDate).getTime();
    const checkOut = new Date(payload.checkOutDate).getTime();
    if (isNaN(checkIn) || isNaN(checkOut) || checkOut <= checkIn) {
      throw new Error("Invalid block date range: check-out date must be after check-in date.");
    }

    // Check conflict against confirmed bookings or stays
    const isFree = this.isRoomAvailableForStay(payload.roomId, payload.checkInDate, payload.checkOutDate);
    if (!isFree) {
      throw new Error(\`Cannot block Room \${room.room_number}: room is already booked or occupied for dates \${payload.checkInDate} to \${payload.checkOutDate}.\`);
    }

    const user = this.findUserById(staffUserId);
    const newBlock: RoomBlockRecord = {
      id: "blk_" + crypto.randomUUID(),
      room_id: payload.roomId,
      check_in_date: payload.checkInDate,
      checkOut_date: payload.checkOutDate,
      reason: payload.reason,
      note: payload.note || null,
      created_by: staffUserId,
      created_by_name: user?.full_name || "Manager",
      created_at: new Date().toISOString()
    };

    if (!this.data.roomBlocks) this.data.roomBlocks = [];
    this.data.roomBlocks.push(newBlock);

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "calendar:room_blocked",
      entity_type: "room_block",
      entity_id: newBlock.id,
      after_state: JSON.stringify(newBlock),
      reason: \`Room \${room.room_number} blocked for \${payload.reason} (\${payload.checkInDate} to \${payload.checkOutDate})\`,
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts(payload.checkInDate, payload.checkOutDate);

    const nights = Math.round((checkOut - checkIn) / (1000 * 3600 * 24));
    return {
      success: true,
      block: newBlock,
      summary: \`Room \${room.room_number} blocked \${payload.checkInDate} to \${payload.checkOutDate}, \${nights} \${nights === 1 ? 'night' : 'nights'} for \${payload.reason}\`,
      alertsTriggered: this.getCalendarAlerts().filter(a => a.room_id === room.id && a.status === "open")
    };
  }

  deleteRoomBlock(id: string, staffUserId: string): boolean {
    if (!this.data.roomBlocks) return false;
    const idx = this.data.roomBlocks.findIndex(b => b.id === id);
    if (idx === -1) return false;

    const block = this.data.roomBlocks[idx];
    const room = this.findRoomById(block.room_id);
    this.data.roomBlocks.splice(idx, 1);

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "calendar:room_block_removed",
      entity_type: "room_block",
      entity_id: id,
      before_state: JSON.stringify(block),
      reason: \`Room block on Room \${room?.room_number || id} removed\`,
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts();
    return true;
  }

  // ==========================================
  // CALENDAR ALERTS ENGINE (8 ALERT TYPES)
  // ==========================================
  getCalendarAlerts(): CalendarAlertDTO[] {
    return (this.data.calendarAlerts || []).map(a => ({
      id: a.id,
      alertType: a.alert_type as CalendarAlertType,
      severity: a.severity,
      startDate: a.start_date,
      endDate: a.end_date,
      roomId: a.room_id || null,
      roomNumber: a.room_number || null,
      bookingReference: a.booking_reference || null,
      reservationId: a.reservation_id || null,
      onlineBookingId: a.online_booking_id || null,
      title: a.title,
      message: a.message,
      actionLabel: a.action_label || null,
      actionUrl: a.action_url || null,
      status: a.status,
      snoozedUntil: a.snoozed_until || null,
      acknowledgedBy: a.acknowledged_by || null,
      resolvedBy: a.resolved_by || null,
      resolvedAt: a.resolved_at || null,
      createdAt: a.created_at,
      updatedAt: a.updated_at
    }));
  }

  acknowledgeCalendarAlert(id: string, staffUserId: string) {
    const alert = (this.data.calendarAlerts || []).find(a => a.id === id);
    if (alert) {
      alert.status = "acknowledged";
      alert.acknowledged_by = staffUserId;
      alert.updated_at = new Date().toISOString();
      this.save();
    }
    return alert;
  }

  snoozeCalendarAlert(id: string, hours: number, staffUserId: string) {
    const alert = (this.data.calendarAlerts || []).find(a => a.id === id);
    if (alert) {
      alert.status = "snoozed";
      const snoozeUntil = new Date(Date.now() + hours * 3600 * 1000).toISOString();
      alert.snoozed_until = snoozeUntil;
      alert.updated_at = new Date().toISOString();
      this.save();
    }
    return alert;
  }

  resolveCalendarAlert(id: string, staffUserId: string, note?: string) {
    const alert = (this.data.calendarAlerts || []).find(a => a.id === id);
    if (alert) {
      alert.status = "resolved";
      alert.resolved_by = staffUserId;
      alert.resolved_at = new Date().toISOString();
      alert.updated_at = new Date().toISOString();
      this.save();
    }
    return alert;
  }

  evaluateDateAlerts(targetStartDate?: string, targetEndDate?: string): CalendarAlertRecord[] {
    if (!this.data.calendarAlerts) this.data.calendarAlerts = [];
    const rooms = this.getRooms();
    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];
    const newAlerts: CalendarAlertRecord[] = [];

    const existingAlertKeys = new Set(
      this.data.calendarAlerts
        .filter(a => a.status === "open" || a.status === "acknowledged")
        .map(a => \`\${a.alert_type}_\${a.room_id || ''}_\${a.start_date}_\${a.booking_reference || ''}\`)
    );

    const addAlert = (alertData: Omit<CalendarAlertRecord, "id" | "status" | "created_at" | "updated_at">) => {
      const key = \`\${alertData.alert_type}_\${alertData.room_id || ''}_\${alertData.start_date}_\${alertData.booking_reference || ''}\`;
      if (!existingAlertKeys.has(key)) {
        const fullAlert: CalendarAlertRecord = {
          id: "alt_" + crypto.randomUUID(),
          ...alertData,
          status: "open",
          created_at: now.toISOString(),
          updated_at: now.toISOString()
        };
        this.data.calendarAlerts.push(fullAlert);
        newAlerts.push(fullAlert);
        existingAlertKeys.add(key);

        // Broadcast critical alerts to alarm engine
        if (alertData.severity === "critical") {
          this.createAlarm({
            title: \`[ALERT] \${alertData.title}\`,
            description: alertData.message,
            category: "front_desk",
            urgency: "critical",
            target_roles: ["owner", "manager", "reception"],
            room_number: alertData.room_number || null
          });
        }
      }
    };

    // 1. Alert: Conflict (stays or blocks overlapping confirmed bookings)
    for (const b of this.data.roomBlocks || []) {
      const rm = rooms.find(r => r.id === b.room_id);
      const overlappingRes = (this.data.reservationRooms || []).filter(
        rr => rr.room_id === b.room_id &&
          (rr.status === "confirmed" || rr.status === "checked_in") &&
          (b.check_in_date < rr.check_out_date && b.check_out_date > rr.check_in_date)
      );
      for (const ov of overlappingRes) {
        addAlert({
          alert_type: "conflict",
          severity: "critical",
          start_date: b.check_in_date,
          end_date: b.check_out_date,
          room_id: b.room_id,
          room_number: rm?.room_number,
          reservation_id: ov.reservation_id,
          title: \`Block Conflict on Room \${rm?.room_number || '??'}\`,
          message: \`Manager block for \${b.reason} clashes with confirmed reservation from \${ov.check_in_date} to \${ov.check_out_date}.\`,
          action_label: "Review Conflict",
          action_url: "/calendar"
        });
      }
    }

    // 2. Alert: Maintenance or block over booked dates
    for (const rm of rooms) {
      if (rm.status === "maintenance" || rm.status === "out_of_order") {
        const futureBookings = (this.data.reservationRooms || []).filter(
          rr => rr.room_id === rm.id && (rr.status === "confirmed" || rr.status === "held") && rr.check_out_date >= todayStr
        );
        for (const fb of futureBookings) {
          addAlert({
            alert_type: "maintenance_overlap",
            severity: "critical",
            start_date: fb.check_in_date,
            end_date: fb.check_out_date,
            room_id: rm.id,
            room_number: rm.room_number,
            reservation_id: fb.reservation_id,
            title: \`Room \${rm.room_number} Under Maintenance Has Confirmed Booking\`,
            message: \`Room \${rm.room_number} is marked \${rm.status} but has confirmed booking \${fb.check_in_date} to \${fb.check_out_date}. Reassign room immediately.\`,
            action_label: "Move Room",
            action_url: "/calendar"
          });
        }
      }
    }

    // 3. Alert: Date Nearly Full (>=80%) and Fully Booked (100%)
    const occupancyThreshold = 80;
    const checkDays = 30;
    for (let d = 0; d < checkDays; d++) {
      const dayDate = new Date(now.getTime() + d * 86400000);
      const dayStr = dayDate.toISOString().split("T")[0];
      const nextDayStr = new Date(dayDate.getTime() + 86400000).toISOString().split("T")[0];

      let occupied = 0;
      for (const rm of rooms) {
        if (!this.isRoomAvailableForStay(rm.id, dayStr, nextDayStr)) {
          occupied++;
        }
      }
      const occPercent = Math.round((occupied / 16) * 100);
      if (occPercent >= 100) {
        addAlert({
          alert_type: "fully_booked",
          severity: "critical",
          start_date: dayStr,
          end_date: dayStr,
          title: \`Hotel Fully Booked on \${dayStr}\`,
          message: \`All 16 rooms are reserved or occupied on \${dayStr} (100% occupancy).\`,
          action_label: "View Calendar",
          action_url: "/calendar"
        });
      } else if (occPercent >= occupancyThreshold) {
        addAlert({
          alert_type: "nearly_full",
          severity: "warning",
          start_date: dayStr,
          end_date: dayStr,
          title: \`High Occupancy on \${dayStr} (\${occPercent}%)\`,
          message: \`\${occupied}/16 rooms booked for \${dayStr}. Only \${16 - occupied} rooms remaining.\`,
          action_label: "View Calendar",
          action_url: "/calendar"
        });
      }
    }

    // 4. Alert: Pending requests waiting too long (>15 min SLA) & Expiring Soon
    for (const obr of this.data.onlineBookingRequests || []) {
      if (obr.status === "new" || obr.status === "pending") {
        const createdMs = new Date(obr.created_at).getTime();
        const waitMinutes = Math.round((now.getTime() - createdMs) / 60000);
        if (waitMinutes >= 15) {
          addAlert({
            alert_type: "sla_breach",
            severity: waitMinutes >= 60 ? "critical" : "warning",
            start_date: obr.check_in_date,
            end_date: obr.check_out_date,
            booking_reference: obr.reference,
            online_booking_id: obr.id,
            title: \`Pending Request Waiting \${waitMinutes}m: \${obr.guest_name}\`,
            message: \`Booking request \${obr.reference} has waited \${waitMinutes} minutes without confirmation.\`,
            action_label: "Confirm / Cancel",
            action_url: "/online-bookings"
          });
        }
      }
    }

    // 5. Alert: Duplicate Guest, Phone or Email with overlapping bookings
    const activeRequests = (this.data.onlineBookingRequests || []).filter(r => r.status === "new" || r.status === "confirmed");
    for (let i = 0; i < activeRequests.length; i++) {
      for (let j = i + 1; j < activeRequests.length; j++) {
        const a = activeRequests[i];
        const b = activeRequests[j];
        const sameContact = (a.guest_mobile && a.guest_mobile === b.guest_mobile) ||
          (a.guest_email && a.guest_email.toLowerCase() === b.guest_email?.toLowerCase());
        if (sameContact && (a.check_in_date < b.check_out_date && a.check_out_date > b.check_in_date)) {
          addAlert({
            alert_type: "duplicate_guest",
            severity: "warning",
            start_date: a.check_in_date,
            end_date: a.check_out_date,
            booking_reference: a.reference,
            online_booking_id: a.id,
            title: \`Possible Duplicate Booking: \${a.guest_name}\`,
            message: \`Guest with contact \${a.guest_mobile || a.guest_email} has overlapping bookings (\${a.reference} and \${b.reference}).\`,
            action_label: "Review Bookings",
            action_url: "/online-bookings"
          });
        }
      }
    }

    // 6. Alert: Arrival Today With Room Not Ready
    const todayArrivals = (this.data.reservationRooms || []).filter(
      rr => rr.check_in_date === todayStr && rr.status === "confirmed"
    );
    for (const arr of todayArrivals) {
      const rm = rooms.find(r => r.id === arr.room_id);
      if (rm && rm.status !== "available") {
        addAlert({
          alert_type: "arrival_room_dirty",
          severity: "warning",
          start_date: todayStr,
          end_date: todayStr,
          room_id: rm.id,
          room_number: rm.room_number,
          reservation_id: arr.reservation_id,
          title: \`Arrival Today: Room \${rm.room_number} is \${rm.status}\`,
          message: \`Guest arriving today for Room \${rm.room_number}, but room status is currently \${rm.status}. Expedite housekeeping.\`,
          action_label: "Notify Housekeeping",
          action_url: "/calendar"
        });
      }
    }

    // 7. Alert: Unusual dates (more than 12 months ahead, stay > 14 nights, or past date)
    for (const obr of this.data.onlineBookingRequests || []) {
      const checkInYear = new Date(obr.check_in_date).getFullYear();
      const currentYear = now.getFullYear();
      if (checkInYear > currentYear + 1) {
        addAlert({
          alert_type: "unusual_dates",
          severity: "warning",
          start_date: obr.check_in_date,
          end_date: obr.check_out_date,
          booking_reference: obr.reference,
          online_booking_id: obr.id,
          title: \`Far-Future Booking (\${checkInYear}): \${obr.reference}\`,
          message: \`Booking is for year \${checkInYear} (>12 months in advance). Flagged for review.\`,
          action_label: "Review Booking",
          action_url: "/online-bookings"
        });
      }
    }

    this.save();
    return newAlerts;
  }

  // ==========================================
  // AVAILABILITY CALENDAR (TAPE CHART & MONTH VIEW)
  // ==========================================
  getAvailabilityCalendarData(startDate: string, endDate: string, options: any = {}): CalendarDataResponseDTO {
    const showPending = options.showPending !== false;
    const rooms = this.getRooms().sort((a, b) => {
      if (a.floor !== b.floor) return a.floor - b.floor;
      return a.room_number.localeCompare(b.room_number);
    });
    const roomTypes = this.getRoomTypes();
    const guests = this.getGuests();
    const reservations = this.getReservations();
    const reservationRooms = this.getReservationRooms();
    const stays = (this.data.stays || []).filter(s => s.status === "active");
    const blocks = this.data.roomBlocks || [];
    const onlineRequests = this.data.onlineBookingRequests || [];

    const startMs = new Date(startDate).getTime();
    const endMs = new Date(endDate).getTime();

    const tapeChartRooms: TapeChartRoomDTO[] = rooms.map(rm => {
      const rt = roomTypes.find(t => t.id === rm.room_type_id);
      const bars: TapeChartBookingBarDTO[] = [];

      // 1. Confirmed / Held Reservations
      const roomRes = reservationRooms.filter(rr => rr.room_id === rm.id);
      for (const rr of roomRes) {
        const res = reservations.find(r => r.id === rr.reservation_id);
        if (!res || res.status === "cancelled" || res.status === "rejected" || res.status === "expired") continue;

        const checkInMs = new Date(rr.check_in_date).getTime();
        const checkOutMs = new Date(rr.check_out_date).getTime();
        if (checkInMs < endMs && checkOutMs > startMs) {
          const g = guests.find(gst => gst.id === res.guest_id);
          const nights = Math.max(1, Math.round((checkOutMs - checkInMs) / 86400000));
          bars.push({
            id: "bar_" + rr.id,
            reservationId: res.id,
            guestName: g?.full_name || "Valued Guest",
            guestMobile: g?.mobile || null,
            bookingReference: res.booking_reference || res.external_reference || res.id.slice(0, 8),
            source: res.source || "reception",
            status: rr.status === "checked_in" ? "checked_in" : "confirmed",
            statusCode: rr.status,
            checkInDate: rr.check_in_date,
            checkOutDate: rr.check_out_date,
            nights,
            roomId: rm.id,
            roomNumber: rm.room_number,
            isTest: !!res.is_test
          });
        }
      }

      // 2. Active Stays
      const roomStays = stays.filter(s => s.room_number === rm.room_number);
      for (const s of roomStays) {
        const checkInMs = new Date(s.check_in_date).getTime();
        const checkOutMs = new Date(s.check_out_date).getTime();
        if (checkInMs < endMs && checkOutMs > startMs) {
          const nights = Math.max(1, Math.round((checkOutMs - checkInMs) / 86400000));
          if (!bars.some(b => b.roomNumber === rm.room_number && b.checkInDate === s.check_in_date)) {
            bars.push({
              id: "bar_stay_" + s.id,
              guestName: s.guest_name || "In-House Guest",
              bookingReference: s.id.slice(0, 8),
              source: "reception",
              status: "checked_in",
              statusCode: "checked_in",
              checkInDate: s.check_in_date,
              checkOutDate: s.check_out_date,
              nights,
              roomId: rm.id,
              roomNumber: rm.room_number
            });
          }
        }
      }

      // 3. Manager Blocks
      const roomBlocks = blocks.filter(b => b.room_id === rm.id);
      for (const b of roomBlocks) {
        const checkInMs = new Date(b.check_in_date).getTime();
        const checkOutMs = new Date(b.check_out_date).getTime();
        if (checkInMs < endMs && checkOutMs > startMs) {
          const nights = Math.max(1, Math.round((checkOutMs - checkInMs) / 86400000));
          bars.push({
            id: "bar_blk_" + b.id,
            blockId: b.id,
            guestName: \`Block: \${b.reason}\`,
            bookingReference: b.id.slice(0, 8),
            source: "manager",
            status: b.reason === "maintenance" ? "maintenance" : "blocked",
            statusCode: b.reason,
            checkInDate: b.check_in_date,
            checkOutDate: b.check_out_date,
            nights,
            roomId: rm.id,
            roomNumber: rm.room_number
          });
        }
      }

      // 4. Pending Online Requests (suggested or assigned room)
      if (showPending) {
        const pendingForRoom = onlineRequests.filter(
          obr => (obr.status === "new" || obr.status === "pending") &&
            (obr.assigned_room_id === rm.id || (!obr.assigned_room_id && obr.suggested_room_id === rm.id))
        );
        for (const obr of pendingForRoom) {
          const checkInMs = new Date(obr.check_in_date).getTime();
          const checkOutMs = new Date(obr.check_out_date).getTime();
          if (checkInMs < endMs && checkOutMs > startMs) {
            const nights = Math.max(1, Math.round((checkOutMs - checkInMs) / 86400000));
            bars.push({
              id: "bar_obr_" + obr.id,
              onlineBookingId: obr.id,
              guestName: obr.guest_name,
              guestMobile: obr.guest_mobile,
              guestEmail: obr.guest_email,
              bookingReference: obr.reference,
              source: obr.source || "website",
              status: "pending",
              statusCode: "pending",
              checkInDate: obr.check_in_date,
              checkOutDate: obr.check_out_date,
              nights,
              roomId: rm.id,
              roomNumber: rm.room_number,
              isTest: !!obr.is_test
            });
          }
        }
      }

      return {
        id: rm.id,
        roomNumber: rm.room_number,
        floor: rm.floor || (rm.room_number.startsWith("1") ? 1 : 2),
        roomTypeId: rm.room_type_id,
        roomTypeName: rt?.name || "Room",
        baseRatePaise: rm.custom_rate_paise || rt?.base_rate_paise || 250000,
        currentStatus: rm.status,
        bars
      };
    });

    // Month Day Summary
    const dayMs = 86400000;
    const totalDays = Math.max(1, Math.round((endMs - startMs) / dayMs));
    const monthDays: MonthDaySummaryDTO[] = [];

    for (let i = 0; i < totalDays; i++) {
      const currentDayDate = new Date(startMs + i * dayMs);
      const dayStr = currentDayDate.toISOString().split("T")[0];
      const nextDayStr = new Date(currentDayDate.getTime() + dayMs).toISOString().split("T")[0];

      let occupiedCount = 0;
      let arrivalsCount = 0;
      let departuresCount = 0;
      let stayOverCount = 0;
      const freeByType: Record<string, number> = {};

      for (const rt of roomTypes) {
        freeByType[rt.id] = 0;
      }

      for (const rm of rooms) {
        const isFree = this.isRoomAvailableForStay(rm.id, dayStr, nextDayStr);
        if (!isFree) {
          occupiedCount++;
        } else {
          freeByType[rm.room_type_id] = (freeByType[rm.room_type_id] || 0) + 1;
        }

        // Arrivals and Departures
        const hasArrival = reservationRooms.some(
          rr => rr.room_id === rm.id && rr.check_in_date === dayStr && (rr.status === "confirmed" || rr.status === "checked_in")
        );
        if (hasArrival) arrivalsCount++;

        const hasDeparture = reservationRooms.some(
          rr => rr.room_id === rm.id && rr.check_out_date === dayStr && (rr.status === "confirmed" || rr.status === "checked_in")
        );
        if (hasDeparture) departuresCount++;

        if (!isFree && !hasArrival) stayOverCount++;
      }

      const alertsOnDay = (this.data.calendarAlerts || []).filter(
        a => a.status === "open" && a.start_date <= dayStr && a.end_date >= dayStr
      );

      monthDays.push({
        date: dayStr,
        totalRooms: 16,
        occupiedRooms: occupiedCount,
        occupancyPercent: Math.round((occupiedCount / 16) * 100),
        arrivalsCount,
        departuresCount,
        stayOverCount,
        hasCriticalAlert: alertsOnDay.some(a => a.severity === "critical"),
        hasWarningAlert: alertsOnDay.some(a => a.severity === "warning"),
        freeRoomsByType: freeByType
      });
    }

    return {
      success: true,
      startDate,
      endDate,
      totalRoomsCount: 16,
      rooms: tapeChartRooms,
      monthDays,
      alerts: this.getCalendarAlerts().filter(a => a.status === "open" || a.status === "acknowledged")
    };
  }

  // ==========================================
  // CONFIRM / CANCEL / MOVE WEBSITE BOOKINGS
  // ==========================================
  confirmWebsiteBooking(payload: ConfirmWebsiteBookingPayload, staffUserId: string) {
    const ob = this.data.onlineBookingRequests.find(r => r.id === payload.onlineBookingId || r.reference === payload.onlineBookingId);
    if (!ob) {
      throw new Error("Website booking request not found.");
    }

    if (ob.status !== "new" && ob.status !== "pending") {
      const handler = this.findUserById(ob.handled_by || "");
      throw new Error(\`Already handled by \${handler?.full_name || "another staff member"}.\`);
    }

    const room = this.findRoomById(payload.assignedRoomId);
    if (!room) {
      throw new Error("Assigned room does not exist.");
    }

    // Availability Guard: Room must be free for WHOLE stay
    const isFree = this.isRoomAvailableForStay(payload.assignedRoomId, ob.check_in_date, ob.check_out_date);
    if (!isFree) {
      throw new Error(\`Room \${room.room_number} is no longer available for \${ob.check_in_date} to \${ob.check_out_date}. Please select another room.\`);
    }

    // If changing room type, require documented reason
    if (room.room_type_id !== ob.room_type_id && !payload.upgradeDowngradeReason?.trim()) {
      throw new Error("Changing room type requires a documented upgrade/downgrade reason.");
    }

    // Call acceptOnlineBookingRequest for atomic state transition, reservation creation, voucher generation and alerts
    const result = this.acceptOnlineBookingRequest(
      ob.id,
      payload.assignedRoomId,
      staffUserId,
      payload.upgradeDowngradeReason
    );

    const nights = Math.max(1, Math.round((new Date(ob.check_out_date).getTime() - new Date(ob.check_in_date).getTime()) / 86400000));
    const summary = \`Room \${room.room_number} confirmed for \${ob.guest_name} (\${ob.check_in_date} to \${ob.check_out_date}, \${nights} \${nights === 1 ? 'night' : 'nights'})\`;

    this.evaluateDateAlerts(ob.check_in_date, ob.check_out_date);

    return {
      success: true,
      summary,
      booking: result.booking,
      reservationId: result.reservation?.id,
      alertsTriggered: this.getCalendarAlerts().filter(a => a.room_id === room.id && a.status === "open")
    };
  }

  cancelWebsiteBooking(payload: CancelWebsiteBookingPayload, staffUserId: string) {
    if (!payload.reason || !payload.reason.trim()) {
      throw new Error("A cancellation reason is required.");
    }

    const ob = this.data.onlineBookingRequests.find(r => r.id === payload.onlineBookingId || r.reference === payload.onlineBookingId);
    if (!ob) {
      throw new Error("Website booking request not found.");
    }

    const user = this.findUserById(staffUserId);
    const userRole = user ? this.findRoleById(user.role_id)?.name : "";

    // If confirmed, cancellation needs manager role
    if (ob.status === "confirmed" && userRole !== "manager" && userRole !== "owner") {
      throw new Error("Cancelling a confirmed booking requires manager authorization.");
    }

    const fullReason = payload.note ? \`\${payload.reason}: \${payload.note}\` : payload.reason;

    // Check if advance payment was recorded -> flag for refund approval
    let refundFlagged = false;
    if (ob.advance_paid_paise > 0) {
      refundFlagged = true;
    }

    const result = this.rejectOnlineBookingRequest(ob.id, staffUserId, fullReason);

    // Free the reservation dates if already confirmed
    if (ob.assigned_reservation_id) {
      const res = this.data.reservations.find(r => r.id === ob.assigned_reservation_id);
      if (res) {
        res.status = "cancelled";
        res.cancel_reason = fullReason;
        res.refund_status = refundFlagged ? "pending_approval" : "none";
      }
      const rr = this.data.reservationRooms.find(r => r.reservation_id === ob.assigned_reservation_id);
      if (rr) {
        rr.status = "cancelled";
      }
    }

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "calendar:booking_cancelled",
      entity_type: "online_booking",
      entity_id: ob.reference,
      after_state: JSON.stringify({ status: "cancelled", reason: fullReason, refundFlagged }),
      reason: \`Booking \${ob.reference} cancelled by \${user?.full_name || 'Staff'}: \${fullReason}\`,
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts();

    return {
      success: true,
      summary: \`Booking \${ob.reference} cancelled. \${refundFlagged ? 'Advance payment marked for refund approval.' : 'Dates freed.'}\`,
      booking: this.findOnlineBookingRequestById(ob.id),
      refundFlagged,
      alertsTriggered: []
    };
  }

  moveBooking(payload: MoveBookingPayload, staffUserId: string) {
    const res = this.data.reservations.find(r => r.id === payload.reservationId);
    if (!res) throw new Error("Reservation not found.");

    const rr = this.data.reservationRooms.find(r => r.reservation_id === payload.reservationId);
    if (!rr) throw new Error("Reservation room not found.");

    const targetRoom = this.findRoomById(payload.newRoomId);
    if (!targetRoom) throw new Error("Target room not found.");

    const newIn = payload.newCheckInDate || rr.check_in_date;
    const newOut = payload.newCheckOutDate || rr.check_out_date;

    // Check exclusion
    const isFree = this.isRoomAvailableForStay(payload.newRoomId, newIn, newOut, res.id);
    if (!isFree) {
      throw new Error(\`Room \${targetRoom.room_number} is not available for dates \${newIn} to \${newOut}.\`);
    }

    const oldRoomNumber = this.findRoomById(rr.room_id)?.room_number || "???";
    const datesChanged = newIn !== rr.check_in_date || newOut !== rr.check_out_date;

    rr.room_id = targetRoom.id;
    rr.check_in_date = newIn;
    rr.check_out_date = newOut;
    res.updated_at = new Date().toISOString();

    if (!res.room_change_log) res.room_change_log = [];
    res.room_change_log.push({
      from_room: oldRoomNumber,
      to_room: targetRoom.room_number,
      moved_by: staffUserId,
      reason: payload.reason || "Room move",
      timestamp: new Date().toISOString()
    });

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "calendar:booking_moved",
      entity_type: "reservation",
      entity_id: res.id,
      after_state: JSON.stringify({ room: targetRoom.room_number, checkIn: newIn, checkOut: newOut }),
      reason: \`Moved booking \${res.booking_reference || res.id} from Room \${oldRoomNumber} to \${targetRoom.room_number} (\${payload.reason || 'None'})\`,
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts(newIn, newOut);

    return {
      success: true,
      summary: \`Reservation moved to Room \${targetRoom.room_number} (\${newIn} to \${newOut})\`,
      alertsTriggered: this.getCalendarAlerts().filter(a => a.room_id === targetRoom.id && a.status === "open"),
      datesChanged
    };
  }

  extendBooking(reservationId: string, newCheckOutDate: string, staffUserId: string) {
    const res = this.data.reservations.find(r => r.id === reservationId);
    if (!res) throw new Error("Reservation not found.");
    const rr = this.data.reservationRooms.find(r => r.reservation_id === reservationId);
    if (!rr) throw new Error("Reservation room not found.");

    if (newCheckOutDate <= rr.check_out_date) {
      throw new Error("New check-out date must be after current check-out date.");
    }

    // Check if room free for extension
    const isFree = this.isRoomAvailableForStay(rr.room_id, rr.check_out_date, newCheckOutDate, res.id);
    if (!isFree) {
      throw new Error(\`Room is not available for extension until \${newCheckOutDate}.\`);
    }

    rr.check_out_date = newCheckOutDate;
    res.updated_at = new Date().toISOString();

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "calendar:booking_extended",
      entity_type: "reservation",
      entity_id: res.id,
      after_state: JSON.stringify({ check_out_date: newCheckOutDate }),
      reason: \`Stay extended to \${newCheckOutDate}\`,
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts(rr.check_in_date, newCheckOutDate);

    return { success: true, summary: \`Stay extended until \${newCheckOutDate}\` };
  }

  shortenBooking(reservationId: string, newCheckOutDate: string, staffUserId: string) {
    const res = this.data.reservations.find(r => r.id === reservationId);
    if (!res) throw new Error("Reservation not found.");
    const rr = this.data.reservationRooms.find(r => r.reservation_id === reservationId);
    if (!rr) throw new Error("Reservation room not found.");

    if (newCheckOutDate >= rr.check_out_date || newCheckOutDate <= rr.check_in_date) {
      throw new Error("New check-out date must be before current check-out date and after check-in date.");
    }

    rr.check_out_date = newCheckOutDate;
    res.updated_at = new Date().toISOString();

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "calendar:booking_shortened",
      entity_type: "reservation",
      entity_id: res.id,
      after_state: JSON.stringify({ check_out_date: newCheckOutDate }),
      reason: \`Stay shortened to \${newCheckOutDate}\`,
      created_at: new Date().toISOString()
    });

    this.save();
    this.evaluateDateAlerts();

    return { success: true, summary: \`Stay shortened to \${newCheckOutDate}\` };
  }
`;

// Insert all new methods before closing class brace
const lastBraceIdx = code.lastIndexOf("}");
code = code.slice(0, lastBraceIdx) + allNewMethods + "\n}\n" + code.slice(lastBraceIdx + 1);

fs.writeFileSync('apps/api/src/db/client.ts', code, 'utf8');
console.log("Applied all methods to client.ts");
