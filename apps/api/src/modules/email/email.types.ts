export interface EmailAttachment {
  filename: string;
  content?: Buffer | string;
  path?: string;
  contentType?: string;
}

export interface SendMailOptions {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  attachments?: EmailAttachment[];
  headers?: Record<string, string>;
  tags?: Record<string, string>;
}

export interface SendMailResult {
  success: boolean;
  messageId?: string;
  error?: string;
  isTransient?: boolean;
}

export type EmailType =
  | "checkout_invoice"
  | "restaurant_bill"
  | "advance_receipt"
  | "booking_confirmation"
  | "prearrival_id_link"
  | "test_email"
  | "manual_resend";

export type EmailStatus = "queued" | "sent" | "failed" | "skipped";

export interface EmailLogRecord {
  id: string;
  type: EmailType;
  related_id?: string | null; // invoice_id or booking_id
  recipient: string; // Plaintext internally, masked on export/list
  recipient_masked: string;
  subject: string;
  status: EmailStatus;
  attempts: number;
  provider_message_id?: string | null;
  error_summary?: string | null;
  queued_at: string;
  sent_at?: string | null;
  created_at: string;
}

export interface EmailLogDTO {
  id: string;
  type: EmailType;
  relatedId?: string | null;
  recipientMasked: string;
  subject: string;
  status: EmailStatus;
  attempts: number;
  providerMessageId?: string | null;
  errorSummary?: string | null;
  queuedAt: string;
  sentAt?: string | null;
  createdAt: string;
}

export interface EmailJobPayload {
  logId: string;
  type: EmailType;
  relatedId?: string;
  recipient: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  attachments?: EmailAttachment[];
  attempts: number;
  maxAttempts: number;
}
