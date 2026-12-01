const fs = require('fs');

let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Replace duplicate insertRoomItemCatalogue at line 5464 with persist and updateRoomItemCatalogue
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

// 2. Add pauseRoomUnverified if missing
if (!clientCode.includes('pauseRoomUnverified(')) {
  const pauseMethod = `
  pauseRoomUnverified(roomNumber: string, reason?: string): any {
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
`;
  const lastDb = clientCode.lastIndexOf('export const db = new MemoryDbClient(');
  const lastBrace = clientCode.lastIndexOf('}', lastDb);
  clientCode = clientCode.slice(0, lastBrace) + '\n' + pauseMethod + '\n' + clientCode.slice(lastBrace);
  console.log('Added pauseRoomUnverified');
}

// 3. Update resolveAlarmsForOnlineBooking signature
clientCode = clientCode.replace(
  'resolveAlarmsForOnlineBooking(bookingId: string): void {',
  'resolveAlarmsForOnlineBooking(bookingId: string, resolvedBy: string = "usr_system"): void {'
);
clientCode = clientCode.replace(
  'resolveAlarmsForOnlineBooking(bookingRef: string): void {',
  'resolveAlarmsForOnlineBooking(bookingRef: string, resolvedBy: string = "usr_system"): void {'
);

// 4. Update markOrderDeliveredAndPostFolio signature
clientCode = clientCode.replace(
  'markOrderDeliveredAndPostFolio(orderId: string, deliveredBy: string): { order: OrderRecord; folioChargeId?: string } | null {',
  'markOrderDeliveredAndPostFolio(orderId: string, deliveredBy?: string, staffName?: string, staffRole?: string): { success: boolean; order?: OrderRecord; folioChargeId?: string; error?: string } {'
);

clientCode = clientCode.replace(
  'return { order };',
  'return { success: true, order };'
);

// 5. In completeCheckin options, ensure reservationId is allowed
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

// 6. In getAvailabilityCalendarData: return clean monthSummaryMap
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

// 7. Fix nullish types in seed.ts for StayRecord
let seedCode = fs.readFileSync('apps/api/src/db/seed.ts', 'utf8');
seedCode = seedCode.replace(/rent_per_night_paise: 250000,\s*discount_value: 0,/g, 'rent_per_night_paise: 250000,\n        rate_paise: 250000,\n        updated_at: now,\n        discount_value: 0,');
fs.writeFileSync('apps/api/src/db/seed.ts', seedCode, 'utf8');

// 8. Fix guest.router.ts
let guestRouter = fs.readFileSync('apps/api/src/modules/guest/guest.router.ts', 'utf8');
guestRouter = guestRouter.replace(/db\.getStayGuestsOrdered\(stay\.id\)/g, '(db.getStayGuestsOrdered(stay.id) as any)');
guestRouter = guestRouter.replace(/db\.getLastRoomUnlockTime\(roomNumber\)/g, '(Number(db.getLastRoomUnlockTime(roomNumber)) || 0)');
guestRouter = guestRouter.replace(/const lastUnlockMs = db\.getLastRoomUnlockTime/g, 'const lastUnlockMs = Number(db.getLastRoomUnlockTime');
fs.writeFileSync('apps/api/src/modules/guest/guest.router.ts', guestRouter, 'utf8');

fs.writeFileSync('apps/api/src/db/client.ts', clientCode, 'utf8');
console.log('Successfully applied final fixes');
