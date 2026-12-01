const fs = require('fs');

let code = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Ensure export const db exists at the end
if (!code.includes('export const db = new MemoryDbClient')) {
  code += `\nexport const db = new MemoryDbClient(config.NODE_ENV === "test" ? ":memory:" : "./coastal_view.json");\n`;
}

// 2. Clean duplicate properties inside interfaces
code = code.replace(/export interface ([A-Za-z0-9_]+)\s*\{([\s\S]*?)\}/g, (match, ifaceName, ifaceBody) => {
  const lines = ifaceBody.split('\n');
  const seenProps = new Set();
  const cleanedLines = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.includes('[key: string]: any')) {
      // Skip, we will add exactly one at the top
      continue;
    }
    // Match property declarations like "prop?: type;" or "prop: type;"
    const propMatch = trimmed.match(/^([a-zA-Z0-9_]+)\??\s*:/);
    if (propMatch) {
      const propName = propMatch[1];
      if (seenProps.has(propName)) {
        continue;
      }
      seenProps.add(propName);
    }
    cleanedLines.push(line);
  }

  return `export interface ${ifaceName} {\n  [key: string]: any;\n${cleanedLines.join('\n')}\n}`;
});

fs.writeFileSync('apps/api/src/db/client.ts', code, 'utf8');
console.log('Cleaned duplicate index signatures and props in client.ts');
