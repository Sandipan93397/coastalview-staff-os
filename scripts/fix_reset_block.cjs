const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const brokenReset = `      emailLogs: [],
      
    this.orderSequence = 0;`;

const fixedReset = `      emailLogs: [],
      kots: [],
      orderStatusHistory: [],
      guestPortalSessions: [],
      verificationAttempts: [],
      roomUnverifiedLocks: []
    };
    this.orderSequence = 0;`;

if (content.includes(brokenReset)) {
  content = content.replace(brokenReset, fixedReset);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Fixed reset() syntax');
} else {
  console.log('brokenReset not found');
}
