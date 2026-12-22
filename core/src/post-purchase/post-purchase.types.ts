import type { Marketplace, Prisma } from "@prisma/client";

export const RETURN_INACTIVE_STATUSES = new Set([
  "cancelled",
  "failed",
  "expired",
  "pending_cancel",
]);

export interface UpsertPostPurchaseClaimInput {
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  externalClaimId: string;
  resource?: string | null;
  status?: string | null;
  stage?: string | null;
  type?: string | null;
  reasonId?: string | null;
  relatedEntities?: Prisma.InputJsonValue | null;
  raw?: Prisma.InputJsonValue | null;
  dateCreated?: Date | null;
  lastUpdated?: Date | null;
}

export interface UpsertMarketplaceReturnInput {
  marketplaceAccountId: string;
  postPurchaseClaimId?: string | null;
  userId: string;
  marketplace: Marketplace;
  externalClaimId: string;
  externalReturnId: string;
  orderExternalId: string;
  itemId?: string | null;
  variationId?: string | null;
  contextType?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  subtype?: string | null;
  status?: string | null;
  statusMoney?: string | null;
  refundAt?: string | null;
  totalQuantity?: number | null;
  returnQuantity?: number | null;
  raw?: Prisma.InputJsonValue | null;
  dateCreated?: Date | null;
  dateClosed?: Date | null;
  lastUpdated?: Date | null;
}

export interface SyncPostPurchaseClaimResult {
  claimId: string;
  returnedOrderExternalIds: string[];
}

export interface PostPurchaseReconcileFailure {
  claimId: string;
  error: string;
  statusCode?: number | null;
}

export interface PostPurchaseReconcileResult {
  windowFrom: Date;
  windowTo: Date;
  pagesFetched: number;
  claimsSeen: number;
  claimsSkippedUnchanged: number;
  claimsSynced: number;
  claimsWithoutReturn: number;
  returnsFetched: number;
  returnedOrderExternalIds: string[];
  failures: PostPurchaseReconcileFailure[];
}

export function isActiveMarketplaceReturn(input: {
  status?: string | null;
  statusMoney?: string | null;
}): boolean {
  const status = input.status?.trim().toLowerCase();
  const statusMoney = input.statusMoney?.trim().toLowerCase();
  if (statusMoney === "refunded") return true;
  if (!status) return false;
  return !RETURN_INACTIVE_STATUSES.has(status);
}
