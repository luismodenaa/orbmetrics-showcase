import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { AdsRefreshQueueService } from "@orbmetrics/workers/sync/services/ads-refresh-queue.service";

function queue(load = 0) {
  const adds: Array<{ data: unknown; options: Record<string, unknown> }> = [];
  let storedJob: {
    getState: () => Promise<string>;
    remove: () => Promise<void>;
  } | null = null;
  return {
    adds,
    setStoredJobState(state: string) {
      storedJob = {
        getState: async () => state,
        remove: async () => {
          storedJob = null;
        },
      };
    },
    getJob: async () => storedJob,
    getJobCounts: async () => ({ active: load, waiting: 0, delayed: 0 }),
    add: async (
      _name: string,
      data: unknown,
      options: Record<string, unknown>,
    ) => {
      adds.push({ data, options });
      storedJob = {
        getState: async () => "waiting",
        remove: async () => {
          storedJob = null;
        },
      };
      return { id: options.jobId };
    },
  };
}

describe("AdsRefreshQueueService", () => {
  it("usa a mesma identidade por conta e D-1 em enqueues repetidos", async () => {
    const refresh = queue();
    const service = new AdsRefreshQueueService(
      refresh as never,
      queue() as never,
      queue() as never,
    );
    const account = {
      id: "account-1",
      marketplace: Marketplace.MERCADO_LIVRE,
    };

    const first = await service.enqueueClosedDayRefresh(account);
    const second = await service.enqueueClosedDayRefresh(account);

    assert.equal(first.jobId, second.jobId);
    assert.equal(refresh.adds.length, 1);
    assert.deepEqual(refresh.adds[0]?.options.removeOnComplete, {
      age: 3 * 24 * 60 * 60,
      count: 50_000,
    });
  });

  it("não adiciona job de webhook quando Ads está sob backpressure", async () => {
    const refresh = queue(31);
    const service = new AdsRefreshQueueService(
      refresh as never,
      queue() as never,
      queue() as never,
    );

    const result = await service.enqueueClosedDayRefresh(
      { id: "account-1", marketplace: Marketplace.MERCADO_LIVRE },
      { enforceBackpressure: true },
    );

    assert.equal(result.enqueued, false);
    assert.equal(refresh.adds.length, 0);
  });

  it("permite retry legítimo depois de um job terminal failed", async () => {
    const refresh = queue();
    refresh.setStoredJobState("failed");
    const service = new AdsRefreshQueueService(
      refresh as never,
      queue() as never,
      queue() as never,
    );

    const result = await service.enqueueClosedDayRefresh({
      id: "account-1",
      marketplace: Marketplace.MERCADO_LIVRE,
    });

    assert.equal(result.enqueued, true);
    assert.equal(refresh.adds.length, 1);
  });
});
