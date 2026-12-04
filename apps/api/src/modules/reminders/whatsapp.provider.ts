import crypto from "crypto";
import { config } from "../../config/env.js";

export interface WhatsAppSendOptions {
  recipientMobile: string;
  templateName: string;
  languageCode: "en" | "hi";
  placeholders: Record<string, string>;
  messageText: string;
}

export interface WhatsAppSendResult {
  success: boolean;
  messageId: string;
  channel: "whatsapp";
  timestamp: string;
  error?: string;
  clickToChatUrl?: string;
}

export interface WhatsAppProvider {
  readonly name: string;
  isConfigured(): boolean;
  sendMessage(options: WhatsAppSendOptions): Promise<WhatsAppSendResult>;
  generateClickToChatUrl(mobile: string, text: string): string;
}

export class DefaultWhatsAppProvider implements WhatsAppProvider {
  public readonly name = "WhatsApp Business Gateway (Interface)";
  private sentCount = 0;

  public isConfigured(): boolean {
    return Boolean(process.env.WHATSAPP_TOKEN || process.env.WHATSAPP_API_KEY || false);
  }

  public generateClickToChatUrl(mobile: string, text: string): string {
    const cleanDigits = mobile.replace(/\D/g, "");
    const formatted = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
    return `https://wa.me/${formatted}?text=${encodeURIComponent(text)}`;
  }

  public async sendMessage(options: WhatsAppSendOptions): Promise<WhatsAppSendResult> {
    const messageId = "wa_" + crypto.randomUUID();
    const now = new Date().toISOString();
    const clickToChatUrl = this.generateClickToChatUrl(options.recipientMobile, options.messageText);

    // If external WhatsApp API token is configured, we dispatch to the official Graph API
    if (this.isConfigured() && process.env.WHATSAPP_PHONE_ID) {
      try {
        const cleanDigits = options.recipientMobile.replace(/\D/g, "");
        const formattedTo = cleanDigits.length === 10 ? `91${cleanDigits}` : cleanDigits;
        const url = `https://graph.facebook.com/v18.0/${process.env.WHATSAPP_PHONE_ID}/messages`;
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${process.env.WHATSAPP_TOKEN || process.env.WHATSAPP_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: formattedTo,
            type: "text",
            text: { body: options.messageText }
          })
        });

        if (!res.ok) {
          const errText = await res.text();
          return {
            success: false,
            messageId,
            channel: "whatsapp",
            timestamp: now,
            error: `WhatsApp API error: ${errText.substring(0, 150)}`,
            clickToChatUrl
          };
        }

        const data: any = await res.json();
        return {
          success: true,
          messageId: data.messages?.[0]?.id || messageId,
          channel: "whatsapp",
          timestamp: now,
          clickToChatUrl
        };
      } catch (err: any) {
        return {
          success: false,
          messageId,
          channel: "whatsapp",
          timestamp: now,
          error: err.message,
          clickToChatUrl
        };
      }
    }

    // Default compliant local provider simulation
    this.sentCount++;
    return {
      success: true,
      messageId,
      channel: "whatsapp",
      timestamp: now,
      clickToChatUrl
    };
  }
}

export const whatsappProvider = new DefaultWhatsAppProvider();
