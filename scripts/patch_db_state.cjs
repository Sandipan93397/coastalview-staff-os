const fs = require('fs');
let code = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

const target = '  bookingMessages: BookingMessageRecord[];';
const addition = `  bookingMessages: BookingMessageRecord[];
  restaurantTables: RestaurantTableRecord[];
  kots: KotRecord[];
  housekeepingTasks: HousekeepingTaskRecord[];
  staffShifts: StaffShiftRecord[];
  settingHistory: SettingHistoryRecord[];
  taxCategories: GstTaxCategory[];
  accommodationSlabs: AccommodationSlabRule[];
  servicesCatalogue: ServiceExtraItemRecord[];
  roomBlocks: RoomBlockRecord[];
  calendarAlerts: CalendarAlertRecord[];
  emailLogs: EmailLogRecord[];`;

code = code.replace(target, addition);

const dataTarget = '    bookingMessages: []';
const dataAddition = `    bookingMessages: [],
    restaurantTables: [],
    kots: [],
    housekeepingTasks: [],
    staffShifts: [],
    settingHistory: [],
    taxCategories: [],
    accommodationSlabs: [],
    servicesCatalogue: [],
    roomBlocks: [],
    calendarAlerts: [],
    emailLogs: []`;

code = code.replace(dataTarget, dataAddition);

fs.writeFileSync('apps/api/src/db/client.ts', code, 'utf8');
console.log('DatabaseState updated successfully!');
