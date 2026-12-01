const fs = require('fs');
let s = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// 1. Remove duplicate insertRoomItemCatalogue
s = s.replace(/  insertRoomItemCatalogue\(item: any\): any \{[\s\S]*?return item;\n  \}/m, '');

// 2. Add persist and updateRoomItemCatalogue
const target = 'getRoomItemCatalogue(): RoomItemCatalogueRecord[] {';
const replacement = `persist(): void { this.save(); }

  updateRoomItemCatalogue(id: string, updates: any): any {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    const item = this.data.roomItemCatalogue.find(i => i.id === id);
    if (!item) return null;
    Object.assign(item, updates);
    this.save();
    return item;
  }

  getRoomItemCatalogue(): RoomItemCatalogueRecord[] {`;

if (!s.includes('persist(): void')) {
  s = s.replace(target, replacement);
}

fs.writeFileSync('apps/api/src/db/client.ts', s, 'utf8');
console.log('Patched persist and updateRoomItemCatalogue');
