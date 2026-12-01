const fs = require('fs');

let content = fs.readFileSync('apps/api/src/modules/menu/menu-settings.router.ts', 'utf8').replace(/\r\n/g, '\n');

content = content.replace(/!result as any\)\.success/g, '!(result as any).success');
content = content.replace(/result as any\)\.error/g, '(result as any).error');
content = content.replace(/result as any\)\.softDeleted/g, '(result as any).softDeleted');

fs.writeFileSync('apps/api/src/modules/menu/menu-settings.router.ts', content, 'utf8');
console.log('Fixed menu-settings.router.ts');
