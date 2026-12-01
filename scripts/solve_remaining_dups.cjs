const ts = require('typescript');
const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Remove duplicate getSettingValue
const dupSettingValue = `  // ==========================================
  // HELPERS (c610_0)
  // ==========================================
  getSettingValue<T>(key: string, fallback: T): T {
    const rec = this.getSetting(key);
    if (!rec) return fallback;
    try {
      return JSON.parse(rec.value) as T;
    } catch {
      return (rec.value as unknown) as T;
    }
  }`;
content = content.replace(dupSettingValue, '');

// 2. Remove duplicate getRoomTypes at 4107
content = content.replace('  // Rooms\n  getRoomTypes(): RoomTypeRecord[] { return [...this.data.roomTypes]; }\n', '');

// 3. Remove lines 1900-1975 menu stubs
const menuStubsRegex = /  \/\/ --- Menu Methods ---[\s\S]*?insertMenuNotice\(notice: any\): void \{[\s\S]*?this\.save\(\);\s*\}\n/;
if (menuStubsRegex.test(content)) {
  content = content.replace(menuStubsRegex, '');
  console.log('Removed menu stubs');
}

// 4. In DatabaseState, ensure menuVariants, etc. are properly declared and this.data has them
const missingInState = `  menuVariants: any[];
  menuItemOptions: any[];
  menuModifiers: any[];
  menuPriceHistory: any[];
  scheduledPriceChanges: any[];
  menuNotices: any[];
`;
if (!content.includes('menuVariants: any[];')) {
  content = content.replace('export interface DatabaseState {', 'export interface DatabaseState {\n' + missingInState);
}

// Ensure this.data has all array initializers
const arrayProps = [
  'menuVariants', 'menuItemOptions', 'menuModifiers', 'menuPriceHistory', 'scheduledPriceChanges', 'menuNotices',
  'kots', 'orderStatusHistory', 'guestPortalSessions', 'verificationAttempts', 'roomUnverifiedLocks'
];
for (const p of arrayProps) {
  if (!content.includes(`    ${p}: [],`)) {
    content = content.replace('roles: [],', `${p}: [],\n    roles: [],`);
  }
}

// 5. Remove old createOrder, approveOrder, declineOrder
const oldCreateOrderRegex = /  createOrder\(\s*payload: CreateOrderPayload,\s*staffUserId\?: string,\s*source: "waiter" \| "reception" \| "guest_portal" = "waiter"\s*\): \{ order: OrderRecord; items: OrderItemRecord\[\] \} \{[\s\S]*?\n  \}/;
if (oldCreateOrderRegex.test(content)) {
  content = content.replace(oldCreateOrderRegex, '');
  console.log('Removed old createOrder');
}

const oldApproveOrderRegex = /  approveOrder\(orderId: string, managerId: string\): \{ success: boolean; order\?: OrderRecord; error\?: string \} \{[\s\S]*?\n  \}/;
if (oldApproveOrderRegex.test(content)) {
  content = content.replace(oldApproveOrderRegex, '');
  console.log('Removed old approveOrder');
}

const oldDeclineOrderRegex = /  declineOrder\(orderId: string, managerId: string, reason\?: string\): \{ success: boolean; order\?: OrderRecord; error\?: string \} \{[\s\S]*?\n  \}/;
if (oldDeclineOrderRegex.test(content)) {
  content = content.replace(oldDeclineOrderRegex, '');
  console.log('Removed old declineOrder');
}

fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Saved solve_remaining_dups.cjs');
