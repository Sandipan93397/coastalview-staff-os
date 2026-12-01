const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Get block from 7102_196_0.txt
const block7102 = fs.readFileSync('scripts/7102_196_0.txt', 'utf8');

// 2. Get block from line 1123
const line1123 = JSON.parse(fs.readFileSync('scripts/all_edits/017_line_1123.json', 'utf8')).replacement;

// 3. Get block from line 1302
const line1302 = JSON.parse(fs.readFileSync('scripts/all_edits/019_line_1302.json', 'utf8')).replacement;

// Check if block7102 contains completeHousekeepingTask
console.log('block7102 has completeHousekeepingTask:', block7102.includes('completeHousekeepingTask'));
console.log('line1123 length:', line1123.length);
console.log('line1302 length:', line1302.length);

// In block7102, replace the end of completeHousekeepingTask with line1123!
let fullHousekeepingBlock = block7102;
const hkTarget = '    this.save();\n    return { success: true, task, roomAvailable };\n  }';
if (fullHousekeepingBlock.includes(hkTarget)) {
  fullHousekeepingBlock = fullHousekeepingBlock.replace(hkTarget, line1123);
  console.log('Merged line 1123 into housekeeping block successfully!');
} else {
  console.log('hkTarget not found in block7102 directly, checking with CRLF/LF');
  fullHousekeepingBlock = fullHousekeepingBlock.replace(/this\.save\(\);\s*return \{ success: true, task, roomAvailable \};\s*\}/, line1123);
}

fs.writeFileSync('scripts/merged_hk_and_restaurant.ts', fullHousekeepingBlock + '\n\n' + line1302, 'utf8');
console.log('Saved scripts/merged_hk_and_restaurant.ts');
