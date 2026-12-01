const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const target = `    const orderRecord: any = {
      id: orderId,
      order_number: orderNumber,
      source: "guest_portal",
      target_type: "room",
      type: orderType,
      room_id: params.room?.id || null,
      stay_id: isUnoccupied ? null : (params.activeStay?.id || null),
      room_number: params.session.room_number_entered,
      guest_name: params.session.entered_name,
      status: any;

    this.data.orders.push(orderRecord);`;

const replacement = `    const orderRecord: any = {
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

    this.data.orders.push(orderRecord);`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Fixed orderRecord in client.ts');
} else {
  console.log('Target not found');
}
