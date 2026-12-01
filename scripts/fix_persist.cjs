const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

content = content.replace(/this\.persist\(\)/g, 'this.save()');

if (!content.includes('persist(): void {')) {
  content = content.replace(
    'export class MemoryDbClient {',
    'export class MemoryDbClient {\n  persist(): void { this.save(); }'
  );
}

fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Fixed this.persist in client.ts');
