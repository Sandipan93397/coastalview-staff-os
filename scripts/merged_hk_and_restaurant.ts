  // --- Tables Management ---
  ensureTables(): RestaurantTableRecord[] {
    if (!this.data.restaurantTables || this.data.restaurantTables.length === 0) {
      const tables: RestaurantTableRecord[] = [];
      const now = new Date().toISOString();
      for (let i = 1; i <= 12; i++) {
        tables.push({
          id: `tbl_${i}`,
          table_number: String(i),
          capacity: 4,
          status: "free",
          current_order_id: null,
          updated_at: now
        });
      }
      this.data.restaurantTables = tables;
      this.save();
    }
    return this.data.restaurantTables;
  }

  getRestaurantTables(): RestaurantTableRecord[] {
    return this.ensureTables();
  }

  findTableByNumber(tableNumber: string): RestaurantTableRecord | undefined {
    return this.ensureTables().find(t => t.table_number === String(tableNumber));
  }

  updateTableStatus(tableNumber: string, status: "free" | "busy" | "bill_requested", currentOrderId?: string | null): boolean {
    const table = this.findTableByNumber(tableNumber);
    if (!table) return false;
    table.status = status;
    if (currentOrderId !== undefined) {
      table.current_order_id = currentOrderId;
    }
    if (status === "free") {
      table.current_order_id = null;
    }
    table.updated_at = new Date().toISOString();
    this.save();
    return true;
  }

  // --- KOT (Kitchen Order Tickets) Operations ---
  getKots(): KotRecord[] {
    return this.data.kots || [];
  }

  findKotById(id: string): KotRecord | undefined {
    return (this.data.kots || []).find(k => k.id === id);
  }

  acceptKot(kotId: string, cookId: string, cookName: string): { success: boolean; kot?: KotRecord; alreadyAcceptedBy?: string; error?: string } {
    const kot = this.findKotById(kotId);
    if (!kot) return { success: false, error: "KOT not found" };
    if (kot.status !== "new") {
      return {
        success: false,
        error: `KOT was already claimed by ${kot.accepted_by_name || "another chef"}`,
        alreadyAcceptedBy: kot.accepted_by_name || "Another chef"
      };
    }
    const now = new Date().toISOString();
    kot.status = "preparing";
    kot.accepted_by = cookId;
    kot.accepted_by_name = cookName;
    kot.accepted_at = now;

    // Advance order to preparing if currently placed
    const order = this.findOrderById(kot.order_id);
    if (order && order.status === "placed") {
      order.status = "preparing";
      order.updated_at = now;
    }
    this.save();
    return { success: true, kot };
  }

  markKotReady(kotId: string): { success: boolean; kot?: KotRecord; order?: OrderRecord; error?: string } {
    const kot = this.findKotById(kotId);
    if (!kot) return { success: false, error: "KOT not found" };
    const now = new Date().toISOString();
    kot.status = "ready";
    kot.ready_at = now;

    const order = this.findOrderById(kot.order_id);
    if (order) {
      order.status = "ready";
      order.ready_at = now;
      order.updated_at = now;
    }
    this.save();
    return { success: true, kot, order };
  }

  delayKot(kotId: string, additionalMinutes: number): { success: boolean; kot?: KotRecord; error?: string } {
    const kot = this.findKotById(kotId);
    if (!kot) return { success: false, error: "KOT not found" };
    kot.estimated_prep_minutes = (kot.estimated_prep_minutes || 15) + additionalMinutes;
    this.save();
    return { success: true, kot };
  }

  rejectKotItem(kotId: string, menuItemId: string, reason: string, cookId: string, cookName: string): { success: boolean; kot?: KotRecord; order?: OrderRecord; menuItem?: MenuItemRecord; error?: string } {
    const kot = this.findKotById(kotId);
    if (!kot) return { success: false, error: "KOT not found" };

    const menuItem = this.findMenuItemById(menuItemId);
    if (menuItem) {
      menuItem.is_sold_out = true;
    }

    const itemInKot = kot.items.find(i => i.menu_item_id === menuItemId);
    if (itemInKot) {
      itemInKot.is_sold_out = true;
    }

    const order = this.findOrderById(kot.order_id);
    if (order) {
      const oi = this.data.orderItems.find(x => x.order_id === order.id && x.menu_item_id === menuItemId);
      if (oi) {
        oi.is_cancelled = true;
        oi.cancelled_reason = reason;
      }
    }
    this.save();
    return { success: true, kot, order, menuItem };
  }

  // --- Housekeeping Operations ---
  getHousekeepingTasks(): HousekeepingTaskRecord[] {
    return this.data.housekeepingTasks || [];
  }

  findHousekeepingTaskById(id: string): HousekeepingTaskRecord | undefined {
    return (this.data.housekeepingTasks || []).find(t => t.id === id);
  }

  createHousekeepingTask(task: Partial<HousekeepingTaskRecord>): HousekeepingTaskRecord {
    const now = new Date().toISOString();
    const newTask: HousekeepingTaskRecord = {
      id: "hkt_" + crypto.randomUUID(),
      room_number: task.room_number || "",
      type: task.type || "guest_request",
      priority: task.priority || "normal",
      needed_by: task.needed_by || null,
      note: task.note || null,
      photo_url: task.photo_url || null,
      checklist: task.checklist || {},
      status: "to_do",
      accepted_by: null,
      accepted_by_name: null,
      started_at: null,
      finished_at: null,
      source: task.source || "staff",
      created_at: now,
      updated_at: now
    };
    if (!this.data.housekeepingTasks) this.data.housekeepingTasks = [];
    this.data.housekeepingTasks.push(newTask);
    this.save();
    return newTask;
  }

  acceptHousekeepingTask(taskId: string, staffId: string, staffName: string): { success: boolean; task?: HousekeepingTaskRecord; alreadyAcceptedBy?: string; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found" };
    if (task.status !== "to_do") {
      return {
        success: false,
        error: `Task was already claimed by ${task.accepted_by_name || "another staff member"}`,
        alreadyAcceptedBy: task.accepted_by_name || "Another staff member"
      };
    }
    const now = new Date().toISOString();
    task.accepted_by = staffId;
    task.accepted_by_name = staffName;
    task.updated_at = now;
    this.save();
    return { success: true, task };
  }

  startHousekeepingTask(taskId: string): { success: boolean; task?: HousekeepingTaskRecord; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found" };
    const now = new Date().toISOString();
    task.status = "in_progress";
    task.started_at = now;
    task.updated_at = now;
    this.save();
    return { success: true, task };
  }

  completeHousekeepingTask(taskId: string, staffId: string, checklist?: Record<string, boolean>): { success: boolean; task?: HousekeepingTaskRecord; roomAvailable: boolean; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found", roomAvailable: false };
    const now = new Date().toISOString();
    task.status = "done";
    task.finished_at = now;
    task.updated_at = now;
    if (checklist) {
      task.checklist = checklist;
    }

    let roomAvailable = false;
    const room = this.findRoomByNumber(task.room_number);
    // Only transition room to available if it was dirty!
    if (room && room.status === "dirty") {
      room.status = "available";
      room.updated_at = now;
      roomAvailable = true;
      this.data.roomStatusHistory.push({
        id: "rsh_" + crypto.randomUUID(),
        room_id: room.id,
        from_status: "dirty",
        to_status: "available",
        changed_by: staffId,
        reason: `Cleaned and marked ready by housekeeping (Task: ${task.type})`,
        created_at: now
      });
    }

    this.save();
    return { success: true, task, roomAvailable };
  }

  assignHousekeepingTask(taskId: string, staffId: string, staffName: string): { success: boolean; task?: HousekeepingTaskRecord; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found" };
    const now = new Date().toISOString();
    task.accepted_by = staffId;
    task.accepted_by_name = staffName;
    task.updated_at = now;
    this.save();
    return { success: true, task };
  }

  inspectHousekeepingTask(taskId: string, managerId: string, managerName: string, status: "approved" | "reclean_needed", notes?: string): { success: boolean; task?: HousekeepingTaskRecord; error?: string } {
    const task = this.findHousekeepingTaskById(taskId);
    if (!task) return { success: false, error: "Task not found" };
    const now = new Date().toISOString();
    task.inspected_by = managerId;
    task.inspected_by_name = managerName;
    task.inspection_status = status;
    task.inspected_at = now;
    task.inspection_notes = notes || null;
    if (status === "reclean_needed") {
      task.status = "to_do";
      task.priority = "priority";
      const room = this.findRoomByNumber(task.room_number);
      if (room && room.status === "available") {
        room.status = "dirty";
        room.updated_at = now;
      }
    }
    task.updated_at = now;
    this.save();
    return { success: true, task };
  }

  getHousekeepingSummary(): {
    dirtyRoomsCount: number;
    pendingTasksCount: number;
    inProgressCount: number;
    completedTodayCount: number;
    priorityCheckoutCount: number;
  } {
    const rooms = this.getRooms();
    const tasks = this.getHousekeepingTasks();
    const today = new Date().toISOString().split("T")[0];

    const dirtyRoomsCount = rooms.filter(r => r.status === "dirty").length;
    const pendingTasksCount = tasks.filter(t => t.status === "to_do").length;
    const inProgressCount = tasks.filter(t => t.status === "in_progress").length;
    const completedTodayCount = tasks.filter(t => t.status === "done" && t.finished_at && t.finished_at.startsWith(today)).length;
    const priorityCheckoutCount = tasks.filter(t => t.status !== "done" && t.type === "checkout_clean" && (t.priority === "priority" || t.priority === "emergency")).length;

    return {
      dirtyRoomsCount,
      pendingTasksCount,
      inProgressCount,
      completedTodayCount,
      priorityCheckoutCount
    };
  }

  // --- Staff Shift Management ---
  getStaffShifts(): StaffShiftRecord[] {
    return this.data.staffShifts || [];
  }

  getStaffShift(userId: string): StaffShiftRecord {
    if (!this.data.staffShifts) this.data.staffShifts = [];
    let shift = this.data.staffShifts.find(s => s.user_id === userId);
    if (!shift) {
      shift = {
        user_id: userId,
        on_duty: true, // Default to on duty
        last_toggled_at: new Date().toISOString()
      };
      this.data.staffShifts.push(shift);
      this.save();
    }
    return shift;
  }

  toggleStaffShift(userId: string, onDuty?: boolean): StaffShiftRecord {
    const shift = this.getStaffShift(userId);
    shift.on_duty = onDuty !== undefined ? onDuty : !shift.on_duty;
    shift.last_toggled_at = new Date().toISOString();
    this.save();
    return shift;
  }

  createOrder(
    payload: CreateOrderPayload,
    staffUserId?: string,
    source: "waiter" | "reception" | "guest_portal" = "waiter"
  ): { order: OrderRecord; items: OrderItemRecord[]; kot?: KotRecord; isAppended?: boolean } {
    let stay: StayRecord | undefined;
    let room: RoomRecord | undefined;
    let table: RestaurantTableRecord | undefined;
    const staffUser = staffUserId ? this.findUserById(staffUserId) : undefined;
    const placedByName = staffUser?.full_name || (source === "waiter" ? "Waiter" : "Staff");

    if (payload.targetType === "room") {
      if (!payload.roomNumber) {
        throw new Error("Room number is required for room-bill orders.");
      }
      room = this.findRoomByNumber(payload.roomNumber);
      if (!room || room.status !== "occupied") {
        throw new Error(`Room ${payload.roomNumber} is not currently occupied.`);
      }
      stay = this.findActiveStayByRoomNumber(payload.roomNumber);
      if (!stay) {
        throw new Error(`No active stay found for Room ${payload.roomNumber}.`);
      }
    } else if (payload.targetType === "table") {
      if (!payload.tableNumber) {
        throw new Error("Table number is required for dine-in table orders.");
      }
      table = this.findTableByNumber(payload.tableNumber);
      if (!table) {
        throw new Error(`Table ${payload.tableNumber} does not exist.`);
      }
    }

    if (!payload.items || payload.items.length === 0) {
      throw new Error("Order must contain at least one item.");
    }

    const now = new Date().toISOString();

    // Check if adding to an existing open table order
    if (payload.targetType === "table" && table) {
      const existingOrder = this.data.orders.find(o =>
        o.target_type === "table" &&
        o.table_number === table.table_number &&
        ["placed", "preparing", "ready"].includes(o.status)
      );

      if (existingOrder) {
        // Append items to existing order
        let appendedSubtotal = 0;
        const newOrderItems: OrderItemRecord[] = [];
        const kotItems: KotRecord["items"] = [];

        for (const itemInput of payload.items) {
          const menuItem = this.findMenuItemById(itemInput.menuItemId);
          if (!menuItem) throw new Error(`Menu item ${itemInput.menuItemId} does not exist.`);
          if (menuItem.is_sold_out) throw new Error(`Item "${menuItem.name}" is currently sold out.`);

          const totalItemPaise = menuItem.price_paise * itemInput.quantity;
          appendedSubtotal += totalItemPaise;

          const oiRecord: OrderItemRecord = {
            id: "oi_" + crypto.randomUUID(),
            order_id: existingOrder.id,
            menu_item_id: menuItem.id,
            item_name: menuItem.name,
            unit_price_paise: menuItem.price_paise,
            tax_percent: menuItem.tax_percent,
            quantity: itemInput.quantity,
            total_paise: totalItemPaise,
            modifiers: itemInput.modifiers,
            notes: itemInput.notes
          };
          newOrderItems.push(oiRecord);
          kotItems.push({
            menu_item_id: menuItem.id,
            item_name: menuItem.name,
            quantity: itemInput.quantity,
            modifiers: itemInput.modifiers,
            notes: itemInput.notes
          });
        }

        const appendedTax = Math.round(appendedSubtotal * 0.05);
        existingOrder.subtotal_paise += appendedSubtotal;
        existingOrder.tax_paise += appendedTax;
        existingOrder.total_paise += (appendedSubtotal + appendedTax);
        existingOrder.updated_at = now;

        this.data.orderItems.push(...newOrderItems);

        // Sequence number for appended KOT
        const existingKotsCount = (this.data.kots || []).filter(k => k.order_id === existingOrder.id).length;
        const kotSeq = existingKotsCount + 1;
        const kotNumber = `${existingOrder.order_number}-${kotSeq}`;

        const kot: KotRecord = {
          id: "kot_" + crypto.randomUUID(),
          order_id: existingOrder.id,
          kot_number: kotNumber,
          sequence: kotSeq,
          target_type: "table",
          table_number: table.table_number,
          source,
          placed_by: staffUserId || null,
          placed_by_name: placedByName,
          items: kotItems,
          status: "new",
          estimated_prep_minutes: 15,
          created_at: now
        };
        if (!this.data.kots) this.data.kots = [];
        this.data.kots.push(kot);

        this.save();
        return { order: existingOrder, items: newOrderItems, kot, isAppended: true };
      }
    }

    const todayStr = now.split("T")[0].replace(/-/g, "");
    this.orderSequence += 1;
    const orderNumber = `KOT-${todayStr}-${String(this.orderSequence).padStart(3, "0")}`;
    const orderId = "ord_" + crypto.randomUUID();

    let subtotalPaise = 0;
    const orderItemsToInsert: OrderItemRecord[] = [];
    const kotItems: KotRecord["items"] = [];

    // Calculate items with strict price snapshotting
    for (const itemInput of payload.items) {
      const menuItem = this.findMenuItemById(itemInput.menuItemId);
      if (!menuItem) {
        throw new Error(`Menu item ${itemInput.menuItemId} does not exist.`);
      }
      if (menuItem.is_sold_out) {
        throw new Error(`Item "${menuItem.name}" is currently sold out.`);
      }

      const totalItemPaise = menuItem.price_paise * itemInput.quantity;
      subtotalPaise += totalItemPaise;

      orderItemsToInsert.push({
        id: "oi_" + crypto.randomUUID(),
        order_id: orderId,
        menu_item_id: menuItem.id,
        item_name: menuItem.name,
        unit_price_paise: menuItem.price_paise,
        tax_percent: menuItem.tax_percent,
        quantity: itemInput.quantity,
        total_paise: totalItemPaise,
        modifiers: itemInput.modifiers,
        notes: itemInput.notes
      });

      kotItems.push({
        menu_item_id: menuItem.id,
        item_name: menuItem.name,
        quantity: itemInput.quantity,
        modifiers: itemInput.modifiers,
        notes: itemInput.notes
      });
    }

    const taxPaise = Math.round(subtotalPaise * 0.05); // 5% Food GST
    const totalPaise = subtotalPaise + taxPaise;

    let paymentStatus: OrderRecord["payment_status"] = "pending";
    if (payload.paymentMethod === "room_bill") paymentStatus = "charged_to_room";
    else if (payload.paymentMethod === "cash") paymentStatus = "paid_cash";
    else if (payload.paymentMethod === "upi") paymentStatus = "paid_upi";

    const isPendingApproval = source === "guest_portal" && payload.paymentMethod === "room_bill";

    let guestName = "Takeaway";
    if (stay) {
      const gb = this.data.groupBookings.find(g => g.id === stay!.group_booking_id);
      const lg = gb ? this.findGuestById(gb.lead_guest_id) : undefined;
      guestName = lg?.full_name || "Checked-in Guest";
    } else if (payload.targetType === "table") {
      guestName = `Table ${payload.tableNumber}`;
    }

    const orderRecord: OrderRecord = {
      id: orderId,
      order_number: orderNumber,
      source,
      target_type: payload.targetType,
      room_id: room?.id || null,
      stay_id: stay?.id || null,
      room_number: payload.roomNumber || null,
      table_id: table?.id || null,
      table_number: payload.tableNumber || null,
      guest_name: guestName,
      placed_by: staffUserId || null,
      placed_by_name: placedByName,
      status: isPendingApproval ? "pending_approval" : "placed",
      approval_status: isPendingApproval ? "pending" : "approved",
      approved_by: isPendingApproval ? null : (staffUserId || "System"),
      approved_at: isPendingApproval ? null : now,
      subtotal_paise: subtotalPaise,
      tax_paise: taxPaise,
      total_paise: totalPaise,
      payment_status: paymentStatus,
      notes: payload.notes || null,
      created_by: staffUserId || null,
      created_at: now,
      updated_at: now
    };

    this.data.orders.push(orderRecord);
    this.data.orderItems.push(...orderItemsToInsert);

    // If target is table, mark table busy
    if (table) {
      table.status = "busy";
      table.current_order_id = orderId;
      table.updated_at = now;
    }

    // Create KOT
    const kot: KotRecord = {
      id: "kot_" + crypto.randomUUID(),
      order_id: orderId,
      kot_number: `${orderNumber}-1`,
      sequence: 1,
      target_type: payload.targetType,
      room_number: payload.roomNumber || null,
      table_number: payload.tableNumber || null,
      source,
      placed_by: staffUserId || null,
      placed_by_name: placedByName,
      items: kotItems,
      status: "new",
      estimated_prep_minutes: 15,
      created_at: now
    };
    if (!this.data.kots) this.data.kots = [];
    this.data.kots.push(kot);

    // If charged to room and already approved, post to stay folio immediately in the same transaction
    if (payload.targetType === "room" && stay && !isPendingApproval) {
      for (const oi of orderItemsToInsert) {
        this.data.folioCharges.push({
          id: "fc_" + crypto.randomUUID(),
          stay_id: stay.id,
          order_id: orderId,
          description: `${oi.item_name} (${orderNumber})`,
          category: "Food",
          quantity: oi.quantity,
          unit_rate_paise: oi.unit_price_paise,
          tax_percent: oi.tax_percent,
          total_paise: oi.total_paise,
          created_at: now
        });
      }
    }

    this.save();
    return { order: orderRecord, items: orderItemsToInsert, kot };
  }

    this.save();
    return true;
  }

  updateMenuItem(id: string, updates: Partial<MenuItemRecord>): MenuItemRecord | null {
    const item = this.findMenuItemById(id);
    if (!item) return null;
    if (updates.name !== undefined) item.name = updates.name;
    if (updates.category_id !== undefined) item.category_id = updates.category_id;
    if (updates.price_paise !== undefined) item.price_paise = Number(updates.price_paise);
    if (updates.tax_percent !== undefined) item.tax_percent = Number(updates.tax_percent);
    if (updates.is_veg !== undefined) item.is_veg = Boolean(updates.is_veg);
    if (updates.is_sold_out !== undefined) item.is_sold_out = Boolean(updates.is_sold_out);
    if (updates.prep_time_minutes !== undefined) item.prep_time_minutes = Number(updates.prep_time_minutes);
    this.save();
    return item;
  }

  deleteMenuItem(id: string): boolean {
    const idx = this.data.menuItems.findIndex(m => m.id === id);
    if (idx === -1) return false;
    this.data.menuItems.splice(idx, 1);
    this.save();
    return true;
  }

  addRestaurantTable(tableNumber: string, capacity = 4): RestaurantTableRecord {
    this.ensureTables();
    const existing = this.findTableByNumber(tableNumber);
    if (existing) return existing;
    const newTbl: RestaurantTableRecord = {
      id: `tbl_${Date.now()}_${tableNumber}`,
      table_number: String(tableNumber),
      capacity,
      status: "free",
      current_order_id: null,
      updated_at: new Date().toISOString()
    };
    this.data.restaurantTables.push(newTbl);
    this.save();
    return newTbl;
  }

  getDailySalesSummary(targetDate?: string) {
    const dateStr = targetDate || new Date().toISOString().split("T")[0];
    const orders = this.getOrders().filter(o => o.created_at.startsWith(dateStr));
    const items = this.getMenuItems();
    const categories = this.getMenuCategories();
    const catMap = new Map(categories.map(c => [c.id, c.name]));
    const itemMap = new Map(items.map(i => [i.id, i]));

    let totalRevenuePaise = 0;
    let tableOrdersCount = 0;
    let tableRevenuePaise = 0;
    let roomOrdersCount = 0;
    let roomRevenuePaise = 0;
    let takeawayOrdersCount = 0;
    let takeawayRevenuePaise = 0;

    const categoryStats: Record<string, { categoryName: string; totalPaise: number; count: number }> = {};
    for (const c of categories) {
      categoryStats[c.id] = { categoryName: c.name, totalPaise: 0, count: 0 };
    }

    let voidsCount = 0;
    let voidsPaise = 0;

    for (const ord of orders) {
      if (ord.status === "cancelled") {
        voidsCount++;
        voidsPaise += ord.total_paise || 0;
        continue;
      }

      totalRevenuePaise += ord.total_paise || 0;

      if (ord.destination_type === "table") {
        tableOrdersCount++;
        tableRevenuePaise += ord.total_paise || 0;
      } else if (ord.destination_type === "room") {
        roomOrdersCount++;
        roomRevenuePaise += ord.total_paise || 0;
      } else {
        takeawayOrdersCount++;
        takeawayRevenuePaise += ord.total_paise || 0;
      }

      const ordItems = this.getOrderItems(ord.id);
      for (const oi of ordItems) {
        if (oi.is_cancelled) {
          voidsCount++;
          voidsPaise += oi.total_paise || 0;
          continue;
        }
        const m = itemMap.get(oi.menu_item_id);
        const catId = m?.category_id || "other";
        if (!categoryStats[catId]) {
          categoryStats[catId] = { categoryName: catMap.get(catId) || "Other", totalPaise: 0, count: 0 };
        }
        categoryStats[catId].totalPaise += oi.total_paise || 0;
        categoryStats[catId].count += oi.quantity || 1;
      }
    }

    return {
      date: dateStr,
      totalRevenuePaise,
      ordersCount: orders.length,
      activeOrdersCount: orders.filter(o => !["delivered", "cancelled", "settled"].includes(o.status)).length,
      categoryBreakdown: Object.values(categoryStats),
      destinationBreakdown: {
        table: { count: tableOrdersCount, revenuePaise: tableRevenuePaise },
        room: { count: roomOrdersCount, revenuePaise: roomRevenuePaise },
        takeaway: { count: takeawayOrdersCount, revenuePaise: takeawayRevenuePaise }
      },
      voidsAndCancellations: {
        count: voidsCount,
        totalPaise: voidsPaise
      }
    };
  }

  getKotHistory(limit = 50) {
    const kots = this.getKots();
    const sorted = [...kots].reverse().slice(0, limit);
    return sorted.map(k => {
      const order = this.data.orders.find(o => o.id === k.order_id);
      const items = order ? this.getOrderItems(order.id) : [];
      return {
        id: k.id,
        kotNumber: k.kot_number,
        orderId: k.order_id,
        targetType: k.target_type,
        roomNumber: k.room_number,
        tableNumber: k.table_number,
        status: k.status,
        acceptedByName: k.accepted_by_name,
        estimatedPrepMinutes: k.estimated_prep_minutes,
        createdAt: k.created_at,
        acceptedAt: k.accepted_at,
        readyAt: k.ready_at,
        items: items.map(oi => ({
          name: oi.item_name,
          quantity: oi.quantity,
          isCancelled: oi.is_cancelled
        }))
      };
    });
  }