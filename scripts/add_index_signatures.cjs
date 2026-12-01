const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

const interfaces = [
  'InvoiceRecord',
  'UserRecord',
  'UserSessionRecord',
  'GuestRecord',
  'ReservationRecord',
  'ReservationRoomRecord',
  'GroupBookingRecord',
  'StayRecord',
  'StayOccupantRecord',
  'OrderItemRecord',
  'OrderRecord',
  'GuestPortalTokenRecord',
  'AlarmRecord',
  'OnlineBookingRequestRecord',
  'BookingStatusHistoryRecord',
  'BookingGuestRecord',
  'RoomBlockRecord',
  'CalendarAlertRecord',
  'EmailLogRecord',
  'RestaurantTableRecord',
  'KotRecord',
  'HousekeepingTaskRecord',
  'StaffShiftRecord'
];

for (const name of interfaces) {
  const target = `export interface ${name} {`;
  if (client.includes(target)) {
    // Only add if not already having [key: string]: any
    const blockStart = client.indexOf(target);
    const blockEnd = client.indexOf('}', blockStart);
    const blockContent = client.slice(blockStart, blockEnd);
    if (!blockContent.includes('[key: string]: any')) {
      client = client.replace(target, `${target}\n  [key: string]: any;`);
      console.log('Added index signature to:', name);
    }
  }
}

// Also ensure DatabaseState has all collections
const missingStateProps = [
  'restaurantTables: RestaurantTableRecord[];',
  'kots: KotRecord[];',
  'housekeepingTasks: HousekeepingTaskRecord[];',
  'staffShifts: StaffShiftRecord[];',
  'settingHistory: SettingHistoryRecord[];',
  'taxCategories: GstTaxCategory[];',
  'accommodationSlabs: AccommodationSlabRule[];',
  'servicesCatalogue: ServiceExtraItemRecord[];',
  'roomBlocks: RoomBlockRecord[];',
  'calendarAlerts: CalendarAlertRecord[];',
  'emailLogs: EmailLogRecord[];',
  'orderStatusHistory: OrderStatusHistoryRecord[];',
  'roomItemCatalogue: RoomItemCatalogueRecord[];'
];

let dbStateBlock = client.slice(client.indexOf('export interface DatabaseState {'), client.indexOf('export class MemoryDbClient'));
for (const prop of missingStateProps) {
  const propName = prop.split(':')[0].trim();
  if (!dbStateBlock.includes(propName + ':')) {
    client = client.replace('export interface DatabaseState {', `export interface DatabaseState {\n  ${prop}`);
    console.log('Added to DatabaseState:', propName);
  }
}

// In this.data initialization
for (const prop of missingStateProps) {
  const propName = prop.split(':')[0].trim();
  if (!client.includes(`${propName}: [],`)) {
    client = client.replace('bookingMessages: []\n  };', `bookingMessages: [],\n    ${propName}: []\n  };`);
    client = client.replace('bookingMessages: []\r\n  };', `bookingMessages: [],\r\n    ${propName}: []\r\n  };`);
    console.log('Added to this.data:', propName);
  }
}

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');
console.log('Finished updating interfaces');
