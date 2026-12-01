const fs = require("fs");
const path = require("path");

const clientPath = path.resolve("apps/api/src/db/client.ts");
let content = fs.readFileSync(clientPath, "utf-8");

// Normalize line endings to \n for consistent replacement
const isCRLF = content.includes("\r\n");
if (isCRLF) {
  content = content.replace(/\r\n/g, "\n");
}

// 1. Hook declarations
if (!content.includes("export type ReminderScheduleCallback")) {
  const hookDecl = `export type ReminderScheduleCallback = (stayId: string) => void;
export type ReminderCancelCallback = (stayId: string, reason: string) => void;

let reminderScheduleHook: ReminderScheduleCallback | null = null;
let reminderCancelHook: ReminderCancelCallback | null = null;

export function setReminderScheduleHook(cb: ReminderScheduleCallback) {
  reminderScheduleHook = cb;
}
export function setReminderCancelHook(cb: ReminderCancelCallback) {
  reminderCancelHook = cb;
}
`;
  content = hookDecl + "\n" + content;
  console.log("Added hook declarations");
}

// 2. Import RoomAvailabilityCheckResult
if (!content.includes("RoomAvailabilityCheckResult")) {
  content = content.replace(
    '  MoveBookingPayload\n} from "@coastal-view/shared";',
    '  MoveBookingPayload,\n  RoomAvailabilityCheckResult\n} from "@coastal-view/shared";'
  );
  console.log("Imported RoomAvailabilityCheckResult");
}

// 3. Update this.data initial state and reset()
if (!content.includes("stayChanges: []")) {
  content = content.replace(
    "    menuNotices: []\n  };",
    "    menuNotices: [],\n    stayChanges: [],\n    checkoutReminders: [],\n    extensionRequests: []\n  };"
  );
  content = content.replace(
    "      menuNotices: []\n    };",
    "      menuNotices: [],\n      stayChanges: [],\n      checkoutReminders: [],\n      extensionRequests: []\n    };"
  );
  console.log("Added stayChanges, checkoutReminders, extensionRequests arrays to state");
}

// 4. Update completeCheckin stay creation
const oldStayRegex = /this\.data\.stays\.push\(\{[\s\S]*?status:\s*"active",\s*created_at:\s*now\s*\}\);/;
const newStayCode = `const standardCheckoutTime = this.getSettingValue("standard_checkout_time", "09:30");
      const checkoutTime = alloc.checkOutTime || standardCheckoutTime;
      const checkInTime = alloc.checkInTime || "12:00";
      const expectedCheckoutAt = \`\${alloc.checkOutDate}T\${checkoutTime}:00+05:30\`;
      const checkInAt = \`\${alloc.checkInDate}T\${checkInTime}:00+05:30\`;

      this.data.stays.push({
        id: stayId,
        group_booking_id: groupBookingId,
        room_id: alloc.roomId,
        room_number: alloc.roomNumber,
        rent_per_night_paise: alloc.rentPerNightPaise,
        rate_paise: alloc.rentPerNightPaise,
        updated_at: alloc.checkInDate || new Date().toISOString(),
        discount_value: alloc.discount,
        discount_type: alloc.discountType as any,
        gst_inclusive: alloc.gstInclusive,
        gst_percent: alloc.gstPercent,
        check_in_date: alloc.checkInDate,
        check_out_date: alloc.checkOutDate,
        check_in_at: checkInAt,
        expected_check_out_at: expectedCheckoutAt,
        nights: alloc.nights || nights,
        late_checkout_time: alloc.lateCheckOutTime || null,
        late_checkout_fee_paise: alloc.lateCheckOutFeePaise || 0,
        late_checkout_reason: alloc.lateCheckOutReason || null,
        bed_charge_paise: alloc.bedChargePaise,
        bed_charge_mode: alloc.bedChargeMode,
        other_charge_paise: alloc.otherChargeMode === "daily" ? alloc.otherChargePaise : alloc.otherChargePaise,
        other_charge_mode: alloc.otherChargeMode,
        remarks: alloc.remarks || null,
        status: "active",
        created_at: now
      });`;

