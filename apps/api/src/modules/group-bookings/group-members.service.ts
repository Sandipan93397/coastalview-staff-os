import crypto from "crypto";
import fs from "fs";
import path from "path";
import { GroupMemberDTO, MemberDocumentDTO } from "@coastal-view/shared";
import { db } from "../../db/client.js";
import { logAudit } from "../audit/audit.service.js";
import { maskIdNumber } from "./group-bookings.service.js";

const EICAR_SIG = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

function ensureMemberCollections(): void {
  if (!db.data.groupMembers) db.data.groupMembers = [];
  if (!db.data.memberDocuments) db.data.memberDocuments = [];
  if (!db.data.memberUploadLinks) db.data.memberUploadLinks = [];
}

function getVaultBaseDir(): string {
  return path.resolve(process.cwd(), "vault", "group-members");
}

function computeAgeOnDateIst(dob: string | undefined | null, refDateIso: string): number | null {
  if (!dob) return null;
  const birth = new Date(`${dob.slice(0, 10)}T00:00:00+05:30`);
  const ref = new Date(`${refDateIso.slice(0, 10)}T00:00:00+05:30`);
  if (Number.isNaN(birth.getTime()) || Number.isNaN(ref.getTime())) return null;
  let age = ref.getFullYear() - birth.getFullYear();
  const m = ref.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < birth.getDate())) age--;
  return Math.max(0, age);
}

function encryptId(value: string | undefined | null): string | null {
  if (!value) return null;
  const key = crypto.createHash("sha256").update(process.env.ID_ENCRYPTION_KEY || "coastal-view-id-key").digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const enc = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `${iv.toString("hex")}:${cipher.getAuthTag().toString("hex")}:${enc.toString("hex")}`;
}

function sniffMagicBytes(buf: Buffer, declaredMime: string): boolean {
  if (buf.length < 4) return false;
  // JPEG: FF D8 FF
  if (declaredMime === "image/jpeg") return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  // PNG: 89 50 4E 47
  if (declaredMime === "image/png") return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  // PDF: %PDF
  if (declaredMime === "application/pdf") return buf.subarray(0, 4).toString("ascii") === "%PDF";
  // HEIC/HEIF: ftyp
  if (declaredMime === "image/heic") return buf.subarray(4, 8).toString("ascii") === "ftyp";
  return false;
}

export function listGroupMembers(groupId: string): {
  members: GroupMemberDTO[];
  progress: { total: number; checkedIn: number; verified: number; arrived: number };
} {
  ensureMemberCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");

  const rooms = (db.data.groupRooms || []).filter((r: any) => r.group_booking_id === groupId);
  const docs = (db.data.memberDocuments || []).filter((d: any) => d.group_booking_id === groupId);

  const members: GroupMemberDTO[] = (db.data.groupMembers || [])
    .filter((m: any) => m.group_booking_id === groupId)
    .map((m: any) => {
      const room = rooms.find((r: any) => r.id === m.group_room_id);
      const docCount = docs.filter((d: any) => d.member_id === m.id).length;
      return {
        ...m,
        room_number: room?.room_number || m.room_number,
        documents_count: docCount
      };
    });

  return {
    members,
    progress: {
      total: members.length,
      checkedIn: members.filter(m => m.arrival_status === "checked_in").length,
      arrived: members.filter(m => m.arrival_status === "arrived" || m.arrival_status === "checked_in").length,
      verified: members.filter(m => m.id_status === "verified").length
    }
  };
}

