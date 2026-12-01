const fs = require('fs');

let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Clean UserSessionRecord
clientCode = clientCode.replace(
  `export interface UserSessionRecord {
  user_agent?: string | null;
  device_id?: string | null;
  is_revoked?: boolean;
  last_active_at?: string;`,
  `export interface UserSessionRecord {
  user_agent?: string | null;
  device_id?: string | null;`
);

// 2. Clean StayRecord
clientCode = clientCode.replace(
  `export interface StayRecord {
  discount_value?: number;
  group_booking_id?: string | null;
  rent_per_night_paise?: number;
  bed_charge_paise?: number;
  bed_charge_mode?: string;
  other_charge_paise?: number;
  other_charge_mode?: string;
  id: string;`,
  `export interface StayRecord {
  id: string;`
);

// 3. Clean OrderItemRecord
clientCode = clientCode.replace(
  `export interface OrderItemRecord {
  created_at?: string;
  tax_percent?: number;
  is_cancelled?: boolean;
  cancelled_reason?: string | null;
  notes?: string;
  modifiers?: any[];
  id: string;`,
  `export interface OrderItemRecord {
  id: string;`
);

// 4. Clean OrderRecord
clientCode = clientCode.replace(
  `export interface OrderRecord {
  room_id?: string | null;
  table_id?: string | null;
  placed_by_name?: string | null;
  ready_at?: string | null;
  delivered_at?: string | null;
  created_by?: string;
  id: string;`,
  `export interface OrderRecord {
  id: string;`
);

// 5. Ensure export const db = new MemoryDbClient(); at bottom
if (!clientCode.includes('export const db = new MemoryDbClient();')) {
  clientCode += '\nexport const db = new MemoryDbClient();\n';
}

fs.writeFileSync('apps/api/src/db/client.ts', clientCode, 'utf8');
console.log('Cleaned up duplicate properties in client.ts');
