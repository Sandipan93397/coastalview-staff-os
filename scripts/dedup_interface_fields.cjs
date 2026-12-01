const fs = require('fs');

let code = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// Deduplicate fields in interfaces
code = code.replace(/export interface ([A-Za-z0-9]+) \{([\s\S]*?)\}/g, (match, ifName, body) => {
  const lines = body.split('\n');
  const seenProps = new Set();
  const newLines = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('/*')) {
      newLines.push(line);
      continue;
    }
    if (trimmed.includes('[key: string]')) {
      if (!seenProps.has('[index]')) {
        seenProps.add('[index]');
        newLines.push('  [key: string]: any;');
      }
      continue;
    }
    const propMatch = trimmed.match(/^([a-zA-Z0-9_]+)\??\s*:/);
    if (propMatch) {
      const propName = propMatch[1];
      if (seenProps.has(propName)) {
        // Skip duplicate declaration
        continue;
      }
      seenProps.add(propName);
      newLines.push(line);
    } else {
      newLines.push(line);
    }
  }

  return `export interface ${ifName} {\n${newLines.join('\n')}\n}`;
});

fs.writeFileSync('apps/api/src/db/client.ts', code, 'utf8');
console.log('Deduplicated interface fields');
