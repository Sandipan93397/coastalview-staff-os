const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Remove duplicate imports at top
const dupImports = 'import crypto from "crypto";\nimport fs from "fs";\nimport path from "path";\n';
if (client.startsWith(dupImports)) {
  client = client.slice(dupImports.length);
}

// 2. Replace StayRecord
const stayRegex = /export interface StayRecord \{[\s\S]*?export interface StayOccupantRecord/m;
const cleanStay = `export interface StayRecord {
  id: string;
  room_id: string;
  room_number: string;
  rate_paise: number;
  rent_per_night_paise?: number;
  discount_type?: "none" | "flat" | "percent" | "manager_courtesy" | null;
  discount_value?: number;
  group_booking_id?: string | null;
  bed_charge_paise?: number;
  bed_charge_mode?: string;
  other_charge_paise?: number;
  other_charge_mode?: string;
  status: "active" | "checked_out";
  check_in_date: string;
  check_out_date: string;
  notes?: string | null;
  created_at: string;
  updated_at: string;
  [key: string]: any;
}

export interface StayOccupantRecord`;

client = client.replace(stayRegex, cleanStay);

// 3. Replace OrderItemRecord and OrderRecord
const orderRegex = /export interface OrderItemRecord \{[\s\S]*?\/\/ Stage 5 Models/m;
const cleanOrder = `export interface OrderItemRecord {
  id: string;
  order_id: string;
  menu_item_id: string;
  item_name: string;
  quantity: number;
  unit_price_paise: number;
  total_paise: number;
  tax_percent?: number;
  modifiers?: any[];
  notes?: string | null;
  is_cancelled?: boolean;
  cancelled_reason?: string | null;
  created_at?: string;
  [key: string]: any;
}

export interface OrderRecord {
  id: string;
  order_number: string;
  stay_id?: string | null;
  room_id?: string | null;
  room_number?: string | null;
  table_id?: string | null;
  table_number?: string | null;
  target_type: "room" | "takeaway" | "table";
  status: any;
  payment_status: "pending" | "paid" | "charged_to_room" | "waived" | "paid_cash" | "paid_upi";
  payment_mode?: string | null;
  special_instructions?: string | null;
  total_paise: number;
  subtotal_paise?: number;
  tax_paise?: number;
  source?: "waiter" | "reception" | "guest_portal" | string;
  guest_name?: string;
  placed_by?: string | null;
  placed_by_role?: string | null;
  placed_by_name?: string | null;
  ready_at?: string | null;
  delivered_at?: string | null;
  created_by?: string | null;
  call_confirmed_by?: string | null;
  call_confirmed_at?: string | null;
  destination_type?: string;
  verification_status?: string | null;
  is_unoccupied_room_request?: boolean;
  created_at: string;
  updated_at: string;
  [key: string]: any;
}

// Stage 5 Models`;

client = client.replace(orderRegex, cleanOrder);

// 4. Replace GuestPortalTokenRecord
const portalTokenRegex = /export interface GuestPortalTokenRecord \{[\s\S]*?export interface PortalServiceRequestRecord/m;
const cleanPortalToken = `export interface GuestPortalTokenRecord {
  id: string;
  stay_id: string;
  token: string;
  token_hash?: string;
  status?: string;
  verification_status?: string;
  room_number?: string;
  room_number_entered?: string;
  id_verified_at?: string;
  revoked_at?: string | null;
  expires_at: string;
  created_at: string;
  updated_at?: string;
  last_accessed_at?: string | null;
  [key: string]: any;
}

export interface PortalServiceRequestRecord`;

client = client.replace(portalTokenRegex, cleanPortalToken);

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');
console.log('Cleaned interfaces successfully');
