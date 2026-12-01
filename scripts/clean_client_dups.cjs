const fs = require('fs');
let code = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Remove duplicate imports at top
const dupImports = 'import crypto from "crypto";\nimport fs from "fs";\nimport path from "path";\n';
if (code.startsWith(dupImports)) {
  code = code.slice(dupImports.length);
}

// 2. Remove injected lines in StayRecord
code = code.replace('export interface StayRecord {\n  discount_value?: number;\n', 'export interface StayRecord {\n');

// 3. Remove injected lines in OrderItemRecord
code = code.replace('export interface OrderItemRecord {\n  tax_percent?: number;\n  is_cancelled?: boolean;\n  cancelled_reason?: string | null;\n  notes?: string | null;\n  modifiers?: any[];\n', 'export interface OrderItemRecord {\n');

// 4. Remove injected lines in OrderRecord
code = code.replace('export interface OrderRecord {\n  room_id?: string | null;\n  table_id?: string | null;\n  placed_by_name?: string | null;\n  ready_at?: string | null;\n  delivered_at?: string | null;\n  created_by?: string | null;\n', 'export interface OrderRecord {\n');

// 5. Remove injected lines in GuestPortalTokenRecord
code = code.replace('export interface GuestPortalTokenRecord {\n  token_hash?: string;\n  status?: string;\n  revoked_at?: string | null;\n  verification_status?: string;\n  room_number_entered?: string;\n', 'export interface GuestPortalTokenRecord {\n');

// 6. Remove injected lines in AlarmRecord
code = code.replace('export interface AlarmRecord {\n  alarm_type?: string;\n  table_number?: string;\n  target_type?: string;\n  placed_by?: string;\n  order_id?: string;\n  kot_id?: string;\n  items_summary?: string;\n', 'export interface AlarmRecord {\n');

// 7. Remove injected lines in EmailLogRecord
code = code.replace('export interface EmailLogRecord {\n  attempts?: number;\n  sent_at?: string | null;\n  error_summary?: string | null;\n', 'export interface EmailLogRecord {\n');

// 8. Add export const db = new MemoryDbClient(); at bottom if not present
if (!code.includes('export const db = new MemoryDbClient();')) {
  code += '\nexport const db = new MemoryDbClient();\n';
}

fs.writeFileSync('apps/api/src/db/client.ts', code, 'utf8');
console.log('Cleaned up duplicate interfaces and added export const db');
