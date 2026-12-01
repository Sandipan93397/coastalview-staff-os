const fs = require('fs');

let content = fs.readFileSync('apps/api/src/modules/settings/settings.router.ts', 'utf8').replace(/\r\n/g, '\n');

if (!content.includes('/room-items')) {
  const target = 'settingsRouter.get("/export",';
  const additions = `// 10. Room Items Catalogue Management (Owner & Manager)
settingsRouter.get("/room-items", requireAuth, checkSettingsAccess, (_req: Request, res: Response) => {
  res.json({ items: db.getRoomItemCatalogue() });
});

settingsRouter.post("/room-items", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const { name, photoUrl, limitPerRequest = 5, isFree = true, pricePaise = 0, taxCategory = "services", isActive = true } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: "Item name is required." });
  }
  const item: any = {
    id: "ric_" + crypto.randomUUID(),
    name: String(name).trim(),
    photo_url: photoUrl ? String(photoUrl) : null,
    limit_per_request: Number(limitPerRequest) || 5,
    is_free: Boolean(isFree),
    price_paise: isFree ? 0 : Number(pricePaise) || 0,
    tax_category: String(taxCategory),
    is_active: isActive !== false,
    created_at: new Date().toISOString()
  };
  db.insertRoomItemCatalogue(item);
  res.status(201).json({ success: true, item });
});

settingsRouter.patch("/room-items/:id", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const updates = req.body || {};
  const updated = db.updateRoomItemCatalogue(id, updates);
  if (!updated) {
    return res.status(404).json({ error: "Room item not found." });
  }
  res.json({ success: true, item: updated });
});

settingsRouter.delete("/room-items/:id", requireAuth, checkSettingsAccess, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const updated = db.updateRoomItemCatalogue(id, { is_active: false });
  if (!updated) {
    return res.status(404).json({ error: "Room item not found." });
  }
  res.json({ success: true });
});

settingsRouter.get("/export",`;

  content = content.replace(target, additions);
  fs.writeFileSync('apps/api/src/modules/settings/settings.router.ts', content, 'utf8');
  console.log('Added room items routes to settings.router.ts');
} else {
  console.log('Room items routes already present in settings.router.ts');
}
