import type { EmailSender } from "./interfaces/i-notification.service";

export type AdminBroadcastRecipientMode = "all" | "selected";

export type AdminBroadcastRecipient = {
  userId: string;
  email: string;
  name: string | null;
};

export type AdminBroadcastSkippedRecipient = {
  userId: string;
  reason: "not_found" | "email_not_verified" | "missing_email";
};

export type RenderAdminBroadcastInput = {
  bodyHtml: string;
  useBrandedLayout?: boolean;
};

export type ResolveAdminBroadcastRecipientsInput = {
  recipientMode: AdminBroadcastRecipientMode;
  userIds?: string[];
};

export type PreviewAdminBroadcastInput = RenderAdminBroadcastInput &
  Partial<ResolveAdminBroadcastRecipientsInput>;

export type EnqueueAdminBroadcastInput = RenderAdminBroadcastInput &
  ResolveAdminBroadcastRecipientsInput & {
    subject: string;
    sender?: EmailSender;
    replyTo?: EmailSender;
  };

export type AdminBroadcastPreview = {
  html: string;
  recipientCount: number | null;
  skippedCount: number;
  /** Nome usado na pré-visualização (exemplo ou primeiro destinatário). */
  personalizationSampleName: string;
};

export type AdminBroadcastSendResult = {
  broadcastId: string;
  queued: number;
  skipped: number;
  recipients: AdminBroadcastRecipient[];
  skippedRecipients: AdminBroadcastSkippedRecipient[];
};

export type AdminBroadcastJobPayload = {
  broadcastId: string;
  userId: string;
  email: string;
  subject: string;
  html: string;
  sender: EmailSender;
  replyTo?: EmailSender;
};
