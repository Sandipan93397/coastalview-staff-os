import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { requireAuth, requirePermission, requireRole } from "../../middleware/auth.js";
import { PermissionCode } from "@coastal-view/shared";
import { logAudit } from "../audit/audit.service.js";

export const floorsRouter = Router();

// 1. GET /api/v1/floors — List all floors with assigned rooms
floorsRouter.get("/", requireAuth, requirePermission(PermissionCode.ROOMS_VIEW), (_req: Request, res: Response) => {
  const floors = db.getFloors();
  const rooms = db.getRooms();
  const roomTypes = db.getRoomTypes();
  const typeMap = new Map(roomTypes.map(rt => [rt.id, rt]));

  const enriched = floors.map(f => {
    const floorRooms = rooms
      .filter(r => r.floor === f.floor_number)
      .sort((a, b) => a.room_number.localeCompare(b.room_number, undefined, { numeric: true }))
      .map(r => {
        const rt = typeMap.get(r.room_type_id);
        return {
          id: r.id,
          roomNumber: r.room_number,
          floor: r.floor,
          roomTypeId: r.room_type_id,
          roomTypeName: rt?.name || "Standard",
          status: r.status,
          isActive: r.is_active !== false,
          baseRatePaise: r.custom_rate_paise || rt?.base_rate_paise || 250000
        };
      });

    return {
      id: f.id,
      floorNumber: f.floor_number,
      name: f.name,
      description: f.description || "",
      isActive: f.is_active !== false,
      roomCount: floorRooms.length,
      rooms: floorRooms
    };
  });

  res.json({ success: true, floors: enriched });
});

// 2. POST /api/v1/floors — Add a new floor (Owner / Manager)
floorsRouter.post("/", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const { floorNumber, name, description } = req.body;
  const num = Number(floorNumber);
  if (!Number.isInteger(num) || num < 0) {
    return res.status(400).json({ error: "floorNumber must be a non-negative integer." });
  }
  if (!name || typeof name !== "string" || !name.trim()) {
    return res.status(400).json({ error: "Floor name is required." });
  }

  try {
    const floor = db.createFloor({
      floor_number: num,
      name: name.trim(),
      description: description ? String(description) : ""
    });

    logAudit({
      userId: req.user?.id,
      action: "floor:created",
      entityType: "floor",
      entityId: floor.id,
      afterState: floor,
      ipAddress: req.ip
    });

    res.status(201).json({ success: true, floor });
  } catch (err: any) {
    res.status(409).json({ error: err.message });
  }
});

// 3. PATCH /api/v1/floors/:id — Rename floor or update description (Owner / Manager)
floorsRouter.patch("/:id", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const id = String(req.params.id);
  const existing = db.findFloorByIdOrNumber(id);
  if (!existing) {
    return res.status(404).json({ error: "Floor not found." });
  }

  const { name, description, isActive } = req.body;
  const beforeState = { ...existing };

  const updated = db.updateFloor(id, {
    ...(name !== undefined ? { name: String(name) } : {}),
    ...(description !== undefined ? { description: String(description) } : {}),
    ...(isActive !== undefined ? { is_active: Boolean(isActive) } : {})
  });

  logAudit({
    userId: req.user?.id,
    action: "floor:updated",
    entityType: "floor",
    entityId: existing.id,
    beforeState,
    afterState: updated,
    ipAddress: req.ip
  });

  res.json({ success: true, floor: updated });
});

// 4. POST /api/v1/floors/:floorNumber/assign-rooms — Assign rooms to a floor (Owner / Manager)
floorsRouter.post("/:floorNumber/assign-rooms", requireAuth, requireRole(["owner", "manager"]), (req: Request, res: Response) => {
  const floorNumber = Number(req.params.floorNumber);
  const { roomIds } = req.body;

  if (!Array.isArray(roomIds) || roomIds.length === 0) {
    return res.status(400).json({ error: "roomIds array is required." });
  }

  try {
    const updatedRooms = db.assignRoomsToFloor(floorNumber, roomIds.map(String));

    logAudit({
      userId: req.user?.id,
      action: "floor:rooms_assigned",
      entityType: "floor",
      entityId: String(floorNumber),
      afterState: {
        floorNumber,
        roomIds: updatedRooms.map(r => r.id),
        roomNumbers: updatedRooms.map(r => r.room_number)
      },
      ipAddress: req.ip
    });

    res.json({ success: true, floorNumber, updatedCount: updatedRooms.length, rooms: updatedRooms });
  } catch (err: any) {
    res.status(404).json({ error: err.message });
  }
});
