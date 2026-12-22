import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AdsAuditRunKind,
  AdsAuditRunStatus,
  Marketplace,
} from "@prisma/client";
import { AdsSnapshotRepository } from "@orbmetrics/core/snapshots/ads-snapshot.repository";

describe("AdsSnapshotRepository Shopee Ads atomic staging", () => {
  it("descarta todos os runs incompletos do mesmo escopo, inclusive sem runId no job", async () => {
    let receivedWhere: Record<string, unknown> | undefined;
    const repository = new AdsSnapshotRepository({
      adsAuditRun: {
        updateMany: async ({ where }: { where: Record<string, unknown> }) => {
          receivedWhere = where;
          return { count: 3 };
        },
      },
    } as never);
    const dateFrom = new Date("2026-08-23T00:00:00.000Z");
    const dateTo = new Date("2026-08-24T00:00:00.000Z");

    const count = await repository.markIncompleteAuditRunsFailed({
      marketplaceAccountId: "account-1",
      dateFrom,
      dateTo,
    });

    assert.equal(count, 3);
    assert.deepEqual(receivedWhere, {
      marketplaceAccountId: "account-1",
      dateFrom,
      dateTo,
      status: { not: AdsAuditRunStatus.COMPLETED },
    });
  });

  it("stages and promotes account rows without exposing partial canonical data", async () => {
    const date = new Date("2026-08-24T00:00:00.000Z");
    let run: Record<string, unknown> = {
      id: "run-account",
      marketplaceAccountId: "account-1",
      kind: AdsAuditRunKind.ACCOUNT,
      dateFrom: date,
      dateTo: date,
      status: AdsAuditRunStatus.PENDING,
      expectedChecksum: null,
    };
    let staged: Array<Record<string, unknown>> = [];
    let canonical: Array<Record<string, unknown>> = [];
    const tx = {
      $queryRaw: async () => [],
      adsAuditAccountStage: {
        deleteMany: async () => ({ count: staged.length }),
        createMany: async ({
          data,
        }: {
          data: Array<Record<string, unknown>>;
        }) => {
          staged = data.map((row, index) => ({
            id: `stage-${index}`,
            createdAt: date,
            ...row,
          }));
          return { count: staged.length };
        },
        findMany: async () => staged,
      },
      adsAuditRun: {
        findUnique: async () => run,
        update: async ({ data }: { data: Record<string, unknown> }) => {
          run = { ...run, ...data };
          return run;
        },
      },
      dailyAdSnapshot: {
        deleteMany: async () => ({ count: canonical.length }),
        createMany: async ({
          data,
        }: {
          data: Array<Record<string, unknown>>;
        }) => {
          canonical = data.map((row, index) => ({
            id: `daily-${index}`,
            ...row,
          }));
          return { count: canonical.length };
        },
        findMany: async () => canonical,
      },
      dailyRevenueSnapshot: {
        findUnique: async () => null,
        update: async () => null,
      },
      marketplaceAccount: { findUnique: async () => null },
      financialStatementSnapshot: { updateMany: async () => ({ count: 0 }) },
    };
    const repository = new AdsSnapshotRepository({
      $transaction: async (operation: (client: unknown) => unknown) =>
        operation(tx),
    } as never);
    const row = {
      marketplaceAccountId: "account-1",
      userId: "user-1",
      marketplace: Marketplace.SHOPEE,
      date,
      adSpend: 10,
      clicks: 2,
      prints: 20,
      ctr: 10,
      cpc: 5,
      acos: 20,
      roas: 5,
      cvr: 50,
      directAmount: 30,
      indirectAmount: 0,
      totalAmount: 50,
      organicUnitsAmount: 0,
      sov: 0,
      attributionModel: "SHOPEE_BROAD",
      sourceMetricFamily: "shopee.account.daily",
      metricAvailability: { spend: true },
      attributedOrders: 1,
      attributedItemsSold: 1,
    };

    await repository.stageAccountAuditPage("run-account", [row], null);
    assert.equal(canonical.length, 0);
    assert.equal(run.status, AdsAuditRunStatus.READY_TO_PROMOTE);
    assert.equal(typeof run.expectedChecksum, "string");

    await repository.promoteAccountAuditRun("run-account");
    assert.equal(canonical.length, 1);
    assert.equal(canonical[0]?.sourceMetricFamily, "shopee.account.daily");
    assert.equal(run.status, AdsAuditRunStatus.COMPLETED);
    assert.equal(run.actualChecksum, run.expectedChecksum);
  });

  it("promotes campaign staging without rebuilding authoritative account daily", async () => {
    const date = new Date("2026-08-24T00:00:00.000Z");
    let run: Record<string, unknown> = {
      id: "run-campaign",
      marketplaceAccountId: "account-1",
      kind: AdsAuditRunKind.CAMPAIGN,
      dateFrom: date,
      dateTo: date,
      status: AdsAuditRunStatus.PENDING,
      expectedChecksum: null,
    };
    let staged: Array<Record<string, unknown>> = [];
    let canonical: Array<Record<string, unknown>> = [];
    let dailyDeletes = 0;
    const tx = {
      $queryRaw: async () => [],
      adsAuditCampaignStage: {
        deleteMany: async () => ({ count: 0 }),
        createMany: async ({
          data,
        }: {
          data: Array<Record<string, unknown>>;
        }) => {
          staged = data.map((row, index) => ({
            id: `stage-${index}`,
            createdAt: date,
            ...row,
          }));
          return { count: staged.length };
        },
        findMany: async () => staged,
      },
      adsAuditRun: {
        findUnique: async () => run,
        update: async ({ data }: { data: Record<string, unknown> }) => {
          run = { ...run, ...data };
          return run;
        },
      },
      dailyAdCampaignSnapshot: {
        deleteMany: async () => ({ count: canonical.length }),
        createMany: async ({
          data,
        }: {
          data: Array<Record<string, unknown>>;
        }) => {
          canonical = data.map((row, index) => ({
            id: `canonical-${index}`,
            ...row,
          }));
          return { count: canonical.length };
        },
        findMany: async () => canonical,
      },
      dailyAdSnapshot: {
        deleteMany: async () => {
          dailyDeletes += 1;
          return { count: 0 };
        },
        createMany: async () => ({ count: 0 }),
      },
    };
    const repository = new AdsSnapshotRepository({
      $transaction: async (operation: (client: unknown) => unknown) =>
        operation(tx),
    } as never);
    const row = {
      marketplaceAccountId: "account-1",
      userId: "user-1",
      marketplace: Marketplace.SHOPEE,
      campaignId: "10",
      campaignName: "Campaign",
      status: "ongoing",
      campaignType: "PRODUCT_AUTO",
      date,
      adSpend: 10,
      clicks: 2,
      prints: 20,
      ctr: 10,
      cpc: 5,
      acos: 20,
      acosTarget: null,
      roas: 5,
      directAmount: 30,
      indirectAmount: 0,
      totalAmount: 50,
      unitsQuantity: 1,
      strategy: "auto",
      budget: 20,
      roasTarget: 5,
      organicUnitsQuantity: 0,
      organicUnitsAmount: 0,
      organicItemsQuantity: 0,
      advertisingItemsQuantity: 1,
      cvr: 50,
      sov: 0,
    };

    await repository.stageCampaignAuditPage("run-campaign", [row], null);
    await repository.promoteCampaignAuditRun("run-campaign", {
      rebuildAccountDaily: false,
    });
    assert.equal(canonical.length, 1);
    assert.equal(dailyDeletes, 0);
    assert.equal(run.status, AdsAuditRunStatus.COMPLETED);
  });

  it("promotes account, campaigns and items as one Shopee Ads bundle", async () => {
    const date = new Date("2026-08-24T00:00:00.000Z");
    const accountRow = {
      marketplaceAccountId: "account-1",
      userId: "user-1",
      marketplace: Marketplace.SHOPEE,
      date,
      adSpend: 10,
      clicks: 2,
      prints: 20,
      ctr: 10,
      cpc: 5,
      acos: 20,
      roas: 5,
      cvr: 50,
      directAmount: 30,
      indirectAmount: 0,
      totalAmount: 50,
      organicUnitsAmount: 0,
      sov: 0,
    };
    const campaignRow = {
      ...accountRow,
      campaignId: "10",
      campaignName: "Campaign",
      status: "ongoing",
      campaignType: "PRODUCT_AUTO",
      acosTarget: null,
      unitsQuantity: 1,
      strategy: null,
      budget: null,
      roasTarget: null,
      organicUnitsQuantity: 0,
      organicItemsQuantity: 0,
      advertisingItemsQuantity: 1,
    };
    const itemRow = {
      ...campaignRow,
      itemId: "20",
    };
    const repository = new AdsSnapshotRepository({} as never);
    const checksum = repository as unknown as {
      checksumAccountRows(rows: unknown[]): string;
      checksumCampaignRows(rows: unknown[]): string;
      checksumItemRows(rows: unknown[]): string;
    };
    const runs = [
      {
        id: "account-run",
        kind: AdsAuditRunKind.ACCOUNT,
        expectedChecksum: checksum.checksumAccountRows([accountRow]),
      },
      {
        id: "campaign-run",
        kind: AdsAuditRunKind.CAMPAIGN,
        expectedChecksum: checksum.checksumCampaignRows([campaignRow]),
      },
      {
        id: "item-run",
        kind: AdsAuditRunKind.ITEM,
        expectedChecksum: checksum.checksumItemRows([itemRow]),
      },
    ].map((run) => ({
      ...run,
      marketplaceAccountId: "account-1",
      dateFrom: date,
      dateTo: date,
      status: AdsAuditRunStatus.READY_TO_PROMOTE,
      actualChecksum: null,
    }));
    const stage = (runId: string, row: Record<string, unknown>) => ({
      id: `stage-${runId}`,
      runId,
      createdAt: date,
      ...row,
    });
    let daily: Array<Record<string, unknown>> = [];
    let campaigns: Array<Record<string, unknown>> = [];
    let items: Array<Record<string, unknown>> = [];
    const canonical = (target: "daily" | "campaigns" | "items") => ({
      deleteMany: async () => {
        if (target === "daily") daily = [];
        if (target === "campaigns") campaigns = [];
        if (target === "items") items = [];
        return { count: 0 };
      },
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        if (target === "daily") daily = data;
        if (target === "campaigns") campaigns = data;
        if (target === "items") items = data;
        return { count: data.length };
      },
      findMany: async () =>
        target === "daily" ? daily : target === "campaigns" ? campaigns : items,
    });
    const tx = {
      $queryRaw: async () => [],
      adsAuditRun: {
        findMany: async () => runs,
        updateMany: async ({ data }: { data: Record<string, unknown> }) => {
          runs.forEach((run) => Object.assign(run, data));
          return { count: runs.length };
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const run = runs.find((entry) => entry.id === where.id)!;
          Object.assign(run, data);
          return run;
        },
      },
      adsAuditAccountStage: {
        findMany: async () => [stage("account-run", accountRow)],
      },
      adsAuditCampaignStage: {
        findMany: async () => [stage("campaign-run", campaignRow)],
      },
      adsAuditItemStage: {
        findMany: async () => [stage("item-run", itemRow)],
      },
      dailyAdSnapshot: canonical("daily"),
      dailyAdCampaignSnapshot: canonical("campaigns"),
      dailyAdItemSnapshot: canonical("items"),
      dailyRevenueSnapshot: {
        findUnique: async () => null,
        update: async () => null,
      },
      marketplaceAccount: { findUnique: async () => null },
      financialStatementSnapshot: { updateMany: async () => ({ count: 0 }) },
    };
    Object.assign(repository as object, {
      prisma: {
        $transaction: async (operation: (client: unknown) => unknown) =>
          operation(tx),
      },
    });

    await repository.promoteShopeeAdsAuditBundle({
      marketplaceAccountId: "account-1",
      dateFrom: date,
      dateTo: date,
      runIds: {
        account: "account-run",
        campaigns: "campaign-run",
        items: "item-run",
      },
    });

    assert.equal(daily.length, 1);
    assert.equal(campaigns.length, 1);
    assert.equal(items.length, 1);
    assert.equal(
      runs.every(
        (run) =>
          String(run.status) === AdsAuditRunStatus.COMPLETED &&
          run.actualChecksum === run.expectedChecksum,
      ),
      true,
    );
  });
});
