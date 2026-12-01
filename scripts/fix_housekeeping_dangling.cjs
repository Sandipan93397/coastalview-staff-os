const fs = require('fs');

let c = fs.readFileSync('apps/api/src/modules/housekeeping/housekeeping.router.ts', 'utf8');

c = c.replace(/const \(req as any\)\.user\.full_name = req\.user!\.fullName;/g, 'const staffName = req.user!.fullName;');
c = c.replace(/const \{ \(req as any\)\.user\.id, \(req as any\)\.user\.full_name \} = req\.body;/g, 'const { staffId, staffName } = req.body;');
c = c.replace(/\(req as any\)\.user\.full_name/g, 'staffName');
c = c.replace(/\(req as any\)\.user\.id/g, 'staffId');

fs.writeFileSync('apps/api/src/modules/housekeeping/housekeeping.router.ts', c, 'utf8');
console.log('Fixed housekeeping router');
