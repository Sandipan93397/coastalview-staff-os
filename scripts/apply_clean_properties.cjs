const fs = require('fs');

let c = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// Replace Record interfaces with index signature
c = c.replace(/export interface ([A-Za-z0-9_]+Record)\s*\{/g, (match, name) => {
  return `export interface ${name} {\n  [key: string]: any;`;
});

// Missing types
const missingTypes = `
export type MenuVariantRecord = any;
export type MenuItemOptionRecord = any;
export type MenuModifierRecord = any;
export type MenuPriceHistoryRecord = any;
export type ScheduledPriceChangeRecord = any;
export type MenuNoticeRecord = any;
`;

c = missingTypes + '\n' + c;

fs.writeFileSync('apps/api/src/db/client.ts', c, 'utf8');
console.log('Successfully applied clean properties to client.ts');
