const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

// 1. Fix createAlarm
const targetAlarm = `    const alarm: AlarmRecord = {
      id,
      title: payload.title,
      description: payload.description,
      category: payload.category,
      urgency: payload.urgency || "medium",
      target_roles: targetRoles,
      room_number: payload.roomNumber || null,
      status: "active",`;

const replacementAlarm = `    const alarm: AlarmRecord = {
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
      status: "active",`;

if (content.includes(targetAlarm)) {
  content = content.replace(targetAlarm, replacementAlarm);
  console.log('1. Successfully updated createAlarm in client.ts');
} else {
  console.log('1. targetAlarm not found');
}

// 2. Fix NAME MISMATCH error message
const targetError = `error: "A phone confirmation is required before this order can be placed on the room bill. Please call the room and record 'Confirmed by phone'."`;
const replacementError = `error: "NAME MISMATCH: A phone confirmation is required before this order can be placed on the room bill. Please call the room and record 'Confirmed by phone'."`;

if (content.includes(targetError)) {
  content = content.replace(targetError, replacementError);
  console.log('2. Successfully updated NAME MISMATCH error message in client.ts');
} else {
  console.log('2. targetError not found');
}

fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Done!');
