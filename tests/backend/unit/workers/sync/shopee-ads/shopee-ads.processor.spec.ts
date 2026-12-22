import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MarketplaceRateLimitError, ShopeeAdsApiError } from "@orbmetrics/core";
import {
  ShopeeAdsAuditProcessor,
  ShopeeAdsBackfillProcessor,
  ShopeeAdsLiveCostRefreshProcessor,
  ShopeeAdsReconcileProcessor,
} from "@orbmetrics/workers/sync/shopee-ads/shopee-ads.processors";
import { SHOPEE_ADS_STAGES } from "@orbmetrics/workers/sync/shopee-ads/shopee-ads.types";

describe("Shopee Ads processors", () => {
  it("records the cache outcome and capture time on the existing completion event", async () => {
    const events: Array<Record<string, unknown>> = [];
    const processor = new ShopeeAdsLiveCostRefreshProcessor(
      { execute: async () => ({ rows: 0, liveCostOutcome: "cache_written", liveCostCapturedAt: "2026-11-03T19:00:00.000Z" }) } as never,
      {} as never,
      { recordSafe: async (event: Record<string, unknown>) => { events.push(event); } } as never,
      {} as never,
    );
    await processor.process({ id: "job-1", attemptsMade: 1, data: { marketplaceAccountId: "account-1", dateFromKey: "2026-11-03", dateToKey: "2026-11-03", stage: SHOPEE_ADS_STAGES.LIVE_COST } } as never);
    const completed = events.find((event) => event.eventType === "job_completed");
    assert.equal(completed?.attempt, 2);
    assert.deepEqual(completed?.metadata, { dateFromKey: "2026-11-03", dateToKey: "2026-11-03", rows: 0, liveCostOutcome: "cache_written", liveCostCapturedAt: "2026-11-03T19:00:00.000Z" });
  });

  it("does not change success or original failure when telemetry fails", async () => {
    const original = new Error("original");
    let fail = false;
    const processor = new ShopeeAdsLiveCostRefreshProcessor(
      { execute: async () => { if (fail) throw original; return { rows: 0, liveCostOutcome: "skipped_ineligible" }; }, recordRetryingFailure: async () => undefined } as never,
      {} as never, { recordSafe: async () => { throw new Error("telemetry"); } } as never, {} as never,
    );
    const job = { id: "job-1", attemptsMade: 0, opts: { attempts: 4 }, data: { marketplaceAccountId: "account-1", dateFromKey: "2026-11-03", dateToKey: "2026-11-03", stage: SHOPEE_ADS_STAGES.LIVE_COST } };
    await processor.process(job as never);
    fail = true;
    await assert.rejects(() => processor.process(job as never), (error) => error === original);
  });

  it("preserves rate-limit error if its telemetry also fails", async () => {
    const error = new MarketplaceRateLimitError("SHOPEE", "ads.account_hourly");
    const processor = new ShopeeAdsLiveCostRefreshProcessor(
      { execute: async () => { throw error; }, recordRetryingFailure: async () => undefined } as never,
      {} as never, { recordSafe: async () => { throw new Error("telemetry"); } } as never, {} as never,
    );
    const job = { id: "job", attemptsMade: 0, opts: { attempts: 4 }, data: { marketplaceAccountId: "account-1", dateFromKey: "2026-11-03", dateToKey: "2026-11-03", stage: SHOPEE_ADS_STAGES.LIVE_COST } };
    await assert.rejects(() => processor.process(job as never), (caught) => caught === error);
  });

  it("includes the skipped outcome in completion metadata", async () => {
    const events: Array<Record<string, unknown>> = [];
    const processor = new ShopeeAdsLiveCostRefreshProcessor(
      { execute: async () => ({ rows: 0, liveCostOutcome: "skipped_ineligible" }) } as never,
      {} as never,
      { recordSafe: async (event: Record<string, unknown>) => { events.push(event); } } as never,
      {} as never,
    );
    await processor.process({ id: "job", attemptsMade: 0, data: { marketplaceAccountId: "account-1", dateFromKey: "2026-11-03", dateToKey: "2026-11-03", stage: SHOPEE_ADS_STAGES.LIVE_COST } } as never);
    const metadata = events[1]?.metadata as Record<string, unknown>;
    assert.equal(metadata.liveCostOutcome, "skipped_ineligible");
    assert.equal(metadata.liveCostCapturedAt, undefined);
  });

  it("never emits completion when a cache write fails", async () => {
    const error = new Error("partial write");
    const events: Array<Record<string, unknown>> = [];
    const processor = new ShopeeAdsLiveCostRefreshProcessor(
      { execute: async () => { throw error; }, recordRetryingFailure: async () => undefined } as never,
      {} as never,
      { recordSafe: async (event: Record<string, unknown>) => { events.push(event); } } as never,
      {} as never,
    );
    const job = { id: "job", attemptsMade: 0, opts: { attempts: 4 }, data: { marketplaceAccountId: "account-1", dateFromKey: "2026-11-03", dateToKey: "2026-11-03", stage: SHOPEE_ADS_STAGES.LIVE_COST } };
    await assert.rejects(() => processor.process(job as never), (caught) => caught === error);
    assert.equal(events.some((event) => event.eventType === "job_completed"), false);
  });
  it("preserves typed rate-limit errors for native BullMQ retry/backoff", async () => {
    const error = new MarketplaceRateLimitError("SHOPEE", "ads.account_daily");
    const events: Array<Record<string, unknown>> = [];
    let retryingRecorded = 0;
    const processor = new ShopeeAdsReconcileProcessor(
      {
        execute: async () => Promise.reject(error),
        recordRetryingFailure: async () => {
          retryingRecorded += 1;
        },
      } as never,
      { enqueue: async () => undefined } as never,
      {
        recordSafe: async (event: Record<string, unknown>) =>
          events.push(event),
      } as never,
      {} as never,
    );
    const job = {
      id: "job-1",
      attemptsMade: 0,
      opts: { attempts: 4 },
      data: {
        marketplaceAccountId: "account-1",
        dateFromKey: "2026-08-23",
        dateToKey: "2026-08-24",
        stage: SHOPEE_ADS_STAGES.ACCOUNT,
      },
    };

    await assert.rejects(
      () => processor.process(job as never),
      (caught) => {
        assert.equal(caught, error);
        return true;
      },
    );
    assert.equal(
      events.some((event) => event.eventType === "rate_limit_hit"),
      true,
    );
    assert.equal(retryingRecorded, 1);
  });

  it("replays an idempotent continuation with only allowed job fields", async () => {
    const enqueued: Array<Record<string, unknown>> = [];
    const processor = new ShopeeAdsReconcileProcessor(
      {
        execute: async () => ({
          rows: 100,
          nextStage: SHOPEE_ADS_STAGES.CAMPAIGNS,
          nextCursor: 100,
          runId: "run-1",
        }),
      } as never,
      {
        enqueue: async (_queue: string, data: Record<string, unknown>) =>
          enqueued.push(data),
      } as never,
      { recordSafe: async () => undefined } as never,
      {} as never,
    );
    const job = {
      id: "job-1",
      attemptsMade: 0,
      data: {
        marketplaceAccountId: "account-1",
        dateFromKey: "2026-08-23",
        dateToKey: "2026-08-24",
        stage: SHOPEE_ADS_STAGES.CAMPAIGNS,
        workflowId: "workflow-1",
      },
    };

    await processor.process(job as never);
    await processor.process(job as never);
    assert.deepEqual(enqueued[0], enqueued[1]);
    assert.deepEqual(Object.keys(enqueued[0] ?? {}).sort(), [
      "cursor",
      "dateFromKey",
      "dateToKey",
      "marketplaceAccountId",
      "runId",
      "runIds",
      "sourceDateKey",
      "stage",
      "workflowId",
    ]);
    assert.equal(enqueued[0]?.workflowId, "workflow-1");
  });

  it("descarta retry de 4xx determinístico sem trocar a identidade do erro", async () => {
    const error = new ShopeeAdsApiError("HTTP_400", "daily", false);
    let discarded = 0;
    let cleaned = 0;
    const processor = new ShopeeAdsReconcileProcessor(
      {
        execute: async () => Promise.reject(error),
        recordTerminalFailure: async () => {
          cleaned += 1;
        },
      } as never,
      { enqueue: async () => undefined } as never,
      { recordSafe: async () => undefined } as never,
      {} as never,
    );
    const job = {
      id: "job-terminal",
      attemptsMade: 0,
      opts: { attempts: 4 },
      discard: () => {
        discarded += 1;
      },
      data: {
        marketplaceAccountId: "account-1",
        dateFromKey: "2026-08-23",
        dateToKey: "2026-08-24",
        stage: SHOPEE_ADS_STAGES.ACCOUNT,
      },
    };

    await assert.rejects(
      () => processor.process(job as never),
      (caught) => caught === error,
    );
    assert.equal(discarded, 1);
    assert.equal(cleaned, 1);
  });

  it("descarta staging incompleto na última tentativa recuperável", async () => {
    const error = new ShopeeAdsApiError("HTTP_503", "daily", true);
    const cleaned: unknown[] = [];
    const processor = new ShopeeAdsReconcileProcessor(
      {
        execute: async () => Promise.reject(error),
        recordTerminalFailure: async (data: unknown) => void cleaned.push(data),
      } as never,
      { enqueue: async () => undefined } as never,
      { recordSafe: async () => undefined } as never,
      {} as never,
    );
    const job = {
      id: "job-final",
      attemptsMade: 3,
      opts: { attempts: 4 },
      data: {
        marketplaceAccountId: "account-1",
        dateFromKey: "2026-08-23",
        dateToKey: "2026-08-24",
        stage: SHOPEE_ADS_STAGES.ITEMS,
        runIds: { account: "account-run", items: "item-run" },
      },
    };

    await assert.rejects(
      () => processor.process(job as never),
      (caught) => caught === error,
    );
    assert.equal(cleaned.length, 1);
  });

  it("clears audit run identity when moving between snapshot kinds", async () => {
    const transitions = [
      [SHOPEE_ADS_STAGES.ACCOUNT, SHOPEE_ADS_STAGES.CAMPAIGNS],
      [SHOPEE_ADS_STAGES.CAMPAIGNS, SHOPEE_ADS_STAGES.ITEMS],
    ] as const;

    for (const [stage, nextStage] of transitions) {
      const enqueued: Array<Record<string, unknown>> = [];
      const processor = new ShopeeAdsReconcileProcessor(
        {
          execute: async () => ({ rows: 1, nextStage, nextCursor: 0 }),
        } as never,
        {
          enqueue: async (_queue: string, data: Record<string, unknown>) =>
            enqueued.push(data),
        } as never,
        { recordSafe: async () => undefined } as never,
        {} as never,
      );

      await processor.process({
        id: `job-${stage}`,
        attemptsMade: 0,
        data: {
          marketplaceAccountId: "account-1",
          dateFromKey: "2026-08-23",
          dateToKey: "2026-08-24",
          stage,
          workflowId: "onboarding-workflow",
          runId: `${stage}-run`,
        },
      } as never);

      assert.equal(enqueued[0]?.stage, nextStage);
      assert.equal(enqueued[0]?.workflowId, "onboarding-workflow");
      assert.equal(enqueued[0]?.runId, undefined);
    }
  });

  it("runs every dedicated processor without creating a continuation", async () => {
    const executions: string[] = [];
    const syncService = {
      execute: async (queueName: string) => {
        executions.push(queueName);
        return { rows: 0 };
      },
    };
    const queueService = {
      enqueue: async () => assert.fail("unexpected continuation"),
    };
    const events = { recordSafe: async () => undefined };
    const executionsRepository = {};
    const processors = [
      new ShopeeAdsReconcileProcessor(
        syncService as never,
        queueService as never,
        events as never,
        executionsRepository as never,
      ),
      new ShopeeAdsAuditProcessor(
        syncService as never,
        queueService as never,
        events as never,
        executionsRepository as never,
      ),
      new ShopeeAdsLiveCostRefreshProcessor(
        syncService as never,
        queueService as never,
        events as never,
        executionsRepository as never,
      ),
      new ShopeeAdsBackfillProcessor(
        syncService as never,
        queueService as never,
        events as never,
        executionsRepository as never,
      ),
    ];

    for (const [index, processor] of processors.entries()) {
      await processor.process({
        id: `job-${index}`,
        attemptsMade: 1,
        data: {
          marketplaceAccountId: "account-1",
          dateFromKey: "2026-08-24",
          dateToKey: "2026-08-24",
          stage: SHOPEE_ADS_STAGES.ACCOUNT,
        },
      } as never);
    }

    assert.equal(executions.length, 4);
  });
});
