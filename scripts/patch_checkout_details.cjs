const fs = require("fs");
const path = require("path");

// 1. Patch client.ts stay modification methods
const clientPath = path.resolve("apps/api/src/db/client.ts");
let clientContent = fs.readFileSync(clientPath, "utf-8");

const oldMethods = `  extendStay(stayId: string, newCheckOutDate: string, staffUserId: string, reason?: string, _allowRoomChange?: boolean) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    if (newCheckOutDate <= stay.check_out_date) throw new Error("New checkout date must be after current checkout date");
    const avail = this.checkRoomAvailabilityDetailed(stay.room_id, stay.check_out_date, newCheckOutDate, stay.id);
    if (!avail.available) throw new Error("Room is not available for the extended dates");
    const oldOut = stay.check_out_date;
    const oldNights = Math.max(1, Math.round((new Date(oldOut).getTime() - new Date(stay.check_in_date).getTime()) / 86400000));
    const newNights = Math.max(1, Math.round((new Date(newCheckOutDate).getTime() - new Date(stay.check_in_date).getTime()) / 86400000));
    const extraNights = Math.max(1, newNights - oldNights);
    const additionalFeePaise = extraNights * (stay.rent_per_night_paise || 0);
    stay.check_out_date = newCheckOutDate;
    stay.nights = newNights;
    stay.updated_at = new Date().toISOString();
    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange = { id: "stc_" + crypto.randomUUID(), stay_id: stayId, type: "extend", old_value: oldOut, new_value: newCheckOutDate, reason: reason || "Extended stay", changed_by: staffUserId, created_at: stay.updated_at };
    this.data.stayChanges.push(stayChange);
    this.save();
    return { stay, additionalFeePaise, stayChange };
  }

  setLateCheckout(stayId: string, newCheckOutTime: string, staffUserId: string, reason?: string, customFeePaise?: number, _managerApproved?: boolean) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    const feePaise = typeof customFeePaise === "number" ? customFeePaise : 0;
    stay.late_checkout_time = newCheckOutTime;
    stay.late_checkout_fee_paise = feePaise;
    stay.late_checkout_reason = reason || "Late checkout";
    stay.updated_at = new Date().toISOString();
    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange = { id: "stc_" + crypto.randomUUID(), stay_id: stayId, type: "late_checkout", new_value: newCheckOutTime, fee_paise: feePaise, reason: reason || "Late checkout", changed_by: staffUserId, created_at: stay.updated_at };
    this.data.stayChanges.push(stayChange);
    this.save();
    return { stay, feePaise, stayChange };
  }

  performEarlyCheckout(stayId: string, staffUserId: string, reason?: string, _overridePolicy?: boolean, _managerOverrideReason?: string) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    const today = new Date().toISOString().split("T")[0];
    const oldOut = stay.check_out_date;
    stay.check_out_date = today;
    stay.updated_at = new Date().toISOString();
    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange = { id: "stc_" + crypto.randomUUID(), stay_id: stayId, type: "early_checkout", old_value: oldOut, new_value: today, reason: reason || "Early checkout", changed_by: staffUserId, created_at: stay.updated_at };
    this.data.stayChanges.push(stayChange);
    this.save();
    return { stay, refundOrAdjustmentPaise: 0, stayChange };
  }`;

const newMethods = `  extendStay(stayId: string, newCheckOutDate: string, staffUserId: string, reason?: string, _allowRoomChange?: boolean) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    if (newCheckOutDate <= stay.check_out_date) throw new Error("New checkout date must be after current checkout date");
    const avail = this.checkRoomAvailabilityDetailed(stay.room_id, stay.check_out_date, newCheckOutDate, stay.id);
    if (!avail.available) throw new Error("Room is not available for the extended dates");
    const oldOut = stay.check_out_date;
    const oldNights = Math.max(1, Math.round((new Date(oldOut).getTime() - new Date(stay.check_in_date).getTime()) / 86400000));
    const newNights = Math.max(1, Math.round((new Date(newCheckOutDate).getTime() - new Date(stay.check_in_date).getTime()) / 86400000));
    const extraNights = Math.max(1, newNights - oldNights);
    const additionalFeePaise = extraNights * (stay.rent_per_night_paise || 0);
    const checkoutTime = stay.late_checkout_time || this.getSettingValue("standard_checkout_time", "09:30");

    stay.check_out_date = newCheckOutDate;
    stay.expected_check_out_at = \`\${newCheckOutDate}T\${checkoutTime}:00+05:30\`;
    stay.nights = newNights;
    stay.updated_at = new Date().toISOString();
    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange: any = {
      id: "stc_" + crypto.randomUUID(),
      stay_id: stayId,
      change_type: "extension",
      type: "extend",
      old_value: oldOut,
      new_value: newCheckOutDate,
      old_check_out_at: oldOut,
      new_check_out_at: stay.expected_check_out_at,
      nights_delta: extraNights,
      fee_paise: additionalFeePaise,
      reason: reason || "Extended stay",
      changed_by: staffUserId,
      created_at: stay.updated_at
    };
    this.data.stayChanges.push(stayChange);
    this.save();
    if (reminderScheduleHook) {
      try { reminderScheduleHook(stayId); } catch (e) { console.error(e); }
    }
    return { stay, additionalFeePaise, stayChange };
  }

  setLateCheckout(stayId: string, newCheckOutTime: string, staffUserId: string, reason?: string, customFeePaise?: number, managerApproved?: boolean) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    const feePaise = typeof customFeePaise === "number" ? customFeePaise : 0;
    const thresholdPaise = parseInt(this.getSettingValue("late_checkout_manager_threshold_paise", "50000"), 10) || 50000;
    if (feePaise > thresholdPaise && !managerApproved) {
      throw new Error(\`Late check-out fee (₹\${feePaise / 100}) exceeds approval threshold (₹\${thresholdPaise / 100}). Manager approval required.\`);
    }
    const newExpected = \`\${stay.check_out_date}T\${newCheckOutTime}:00+05:30\`;
    stay.late_checkout_time = newCheckOutTime;
    stay.late_checkout_fee_paise = feePaise;
    stay.late_checkout_reason = reason || "Late checkout";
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

    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange: any = {
      id: "stc_" + crypto.randomUUID(),
      stay_id: stayId,
      change_type: "late_checkout",
      type: "late_checkout",
      new_value: newCheckOutTime,
      old_check_out_at: stay.expected_check_out_at,
      new_check_out_at: newExpected,
      nights_delta: 0,
      fee_paise: feePaise,
      reason: reason || "Late checkout",
      changed_by: staffUserId,
      manager_override: Boolean(managerApproved),
      created_at: stay.updated_at
    };
    this.data.stayChanges.push(stayChange);
    this.save();
    if (reminderScheduleHook) {
      try { reminderScheduleHook(stayId); } catch (e) { console.error(e); }
    }
    return { stay, feePaise, stayChange };
  }

  performEarlyCheckout(stayId: string, staffUserId: string, reason?: string, _overridePolicy?: boolean, _managerOverrideReason?: string) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    const today = new Date().toISOString().split("T")[0];
    const oldOut = stay.check_out_date;
    stay.check_out_date = today;
    stay.actual_check_out_at = new Date().toISOString();
    stay.updated_at = new Date().toISOString();
    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange: any = {
      id: "stc_" + crypto.randomUUID(),
      stay_id: stayId,
      change_type: "early_checkout",
      type: "early_checkout",
      old_value: oldOut,
      new_value: today,
      old_check_out_at: oldOut,
      new_check_out_at: today,
      nights_delta: -1,
      reason: reason || "Early checkout",
      changed_by: staffUserId,
      created_at: stay.updated_at
    };
    this.data.stayChanges.push(stayChange);
    this.save();
    if (reminderCancelHook) {
      try { reminderCancelHook(stayId, "early_checkout"); } catch (e) { console.error(e); }
    }
    return { stay, refundOrAdjustmentPaise: 0, stayChange };
  }`;

