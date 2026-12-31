import { Router, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { db } from "../../db/client.js";
import { flushPostgresWrites } from "../../db/pg-store.js";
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
  deleteGroupBooking,
  getGroupBookingDetail,
  getGroupCalendarBars,
  getGroupReports,
  getPublicRoomingListByToken,
  getRoomAvailabilityWithReasons,
  listCompanies,
  listGroupBookings,
  recordGroupPayment,
  removeGroupGuest,
  removeGroupRoom,
  submitPublicRoomingListByToken,
  updateCompany,
  updateFolioRules,
  updateGroupBooking,
  upsertGroupGuest
} from "./group-bookings.service.js";
import {
  generateGroupIdCopySheetPdf,
  generateGroupInvoicePdf,
  generateGroupQuotationOrVoucherPdf
} from "./group-bookings.documents.js";
import {
  cancelGroupMeal,
  createGroupMeal,
  deleteGroupMeal,
  getKitchenUpcomingGroupMeals,
  listGroupMeals,
  listSetMenus,
  markGroupMealServed,
  processDueGroupMealTickets,
  tagWalkUpOrderToGroup,
  updateGroupMealAfterTicket,
  upsertSetMenu
} from "./group-food.service.js";
import {
  addGroupService,
  getGroupItinerary,
  listGroupServices,
  listServiceCatalogue,
  updateGroupServiceStatus,
  upsertServiceCatalogueItem
} from "./group-services.service.js";
import {
  checkInGroupMembers,
  createMemberUploadLink,
  getMemberUploadByToken,
  listGroupMembers,
  uploadMemberDocument,
  upsertGroupMember,
  verifyMemberDocument
} from "./group-members.service.js";
import {
  generateImprovedGroupInvoicePdf,
  generatePublicSharedInvoicePdf,
  getPublicInvoiceVerificationData
} from "./group-invoice-v2.service.js";

const ALLOWED_ROLES: ("owner" | "manager" | "reception")[] = ["owner", "manager", "reception"];

export const groupBookingsRouter = Router();
export const companiesRouter = Router();
export const publicRoomingListRouter = Router();
export const kitchenGroupMealsRouter = Router();
export const publicVerifyInvoiceRouter = Router();
export const publicMemberUploadRouter = Router();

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
  const checkInTime = req.query.checkInTime ? String(req.query.checkInTime) : undefined;
  const checkOutTime = req.query.checkOutTime ? String(req.query.checkOutTime) : undefined;
  const excludeReservationId = req.query.excludeReservationId ? String(req.query.excludeReservationId) : undefined;
  const excludeGroupBookingId = req.query.excludeGroupBookingId ? String(req.query.excludeGroupBookingId) : undefined;
  if (!checkInDate || !checkOutDate) {
    return res.status(400).json({ error: "checkInDate and checkOutDate are required" });
  }
  res.json({
    success: true,
    rooms: getRoomAvailabilityWithReasons(checkInDate, checkOutDate, excludeReservationId, {
      checkInTime,
      checkOutTime,
      excludeGroupBookingId
    })
  });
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

// ------------------------- V2 SET MENUS & SERVICE CATALOGUE -------------------------
groupBookingsRouter.get("/catalogue/set-menus", (_req: Request, res: Response) => {
  res.json({ success: true, setMenus: listSetMenus() });
});

