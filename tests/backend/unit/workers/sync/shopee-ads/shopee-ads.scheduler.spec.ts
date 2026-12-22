import * as assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { SCHEDULER_DEFINITIONS } from "@orbmetrics/core";
import {
  SHOPEE_ADS_CRON,
  SHOPEE_ADS_TIMEZONE,
} from "@orbmetrics/workers/sync/shopee-ads/shopee-ads.config";
import { ShopeeAdsScheduler } from "@orbmetrics/workers/sync/shopee-ads/shopee-ads.scheduler";
import { SHOPEE_ADS_QUEUES } from "@orbmetrics/workers/sync/shopee-ads/shopee-ads.types";

describe("ShopeeAdsScheduler", () => {
  const originalEnabled = process.env.SHOPEE_ADS_SYNC_ENABLED;

  beforeEach(() => {
    process.env.SHOPEE_ADS_SYNC_ENABLED = "true";
  });

  afterEach(() => {
    if (originalEnabled === undefined) {
      delete process.env.SHOPEE_ADS_SYNC_ENABLED;
    } else {
      process.env.SHOPEE_ADS_SYNC_ENABLED = originalEnabled;
    }
  });

  it("keeps the required explicit Sao Paulo schedules", () => {
    assert.equal(SHOPEE_ADS_TIMEZONE, "America/Sao_Paulo");
    assert.deepEqual(SHOPEE_ADS_CRON, {
      reconcile: "15 11 * * *",
      audit: "40 22 * * *",
      liveCostRefresh: "10 * * * *",
    });
    assert.deepEqual(
      SCHEDULER_DEFINITIONS.filter((definition) =>
        definition.name.startsWith("scheduler.shopee.ads."),
      ).map(({ name, defaultPatterns, timezone }) => ({
        name,
        defaultPatterns,
        timezone,
      })),
      [
        {
          name: "scheduler.shopee.ads.reconcile",
          defaultPatterns: [SHOPEE_ADS_CRON.reconcile],
          timezone: SHOPEE_ADS_TIMEZONE,
        },
        {
          name: "scheduler.shopee.ads.audit",
          defaultPatterns: [SHOPEE_ADS_CRON.audit],
          timezone: SHOPEE_ADS_TIMEZONE,
        },
        {
          name: "scheduler.shopee.ads.live-cost.refresh",
          defaultPatterns: [SHOPEE_ADS_CRON.liveCostRefresh],
          timezone: SHOPEE_ADS_TIMEZONE,
        },
      ],
    );
  });

  it("enqueues only active, entitled, healthy Shopee Ads connections", async () => {
    const enqueued: string[] = [];
    const accounts = [
      {
        id: "eligible",
        marketplace: Marketplace.SHOPEE,
        isActive: true,
        actionRequiredReason: null,
        billingSuspendedAt: null,
      },
      {
        id: "billing-suspended",
        marketplace: Marketplace.SHOPEE,
        isActive: true,
        actionRequiredReason: null,
        billingSuspendedAt: new Date(),
      },
      {
        id: "action-required",
        marketplace: Marketplace.SHOPEE,
        isActive: true,
        actionRequiredReason: "RECONNECT_REQUIRED",
        billingSuspendedAt: null,
      },
      {
        id: "ml",
        marketplace: Marketplace.MERCADO_LIVRE,
        isActive: true,
        actionRequiredReason: null,
        billingSuspendedAt: null,
      },
      {
        id: "inactive",
        marketplace: Marketplace.SHOPEE,
        isActive: false,
        actionRequiredReason: null,
        billingSuspendedAt: null,
      },
    ];
    const scheduler = new ShopeeAdsScheduler(
      { findAllActiveAccounts: async () => accounts } as never,
      {
        findActiveByMarketplaceAccountId: async (id: string) =>
          id === "eligible"
            ? {
                isActive: true,
                tokenStatus: "healthy",
                permissionStatus: "partial",
                coverage: {
                  accountDaily: true,
                  accountHourly: false,
                  campaigns: false,
                  campaignHourly: false,
                  gmsCampaign: false,
                  gmsItem: false,
                  auxiliary: false,
                },
              }
            : null,
      } as never,
      { resolve: () => ({ ads: {} }) } as never,
      {
        pending: async () => 0,
        enqueue: async (
          _queue: string,
          data: { marketplaceAccountId: string },
        ) => enqueued.push(data.marketplaceAccountId),
      } as never,
    );

    await scheduler.scheduleReconcile();
    assert.deepEqual(enqueued, ["eligible"]);
  });

  it("does not gate live cost by legacy capability classifications", async () => {
    let enqueued = 0;
    const scheduler = new ShopeeAdsScheduler(
      {
        findAllActiveAccounts: async () => [
          {
            id: "partial",
            marketplace: Marketplace.SHOPEE,
            isActive: true,
            actionRequiredReason: null,
            billingSuspendedAt: null,
          },
        ],
      } as never,
      {
        findActiveByMarketplaceAccountId: async () => ({
          isActive: true,
          tokenStatus: "healthy",
          permissionStatus: "partial",
          coverage: {
            accountDaily: true,
            accountHourly: false,
            campaigns: false,
            campaignHourly: false,
            gmsCampaign: false,
            gmsItem: false,
            auxiliary: false,
          },
        }),
      } as never,
      { resolve: () => ({ ads: {} }) } as never,
      {
        pending: async () => 0,
        enqueue: async () => {
          enqueued += 1;
        },
      } as never,
    );

    await scheduler.scheduleLiveCostRefresh();
    assert.equal(enqueued, 1);
  });

  it("plans onboarding only on reconcile and avoids a duplicate regular job", async () => {
    const onboarding: string[] = [];
    const regular: string[] = [];
    const scheduler = new ShopeeAdsScheduler(
      {
        findAllActiveAccounts: async () => [
          {
            id: "new-connection",
            marketplace: Marketplace.SHOPEE,
            isActive: true,
            actionRequiredReason: null,
            billingSuspendedAt: null,
          },
        ],
      } as never,
      {
        findActiveByMarketplaceAccountId: async () => ({
          isActive: true,
          tokenStatus: "healthy",
          permissionStatus: "partial",
          lastSyncAt: null,
          coverage: {
            accountDaily: true,
            accountHourly: false,
            campaigns: false,
            campaignHourly: false,
            gmsCampaign: false,
            gmsItem: false,
            auxiliary: false,
          },
        }),
      } as never,
      { resolve: () => ({ ads: {} }) } as never,
      {
        pending: async () => 0,
        enqueue: async (queue: string) => regular.push(queue),
        pendingForAccount: async () => false,
        enqueueOnboardingAudit: async (accountId: string) =>
          onboarding.push(accountId),
      } as never,
    );

    await scheduler.scheduleReconcile();
    assert.deepEqual(onboarding, ["new-connection"]);
    assert.deepEqual(regular, []);

    await scheduler.scheduleLiveCostRefresh();
    await scheduler.scheduleAudit();
    assert.deepEqual(onboarding, ["new-connection"]);
    assert.deepEqual(regular, [SHOPEE_ADS_QUEUES.LIVE_COST_REFRESH]);
  });

  it("applies backpressure before reading accounts", async () => {
    let accountReads = 0;
    const scheduler = new ShopeeAdsScheduler(
      {
        findAllActiveAccounts: async () => {
          accountReads += 1;
          return [];
        },
      } as never,
      {} as never,
      {} as never,
      { pending: async () => 100 } as never,
    );

    const result = await scheduler.scheduleAudit();
    assert.equal(accountReads, 0);
    assert.deepEqual(result, {
      status: "skipped",
      jobsEnqueued: 0,
      message: "marketplace.shopee.ads.audit skipped with 100 pending jobs",
    });
  });

  it("returns a skipped outcome when rollout is disabled", async () => {
    delete process.env.SHOPEE_ADS_SYNC_ENABLED;
    let pendingCalls = 0;
    const scheduler = new ShopeeAdsScheduler(
      {} as never,
      {} as never,
      {} as never,
      {
        pending: async () => {
          pendingCalls += 1;
          return 0;
        },
      } as never,
    );

    const result = await scheduler.scheduleReconcile();
    assert.equal(pendingCalls, 0);
    assert.deepEqual(result, {
      status: "skipped",
      jobsEnqueued: 0,
      message:
        "marketplace.shopee.ads.reconcile skipped because SHOPEE_ADS_SYNC_ENABLED is disabled",
    });
  });

  it("starts every complete audit at the account stage", async () => {
    const stages: string[] = [];
    const coverageByAccount: Record<string, Record<string, boolean>> = {
      account: { accountDaily: true },
      campaigns: { campaigns: true },
      gmsCampaign: { gmsCampaign: true },
      items: { gmsItem: true },
      none: {},
    };
    const scheduler = new ShopeeAdsScheduler(
      {
        findAllActiveAccounts: async () =>
          Object.keys(coverageByAccount).map((id) => ({
            id,
            marketplace: Marketplace.SHOPEE,
            isActive: true,
            actionRequiredReason: null,
            billingSuspendedAt: null,
          })),
      } as never,
      {
        findActiveByMarketplaceAccountId: async (id: string) => ({
          isActive: true,
          tokenStatus: "healthy",
          permissionStatus: "partial",
          lastSyncAt: new Date(),
          coverage: {
            accountDaily: false,
            accountHourly: false,
            campaigns: false,
            campaignHourly: false,
            gmsCampaign: false,
            gmsItem: false,
            auxiliary: false,
            ...coverageByAccount[id],
          },
        }),
      } as never,
      { resolve: () => ({ ads: {} }) } as never,
      {
        pending: async () => 0,
        enqueue: async (_queue: string, data: { stage: string }) =>
          stages.push(data.stage),
      } as never,
    );

    await scheduler.scheduleAudit();
    assert.deepEqual(stages, [
      "account",
      "account",
      "account",
      "account",
      "account",
    ]);
  });

  it("enqueues live hourly coverage and skips integrations without Ads", async () => {
    const enqueued: string[] = [];
    let adsEnabled = true;
    const scheduler = new ShopeeAdsScheduler(
      {
        findAllActiveAccounts: async () => [
          {
            id: "live",
            marketplace: Marketplace.SHOPEE,
            isActive: true,
            actionRequiredReason: null,
            billingSuspendedAt: null,
          },
        ],
      } as never,
      {
        findActiveByMarketplaceAccountId: async () => ({
          isActive: true,
          tokenStatus: "healthy",
          permissionStatus: "partial",
          lastSyncAt: new Date(),
          coverage: {
            accountDaily: false,
            accountHourly: true,
            campaigns: false,
            campaignHourly: false,
            gmsCampaign: false,
            gmsItem: false,
            auxiliary: false,
          },
        }),
      } as never,
      { resolve: () => ({ ads: adsEnabled ? {} : undefined }) } as never,
      {
        pending: async () => 0,
        enqueue: async (_queue: string, data: { stage: string }) =>
          enqueued.push(data.stage),
      } as never,
    );

    await scheduler.scheduleLiveCostRefresh();
    adsEnabled = false;
    await scheduler.scheduleLiveCostRefresh();
    assert.deepEqual(enqueued, ["live_cost"]);
  });
});
