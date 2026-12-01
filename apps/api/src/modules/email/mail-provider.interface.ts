import { SendMailOptions, SendMailResult } from "./email.types.js";

export interface MailProviderStatus {
  configured: boolean;
  providerName: string;
  host?: string;
  port?: number;
  secure?: boolean;
  userMasked?: string;
  fromName: string;
  fromAddress: string;
  replyTo: string;
  lastSuccessAt?: string | null;
  lastFailureAt?: string | null;
}

export interface MailProvider {
  readonly name: string;
  isConfigured(): boolean;
  getStatus(): MailProviderStatus;
  sendMail(options: SendMailOptions): Promise<SendMailResult>;
  verifyConnection(): Promise<{ ok: boolean; error?: string }>;
}
