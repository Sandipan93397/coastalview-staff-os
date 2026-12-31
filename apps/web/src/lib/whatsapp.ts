import { buildWhatsAppClickToChatUrl, normalizeWhatsAppPhone } from "@coastal-view/shared";

export interface WhatsAppDispatchOptions {
  recipientMobile?: string | null;
  recipientName?: string | null;
  guestId?: string;
  templateKey?: string;
  language?: "en" | "hi";
  placeholders?: Record<string, string>;
  messageText: string;
  openWhatsAppApp?: boolean;
}

export interface WhatsAppDispatchResult {
  url: string;
  logged: boolean;
  blockedByConsent: boolean;
  deliveryChannel?: "cloud_api" | "click_to_chat";
  error?: string;
}

/**
 * Normalizes the guest mobile, opens pre-filled WhatsApp Web / Business App synchronously
 * (preventing mobile/browser popup blockers and enabling Android/iOS native app deep links),
 * and records the send + consent check against `/api/v1/whatsapp/send` when a valid number exists.
 */
export async function dispatchClickToWhatsApp(
  options: WhatsAppDispatchOptions
): Promise<WhatsAppDispatchResult> {
  const cleanPhone = normalizeWhatsAppPhone(options.recipientMobile);
  const url = buildWhatsAppClickToChatUrl(options.recipientMobile, options.messageText);

  if (options.openWhatsAppApp !== false) {
    window.open(url, "_blank", "noopener,noreferrer");
  }

  if (!cleanPhone) {
    return {
      url,
      logged: false,
      blockedByConsent: false,
      deliveryChannel: "click_to_chat"
    };
  }

  try {
    const res = await fetch("/api/v1/whatsapp/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      keepalive: true,
      body: JSON.stringify({
        recipientMobile: cleanPhone,
        recipientName: options.recipientName || "Guest",
        guestId: options.guestId,
        templateKey: options.templateKey || "custom",
        language: options.language || "en",
        placeholders: options.placeholders || {},
        messageText: options.messageText
      })
    });

    const data = await res.json().catch(() => ({}));
    if (res.status === 403) {
      return {
        url,
        logged: false,
        blockedByConsent: true,
        deliveryChannel: data.deliveryChannel || "click_to_chat",
        error: data.error || "Guest has opted out of WhatsApp messages."
      };
    }
    if (!res.ok) {
      return {
        url,
        logged: false,
        blockedByConsent: false,
        deliveryChannel: data.deliveryChannel || "click_to_chat",
        error: data.error || "Could not log WhatsApp dispatch."
      };
    }

    return {
      url: data.clickToChatUrl || url,
      logged: true,
      blockedByConsent: false,
      deliveryChannel: data.deliveryChannel || "click_to_chat"
    };
  } catch {
    return {
      url,
      logged: false,
      blockedByConsent: false,
      deliveryChannel: "click_to_chat"
    };
  }
}
