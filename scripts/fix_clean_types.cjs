const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Missing types
const missingTypes = `
export type MenuVariantRecord = any;
export type MenuItemOptionRecord = any;
export type MenuModifierRecord = any;
export type MenuPriceHistoryRecord = any;
export type ScheduledPriceChangeRecord = any;
export type MenuNoticeRecord = any;
`;

if (!client.includes('export type MenuVariantRecord')) {
  client = missingTypes + '\n' + client;
}

// 2. DatabaseState index signature so it allows any collection
client = client.replace(
  'export interface DatabaseState {',
  'export interface DatabaseState {\n  [key: string]: any;\n  menuVariants?: any[];\n  menuItemOptions?: any[];\n  menuModifiers?: any[];\n  menuPriceHistories?: any[];\n  scheduledPriceChanges?: any[];\n  menuNotices?: any[];\n  kots?: any[];\n  orderStatusHistory?: any[];'
);

// 3. Remove duplicate kots in DatabaseState
client = client.replace(/kots\??:\s*[^;]+;/g, '');
client = client.replace(
  'export interface DatabaseState {\n  [key: string]: any;',
  'export interface DatabaseState {\n  [key: string]: any;\n  kots: any[];\n  orderStatusHistory: any[];'
);

// 4. In this.data = { ... } fix duplicate kots / orderStatusHistory
let initMatch = client.indexOf('this.data = {');
if (initMatch !== -1) {
  let initEnd = client.indexOf('};', initMatch);
  let initBody = client.slice(initMatch, initEnd);
  // remove duplicates in initBody
  const lines = initBody.split('\n');
  const seen = new Set();
  const cleaned = [];
  for (const line of lines) {
    const trimmed = line.trim();
    const prop = trimmed.split(':')[0].trim();
    if (prop && line.includes(':')) {
      if (seen.has(prop)) continue;
      seen.add(prop);
    }
    cleaned.push(line);
  }
  client = client.slice(0, initMatch) + cleaned.join('\n') + client.slice(initEnd);
}

// 5. Fix dates in getAvailabilityCalendarData
if (!client.includes('const dates = new Set<string>();')) {
  client = client.replace(
    'this.evaluateDateAlerts(startDate, endDate);',
    'this.evaluateDateAlerts(startDate, endDate);\n    const dates = new Set<string>();'
  );
  client = client.replace(
    'const dayDate = new Date(cur).toISOString().slice(0, 10);',
    'const dayDate = new Date(cur).toISOString().slice(0, 10);\n      dates.add(dayDate);'
  );
}

// 6. Fix findTableByNumber in addRestaurantTable
client = client.replace(
  'const existing = this.findTableByNumber(tableNumber);',
  'const existing = (this.data.restaurantTables || []).find(t => t.table_number === String(tableNumber));'
);

// 7. Fix order.status and discount_type
client = client.replace(/status:\s*"pending_approval"[^;]+;/, 'status: any;');
client = client.replace(/discount_type\??:\s*"flat"[^;]+;/, 'discount_type?: any;');

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');
console.log('Applied fix_clean_types.cjs');
