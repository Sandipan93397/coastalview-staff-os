import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth } from "../../middleware/auth.js";
import { SettleBillPayload } from "@coastal-view/shared";

export const checkoutRouter = Router();

// 1. Get folio details for a room
checkoutRouter.get("/folio/:roomNumber", requireAuth, (req: Request, res: Response) => {
  const roomNumber = String(req.params.roomNumber);
  const folio = db.getFolioForRoom(roomNumber);
  if (!folio) {
    return res.status(404).json({ error: `No active stay found for Room ${roomNumber}` });
  }

  res.json({
    roomNumber,
    stayId: folio.stay.id,
    guestName: folio.leadGuest?.full_name || "Valued Guest",
    guestMobile: folio.leadGuest?.mobile || "",
    roomType: folio.roomType?.name || "Room",
    checkInDate: folio.stay.check_in_date,
    checkOutDate: folio.stay.check_out_date,
    nights: folio.nights,
    roomChargesPaise: folio.roomChargesPaise,
    bedChargesPaise: folio.bedChargesPaise,
    otherChargesPaise: folio.otherChargesPaise,
    foodOrders: folio.foodOrders,
    foodTotalPaise: folio.foodTotalPaise,
    extraFolio: folio.extraFolio,
    subtotalPaise: folio.subtotalPaise,
    cgstPaise: folio.cgstPaise,
    sgstPaise: folio.sgstPaise,
    totalGstPaise: folio.totalGstPaise,
    advancePaidPaise: folio.advancePaidPaise,
    balanceDuePaise: folio.balanceDuePaise
  });
});

// 2. Settle bill and generate GST tax invoice
checkoutRouter.post("/settle", requireAuth, (req: Request, res: Response) => {
  const payload: SettleBillPayload = req.body;
  const staffUserId = (req as any).user?.id || "usr_reception";

  if (!payload.stayId) {
    return res.status(400).json({ error: "stayId is required for settlement" });
  }

  try {
    const invoice = db.settleFolio(payload, staffUserId);
    res.status(201).json({
      success: true,
      invoice
    });
  } catch (err: any) {
    console.error("Settlement error:", err);
    res.status(400).json({ error: err.message || "Failed to settle folio and generate invoice" });
  }
});

// 3. Get invoice by ID
checkoutRouter.get("/invoice/:id", (req: Request, res: Response) => {
  const id = String(req.params.id);
  const invoice = db.getInvoiceById(id) || db.getInvoiceByNumber(id);
  if (!invoice) {
    return res.status(404).json({ error: "Invoice not found" });
  }
  res.json({ invoice });
});

// 4. List all invoices
checkoutRouter.get("/invoices", requireAuth, (req: Request, res: Response) => {
  const invoices = db.getInvoices();
  res.json({ invoices });
});