if (oldStayRegex.test(content)) {
  content = content.replace(oldStayRegex, newStayCode);
  console.log("Replaced stay creation in completeCheckin");
} else {
  console.log("Stay regex didn't match, checking if already replaced");
}

// 5. Trigger reminder hook at end of completeCheckin
const oldSaveRegex = /this\.save\(\);\s*return\s*\{\s*groupBookingId,\s*stayIds,\s*totalPaise:\s*grandTotalPaise\s*\};/;
const newSaveCode = `this.save();
    for (const sid of stayIds) {
      if (reminderScheduleHook) {
        try {
          reminderScheduleHook(sid);
        } catch (e) {
          console.error("Failed to trigger reminder schedule for stay:", sid, e);
        }
      }
    }
    return { groupBookingId, stayIds, totalPaise: grandTotalPaise };`;

if (oldSaveRegex.test(content)) {
  content = content.replace(oldSaveRegex, newSaveCode);
  console.log("Added reminder schedule trigger in completeCheckin");
}

// 6. Settle folio cancel hook
const oldSettleCheckedOut = `    // Update Stay status to checked_out
    stay.status = "checked_out";`;
const newSettleCheckedOut = `    // Update Stay status to checked_out
    stay.status = "checked_out";
    stay.actual_check_out_at = today.toISOString();
    if (reminderCancelHook) {
      try {
        reminderCancelHook(stay.id, "guest_checked_out");
      } catch (e) {
        console.error("Failed to cancel reminders on checkout:", e);
      }
    }`;
if (content.includes(oldSettleCheckedOut)) {
  content = content.replace(oldSettleCheckedOut, newSettleCheckedOut);
  console.log("Added cancel hook in settleFolio");
}

// 7. Add upsertSetting if not present
if (!content.includes("upsertSetting(")) {
  const insertSettingMarker = '  getSetting(key: string): SystemSettingRecord | undefined { return this.data.systemSettings.find(s => s.key === key); }';
  const upsertMethod = `
  upsertSetting(key: string, value: string, category: string, updatedBy?: string, reason?: string): void {
    const existing = this.getSetting(key);
    const oldValue = existing ? existing.value : null;
    const now = new Date().toISOString();
    this.insertSetting({
      key,
      value,
      category,
      updated_by: updatedBy || null,
      updated_at: now
    });
    if (this.data.settingHistory) {
      this.data.settingHistory.push({
        id: "sh_" + crypto.randomUUID(),
        key,
        old_value: oldValue,
        new_value: value,
        category,
        updated_by: updatedBy || null,
        reason: reason || null,
        created_at: now
      });
    }
  }
`;
  if (content.includes(insertSettingMarker)) {
    content = content.replace(insertSettingMarker, insertSettingMarker + "\n" + upsertMethod);
    console.log("Added upsertSetting method");
  }
}

