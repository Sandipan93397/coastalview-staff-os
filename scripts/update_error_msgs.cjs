const fs = require('fs');
let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const target = `    // Phone confirmation requirement for Mismatch or High-Value (> threshold) on Room Bill
    const isRoomBill = order.payment_choice === "room_bill" || order.payment_status === "charged_to_room";
    if (isRoomBill && (order.verification_status === "mismatch" || order.high_value_flag)) {
      if (!order.call_confirmed_by) {
        return {
          success: false,
          error: "A phone confirmation is required before this order can be placed on the room bill. Please call the room and record 'Confirmed by phone'."
        };
      }
    }`;

const replacement = `    // Phone confirmation requirement for Mismatch or High-Value (> threshold) on Room Bill
    const isRoomBill = order.payment_choice === "room_bill" || order.payment_status === "charged_to_room";
    if (isRoomBill && (order.verification_status === "mismatch" || order.high_value_flag)) {
      if (!order.call_confirmed_by) {
        if (order.verification_status === "mismatch") {
          return {
            success: false,
            error: "NAME MISMATCH. A phone confirmation is required before this order can be placed on the room bill. Please call the room and record 'Confirmed by phone'."
          };
        } else {
          return {
            success: false,
            error: "High-value order requires phone confirmation before approval. Please call the room and record 'Confirmed by phone'."
          };
        }
      }
    }`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
  console.log('Successfully updated error messages in client.ts');
} else {
  console.log('Target not found in client.ts');
}
