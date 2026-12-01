const fs = require('fs');

let clientCode = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Remove duplicate local EmailLogRecord
const localEmailLogTarget = /export interface EmailLogRecord\s*\{[\s\S]*?\n\}/;
if (localEmailLogTarget.test(clientCode)) {
  clientCode = clientCode.replace(localEmailLogTarget, '');
  console.log('Removed duplicate local EmailLogRecord');
}

// 2. Add missing shared types to the @coastal-view/shared import
const sharedImportMatch = clientCode.match(/import\s*\{[\s\S]*?\}\s*from\s*["']@coastal-view\/shared["'];/);
if (sharedImportMatch) {
  const currentImport = sharedImportMatch[0];
  const typesToAdd = [
    'CalendarAlertDTO',
    'CalendarAlertType',
    'CalendarAlertSeverity',
    'CalendarAlertStatus',
    'RoomBlockDTO',
    'RoomBlockReason',
    'CreateRoomBlockPayload',
    'CalendarDataResponseDTO',
    'TapeChartRoomDTO',
    'TapeChartBookingBarDTO',
    'AlarmCategory'
  ];
  const missingTypes = typesToAdd.filter(t => !currentImport.includes(t));
  if (missingTypes.length > 0) {
    const updatedImport = currentImport.replace(
      'from "@coastal-view/shared";',
      `  ${missingTypes.join(',\n  ')}\n} from "@coastal-view/shared";`
    );
    clientCode = clientCode.replace(currentImport, updatedImport);
    console.log('Added missing shared types:', missingTypes);
  }
}

// 3. Append portal & unverified methods from c610_90_2.txt
const c610_2 = fs.readFileSync('scripts/c610_90_2.txt', 'utf8');
const portalSessionIdx = c610_2.indexOf('  createGuestPortalSession(');
if (portalSessionIdx !== -1) {
  const portalBlock = c610_2.slice(portalSessionIdx);

  const lastDb = clientCode.lastIndexOf('export const db = new MemoryDbClient(');
  const lastClosingBrace = clientCode.lastIndexOf('}', lastDb);

  clientCode = clientCode.slice(0, lastClosingBrace) + '\n\n' + portalBlock + '\n' + clientCode.slice(lastClosingBrace);
  console.log('Appended portal & unverified methods from c610_90_2.txt');
}

// 4. In DatabaseState, ensure guestPortalSessions is present if referenced
if (!clientCode.includes('guestPortalSessions: GuestPortalSessionRecord[];')) {
  clientCode = clientCode.replace(
    'guestPortalTokens: GuestPortalTokenRecord[];',
    'guestPortalTokens: GuestPortalTokenRecord[];\n  guestPortalSessions: GuestPortalSessionRecord[];\n  unverifiedPausedRooms?: any[];\n  verificationAttempts?: any[];'
  );
  clientCode = clientCode.replace(
    'guestPortalTokens: [],',
    'guestPortalTokens: [],\n    guestPortalSessions: [],'
  );
}

fs.writeFileSync('apps/api/src/db/client.ts', clientCode, 'utf8');
console.log('Successfully applied c610 portal updates to client.ts');
