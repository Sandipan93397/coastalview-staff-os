import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { RestaurantTableDTO } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";

export const tablesRouter = Router();

// GET /api/v1/tables — List all 12 tables with status and active order stats
tablesRouter.get("/", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), (_req: Request, res: Response) => {
  const tables = db.getRestaurantTables();
  const allOrders = db.getOrders();

  const result: RestaurantTableDTO[] = tables.map(t => {
    let currentOrderNumber: string | null = null;
    let activeItemsCount = 0;
    let totalPaise = 0;

    if (t.current_order_id) {
      const order = allOrders.find(o => o.id === t.current_order_id && o.status !== "cancelled" && o.status !== "delivered");
      if (order) {
        currentOrderNumber = order.order_number;
        totalPaise = order.total_paise;
        const items = db.getOrderItems(order.id);
        activeItemsCount = items.reduce((sum, i) => sum + i.quantity, 0);
      }
    }

    return {
      id: t.id,
      tableNumber: t.table_number,
      capacity: t.capacity,
      status: t.status,
      currentOrderId: t.current_order_id || null,
      currentOrderNumber,
      activeItemsCount,
      totalPaise,
      updatedAt: t.updated_at
    };
  });

  res.json({ tables: result });
});

// PATCH /api/v1/tables/:tableNumber/status — Update table status (e.g. bill_requested, free)
tablesRouter.patch("/:tableNumber/status", requireAuth, requireRole(["waiter", "reception", "manager", "owner"]), (req: Request, res: Response) => {
  const tableNumber = String(req.params.tableNumber);
  const { status, currentOrderId } = req.body;

  if (!["free", "busy", "bill_requested"].includes(status)) {
    return res.status(400).json({ error: "Invalid table status." });
  }

  const success = db.updateTableStatus(tableNumber, status, currentOrderId);
  if (!success) {
    return res.status(404).json({ error: `Table ${tableNumber} not found.` });
  }

  logAudit({
    userId: req.user?.id,
    action: "table:status_updated",
    entityType: "restaurant_table",
    entityId: tableNumber,
    afterState: { status, currentOrderId },
    ipAddress: req.ip
  });

  res.json({ success: true, tableNumber, status });
});
