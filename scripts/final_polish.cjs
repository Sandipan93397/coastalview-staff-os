const fs = require('fs');

// 1. Fix alarms.router.ts
let alarmsRouter = fs.readFileSync('apps/api/src/modules/alarms/alarms.router.ts', 'utf8');
alarmsRouter = alarmsRouter.replace('if (!shift.on_duty) {', 'if (shift && !shift.on_duty) {');
fs.writeFileSync('apps/api/src/modules/alarms/alarms.router.ts', alarmsRouter, 'utf8');
console.log('Fixed alarms.router.ts');

// 2. Fix client.ts
let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// Fix BookingStatusHistoryRecord
clientCode = clientCode.replace(
  'export interface BookingStatusHistoryRecord {\n  id: string;\n  booking_request_id: string;',
  'export interface BookingStatusHistoryRecord {\n  booking_id?: string;\n  id: string;\n  booking_request_id: string;'
);

// Fix completeCheckin options
clientCode = clientCode.replace(
  `    options?: {
      saveMode?: "save_later" | "bill_now";
      minorOverrideReason?: string;
      minorGuardianContact?: string;
    }`,
  `    options?: {
      saveMode?: "save_later" | "bill_now";
      reservationId?: string;
      minorOverrideReason?: string;
      minorGuardianContact?: string;
    }`
);

// Remove duplicate db export at the bottom
clientCode = clientCode.replace('export const db = new MemoryDbClient();\n', '');
clientCode = clientCode.replace('export const db = new MemoryDbClient();', '');

// Insert missing methods inside MemoryDbClient before the last closing brace
const methodsToInsert = `
  updateEmailLog(id: string, updates: any): void {
    if (!this.data.emailLogs) this.data.emailLogs = [];
    const idx = this.data.emailLogs.findIndex(l => l.id === id);
    if (idx !== -1) {
      this.data.emailLogs[idx] = { ...this.data.emailLogs[idx], ...updates };
      this.save();
    }
  }

  insertEmailLog(log: any): any {
    if (!this.data.emailLogs) this.data.emailLogs = [];
    this.data.emailLogs.push(log);
    this.save();
    return log;
  }

  getEmailLogsForRelatedId(relatedId: string): any[] {
    if (!this.data.emailLogs) return [];
    return this.data.emailLogs.filter(l => l.related_id === relatedId);
  }

  getAllEmailLogs(): any[] {
    return this.data.emailLogs || [];
  }

  resolveAlarmsForOnlineBooking(bookingId: string): void {
    if (!this.data.alarms) return;
    this.data.alarms.forEach(a => {
      if (a.order_id === bookingId || (a as any).booking_id === bookingId) {
        a.status = "resolved";
        a.resolved_at = new Date().toISOString();
      }
    });
    this.save();
  }
`;

const needle = 'return { success: true, summary: "Stay shortened to " + newCheckOutDate };\n  }';
if (clientCode.includes(needle)) {
  clientCode = clientCode.replace(needle, needle + '\n' + methodsToInsert);
} else {
  console.log('Needle for methods insertion not found, trying fallback');
  const fallback = 'this.evaluateDateAlerts();\n\n    return { success: true, summary: "Stay shortened to " + newCheckOutDate };';
  if (clientCode.includes(fallback)) {
    clientCode = clientCode.replace(fallback, fallback + '\n' + methodsToInsert);
  }
}

// Fix nullish types around lines 1692, 1711, 1915, 2414, 2758, 2815
clientCode = clientCode.replace(/notes:\s*o\.notes,/g, 'notes: o.notes || undefined,');
clientCode = clientCode.replace(/subtotal_paise:\s*subtotal,/g, 'subtotal_paise: subtotal || 0,');
clientCode = clientCode.replace(/tax_paise:\s*taxTotal,/g, 'tax_paise: taxTotal || 0,');
clientCode = clientCode.replace(/subtotal_paise:\s*Math\.round\(/g, 'subtotal_paise: Math.round(');
clientCode = clientCode.replace(/inv\.total_receipt_paise\s*\?\?\s*inv\.total_paise/g, '((inv as any).total_receipt_paise ?? inv.total_paise ?? 0)');

fs.writeFileSync('apps/api/src/db/client.ts', clientCode, 'utf8');
console.log('Fixed client.ts and alarms.router.ts successfully');
