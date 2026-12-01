const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// Methods to add from merged_hk_and_restaurant.ts
const hkContent = fs.readFileSync('scripts/merged_hk_and_restaurant.ts', 'utf8');
const hkStartIdx = hkContent.indexOf('// --- Housekeeping Operations ---');
const hkMethods = hkContent.slice(hkStartIdx);

// Methods to add from c610_90_2.txt
const c610_2 = fs.readFileSync('scripts/c610_90_2.txt', 'utf8');

// Methods from 5521_254_0.txt
const s5521 = `
  insertEmailLog(log: any): any {
    if (!this.data.emailLogs) this.data.emailLogs = [];
    this.data.emailLogs.push(log);
    this.save();
    return log;
  }

  updateEmailLog(id: string, updates: any): void {
    if (!this.data.emailLogs) this.data.emailLogs = [];
    const idx = this.data.emailLogs.findIndex(l => l.id === id);
    if (idx !== -1) {
      this.data.emailLogs[idx] = {
        ...this.data.emailLogs[idx],
        ...updates
      };
      this.save();
    }
  }

  getEmailLogsForRelatedId(relatedId: string): any[] {
    if (!this.data.emailLogs) return [];
    return this.data.emailLogs.filter(l => l.related_id === relatedId);
  }

  getEmailLogById(id: string): any | undefined {
    if (!this.data.emailLogs) return undefined;
    return this.data.emailLogs.find(l => l.id === id);
  }

  getAllEmailLogs(): any[] {
    return this.data.emailLogs || [];
  }
`;

// getStayGuestsOrdered
const stayGuestsOrdered = `
  getStayGuestsOrdered(stayId: string): any[] {
    const occupants = (this.data.stayOccupants || []).filter(o => o.stay_id === stayId);
    return occupants.map(o => {
      const g = (this.data.guests || []).find(g => g.id === o.guest_id);
      return { ...o, guest: g };
    });
  }
`;

// We combine them into a single block
const combinedNewMethods = `
  // ==========================================
  // STAY GUESTS ORDERED
  // ==========================================
${stayGuestsOrdered}

  // ==========================================
  // HOUSEKEEPING, RESTAURANT & SHIFTS
  // ==========================================
${hkMethods}

  // ==========================================
  // GUEST PORTAL & UNVERIFIED REQUESTS
  // ==========================================
${c610_2}

  // ==========================================
  // EMAIL LOGS
  // ==========================================
${s5521}
`;

// Remove export const db if present, to insert methods before closing brace of MemoryDbClient
const dbExportStr = 'export const db = new MemoryDbClient';
let hadExport = false;
if (client.includes(dbExportStr)) {
  hadExport = true;
  const exportIdx = client.lastIndexOf(dbExportStr);
  client = client.slice(0, exportIdx);
}

// Find the last closing brace of the class
const lastBraceIdx = client.lastIndexOf('}');
if (lastBraceIdx !== -1) {
  client = client.slice(0, lastBraceIdx) + '\n' + combinedNewMethods + '\n}\n\nexport const db = new MemoryDbClient(config.NODE_ENV === "test" ? ":memory:" : "./coastal_view.json");\n';
}

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');
console.log('Appended all missing methods to client.ts');
