const fs = require('fs');

// 1. Fix client.ts
let client = fs.readFileSync('apps/api/src/db/client.ts', 'utf8');

// StayRecord updated_at optional
client = client.replace(
  /export interface StayRecord \{([\s\S]*?)updated_at: string;/,
  'export interface StayRecord {$1updated_at?: string;'
);

// CalendarAlertDTO defaults in getCalendarAlerts
client = client.replace(
  `        id: a.id,
        alertType: a.alert_type,
        severity: a.severity,
        startDate: a.start_date,
        endDate: a.end_date,`,
  `        id: a.id,
        alertType: (a.alert_type || "conflict") as any,
        severity: (a.severity || "warning") as any,
        startDate: a.start_date || "",
        endDate: a.end_date || "",`
);

// mapInvoiceRecordToDTO defaults
client = client.replace(
  `      id: inv.id,
      invoiceNumber: inv.invoice_number,
      invoiceDate: inv.invoice_date,
      customerName: inv.customer_name,
      customerMobile: inv.customer_mobile,
      noOfPax: inv.no_of_pax,
      totalRooms: inv.total_rooms,
      gstin: inv.customer_gstin || getVal("gstin", "19BDJPD6308M1Z9"),
      checkInDate: inv.check_in_date,
      checkOutDate: inv.check_out_date,
      nights: inv.nights,
      items: inv.items,
      subtotalPaise: inv.subtotal_paise,
      cgstPaise: inv.cgst_paise,
      sgstPaise: inv.sgst_paise,
      igstPaise: inv.igst_paise,`,
  `      id: inv.id || "",
      invoiceNumber: inv.invoice_number,
      invoiceDate: inv.invoice_date,
      customerName: inv.customer_name,
      customerMobile: inv.customer_mobile,
      noOfPax: inv.no_of_pax,
      totalRooms: inv.total_rooms,
      gstin: inv.customer_gstin || getVal("gstin", "19BDJPD6308M1Z9"),
      checkInDate: inv.check_in_date,
      checkOutDate: inv.check_out_date,
      nights: inv.nights,
      items: inv.items || [],
      subtotalPaise: inv.subtotal_paise || 0,
      cgstPaise: inv.cgst_paise || 0,
      sgstPaise: inv.sgst_paise || 0,
      igstPaise: inv.igst_paise || 0,`
);

client = client.replace('roundOffPaise: inv.round_off_paise,', 'roundOffPaise: inv.round_off_paise || 0,');
client = client.replace('invoiceId: inv.id,', 'invoiceId: inv.id || "",');

// Fix a.start_date / a.end_date possibly undefined in calendar alerts matching
client = client.replace(
  /a\.start_date === /g,
  '(a.start_date || "") === '
);
client = client.replace(
  /a\.end_date === /g,
  '(a.end_date || "") === '
);
client = client.replace(
  /a\.start_date <= /g,
  '(a.start_date || "") <= '
);
client = client.replace(
  /a\.end_date >= /g,
  '(a.end_date || "") >= '
);

// Fix guest type in confirmWebsiteBooking
client = client.replace(
  'let guest = this.data.guests.find(g => g.mobile === obr.guest_mobile);',
  'let guest: any = this.data.guests.find(g => g.mobile === obr.guest_mobile);'
);

// Add missing methods if not present
const missingMethods = `
  upsertSetting(key: string, value: string, category: string = "General", userId: string = "usr_system", reason: string = "Updated setting"): SystemSettingRecord {
    const existing = this.data.systemSettings.find(s => s.key === key);
    const now = new Date().toISOString();
    if (existing) {
      const oldVal = existing.value;
      existing.value = value;
      existing.updated_at = now;
      if (!this.data.settingHistory) this.data.settingHistory = [];
      this.data.settingHistory.push({
        id: "sh_" + crypto.randomUUID(),
        key,
        old_value: oldVal,
        new_value: value,
        changed_by: userId,
        reason,
        created_at: now
      });
      this.save();
      return existing;
    }
    const created: SystemSettingRecord = {
      id: "set_" + crypto.randomUUID(),
      key,
      value,
      category,
      updated_at: now
    };
    this.data.systemSettings.push(created);
    this.save();
    return created;
  }

  checkRoomAvailabilityDetailed(
    roomId: string,
    checkInDate: string,
    checkOutDate: string,
    excludeStayId?: string,
    excludeReservationId?: string
  ): { available: boolean; conflicts: any[] } {
    const conflicts: any[] = [];
    for (const rr of this.data.reservationRooms || []) {
      if (excludeReservationId && rr.reservation_id === excludeReservationId) continue;
      if (rr.room_id !== roomId) continue;
      const res = this.data.reservations.find(r => r.id === rr.reservation_id);
      if (!res || ["cancelled", "rejected", "expired", "checked_out", "no_show"].includes(res.status)) continue;
      if (rr.check_in_date < checkOutDate && rr.check_out_date > checkInDate) {
        conflicts.push({ type: "reservation", id: res.id, ref: res.booking_reference, checkInDate: rr.check_in_date, checkOutDate: rr.check_out_date });
      }
    }
    for (const s of this.data.stays || []) {
      if (excludeStayId && s.id === excludeStayId) continue;
      if (s.room_id !== roomId || s.status !== "active") continue;
      if (s.check_in_date < checkOutDate && s.check_out_date > checkInDate) {
        conflicts.push({ type: "stay", id: s.id, checkInDate: s.check_in_date, checkOutDate: s.check_out_date });
      }
    }
    for (const b of this.data.roomBlocks || []) {
      if (b.room_id !== roomId) continue;
      if (b.check_in_date < checkOutDate && b.check_out_date > checkInDate) {
        conflicts.push({ type: "block", id: b.id, reason: b.reason, checkInDate: b.check_in_date, checkOutDate: b.check_out_date });
      }
    }
    return { available: conflicts.length === 0, conflicts };
  }

  extendStay(stayId: string, newCheckOutDate: string, staffUserId: string, reason?: string, _allowRoomChange?: boolean) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    if (newCheckOutDate <= stay.check_out_date) throw new Error("New checkout date must be after current checkout date");
    const avail = this.checkRoomAvailabilityDetailed(stay.room_id, stay.check_out_date, newCheckOutDate, stay.id);
    if (!avail.available) throw new Error("Room is not available for the extended dates");
    const oldOut = stay.check_out_date;
    const oldNights = Math.max(1, Math.round((new Date(oldOut).getTime() - new Date(stay.check_in_date).getTime()) / 86400000));
    const newNights = Math.max(1, Math.round((new Date(newCheckOutDate).getTime() - new Date(stay.check_in_date).getTime()) / 86400000));
    const extraNights = Math.max(1, newNights - oldNights);
    const additionalFeePaise = extraNights * (stay.rent_per_night_paise || 0);
    stay.check_out_date = newCheckOutDate;
    stay.nights = newNights;
    stay.updated_at = new Date().toISOString();
    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange = { id: "stc_" + crypto.randomUUID(), stay_id: stayId, type: "extend", old_value: oldOut, new_value: newCheckOutDate, reason: reason || "Extended stay", changed_by: staffUserId, created_at: stay.updated_at };
    this.data.stayChanges.push(stayChange);
    this.save();
    return { stay, additionalFeePaise, stayChange };
  }

  setLateCheckout(stayId: string, newCheckOutTime: string, staffUserId: string, reason?: string, customFeePaise?: number, _managerApproved?: boolean) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    const feePaise = typeof customFeePaise === "number" ? customFeePaise : 0;
    stay.late_checkout_time = newCheckOutTime;
    stay.late_checkout_fee_paise = feePaise;
    stay.late_checkout_reason = reason || "Late checkout";
    stay.updated_at = new Date().toISOString();
    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange = { id: "stc_" + crypto.randomUUID(), stay_id: stayId, type: "late_checkout", new_value: newCheckOutTime, fee_paise: feePaise, reason: reason || "Late checkout", changed_by: staffUserId, created_at: stay.updated_at };
    this.data.stayChanges.push(stayChange);
    this.save();
    return { stay, feePaise, stayChange };
  }

  performEarlyCheckout(stayId: string, staffUserId: string, reason?: string, _overridePolicy?: boolean, _managerOverrideReason?: string) {
    const stay = this.data.stays.find(s => s.id === stayId);
    if (!stay) throw new Error("Stay not found");
    const today = new Date().toISOString().split("T")[0];
    const oldOut = stay.check_out_date;
    stay.check_out_date = today;
    stay.updated_at = new Date().toISOString();
    if (!this.data.stayChanges) this.data.stayChanges = [];
    const stayChange = { id: "stc_" + crypto.randomUUID(), stay_id: stayId, type: "early_checkout", old_value: oldOut, new_value: today, reason: reason || "Early checkout", changed_by: staffUserId, created_at: stay.updated_at };
    this.data.stayChanges.push(stayChange);
    this.save();
    return { stay, refundOrAdjustmentPaise: 0, stayChange };
  }

  getStayChanges(stayId: string) {
    return (this.data.stayChanges || []).filter((c: any) => c.stay_id === stayId);
  }

  getCheckoutReminders(stayId: string) {
    return (this.data.checkoutReminders || []).filter((r: any) => r.stay_id === stayId);
  }
`;

if (!client.includes('checkRoomAvailabilityDetailed(')) {
  const lastBrace = client.lastIndexOf('}');
  client = client.slice(0, lastBrace) + missingMethods + '\n' + client.slice(lastBrace);
}

fs.writeFileSync('apps/api/src/db/client.ts', client, 'utf8');

// 2. Fix seed.ts
let seed = fs.readFileSync('apps/api/src/db/seed.ts', 'utf8');
seed = seed.replace(/discount_type: "%",/g, 'discount_type: "%" as any,');
fs.writeFileSync('apps/api/src/db/seed.ts', seed, 'utf8');

// 3. Fix kitchen.router.ts
let kitchen = fs.readFileSync('apps/api/src/modules/kitchen/kitchen.router.ts', 'utf8');
kitchen = kitchen.replace('status: k.status,', 'status: k.status as any,');
fs.writeFileSync('apps/api/src/modules/kitchen/kitchen.router.ts', kitchen, 'utf8');

// 4. Fix invoice-mapper.ts
let mapper = fs.readFileSync('apps/api/src/modules/printing/invoice-mapper.ts', 'utf8');
mapper = mapper.replace(/invoice\.cgst_paise/g, '(invoice.cgst_paise || 0)');
mapper = mapper.replace(/invoice\.sgst_paise/g, '(invoice.sgst_paise || 0)');
mapper = mapper.replace(/invoice\.subtotal_paise/g, '(invoice.subtotal_paise || 0)');
fs.writeFileSync('apps/api/src/modules/printing/invoice-mapper.ts', mapper, 'utf8');

// 5. Fix printing.router.ts
let printing = fs.readFileSync('apps/api/src/modules/printing/printing.router.ts', 'utf8');
printing = printing.replace(/invoice\.id/g, '(invoice.id || "")');
fs.writeFileSync('apps/api/src/modules/printing/printing.router.ts', printing, 'utf8');

// 6. Fix menu-csv.service.ts
let csv = fs.readFileSync('apps/api/src/modules/menu/menu-csv.service.ts', 'utf8');
csv = csv.replace(/\.map\(x =>/g, '.map((x: any) =>');
csv = csv.replace(/\.filter\(x =>/g, '.filter((x: any) =>');
fs.writeFileSync('apps/api/src/modules/menu/menu-csv.service.ts', csv, 'utf8');

console.log('Applied all remaining fixes');
