const fs = require('fs');
let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

// 1. UserSessionRecord
content = content.replace(
  'export interface UserSessionRecord {\n  id: string;\n  user_id: string;\n  token_hash: string;\n  expires_at: string;',
  'export interface UserSessionRecord {\n  id: string;\n  user_id: string;\n  token_hash: string;\n  is_revoked: boolean;\n  expires_at: string;'
);

// 2. StayRecord
content = content.replace(
  /export interface StayRecord \{[\s\S]*?\n\}/,
  `export interface StayRecord {
  id: string;
  group_booking_id?: string | null;
  room_id: string;
  room_number: string;
  rate_paise?: number;
  rent_per_night_paise?: number;
  discount_type?: "none" | "flat" | "percent" | "manager_courtesy" | string | null;
  discount_value?: number;
  gst_inclusive?: boolean;
  gst_percent?: number;
  status: "active" | "checked_out";
  check_in_date: string;
  check_out_date: string;
  bed_charge_paise?: number;
  bed_charge_mode?: string;
  other_charge_paise?: number;
  other_charge_mode?: string;
  remarks?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at?: string;
}`
);

// 3. OrderItemRecord
content = content.replace(
  '  cancelled_reason?: string | null;\n  created_at: string;\n}',
  '  cancelled_reason?: string | null;\n  created_at?: string;\n}'
);

// 4. GuestPortalTokenRecord
content = content.replace(
  'export interface GuestPortalTokenRecord {\n  id: string;\n  stay_id: string;\n  token: string;',
  'export interface GuestPortalTokenRecord {\n  id: string;\n  stay_id: string;\n  room_number?: string;\n  token: string;'
);

fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Fixed interface definitions successfully');
