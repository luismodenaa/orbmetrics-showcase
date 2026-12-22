import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AdsAuditRunStatus,
  Marketplace,
} from "@prisma/client";
import { AdsSnapshotRepository } from "@orbmetrics/core/snapshots/ads-snapshot.repository";
import type { UpsertDailyAdCampaignSnapshotData } from "@orbmetrics/core/snapshots/interfaces/i-ads-snapshot.repository";

const date = new Date("2026-08-12T00:00:00.000Z");
const campaignRow: UpsertDailyAdCampaignSnapshotData = {
  marketplaceAccountId: "account-1",
  userId: "user-1",
  marketplace: Marketplace.MERCADO_LIVRE,
  campaignId: "campaign-1",
  campaignName: "Campaign",
  status: "active",
  date,
  adSpend: 12.5,
  clicks: 10,
  prints: 100,
  ctr: 0.1,
  cpc: 1.25,
  acos: 0.2,
  acosTarget: null,
  roas: 5,
  directAmount: 40,
  indirectAmount: 20,
  totalAmount: 60,
  unitsQuantity: 3,
  strategy: null,
  budget: null,
  roasTarget: null,
  organicUnitsQuantity: 1,
  organicUnitsAmount: 20,
  organicItemsQuantity: 1,
  advertisingItemsQuantity: 2,
  cvr: 0.3,
  sov: 0.4,
};

describe("AdsSnapshotRepository audit staging", () => {
  it("AC-ADS-01 pagina parcial atualiza somente staging e checkpoint", async () => {
    const updates: Array<Record<string, unknown>> = [];
    let canonicalWrites = 0;
    const tx = {
      adsAuditCampaignStage: {
        deleteMany: async () => ({ count: 0 }),
        createMany: async () => ({ count: 1 }),
        findMany: async () => {
          throw new Error("checksum não deve rodar antes da última página");
        },
      },
      adsAuditRun: {
        update: async (args: { data: Record<string, unknown> }) => {
          updates.push(args.data);
          return args.data;
        },
      },
      dailyAdCampaignSnapshot: {
        deleteMany: async () => {
          canonicalWrites += 1;
        },
        createMany: async () => {
          canonicalWrites += 1;
        },
      },
    };
    const prisma = {
      $transaction: async (operation: (client: typeof tx) => unknown) =>
        operation(tx),
    };
    const repository = new AdsSnapshotRepository(prisma as never);

    await repository.stageCampaignAuditPage("run-1", [campaignRow], 100);

    assert.equal(canonicalWrites, 0);
    assert.equal(updates.length, 1);
    assert.equal(updates[0]?.status, AdsAuditRunStatus.FETCHING);
    assert.equal(updates[0]?.nextOffset, 100);
  });

  it("AC-ADS-02 promove atomicamente e valida o checksum canônico", async () => {
    let expectedChecksum: string | null = null;
    let canonicalRows: Array<Record<string, unknown>> = [];
    let revenueProjection: Record<string, unknown> | null = null;
    const staged = {
      id: "stage-1",
      runId: "run-1",
      createdAt: new Date(),
      ...campaignRow,
    };
    const run = {
      id: "run-1",
      marketplaceAccountId: campaignRow.marketplaceAccountId,
      dateFrom: date,
      dateTo: date,
      status: AdsAuditRunStatus.READY_TO_PROMOTE,
      expectedChecksum: null as string | null,
    };
    const tx = {
      $queryRaw: async () => [{ lock: "1" }],
      adsAuditCampaignStage: {
        deleteMany: async () => ({ count: 0 }),
        createMany: async () => ({ count: 1 }),
        findMany: async () => [staged],
      },
      adsAuditRun: {
        findUnique: async () => ({ ...run, expectedChecksum }),
        update: async (args: { data: Record<string, unknown> }) => {
          if (typeof args.data.expectedChecksum === "string") {
            expectedChecksum = args.data.expectedChecksum;
          }
          return { ...run, expectedChecksum, ...args.data };
        },
      },
      dailyAdCampaignSnapshot: {
        deleteMany: async () => {
          canonicalRows = [];
          return { count: 1 };
        },
        createMany: async (args: { data: Array<Record<string, unknown>> }) => {
          canonicalRows = args.data;
          return { count: args.data.length };
        },
        findMany: async () => canonicalRows,
      },
      dailyAdSnapshot: {
        deleteMany: async () => ({ count: 1 }),
        createMany: async () => ({ count: 1 }),
      },
      dailyRevenueSnapshot: {
        findUnique: async () => ({ revenue: 100 }),
        update: async (args: { data: Record<string, unknown> }) => {
          revenueProjection = args.data;
          return args.data;
        },
      },
      marketplaceAccount: {
        findUnique: async () => ({ userId: campaignRow.userId }),
      },
      financialStatementSnapshot: {
        updateMany: async () => ({ count: 1 }),
      },
    };
    const prisma = {
      $transaction: async (operation: (client: typeof tx) => unknown) =>
        operation(tx),
    };
    const repository = new AdsSnapshotRepository(prisma as never);

    await repository.stageCampaignAuditPage("run-1", [campaignRow], null);
    assert.ok(expectedChecksum);
    const promoted = await repository.promoteCampaignAuditRun("run-1");

    assert.equal(canonicalRows.length, 1);
    assert.equal(promoted.status, AdsAuditRunStatus.COMPLETED);
    assert.equal(promoted.actualChecksum, expectedChecksum);
    assert.deepEqual(revenueProjection, {
      adSpend: 12.5,
      grossProfit: 87.5,
      profitMargin: 87.5,
    });
  });
});

