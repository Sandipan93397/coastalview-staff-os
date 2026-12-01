const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const target = `    restaurantTables: [],
    

  public filePath: string | null = null;`;

const replacement = `    restaurantTables: [],
    housekeepingTasks: [],
    staffShifts: [],
    settingHistory: [],
    taxCategories: [],
    accommodationSlabs: [],
    servicesCatalogue: [],
    roomItemCatalogue: [],
    roomBlocks: [],
    calendarAlerts: [],
    emailLogs: [],
    kots: [],
    orderStatusHistory: [],
    guestPortalSessions: [],
    verificationAttempts: [],
    roomUnverifiedLocks: []
  };

  public filePath: string | null = null;`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Fixed client.ts initial data closing brace');
} else {
  console.log('Target not found');
}
