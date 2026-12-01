const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// The block to remove: from 'touchGuestPortalSession(tokenHash: string): void {' up to 'markOrderDeliveredAndPostFolio' closing '}'
const blockRegex = /\n\s*touchGuestPortalSession\(tokenHash:\s*string\):[\s\S]*?markOrderDeliveredAndPostFolio\([\s\S]*?return\s*\{\s*success:\s*true,\s*order\s*\};\s*\}\s*\n/m;

if (blockRegex.test(client)) {
  client = client.replace(blockRegex, '\n');
  console.log('Successfully removed duplicate stubs!');
} else {
  console.log('blockRegex did not match directly, checking lines...');
}

// Also fix getAvailabilityCalendarData: declare dates set
if (!client.includes('const dates = new Set<string>();')) {
  client = client.replace(
    'getAvailabilityCalendarData(\n    startDate: string,\n    endDate: string,',
    'getAvailabilityCalendarData(\n    startDate: string,\n    endDate: string,'
  );
  client = client.replace(
    'this.evaluateDateAlerts(startDate, endDate);',
    'this.evaluateDateAlerts(startDate, endDate);\n    const dates = new Set<string>();'
  );
  client = client.replace(
    'const dayDate = new Date(cur).toISOString().slice(0, 10);',
    'const dayDate = new Date(cur).toISOString().slice(0, 10);\n      dates.add(dayDate);'
  );
  console.log('Added dates Set to getAvailabilityCalendarData');
}

// Also ensure persist() method exists on MemoryDbClient
if (!client.includes('persist(): void {')) {
  client = client.replace(
    'export class MemoryDbClient {',
    'export class MemoryDbClient {\n  persist(): void { this.save(); }'
  );
  console.log('Added persist() method to MemoryDbClient');
}

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');
