import type {
  NotificationDeliveryChannel,
  NotificationTone,
  SalesDigestDelivery,
  SalesDigestReport,
  SalesDigestSlot,
} from "@prisma/client";
import type { SalesDigestReportPayload } from "../sales-digest.types";

export interface CreateSalesDigestReportInput {
  userId: string;
  slot: SalesDigestSlot;
  runKey: string;
  scheduledDayKey: string;
  reportDayKey: string;
  timezone: string;
  tone: NotificationTone;
  payload: SalesDigestReportPayload;
  expiresAt: Date;
}

export interface ISalesDigestReportRepository {
  upsertReport(input: CreateSalesDigestReportInput): Promise<SalesDigestReport>;
  findByIdentity(
    userId: string,
    runKey: string,
  ): Promise<SalesDigestReport | null>;
  findByIdForUser(id: string, userId: string): Promise<SalesDigestReport | null>;
  ensureDelivery(
    reportId: string,
    channel: NotificationDeliveryChannel,
  ): Promise<SalesDigestDelivery>;
  markDeliveryProcessing(id: string): Promise<boolean>;
  markDeliverySent(id: string): Promise<void>;
  markDeliverySkipped(id: string, reason: string): Promise<void>;
  markDeliveryFailed(id: string, reason: string): Promise<void>;
  purgeExpired(before: Date, limit: number): Promise<number>;
}
