const fs = require('fs');

let content = fs.readFileSync('apps/api/src/db/client.ts', 'utf8').replace(/\r\n/g, '\n');

const brokenTarget = /createGuestPortalOrder\(params:\s*\{[\s\S]*?\}\s*\):\s*\{\s*order:\s*OrderRecord;\s*items:\s*OrderItemRecord\[\]\s*\}[\s\S]*?\n  \}/;

const enhancedMethod = `  createGuestPortalOrder(params: {
    session: any;
    items: { menuItemId: string; quantity: number }[];
    paymentChoice: "room_bill" | "pay_now";
    type?: "food" | "room_items";
    notes?: string;
    activeStay?: any;
    room?: any;
    fraudFlags?: string[];
    publicIp?: string | null;
  }): { order: any; items: any[] } {
    if (!params.items || params.items.length === 0) {
      throw new Error("Order must contain at least one item.");
    }

    const orderType: "food" | "room_items" = params.type === "room_items" ? "room_items" : "food";
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const todayStr = now.split("T")[0].replace(/-/g, "");
    this.orderSequence += 1;
    const orderNumber = \`KOT-\${todayStr}-\${String(this.orderSequence).padStart(3, "0")}\`;
    const orderId = "ord_" + crypto.randomUUID();
    const trackingId = "trk_" + crypto.randomUUID();

    let subtotalPaise = 0;
    const orderItemsToInsert: any[] = [];

    if (orderType === "room_items") {
      const catalogue = this.getRoomItemCatalogue();
      for (const itemInput of params.items) {
        const qty = Math.floor(Number(itemInput.quantity));
        if (!qty || qty <= 0) {
          throw new Error("Item quantity must be a positive integer.");
        }
        const roomItem = catalogue.find(i => i.id === itemInput.menuItemId);
        if (!roomItem) {
          throw new Error(\`Room item \${itemInput.menuItemId} does not exist.\`);
        }
        const unitPrice = roomItem.is_free ? 0 : (roomItem.price_paise || 0);
        const totalItemPaise = unitPrice * qty;
        subtotalPaise += totalItemPaise;
        orderItemsToInsert.push({
          id: "oi_" + crypto.randomUUID(),
          order_id: orderId,
          menu_item_id: roomItem.id,
          item_name: roomItem.name,
          unit_price_paise: unitPrice,
          tax_percent: roomItem.is_free ? 0 : 18,
          quantity: qty,
          total_paise: totalItemPaise,
          created_at: now
        });
      }
    } else {
      for (const itemInput of params.items) {
        const qty = Math.floor(Number(itemInput.quantity));
        if (!qty || qty <= 0) {
          throw new Error("Item quantity must be a positive integer.");
        }
        const menuItem = this.findMenuItemById(itemInput.menuItemId);
        if (!menuItem) {
          throw new Error(\`Menu item \${itemInput.menuItemId} does not exist.\`);
        }
        if (menuItem.is_sold_out) {
          throw new Error(\`Item "\${menuItem.name}" is currently sold out.\`);
        }
        const totalItemPaise = menuItem.price_paise * qty;
        subtotalPaise += totalItemPaise;
        orderItemsToInsert.push({
          id: "oi_" + crypto.randomUUID(),
          order_id: orderId,
          menu_item_id: menuItem.id,
          item_name: menuItem.name,
          unit_price_paise: menuItem.price_paise,
          tax_percent: menuItem.tax_percent,
          quantity: qty,
          total_paise: totalItemPaise,
          created_at: now
        });
      }
    }

    const taxPaise = orderType === "room_items" ? Math.round(subtotalPaise * 0.18) : Math.round(subtotalPaise * 0.05);
    const totalPaise = subtotalPaise + taxPaise;

    const highValueThreshold = this.getSettingValue("guest_portal_high_value_paise", 300000);
    const retentionHours = this.getSettingValue("guest_portal_unverified_retention_hours", 24);
    const isUnoccupied = !params.activeStay || !params.room || params.room.status !== "occupied";
    const expiresAt = isUnoccupied ? new Date(nowMs + retentionHours * 3600 * 1000).toISOString() : null;

    const paymentStatus = params.paymentChoice === "room_bill" ? "charged_to_room" : "pending";

    const orderRecord: any = {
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
  }`;

if (brokenTarget.test(content)) {
  content = content.replace(brokenTarget, enhancedMethod);
  console.log('Replaced broken createGuestPortalOrder');
} else if (!content.includes('createGuestPortalOrder(params')) {
  const lastClosingBrace = content.lastIndexOf('}');
  content = content.slice(0, lastClosingBrace) + '\n\n' + enhancedMethod + '\n}\n' + content.slice(lastClosingBrace + 1);
  console.log('Appended enhanced createGuestPortalOrder');
} else {
  console.log('createGuestPortalOrder already present');
}

fs.writeFileSync('apps/api/src/db/client.ts', content, 'utf8');
console.log('Saved client.ts');