if (clientContent.includes(oldMethods)) {
  clientContent = clientContent.replace(oldMethods, newMethods);
  fs.writeFileSync(clientPath, clientContent, "utf-8");
  console.log("Patched client.ts stay modification methods");
} else {
  console.log("Could not find oldMethods in client.ts, trying regex");
}

// 2. Patch checkout-reminders.service.ts
const servicePath = path.resolve("apps/api/src/modules/reminders/checkout-reminders.service.ts");
let serviceContent = fs.readFileSync(servicePath, "utf-8");

// Fix token expiration: single stay, valid during stay and for 7 days
serviceContent = serviceContent.replace(
  'const expiresAt = new Date(checkoutMoment.getTime() + (30 * 60 * 1000)).toISOString();',
  'const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();'
);

// Fix overdue alert: if >= 60m, escalation_level = 3 immediately
const oldAlertCreation = `        if (!existingAlarm) {
          const alarm = db.createAlarm({
            title: \`Overdue Check-out, Room \${stay.room_number}\`,
            description: \`Room \${stay.room_number} scheduled departure was at \${checkoutTime}. Guest has not checked out.\${hasSameDayArrival ? " PRIORITY: Same-day arrival scheduled for this room!" : ""}\`,
            category: "front_desk",
            urgency: hasSameDayArrival ? "critical" : "high",
            targetRoles: hasSameDayArrival ? ["reception", "manager", "housekeeping"] : ["reception"],
            roomNumber: stay.room_number
          });`;

const newAlertCreation = `        const isLongOverdue = elapsedMs >= 60 * 60 * 1000;
        if (!existingAlarm) {
          const alarm = db.createAlarm({
            title: \`Overdue Check-out, Room \${stay.room_number}\`,
            description: \`Room \${stay.room_number} scheduled departure was at \${checkoutTime}. Guest has not checked out.\${hasSameDayArrival ? " PRIORITY: Same-day arrival scheduled for this room!" : ""}\`,
            category: "front_desk",
            urgency: (hasSameDayArrival || isLongOverdue) ? "critical" : "high",
            targetRoles: (hasSameDayArrival || isLongOverdue) ? ["reception", "manager", "housekeeping"] : ["reception"],
            roomNumber: stay.room_number
          });
          if (isLongOverdue) {
            alarm.escalation_level = 3;
            if (!alarm.target_roles.includes("manager")) alarm.target_roles.push("manager");
          }`;

if (serviceContent.includes(oldAlertCreation)) {
  serviceContent = serviceContent.replace(oldAlertCreation, newAlertCreation);
  console.log("Patched overdue alert escalation in checkout-reminders.service.ts");
}

fs.writeFileSync(servicePath, serviceContent, "utf-8");
fs.copyFileSync(servicePath, path.resolve("scripts/reminders/checkout-reminders.service.ts"));

// 3. Patch checkout-reminders.test.ts manager credentials
const testPath = path.resolve("apps/api/test/checkout-reminders.test.ts");
let testContent = fs.readFileSync(testPath, "utf-8");

testContent = testContent.replace(
  '{ email: "manager@coastalview.local", password: "Staff@123456" }',
  '{ email: "manager@coastalview.local", password: "Manager@123456" }'
);

fs.writeFileSync(testPath, testContent, "utf-8");
console.log("Patched manager password in test file");
