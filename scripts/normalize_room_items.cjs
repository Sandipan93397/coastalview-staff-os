const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const target = `  insertRoomItemCatalogue(item: RoomItemCatalogueRecord) {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    this.data.roomItemCatalogue.push(item);
    this.save();
  }

  getRoomItemCatalogue(): RoomItemCatalogueRecord[] {
    return [...(this.data.roomItemCatalogue || [])];
  }`;

const replacement = `  insertRoomItemCatalogue(item: any): any {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    const normalized = {
      ...item,
      is_active: item.is_active !== undefined ? item.is_active : (item.active !== undefined ? item.active : true),
      price_paise: item.price_paise !== undefined ? item.price_paise : (item.rate_paise !== undefined ? item.rate_paise : 0)
    };
    const existingIdx = this.data.roomItemCatalogue.findIndex(i => i.id === item.id);
    if (existingIdx !== -1) {
      this.data.roomItemCatalogue[existingIdx] = normalized;
    } else {
      this.data.roomItemCatalogue.push(normalized);
    }
    this.save();
    return normalized;
  }

  getRoomItemCatalogue(): RoomItemCatalogueRecord[] {
    return (this.data.roomItemCatalogue || []).map(i => ({
      ...i,
      is_active: i.is_active !== undefined ? i.is_active : (i.active !== undefined ? i.active : true),
      price_paise: i.price_paise !== undefined ? i.price_paise : (i.rate_paise !== undefined ? i.rate_paise : 0)
    }));
  }`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Successfully normalized room items in client.ts');
} else {
  console.log('Target not found in client.ts');
}
