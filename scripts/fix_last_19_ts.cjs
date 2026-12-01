const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Export CheckoutReminderRecord
if (!client.includes('export interface CheckoutReminderRecord')) {
  client = client.replace(
    'export interface RoomBlockRecord {',
    `export interface CheckoutReminderRecord {
  id: string;
  stay_id: string;
  step: number;
  status: string;
  due_at: string;
  channel?: string;
  skip_reason?: string;
  sent_at?: string;
  [key: string]: any;
}

export interface RoomBlockRecord {`
  );
}

// 2. Make getSettingValue fallback optional
client = client.replace(
  'getSettingValue(key: string, fallback: string): string',
  'getSettingValue(key: string, fallback: string = ""): string'
);

// 3. Fix mapInvoiceRecordToDTO
client = client.replace(
  /private mapInvoiceRecordToDTO\(inv: InvoiceRecord\): InvoiceDTO \{[\s\S]*?return \{[\s\S]*?\};\s*\}/,
  (match) => {
    return match
      .replace('id: inv.id,', 'id: inv.id || "",')
      .replace('items: inv.items,', 'items: inv.items || [],')
      .replace('subtotalPaise: inv.subtotal_paise,', 'subtotalPaise: inv.subtotal_paise || 0,')
      .replace('cgstPaise: inv.cgst_paise,', 'cgstPaise: inv.cgst_paise || 0,')
      .replace('sgstPaise: inv.sgst_paise,', 'sgstPaise: inv.sgst_paise || 0,')
      .replace('igstPaise: inv.igst_paise,', 'igstPaise: inv.igst_paise || 0,')
      .replace('roundOffPaise: inv.round_off_paise,', 'roundOffPaise: inv.round_off_paise || 0,')
      .replace('totalInWords: inv.total_in_words,', 'totalInWords: inv.total_in_words || "",');
  }
);

// 4. Fix getCalendarAlerts
client = client.replace(
  /getCalendarAlerts\(status\?: CalendarAlertStatus\): CalendarAlertDTO\[\] \{[\s\S]*?\.map\(a => \(\{[\s\S]*?\}\)\);\s*\}/,
  (match) => {
    return match
      .replace('alertType: a.alert_type,', 'alertType: (a.alert_type || "conflict") as any,')
      .replace('severity: a.severity,', 'severity: (a.severity || "warning") as any,')
      .replace('startDate: a.start_date,', 'startDate: a.start_date || "",')
      .replace('endDate: a.end_date,', 'endDate: a.end_date || "",');
  }
);

// 5. Fix upsertSetting settingHistory push
client = client.replace(
  `      this.data.settingHistory.push({
        id: "sh_" + crypto.randomUUID(),
        key,
        old_value: oldVal,
        new_value: value,
        changed_by: userId,
        reason,
        created_at: now
      });`,
  `      this.data.settingHistory.push({
        id: "sh_" + crypto.randomUUID(),
        key,
        category,
        old_value: oldVal,
        new_value: value,
        changed_by: userId,
        changed_by_name: userId,
        is_revertible: true,
        reason,
        created_at: now
      });`
);

// 6. Add extension request methods if missing
if (!client.includes('getExtensionRequestByToken(')) {
  const extMethods = `
  getExtensionRequestByToken(token: string): { request: any; stay: StayRecord; leadGuestName: string } | null {
    if (!this.data.extensionRequests) this.data.extensionRequests = [];
    const req = this.data.extensionRequests.find((r: any) => r.token === token);
    if (!req) return null;
    const stay = this.data.stays.find(s => s.id === req.stay_id);
    if (!stay) return null;
    const occ = (this.data.stayOccupants || []).find(o => o.stay_id === stay.id && o.role === "Lead") || (this.data.stayOccupants || []).find(o => o.stay_id === stay.id);
    const guest = occ ? this.data.guests.find(g => g.id === occ.guest_id) : null;
    return { request: req, stay, leadGuestName: guest?.full_name || "Guest" };
  }

  getExtensionRequests(stayId?: string): any[] {
    if (!this.data.extensionRequests) this.data.extensionRequests = [];
    if (stayId) return this.data.extensionRequests.filter((r: any) => r.stay_id === stayId);
    return [...this.data.extensionRequests];
  }

  decideExtensionRequest(id: string, status: "approved" | "declined", staffUserId: string, reason?: string): any {
    if (!this.data.extensionRequests) this.data.extensionRequests = [];
    const req = this.data.extensionRequests.find((r: any) => r.id === id);
    if (!req) throw new Error("Extension request not found");
    req.status = status;
    req.decision_reason = reason || null;
    req.decided_by = staffUserId;
    req.decided_at = new Date().toISOString();
    req.updated_at = req.decided_at;
    if (status === "approved") {
      if (req.requested_check_out_date) {
        this.extendStay(req.stay_id, req.requested_check_out_date, staffUserId, reason || "Guest extension approved");
      } else if (req.requested_check_out_time) {
        this.setLateCheckout(req.stay_id, req.requested_check_out_time, staffUserId, reason || "Guest late checkout approved");
      }
    }
    this.save();
    return req;
  }
`;
  const lastBrace = client.lastIndexOf('}');
  client = client.slice(0, lastBrace) + extMethods + '\n' + client.slice(lastBrace);
}

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');

// 7. Fix checkout-reminders.service.ts
let rem = fs.readFileSync('apps/api/src/modules/reminders/checkout-reminders.service.ts', 'utf8');
rem = rem.replace(
  'r => r.status === "queued" && new Date(r.due_at) <= now',
  '(r: any) => r.status === "queued" && new Date(r.due_at) <= now'
);
rem = rem.replace(
  'messageId = mailRes.messageId;',
  'messageId = mailRes.messageId || "";'
);
rem = rem.replace(
  'let req = db.data.extensionRequests.find(r => r.stay_id === stayId && r.status === "pending");',
  'let req = db.data.extensionRequests.find((r: any) => r.stay_id === stayId && r.status === "pending");'
);
rem = rem.replace(
  'const raw = db.getSettingValue("checkout_reminder_steps");',
  'const raw: any = db.getSettingValue("checkout_reminder_steps", "[]");'
);
rem = rem.replace(
  'if (raw) return typeof raw === "string" ? JSON.parse(raw) : raw;',
  'if (raw) return typeof raw === "string" ? JSON.parse(raw) : (Array.isArray(raw) ? raw : []);'
);
fs.writeFileSync('apps/api/src/modules/reminders/checkout-reminders.service.ts', rem, 'utf8');

console.log('Fixed last 19 TS errors');
