const fs = require('fs');

const clientPath = 'apps/api/src/db/client.ts';
let clientCode = fs.readFileSync(clientPath, 'utf8');

// 1. Files containing methods
const files = [
  'scripts/7102_196_0.txt',
  'scripts/c610_unverified_90_2.txt',
  'scripts/5521_254_0.txt',
  'scripts/edit_185.txt'
];

let allMethodsToAdd = [];

// Also read 019_line_1302.json
const edit19 = JSON.parse(fs.readFileSync('scripts/all_edits/019_line_1302.json', 'utf8'));
if (edit19.replacement) {
  allMethodsToAdd.push(edit19.replacement);
}

for (const f of files) {
  if (fs.existsSync(f)) {
    allMethodsToAdd.push(fs.readFileSync(f, 'utf8'));
  }
}

// Extract individual methods from text blocks
function extractMethods(codeBlock) {
  const methodRegex = /\n\s{2}([a-zA-Z0-9_]+)\s*\([^)]*\)\s*([^{]*?)\s*\{/g;
  let match;
  const methods = [];
  while ((match = methodRegex.exec(codeBlock)) !== null) {
    const methodName = match[1];
    // Find matching closing brace
    let braceCount = 1;
    let idx = match.index + match[0].length;
    while (idx < codeBlock.length && braceCount > 0) {
      if (codeBlock[idx] === '{') braceCount++;
      else if (codeBlock[idx] === '}') braceCount--;
      idx++;
    }
    const methodBody = codeBlock.slice(match.index, idx);
    methods.push({ name: methodName, body: methodBody });
  }
  return methods;
}

let newMethodsCount = 0;
let methodsBlock = '\n  // ================= RECOVERED METHODS =================\n';

for (const block of allMethodsToAdd) {
  const extracted = extractMethods(block);
  for (const m of extracted) {
    // Check if clientCode already has this method
    const searchPattern = new RegExp(`\\b${m.name}\\s*\\(`, 'g');
    if (!clientCode.match(searchPattern)) {
      methodsBlock += '\n' + m.body.trim() + '\n';
      newMethodsCount++;
      console.log('Adding missing method:', m.name);
    }
  }
}

console.log('Total new methods to add:', newMethodsCount);

// Insert right before the last closing brace
const lastCloseBrace = clientCode.lastIndexOf('\n}');
if (lastCloseBrace !== -1) {
  clientCode = clientCode.slice(0, lastCloseBrace) + '\n' + methodsBlock + '\n}\n' + clientCode.slice(lastCloseBrace + 2);
  fs.writeFileSync(clientPath, clientCode, 'utf8');
  console.log('Successfully injected methods into client.ts!');
} else {
  console.error('Could not find last closing brace in client.ts');
}
