const fs = require('fs');

let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf-8');

// Fix 1693: add rate_paise and updated_at
client = client.replace(
  /this\.data\.stays\.push\({\s*id: stayId,\s*group_booking_id: groupBookingId,\s*room_id: alloc\.roomId,\s*room_number: alloc\.roomNumber,\s*rent_per_night_paise: alloc\.rentPerNightPaise,/,
  `this.data.stays.push({\n        id: stayId,\n        group_booking_id: groupBookingId,\n        room_id: alloc.roomId,\n        room_number: alloc.roomNumber,\n        rent_per_night_paise: alloc.rentPerNightPaise,\n        rate_paise: alloc.rentPerNightPaise,\n        updated_at: alloc.checkInDate || new Date().toISOString(),`
);

// Fix 5542:
client = client.replace(
  `this.data.guests.push(guest);`,
  `if (guest) this.data.guests.push(guest);`
);

fs.writeFileSync('apps/api/src/db/client.ts', client);

let menuRouter = fs.readFileSync('apps/api/src/modules/menu/menu-settings.router.ts', 'utf-8');
menuRouter = menuRouter.replace(
  `res.json({ success: true, ...result, item: formatItemDTO(db.findMenuItemById(id)!, catMap) });`,
  `res.json({ ...result, item: formatItemDTO(db.findMenuItemById(id)!, catMap) });`
);
fs.writeFileSync('apps/api/src/modules/menu/menu-settings.router.ts', menuRouter);

console.log('Fixed final 3 errors');
