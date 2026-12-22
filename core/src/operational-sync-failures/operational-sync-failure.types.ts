import type { Marketplace, Prisma } from "@prisma/client";

export const OPERATIONAL_SYNC_FAILURE_STATUSES = {
  PENDING_MANUAL: "pending_manual",
  RETRYING_MANUAL: "retrying_manual",
  RESOLVED: "resolved",
  IGNORED: "ignored",
  DISCARDED: "discarded",
} as const;

export const OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS = {
  NOT_FOUND: "not_found",
  TRANSIENT_PROVIDER: "transient_provider",
  TRANSIENT_DATABASE: "transient_database",
  RATE_LIMIT_TERMINAL: "rate_limit_terminal",
  AUTH_TERMINAL: "auth_terminal",
  VALIDATION_PROVIDER: "validation_provider",
  PROVIDER_CONTRACT: "provider_contract",
  UNKNOWN_TERMINAL: "unknown_terminal",
} as const;

export type OperationalSyncFailureStatus =
  (typeof OPERATIONAL_SYNC_FAILURE_STATUSES)[keyof typeof OPERATIONAL_SYNC_FAILURE_STATUSES];
export type OperationalSyncFailureClassification =
  (typeof OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS)[keyof typeof OPERATIONAL_SYNC_FAILURE_CLASSIFICATIONS];

export interface UpsertOperationalSyncFailureInput {
  dedupeKey: string;
  marketplaceAccountId?: string | null;
  userId?: string | null;
  marketplace?: Marketplace | null;
  source: string;
  queueName: string;
  phase?: string | null;
  resourceType: string;
  resourceId: string;
  classification: OperationalSyncFailureClassification | string;
  status?: OperationalSyncFailureStatus | string;
  retryable?: boolean;
  isSystemic?: boolean;
  jobId?: string | null;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
  retryPayload?: Prisma.InputJsonValue | null;
  metadata?: Prisma.InputJsonValue | null;
  resolutionNote?: string | null;
  resolvedByUserId?: string | null;
}

export interface OperationalSyncFailureAdminFilters {
  marketplaceAccountId?: string;
  userId?: string;
  marketplace?: Marketplace;
  queueName?: string;
  source?: string;
  phase?: string;
  status?: string;
  classification?: string;
  resourceType?: string;
  isSystemic?: boolean;
  from?: Date;
  to?: Date;
}