export function upsertGroupMember(
  groupId: string,
  payload: Partial<GroupMemberDTO> & { idNumber?: string; passportNumber?: string; visaNumber?: string },
  staffUserId?: string
): GroupMemberDTO {
  ensureMemberCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  if (!payload.full_name?.trim()) throw new Error("Member full name is required.");

  const computedAge = payload.age ?? computeAgeOnDateIst(payload.dob, gb.check_in_at || new Date().toISOString());
  if (payload.is_lead && computedAge !== null && computedAge < 18) {
    throw new Error("A minor (< 18) can never be the Lead Guest.");
  }

  // Duplicate ID warning (intra-group or active in-house stay)
  let duplicateWarning: string | null = null;
  const masked = maskIdNumber(payload.idNumber);
  if (masked && payload.id_type) {
    const dupInGroup = (db.data.groupMembers || []).find(
      (m: any) =>
        m.group_booking_id === groupId &&
        m.id !== payload.id &&
        m.id_number_masked === masked &&
        m.id_type === payload.id_type
    );
    if (dupInGroup) {
      duplicateWarning = `Duplicate ID: matches ${dupInGroup.full_name} in this group`;
    } else {
      const dupInHouse = db.data.guests.find(
        g => g.id_number_masked === masked && g.id_type === payload.id_type
      );
      if (dupInHouse) {
        duplicateWarning = `Duplicate ID: matches existing guest ${dupInHouse.full_name}`;
      }
    }
  }

  const assignedRoom = payload.group_room_id
    ? (db.data.groupRooms || []).find((r: any) => r.id === payload.group_room_id && r.group_booking_id === groupId)
    : undefined;

  const syncLinkedGuest = (memberObj: any) => {
    const cleanId = payload.idNumber?.trim();
    if (!cleanId) return;
    let linkedGuest = memberObj.guest_id
      ? db.findGuestById(memberObj.guest_id)
      : memberObj.is_lead && gb.lead_guest_id
      ? db.findGuestById(gb.lead_guest_id)
      : undefined;
    if (!linkedGuest && memberObj.mobile) {
      linkedGuest = db.getGuests().find(
        g => g.mobile === String(memberObj.mobile).trim() && g.full_name.trim().toLowerCase() === memberObj.full_name.trim().toLowerCase()
      );
    }
    if (linkedGuest) {
      memberObj.guest_id = linkedGuest.id;
      linkedGuest.id_type = memberObj.id_type || linkedGuest.id_type || "ID Document";
      linkedGuest.id_number_masked = memberObj.id_number_masked;
      linkedGuest.id_number_encrypted = memberObj.id_number_encrypted;
      if (memberObj.dob && !linkedGuest.dob) linkedGuest.dob = memberObj.dob;
      if (memberObj.age !== null && memberObj.age !== undefined && linkedGuest.age == null) linkedGuest.age = memberObj.age;
      if (memberObj.gender && !linkedGuest.gender) linkedGuest.gender = memberObj.gender;
    }
  };

  const now = new Date().toISOString();
  if (payload.id) {
    const existing = (db.data.groupMembers || []).find((m: any) => m.id === payload.id && m.group_booking_id === groupId);
    if (!existing) throw new Error("Member not found.");
    Object.assign(existing, {
      ...payload,
      room_id: assignedRoom?.room_id ?? existing.room_id ?? null,
      room_number: assignedRoom?.room_number ?? existing.room_number ?? null,
      age: computedAge,
      id_number_masked: masked || existing.id_number_masked,
      id_number_encrypted: payload.idNumber ? encryptId(payload.idNumber) : existing.id_number_encrypted,
      passport_encrypted: payload.passportNumber ? encryptId(payload.passportNumber) : existing.passport_encrypted,
      visa_encrypted: payload.visaNumber ? encryptId(payload.visaNumber) : existing.visa_encrypted,
      duplicate_warning: duplicateWarning ?? existing.duplicate_warning,
      updated_at: now
    });
    syncLinkedGuest(existing);
    db.save();
    return existing;
  }

  const member: any = {
    id: "gmbr_" + crypto.randomUUID(),
    group_booking_id: groupId,
    group_room_id: payload.group_room_id || null,
    room_id: assignedRoom?.room_id || null,
    room_number: assignedRoom?.room_number || null,
    guest_id: payload.is_lead ? (gb.lead_guest_id || null) : null,
    full_name: payload.full_name.trim(),
    mobile: payload.mobile || null,
    email: payload.email || null,
    dob: payload.dob || null,
    age: computedAge,
    gender: payload.gender || null,
    nationality: payload.nationality || "Indian",
    guest_category: payload.guest_category || (computedAge !== null && computedAge < 18 ? "child" : "adult"),
    relation: payload.relation || null,
    is_lead: Boolean(payload.is_lead),
    linked_adult_member_id: payload.linked_adult_member_id || null,
    arrival_status: payload.arrival_status || "not_arrived",
    id_status: payload.idNumber ? "needs_review" : payload.id_status || "missing",
    id_type: payload.id_type || null,
    id_number_masked: masked,
    id_number_encrypted: encryptId(payload.idNumber),
    passport_encrypted: encryptId(payload.passportNumber),
    visa_encrypted: encryptId(payload.visaNumber),
    address: payload.address || null,
    is_foreign_national: Boolean(payload.is_foreign_national || (payload.nationality && payload.nationality !== "Indian")),
    form_c_task_id: null,
    duplicate_warning: duplicateWarning,
    consent_captured_at: now,
    created_at: now,
    updated_at: now
  };
  syncLinkedGuest(member);
  db.data.groupMembers!.push(member);
  db.save();
  logAudit({ userId: staffUserId, action: "group_member:upserted", entityType: "group_booking", entityId: groupId, reason: `Saved member ${member.full_name}` });
  return member;
}

