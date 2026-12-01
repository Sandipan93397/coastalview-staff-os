const fs = require('fs');
const { execSync } = require('child_process');

// 1. Reset client.ts cleanly
execSync('git checkout 2880620 -- apps/api/src/db/client.ts', { stdio: 'inherit' });
execSync('git apply scripts/client_git_diff.txt', { stdio: 'inherit' });
console.log('Reset client.ts to clean client_git_diff.txt');

let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 2. Replace duplicate insertRoomItemCatalogue with persist and updateRoomItemCatalogue
const targetDupInsert = `  insertRoomItemCatalogue(item: any): any {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    this.data.roomItemCatalogue.push(item);
    this.persist();
    return item;
  }`;

const replacementMethods = `  persist(): void {
    this.save();
  }

  updateRoomItemCatalogue(id: string, updates: any): any {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    const item = this.data.roomItemCatalogue.find(i => i.id === id);
    if (!item) return null;
    Object.assign(item, updates);
    this.save();
    return item;
  }`;

if (clientCode.includes(targetDupInsert)) {
  clientCode = clientCode.replace(targetDupInsert, replacementMethods);
  console.log('Replaced duplicate insertRoomItemCatalogue with persist and updateRoomItemCatalogue');
}

// 3. Add pauseRoomUnverified INSIDE the class right before getAllEmailLogs
if (!clientCode.includes('pauseRoomUnverified(')) {
  const pauseMethod = `  pauseRoomUnverified(roomNumber: string, reason?: string): any {
    if (!this.data.roomUnverifiedLocks) this.data.roomUnverifiedLocks = [];
    const existing = this.isRoomUnverifiedPaused(roomNumber);
    if (existing) return existing;
    const rec = {
      room_number: roomNumber.trim().toUpperCase(),
      paused_at: new Date().toISOString(),
      reason: reason || "Unverified lock",
      unlocked_by: null,
      unlocked_at: null
    };
    this.data.roomUnverifiedLocks.push(rec as any);
    this.save();
    return rec;
  }

  getAllEmailLogs(): any[] {`;

  clientCode = clientCode.replace('  getAllEmailLogs(): any[] {', pauseMethod);
  console.log('Added pauseRoomUnverified inside MemoryDbClient class');
}

// 4. Update resolveAlarmsForOnlineBooking signature to accept optional resolvedBy
clientCode = clientCode.replace(
  'resolveAlarmsForOnlineBooking(bookingId: string): void {',
  'resolveAlarmsForOnlineBooking(bookingId: string, resolvedBy: string = "usr_system"): void {'
);
clientCode = clientCode.replace(
  'resolveAlarmsForOnlineBooking(bookingRef: string): void {',
  'resolveAlarmsForOnlineBooking(bookingRef: string, resolvedBy: string = "usr_system"): void {'
);

// 5. Update markOrderDeliveredAndPostFolio signature
clientCode = clientCode.replace(
  'markOrderDeliveredAndPostFolio(orderId: string, deliveredBy: string): { order: OrderRecord; folioChargeId?: string } | null {',
  'markOrderDeliveredAndPostFolio(orderId: string, deliveredBy?: string, staffName?: string, staffRole?: string): { success: boolean; order?: OrderRecord; folioChargeId?: string; error?: string } {'
);

clientCode = clientCode.replace(
  'return { order };',
  'return { success: true, order };'
);

// 6. In completeCheckin options, ensure reservationId is allowed
clientCode = clientCode.replace(
  `    options?: {
      saveMode?: "save_later" | "bill_now";
      minorOverrideReason?: string;
      minorGuardianContact?: string;
    }`,
  `    options?: {
      saveMode?: "save_later" | "bill_now";
      reservationId?: string;
      minorOverrideReason?: string;
      minorGuardianContact?: string;
      [key: string]: any;
    }`
);

// 7. In getAvailabilityCalendarData: return clean monthSummaryMap
const oldReturn = `    const openAlerts = this.getCalendarAlerts("open");

    return {
      startDate,
      endDate,
      totalRooms: rooms.length,
      rooms: tapeChartRooms,
      monthSummaries,
      alerts: openAlerts
    };`;

const newReturn = `    const openAlerts = this.getCalendarAlerts("open");
    const monthSummaryMap: Record<string, any> = {};
    for (const ms of monthSummaries) monthSummaryMap[ms.date] = ms;

    return {
      success: true,
      startDate,
      endDate,
      dates: Array.from(dates),
      totalRooms: rooms.length,
      rooms: tapeChartRooms,
      monthSummary: monthSummaryMap,
      monthSummaries,
      alerts: openAlerts,
      holdPendingEnabled: Boolean(this.getSettingValue("hold_pending_requests", false)),
      holdPendingHours: Number(this.getSettingValue("hold_pending_hours", 2))
    } as any;`;

if (clientCode.includes(oldReturn)) {
  clientCode = clientCode.replace(oldReturn, newReturn);
  console.log('Updated getAvailabilityCalendarData return');
}

fs.writeFileSync('apps/api/src/db/client.ts', clientCode, 'utf8');

// 8. Fix seed.ts
let seedCode = fs.readFileSync('apps/api/src/db/seed.ts', 'utf8');
seedCode = seedCode.replace(/rent_per_night_paise: 250000,\s*discount_value: 0,/g, 'rent_per_night_paise: 250000,\n        rate_paise: 250000,\n        updated_at: now,\n        discount_value: 0,');
fs.writeFileSync('apps/api/src/db/seed.ts', seedCode, 'utf8');

// 9. Fix guest.router.ts
let guestRouter = fs.readFileSync('apps/api/src/modules/guest/guest.router.ts', 'utf8');
guestRouter = guestRouter.replace(/db\.getStayGuestsOrdered\(stay\.id\)/g, '(db.getStayGuestsOrdered(stay.id) as any)');
guestRouter = guestRouter.replace(/const lastUnlockMs = Number\(db\.getLastRoomUnlockTime\(normalizedRoom\);/g, 'const lastUnlockMs = Number(db.getLastRoomUnlockTime(normalizedRoom)) || 0;');
guestRouter = guestRouter.replace(/const lastUnlockMs = db\.getLastRoomUnlockTime\(normalizedRoom\);/g, 'const lastUnlockMs = Number(db.getLastRoomUnlockTime(normalizedRoom)) || 0;');
fs.writeFileSync('apps/api/src/modules/guest/guest.router.ts', guestRouter, 'utf8');

console.log('Successfully completed clean build setup!');
