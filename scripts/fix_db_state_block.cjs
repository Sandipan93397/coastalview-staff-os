const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const brokenBlock = `    restaurantTables: [],
    

  public filePath: string | null = null;`;

const fixedBlock = `    restaurantTables: [],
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

if (content.includes(brokenBlock)) {
  content = content.replace(brokenBlock, fixedBlock);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Fixed client.ts DatabaseState initial data block successfully');
} else {
  console.log('brokenBlock not found');
}
