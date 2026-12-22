import type {
  NotificationTone,
  SalesDigestSlot,
} from "@prisma/client";
import type {
  DigestAccountAgg,
  DigestAgg,
  HourBucket,
} from "./sales-digest-email.builder";

export interface SalesDigestComparison {
  comparisonDayLabel: string;
  revenuePct: string | null;
  ordersPct: string | null;
}

export interface SalesDigestReportPayload {
  slot: SalesDigestSlot;
  reportDayKey: string;
  reportDayLabel: string;
  name: string;
  tone: NotificationTone;
  consolidated: DigestAgg;
  comparison?: SalesDigestComparison;
  accounts: DigestAccountAgg[];
  hourlyBuckets: HourBucket[];
}

export interface SalesDigestReportView {
  id: string;
  slot: SalesDigestSlot;
  reportDayKey: string;
  timezone: string;
  generatedAt: string;
  expiresAt: string;
  payload: SalesDigestReportPayload;
}

export type SalesDigestPushCopy = {
  title: string;
  body: string;
};
