const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

// 1. Fix initial this.data
const brokenInitialData = /preArrivalLinks: \[\],\s*bookingMessages: \[\],\s*restaurantTables: \[\],\s*public filePath:/;

const fixedInitialData = `preArrivalLinks: [],
    bookingMessages: [],
    restaurantTables: [],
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

  public filePath:`;

content = content.replace(brokenInitialData, fixedInitialData);

// 2. Fix reset()
const brokenReset = /emailLogs: \[\]\s*\n\s*\};/;
const fixedReset = `emailLogs: [],
      kots: [],
      orderStatusHistory: [],
      guestPortalSessions: [],
      verificationAttempts: [],
      roomUnverifiedLocks: []
    };`;

content = content.replace(brokenReset, fixedReset);

fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Successfully fixed initial this.data and reset() in client.ts');
