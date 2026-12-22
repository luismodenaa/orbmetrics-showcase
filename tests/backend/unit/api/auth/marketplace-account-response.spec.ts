import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { toMarketplaceAccountResponseDto } from "@orbmetrics/api/marketplace-accounts/dto/marketplace-account-response.dto";

describe("MarketplaceAccountResponseDto", () => {
  it("expõe billingSuspendedAt sem reinterpretar o timestamp", () => {
    const billingSuspendedAt = new Date("2026-08-26T14:30:00.000Z");
    const account = {
      id: "account-1",
      userId: "user-1",
      companyId: "company-1",
      marketplace: Marketplace.SHOPEE,
      externalId: "321",
      accessToken: "access-secret",
      refreshToken: "refresh-secret",
      tokenExpiresAt: new Date("2026-08-26T15:30:00.000Z"),
      sellerName: null,
      isRefreshing: false,
      isActive: false,
      billingSuspendedAt,
      syncStatus: "completed",
      syncProgress: 100,
      lastSyncAt: null,
      advertiserId: null,
      advertiserSiteId: null,
      hasProductAds: false,
      tokenStatus: "healthy",
      actionRequiredReason: null,
      actionRequiredAt: null,
      actionRequiredPreviousSyncStatus: null,
      actionRequiredOccurrence: 0,
      taxRegime: null,
      taxRatePercent: null,
      taxConfigNotes: null,
      taxIrpjPercent: null,
      taxCsllPercent: null,
      taxPisPercent: null,
      taxCofinsPercent: null,
      taxIcmsPercent: null,
      taxIssPercent: null,
      taxConfiguredAt: null,
      reputationLevelId: null,
      reputationPowerSeller: null,
      reputationPositiveRate: null,
      reputationNegativeRate: null,
      reputationNeutralRate: null,
      reputationClaimsRate: null,
      reputationDelayedRate: null,
      reputationCancellationsRate: null,
      reputationTotalSales: null,
      reputationCompletedSales: null,
      reputationSales60d: null,
      reputationLastSyncedAt: null,
      createdAt: new Date("2026-08-26T13:00:00.000Z"),
      updatedAt: new Date("2026-08-26T14:00:00.000Z"),
    };

    const response = toMarketplaceAccountResponseDto(account);
    assert.equal(response.billingSuspendedAt, billingSuspendedAt);
    assert.equal("accessToken" in response, false);
    assert.equal("refreshToken" in response, false);

    assert.equal(
      toMarketplaceAccountResponseDto({
        ...account,
        billingSuspendedAt: null,
      }).billingSuspendedAt,
      null,
    );
  });
});
