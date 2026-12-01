const fs = require('fs');

// --- 1. Fix client.ts tail ---
let clientContent = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const orderRecordStart = clientContent.indexOf('const orderRecord: any = {');
if (orderRecordStart !== -1) {
  const replacementTail = `const orderRecord: any = {
      id: orderId,
      order_number: orderNumber,
      source: "guest_portal",
      target_type: "room",
      type: orderType,
      room_id: params.room?.id || null,
      stay_id: isUnoccupied ? null : (params.activeStay?.id || null),
      room_number: params.session.room_number_entered,
      guest_name: params.session.entered_name,
      status: "pending_approval",
      approval_status: "pending",
      approved_by: null,
      approved_at: null,
      subtotal_paise: subtotalPaise,
      tax_paise: taxPaise,
      total_paise: totalPaise,
      payment_status: paymentStatus,
      notes: params.notes || null,
      created_by: null,
      created_at: now,
      updated_at: now,
      verification_status: params.session.verification_status,
      typed_name: params.session.entered_name,
      call_confirmed_by: null,
      call_confirmed_by_id: null,
      call_confirmed_at: null,
      guest_session_id: params.session.id,
      tracking_id: trackingId,
      device_hash: params.session.device_hash,
      user_agent: params.session.user_agent,
      payment_choice: params.paymentChoice,
      high_value_flag: totalPaise > highValueThreshold,
      fraud_flags: params.fraudFlags && params.fraudFlags.length > 0 ? params.fraudFlags : [],
      is_unoccupied_room_request: isUnoccupied,
      expires_at: expiresAt,
      public_ip: params.publicIp || null,
      rejection_reason: null
    };

    this.data.orders.push(orderRecord);
    this.data.orderItems.push(...orderItemsToInsert);
    this.addOrderStatusHistory(orderRecord.id, "none", "pending_approval", "guest_create", params.session.entered_name, "guest");
    this.save();
    return { order: orderRecord, items: orderItemsToInsert };
  }
}

export const db = new MemoryDbClient(config.NODE_ENV === "test" ? ":memory:" : "./coastal_view.json");
`;
  clientContent = clientContent.slice(0, orderRecordStart) + replacementTail;
  fs.writeFileSync('apps/api/src/db/client.ts', clientContent, 'utf8');
  console.log('1. Replaced tail of client.ts successfully');
} else {
  console.log('1. orderRecordStart not found in client.ts');
}

// --- 2. Fix guest.router.ts type: orderType ---
let guestRouter = fs.readFileSync('apps/api/src/modules/guest/guest.router.ts', 'utf8').replace(/\r\n/g, '\n');
const oldCreateCall = `    const { order } = db.createGuestPortalOrder({
      session,
      items,
      paymentChoice: normalizedPaymentChoice,`;

const newCreateCall = `    const { order } = db.createGuestPortalOrder({
      session,
      items,
      paymentChoice: normalizedPaymentChoice,
      type: orderType,`;

if (guestRouter.includes(oldCreateCall)) {
  guestRouter = guestRouter.replace(oldCreateCall, newCreateCall);
  fs.writeFileSync('apps/api/src/modules/guest/guest.router.ts', guestRouter, 'utf8');
  console.log('2. Passed type: orderType in guest.router.ts');
} else {
  console.log('2. oldCreateCall not found in guest.router.ts');
}

// --- 3. Fix duplicate /:id/delivered in orders.router.ts ---
let ordersRouter = fs.readFileSync('apps/api/src/modules/orders/orders.router.ts', 'utf8').replace(/\r\n/g, '\n');
const dupDeliveredRegex = /ordersRouter\.post\("\/:id\/delivered",\s*requireAuth,\s*requirePermission\(PermissionCode\.POS_ORDER_VIEW\),[\s\S]*?\n\}\);/;

if (dupDeliveredRegex.test(ordersRouter)) {
  ordersRouter = ordersRouter.replace(dupDeliveredRegex, '// Old duplicate /:id/delivered removed in favor of state machine handler below');
  fs.writeFileSync('apps/api/src/modules/orders/orders.router.ts', ordersRouter, 'utf8');
  console.log('3. Removed duplicate /:id/delivered route in orders.router.ts');
} else {
  console.log('3. dupDeliveredRegex not matched in orders.router.ts');
}
