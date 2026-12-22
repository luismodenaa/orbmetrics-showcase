import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace, MarketplaceAccount } from "@prisma/client";
import { AdsSyncService } from "@orbmetrics/workers/sync/services/ads-sync.service";

function account(overrides: Partial<MarketplaceAccount> = {}): MarketplaceAccount {
  return {
    id: "account-1",
    userId: "user-1",
    marketplace: Marketplace.MERCADO_LIVRE,
    isActive: true,
    actionRequiredReason: null,
    tokenStatus: "valid",
    advertiserId: null,
    advertiserSiteId: null,
    hasProductAds: false,
    ...overrides,
  } as MarketplaceAccount;
}

function createService(input: {
  advertiserInfo: { advertiserId: string; siteId: string } | null;
}) {
  let currentAccount = account();
  const updates: Array<{
    advertiserId: string | null;
    siteId: string | null;
    hasProductAds: boolean;
  }> = [];
  let discoveryCalls = 0;
  const integration = {
    capabilities: { ads: true },
    getValidToken: async () => "token",
    getAdvertiserId: async () => {
      discoveryCalls += 1;
      return input.advertiserInfo;
    },
  };
  const accountRepository = {
    findById: async () => currentAccount,
    updateAdvertiserId: async (
      _id: string,
      advertiserId: string | null,
      siteId: string | null,
      hasProductAds: boolean,
    ) => {
      updates.push({ advertiserId, siteId, hasProductAds });
      currentAccount = account({
        advertiserId,
        advertiserSiteId: siteId,
        hasProductAds,
      });
      return currentAccount;
    },
  };
  const service = new AdsSyncService(
    { resolve: () => integration } as never,
    {} as never,
    {} as never,
    { checkHealth: async () => undefined } as never,
    accountRepository as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );
  return { service, updates, discoveryCalls: () => discoveryCalls };
}

describe("AdsSyncService Product Ads discovery", () => {
  it("descobre e persiste advertiserId antes do primeiro refresh", async () => {
    const fixture = createService({
      advertiserInfo: { advertiserId: "advertiser-1", siteId: "MLB" },
    });

    const discovered = await fixture.service.ensureProductAdsIdentity(
      "account-1",
      Marketplace.MERCADO_LIVRE,
    );

    assert.equal(fixture.discoveryCalls(), 1);
    assert.deepEqual(fixture.updates, [
      {
        advertiserId: "advertiser-1",
        siteId: "MLB",
        hasProductAds: true,
      },
    ]);
    assert.equal(discovered?.hasProductAds, true);
  });

  it("persiste a ausência de Product Ads sem falhar o fluxo", async () => {
    const fixture = createService({ advertiserInfo: null });

    const discovered = await fixture.service.ensureProductAdsIdentity(
      "account-1",
      Marketplace.MERCADO_LIVRE,
    );

    assert.equal(fixture.discoveryCalls(), 1);
    assert.deepEqual(fixture.updates, [
      { advertiserId: null, siteId: null, hasProductAds: false },
    ]);
    assert.equal(discovered?.hasProductAds, false);
  });

  it("não redescobre advertiser durante o refresh de conta sem Product Ads", async () => {
    const fixture = createService({
      advertiserInfo: { advertiserId: "advertiser-1", siteId: "MLB" },
    });

    const result = await fixture.service.refreshRecentSnapshots(
      "account-1",
      Marketplace.MERCADO_LIVRE,
    );

    assert.deepEqual(result, {
      campaignRows: 0,
      itemRows: 0,
      partialFailuresCount: 0,
    });
    assert.equal(fixture.discoveryCalls(), 0);
    assert.deepEqual(fixture.updates, []);
  });
});
