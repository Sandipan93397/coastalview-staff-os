const fs = require('fs');

// --- 1. Fix client.ts ---
let clientContent = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

// 1a. Fix createGuestPortalSession to always attach id, created_at, updated_at
const oldCreateSession = `  createGuestPortalSession(session: any): any {
    this.data.guestPortalTokens.push(session);
    this.save();
    return session;
  }`;

const newCreateSession = `  createGuestPortalSession(session: any): any {
    const fullSession = {
      id: "gps_" + crypto.randomUUID(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      ...session
    };
    if (!this.data.guestPortalTokens) this.data.guestPortalTokens = [];
    this.data.guestPortalTokens.push(fullSession);
    this.save();
    return fullSession;
  }`;

if (clientContent.includes(oldCreateSession)) {
  clientContent = clientContent.replace(oldCreateSession, newCreateSession);
  console.log('1a. Updated createGuestPortalSession in client.ts');
} else {
  console.log('1a. Warning: oldCreateSession not found verbatim');
}

// 1b. Fix createAlarm to keep order_id, alarm_type, items_summary, kot_id
const oldCreateAlarm = `    const alarm: AlarmRecord = {
      id,
      title: payload.title,
      description: payload.description,
      category: payload.category,
      urgency: payload.urgency || "medium",
      target_roles: targetRoles,
      room_number: payload.roomNumber || null,
      status: "active",
      claimed_by: null,
      claimed_by_name: null,
      claimed_at: null,
      resolved_by: null,
      resolved_at: null,
      escalation_level: 1,
      created_at: now,
      updated_at: now
    };`;

const newCreateAlarm = `    const alarm: AlarmRecord = {
      id,
      title: payload.title,
      description: payload.description,
      category: payload.category,
      urgency: payload.urgency || "medium",
      target_roles: targetRoles,
      room_number: payload.roomNumber || null,
      order_id: (payload as any).orderId || (payload as any).order_id || null,
      alarm_type: (payload as any).alarmType || (payload as any).alarm_type || null,
      items_summary: (payload as any).itemsSummary || (payload as any).items_summary || null,
      kot_id: (payload as any).kotId || (payload as any).kot_id || null,
      status: "active",
      claimed_by: null,
      claimed_by_name: null,
      claimed_at: null,
      resolved_by: null,
      resolved_at: null,
      escalation_level: 1,
      created_at: now,
      updated_at: now
    };`;

if (clientContent.includes(oldCreateAlarm)) {
  clientContent = clientContent.replace(oldCreateAlarm, newCreateAlarm);
  console.log('1b. Updated createAlarm in client.ts');
} else {
  console.log('1b. Warning: oldCreateAlarm not found verbatim');
}

// 1c. Fix error message in confirmGuestOrder to include "NAME MISMATCH"
const oldConfirmError = `error: "A phone confirmation is required before this order can be placed on the room bill. Please call the room and record 'Confirmed by phone'."`;
const newConfirmError = `error: "NAME MISMATCH: A phone confirmation is required before this order can be placed on the room bill. Please call the room and record 'Confirmed by phone'."`;

if (clientContent.includes(oldConfirmError)) {
  clientContent = clientContent.replace(oldConfirmError, newConfirmError);
  console.log('1c. Updated confirmGuestOrder error in client.ts');
}

fs.writeFileSync('apps/api/src/db/client.ts', clientContent, 'utf8');

// --- 2. Fix guest.router.ts pre-compute item lookup for room_items ---
let routerContent = fs.readFileSync('apps/api/src/modules/guest/guest.router.ts', 'utf8').replace(/\r\n/g, '\n');

const oldRouterLoop = `  // Pre-compute order value cap before inserting
  const maxOrderValuePaise = db.getSettingValue<number>("guest_portal_max_order_value_paise", 1500000);
  let estimatedSubtotal = 0;
  for (const it of items) {
    const menuItem = db.findMenuItemById(String(it.menuItemId || ""));
    if (!menuItem) {
      return res.status(400).json({ error: \`Menu item \${it.menuItemId} does not exist.\` });
    }
    if (menuItem.is_sold_out) {
      return res.status(400).json({ error: \`Item "\${menuItem.name}" is currently sold out.\` });
    }
    estimatedSubtotal += menuItem.price_paise * Math.floor(Number(it.quantity));
  }`;

const newRouterLoop = `  // Pre-compute order value cap before inserting
  const maxOrderValuePaise = db.getSettingValue<number>("guest_portal_max_order_value_paise", 1500000);
  let estimatedSubtotal = 0;
  if (orderType === "room_items") {
    const catalogue = db.getRoomItemCatalogue();
    for (const it of items) {
      const roomItem = catalogue.find(i => i.id === String(it.menuItemId || it.roomItemId || ""));
      if (!roomItem) {
        return res.status(400).json({ error: \`Room item \${it.menuItemId || it.roomItemId} does not exist.\` });
      }
      const price = roomItem.is_free ? 0 : (roomItem.price_paise || 0);
      estimatedSubtotal += price * Math.floor(Number(it.quantity) || 1);
    }
  } else {
    for (const it of items) {
      const menuItem = db.findMenuItemById(String(it.menuItemId || ""));
      if (!menuItem) {
        return res.status(400).json({ error: \`Menu item \${it.menuItemId} does not exist.\` });
      }
      if (menuItem.is_sold_out) {
        return res.status(400).json({ error: \`Item "\${menuItem.name}" is currently sold out.\` });
      }
      estimatedSubtotal += menuItem.price_paise * Math.floor(Number(it.quantity));
    }
  }`;

if (routerContent.includes(oldRouterLoop)) {
  routerContent = routerContent.replace(oldRouterLoop, newRouterLoop);
  fs.writeFileSync('apps/api/src/modules/guest/guest.router.ts', routerContent, 'utf8');
  console.log('2. Updated guest.router.ts order item pre-compute');
} else {
  console.log('2. Warning: oldRouterLoop not found verbatim');
}

console.log('All flow fixes applied!');
