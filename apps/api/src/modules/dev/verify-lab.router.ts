import { Router, Request, Response } from "express";
import { db } from "../../db/client.js";
import { config } from "../../config/env.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import {
  normalizeRoomNumber,
  tokenizeName,
  tokenSimilarity,
  fuzzyMatchGuestName,
  evaluateStayGuests,
  checkMobileLast4
} from "../guest/name-matcher.js";

export const verifyLabRouter = Router();

function maskNameForLog(fullName: string): string {
  return String(fullName || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map(part => (part.length <= 1 ? "*" : `${part[0]}${"*".repeat(Math.min(4, part.length - 1))}`))
    .join(" ");
}

verifyLabRouter.post(
  "/verify-lab",
  requireAuth,
  requireRole(["owner", "manager"]),
  (req: Request, res: Response) => {
    if (config.NODE_ENV === "production" || process.env.ENABLE_DEV_VERIFY_LAB === "false") {
      return res.status(404).json({ error: "Not available in production" });
    }

    const rawRoom = req.body?.roomNumber ?? "";
    const rawName = String(req.body?.guestName ?? "");
    const rawMobileLast4 = req.body?.mobileLast4 ? String(req.body.mobileLast4) : undefined;

    const normalizedRoom = normalizeRoomNumber(String(rawRoom));
    const room = db.findRoomByNumber(normalizedRoom);
    const allRooms = db.getRooms();
    const roomMatchedByLoose = !room
      ? allRooms.find(r => String(r.room_number).trim().toLowerCase() === String(rawRoom).replace(/room/gi, "").trim().toLowerCase())
      : undefined;

    const stayByRoomNum = db.findActiveStayByRoomNumber(normalizedRoom);
    const stayByRoomId = room ? db.findActiveStayByRoomId(room.id) : undefined;
    const activeStay = stayByRoomNum || stayByRoomId;

    const stayGuests = activeStay ? db.getStayGuestsOrdered(activeStay.id) : { leadGuest: null, allGuests: [] };
    const typedTokens = tokenizeName(rawName);
    const similarityThreshold = Number(db.getSettingValue<number>("guest_portal_name_similarity_threshold", 0.65));
    const maxEditDistanceShort = Number(db.getSettingValue<number>("guest_portal_max_edit_distance_short", 1));
    const maxEditDistanceLong = Number(db.getSettingValue<number>("guest_portal_max_edit_distance_long", 2));
    const matchSettings = { similarityThreshold, maxEditDistanceShort, maxEditDistanceLong };
    const requireMobileLast4 = db.getSettingValue<boolean>("guest_portal_require_mobile_last4", false);

    const stayMatch = evaluateStayGuests(rawName, stayGuests.allGuests || [], matchSettings);

    const guestEvaluations = (stayGuests.allGuests || []).map((g: any, idx: number) => {
      const targetTokens = tokenizeName(g.full_name || "");
      const tokenScores = typedTokens.map(tt => {
        let best = 0;
        let bestTarget = "";
        for (const gt of targetTokens) {
          const s = tokenSimilarity(tt, gt);
          if (s > best) {
            best = s;
            bestTarget = gt;
          }
        }
        return { typedToken: tt, bestTargetToken: bestTarget, similarity: best };
      });
      const avgScore =
        tokenScores.length > 0
          ? Math.round((tokenScores.reduce((acc, x) => acc + x.similarity, 0) / tokenScores.length) * 100) / 100
          : 0;
      const tokenMatched = fuzzyMatchGuestName(rawName, g.full_name || "", matchSettings);
      const matched = stayMatch.isSingleToken ? stayMatch.matched && stayMatch.matchedGuestId === g.id : tokenMatched;
      return {
        guestId: g.id,
        isLead: idx === 0 || stayGuests.leadGuest?.id === g.id,
        maskedName: maskNameForLog(g.full_name || ""),
        normalizedTokens: targetTokens,
        tokenScores,
        overallScore: avgScore,
        matched
      };
    });

    const isOccupied = Boolean(room && room.status === "occupied");
    const mobileCheckPassed = requireMobileLast4
      ? Boolean(activeStay && checkMobileLast4(rawMobileLast4, stayGuests.leadGuest?.mobile))
      : null;

    const anyGuestMatched = guestEvaluations.some((e: any) => e.matched);
    const finalResult =
      Boolean(isOccupied && activeStay && anyGuestMatched && (!requireMobileLast4 || mobileCheckPassed === true))
        ? "verified"
        : "mismatch";

    const diagnosedCauses: string[] = [];
    if (!room && roomMatchedByLoose) {
      diagnosedCauses.push("(b) Room format/prefix mismatch: normalizeRoomNumber did not strip 'Room' prefix.");
    } else if (!room) {
      diagnosedCauses.push("(a) Room lookup returned null for normalized room.");
    }
    if (room && !isOccupied) {
      diagnosedCauses.push(`(a) Room status is '${room.status}', not 'occupied'.`);
    }
    if (!activeStay) {
      diagnosedCauses.push("(a) No active stay found for room.");
    } else if (stayByRoomId && !stayByRoomNum) {
      diagnosedCauses.push("(b) Active stay room_number format differs from room_number lookup.");
    }
    if (/[\u0900-\u097F\u0980-\u09FF]/.test(rawName) && typedTokens.length > 0 && !anyGuestMatched) {
      diagnosedCauses.push("(d) Devanagari/Bengali script was not transliterated to Latin letters.");
    }

    return res.json({
      step1_roomLookup: {
        rawInput: rawRoom,
        rawType: typeof rawRoom,
        normalizedRoom,
        roomFound: Boolean(room),
        roomId: room?.id || null,
        roomNumberStored: room?.room_number ?? null,
        roomNumberStoredType: room ? typeof room.room_number : null,
        roomStatus: room?.status ?? null
      },
      step2_activeStay: {
        found: Boolean(activeStay),
        stayId: activeStay?.id || null,
        stayRoomId: activeStay?.room_id || null,
        stayRoomNumber: activeStay?.room_number ?? null,
        stayRoomNumberType: activeStay ? typeof activeStay.room_number : null,
        stayStatus: activeStay?.status ?? null
      },
      step3_stayGuests: guestEvaluations.map((e: any) => ({
        guestId: e.guestId,
        isLead: e.isLead,
        maskedName: e.maskedName
      })),
      step4_normalizationAndScores: {
        rawTypedName: rawName,
        typedNormalizedTokens: typedTokens,
        threshold: similarityThreshold,
        guestEvaluations
      },
      step5_mobileCheck: {
        requiredBySettings: requireMobileLast4,
        passed: mobileCheckPassed
      },
      finalResult,
      diagnosedCauses
    });
  }
);
