import crypto from "crypto";
import { db, StayRecord, CheckoutReminderRecord, setReminderScheduleHook, setReminderCancelHook } from "../../db/client.js";
import { whatsappProvider } from "./whatsapp.provider.js";
import { mailProvider } from "../email/nodemailer.provider.js";
import { logAudit } from "../audit/audit.service.js";
import { broadcastAlarmEvent, mapAlarmToDTO } from "../alarms/alarms.router.js";
import { config } from "../../config/env.js";

// Helper to convert date and time to ISO string in IST (UTC+05:30)
export function parseIstDateTime(dateStr: string, timeStr = "09:30"): string {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hourStr, minuteStr] = timeStr.split(":");
  const hour = parseInt(hourStr || "9", 10);
  const minute = parseInt(minuteStr || "30", 10);

  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+05:30`;
}

// Format IST Date for display: DD.MM.YYYY
export function formatIstDate(dateStr: string): string {
  const [year, month, day] = dateStr.split("-");
  return `${day}.${month}.${year}`;
}

export class CheckoutReminderEngine {
  private sweeperTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.startSweeper();
  }

  public startSweeper(intervalMs = 60 * 1000): void {
    if (this.sweeperTimer) clearInterval(this.sweeperTimer);
    this.sweeperTimer = setInterval(() => {
      this.processDueReminders().catch(err => {
        console.error("Error in reminder sweeper:", err);
      });
      this.processStaffAlerts().catch(err => {
        console.error("Error in staff alerts sweeper:", err);
      });
    }, intervalMs);
  }

  public stopSweeper(): void {
    if (this.sweeperTimer) {
      clearInterval(this.sweeperTimer);
      this.sweeperTimer = null;
    }
  }

  /**
   * Calculate scheduled trigger times for a stay in IST
   */
  public computeScheduleForStay(stay: StayRecord): {
    step1Due: string | null;
    step2Due: string;
    step3Due: string;
    step4Due: string;
  } {
    const checkInDate = stay.check_in_date;
    const checkOutDate = stay.check_out_date;
    const standardCheckoutTime = db.getSettingValue("standard_checkout_time", "09:30");
    const checkoutTime = stay.late_checkout_time || standardCheckoutTime;

    // Checkout moment in IST
    const checkoutMoment = new Date(parseIstDateTime(checkOutDate, checkoutTime));

    // Step 1: Evening before at 18:00 IST
    // Condition: Multi-night stays (not sent if 1-night stay checking in on arrival day)
    let step1Due: string | null = null;
    const checkInMoment = new Date(parseIstDateTime(checkInDate, "12:00"));
    const diffNights = Math.max(1, Math.round((checkoutMoment.getTime() - checkInMoment.getTime()) / (86400000)));

    if (diffNights > 1) {
      const prevDate = new Date(checkoutMoment.getTime() - 86400000);
      const prevDateStr = prevDate.toISOString().split("T")[0];
      step1Due = parseIstDateTime(prevDateStr, "18:00");
    }

    // Step 2: Morning of check-out at 07:30 IST (or 2 hours before check-out, whichever is later)
    const morning730 = new Date(parseIstDateTime(checkOutDate, "07:30")).getTime();
    const twoHoursBefore = checkoutMoment.getTime() - (2 * 60 * 60 * 1000);
    const step2TimeMs = Math.max(morning730, twoHoursBefore);
    const step2Due = new Date(step2TimeMs).toISOString();

    // Step 3: 30 minutes before check-out
    const step3Due = new Date(checkoutMoment.getTime() - (30 * 60 * 1000)).toISOString();

    // Step 4: Overdue at check-out time + 15 minutes grace
    const graceMinutes = parseInt(db.getSettingValue("overdue_grace_minutes", "15"), 10) || 15;
    const step4Due = new Date(checkoutMoment.getTime() + (graceMinutes * 60 * 1000)).toISOString();

    return { step1Due, step2Due, step3Due, step4Due };
  }

  /**
   * Schedule or reschedule all 4 reminder jobs for an active stay
   */
  public scheduleRemindersForStay(stayId: string): CheckoutReminderRecord[] {
    const stay = db.getStays().find(s => s.id === stayId);
    if (!stay || stay.status !== "active") return [];

    if (!db.data.checkoutReminders) db.data.checkoutReminders = [];

    // Cancel previously queued reminders for this stay
    for (const r of db.data.checkoutReminders) {
      if (r.stay_id === stayId && r.status === "queued") {
        r.status = "skipped";
        r.skip_reason = "rescheduled";
      }
    }

    const created: CheckoutReminderRecord[] = [];
    const now = new Date().toISOString();

    if (stay.stay_type === "hourly") {
      const settings = db.getHourlyStaySettings();
      const endMs = new Date(stay.expected_check_out_at || now).getTime();

      const addHourlyReminder = (stepName: string, stepNum: 1 | 2 | 3 | 4, dueMs: number, channel: "alarm" | "whatsapp") => {
        const dueAt = new Date(dueMs).toISOString();
        // Idempotent key: (stay_id, step_name, due_at)
        const alreadySent = db.data.checkoutReminders!.some(
          (r: any) => r.stay_id === stayId && r.step_name === stepName && r.due_at === dueAt && r.status === "sent"
        );
        if (alreadySent) return;

        const rec: any = {
          id: "rem_" + crypto.randomUUID(),
          stay_id: stayId,
          step: stepNum,
          step_name: stepName,
          channel,
          due_at: dueAt,
          status: "queued",
          created_at: now
        };
        db.data.checkoutReminders!.push(rec);
        created.push(rec);
      };

      addHourlyReminder("hourly_15m_before", 1, endMs - settings.staffReminderBeforeMinutes * 60 * 1000, "alarm");
      addHourlyReminder("hourly_end", 2, endMs, "alarm");
      addHourlyReminder("hourly_overdue", 3, endMs + settings.overtimeGraceMinutes * 60 * 1000, "alarm");
      addHourlyReminder("hourly_escalate_manager", 4, endMs + settings.staffEscalateOverdueMinutes * 60 * 1000, "alarm");
      if (settings.guestReminderEnabled) {
        addHourlyReminder("hourly_guest_15m_before", 1, endMs - settings.guestReminderBeforeMinutes * 60 * 1000, "whatsapp");
      }

      db.save();
      return created;
    }

    const { step1Due, step2Due, step3Due, step4Due } = this.computeScheduleForStay(stay);

    const addReminder = (step: 1 | 2 | 3 | 4, dueAt: string | null) => {
      if (!dueAt) return;
      const rec: CheckoutReminderRecord = {
        id: "rem_" + crypto.randomUUID(),
        stay_id: stayId,
        step,
        channel: "whatsapp",
        due_at: dueAt,
        status: "queued",
        created_at: now
      };
      db.data.checkoutReminders.push(rec);
      created.push(rec);
    };

    if (step1Due) addReminder(1, step1Due);
    addReminder(2, step2Due);
    addReminder(3, step3Due);
    addReminder(4, step4Due);

    db.save();
    return created;
  }

  /**
   * Cancel all pending reminders for a stay (e.g. guest checked out or booking cancelled)
   */
  public cancelRemindersForStay(stayId: string, reason: string): void {
    if (!db.data.checkoutReminders) return;
    for (const r of db.data.checkoutReminders) {
      if (r.stay_id === stayId && r.status === "queued") {
        r.status = "skipped";
        r.skip_reason = reason;
      }
    }
    db.save();
  }

  /**
   * Process all reminders that are currently due
   */
  public async processDueReminders(simulatedNowIso?: string): Promise<{ sent: number; skipped: number; failed: number }> {
    if (!db.data.checkoutReminders) db.data.checkoutReminders = [];

    const now = simulatedNowIso ? new Date(simulatedNowIso) : new Date();
    const nowIso = now.toISOString();

    const quietStart = db.getSettingValue("checkout_quiet_hours_start", "21:30");
    const quietEnd = db.getSettingValue("checkout_quiet_hours_end", "06:30");

    let sent = 0;
    let skipped = 0;
    let failed = 0;

    const queued = db.data.checkoutReminders.filter(
      (r: any) => r.status === "queued" && new Date(r.due_at) <= now
    );

    for (const reminder of queued) {
      const stay = db.getStays().find(s => s.id === reminder.stay_id);

      // Check stay validity
      if (!stay || stay.status !== "active") {
        reminder.status = "skipped";
        reminder.skip_reason = "already_checked_out";
        skipped++;
        continue;
      }

      // Hourly stay staff alarms & optional guest reminder
      if ((reminder as any).step_name && String((reminder as any).step_name).startsWith("hourly_")) {
        const stepName = String((reminder as any).step_name);
        if (stepName !== "hourly_guest_15m_before") {
          const hasNextBooking = (db.data.reservationRooms || []).some(
            rr => rr.room_id === stay.room_id && (rr.status === "confirmed" || rr.status === "held") && rr.check_in_date === stay.check_in_date
          );
          const targetRole = stepName === "hourly_escalate_manager" ? "manager" : "reception";
          const priority = hasNextBooking || stepName === "hourly_escalate_manager" ? "high" : "normal";
          const alarm = db.createAlarm({
            category: "checkout_overdue" as any,
            title: `Hourly Stay ${stepName.replace("hourly_", "").replace(/_/g, " ").toUpperCase()} — Room ${stay.room_number}`,
            message: `Room ${stay.room_number} hourly stay (${stay.hours_booked || 3}h) ends at ${db.formatIstClockTime(stay.expected_check_out_at)} IST.${hasNextBooking ? " Next guest due today!" : ""}`,
            targetRole,
            roomNumber: stay.room_number,
            stayId: stay.id,
            priority
          } as any);
          try { broadcastAlarmEvent({ type: "alarm_created", alarm: mapAlarmToDTO(alarm) }); } catch {}
          reminder.status = "sent";
          reminder.sent_at = nowIso;
          sent++;
          continue;
        }
      }

      // Guest communication preference opt-out
      if (stay.do_not_message) {
        reminder.status = "skipped";
        reminder.skip_reason = "do_not_message";
        skipped++;
        continue;
      }

      // Check Quiet Hours (Quiet hours default: 21:30 to 06:30 IST)
      // Step 4 (overdue) is exempt from quiet hours
      if (reminder.step !== 4 && this.isQuietHour(now, quietStart, quietEnd)) {
        // Hold reminder until quiet hours end
        reminder.skip_reason = "quiet_hours_held";
        continue;
      }

      // Check Lead Guest Contact Info
      const occupants = (db.data.stayOccupants || []).filter(o => o.stay_id === stay.id);
      const leadOccupant = occupants.find(o => o.role === "Lead") || occupants[0];
      const guest = leadOccupant ? db.getGuests().find(g => g.id === leadOccupant.guest_id) : null;

      const recipientMobile = guest?.mobile || "";
      const recipientEmail = guest?.email || "";

      if (!recipientMobile && !recipientEmail) {
        reminder.status = "skipped";
        reminder.skip_reason = "no_contact";
        skipped++;
        continue;
      }

      // Template & Message Generation
      const template = this.renderTemplateForStep(reminder.step, stay, guest?.full_name || "Valued Guest");

      // Multi-channel dispatch: WhatsApp first -> Email fallback -> None
      let sendSuccess = false;
      let messageId = "";
      let errorSummary: string | undefined = undefined;

      if (recipientMobile) {
        const waRes = await whatsappProvider.sendMessage({
          recipientMobile,
          templateName: `checkout_reminder_step_${reminder.step}`,
          languageCode: "en",
          placeholders: template.placeholders,
          messageText: template.text
        });

        if (waRes.success) {
          sendSuccess = true;
          messageId = waRes.messageId;
          reminder.channel = "whatsapp";
        } else {
          errorSummary = waRes.error;
        }
      }

      if (!sendSuccess && recipientEmail && mailProvider.isConfigured()) {
        try {
          const mailRes = await mailProvider.sendMail({
            to: recipientEmail,
            subject: `Important Check-Out Information - Room ${stay.room_number}`,
            text: template.text,
            html: `<div style="font-family:sans-serif;padding:16px;">
              <h2>${db.getSettingValue("hotel_name", "Hotel Coastal View")}</h2>
              <p>${template.text.replace(/\n/g, "<br/>")}</p>
            </div>`
          });
          if (mailRes.success) {
            sendSuccess = true;
            messageId = mailRes.messageId || "";
            reminder.channel = "email";
            errorSummary = undefined;
          } else {
            errorSummary = mailRes.error;
          }
        } catch (e: any) {
          errorSummary = e.message;
        }
      }

      if (sendSuccess) {
        reminder.status = "sent";
        reminder.sent_at = nowIso;
        reminder.message_id = messageId;
        sent++;

        logAudit({
          action: "reminder:sent",
          entityType: "checkout_reminder",
          entityId: reminder.id,
          reason: `Step ${reminder.step} checkout reminder sent via ${reminder.channel} to ${guest?.full_name || "Guest"}`
        });
      } else {
        reminder.status = "failed";
        reminder.error_summary = errorSummary || "Failed to dispatch on all configured channels";
        failed++;

        // Alert reception on permanent reminder failure
        db.createAlarm({
          title: `Reminder Failed: Room ${stay.room_number}`,
          description: `Unable to dispatch Step ${reminder.step} check-out reminder for Room ${stay.room_number}. Error: ${errorSummary}`,
          category: "front_desk",
          urgency: "medium",
          targetRoles: ["reception", "manager"],
          roomNumber: stay.room_number
        });
      }
    }

    db.save();
    return { sent, skipped, failed };
  }

  /**
   * Check whether a given timestamp falls into configured quiet hours in IST
   */
  public isQuietHour(date: Date, startStr = "21:30", endStr = "06:30"): boolean {
    const utcTime = date.getTime();
    const istTime = new Date(utcTime + (5.5 * 3600 * 1000));
    const hours = istTime.getUTCHours();
    const minutes = istTime.getUTCMinutes();
    const curMinutes = hours * 60 + minutes;

    const [sH, sM] = startStr.split(":").map(Number);
    const [eH, eM] = endStr.split(":").map(Number);

    const startMinutes = sH * 60 + sM;
    const endMinutes = eH * 60 + eM;

    if (startMinutes > endMinutes) {
      // Overnight span (e.g. 21:30 to 06:30)
      return curMinutes >= startMinutes || curMinutes < endMinutes;
    }
    return curMinutes >= startMinutes && curMinutes < endMinutes;
  }

  /**
   * Template interpolation for checkout reminder steps
   */
  public renderTemplateForStep(
    step: 1 | 2 | 3 | 4,
    stay: StayRecord,
    guestName: string,
    lang: "en" | "hi" = "en"
  ): { text: string; placeholders: Record<string, string> } {
    const hotelName = db.getSettingValue("hotel_name", "Hotel Coastal View Manage by Ani's");
    const standardCheckoutTime = db.getSettingValue("standard_checkout_time", "09:30");
    const checkoutTime = stay.late_checkout_time || standardCheckoutTime;
    const receptionPhone = db.getSettingValue("contact_phone", "78120 27551");
    const latePolicy = "Late check-out after 09:30 AM is subject to nominal charges.";

    // Secure request extension token
    const token = this.getOrCreateExtensionToken(stay.id);
    const baseUrl = config.CLIENT_ORIGIN || "http://localhost:5173";
    const requestLink = `${baseUrl}/request-extension/${token}`;

    const placeholders: Record<string, string> = {
      "{guest_name}": guestName,
      "{hotel_name}": hotelName,
      "{check_out_date}": formatIstDate(stay.check_out_date),
      "{check_out_time}": checkoutTime,
      "{room}": stay.room_number,
      "{reception_phone}": receptionPhone,
      "{late_policy}": latePolicy,
      "{request_link}": requestLink
    };

    // Load step config from settings or fallback
    const stepsConfig = this.getStepsSettings();
    const stepConf = stepsConfig.find(s => s.step === step);

    let template = lang === "hi"
      ? (stepConf?.templateHi || "")
      : (stepConf?.templateEn || "");

    if (!template) {
      if (step === 1) {
        template = "Dear {guest_name}, this is a gentle reminder that your check-out from Room {room} at {hotel_name} is scheduled for tomorrow at {check_out_time}. If you wish to extend your stay or request late check-out, please click: {request_link}";
      } else if (step === 2) {
        template = "Good morning {guest_name}! Your check-out from {hotel_name} is today at {check_out_time}. Complimentary breakfast is served until 10:00 AM. Please visit reception to settle your bill. Need more time? Request here: {request_link}";
      } else if (step === 3) {
        template = "Dear {guest_name}, check-out for Room {room} is in 30 minutes at {check_out_time}. Our bell desk is at your service. Reception: {reception_phone}.";
      } else {
        template = "Dear {guest_name}, your scheduled check-out at {check_out_time} has passed. Under hotel policy, late check-out charges may apply. Please contact reception at {reception_phone} immediately or complete check-out.";
      }
    }

    let rendered = template;
    for (const [key, val] of Object.entries(placeholders)) {
      rendered = rendered.split(key).join(val);
    }

    return { text: rendered, placeholders };
  }

  public getOrCreateExtensionToken(stayId: string): string {
    if (!db.data.extensionRequests) db.data.extensionRequests = [];
    let req = db.data.extensionRequests.find((r: any) => r.stay_id === stayId && r.status === "pending");
    if (!req) {
      const stay = db.getStays().find(s => s.id === stayId);
      const checkoutMoment = stay
        ? new Date(parseIstDateTime(stay.check_out_date, stay.late_checkout_time || "09:30"))
        : new Date(Date.now() + 86400000);
      const expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();

      req = {
        id: "req_" + crypto.randomUUID(),
        stay_id: stayId,
        token: crypto.randomBytes(32).toString("hex"),
        request_type: "extension",
        status: "pending",
        created_at: new Date().toISOString(),
        expires_at: expiresAt
      };
      db.data.extensionRequests.push(req);
      db.save();
    }
    return req.token;
  }

  public getStepsSettings(): any[] {
    try {
      const raw: any = db.getSettingValue("checkout_reminder_steps", "[]");
      if (raw) return typeof raw === "string" ? JSON.parse(raw) : (Array.isArray(raw) ? raw : []);
    } catch {}
    return [];
  }

  /**
   * Process Staff Alarms & Notifications
   */
  public async processStaffAlerts(simulatedNowIso?: string): Promise<void> {
    const now = simulatedNowIso ? new Date(simulatedNowIso) : new Date();
    const activeStays = db.getStays().filter(s => s.status === "active");
    const standardCheckoutTime = db.getSettingValue("standard_checkout_time", "09:30");

    for (const stay of activeStays) {
      const checkoutTime = stay.late_checkout_time || standardCheckoutTime;
      const checkoutMoment = new Date(parseIstDateTime(stay.check_out_date, checkoutTime));
      const elapsedMs = now.getTime() - checkoutMoment.getTime();

      // Overdue alarm: 15 minutes after check-out
      if (elapsedMs >= 15 * 60 * 1000) {
        const existingAlarm = db.getAlarms().find(
          a => a.room_number === stay.room_number && a.category === "front_desk" && a.title.includes("Overdue Check-out") && a.status === "active"
        );

        // Check if there is an incoming arrival scheduled for this room today
        const hasSameDayArrival = this.hasSameDayArrival(stay.room_id, stay.check_out_date);

        const isLongOverdue = elapsedMs >= 60 * 60 * 1000;
        if (!existingAlarm) {
          const alarm = db.createAlarm({
            title: `Overdue Check-out, Room ${stay.room_number}`,
            description: `Room ${stay.room_number} scheduled departure was at ${checkoutTime}. Guest has not checked out.${hasSameDayArrival ? " PRIORITY: Same-day arrival scheduled for this room!" : ""}`,
            category: "front_desk",
            urgency: (hasSameDayArrival || isLongOverdue) ? "critical" : "high",
            targetRoles: (hasSameDayArrival || isLongOverdue) ? ["reception", "manager", "housekeeping"] : ["reception"],
            roomNumber: stay.room_number
          });
          if (isLongOverdue) {
            alarm.escalation_level = 3;
            if (!alarm.target_roles.includes("manager")) alarm.target_roles.push("manager");
          }
          broadcastAlarmEvent({
            type: "alarm_created",
            alarm: mapAlarmToDTO(alarm),
            message: `Overdue check-out: Room ${stay.room_number}`
          });
        } else if (elapsedMs >= 60 * 60 * 1000 && existingAlarm.escalation_level < 3) {
          // Escalate to Manager after 60 minutes
          existingAlarm.escalation_level = 3;
          existingAlarm.urgency = "critical";
          if (!existingAlarm.target_roles.includes("manager")) existingAlarm.target_roles.push("manager");
          if (!existingAlarm.target_roles.includes("owner")) existingAlarm.target_roles.push("owner");
          broadcastAlarmEvent({
            type: "alarm_escalated",
            alarm: mapAlarmToDTO(existingAlarm),
            message: `CRITICAL: Overdue check-out for Room ${stay.room_number} escalated to Manager (>60m).`
          });
          db.save();
        }
      }

      // Housekeeping advance heads-up: 2 hours before check-out
      const advanceHours = parseInt(db.getSettingValue("housekeeping_advance_hours", "2"), 10) || 2;
      const advanceMs = advanceHours * 60 * 60 * 1000;
      const timeUntilCheckout = checkoutMoment.getTime() - now.getTime();

      if (timeUntilCheckout > 0 && timeUntilCheckout <= advanceMs) {
        const existingHkAlert = db.getAlarms().find(
          a => a.room_number === stay.room_number && a.category === "housekeeping" && a.title.includes("Turnover Notice")
        );
        if (!existingHkAlert) {
          db.createAlarm({
            title: `Upcoming Departure Turnover Notice: Room ${stay.room_number}`,
            description: `Room ${stay.room_number} will become free in approx ${Math.round(timeUntilCheckout / 60000)} minutes at ${checkoutTime}. Prepare linen and cleaning supplies.`,
            category: "housekeeping",
            urgency: "low",
            targetRoles: ["housekeeping"],
            roomNumber: stay.room_number
          });
        }
      }
    }
  }

  private hasSameDayArrival(roomId: string, dateStr: string): boolean {
    const reservations = db.getReservationRooms().filter(
      rr => rr.room_id === roomId && rr.check_in_date === dateStr && ["confirmed", "held"].includes(rr.status)
    );
    return reservations.length > 0;
  }
}

export const checkoutReminderEngine = new CheckoutReminderEngine();

setReminderScheduleHook((stayId: string) => {
  checkoutReminderEngine.scheduleRemindersForStay(stayId);
});

setReminderCancelHook((stayId: string, reason: string) => {
  checkoutReminderEngine.cancelRemindersForStay(stayId, reason);
});