// 8. Add methods to MemoryDbClient before class ends
if (!content.includes("checkRoomAvailabilityDetailed(")) {
  const methodsToAdd = `
  // Detailed Room Availability Check for Stay Dates
  checkRoomAvailabilityDetailed(
    roomId: string,
    checkInDate: string,
    checkOutDate: string,
    excludeStayId?: string | null,
    excludeReservationId?: string | null
  ): RoomAvailabilityCheckResult {
    const checkIn = new Date(checkInDate).getTime();
    const checkOut = new Date(checkOutDate).getTime();

    if (isNaN(checkIn) || isNaN(checkOut) || checkOut <= checkIn) {
      return {
        available: false,
        conflicts: [{
          type: "block",
          id: "invalid_dates",
          description: "Check-out date must be after check-in date",
          startDate: checkInDate,
          endDate: checkOutDate
        }]
      };
    }

    const room = this.findRoomById(roomId);
    if (!room) {
      return {
        available: false,
        conflicts: [{
          type: "block",
          id: "room_not_found",
          description: \`Room with ID \${roomId} not found\`,
          startDate: checkInDate,
          endDate: checkOutDate
        }]
      };
    }

    if (room.status === "maintenance" || (room.status as string) === "out_of_order") {
      return {
        available: false,
        conflicts: [{
          type: "block",
          id: \`room_\${room.id}\`,
          description: \`Room \${room.room_number} is out of service for maintenance\`,
          startDate: checkInDate,
          endDate: checkOutDate
        }]
      };
    }

    const conflicts: {
      type: "reservation" | "block" | "stay";
      id: string;
      description: string;
      startDate: string;
      endDate: string;
    }[] = [];

    // 1. Room Blocks
    const blocks = (this.data.roomBlocks || []).filter(b => b.room_id === roomId && b.id !== excludeReservationId);
    for (const b of blocks) {
      const bIn = new Date(b.check_in_date).getTime();
      const bOut = new Date(b.check_out_date).getTime();
      if (checkIn < bOut && checkOut > bIn) {
        conflicts.push({
          type: "block",
          id: b.id,
          description: \`Room Block: \${b.reason || "Management Block"}\`,
          startDate: b.check_in_date,
          endDate: b.check_out_date
        });
      }
    }

    // 2. Active Stays
    const activeStays = (this.data.stays || []).filter(s => s.room_id === roomId && s.status === "active" && s.id !== excludeStayId);
    for (const s of activeStays) {
      const sIn = new Date(s.check_in_date).getTime();
      const sOut = new Date(s.check_out_date).getTime();
      if (checkIn < sOut && checkOut > sIn) {
        conflicts.push({
          type: "stay",
          id: s.id,
          description: \`Active Stay: Occupied by guest in Room \${s.room_number}\`,
          startDate: s.check_in_date,
          endDate: s.check_out_date
        });
      }
    }

    // 3. Reservations
    const resRooms = (this.data.reservationRooms || []).filter(
      rr => rr.room_id === roomId &&
        (rr.status === "confirmed" || rr.status === "held" || rr.status === "checked_in") &&
        rr.reservation_id !== excludeReservationId
    );
    for (const rr of resRooms) {
      const rIn = new Date(rr.check_in_date).getTime();
      const rOut = new Date(rr.check_out_date).getTime();
      if (checkIn < rOut && checkOut > rIn) {
        const res = this.findReservationById(rr.reservation_id);
        const guest = res ? this.findGuestById(res.guest_id) : null;
        conflicts.push({
          type: "reservation",
          id: rr.reservation_id,
          description: \`Confirmed Reservation: \${guest?.full_name || "Guest Reservation"}\`,
          startDate: rr.check_in_date,
          endDate: rr.check_out_date
        });
      }
    }

    let maxAvailableCheckOutDate: string | undefined = undefined;
    if (conflicts.length > 0) {
      const upcomingConflicts = conflicts
        .filter(c => new Date(c.startDate).getTime() > checkIn)
        .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
      if (upcomingConflicts.length > 0) {
        maxAvailableCheckOutDate = upcomingConflicts[0].startDate;
      }
    }

    return {
      available: conflicts.length === 0,
      conflicts,
      maxAvailableCheckOutDate
    };
  }

  extendStay(
    stayId: string,
    newCheckOutDate: string,
    staffUserId: string,
    reason?: string,
    allowRoomChange?: boolean
  ): { stay: StayRecord; additionalFeePaise: number; stayChange: StayChangeRecord } {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error(\`Stay with ID \${stayId} not found\`);
    if (stay.status !== "active") throw new Error(\`Cannot extend stay: stay status is \${stay.status}\`);

    const oldCheckOutDate = stay.check_out_date;
    const oldExpectedCheckOutAt = stay.expected_check_out_at || \`\${oldCheckOutDate}T\${stay.late_checkout_time || "09:30"}:00+05:30\`;

    if (new Date(newCheckOutDate).getTime() <= new Date(oldCheckOutDate).getTime()) {
      throw new Error(\`New check-out date (\${newCheckOutDate}) must be strictly after current check-out date (\${oldCheckOutDate})\`);
    }

    const availCheck = this.checkRoomAvailabilityDetailed(stay.room_id, oldCheckOutDate, newCheckOutDate, stay.id);
    if (!availCheck.available && !allowRoomChange) {
      throw new Error(\`Room \${stay.room_number} is not available until \${newCheckOutDate}. Conflicting bookings exist.\`);
    }

    const oldInTime = new Date(stay.check_in_date).getTime();
    const oldOutTime = new Date(oldCheckOutDate).getTime();
    const newOutTime = new Date(newCheckOutDate).getTime();

    const oldNights = Math.max(1, Math.round((oldOutTime - oldInTime) / 86400000));
    const newNights = Math.max(oldNights + 1, Math.round((newOutTime - oldInTime) / 86400000));
    const nightsDelta = newNights - oldNights;

    const additionalTariffPaise = stay.rent_per_night_paise * nightsDelta;
    const gstRate = stay.gst_percent ?? 5;
    const gstPaise = stay.gst_inclusive
      ? Math.round((additionalTariffPaise * gstRate) / (100 + gstRate))
      : Math.round((additionalTariffPaise * gstRate) / 100);

    const checkoutTime = stay.late_checkout_time || this.getSettingValue("standard_checkout_time", "09:30");
    const newExpectedCheckOutAt = \`\${newCheckOutDate}T\${checkoutTime}:00+05:30\`;

    stay.check_out_date = newCheckOutDate;
    stay.expected_check_out_at = newExpectedCheckOutAt;
    stay.nights = newNights;
    stay.updated_at = new Date().toISOString();

    const changeRec: StayChangeRecord = {
      id: "chg_" + crypto.randomUUID(),
      stay_id: stayId,
      changed_by: staffUserId,
      change_type: "extension",
      old_check_out_at: oldExpectedCheckOutAt,
      new_check_out_at: newExpectedCheckOutAt,
      nights_delta: nightsDelta,
      fee_paise: additionalTariffPaise,
      tax_paise: gstPaise,
      reason: reason || \`Stay extended to \${newCheckOutDate} (+\${nightsDelta} nights)\`,
      manager_override: false,
      created_at: new Date().toISOString()
    };

    if (!this.data.stayChanges) this.data.stayChanges = [];
    this.data.stayChanges.push(changeRec);

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "stay:extended",
      entity_type: "stay",
      entity_id: stayId,
      reason: changeRec.reason,
      after_state: JSON.stringify({
        newCheckOutDate,
        nightsDelta,
        feePaise: additionalTariffPaise
      }),
      created_at: new Date().toISOString()
    });

    this.save();

    if (reminderScheduleHook) {
      try {
        reminderScheduleHook(stayId);
      } catch (e) {
        console.error("Failed to reschedule reminders on stay extension:", e);
      }
    }

    return { stay, additionalFeePaise: additionalTariffPaise, stayChange: changeRec };
  }

  setLateCheckout(
    stayId: string,
    newCheckOutTime: string,
    staffUserId: string,
    reason: string,
    customFeePaise?: number,
    managerApproved?: boolean
  ): { stay: StayRecord; feePaise: number; stayChange: StayChangeRecord } {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error(\`Stay with ID \${stayId} not found\`);
    if (stay.status !== "active") throw new Error(\`Cannot set late checkout: stay status is \${stay.status}\`);

    const oldExpected = stay.expected_check_out_at || \`\${stay.check_out_date}T\${stay.late_checkout_time || "09:30"}:00+05:30\`;
    const newExpected = \`\${stay.check_out_date}T\${newCheckOutTime}:00+05:30\`;

    let feePaise = 0;
    if (customFeePaise !== undefined) {
      feePaise = customFeePaise;
    } else {
      const bandsSetting = this.getSettingValue("late_checkout_fee_bands", "[]");
      let bands: any[] = [];
      try {
        bands = typeof bandsSetting === "string" ? JSON.parse(bandsSetting) : bandsSetting;
      } catch {}

      const [hourStr] = newCheckOutTime.split(":");
      const hour = parseInt(hourStr, 10);
      const band = bands.find(b => {
        const [bHourStr] = (b.untilTime || "12:00").split(":");
        return hour <= parseInt(bHourStr, 10);
      }) || bands[bands.length - 1];

      if (band) {
        if (band.feeType === "flat") {
          feePaise = band.feeValuePaise || 0;
        } else if (band.feeType === "percent_of_night") {
          feePaise = Math.round((stay.rent_per_night_paise * (band.feeValuePaise || 0)) / 100);
        }
      }
    }

    const thresholdPaise = parseInt(this.getSettingValue("late_checkout_manager_threshold_paise", "50000"), 10) || 50000;
    if (feePaise > thresholdPaise && !managerApproved) {
      throw new Error(\`Late check-out fee (₹\${feePaise / 100}) exceeds approval threshold (₹\${thresholdPaise / 100}). Manager approval required.\`);
    }

    stay.late_checkout_time = newCheckOutTime;
    stay.late_checkout_fee_paise = feePaise;
    stay.late_checkout_reason = reason;
    stay.expected_check_out_at = newExpected;
    stay.updated_at = new Date().toISOString();

    if (feePaise > 0) {
      if (!this.data.folioCharges) this.data.folioCharges = [];
      this.data.folioCharges.push({
        id: "fc_" + crypto.randomUUID(),
        stay_id: stay.id,
        description: \`Late Check-out Fee (\${newCheckOutTime})\`,
        category: "Service",
        tax_category: "late_checkout",
        quantity: 1,
        unit_rate_paise: feePaise,
        tax_percent: stay.gst_percent || 12,
        total_paise: feePaise,
        created_at: new Date().toISOString()
      });
    }

    const changeRec: StayChangeRecord = {
      id: "chg_" + crypto.randomUUID(),
      stay_id: stayId,
      changed_by: staffUserId,
      change_type: "late_checkout",
      old_check_out_at: oldExpected,
      new_check_out_at: newExpected,
      nights_delta: 0,
      fee_paise: feePaise,
      tax_paise: 0,
      reason: reason || \`Late check-out granted until \${newCheckOutTime}\`,
      manager_override: Boolean(managerApproved),
      created_at: new Date().toISOString()
    };

    if (!this.data.stayChanges) this.data.stayChanges = [];
    this.data.stayChanges.push(changeRec);

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "stay:late_checkout_granted",
      entity_type: "stay",
      entity_id: stayId,
      reason,
      after_state: JSON.stringify({ newCheckOutTime, feePaise }),
      created_at: new Date().toISOString()
    });

    this.save();

    if (reminderScheduleHook) {
      try {
        reminderScheduleHook(stayId);
      } catch (e) {
        console.error("Failed to reschedule reminders on late checkout:", e);
      }
    }

    return { stay, feePaise, stayChange: changeRec };
  }

  performEarlyCheckout(
    stayId: string,
    staffUserId: string,
    reason: string,
    overridePolicy?: string,
    managerOverrideReason?: string
  ): { stay: StayRecord; refundOrAdjustmentPaise: number; stayChange: StayChangeRecord } {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error(\`Stay with ID \${stayId} not found\`);
    if (stay.status !== "active") throw new Error(\`Stay is not active (current status: \${stay.status})\`);

    const now = new Date().toISOString();
    const todayStr = now.split("T")[0];
    const oldExpected = stay.expected_check_out_at || \`\${stay.check_out_date}T09:30:00+05:30\`;

    const policy = overridePolicy || this.getSettingValue("early_checkout_policy", "charge_as_booked");

    const inTime = new Date(stay.check_in_date).getTime();
    const curTime = new Date(todayStr).getTime();
    const actualNights = Math.max(1, Math.round((curTime - inTime) / 86400000));
    const bookedNights = stay.nights || 1;
    const unusedNights = Math.max(0, bookedNights - actualNights);

    let refundOrAdjustmentPaise = 0;
    if (policy === "refund_by_policy" && unusedNights > 0) {
      refundOrAdjustmentPaise = unusedNights * stay.rent_per_night_paise;
    }

    stay.check_out_date = todayStr;
    stay.expected_check_out_at = now;
    stay.actual_check_out_at = now;
    stay.nights = actualNights;
    stay.updated_at = now;

    const changeRec: StayChangeRecord = {
      id: "chg_" + crypto.randomUUID(),
      stay_id: stayId,
      changed_by: staffUserId,
      change_type: "early_checkout",
      old_check_out_at: oldExpected,
      new_check_out_at: now,
      nights_delta: -unusedNights,
      fee_paise: -refundOrAdjustmentPaise,
      tax_paise: 0,
      reason: reason || \`Early check-out (\${policy})\`,
      manager_override: Boolean(managerOverrideReason),
      created_at: now
    };

    if (!this.data.stayChanges) this.data.stayChanges = [];
    this.data.stayChanges.push(changeRec);

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: "stay:early_checkout",
      entity_type: "stay",
      entity_id: stayId,
      reason: reason + (managerOverrideReason ? \` (Manager override: \${managerOverrideReason})\` : ""),
      after_state: JSON.stringify({ policy, unusedNights, refundOrAdjustmentPaise }),
      created_at: now
    });

    this.save();

    if (reminderCancelHook) {
      try {
        reminderCancelHook(stayId, "early_checkout");
      } catch (e) {
        console.error("Failed to cancel reminders on early checkout:", e);
      }
    }

    return { stay, refundOrAdjustmentPaise, stayChange: changeRec };
  }

  createExtensionRequest(
    stayId: string,
    payload: {
      requestedCheckOutDate?: string;
      requestedCheckOutTime?: string;
      guestNotes?: string;
    }
  ): ExtensionRequestRecord {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error(\`Stay with ID \${stayId} not found\`);

    if (!this.data.extensionRequests) this.data.extensionRequests = [];

    const existingForStay = (this.data.extensionRequests || []).filter((r: any) => r.stay_id === stayId);
    if (existingForStay.length >= 10) {
      throw new Error("Maximum number of extension requests reached for this stay. Please contact reception.");
    }

    const token = crypto.randomBytes(32).toString("hex");
    const checkoutMoment = new Date(stay.expected_check_out_at || \`\${stay.check_out_date}T09:30:00+05:30\`);
    const expiresAt = new Date(checkoutMoment.getTime() + (60 * 60 * 1000)).toISOString();

    const requestType = payload.requestedCheckOutDate ? "extension" : "late_checkout";

    const rec: ExtensionRequestRecord = {
      id: "req_" + crypto.randomUUID(),
      stay_id: stayId,
      token,
      request_type: requestType,
      requested_check_out_date: payload.requestedCheckOutDate || null,
      requested_check_out_time: payload.requestedCheckOutTime || null,
      guest_notes: payload.guestNotes || null,
      status: "pending",
      created_at: new Date().toISOString(),
      expires_at: expiresAt
    };

    this.data.extensionRequests.push(rec);

    this.createAlarm({
      title: \`Guest Request: \${requestType === "extension" ? "Extend Stay" : "Late Check-out"} (Room \${stay.room_number})\`,
      description: \`Room \${stay.room_number} requested \${requestType === "extension" ? \`extension to \${payload.requestedCheckOutDate}\` : \`late check-out until \${payload.requestedCheckOutTime}\`}.\${payload.guestNotes ? \` Notes: "\${payload.guestNotes}"\` : ""}\`,
      category: "front_desk",
      urgency: "medium",
      targetRoles: ["reception", "manager"],
      roomNumber: stay.room_number
    });

    this.save();
    return rec;
  }

  getExtensionRequestByToken(token: string): {
    request: ExtensionRequestRecord;
    stay: StayRecord;
    room: any;
    leadGuestName: string;
  } | null {
    if (!this.data.extensionRequests) this.data.extensionRequests = [];
    const req = this.data.extensionRequests.find((r: any) => r.token === token);
    if (!req) return null;

    const stay = this.data.stays.find(s => s.id === req.stay_id);
    if (!stay) return null;

    const room = this.findRoomById(stay.room_id);
    const occupants = (this.data.stayOccupants || []).filter(o => o.stay_id === stay.id);
    const leadOccupant = occupants.find(o => o.role === "Lead") || occupants[0];
    const guest = leadOccupant ? this.findGuestById(leadOccupant.guest_id) : null;

    return {
      request: req,
      stay,
      room,
      leadGuestName: guest?.full_name || "Valued Guest"
    };
  }

  decideExtensionRequest(
    tokenOrId: string,
    status: "approved" | "declined",
    staffUserId: string,
    reason?: string
  ): ExtensionRequestRecord {
    if (!this.data.extensionRequests) this.data.extensionRequests = [];
    const req = this.data.extensionRequests.find((r: any) => r.token === tokenOrId || r.id === tokenOrId);
    if (!req) throw new Error("Extension request not found");
    if (req.status !== "pending") throw new Error(\`Request has already been decided (\${req.status})\`);

    const user = this.findUserById(staffUserId);
    const staffName = user ? user.full_name : staffUserId;

    req.status = status;
    req.decided_by = staffUserId;
    req.decided_by_name = staffName;
    req.decision_reason = reason || null;
    req.updated_at = new Date().toISOString();

    if (status === "approved") {
      const stay = this.data.stays.find(s => s.id === req.stay_id);
      if (stay && stay.status === "active") {
        if (req.requested_check_out_date) {
          this.extendStay(stay.id, req.requested_check_out_date, staffUserId, \`Approved guest request: \${reason || "Approved"}\`);
        } else if (req.requested_check_out_time) {
          this.setLateCheckout(stay.id, req.requested_check_out_time, staffUserId, \`Approved guest request: \${reason || "Approved"}\`, 0, true);
        }
      }
    }

    this.insertAuditLog({
      id: "aud_" + crypto.randomUUID(),
      user_id: staffUserId,
      action: \`extension_request:\${status}\`,
      entity_type: "extension_request",
      entity_id: req.id,
      reason: reason || \`Request \${status} by \${staffName}\`,
      created_at: new Date().toISOString()
    });

    this.save();
    return req;
  }

  getStayChanges(stayId: string): StayChangeRecord[] {
    return (this.data.stayChanges || []).filter((c: any) => c.stay_id === stayId);
  }

  getCheckoutReminders(stayId: string): CheckoutReminderRecord[] {
    return (this.data.checkoutReminders || []).filter((r: any) => r.stay_id === stayId);
  }

  getExtensionRequests(stayId?: string): ExtensionRequestRecord[] {
    if (!this.data.extensionRequests) return [];
    if (stayId) return this.data.extensionRequests.filter((r: any) => r.stay_id === stayId);
    return [...this.data.extensionRequests];
  }
`;

  const marker = "export const db = new MemoryDbClient";
  const lastIndex = content.lastIndexOf(marker);
  if (lastIndex !== -1) {
    const beforeDb = content.slice(0, lastIndex);
    const lastBraceBeforeDb = beforeDb.lastIndexOf("}");
    if (lastBraceBeforeDb !== -1) {
      content = beforeDb.slice(0, lastBraceBeforeDb) + methodsToAdd + "\n}\n\n" + content.slice(lastIndex);
      console.log("Successfully appended methods inside MemoryDbClient class");
    }
  }
}

// Convert back to CRLF if needed
if (isCRLF) {
  content = content.replace(/\n/g, "\r\n");
}

fs.writeFileSync(clientPath, content, "utf-8");
console.log("Successfully updated client.ts");
