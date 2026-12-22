import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { WorkerRuntimeConfigService } from "@orbmetrics/workers/sync/schedulers/worker-runtime-config.service";
import { SHOPEE_ADS_QUEUES } from "@orbmetrics/workers/sync/shopee-ads/shopee-ads.types";

describe("Shopee Ads runtime config", () => {
  it("aplica concorrência independente às quatro filas", async () => {
    const calls: Array<[string, number]> = [];
    const processor = (name: string) => ({
      updateConcurrency: (value: number) => void calls.push([name, value]),
    });
    const service = Object.create(
      WorkerRuntimeConfigService.prototype,
    ) as WorkerRuntimeConfigService;
    Object.assign(service as object, {
      prisma: {
        queueConfig: {
          findMany: async () =>
            Object.values(SHOPEE_ADS_QUEUES).map((queueName, index) => ({
              queueName,
              concurrency: index + 1,
            })),
        },
        schedulerConfig: { findMany: async () => [] },
      },
      shopeeAdsReconcileProcessor: processor("reconcile"),
      shopeeAdsAuditProcessor: processor("audit"),
      shopeeAdsLiveCostProcessor: processor("live"),
      shopeeAdsBackfillProcessor: processor("backfill"),
      syncSchedulerDefinitions: async () => undefined,
      logger: { warn: () => undefined },
    });

    const result = await (
      service as unknown as { loadAndApplyConfigs(): Promise<Record<string, unknown>> }
    ).loadAndApplyConfigs();

    assert.deepEqual(calls, [
      ["reconcile", 1],
      ["audit", 2],
      ["live", 3],
      ["backfill", 4],
    ]);
    assert.equal(result.status, "completed");
  });

  it("isola falha de um processor sem impedir as demais filas", async () => {
    const calls: string[] = [];
    const warnings: string[] = [];
    const service = Object.create(
      WorkerRuntimeConfigService.prototype,
    ) as WorkerRuntimeConfigService;
    Object.assign(service as object, {
      prisma: {
        queueConfig: {
          findMany: async () => [
            { queueName: SHOPEE_ADS_QUEUES.RECONCILE, concurrency: 1 },
            { queueName: SHOPEE_ADS_QUEUES.AUDIT, concurrency: 2 },
          ],
        },
        schedulerConfig: { findMany: async () => [] },
      },
      shopeeAdsReconcileProcessor: {
        updateConcurrency: () => {
          throw new Error("invalid concurrency");
        },
      },
      shopeeAdsAuditProcessor: {
        updateConcurrency: () => void calls.push("audit"),
      },
      syncSchedulerDefinitions: async () => undefined,
      logger: { warn: (message: string) => void warnings.push(message) },
    });

    await (
      service as unknown as { loadAndApplyConfigs(): Promise<unknown> }
    ).loadAndApplyConfigs();

    assert.deepEqual(calls, ["audit"]);
    assert.match(warnings[0] ?? "", /marketplace\.shopee\.ads\.reconcile/);
  });
});
