import type { MarketplaceAccount } from "@prisma/client";

export interface MarketplaceAccountResponseDto {
  id: string;
  userId: string;
  companyId: string;
  marketplace: MarketplaceAccount["marketplace"];
  externalId: string;
  tokenExpiresAt: Date;
  sellerName: string | null;
  isRefreshing: boolean;
  isActive: boolean;
  billingSuspendedAt: Date | null;
  syncStatus: string;
  syncProgress: number;
  lastSyncAt: Date | null;
  advertiserId: string | null;
  advertiserSiteId: string | null;
  hasProductAds: boolean;
  tokenStatus: string;
  actionRequiredReason: MarketplaceAccount["actionRequiredReason"];
  actionRequiredAt: Date | null;
  taxRegime: MarketplaceAccount["taxRegime"];
  taxRatePercent: number | null;
  taxConfigNotes: string | null;
  taxIrpjPercent: number | null;
  taxCsllPercent: number | null;
  taxPisPercent: number | null;
  taxCofinsPercent: number | null;
  taxIcmsPercent: number | null;
  taxIssPercent: number | null;
  taxConfiguredAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export function toMarketplaceAccountResponseDto(
  account: MarketplaceAccount,
): MarketplaceAccountResponseDto {
  return {
    id: account.id,
    userId: account.userId,
    companyId: account.companyId,
    marketplace: account.marketplace,
    externalId: account.externalId,
    tokenExpiresAt: account.tokenExpiresAt,
    sellerName: account.sellerName ?? null,
    isRefreshing: account.isRefreshing,
    isActive: account.isActive,
    billingSuspendedAt: account.billingSuspendedAt ?? null,
    syncStatus: account.syncStatus,
    syncProgress: account.syncProgress,
    lastSyncAt: account.lastSyncAt ?? null,
    advertiserId: account.advertiserId ?? null,
    advertiserSiteId: account.advertiserSiteId ?? null,
    hasProductAds: account.hasProductAds,
    tokenStatus: account.tokenStatus,
    actionRequiredReason: account.actionRequiredReason,
    actionRequiredAt: account.actionRequiredAt ?? null,
    taxRegime: account.taxRegime,
    taxRatePercent: account.taxRatePercent ?? null,
    taxConfigNotes: account.taxConfigNotes ?? null,
    taxIrpjPercent: account.taxIrpjPercent ?? null,
    taxCsllPercent: account.taxCsllPercent ?? null,
    taxPisPercent: account.taxPisPercent ?? null,
    taxCofinsPercent: account.taxCofinsPercent ?? null,
    taxIcmsPercent: account.taxIcmsPercent ?? null,
    taxIssPercent: account.taxIssPercent ?? null,
    taxConfiguredAt: account.taxConfiguredAt ?? null,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
}
