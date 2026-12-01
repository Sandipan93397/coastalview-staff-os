const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');
const lines = content.split(/\r?\n/);

const startIdx = lines.findIndex(l => l.includes('insertRoomItemCatalogue(item: any): any {'));
const endIdx = lines.findIndex((l, i) => i > startIdx && l.includes('return { order };'));

console.log('startIdx:', startIdx, 'endIdx:', endIdx);

if (startIdx !== -1 && endIdx !== -1) {
  // endIdx + 2 covers the closing brace
  lines.splice(startIdx, (endIdx + 2) - startIdx);
  fs.writeFileSync('apps/api/src/db/client.ts', lines.join('\n'), 'utf8');
  console.log('Successfully deleted lines', startIdx, 'to', endIdx + 2);
} else {
  console.log('Indices not found');
}
