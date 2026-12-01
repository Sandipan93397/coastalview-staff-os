const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const target = `      emailLogs: [],
      
    this.orderSequence = 0;`;

const replacement = `      emailLogs: [],
      kots: [],
      orderStatusHistory: [],
      guestPortalSessions: [],
      verificationAttempts: [],
      roomUnverifiedLocks: []
    };
    this.orderSequence = 0;`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Fixed reset() in client.ts');
} else {
  console.log('Target not found in client.ts');
}