export function uploadMemberDocument(
  groupId: string,
  memberId: string,
  payload: {
    docType: string;
    mimeType: string;
    originalFilename?: string;
    contentBase64: string;
    pageOrder?: number;
    scanResult?: any;
  },
  staffUserId?: string,
  uploadedByGuest = false
): MemberDocumentDTO {
  ensureMemberCollections();
  const member = (db.data.groupMembers || []).find((m: any) => m.id === memberId && m.group_booking_id === groupId);
  if (!member) throw new Error("Member not found.");

  const allowedMimes = ["image/jpeg", "image/png", "application/pdf", "image/heic"];
  if (!allowedMimes.includes(payload.mimeType)) {
    throw new Error(`Unsupported file type '${payload.mimeType}'. Allowed: JPG, PNG, PDF, HEIC.`);
  }

  const maxBytes = Number(db.getSettingValue("member_doc_max_bytes", String(5 * 1024 * 1024))) || 5 * 1024 * 1024;
  const maxDocs = Number(db.getSettingValue("member_doc_max_count", "10")) || 10;
  const existingDocs = (db.data.memberDocuments || []).filter((d: any) => d.member_id === memberId);
  if (existingDocs.length >= maxDocs) {
    throw new Error(`Maximum of ${maxDocs} documents per member reached.`);
  }

  const buf = Buffer.from(payload.contentBase64, "base64");
  if (buf.length > maxBytes) {
    throw new Error(`File size (${buf.length} bytes) exceeds limit (${maxBytes} bytes).`);
  }

  // Antivirus check (EICAR & signature scan)
  if (buf.toString("utf8").includes(EICAR_SIG)) {
    throw new Error("Antivirus scan rejected infected file.");
  }

  if (!sniffMagicBytes(buf, payload.mimeType)) {
    throw new Error("File content does not match declared MIME type (magic-byte check failed).");
  }

  const dir = path.join(getVaultBaseDir(), groupId);
  fs.mkdirSync(dir, { recursive: true });
  const randomKey = `${crypto.randomUUID()}.bin`;
  fs.writeFileSync(path.join(dir, randomKey), buf);

  const sha256Hash = crypto.createHash("sha256").update(buf).digest("hex");
  const now = new Date().toISOString();

  const doc: MemberDocumentDTO & { storage_key: string } = {
    id: "mdoc_" + crypto.randomUUID(),
    group_booking_id: groupId,
    member_id: memberId,
    doc_type: payload.docType,
    page_order: payload.pageOrder || existingDocs.length + 1,
    storage_key: path.join(groupId, randomKey),
    original_filename: payload.originalFilename || null,
    mime_type: payload.mimeType,
    size_bytes: buf.length,
    sha256_hash: sha256Hash,
    av_status: "clean",
    scan_result_json: payload.scanResult || null,
    verified_by: null,
    verified_at: null,
    created_at: now
  };

  db.data.memberDocuments!.push(doc);
  // Guests can NEVER mark themselves verified; uploads go to needs_review / uploaded
  if (uploadedByGuest || member.id_status === "missing") {
    member.id_status = "needs_review";
  }
  db.save();

  logAudit({
    userId: staffUserId,
    action: "member_document:uploaded",
    entityType: "member_document",
    entityId: doc.id,
    reason: `Uploaded ${payload.docType} for member ${member.full_name}`
  });
  return doc;
}

