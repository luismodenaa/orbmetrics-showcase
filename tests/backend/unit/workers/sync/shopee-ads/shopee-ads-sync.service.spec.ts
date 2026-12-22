import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { ShopeeAdsSyncService } from "@orbmetrics/workers/sync/shopee-ads/shopee-ads-sync.service";
import {
  SHOPEE_ADS_QUEUES,
  SHOPEE_ADS_STAGES,
} from "@orbmetrics/workers/sync/shopee-ads/shopee-ads.types";

const activeAccount = {
  id: "account-1",
  userId: "user-1",
  marketplace: Marketplace.SHOPEE,
  isActive: true,
  actionRequiredReason: null,
  billingSuspendedAt: null,
};

const activeConnection = {
  isActive: true,
  tokenStatus: "healthy",
  permissionStatus: "verified",
  coverage: {
    accountDaily: true,
    accountHourly: true,
    campaigns: true,
    campaignHourly: true,
    gmsCampaign: true,
    gmsItem: true,
    auxiliary: true,
  },
};

const available = {
  spend: true,
  impressions: true,
  clicks: true,
  ctr: true,
  directGmv: true,
  broadGmv: true,
  directOrders: true,
  broadOrders: true,
  directItemsSold: true,
  broadItemsSold: true,
  costPerConversion: true,
};

function metric(overrides: Record<string, unknown> = {}) {
  return {
    spend: 10,
    impressions: 100,
    clicks: 5,
    ctr: 5,
    directGmv: 40,
    broadGmv: 100,
    directOrders: 1,
    broadOrders: 2,
    directItemsSold: 1,
    broadItemsSold: 3,
    costPerConversion: 5,
    availability: available,
    ...overrides,
  };
}

function connectionWith(
  coverage: Partial<(typeof activeConnection)["coverage"]>,
) {
  return {
    ...activeConnection,
    permissionStatus: "partial",
    coverage: Object.fromEntries(
      Object.keys(activeConnection.coverage).map((key) => [
        key,
        coverage[key as keyof typeof coverage] ?? false,
      ]),
    ),
  };
}

