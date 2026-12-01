const fs = require('fs');
const readline = require('readline');
const { execSync } = require('child_process');

async function testReplayAll() {
  const rl = readline.createInterface({
    input: fs.createReadStream('C:\\Users\\Suman chatterjee\\.gemini\\antigravity\\brain\\cdc80578-bf38-4486-ba31-397ee9e73939\\.system_generated\\logs\\transcript_full.jsonl'),
    crlfDelay: Infinity
  });

  const allEdits = [];
  let lineIdx = 0;
  for await (const line of rl) {
    lineIdx++;
    if (line.includes('client.ts') && line.includes('edit_file')) {
      try {
        const parsed = JSON.parse(line);
        for (const tc of parsed.tool_calls || []) {
          if (tc.name === 'edit_file' && tc.args.Path && tc.args.Path.includes('client.ts')) {
            allEdits.push({ line: lineIdx, target: tc.args.Target, replacement: tc.args.Replacement });
          }
        }
      } catch (e) {}
    }
  }

  console.log(`Found ${allEdits.length} edits.`);

  // Get base client.ts from commit 2880620
  let code = execSync('git show 2880620:apps/api/src/db/client.ts', { encoding: 'utf8' });

  for (let i = 0; i < allEdits.length; i++) {
    const e = allEdits[i];
    const normTarget = e.target.replace(/\r\n/g, '\n');
    const normCode = code.replace(/\r\n/g, '\n');
    const count = normCode.split(normTarget).length - 1;
    console.log(`Edit ${i} (line ${e.line}) match count: ${count}`);
    if (count === 1) {
      code = normCode.replace(normTarget, e.replacement.replace(/\r\n/g, '\n'));
    } else {
      console.log(`  Failed matching edit ${i}:`, JSON.stringify(normTarget.slice(0, 100)));
    }
  }

  fs.writeFileSync('c:/Hotelstaffmanagment/apps/api/src/db/client.ts.full_replayed', code, 'utf8');
  console.log('Saved client.ts.full_replayed, length:', code.split('\n').length);
}
testReplayAll();
