import { EmailJobPayload } from "./email.types.js";
import { mailProvider } from "./nodemailer.provider.js";
import { db } from "../../db/client.js";
import { config } from "../../config/env.js";
import { maskEmail, sanitizeErrorSummary } from "./masking.util.js";

// Exponential backoff schedule in milliseconds: 1m, 5m, 30m, 2h, 10h (~24 hours total)
const BACKOFF_DELAYS_MS = [
  60 * 1000,          // 1 minute
  5 * 60 * 1000,      // 5 minutes
  30 * 60 * 1000,     // 30 minutes
  2 * 60 * 60 * 1000, // 2 hours
  10 * 60 * 60 * 1000 // 10 hours
];

export class EmailQueueService {
  private queue: EmailJobPayload[] = [];
  private isProcessing = false;
  private isPaused = false;
  private timer: NodeJS.Timeout | null = null;
  private sentCountInWindow = 0;
  private windowStart = Date.now();
  private quotaWarned = false;

  constructor() {}

  /**
   * Reset tracking state (useful for tests)
   */
  public resetState(): void {
    this.queue = [];
    this.isProcessing = false;
    this.isPaused = false;
    this.sentCountInWindow = 0;
    this.windowStart = Date.now();
    this.quotaWarned = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /**
   * Enqueue an email job
   */
  public async enqueue(job: EmailJobPayload): Promise<void> {
    this.queue.push(job);
    this.processNext();
  }

  /**
   * Check daily cap quota
   */
  private checkDailyQuota(): { allowed: boolean; waitMs?: number } {
    const now = Date.now();
    const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;

    // Reset 24-hour window
    if (now - this.windowStart > TWENTY_FOUR_HOURS) {
      this.sentCountInWindow = 0;
      this.windowStart = now;
      this.quotaWarned = false;
    }

    const cap = config.EMAIL_DAILY_CAP || 500;

    // Check 80% threshold warning
    if (this.sentCountInWindow >= Math.floor(cap * 0.8) && !this.quotaWarned) {
      this.quotaWarned = true;
      try {
        db.createAlarm({
          title: "Email Daily Quota Warning (80%)",
          description: `Outbound email volume has reached ${this.sentCountInWindow}/${cap} (80% of daily ceiling). Consider switching to domain mailbox.`,
          category: "front_desk",
          urgency: "medium",
          targetRoles: ["manager", "owner"]
        });
      } catch (e) {
        console.error("Failed to raise quota warning alarm:", e);
      }
    }

    // 100% ceiling hit
    if (this.sentCountInWindow >= cap) {
      const waitMs = Math.max(1000, TWENTY_FOUR_HOURS - (now - this.windowStart));
      return { allowed: false, waitMs };
    }

    return { allowed: true };
  }

  /**
   * Process queued jobs sequentially with rate limiting
   */
  private async processNext(): Promise<void> {
    if (this.isProcessing || this.isPaused || this.queue.length === 0) {
      return;
    }

    const quota = this.checkDailyQuota();
    if (!quota.allowed) {
      // Pause queue until reset window
      if (!this.timer) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.processNext();
        }, Math.min(quota.waitMs || 60000, 60000));
      }
      return;
    }

    this.isProcessing = true;
    const job = this.queue.shift()!;

    try {
      await this.executeJob(job);
    } catch (err: any) {
      console.error(`Unhandled error executing email job ${job.logId}:`, err);
    } finally {
      this.isProcessing = false;

      // Rate limit delay (e.g. 2 emails/sec = 500ms delay)
      const ratePerSec = Math.max(1, config.EMAIL_RATE_PER_SECOND || 2);
      const delayMs = Math.floor(1000 / ratePerSec);

      if (this.queue.length > 0) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.processNext();
        }, delayMs);
      }
    }
  }

  /**
   * Execute single job with retry / backoff logic
   */
  public async executeJob(job: EmailJobPayload): Promise<void> {
    job.attempts += 1;

    const res = await mailProvider.sendMail({
      to: job.recipient,
      subject: job.subject,
      html: job.html,
      text: job.text,
      replyTo: job.replyTo,
      attachments: job.attachments
    });

    if (res.success) {
      this.sentCountInWindow += 1;
      db.updateEmailLog(job.logId, {
        status: "sent",
        attempts: job.attempts,
        provider_message_id: res.messageId || null,
        sent_at: new Date().toISOString()
      });
      return;
    }

    // Failure branch
    const sanitizedError = sanitizeErrorSummary(res.error || "Email delivery failed");

    // If permanent failure or max attempts reached, abort and alert
    if (!res.isTransient || job.attempts >= job.maxAttempts) {
      db.updateEmailLog(job.logId, {
        status: "failed",
        attempts: job.attempts,
        error_summary: sanitizedError
      });

      // Raise alarm for reception and manager
      try {
        let invNumber = job.relatedId || "Invoice";
        if (job.relatedId) {
          const inv = db.findInvoiceById(job.relatedId);
          if (inv) invNumber = inv.invoice_number;
        }

        db.createAlarm({
          title: "Invoice email delivery failed",
          description: `Invoice email for ${invNumber} could not be delivered to ${maskEmail(job.recipient)}. Reason: ${sanitizedError}`,
          category: "front_desk",
          alarmType: "email_delivery_failed" as any,
          urgency: "medium",
          targetRoles: ["reception", "manager"]
        });
      } catch (alarmErr) {
        console.error("Failed to create alarm for email failure:", alarmErr);
      }
      return;
    }

    // Transient failure with retries remaining: schedule retry with exponential backoff
    db.updateEmailLog(job.logId, {
      status: "queued",
      attempts: job.attempts,
      error_summary: `Attempt ${job.attempts} failed: ${sanitizedError}. Scheduled for retry.`
    });

    const backoffDelay = BACKOFF_DELAYS_MS[Math.min(job.attempts - 1, BACKOFF_DELAYS_MS.length - 1)];

    setTimeout(() => {
      this.queue.push(job);
      this.processNext();
    }, config.NODE_ENV === "test" ? 10 : backoffDelay);
  }

  public getQueueLength(): number {
    return this.queue.length;
  }

  public getSentToday(): number {
    return this.sentCountInWindow;
  }

  public setSentToday(count: number): void {
    this.sentCountInWindow = count;
  }
}

export const emailQueueService = new EmailQueueService();