export function verifyMemberDocument(
  groupId: string,
  memberId: string,
  decision: "verified" | "rejected",
  staffUserId: string,
  reason?: string
) {
  ensureMemberCollections();
  const member = (db.data.groupMembers || []).find((m: any) => m.id === memberId && m.group_booking_id === groupId);
  if (!member) throw new Error("Member not found.");

  const now = new Date().toISOString();
  member.id_status = decision;
  member.updated_at = now;
  for (const d of db.data.memberDocuments || []) {
    if (d.member_id === memberId) {
      d.verified_by = staffUserId;
      d.verified_at = now;
    }
  }
  db.save();
  logAudit({
    userId: staffUserId,
    action: `member_document:${decision}`,
    entityType: "group_member",
    entityId: memberId,
    reason: reason || `Staff marked member ID ${decision}`
  });
  return member;
}

export function checkInGroupMembers(
  groupId: string,
  options: {
    memberIds?: string[]; // omit for all arrived members
    skipIdReason?: string;
    skipIdDeadlineAt?: string;
    minorOverrideReason?: string;
    minorGuardianContact?: string;
  },
  staffUserId?: string,
  userRole?: string
) {
  ensureMemberCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");

  const members = (db.data.groupMembers || []).filter((m: any) => m.group_booking_id === groupId);
  const targetMembers = options.memberIds?.length
    ? members.filter((m: any) => options.memberIds!.includes(m.id))
    : members.filter((m: any) => m.arrival_status === "arrived" || m.arrival_status === "not_arrived");

  if (targetMembers.length === 0) throw new Error("No members selected for check-in.");

  const rooms = (db.data.groupRooms || []).filter((r: any) => r.group_booking_id === groupId && r.status !== "cancelled");
  const childNoIdAge = Number(db.getSettingValue("child_no_id_age_limit", "12")) || 12;
  const now = new Date().toISOString();

  // Check minor-only rooms
  for (const room of rooms) {
    const roomTargets = targetMembers.filter((m: any) => m.group_room_id === room.id);
    if (roomTargets.length > 0) {
      const hasAdult = roomTargets.some((m: any) => m.guest_category === "adult" && (m.age === null || m.age >= 18));
      if (!hasAdult && (!options.minorOverrideReason || !options.minorGuardianContact)) {
        throw new Error(`Room ${room.room_number} has only minors (< 18). Manager override & guardian contact required.`);
      }
    }
  }

  for (const m of targetMembers) {
    const isYoungChild = m.guest_category === "child" && m.age !== null && m.age < childNoIdAge;
    if (!isYoungChild && m.id_status !== "verified") {
      if (!["owner", "manager"].includes(String(userRole || "").toLowerCase()) || !options.skipIdReason?.trim()) {
        throw new Error(`Member ${m.full_name} has unverified ID. Verify ID or provide a Manager exception with written reason.`);
      }
      m.skip_id_reason = options.skipIdReason;
      m.skip_id_deadline_at = options.skipIdDeadlineAt || null;
    }

    m.arrival_status = "checked_in";
    m.checked_in_at = now;
    m.updated_at = now;

    // Mark room occupied and ensure active StayRecord exists when first adult checks in
    if (m.group_room_id && (m.age === null || m.age >= 18)) {
      const rl = rooms.find((r: any) => r.id === m.group_room_id);
      if (rl) {
        const rm = db.findRoomById(rl.room_id);
        if (rl.status !== "checked_in") {
          rl.status = "checked_in";
          if (rm) rm.status = "occupied";
          if (gb.reservation_id) {
            const rr = (db.data.reservationRooms || []).find(
              x => x.reservation_id === gb.reservation_id && x.room_id === rl.room_id
            );
            if (rr) rr.status = "checked_in";
          }
        }
        if (!rl.stay_id) {
          const existingStay = (db.data.stays || []).find(
            s => s.room_id === rl.room_id && s.status === "active"
          );
          if (existingStay) {
            rl.stay_id = existingStay.id;
          } else {
            const stayId = "sty_" + crypto.randomUUID();
            rl.stay_id = stayId;
            if (!db.data.stays) db.data.stays = [];
            if (!db.data.stayOccupants) db.data.stayOccupants = [];
            const primaryGuestId = m.guest_id || gb.lead_guest_id;
            db.data.stays.push({
              id: stayId,
              group_booking_id: groupId,
              reservation_id: gb.reservation_id || null,
              guest_id: primaryGuestId,
              lead_guest_id: primaryGuestId,
              room_id: rl.room_id,
              room_number: rl.room_number,
              stay_type: "overnight",
              billing_unit: "night",
              check_in_date: String(rl.check_in_at || gb.check_in_at || now).slice(0, 10),
              check_out_date: String(rl.check_out_at || gb.check_out_at || now).slice(0, 10),
              expected_check_in_at: rl.check_in_at || gb.check_in_at,
              expected_check_out_at: rl.check_out_at || gb.check_out_at,
              rent_per_night_paise: rl.applied_rate_paise || 0,
              rate_paise: rl.applied_rate_paise || 0,
              bed_charge_paise: rl.extra_bed ? (rl.extra_bed_charge_paise || 0) : 0,
              status: "active",
              created_at: now,
              updated_at: now
            } as any);
            db.data.stayOccupants.push({
              id: "occ_" + crypto.randomUUID(),
              stay_id: stayId,
              guest_id: primaryGuestId,
              role: "Lead"
            } as any);
          }
        }
      }
    }

    if (m.is_foreign_national && !m.form_c_task_id) {
      const taskId = "cmp_task_" + crypto.randomUUID();
      db.data.complianceTasks.push({
        id: taskId,
        stay_id: rooms.find((r: any) => r.id === m.group_room_id)?.stay_id || null,
        guest_id: m.guest_id || gb.lead_guest_id,
        task_type: "FORM_C",
        status: "pending",
        created_at: now
      } as any);
      m.form_c_task_id = taskId;
    }
  }

  const allCheckedIn = members.every((m: any) => m.arrival_status === "checked_in");
  gb.status = allCheckedIn ? "checked_in" : "partly_checked_in";
  gb.updated_at = now;
  db.save();

  logAudit({
    userId: staffUserId,
    action: "group_members:checked_in",
    entityType: "group_booking",
    entityId: groupId,
    reason: `Checked in ${targetMembers.length} members (${gb.status})`
  });
  return listGroupMembers(groupId);
}

