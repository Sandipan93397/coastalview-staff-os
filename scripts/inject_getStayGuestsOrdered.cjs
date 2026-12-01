const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

const method = `
  getStayGuestsOrdered(stayId: string): any {
    const occupants = (this.data.stayOccupants || []).filter(o => o.stay_id === stayId);
    let leadGuest = null;
    const allGuests = [];
    const otherGuests = [];

    const sorted = [...occupants].sort((a, b) => {
      const aLead = a.role === 'Lead' || a.is_lead;
      const bLead = b.role === 'Lead' || b.is_lead;
      if (aLead && !bLead) return -1;
      if (!aLead && bLead) return 1;
      return 0;
    });

    for (const occ of sorted) {
      const g = (this.data.guests || []).find(guest => guest.id === occ.guest_id);
      if (g) {
        allGuests.push(g);
        if ((occ.role === 'Lead' || occ.is_lead) && !leadGuest) {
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
  }
`;

if (!content.includes('getStayGuestsOrdered(stayId: string)')) {
  const lastClosingBrace = content.lastIndexOf('}');
  content = content.slice(0, lastClosingBrace) + method + '\n' + content.slice(lastClosingBrace);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Injected getStayGuestsOrdered successfully');
} else {
  console.log('Already exists');
}
