import { Router, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { PrintFormat } from "@coastal-view/shared";
import { calculateGroupPricing } from "./group-bookings.pricing.js";
import {
  addGroupRoom,
  autoPickRooms,
  cancelGroupBooking,
  checkInGroup,
  checkOutGroup,
  confirmGroupBooking,
  createCompany,
  createGroupBooking,
  createRoomingListToken,
  getGroupBookingDetail,
  getGroupCalendarBars,
  getGroupReports,
  getPublicRoomingListByToken,
  getRoomAvailabilityWithReasons,
  listCompanies,
  listGroupBookings,
  recordGroupPayment,
  removeGroupRoom,
  submitPublicRoomingListByToken,
  updateCompany,
  updateFolioRules,
  upsertGroupGuest
} from "./group-bookings.service.js";
import {
  generateGroupIdCopySheetPdf,
  generateGroupInvoicePdf,
  generateGroupQuotationOrVoucherPdf
} from "./group-bookings.documents.js";

const ALLOWED_ROLES: ("owner" | "manager" | "reception")[] = ["owner", "manager", "reception"];

export const groupBookingsRouter = Router();
export const companiesRouter = Router();
export const publicRoomingListRouter = Router();

// All group booking & company endpoints strictly require Owner, Manager, or Reception
groupBookingsRouter.use(requireAuth, requireRole(ALLOWED_ROLES));
companiesRouter.use(requireAuth, requireRole(ALLOWED_ROLES));

// ------------------------- COMPANIES -------------------------
companiesRouter.get("/", (req: Request, res: Response) => {
  const search = typeof req.query.search === "string" ? req.query.search : undefined;
  res.json({ success: true, companies: listCompanies(search) });
});

companiesRouter.post("/", (req: Request, res: Response) => {
  try {
    const company = createCompany(req.body, (req as any).user?.id);
    res.status(201).json({ success: true, company });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to create company" });
  }
});

companiesRouter.patch("/:id", (req: Request, res: Response) => {
  try {
    const company = updateCompany(String(req.params.id), req.body, (req as any).user?.id);
    res.json({ success: true, company });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to update company" });
  }
});

// ------------------------- AVAILABILITY & PRICING -------------------------
groupBookingsRouter.get("/availability", (req: Request, res: Response) => {
  const checkInDate = String(req.query.checkInDate || "").slice(0, 10);
  const checkOutDate = String(req.query.checkOutDate || "").slice(0, 10);
  if (!checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "checkInDate and checkOutDate are required" });
  }
  res.json({ success: true, rooms: getRoomAvailabilityWithReasons(checkInDate, checkOutDate) });
});

groupBookingsRouter.post("/auto-pick", (req: Request, res: Response) => {
  try {
    const result = autoPickRooms(req.body);
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Auto-pick failed" });
  }
});

groupBookingsRouter.post("/price-preview", (req: Request, res: Response) => {
  try {
    const summary = calculateGroupPricing(req.body);
    res.json({ success: true, summary });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to calculate price summary" });
  }
});

groupBookingsRouter.get("/calendar-bars", (req: Request, res: Response) => {
  const startDate = String(req.query.startDate || "2020-01-01").slice(0, 10);
  const endDate = String(req.query.endDate || "2099-12-31").slice(0, 10);
  res.json({ success: true, bars: getGroupCalendarBars(startDate, endDate) });
});

groupBookingsRouter.get("/reports", (_req: Request, res: Response) => {
  res.json({ success: true, report: getGroupReports() });
});

// ------------------------- GROUP CRUD & ACTIONS -------------------------
groupBookingsRouter.get("/", (req: Request, res: Response) => {
  const list = listGroupBookings({
    search: typeof req.query.search === "string" ? req.query.search : undefined,
    status: typeof req.query.status === "string" ? req.query.status : undefined,
    startDate: typeof req.query.startDate === "string" ? req.query.startDate : undefined,
    endDate: typeof req.query.endDate === "string" ? req.query.endDate : undefined,
    billToType: typeof req.query.billToType === "string" ? req.query.billToType : undefined
  });
  res.json({ success: true, groups: list });
});

groupBookingsRouter.post("/", (req: Request, res: Response) => {
  try {
    const detail = createGroupBooking(req.body, (req as any).user?.id);
    res.status(201).json({ success: true, ...detail });
  } catch (err: any) {
    const status = String(err.message || "").includes("not available") ? 409 : 400;
    res.status(status).json({ error: err.message || "Failed to create group booking" });
  }
});

groupBookingsRouter.get("/:id", (req: Request, res: Response) => {
  try {
    const detail = getGroupBookingDetail(String(req.params.id));
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(404).json({ error: err.message || "Group booking not found" });
  }
});

groupBookingsRouter.post("/:id/confirm", (req: Request, res: Response) => {
  try {
    const detail = confirmGroupBooking(String(req.params.id), (req as any).user?.id, req.body?.reason);
    res.json({ success: true, ...detail });
  } catch (err: any) {
    const status = String(err.message || "").includes("no longer available") ? 409 : 400;
    res.status(status).json({ error: err.message || "Failed to confirm group booking" });
  }
});

