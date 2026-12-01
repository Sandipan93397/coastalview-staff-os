const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');
const regex = /getStayGuestsOrdered\(stayId:\s*string\)[\s\S]*?\n  \}/;
const replacement = `getStayGuestsOrdered(stayId: string): any {
    const occupants = (this.data.stayOccupants || []).filter(o => o.stay_id === stayId);
    const lead = occupants.find(o => o.role?.toLowerCase() === 'lead' || o.is_lead) || occupants[0];
    const leadGuest = lead ? this.findGuestById(lead.guest_id) || null : null;
    const others = occupants
      .filter(o => o !== lead)
      .map(o => this.findGuestById(o.guest_id))
      .filter(Boolean);
    const all = leadGuest ? [leadGuest, ...others] : others;
    const result = [...all];
    result.leadGuest = leadGuest;
    result.otherGuests = others;
    result.allGuests = all;
    return result;
  }`;

content = content.replace(regex, replacement);
fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Successfully updated getStayGuestsOrdered');
