import nodemailer, { Transporter } from "nodemailer";
import crypto from "crypto";
import { MailProvider, MailProviderStatus } from "./mail-provider.interface.js";
import { SendMailOptions, SendMailResult } from "./email.types.js";
import { config } from "../../config/env.js";
import { maskEmail, sanitizeErrorSummary } from "./masking.util.js";

export class NodemailerProvider implements MailProvider {
  public readonly name = "Nodemailer SMTP";
  private transporter: Transporter | null = null;
  private lastSuccessAt: string | null = null;
  private lastFailureAt: string | null = null;

  constructor() {
    this.initTransporter();
  }

  private initTransporter(): void {
    if (!this.isConfigured()) {
      this.transporter = null;
      return;
    }

    const isSecure = config.SMTP_SECURE || config.SMTP_PORT === 465;

    const authConfig = (config.SMTP_USER && config.SMTP_PASS)
      ? {
          user: config.SMTP_USER,
          pass: config.SMTP_PASS
        }
      : undefined;

    this.transporter = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: isSecure,
      auth: authConfig,
      tls: {
        // Do not fail on invalid certs in development or test
        rejectUnauthorized: config.NODE_ENV === "production"
      }
    });
  }

  public isConfigured(): boolean {
    // If SMTP_HOST is set, and either SMTP_USER is provided or it's a local/test catcher
    if (!config.SMTP_HOST) return false;
    const isLocal = ["localhost", "127.0.0.1", "mailpit", "mailhog"].includes(config.SMTP_HOST.toLowerCase());
    if (isLocal) return true;
    return Boolean(config.SMTP_USER && config.SMTP_PASS);
  }

  public getStatus(): MailProviderStatus {
    const isConfigured = this.isConfigured();
    return {
      configured: isConfigured,
      providerName: this.name,
      host: config.SMTP_HOST || "Not configured",
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      userMasked: maskEmail(config.SMTP_USER),
      fromName: config.MAIL_FROM_NAME,
      fromAddress: config.MAIL_FROM_ADDRESS || config.SMTP_USER || "Not configured",
      replyTo: config.MAIL_REPLY_TO,
      lastSuccessAt: this.lastSuccessAt,
      lastFailureAt: this.lastFailureAt
    };
  }

  public async verifyConnection(): Promise<{ ok: boolean; error?: string }> {
    if (!this.isConfigured() || !this.transporter) {
      return { ok: false, error: "SMTP is not configured in server environment." };
    }

    try {
      await this.transporter.verify();
      return { ok: true };
    } catch (err: any) {
      const sanitized = sanitizeErrorSummary(err);
      return { ok: false, error: sanitized };
    }
  }

  public async sendMail(options: SendMailOptions): Promise<SendMailResult> {
    if (!this.isConfigured()) {
      return {
        success: false,
        error: "SMTP not configured. Email dispatch skipped.",
        isTransient: false
      };
    }

    // Dry Run Mode (or automated test suite — never send real SMTP emails to test fixtures)
    if (config.EMAIL_DRY_RUN || config.NODE_ENV === "test") {
      console.log(`[EMAIL DRY-RUN] Dispatched to ${maskEmail(options.to)} | Subject: ${options.subject}`);
      this.lastSuccessAt = new Date().toISOString();
      return {
        success: true,
        messageId: `<dry-run-${crypto.randomUUID()}@hotelcoastalview.online>`
      };
    }

    if (!this.transporter) {
      this.initTransporter();
      if (!this.transporter) {
        return {
          success: false,
          error: "Unable to initialize mail transporter.",
          isTransient: false
        };
      }
    }

    const fromAddress = config.MAIL_FROM_ADDRESS || config.SMTP_USER || "bookings@hotelcoastalview.online";
    const fromField = `"${config.MAIL_FROM_NAME}" <${fromAddress}>`;
    const messageId = `<cv-${crypto.randomUUID()}@hotelcoastalview.online>`;

    const mailData: any = {
      from: fromField,
      to: options.to,
      subject: options.subject,
      html: options.html,
      text: options.text,
      replyTo: options.replyTo || config.MAIL_REPLY_TO,
      headers: {
        "Auto-Submitted": "auto-generated",
        "X-Mailer": "CoastalViewOS/1.0",
        "Message-ID": messageId,
        ...(options.headers || {})
      }
    };

    if (options.attachments && options.attachments.length > 0) {
      mailData.attachments = options.attachments.map(att => ({
        filename: att.filename,
        content: att.content,
        path: att.path,
        contentType: att.contentType
      }));
    }

    try {
      const info = await this.transporter.sendMail(mailData);
      this.lastSuccessAt = new Date().toISOString();
      return {
        success: true,
        messageId: info.messageId || messageId
      };
    } catch (err: any) {
      this.lastFailureAt = new Date().toISOString();
      const sanitizedError = sanitizeErrorSummary(err);

      // Determine if error is transient (4xx / connection) or permanent (5xx / mailbox not found)
      let isTransient = true;
      const responseCode = err.responseCode ? Number(err.responseCode) : undefined;
      if (responseCode && responseCode >= 500 && responseCode < 600) {
        isTransient = false; // Permanent failure (e.g., 550 Mailbox unavailable)
      } else if (err.code === "EENVELOPE" || err.code === "EADDRNOTAVAIL") {
        isTransient = false;
      }

      return {
        success: false,
        error: sanitizedError,
        isTransient
      };
    }
  }
}

export const mailProvider = new NodemailerProvider();
