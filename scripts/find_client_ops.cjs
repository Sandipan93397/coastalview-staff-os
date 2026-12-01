const fs = require('fs');
const readline = require('readline');

async function search() {
  const rl = readline.createInterface({
    input: fs.createReadStream('C:\\Users\\Suman chatterjee\\.gemini\\antigravity\\brain\\cdc80578-bf38-4486-ba31-397ee9e73939\\.system_generated\\logs\\transcript_full.jsonl'),
    crlfDelay: Infinity
  });

  let lineIdx = 0;
  for await (const line of rl) {
    lineIdx++;
    if (line.toLowerCase().includes('client.ts') && (line.includes('edit_file') || line.includes('write_file'))) {
      try {
        const p = JSON.parse(line);
        for (const tc of p.tool_calls || []) {
          if (tc.args && tc.args.Path && tc.args.Path.toLowerCase().endsWith('client.ts')) {
            console.log(lineIdx, tc.name, tc.args.Path, tc.name === 'edit_file' ? ('Target len ' + tc.args.Target.length + ', Repl len ' + tc.args.Replacement.length) : ('Content len ' + tc.args.Content.length));
          }
        }
      } catch (e) {}
    }
  }
}
search();
