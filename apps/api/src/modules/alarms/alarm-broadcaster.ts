import { Response } from "express";
import { AlarmEventPayload } from "@coastal-view/shared";
import { setSseClientCount } from "../monitoring/runtime-health.service.js";

export interface SSEClient {
  id: string;
  res: Response;
  role?: string;
  userId?: string;
}

const activeSseClients = new Set<SSEClient>();
const MAX_EVENT_BUFFER = 100;
let nextEventSeq = 1;
const recentEvents: Array<{ id: number; payload: AlarmEventPayload; frame: string }> = [];

export function getMaxSseClients(): number {
  return Math.max(10, Number(process.env.MAX_SSE_CLIENTS || 200));
}

export function addSseClient(client: SSEClient): boolean {
  if (activeSseClients.size >= getMaxSseClients()) {
    return false;
  }
  activeSseClients.add(client);
  setSseClientCount(activeSseClients.size);
  return true;
}

export function removeSseClient(client: SSEClient): void {
  activeSseClients.delete(client);
  setSseClientCount(activeSseClients.size);
}

export function getActiveSseClientCount(): number {
  return activeSseClients.size;
}

export function hasActiveSseClientForUser(userId: string): boolean {
  for (const client of activeSseClients) {
    if (client.userId === userId && !client.res.writableEnded && !client.res.destroyed) {
      return true;
    }
  }
  return false;
}

function shouldDeliverToSseClient(client: SSEClient, payload: AlarmEventPayload): boolean {
  // Owner never receives alarm/alert SSE events (kitchen_updated may still sync KDS view if opened)
  if (client.role === "owner" && payload.type !== "kitchen_updated") {
    return false;
  }
  const targetSet =
    payload.targetUserIds && payload.targetUserIds.length > 0
      ? new Set(payload.targetUserIds)
      : null;
  if (targetSet && (!client.userId || !targetSet.has(client.userId))) {
    return false;
  }
  return true;
}

export function replayEventsSince(lastEventIdRaw: string | undefined, client: SSEClient): void {
  const lastId = Number(lastEventIdRaw);
  if (!lastEventIdRaw || Number.isNaN(lastId)) return;
  for (const ev of recentEvents) {
    if (ev.id <= lastId) continue;
    if (!shouldDeliverToSseClient(client, ev.payload)) continue;
    try {
      client.res.write(ev.frame);
    } catch {
      removeSseClient(client);
      break;
    }
  }
}

export function broadcastAlarmEvent(payload: AlarmEventPayload): void {
  const id = nextEventSeq++;
  const frame = `id: ${id}\ndata: ${JSON.stringify(payload)}\n\n`;
  recentEvents.push({ id, payload, frame });
  if (recentEvents.length > MAX_EVENT_BUFFER) {
    recentEvents.shift();
  }

  for (const client of activeSseClients) {
    if (!shouldDeliverToSseClient(client, payload)) {
      continue;
    }
    try {
      if (client.res.writableEnded || client.res.destroyed) {
        removeSseClient(client);
        continue;
      }
      client.res.write(frame);
    } catch {
      removeSseClient(client);
    }
  }
}
