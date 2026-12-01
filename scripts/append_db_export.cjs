const fs = require('fs');
let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').trim();
content += '\n\nexport const db = new MemoryDbClient(config.NODE_ENV === "test" ? ":memory:" : "./coastal_view.json");\n';
fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Appended export const db');