describe("ShopeeAdsSyncService", () => {
  it("reports an ineligible live cost without writing cache", async () => {
    let writes = 0;
    const service = new ShopeeAdsSyncService(
      {} as never,
      { findById: async () => ({ ...activeAccount, isActive: false }) } as never,
      {} as never, {} as never,
      { set: async () => { writes++; } } as never,
    );
    const result = await service.execute(SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH, {
      marketplaceAccountId: activeAccount.id, dateFromKey: "2026-11-03",
      dateToKey: "2026-11-03", stage: SHOPEE_ADS_STAGES.LIVE_COST,
    });
    assert.deepEqual(result, { rows: 0, liveCostOutcome: "skipped_ineligible" });
    assert.equal(writes, 0);
  });

  it("reports a cache write only after all writes, and preserves partial failures", async () => {
    const original = new Error("cache failure");
    let rejectWrite = true;
    let calls = 0;
    let release: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => { release = resolve; });
    const service = new ShopeeAdsSyncService(
      { resolve: () => ({ ads: { getAccountHourlyPerformance: async () => [] } }) } as never,
      { findById: async () => activeAccount } as never,
      { findActiveByMarketplaceAccountId: async () => activeConnection } as never,
      {} as never,
      { set: async () => { calls++; if (calls % 3 === 0) { if (rejectWrite) throw original; await pending; } } } as never,
    );
    const data = { marketplaceAccountId: activeAccount.id, dateFromKey: "2026-11-03", dateToKey: "2026-11-03", stage: SHOPEE_ADS_STAGES.LIVE_COST };
    await assert.rejects(() => service.execute(SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH, data), (error) => error === original);
    rejectWrite = false;
    let finished = false;
    const execution = service.execute(SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH, data).then((result) => { finished = true; return result; });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(finished, false);
    release?.();
    const result = await execution;
    assert.equal(result.liveCostOutcome, "cache_written");
    assert.ok(result.liveCostCapturedAt && !Number.isNaN(Date.parse(result.liveCostCapturedAt)));
    assert.equal(calls, 6);
  });
  it("does no provider call when the base account is inactive", async () => {
    let providerCalls = 0;
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            getAccountDailyPerformance: async () => {
              providerCalls += 1;
              return [];
            },
          },
        }),
      } as never,
      {
        findById: async () => ({ ...activeAccount, isActive: false }),
      } as never,
      {
        findActiveByMarketplaceAccountId: async () => activeConnection,
        update: async () => activeConnection,
      } as never,
      {} as never,
      {} as never,
    );

    const result = await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-23",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.ACCOUNT,
    });
    assert.deepEqual(result, { rows: 0 });
    assert.equal(providerCalls, 0);
  });

  it("uses one shop-level hourly call, accumulates buckets, and rolls Redis by day", async () => {
    const calls: string[] = [];
    const writes: Array<{
      key: string;
      payload: Record<string, unknown>;
      ttl: number;
    }> = [];
    const ads = {
      getAccountHourlyPerformance: async (
        _accountId: string,
        input: { performanceDate: string },
      ) => {
        calls.push(input.performanceDate);
        return [
          { dayKey: input.performanceDate, hour: 10, spend: 2.5 },
          { dayKey: input.performanceDate, hour: 9, spend: 1 },
        ];
      },
    };
    const service = new ShopeeAdsSyncService(
      { resolve: () => ({ ads }) } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () => activeConnection,
        update: async () => activeConnection,
      } as never,
      {} as never,
      {
        set: async (
          key: string,
          payload: Record<string, unknown>,
          ttl: number,
        ) => writes.push({ key, payload, ttl }),
      } as never,
    );

    for (const sourceDate of ["2026-08-24", "2026-08-25"]) {
      await service.execute(SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH, {
        marketplaceAccountId: activeAccount.id,
        dateFromKey: sourceDate,
        dateToKey: sourceDate,
        stage: SHOPEE_ADS_STAGES.LIVE_COST,
      });
    }

    assert.deepEqual(calls, ["2026-08-24", "2026-08-25"]);
    assert.equal(writes.length, 6);
    assert.equal(
      writes[0]?.key,
      `ads-live-cost:source-date:${activeAccount.id}`,
    );
    assert.equal(
      writes[1]?.key,
      `ads-live-cost:current:${activeAccount.id}:2026-08-24`,
    );
    assert.equal(
      writes[2]?.key,
      `ads-live-cost:history:${activeAccount.id}:2026-08-24`,
    );
    assert.equal(
      writes[3]?.key,
      `ads-live-cost:source-date:${activeAccount.id}`,
    );
    assert.equal(
      writes[4]?.key,
      `ads-live-cost:current:${activeAccount.id}:2026-08-25`,
    );
    assert.equal(
      writes[5]?.key,
      `ads-live-cost:history:${activeAccount.id}:2026-08-25`,
    );
    assert.equal(writes[0]?.ttl, 36 * 60 * 60);
    assert.equal(writes[1]?.payload.amount, 3.5);
    assert.equal(writes[1]?.payload.marketplace, Marketplace.SHOPEE);
    const firstHistory = writes[2]?.payload as unknown as Array<
      Record<string, unknown>
    >;
    assert.deepEqual(
      firstHistory.map(
        ({ amount, sourceDate, sourceMetricFamily, coverage }) => ({
          amount,
          sourceDate,
          sourceMetricFamily,
          coverage,
        }),
      ),
      [
        {
          amount: 1,
          sourceDate: "2026-08-24",
          sourceMetricFamily: "shopee.account.hourly",
          coverage: "partial",
        },
        {
          amount: 3.5,
          sourceDate: "2026-08-24",
          sourceMetricFamily: "shopee.account.hourly",
          coverage: "partial",
        },
      ],
    );
    assert.ok(
      firstHistory.every(
        (point) => !Number.isNaN(Date.parse(String(point.capturedAt))),
      ),
    );
    const secondHistory = writes[5]?.payload as unknown as Array<
      Record<string, unknown>
    >;
    assert.ok(
      secondHistory.every((point) => point.sourceDate === "2026-08-25"),
    );
    assert.equal(
      writes[1]?.payload.sourceMetricFamily,
      "shopee.account.hourly",
    );
  });

  it("persists broad GMV as total without adding direct GMV on replay", async () => {
    const writes: Array<Array<Record<string, unknown>>> = [];
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            getAccountDailyPerformance: async () => [
              {
                dayKey: "2026-08-24",
                spend: 10,
                impressions: 100,
                clicks: 5,
                ctr: 5,
                directGmv: 40,
                broadGmv: 100,
                directOrders: 1,
                broadOrders: 2,
                directItemsSold: 1,
                broadItemsSold: 3,
                costPerConversion: 5,
                availability: available,
              },
            ],
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () => activeConnection,
        update: async () => activeConnection,
      } as never,
      {
        getOrCreateAuditRun: async () => ({ id: "account-reconcile-run" }),
        stageAccountAuditPage: async (
          _runId: string,
          rows: Array<Record<string, unknown>>,
        ) => writes.push(rows),
        promoteShopeeAdsAuditBundle: async () => undefined,
      } as never,
      {} as never,
    );
    const job = {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-23",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.ACCOUNT,
    };

    await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, job);
    await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, job);

    assert.deepEqual(writes[0], writes[1]);
    assert.equal(writes[0]?.[0]?.totalAmount, 100);
    assert.equal(writes[0]?.[0]?.directAmount, 40);
    assert.equal(writes[0]?.[0]?.indirectAmount, 0);
  });

  it("stages and promotes authoritative account audit rows atomically", async () => {
    const calls: string[] = [];
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            getAccountDailyPerformance: async () => [
              { dayKey: "2026-08-24", ...metric() },
            ],
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () =>
          connectionWith({ accountDaily: true }),
        update: async () => {
          calls.push("connection-updated");
        },
      } as never,
      {
        getOrCreateAuditRun: async () => ({ id: "account-run" }),
        stageAccountAuditPage: async () => calls.push("account-staged"),
        promoteShopeeAdsAuditBundle: async () => calls.push("account-promoted"),
      } as never,
      {} as never,
    );

    const result = await service.execute(SHOPEE_ADS_QUEUES.AUDIT, {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-17",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.ACCOUNT,
    });
    assert.equal(result.rows, 1);
    assert.deepEqual(result.runIds, { account: "account-run" });
    assert.equal(result.nextStage, SHOPEE_ADS_STAGES.CAMPAIGNS);
    assert.deepEqual(calls, ["account-staged"]);
  });

  it("paginates campaign snapshots, reuses GMS cache, and preserves broad attribution", async () => {
    const snapshots: Array<Array<Record<string, unknown>>> = [];
    const cacheWrites: string[] = [];
    let page = 0;
    const gms = [
      {
        campaignId: "campaign-1",
        campaignType: "PRODUCT_MANUAL",
        dayKey: "2026-08-24",
        ...metric({ spend: 0 }),
      },
      {
        campaignId: "campaign-2",
        campaignType: "PRODUCT_AUTO",
        dayKey: "2026-08-24",
        ...metric({
          directGmv: null,
          broadGmv: null,
          directOrders: null,
          broadOrders: null,
          directItemsSold: null,
          broadItemsSold: null,
          costPerConversion: null,
          availability: Object.fromEntries(
            Object.keys(available).map((key) => [key, false]),
          ),
        }),
      },
    ];
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            listCampaignIds: async () => {
              page += 1;
              return page === 1
                ? {
                    campaignIds: ["campaign-1"],
                    hasNextPage: true,
                    nextOffset: 100,
                  }
                : {
                    campaignIds: ["campaign-2"],
                    hasNextPage: false,
                    nextOffset: null,
                  };
            },
            getCampaignSettings: async (
              _id: string,
              input: { campaignIds: string[] },
            ) =>
              input.campaignIds[0] === "campaign-1"
                ? [
                    {
                      campaignId: "campaign-1",
                      name: "Campaign One",
                      status: "ongoing",
                      strategy: "roas",
                      budget: 50,
                      roasTarget: 4,
                    },
                  ]
                : [],
            getCampaignDailyPerformance: async (
              _id: string,
              input: { campaignIds: string[] },
            ) => [
              {
                campaignId: input.campaignIds[0],
                campaignType:
                  input.campaignIds[0] === "campaign-1"
                    ? "PRODUCT_MANUAL"
                    : "PRODUCT_AUTO",
                dayKey: "2026-08-24",
                ...metric({
                  directGmv: null,
                  broadGmv: null,
                  directOrders: null,
                  broadOrders: null,
                  directItemsSold: null,
                  broadItemsSold: null,
                  availability: {
                    ...available,
                    directGmv: false,
                    broadGmv: false,
                    directOrders: false,
                    broadOrders: false,
                    directItemsSold: false,
                    broadItemsSold: false,
                  },
                }),
              },
            ],
            getGmsCampaignPerformance: async () => gms,
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () => activeConnection,
        update: async () => activeConnection,
      } as never,
      {
        getOrCreateAuditRun: async () => ({ id: "campaign-reconcile-run" }),
        stageCampaignAuditPage: async (
          _runId: string,
          rows: Array<Record<string, unknown>>,
        ) => snapshots.push(rows),
        promoteShopeeAdsAuditBundle: async () => undefined,
      } as never,
      {
        get: async () => (cacheWrites.length > 0 ? gms : null),
        set: async (key: string) => cacheWrites.push(key),
      } as never,
    );
    const base = {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-23",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.CAMPAIGNS,
    };

    const first = await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, base);
    const second = await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, {
      ...base,
      cursor: 100,
      runId: first.runId,
    });

    assert.deepEqual(first, {
      rows: 2,
      nextStage: SHOPEE_ADS_STAGES.CAMPAIGNS,
      nextCursor: 100,
      runId: "campaign-reconcile-run",
      runIds: { campaigns: "campaign-reconcile-run" },
    });
    assert.equal(second.nextStage, SHOPEE_ADS_STAGES.ITEMS);
    assert.equal(cacheWrites.length, 1);
    assert.equal(snapshots[0]?.[0]?.campaignName, "Campaign One");
    assert.equal(snapshots[0]?.[0]?.totalAmount, 100);
    assert.equal(snapshots[0]?.[0]?.directAmount, 40);
    assert.equal(snapshots[0]?.[1]?.campaignId, "campaign-2");
    assert.equal(snapshots[1]?.[0]?.campaignName, "campaign-2");
  });

  it("promotes campaign audit without rebuilding shop-level account totals", async () => {
    const calls: Array<Record<string, unknown>> = [];
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            listCampaignIds: async () => ({
              campaignIds: ["campaign-1"],
              hasNextPage: false,
              nextOffset: null,
            }),
            getCampaignSettings: async () => [],
            getCampaignDailyPerformance: async () => [
              {
                campaignId: "campaign-1",
                campaignType: "PRODUCT_MANUAL",
                dayKey: "2026-08-24",
                ...metric(),
              },
            ],
            getGmsCampaignPerformance: async () => [],
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () =>
          connectionWith({ campaigns: true }),
        update: async () => activeConnection,
      } as never,
      {
        getOrCreateAuditRun: async () => ({ id: "campaign-run" }),
        stageCampaignAuditPage: async () => undefined,
        promoteShopeeAdsAuditBundle: async (input: Record<string, unknown>) =>
          calls.push(input),
      } as never,
      {} as never,
    );

    const result = await service.execute(SHOPEE_ADS_QUEUES.AUDIT, {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-17",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.CAMPAIGNS,
    });
    assert.equal(calls.length, 0);
    assert.equal(result.nextStage, SHOPEE_ADS_STAGES.ITEMS);
    assert.equal(result.rows, 1);
  });

  it("stages and resumes item audit pages idempotently", async () => {
    let page = 0;
    const staged: Array<Record<string, unknown>> = [];
    let promoted = 0;
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            getGmsItemPerformance: async () => {
              page += 1;
              return {
                rows: [
                  {
                    itemId: `item-${page}`,
                    campaignId: "campaign-1",
                    campaignType: "SHOP_GMV_MAX",
                    dayKey: "2026-08-24",
                    ...metric(),
                  },
                ],
                hasNextPage: page === 1,
                nextOffset: page === 1 ? 100 : null,
              };
            },
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () =>
          connectionWith({ gmsItem: true }),
        update: async () => activeConnection,
      } as never,
      {
        getOrCreateAuditRun: async () => ({ id: "item-run" }),
        stageItemAuditPage: async (
          runId: string,
          _rows: unknown[],
          nextOffset: number | null,
        ) => staged.push({ runId, nextOffset }),
        promoteShopeeAdsAuditBundle: async () => {
          promoted += 1;
        },
      } as never,
      {} as never,
    );
    const base = {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-24",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.ITEMS,
    };

    const first = await service.execute(SHOPEE_ADS_QUEUES.BACKFILL, base);
    const second = await service.execute(SHOPEE_ADS_QUEUES.BACKFILL, {
      ...base,
      cursor: 100,
      runId: first.runId,
    });
    assert.equal(first.nextCursor, 100);
    assert.equal(second.rows, 1);
    assert.deepEqual(second.runIds, { items: "item-run" });
    assert.deepEqual(staged, [
      { runId: "item-run", nextOffset: 100 },
      { runId: "item-run", nextOffset: null },
    ]);
    assert.equal(promoted, 1);
  });

  it("processes GMV Max items one civil day at a time before bundle promotion", async () => {
    const providerRanges: Array<{ dateFrom: string; dateTo: string }> = [];
    const promotions: Array<Record<string, unknown>> = [];
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            getGmsItemPerformance: async (
              _accountId: string,
              range: { dateFrom: string; dateTo: string },
            ) => {
              providerRanges.push(range);
              return { rows: [], hasNextPage: false, nextOffset: null };
            },
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () =>
          connectionWith({ gmsItem: true }),
        update: async () => activeConnection,
      } as never,
      {
        getOrCreateAuditRun: async () => ({ id: "item-range-run" }),
        stageItemAuditPage: async () => undefined,
        promoteShopeeAdsAuditBundle: async (input: Record<string, unknown>) =>
          promotions.push(input),
      } as never,
      {} as never,
    );
    const base = {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-23",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.ITEMS,
    };
    const first = await service.execute(SHOPEE_ADS_QUEUES.AUDIT, base);
    assert.equal(first.sourceDateKey, "2026-08-24");
    assert.equal(promotions.length, 0);
    await service.execute(SHOPEE_ADS_QUEUES.AUDIT, {
      ...base,
      sourceDateKey: first.sourceDateKey,
      runIds: first.runIds,
    });

    assert.deepEqual(providerRanges, [
      {
        dateFrom: "2026-08-23",
        dateTo: "2026-08-23",
        offset: 0,
        limit: 100,
      },
      {
        dateFrom: "2026-08-24",
        dateTo: "2026-08-24",
        offset: 0,
        limit: 100,
      },
    ]);
    assert.equal(promotions.length, 1);
  });

  it("rejects invalid backfill before any account or provider call", async () => {
    let accountCalls = 0;
    const service = new ShopeeAdsSyncService(
      {} as never,
      {
        findById: async () => {
          accountCalls += 1;
          return activeAccount;
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
    );
    await assert.rejects(() =>
      service.execute(SHOPEE_ADS_QUEUES.BACKFILL, {
        marketplaceAccountId: activeAccount.id,
        dateFromKey: "2026-01-01",
        dateToKey: "2026-08-24",
        stage: SHOPEE_ADS_STAGES.ACCOUNT,
      }),
    );
    assert.equal(accountCalls, 0);
  });

  it("keeps unavailable metrics at zero with provider availability false", async () => {
    const writes: Array<Array<Record<string, unknown>>> = [];
    const unavailable = Object.fromEntries(
      Object.keys(available).map((key) => [key, false]),
    );
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            getAccountDailyPerformance: async () => [
              {
                dayKey: "2026-08-24",
                ...metric({
                  spend: 0,
                  impressions: 0,
                  clicks: 0,
                  ctr: null,
                  directGmv: null,
                  broadGmv: null,
                  directOrders: null,
                  broadOrders: null,
                  directItemsSold: null,
                  broadItemsSold: null,
                  costPerConversion: null,
                  availability: unavailable,
                }),
              },
            ],
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () =>
          connectionWith({ accountDaily: true }),
        update: async () => activeConnection,
      } as never,
      {
        getOrCreateAuditRun: async () => ({ id: "unavailable-run" }),
        stageAccountAuditPage: async (
          _runId: string,
          rows: Array<Record<string, unknown>>,
        ) => writes.push(rows),
        promoteShopeeAdsAuditBundle: async () => undefined,
      } as never,
      {} as never,
    );
    await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-24",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.ACCOUNT,
    });
    assert.equal(writes[0]?.[0]?.totalAmount, 0);
    assert.equal(writes[0]?.[0]?.cpc, 0);
    assert.equal(writes[0]?.[0]?.roas, 0);
    assert.deepEqual(writes[0]?.[0]?.metricAvailability, {
      adSpend: "unavailable",
      impressions: "unavailable",
      clicks: "unavailable",
      ctr: "unavailable",
      cpc: "unavailable",
      acos: "unavailable",
      roas: "unavailable",
      cvr: "unavailable",
      totalAttributedRevenue: "unavailable",
      directGmv: "unavailable",
      broadGmv: "unavailable",
      indirectAmount: "unavailable",
      attributedOrders: "unavailable",
      attributedItemsSold: "unavailable",
      organicUnits: "unavailable",
      organicRevenue: "unavailable",
      sov: "unavailable",
      financials: "unavailable",
    });
  });

  it("preserva campanhas sem performance e vínculos de itens como indisponíveis", async () => {
    const campaignRows: Array<Record<string, unknown>> = [];
    const itemStages: Array<{
      rows: Array<Record<string, unknown>>;
      nextOffset: number | null;
    }> = [];
    let promoted: Record<string, unknown> | undefined;
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            listCampaignIds: async () => ({
              campaignIds: ["campaign-link"],
              hasNextPage: false,
              nextOffset: null,
            }),
            getCampaignSettings: async () => [
              {
                campaignId: "campaign-link",
                campaignType: "PRODUCT_MANUAL",
                name: "Manual sem entrega",
                status: "ongoing",
                strategy: "manual",
                budget: 20,
                itemIds: ["item-1", "item-1", "item-2"],
                roasTarget: null,
              },
            ],
            getCampaignDailyPerformance: async () => [],
            getGmsCampaignPerformance: async () => [],
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () =>
          connectionWith({ campaigns: true }),
        update: async () => activeConnection,
      } as never,
      {
        getOrCreateAuditRun: async (input: { kind: string }) => ({
          id: input.kind === "CAMPAIGN" ? "campaign-run" : "item-run",
        }),
        stageCampaignAuditPage: async (
          _runId: string,
          rows: Array<Record<string, unknown>>,
        ) => campaignRows.push(...rows),
        stageItemAuditPage: async (
          _runId: string,
          rows: Array<Record<string, unknown>>,
          nextOffset: number | null,
        ) => itemStages.push({ rows, nextOffset }),
        promoteShopeeAdsAuditBundle: async (input: Record<string, unknown>) => {
          promoted = input;
        },
      } as never,
      {} as never,
    );

    const result = await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-23",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.CAMPAIGNS,
    });

    assert.equal(campaignRows.length, 1);
    assert.equal(
      campaignRows[0]?.sourceMetricFamily,
      "shopee.campaign.setting",
    );
    assert.equal(
      (campaignRows[0]?.metricAvailability as Record<string, string>).adSpend,
      "unavailable",
    );
    assert.equal(itemStages[0]?.rows.length, 2);
    assert.equal(itemStages[0]?.nextOffset, 0);
    assert.equal(
      Object.prototype.hasOwnProperty.call(itemStages[0]?.rows[0] ?? {}, "cvr"),
      false,
    );
    assert.equal(itemStages.length, 1);
    assert.equal(result.nextStage, SHOPEE_ADS_STAGES.ITEMS);
    assert.deepEqual(result.runIds, {
      campaigns: "campaign-run",
      items: "item-run",
    });
    assert.equal(promoted, undefined);
  });

  it("projeta métricas de campanha nos anúncios Shopee com um único produto", async () => {
    const itemRows: Array<Record<string, unknown>> = [];
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            listCampaignIds: async () => ({
              campaignIds: ["daily", "combined", "settings-only"],
              hasNextPage: false,
              nextOffset: null,
            }),
            getCampaignSettings: async () => [
              {
                campaignId: "daily",
                campaignType: "PRODUCT_AUTO",
                name: "Daily",
                status: "ongoing",
                itemIds: ["item-daily"],
              },
              {
                campaignId: "combined",
                campaignType: "ITEM_GMV_MAX",
                name: "Combined",
                status: "ongoing",
                itemIds: ["item-combined", "item-combined"],
              },
              {
                campaignId: "settings-only",
                campaignType: "PRODUCT_MANUAL",
                name: "Settings only",
                status: "ongoing",
                itemIds: ["item-settings"],
              },
            ],
            getCampaignDailyPerformance: async () => [
              {
                campaignId: "daily",
                campaignType: "PRODUCT_AUTO",
                dayKey: "2026-08-24",
                ...metric(),
              },
              {
                campaignId: "combined",
                campaignType: "ITEM_GMV_MAX",
                dayKey: "2026-08-24",
                ...metric({ spend: 12, broadGmv: 80 }),
              },
            ],
            getGmsCampaignPerformance: async () => [
              {
                campaignId: "combined",
                campaignType: "ITEM_GMV_MAX",
                dayKey: "2026-08-24",
                ...metric({ broadGmv: 120, broadItemsSold: 4 }),
              },
            ],
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () =>
          connectionWith({ campaigns: true, gmsCampaign: true }),
        update: async () => activeConnection,
      } as never,
      {
        getOrCreateAuditRun: async (input: { kind: string }) => ({
          id: input.kind === "CAMPAIGN" ? "campaign-run" : "item-run",
        }),
        stageCampaignAuditPage: async () => undefined,
        stageItemAuditPage: async (
          _runId: string,
          rows: Array<Record<string, unknown>>,
        ) => itemRows.push(...rows),
      } as never,
      {} as never,
    );

    await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-24",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.CAMPAIGNS,
    });

    assert.deepEqual(
      itemRows.map((row) => ({
        itemId: row.itemId,
        adSpend: row.adSpend,
        totalAmount: row.totalAmount,
        unitsQuantity: row.unitsQuantity,
        sourceMetricFamily: row.sourceMetricFamily,
      })),
      [
        {
          itemId: "item-daily",
          adSpend: 10,
          totalAmount: 100,
          unitsQuantity: 3,
          sourceMetricFamily: "shopee.campaign.daily.single-item",
        },
        {
          itemId: "item-combined",
          adSpend: 12,
          totalAmount: 120,
          unitsQuantity: 4,
          sourceMetricFamily: "shopee.campaign.daily+gms.single-item",
        },
        {
          itemId: "item-settings",
          adSpend: 0,
          totalAmount: 0,
          unitsQuantity: 0,
          sourceMetricFamily: "shopee.campaign.setting.single-item",
        },
      ],
    );
  });

  it("syncs GMS-only campaign data alongside an empty CPC listing", async () => {
    let gmsCalls = 0;
    const writes: Array<Array<Record<string, unknown>>> = [];
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            listCampaignIds: async () => ({
              campaignIds: [],
              hasNextPage: false,
              nextOffset: null,
            }),
            getCampaignSettings: async () => [],
            getCampaignDailyPerformance: async () => [],
            getGmsCampaignPerformance: async () => {
              gmsCalls += 1;
              return [
                {
                  campaignId: "gms-1",
                  campaignType: "SHOP_GMV_MAX",
                  dayKey: "2026-08-24",
                  ...metric(),
                },
              ];
            },
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () =>
          connectionWith({ gmsCampaign: true }),
        update: async () => activeConnection,
      } as never,
      {
        getOrCreateAuditRun: async () => ({ id: "gms-campaign-run" }),
        stageCampaignAuditPage: async (
          _runId: string,
          rows: Array<Record<string, unknown>>,
        ) => writes.push(rows),
        promoteShopeeAdsAuditBundle: async () => undefined,
      } as never,
      { get: async () => null, set: async () => undefined } as never,
    );
    const result = await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-24",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.CAMPAIGNS,
    });
    assert.equal(gmsCalls, 1);
    assert.equal(writes[0]?.length, 1);
    assert.equal(result.rows, 1);
    assert.deepEqual(result.runIds, { campaigns: "gms-campaign-run" });
  });

  it("fails open around the optional campaign metric cache", async () => {
    let providerCalls = 0;
    const service = new ShopeeAdsSyncService(
      {
        resolve: () => ({
          ads: {
            listCampaignIds: async () => ({
              campaignIds: [],
              hasNextPage: false,
              nextOffset: null,
            }),
            getCampaignSettings: async () => [],
            getCampaignDailyPerformance: async () => [],
            getGmsCampaignPerformance: async () => {
              providerCalls += 1;
              return [];
            },
          },
        }),
      } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () =>
          connectionWith({ gmsCampaign: true }),
        update: async () => activeConnection,
      } as never,
      {
        getOrCreateAuditRun: async () => ({ id: "cache-fail-run" }),
        stageCampaignAuditPage: async () => undefined,
        promoteShopeeAdsAuditBundle: async () => undefined,
      } as never,
      {
        get: async () => Promise.reject("cache-read"),
        set: async () => Promise.reject(new Error("cache-write")),
      } as never,
    );
    await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, {
      marketplaceAccountId: activeAccount.id,
      dateFromKey: "2026-08-24",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.CAMPAIGNS,
    });
    assert.equal(providerCalls, 1);
  });

  it("rejects each inactive account/connection gate before provider access", async () => {
    const accountCases = [
      null,
      { ...activeAccount, marketplace: Marketplace.AMAZON },
      { ...activeAccount, actionRequiredReason: "RECONNECT_REQUIRED" },
      { ...activeAccount, billingSuspendedAt: new Date() },
    ];
    for (const account of accountCases) {
      const service = new ShopeeAdsSyncService(
        { resolve: () => ({ ads: {} }) } as never,
        { findById: async () => account } as never,
        {
          findActiveByMarketplaceAccountId: async () => activeConnection,
        } as never,
        {} as never,
        {} as never,
      );
      assert.deepEqual(
        await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, {
          marketplaceAccountId: activeAccount.id,
          dateFromKey: "2026-08-23",
          dateToKey: "2026-08-24",
          stage: SHOPEE_ADS_STAGES.ACCOUNT,
        }),
        { rows: 0 },
      );
    }

    const connectionCases = [
      null,
      { ...activeConnection, isActive: false },
      { ...activeConnection, tokenStatus: "invalid" },
    ];
    for (const connection of connectionCases) {
      const service = new ShopeeAdsSyncService(
        { resolve: () => ({ ads: {} }) } as never,
        { findById: async () => activeAccount } as never,
        { findActiveByMarketplaceAccountId: async () => connection } as never,
        {} as never,
        {} as never,
      );
      assert.deepEqual(
        await service.execute(SHOPEE_ADS_QUEUES.RECONCILE, {
          marketplaceAccountId: activeAccount.id,
          dateFromKey: "2026-08-23",
          dateToKey: "2026-08-24",
          stage: SHOPEE_ADS_STAGES.ACCOUNT,
        }),
        { rows: 0 },
      );
    }

    const noAdapter = new ShopeeAdsSyncService(
      { resolve: () => ({ ads: undefined }) } as never,
      { findById: async () => activeAccount } as never,
      {
        findActiveByMarketplaceAccountId: async () => activeConnection,
      } as never,
      {} as never,
      {} as never,
    );
    assert.deepEqual(
      await noAdapter.execute(SHOPEE_ADS_QUEUES.RECONCILE, {
        marketplaceAccountId: activeAccount.id,
        dateFromKey: "2026-08-23",
        dateToKey: "2026-08-24",
        stage: SHOPEE_ADS_STAGES.ACCOUNT,
      }),
      { rows: 0 },
    );
  });

  it("marca todos os runs incompletos sem mascarar falha de cleanup", async () => {
    const failed: string[] = [];
    const scopes: Array<Record<string, unknown>> = [];
    const service = new ShopeeAdsSyncService(
      {} as never,
      {} as never,
      {} as never,
      {
        markIncompleteAuditRunsFailed: async (
          scope: Record<string, unknown>,
        ) => {
          scopes.push(scope);
          return 3;
        },
        markAuditRunFailed: async (runId: string) => {
          failed.push(runId);
          if (runId === "campaign-run") throw new Error("database unavailable");
        },
      } as never,
      {} as never,
    );

    await service.discardIncompleteRuns({
      marketplaceAccountId: "account-1",
      dateFromKey: "2026-08-23",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.ITEMS,
      runId: "item-run",
      runIds: {
        account: "account-run",
        campaigns: "campaign-run",
        items: "item-run",
      },
    });

    assert.deepEqual(failed.sort(), [
      "account-run",
      "campaign-run",
      "item-run",
    ]);
    assert.equal(scopes.length, 1);
    assert.equal(scopes[0]?.marketplaceAccountId, "account-1");
    assert.deepEqual(scopes[0]?.dateFrom, new Date("2026-08-23T00:00:00.000Z"));
    assert.deepEqual(scopes[0]?.dateTo, new Date("2026-08-24T00:00:00.000Z"));
  });
});
