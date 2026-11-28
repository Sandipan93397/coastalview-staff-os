import { db } from "../../db/client.js";
import crypto from "crypto";

export interface CreateAuditLogParams {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  beforeState?: Record<string, any> | null;
  afterState?: Record<string, any> | null;
  reason?: string | null;
  ipAddress?: string | null;
}

export function logAudit(params: CreateAuditLogParams, customDb: any = db) {
  try {
    const id = "aud_" + crypto.randomUUID();
    customDb.insertAuditLog({
      id,
      user_id: params.userId || null,
      action: params.action,
      entity_type: params.entityType,
      entity_id: params.entityId || null,
      before_state: params.beforeState ? JSON.stringify(params.beforeState) : null,
      after_state: params.afterState ? JSON.stringify(params.afterState) : null,
      reason: params.reason || null,
      ip_address: params.ipAddress || null,
      created_at: new Date().toISOString()
    });
  } catch (err) {
    console.error("CRITICAL: Failed to write to audit log:", err);
  }
}
