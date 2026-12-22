import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { ReconcileScheduler } from "@orbmetrics/workers/sync/schedulers/reconcile.scheduler";

describe("ReconcileScheduler Ads refresh eligibility", () => {
  it("consulta apenas a seleção canônica de contas com Product Ads", async () => {
    let eligibilityQueries = 0;
    const enqueuedAccountIds: string[] = [];
    const repository = {
      findAdsSyncEligibleAccounts: async () => {
        eligibilityQueries += 1;
        return [
          {
            id: "account-with-product-ads",
            userId: "user-1",
            marketplace: Marketplace.MERCADO_LIVRE,
          },
        ];
      },
      findAllActiveAccounts: async () => {
        throw new Error("ads refresh não deve consultar todas as contas");
      },
      findSyncEligibleAccounts: async () => {
        throw new Error("ads refresh não deve usar elegibilidade genérica");
      },
    };
    const adsRefreshQueue = {
      getPressure: async () => ({ refresh: 0, audit: 0, backfill: 0 }),
      enqueueClosedDayRefresh: async (account: { id: string }) => {
        enqueuedAccountIds.push(account.id);
      },
    };
    const scheduler = new ReconcileScheduler(
      repository as never,
      { reconcileRunSummary: async () => undefined } as never,
      {} as never,
      adsRefreshQueue as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await scheduler.scheduleAdsRefresh();

    assert.equal(eligibilityQueries, 1);
    assert.deepEqual(enqueuedAccountIds, ["account-with-product-ads"]);
    assert.equal(result.jobsEnqueued, 1);
  });
});
