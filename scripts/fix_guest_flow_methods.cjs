const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

// 1. Fix insertRoomItemCatalogue and getRoomItemCatalogue
const oldRoomItemCode = `  insertRoomItemCatalogue(item: RoomItemCatalogueRecord) {
    if (!this.data.roomItemCatalogue) this.data.roomItemCatalogue = [];
    this.data.roomItemCatalogue.push(item);
    this.save();
  }

  getRoomItemCatalogue(): RoomItemCatalogueRecord[] {
    return [...(this.data.roomItemCatalogue || [])];
  }`;

const newRoomItemCode = `  insertRoomItemCatalogue(item: any): any {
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

if (content.includes(oldRoomItemCode)) {
  content = content.replace(oldRoomItemCode, newRoomItemCode);
  console.log('1. Successfully updated room item catalogue methods');
} else {
  console.log('1. Warning: oldRoomItemCode not found verbatim');
}

// 2. Fix getStayGuestsOrdered
const oldStayGuestsCode = `  getStayGuestsOrdered(stayId: string): any[] {
    const occupants = (this.data.stayOccupants || []).filter(o => o.stay_id === stayId);
    return occupants.map(o => {
      const g = (this.data.guests || []).find(g => g.id === o.guest_id);
      return { ...o, guest: g };
    });
  }`;

const newStayGuestsCode = `  getStayGuestsOrdered(stayId: string): any {
    const occupants = (this.data.stayOccupants || []).filter(o => o.stay_id === stayId);
    let leadGuest = null;
    const allGuests = [];
    const otherGuests = [];

    const sorted = [...occupants].sort((a, b) => {
      const aLead = a.role === "Lead" || a.role === "lead" || a.is_lead;
      const bLead = b.role === "Lead" || b.role === "lead" || b.is_lead;
      if (aLead && !bLead) return -1;
      if (!aLead && bLead) return 1;
      return 0;
    });

    for (const occ of sorted) {
      const g = (this.data.guests || []).find(guest => guest.id === occ.guest_id);
      if (g) {
        allGuests.push(g);
        if ((occ.role === "Lead" || occ.role === "lead" || occ.is_lead) && !leadGuest) {
          leadGuest = g;
        } else {
          otherGuests.push(g);
        }
      }
    }
    const result = [...allGuests];
    result.leadGuest = leadGuest;
    result.otherGuests = otherGuests;
    result.allGuests = allGuests;
    return result;
  }`;

if (content.includes(oldStayGuestsCode)) {
  content = content.replace(oldStayGuestsCode, newStayGuestsCode);
  console.log('2. Successfully updated getStayGuestsOrdered method');
} else {
  console.log('2. Warning: oldStayGuestsCode not found verbatim');
}

fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Finished updating client.ts');
