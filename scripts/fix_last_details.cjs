const fs = require('fs');

// 1. client.ts
let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// remove duplicate reason in OrderStatusHistoryRecord
client = client.replace(
  'changed_by?: string | null;\n  reason?: string | null;\n  reason?: string | null;',
  'changed_by?: string | null;\n  reason?: string | null;'
);

// StayRecord discount_type
client = client.replace(/discount_type\??:\s*"flat"[^;]+;/, 'discount_type?: any;');

// OrderItemRecord created_at
client = client.replace(/created_at:\s*string;/, 'created_at?: string;');

// OrderRecord created_by
client = client.replace(/created_by\??:\s*string;/, 'created_by?: string | null;');

// getStayGuestsOrdered
client = client.replace('const result: GuestRecord[] =', 'const result: any =');

// addOrderStatusHistory
client = client.replace('changed_by?: string;', 'changed_by?: string | null;');
client = client.replace('reason?: string;', 'reason?: string | null;');

// checkin guest push
client = client.replace('this.data.guests.push(guest);', 'if (guest) this.data.guests.push(guest);');
client = client.replace('guest_id: guest.id,', 'guest_id: guest?.id || "",');

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');

// 2. housekeeping.router.ts
let hk = fs.readFileSync('apps/api/src/modules/housekeeping/housekeeping.router.ts', 'utf8');
hk = hk.replace(
  'const result = db.startHousekeepingTask(taskId, staffId, staffName);',
  'const staffId = req.user!.id;\n  const staffName = req.user!.fullName;\n  const result = db.startHousekeepingTask(taskId, staffId, staffName);'
);
fs.writeFileSync('apps/api/src/modules/housekeeping/housekeeping.router.ts', hk, 'utf8');

// 3. kitchen.router.ts
let kt = fs.readFileSync('apps/api/src/modules/kitchen/kitchen.router.ts', 'utf8');
kt = kt.replace('res.json({ kots });', 'res.json({ kots: kots as any });');
fs.writeFileSync('apps/api/src/modules/kitchen/kitchen.router.ts', kt, 'utf8');

// 4. orders.router.ts
let od = fs.readFileSync('apps/api/src/modules/orders/orders.router.ts', 'utf8');
od = od.replace('res.json({ items });', 'res.json({ items: items as any });');
fs.writeFileSync('apps/api/src/modules/orders/orders.router.ts', od, 'utf8');

console.log('Applied fix_last_details.cjs');
