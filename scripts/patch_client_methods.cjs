const fs = require("fs");
const path = require("path");

const clientPath = path.resolve("apps/api/src/db/client.ts");
let content = fs.readFileSync(clientPath, "utf-8");
const isCRLF = content.includes("\r\n");
content = content.replace(/\r\n/g, "\n");

const startIndex = content.indexOf("extendStay(stayId: string, newCheckOutDate: string");
const endIndex = content.indexOf("getStayChanges(stayId: string)");

if (startIndex !== -1 && endIndex !== -1) {
  const replacement = `extendStay(stayId: string, newCheckOutDate: string, staffUserId: string, reason?: string, _allowRoomChange?: boolean) {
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

  setLateCheckout(stayId: string, newCheckOutTime: string, staffUserId: string, reason?: string, customFeePaise?: number, _managerApproved?: boolean) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    const feePaise = typeof customFeePaise === "number" ? customFeePaise : 0;
    const thresholdPaise = parseInt(this.getSettingValue("late_checkout_manager_threshold_paise", "50000"), 10) || 50000;
    if (feePaise > thresholdPaise && !_managerApproved) {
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
      manager_override: Boolean(_managerApproved),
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
  }

  `;

  content = content.slice(0, startIndex) + replacement + content.slice(endIndex);
  if (isCRLF) content = content.replace(/\n/g, "\r\n");
  fs.writeFileSync(clientPath, content, "utf-8");
  console.log("Successfully patched extendStay, setLateCheckout, performEarlyCheckout in client.ts");
} else {
  console.error("Indices not found:", startIndex, endIndex);
}
