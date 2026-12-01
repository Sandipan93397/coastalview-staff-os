import { Response } from "express";
import { AlarmEventPayload } from "@coastal-view/shared";

export interface SSEClient {
  id: string;
  res: Response;
  role?: string;
  userId?: string;
}

const activeSseClients = new Set<SSEClient>();

export function addSseClient(client: SSEClient): void {
  activeSseClients.add(client);
}

export function removeSseClient(client: SSEClient): void {
  activeSseClients.delete(client);
}

export function getActiveSseClientCount(): number {
  return activeSseClients.size;
}

export function broadcastAlarmEvent(payload: AlarmEventPayload): void {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  const targetSet =
    payload.targetUserIds && payload.targetUserIds.length > 0
      ? new Set(payload.targetUserIds)
      : null;

  for (const client of activeSseClients) {
    if (targetSet && (!client.userId || !targetSet.has(client.userId))) {
      continue;
    }
    try {
      client.res.write(data);
    } catch {
      activeSseClients.delete(client);
    }
  }
}
