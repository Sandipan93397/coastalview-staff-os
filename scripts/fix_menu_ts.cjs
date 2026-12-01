const fs = require('fs');

// 1. Fix menu-pricing.service.ts
let mps = fs.readFileSync('apps/api/src/modules/menu/menu-pricing.service.ts', 'utf8');
mps = mps.replace(
  /const newer = allHistory\.find\(h => \{[\s\S]*?\} as any\);/,
  `const newer = (allHistory as any[]).find((h: any) => {
      if (h.batch_id === batchId) return false;
      const sameItem = h.item_id === br.item_id;
      const sameVariant = (h.variant_id || null) === (br.variant_id || null);
      const isNewer = new Date(h.created_at).getTime() > new Date(br.created_at).getTime();
      return sameItem && sameVariant && isNewer;
    });`
);
fs.writeFileSync('apps/api/src/modules/menu/menu-pricing.service.ts', mps, 'utf8');
console.log('Fixed menu-pricing.service.ts');

// 2. Fix menu-settings.router.ts
let msr = fs.readFileSync('apps/api/src/modules/menu/menu-settings.router.ts', 'utf8');
msr = msr.replace(/console as any\)\.error/g, 'console.error');
msr = msr.replace(
  /const result = db\.deleteMenuCategory\(id\);[\s\S]*?return res\.status\(400\)\.json\(\{ error: [^}]+\}\);\s*\}/,
  `const result: any = db.deleteMenuCategory(id);
  if (!result.success) {
    return res.status(400).json({ error: result.error });
  }`
);
msr = msr.replace(
  /const result: any = db\.deleteMenuItem\(id\);[\s\S]*?res\.json\(\{ success: true, softDeleted: [^}]+\}\s*as any\);/,
  `const result: any = db.deleteMenuItem(id);
  if (!result.success) {
    return res.status(404).json({ error: result.error });
  }

  logAudit({
    userId: req.user!.id,
    action: result.softDeleted ? "menu:item_soft_deleted" : "menu:item_deleted",
    entityType: "menu_item",
    entityId: id,
    details: { softDeleted: result.softDeleted }
  } as any);

  res.json({ success: true, softDeleted: result.softDeleted });`
);
fs.writeFileSync('apps/api/src/modules/menu/menu-settings.router.ts', msr, 'utf8');
console.log('Fixed menu-settings.router.ts');