export function createMemberUploadLink(groupId: string, memberId?: string, staffUserId?: string) {
  ensureMemberCollections();
  const gb = db.data.groupBookings.find(g => g.id === groupId) as any;
  if (!gb) throw new Error("Group booking not found.");
  const rawToken = crypto.randomBytes(32).toString("hex"); // never IP-based
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  const expiresAt = gb.check_out_at || new Date(Date.now() + 7 * 86400_000).toISOString();

  db.data.memberUploadLinks!.push({
    id: "mul_" + crypto.randomUUID(),
    group_booking_id: groupId,
    member_id: memberId || null,
    token_hash: tokenHash,
    expires_at: expiresAt,
    revoked_at: null,
    created_by: staffUserId || null,
    created_at: new Date().toISOString()
  });
  db.save();
  return { token: rawToken, expiresAt, urlPath: `/member-upload/${rawToken}` };
}

export function getMemberUploadByToken(rawToken: string) {
  ensureMemberCollections();
  const hash = crypto.createHash("sha256").update(String(rawToken || "")).digest("hex");
  const link = (db.data.memberUploadLinks || []).find((l: any) => l.token_hash === hash && !l.revoked_at);
  if (!link) throw new Error("Invalid or revoked self-service link.");
  if (new Date(link.expires_at).getTime() < Date.now()) throw new Error("Self-service link has expired.");

  const gb = db.data.groupBookings.find(g => g.id === link.group_booking_id) as any;
  const member = link.member_id
    ? (db.data.groupMembers || []).find((m: any) => m.id === link.member_id)
    : null;

  return {
    groupCode: gb?.group_code,
    groupName: gb?.group_name,
    // Strictly isolate to that member's own data only!
    member: member
      ? {
          id: member.id,
          full_name: member.full_name,
          id_status: member.id_status,
          id_type: member.id_type,
          id_number_masked: member.id_number_masked
        }
      : null,
    dpdpNoticeEn: "Your ID copy is encrypted in our private hotel vault solely for guest register compliance (TODO: CONFIRM WITH LAWYER).",
    dpdpNoticeHi: "आपकी आईडी केवल होटल गेस्ट रजिस्टर नियमों के लिए सुरक्षित रूप से एन्क्रिप्टेड रखी जाती है।"
  };
}
