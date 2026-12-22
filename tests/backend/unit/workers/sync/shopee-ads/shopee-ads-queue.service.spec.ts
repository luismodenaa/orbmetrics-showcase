import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ShopeeAdsQueueService } from "@orbmetrics/workers/sync/shopee-ads/shopee-ads-queue.service";
import {
  SHOPEE_ADS_QUEUES,
  SHOPEE_ADS_STAGES,
} from "@orbmetrics/workers/sync/shopee-ads/shopee-ads.types";

describe("ShopeeAdsQueueService", () => {
  it("builds deterministic provider/account/range/stage dedupe identities", () => {
    const service = new ShopeeAdsQueueService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const data = {
      marketplaceAccountId: "account-1",
      dateFromKey: "2026-08-23",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.CAMPAIGNS,
      cursor: 100,
      runId: "run-1",
    };
    const first = service.buildJobId(SHOPEE_ADS_QUEUES.RECONCILE, data);
    const replay = service.buildJobId(SHOPEE_ADS_QUEUES.RECONCILE, { ...data });
    assert.equal(first, replay);
    assert.match(first, /^shopee-reconcile-account-1-/);
    assert.notEqual(
      first,
      service.buildJobId(SHOPEE_ADS_QUEUES.RECONCILE, {
        ...data,
        cursor: 200,
      }),
    );
  });

  it("enqueues onboarding audit as exactly D-7 through D-1 without credentials", async () => {
    const enqueued: Array<Record<string, unknown>> = [];
    const queue = {
      add: async (
        name: string,
        data: Record<string, unknown>,
        options: Record<string, unknown>,
      ) => enqueued.push({ name, data, options }),
    };
    const service = new ShopeeAdsQueueService(
      {} as never,
      queue as never,
      {} as never,
      {} as never,
    );
    await service.enqueueOnboardingAudit(
      "account-1",
      new Date("2026-08-26T02:30:00.000Z"),
    );
    assert.equal(enqueued.length, 1);
    assert.deepEqual(enqueued[0]?.data, {
      marketplaceAccountId: "account-1",
      dateFromKey: "2026-08-18",
      dateToKey: "2026-08-24",
      stage: SHOPEE_ADS_STAGES.ACCOUNT,
    });
    assert.equal("accessToken" in (enqueued[0]?.data ?? {}), false);
  });

  it("routes enqueue and pending counts to every dedicated queue", async () => {
    const calls: Array<Record<string, unknown>> = [];
    const queue = (label: string) => ({
      add: async (name: string, data: unknown, options: unknown) =>
        calls.push({ label, name, data, options }),
      getJobCounts: async () => ({ active: 1, waiting: 2, delayed: 3 }),
    });
    const services = [
      queue("reconcile"),
      queue("audit"),
      queue("live"),
      queue("backfill"),
    ];
    const service = new ShopeeAdsQueueService(
      services[0] as never,
      services[1] as never,
      services[2] as never,
      services[3] as never,
    );

    for (const queueName of Object.values(SHOPEE_ADS_QUEUES)) {
      await service.enqueue(
        queueName,
        {
          marketplaceAccountId: "account-1",
          dateFromKey: "2026-08-24",
          dateToKey: "2026-08-24",
          stage: SHOPEE_ADS_STAGES.ACCOUNT,
        },
        250,
      );
      assert.equal(await service.pending(queueName), 6);
    }

    assert.deepEqual(
      calls.map((call) => call.label),
      ["reconcile", "audit", "live", "backfill"],
    );
    assert.ok(
      calls.every(
        (call) =>
          (call.options as { delay: number }).delay === 250 &&
          typeof (call.options as { jobId: string }).jobId === "string",
      ),
    );
  });

  it("chunks a valid administrative backfill and rejects invalid requests", async () => {
    const enqueued: Array<Record<string, unknown>> = [];
    const queue = {
      add: async (_name: string, data: Record<string, unknown>) =>
        enqueued.push(data),
    };
    const service = new ShopeeAdsQueueService(
      {} as never,
      {} as never,
      {} as never,
      queue as never,
    );
    const now = new Date("2026-08-26T02:30:00.000Z");

    assert.equal(
      await service.enqueueAdministrativeBackfill(
        "account-1",
        { dateFromKey: "2026-06-21", dateToKey: "2026-08-24" },
        now,
      ),
      3,
    );
    assert.deepEqual(
      enqueued.map(({ dateFromKey, dateToKey }) => ({
        dateFromKey,
        dateToKey,
      })),
      [
        { dateFromKey: "2026-06-21", dateToKey: "2026-07-20" },
        { dateFromKey: "2026-07-21", dateToKey: "2026-08-19" },
        { dateFromKey: "2026-08-20", dateToKey: "2026-08-24" },
      ],
    );
    await assert.rejects(() =>
      service.enqueueAdministrativeBackfill(
        "account-1",
        { dateFromKey: "2026-08-25", dateToKey: "2026-08-24" },
        now,
      ),
    );
  });
});