groupBookingsRouter.post("/:id/cancel", (req: Request, res: Response) => {
  try {
    const detail = cancelGroupBooking(String(req.params.id), req.body?.reason, (req as any).user?.id);
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to cancel group booking" });
  }
});

groupBookingsRouter.post("/:id/rooms", (req: Request, res: Response) => {
  try {
    const detail = addGroupRoom(String(req.params.id), req.body, (req as any).user?.id);
    res.status(201).json({ success: true, ...detail });
  } catch (err: any) {
    const status = String(err.message || "").includes("not available") ? 409 : 400;
    res.status(status).json({ error: err.message || "Failed to add room to group" });
  }
});

groupBookingsRouter.delete("/:id/rooms/:roomLineId", (req: Request, res: Response) => {
  try {
    const detail = removeGroupRoom(
      String(req.params.id),
      String(req.params.roomLineId),
      req.body?.reason || "Removed from group",
      (req as any).user?.id
    );
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to remove room" });
  }
});

groupBookingsRouter.post("/:id/guests", (req: Request, res: Response) => {
  try {
    const detail = upsertGroupGuest(String(req.params.id), req.body, (req as any).user?.id);
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to save guest" });
  }
});

groupBookingsRouter.post("/:id/rooming-link", (req: Request, res: Response) => {
  try {
    const link = createRoomingListToken(String(req.params.id), (req as any).user?.id);
    res.json({ success: true, ...link });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to generate rooming link" });
  }
});

groupBookingsRouter.post("/:id/check-in", (req: Request, res: Response) => {
  try {
    const detail = checkInGroup(String(req.params.id), req.body || {}, (req as any).user?.id);
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Group check-in failed" });
  }
});

groupBookingsRouter.post("/:id/payments", (req: Request, res: Response) => {
  try {
    const result = recordGroupPayment(String(req.params.id), req.body, (req as any).user?.id);
    res.status(201).json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Payment recording failed" });
  }
});

groupBookingsRouter.post("/:id/folio-rules", (req: Request, res: Response) => {
  try {
    const detail = updateFolioRules(String(req.params.id), req.body, (req as any).user?.id);
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to update folio rules" });
  }
});

groupBookingsRouter.post("/:id/check-out", (req: Request, res: Response) => {
  try {
    const userRole = (req as any).user?.role;
    const result = checkOutGroup(
      String(req.params.id),
      { ...req.body, userRole },
      (req as any).user?.id
    );
    res.status(201).json({ success: true, ...result });
  } catch (err: any) {
    const status = String(err.message || "").includes("restricted to Owner and Manager") ? 403 : 400;
    res.status(status).json({ error: err.message || "Group check-out failed" });
  }
});

// ------------------------- DOCUMENTS (PDF) -------------------------
groupBookingsRouter.get("/:id/documents/:docType", async (req: Request, res: Response) => {
  try {
    const groupId = String(req.params.id);
    const docType = String(req.params.docType);
    const format = ((req.query.format as string) || "a4") as PrintFormat;

    if (docType === "gst_invoice") {
      const { buffer, filename } = await generateGroupInvoicePdf(groupId, {
        invoiceId: typeof req.query.invoiceId === "string" ? req.query.invoiceId : undefined,
        format,
        isDuplicate: req.query.duplicate === "true"
      });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
      return res.send(buffer);
    }

    if (docType === "id_copy_sheet") {
      const unmask = req.query.unmask === "true";
      const reason = typeof req.query.reason === "string" ? req.query.reason : undefined;
      if (unmask && !["owner", "manager"].includes(String((req as any).user?.role || "").toLowerCase())) {
        return res.status(403).json({ error: "Unmasked ID Copy Sheet requires Owner or Manager role." });
      }
      const { buffer, filename } = await generateGroupIdCopySheetPdf(
        groupId,
        { unmask, reason },
        (req as any).user?.id
      );
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
      return res.send(buffer);
    }

    if (["quotation", "confirmation_voucher", "advance_receipt", "grc_sheet"].includes(docType)) {
      const { buffer, filename } = await generateGroupQuotationOrVoucherPdf(
        groupId,
        docType as any,
        format
      );
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
      return res.send(buffer);
    }

    return res.status(400).json({ error: `Unsupported document type '${docType}'` });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to generate document" });
  }
});

// ------------------------- PUBLIC PRE-ARRIVAL ROOMING LIST -------------------------
// Rate-limited by token/global bucket — never identifies guests by IP address
const roomingLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: req => String(req.params.token || "global"),
  standardHeaders: true,
  legacyHeaders: false
});

publicRoomingListRouter.get("/:token", roomingLimiter, (req: Request, res: Response) => {
  try {
    const data = getPublicRoomingListByToken(String(req.params.token));
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(404).json({ error: err.message || "Invalid rooming list link" });
  }
});

publicRoomingListRouter.post("/:token", roomingLimiter, (req: Request, res: Response) => {
  try {
    const data = submitPublicRoomingListByToken(String(req.params.token), req.body?.guests || []);
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to submit rooming list" });
  }
});
