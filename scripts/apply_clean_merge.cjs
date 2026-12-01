const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Read 7102_196_0.txt up to createOrder
const raw7102 = fs.readFileSync('scripts/7102_196_0.txt', 'utf8');
const createOrderIdx = raw7102.indexOf('  createOrder(');
let part7102 = raw7102.slice(0, createOrderIdx);

// 2. Read line 1123 (HK assign/inspect/summary)
const line1123 = JSON.parse(fs.readFileSync('scripts/all_edits/017_line_1123.json', 'utf8')).replacement;

// 3. Read line 1302 (Menu / Restaurant daily sales)
const line1302 = JSON.parse(fs.readFileSync('scripts/all_edits/019_line_1302.json', 'utf8')).replacement;

// Merge line 1123 into completeHousekeepingTask inside part7102
const hkTarget = '    this.save();\n    return { success: true, task, roomAvailable };\n  }';
if (part7102.includes(hkTarget)) {
  part7102 = part7102.replace(hkTarget, line1123);
  console.log('Merged line 1123 into part7102');
} else {
  part7102 = part7102.replace(/this\.save\(\);\s*return \{ success: true, task, roomAvailable \};\s*\}/, line1123);
  console.log('Merged line 1123 with regex into part7102');
}

// Full combined block
const combinedBlock = '\n  // ==========================================\n  // TABLES, KOTS, HOUSEKEEPING & RESTAURANT (RESTORED)\n  // ==========================================\n'
  + part7102
  + '\n\n'
  + line1302
  + '\n';

// Replace lines 4511 to 4586 (the placeholder TABLES & SHIFTS section)
const placeholderStart = '  // ==========================================\n  // TABLES & SHIFTS\n  // ==========================================';
const placeholderEnd = '  // ==========================================\n  // ROOM BLOCKS & CALENDAR\n  // ==========================================';

const idxStart = client.indexOf(placeholderStart);
const idxEnd = client.indexOf(placeholderEnd);

if (idxStart !== -1 && idxEnd !== -1) {
  client = client.slice(0, idxStart) + combinedBlock + '\n' + client.slice(idxEnd);
  console.log('Replaced placeholder tables & shifts with complete merged block!');
} else {
  console.error('Could not find placeholder markers:', idxStart, idxEnd);
}

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');
console.log('Saved apps/api/src/db/client.ts');
