import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PrivacyService } from "@orbmetrics/api/privacy/privacy.service";
import { SYNC_QUEUES } from "@orbmetrics/core";

describe("PrivacyService | Shopee Ads", () => {
  it("inclui as quatro filas no expurgo e remove caches particionados", async () => {
    const queue = {};
    const deletedKeys: string[] = [];
    const deletedPatterns: string[] = [];
    const service = Object.assign(Object.create(PrivacyService.prototype), {
      cacheService: {
        del: async (...keys: string[]) => deletedKeys.push(...keys),
        delPattern: async (pattern: string) => deletedPatterns.push(pattern),
      },
      shopeeAdsReconcileQueue: queue,
      shopeeAdsAuditQueue: queue,
      shopeeAdsLiveCostQueue: queue,
      shopeeAdsBackfillQueue: queue,
    }) as PrivacyService;
    const internal = service as unknown as {
      syncQueues(): Array<{ name: string }>;
      purgeCaches(userId: string, scope: Record<string, unknown>): Promise<void>;
    };

    const names = internal.syncQueues().map((entry) => entry.name);
    assert.deepEqual(
      names.filter((name) => name.startsWith("marketplace.shopee.ads.")),
      [
        SYNC_QUEUES.SHOPEE_ADS_RECONCILE,
        SYNC_QUEUES.SHOPEE_ADS_AUDIT,
        SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH,
        SYNC_QUEUES.SHOPEE_ADS_BACKFILL,
      ],
    );

    await internal.purgeCaches("user-1", {
      marketplaceAccountIds: ["account-1"],
      advertiserIds: [],
      orderExternalIds: [],
      externalUserIds: [],
    });
    assert.ok(
      deletedKeys.includes("ads-live-cost:source-date:account-1"),
    );
    assert.ok(deletedKeys.includes("shopee_ads_rl:shop:account-1"));
    assert.ok(
      deletedPatterns.includes("ads-live-cost:current:account-1:*"),
    );
    assert.ok(
      deletedPatterns.includes("ads-read:shopee:account-1:*"),
    );
    assert.ok(
      deletedPatterns.includes("shopee_ads_rl:endpoint:account-1:*"),
    );
  });
});
