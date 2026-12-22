import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import { AdminService } from "@orbmetrics/api/admin/admin.service";
import { SYNC_QUEUES } from "@orbmetrics/core";

function dayKeyDaysAgo(days: number): string {
  const value = new Date();
  value.setUTCDate(value.getUTCDate() - days);
  return formatInTimeZone(value, "America/Sao_Paulo", "yyyy-MM-dd");
}

function setup(input: {
  account?: Record<string, unknown> | null;
  connection?: Record<string, unknown> | null;
} = {}) {
  const jobs: Array<{
    name: string;
    data: Record<string, unknown>;
    options: Record<string, unknown>;
  }> = [];
  const account = input.account === undefined
    ? {
        id: "shopee-account",
        marketplace: Marketplace.SHOPEE,
        isActive: true,
        actionRequiredReason: null,
        billingSuspendedAt: null,
      }
    : input.account;
  const connection = input.connection === undefined
    ? { isActive: true, tokenStatus: "healthy", permissionStatus: "partial" }
    : input.connection;
  const service = Object.assign(Object.create(AdminService.prototype), {
    marketplaceAccountRepository: { findById: async () => account },
    marketplaceAdsConnectionRepository: {
      findActiveByMarketplaceAccountId: async () => connection,
    },
    shopeeAdsBackfillQueue: {
      add: async (
        name: string,
        data: Record<string, unknown>,
        options: Record<string, unknown>,
      ) => jobs.push({ name, data, options }),
    },
  }) as AdminService;
  return { service, jobs };
}

describe("AdminService | Shopee Ads backfill", () => {
  it("classifica as quatro filas Shopee Ads na observabilidade administrativa", () => {
    const { service } = setup();
    const classifier = service as unknown as {
      inferJobSource(queueName: string): string;
      inferJobPhase(queueName: string, data: Record<string, unknown>): string | null;
    };
    const expected = [
      [SYNC_QUEUES.SHOPEE_ADS_RECONCILE, "shopee_ads_reconcile"],
      [SYNC_QUEUES.SHOPEE_ADS_AUDIT, "shopee_ads_audit"],
      [SYNC_QUEUES.SHOPEE_ADS_LIVE_COST_REFRESH, "shopee_ads_live_cost"],
      [SYNC_QUEUES.SHOPEE_ADS_BACKFILL, "shopee_ads_backfill"],
    ] as const;

    for (const [queueName, classification] of expected) {
      assert.equal(classifier.inferJobSource(queueName), classification);
      assert.equal(classifier.inferJobPhase(queueName, {}), classification);
    }
  });

  it("divide em blocos de até 30 dias e enfileira apenas IDs e datas", async () => {
    const { service, jobs } = setup();
    const result = await service.enqueueShopeeAdsBackfill({
      marketplaceAccountId: "shopee-account",
      dateFrom: dayKeyDaysAgo(45),
      dateTo: dayKeyDaysAgo(1),
    });

    assert.equal(result.queued, 2);
    assert.equal(result.queueName, SYNC_QUEUES.SHOPEE_ADS_BACKFILL);
    assert.equal(jobs.length, 2);
    for (const job of jobs) {
      assert.equal(job.name, SYNC_QUEUES.SHOPEE_ADS_BACKFILL);
      assert.deepEqual(Object.keys(job.data).sort(), [
        "dateFromKey",
        "dateToKey",
        "marketplaceAccountId",
        "stage",
      ]);
      assert.equal(job.data.stage, "account");
      assert.equal(job.options.attempts, 4);
      assert.match(String(job.options.jobId), /^shopee-backfill-/);
    }
  });

  it("rejeita ranges abertos, invertidos ou anteriores a seis meses", async () => {
    const { service } = setup();
    await assert.rejects(
      service.enqueueShopeeAdsBackfill({
        marketplaceAccountId: "shopee-account",
        dateFrom: dayKeyDaysAgo(1),
        dateTo: dayKeyDaysAgo(2),
      }),
      /maior que dateTo/,
    );
    await assert.rejects(
      service.enqueueShopeeAdsBackfill({
        marketplaceAccountId: "shopee-account",
        dateFrom: dayKeyDaysAgo(200),
        dateTo: dayKeyDaysAgo(1),
      }),
      /seis meses/,
    );
    await assert.rejects(
      service.enqueueShopeeAdsBackfill({
        marketplaceAccountId: "shopee-account",
        dateFrom: dayKeyDaysAgo(2),
        dateTo: dayKeyDaysAgo(0),
      }),
      /fechado/,
    );
  });

  it("exige conta Shopee elegível e conexão Ads validada", async () => {
    for (const account of [
      null,
      {
        id: "ml-account",
        marketplace: Marketplace.MERCADO_LIVRE,
        isActive: true,
      },
      {
        id: "inactive",
        marketplace: Marketplace.SHOPEE,
        isActive: false,
      },
    ]) {
      await assert.rejects(
        setup({ account }).service.enqueueShopeeAdsBackfill({
          marketplaceAccountId: "account",
          dateFrom: dayKeyDaysAgo(3),
          dateTo: dayKeyDaysAgo(1),
        }),
        /elegível/,
      );
    }
    await assert.rejects(
      setup({ connection: null }).service.enqueueShopeeAdsBackfill({
        marketplaceAccountId: "shopee-account",
        dateFrom: dayKeyDaysAgo(3),
        dateTo: dayKeyDaysAgo(1),
      }),
      /validada/,
    );
  });
});
