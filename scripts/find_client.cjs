const fs = require('fs');
const readline = require('readline');

async function check() {
  const path = 'C:/Users/Suman chatterjee/.gemini/antigravity/brain/cdc80578-bf38-4486-ba31-397ee9e73939/.system_generated/logs/transcript_full.jsonl';
  if (!fs.existsSync(path)) {
    console.log('Path does not exist');
    return;
  }
  const rl = readline.createInterface({
    input: fs.createReadStream(path),
    crlfDelay: Infinity
  });
  let lineIdx = 0;
  for await (const line of rl) {
    lineIdx++;
    if (line.includes('client.ts') && (line.includes('write_file') || line.includes('edit_file'))) {
      try {
        const parsed = JSON.parse(line);
        for (const tc of parsed.tool_calls || []) {
          if (tc.args && tc.args.Path && tc.args.Path.includes('client.ts')) {
            console.log(`Line ${lineIdx}: ${tc.name} targetLen: ${tc.args.Target ? tc.args.Target.length : 0} replLen: ${tc.args.Replacement ? tc.args.Replacement.length : 0} contentLen: ${tc.args.Content ? tc.args.Content.length : 0}`);
          }
        }
      } catch (e) {}
    }
  }
}
check();
