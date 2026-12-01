const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf-8');

// 1. Remove duplicate lines in DatabaseState:
client = client.replace(/\n\s*kots: any\[\];\s*\n\s*orderStatusHistory: any\[\];/, '');

// 2. Add [key: string]: any; to MenuItemRecord, MenuCategoryRecord, DatabaseState
for (const iface of ['MenuItemRecord', 'MenuCategoryRecord', 'DatabaseState']) {
  const target = `export interface ${iface} {`;
  if (client.includes(target)) {
    const idx = client.indexOf(target);
    const end = client.indexOf('}', idx);
    const block = client.slice(idx, end);
    if (!block.includes('[key: string]: any')) {
      client = client.replace(target, `${target}\n  [key: string]: any;`);
      console.log('Added index signature to', iface);
    }
  }
}

// 3. Remove duplicate properties in initial this.data at line 966
client = client.replace(
  /kots: \[\],\s*orderStatusHistory: \[\],\s*kots: \[\],\s*orderStatusHistory: \[\]/g,
  'kots: [],\n    orderStatusHistory: []'
);

fs.writeFileSync('apps/api/src/db/client.ts', client);
console.log('client.ts updated');
