const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const target = `  // ==========================================
  // RESTAURANT TILE (e019)
  // ==========================================
    this.save();
    return true;
  }`;

const replacement = `  // ==========================================
  // RESTAURANT TILE (e019)
  // ==========================================`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Successfully removed restaurant tile dangling lines');
} else {
  console.log('Target not found');
}
