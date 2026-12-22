import { Marketplace } from "@prisma/client";

export interface AdminSyncEventRowDto {
  id: string;
  createdAt: Date;
  marketplaceAccountId: string | null;
  marketplace: Marketplace | null;
  userId: string | null;
  userEmail: string | null;
  sellerName: string | null;
  source: string;
  queueName: string | null;
  eventType: string;
  phase: string | null;
  status: string;
  jobId: string | null;
  attempt: number | null;
  message: string | null;
  metadata: unknown;
}

export interface AdminSyncEventsDto {
  events: AdminSyncEventRowDto[];
  page: number;
  pageSize: number;
  total: number;
  statusSummary: Array<{
    status: string;
    count: number;
  }>;
}
