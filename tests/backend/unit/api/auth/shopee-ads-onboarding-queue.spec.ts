import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ShopeeAdsOnboardingQueueService } from "@orbmetrics/api/auth/shopee-ads-onboarding-queue.service";
import { SHOPEE_ADS_STAGES, SYNC_QUEUES } from "@orbmetrics/core";

describe("ShopeeAdsOnboardingQueueService", () => {
  it("publica somente a conta conectada no audit de D-7 a D-1", async () => {
    const calls: Array<{
      name: string;
      data: Record<string, unknown>;
      options: Record<string, unknown>;
    }> = [];
    const service = new ShopeeAdsOnboardingQueueService({
      add: async (
        name: string,
        data: Record<string, unknown>,
        options: Record<string, unknown>,
      ) => void calls.push({ name, data, options }),
    } as never);

    await service.enqueue("account-1", new Date("2026-08-26T02:30:00.000Z"));

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.name, SYNC_QUEUES.SHOPEE_ADS_AUDIT);
    assert.deepEqual(
      {
        marketplaceAccountId: calls[0]?.data.marketplaceAccountId,
        dateFromKey: calls[0]?.data.dateFromKey,
        dateToKey: calls[0]?.data.dateToKey,
        stage: calls[0]?.data.stage,
      },
      {
        marketplaceAccountId: "account-1",
        dateFromKey: "2026-08-18",
        dateToKey: "2026-08-24",
        stage: SHOPEE_ADS_STAGES.ACCOUNT,
      },
    );
    assert.match(String(calls[0]?.data.workflowId), /^[0-9a-f-]{36}$/);
    assert.equal(calls[0]?.data.runId, undefined);
    assert.equal("accessToken" in (calls[0]?.data ?? {}), false);
    assert.equal("state" in (calls[0]?.data ?? {}), false);
    assert.match(String(calls[0]?.options.jobId), /^shopee-audit-account-1-/);
    assert.equal(
      String(calls[0]?.options.jobId).includes(
        String(calls[0]?.data.workflowId),
      ),
      true,
    );
  });
});