describe("AdsSnapshotRepository canonical read", () => {
  it("mantém campanhas como fonte canônica do Mercado Livre em uma única query", async () => {
    let queries = 0;
    const repository = new AdsSnapshotRepository({
      $queryRaw: async () => {
        queries += 1;
        return [
          {
            userId: "user-1",
            marketplaceAccountId: "account-1",
            marketplace: Marketplace.MERCADO_LIVRE,
            date,
            adSpend: 10,
            clicks: 5,
            prints: 100,
            ctr: 0,
            cpc: 0,
            acos: 0,
            roas: 0,
            cvr: 0.2,
            directAmount: 20,
            indirectAmount: 10,
            totalAmount: 30,
            organicUnitsAmount: 5,
            sov: 0.4,
            source: "campaigns",
          },
          {
            userId: "user-1",
            marketplaceAccountId: "account-1",
            marketplace: Marketplace.MERCADO_LIVRE,
            date,
            adSpend: 99,
            clicks: 99,
            prints: 99,
            ctr: 1,
            cpc: 1,
            acos: 1,
            roas: 1,
            cvr: 1,
            directAmount: 99,
            indirectAmount: 0,
            totalAmount: 99,
            organicUnitsAmount: 0,
            sov: 1,
            source: "daily",
          },
        ];
      },
    } as never);

    const result = await repository.getDailyAccountRollupsByUserId("user-1", {
      accountIds: ["account-1"],
      dateFrom: date,
      dateTo: date,
    });
    assert.equal(queries, 1);
    assert.equal(result.length, 1);
    assert.equal(result[0].source, "campaigns");
    assert.equal(result[0].adSpend, 10);
    assert.equal(result[0].ctr, 0.05);
  });

  it("usa o total diário autoritativo da Shopee mesmo quando há campanhas", async () => {
    const repository = new AdsSnapshotRepository({
      $queryRaw: async () => [
        {
          userId: "user-1",
          marketplaceAccountId: "account-1",
          marketplace: Marketplace.SHOPEE,
          date,
          adSpend: 10,
          clicks: 5,
          prints: 100,
          ctr: 0,
          cpc: 0,
          acos: 0,
          roas: 0,
          cvr: 20,
          directAmount: 20,
          indirectAmount: 0,
          totalAmount: 30,
          organicUnitsAmount: 0,
          sov: 0,
          source: "campaigns",
        },
        {
          userId: "user-1",
          marketplaceAccountId: "account-1",
          marketplace: Marketplace.SHOPEE,
          date,
          adSpend: 99,
          clicks: 12,
          prints: 200,
          ctr: 6,
          cpc: 8.25,
          acos: 33,
          roas: 3,
          cvr: 25,
          directAmount: 100,
          indirectAmount: 0,
          totalAmount: 300,
          organicUnitsAmount: 0,
          sov: 0,
          source: "daily",
        },
      ],
    } as never);

    const result = await repository.getDailyAccountRollupsByUserId("user-1", {
      accountIds: ["account-1"],
      dateFrom: date,
      dateTo: date,
    });

    assert.equal(result.length, 1);
    assert.equal(result[0].source, "daily");
    assert.equal(result[0].adSpend, 99);
    assert.equal(result[0].ctr, 6);
  });

  it("não reconstrói o total da Shopee a partir de campanhas parciais", async () => {
    const repository = new AdsSnapshotRepository({
      $queryRaw: async () => [
        {
          userId: "user-1",
          marketplaceAccountId: "account-1",
          marketplace: Marketplace.SHOPEE,
          date,
          adSpend: 10,
          clicks: 5,
          prints: 100,
          ctr: 0,
          cpc: 0,
          acos: 0,
          roas: 0,
          cvr: 20,
          directAmount: 20,
          indirectAmount: 0,
          totalAmount: 30,
          organicUnitsAmount: 0,
          sov: 0,
          source: "campaigns",
        },
      ],
    } as never);

    const result = await repository.getDailyAccountRollupsByUserId("user-1", {
      accountIds: ["account-1"],
      dateFrom: date,
      dateTo: date,
    });

    assert.deepEqual(result, []);
  });
});