groupBookingsRouter.post("/catalogue/set-menus", requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  try {
    const setMenu = upsertSetMenu(req.body, (req as any).user?.id);
    res.status(201).json({ success: true, setMenu });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.get("/catalogue/services", (_req: Request, res: Response) => {
  res.json({ success: true, services: listServiceCatalogue() });
});

groupBookingsRouter.post("/catalogue/services", requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  try {
    const service = upsertServiceCatalogueItem(req.body, (req as any).user?.id);
    res.status(201).json({ success: true, service });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.post("/scheduler/process-due-meals", (_req: Request, res: Response) => {
  const created = processDueGroupMealTickets();
  res.json({ success: true, created });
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

groupBookingsRouter.post("/", async (req: Request, res: Response) => {
  try {
    const detail = createGroupBooking(req.body, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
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

groupBookingsRouter.patch("/:id", async (req: Request, res: Response) => {
  try {
    const detail = updateGroupBooking(String(req.params.id), req.body || {}, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...detail });
  } catch (err: any) {
    const msg = String(err.message || "Failed to update group booking");
    const status = msg.toLowerCase().includes("not available") || msg.toLowerCase().includes("already") ? 409 : 400;
    res.status(status).json({ error: msg });
  }
});

groupBookingsRouter.post("/:id/confirm", async (req: Request, res: Response) => {
  try {
    const detail = confirmGroupBooking(String(req.params.id), (req as any).user?.id, req.body?.reason);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...detail });
  } catch (err: any) {
    const status = String(err.message || "").includes("no longer available") ? 409 : 400;
    res.status(status).json({ error: err.message || "Failed to confirm group booking" });
  }
});

groupBookingsRouter.post("/:id/cancel", async (req: Request, res: Response) => {
  try {
    const detail = cancelGroupBooking(String(req.params.id), req.body?.reason, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to cancel group booking" });
  }
});

groupBookingsRouter.delete("/:id", async (req: Request, res: Response) => {
  try {
    const result = deleteGroupBooking(String(req.params.id), (req as any).user?.id, req.body?.reason);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json(result);
  } catch (err: any) {
    const msg = err?.message || "Failed to delete group booking";
    const status = msg.toLowerCase().includes("not found") ? 404 : 400;
    res.status(status).json({ error: msg });
  }
});

groupBookingsRouter.post("/:id/rooms", async (req: Request, res: Response) => {
  try {
    const detail = addGroupRoom(String(req.params.id), req.body, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.status(201).json({ success: true, ...detail });
  } catch (err: any) {
    const msg = String(err.message || "");
    const status = msg.includes("not available") || msg.includes("already added") ? 409 : 400;
    res.status(status).json({ error: msg || "Failed to add room to group" });
  }
});

groupBookingsRouter.delete("/:id/rooms/:roomLineId", async (req: Request, res: Response) => {
  try {
    const detail = removeGroupRoom(
      String(req.params.id),
      String(req.params.roomLineId),
      req.body?.reason || "Removed from group",
      (req as any).user?.id
    );
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to remove room" });
  }
});

groupBookingsRouter.post("/:id/guests", async (req: Request, res: Response) => {
  try {
    const detail = upsertGroupGuest(String(req.params.id), req.body, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to save guest" });
  }
});

groupBookingsRouter.delete("/:id/guests/:guestId", async (req: Request, res: Response) => {
  try {
    const detail = removeGroupGuest(String(req.params.id), String(req.params.guestId), (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to remove guest" });
  }
});

groupBookingsRouter.post("/:id/rooming-link", async (req: Request, res: Response) => {
  try {
    const link = createRoomingListToken(String(req.params.id), (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...link });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to generate rooming link" });
  }
});

groupBookingsRouter.post("/:id/check-in", async (req: Request, res: Response) => {
  try {
    const detail = checkInGroup(String(req.params.id), req.body || {}, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Group check-in failed" });
  }
});

groupBookingsRouter.post("/:id/payments", async (req: Request, res: Response) => {
  try {
    const result = recordGroupPayment(String(req.params.id), req.body, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.status(201).json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Payment recording failed" });
  }
});

groupBookingsRouter.post("/:id/folio-rules", async (req: Request, res: Response) => {
  try {
    const detail = updateFolioRules(String(req.params.id), req.body, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...detail });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to update folio rules" });
  }
});

groupBookingsRouter.post("/:id/check-out", async (req: Request, res: Response) => {
  try {
    const userRole = (req as any).user?.role;
    const result = checkOutGroup(
      String(req.params.id),
      { ...req.body, userRole },
      (req as any).user?.id
    );
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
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
      const useV2 = req.query.v2 !== "false";
      if (useV2) {
        const { buffer, filename } = await generateImprovedGroupInvoicePdf(groupId, {
          invoiceId: typeof req.query.invoiceId === "string" ? req.query.invoiceId : undefined,
          format,
          mode: req.query.mode === "compact" ? "compact" : "detailed",
          isDuplicate: req.query.duplicate === "true",
          includeRoomingAnnexure: req.query.roomingAnnexure === "true",
          includeStatementAnnexure: req.query.statementAnnexure === "true"
        });
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
        return res.send(buffer);
      }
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

publicRoomingListRouter.post("/:token", roomingLimiter, async (req: Request, res: Response) => {
  try {
    const data = submitPublicRoomingListByToken(String(req.params.token), req.body?.guests || []);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to submit rooming list" });
  }
});

// ------------------------- V2 GROUP FOOD, SERVICES, MEMBERS & VERIFY -------------------------
groupBookingsRouter.get("/:id/meals", (req: Request, res: Response) => {
  res.json({ success: true, meals: listGroupMeals(String(req.params.id)) });
});

groupBookingsRouter.post("/:id/meals", async (req: Request, res: Response) => {
  try {
    const meal = createGroupMeal(String(req.params.id), req.body, (req as any).user?.id, (req as any).user?.role);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.status(201).json({ success: true, meal });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.patch("/:id/meals/:mealId", async (req: Request, res: Response) => {
  try {
    const meal = updateGroupMealAfterTicket(String(req.params.id), String(req.params.mealId), req.body, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, meal });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.post("/:id/meals/:mealId/serve", async (req: Request, res: Response) => {
  try {
    const meal = markGroupMealServed(String(req.params.id), String(req.params.mealId), (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, meal });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.post("/:id/meals/:mealId/cancel", async (req: Request, res: Response) => {
  try {
    const meal = cancelGroupMeal(String(req.params.id), String(req.params.mealId), req.body?.reason, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, meal });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.delete("/:id/meals/:mealId", async (req: Request, res: Response) => {
  try {
    const result = deleteGroupMeal(String(req.params.id), String(req.params.mealId), (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.post("/:id/walkup-orders", async (req: Request, res: Response) => {
  try {
    const order = tagWalkUpOrderToGroup(String(req.params.id), req.body, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, order });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.get("/:id/services", (req: Request, res: Response) => {
  res.json({ success: true, services: listGroupServices(String(req.params.id)) });
});

groupBookingsRouter.post("/:id/services", async (req: Request, res: Response) => {
  try {
    const service = addGroupService(String(req.params.id), req.body, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.status(201).json({ success: true, service });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.patch("/:id/services/:serviceId/status", async (req: Request, res: Response) => {
  try {
    const service = updateGroupServiceStatus(String(req.params.id), String(req.params.serviceId), req.body?.status, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, service });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.get("/:id/itinerary", (req: Request, res: Response) => {
  try {
    res.json({ success: true, itinerary: getGroupItinerary(String(req.params.id)) });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.get("/:id/members", (req: Request, res: Response) => {
  try {
    res.json({ success: true, ...listGroupMembers(String(req.params.id)) });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});

groupBookingsRouter.post("/:id/members", async (req: Request, res: Response) => {
  try {
    const member = upsertGroupMember(String(req.params.id), req.body, (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.status(201).json({ success: true, member });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.post("/:id/members/:memberId/documents", async (req: Request, res: Response) => {
  try {
    const doc = uploadMemberDocument(String(req.params.id), String(req.params.memberId), req.body, (req as any).user?.id, false);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.status(201).json({ success: true, document: doc });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.post("/:id/members/:memberId/verify", async (req: Request, res: Response) => {
  try {
    const member = verifyMemberDocument(
      String(req.params.id),
      String(req.params.memberId),
      req.body?.decision || "verified",
      (req as any).user?.id,
      req.body?.reason
    );
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, member });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.post("/:id/members/check-in", async (req: Request, res: Response) => {
  try {
    const result = checkInGroupMembers(String(req.params.id), req.body || {}, (req as any).user?.id, (req as any).user?.role);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

groupBookingsRouter.post("/:id/members/:memberId/upload-link", async (req: Request, res: Response) => {
  try {
    const link = createMemberUploadLink(String(req.params.id), String(req.params.memberId), (req as any).user?.id);
    await flushPostgresWrites(db, { timeoutMs: 2_500 });
    res.json({ success: true, ...link });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

// Kitchen view of upcoming group meal tickets ONLY (no billing/PII)
kitchenGroupMealsRouter.get("/upcoming", requireAuth, requireRole(["owner", "manager", "cook"]), (_req: Request, res: Response) => {
  res.json({ success: true, meals: getKitchenUpcomingGroupMeals() });
});

// Public rate-limited invoice verification (zero PII unless holding valid signed share token)
const verifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: req => String(req.query.ref || req.params.invoiceNumber || "global"),
  standardHeaders: true,
  legacyHeaders: false
});

publicVerifyInvoiceRouter.get("/pdf", verifyLimiter, async (req: Request, res: Response) => {
  try {
    const ref = typeof req.query.ref === "string" ? req.query.ref : "";
    const token = typeof req.query.t === "string" ? req.query.t : "";
    const format = (["a4", "a5", "80mm"].includes(String(req.query.format)) ? req.query.format : "a4") as PrintFormat;
    const lang = (["en", "hi", "both"].includes(String(req.query.lang)) ? req.query.lang : "en") as "en" | "hi" | "both";
    const { buffer, filename } = await generatePublicSharedInvoicePdf(ref, token, { format, lang });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err: any) {
    res.status(err.statusCode || 404).json({ error: err.message || "PDF unavailable" });
  }
});

publicVerifyInvoiceRouter.get("/:invoiceNumber", verifyLimiter, (req: Request, res: Response) => {
  try {
    const token = typeof req.query.t === "string" ? req.query.t : null;
    const data = getPublicInvoiceVerificationData(String(req.params.invoiceNumber), token);
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(404).json({ error: err.message || "Invoice not found" });
  }
});

publicVerifyInvoiceRouter.get("/*", verifyLimiter, (req: Request, res: Response) => {
  try {
    const token = typeof req.query.t === "string" ? req.query.t : null;
    const rawPath = String((req.params as any)[0] || req.path.replace(/^\//, ""));
    const data = getPublicInvoiceVerificationData(rawPath, token);
    res.json({ success: true, ...data });
  } catch (err: any) {
    res.status(404).json({ error: err.message || "Invoice not found" });
  }
});

publicMemberUploadRouter.get("/:token", roomingLimiter, (req: Request, res: Response) => {
  try {
    res.json({ success: true, ...getMemberUploadByToken(String(req.params.token)) });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});
