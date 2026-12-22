import * as assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { Job } from "bullmq";
import { Marketplace } from "@prisma/client";
import { MlRateLimitError } from "@orbmetrics/core/integrations/mercadolivre/errors/ml-rate-limit.error";
import { AdsRefreshProcessor } from "@orbmetrics/workers/sync/processors/ads-refresh.processor";
import { AdsRefreshJobData } from "@orbmetrics/workers/sync/sync-job.types";

function buildJob(
  data: Partial<AdsRefreshJobData> = {},
): Job<AdsRefreshJobData> {
  return {
    id: "job-ads-1",
    attemptsMade: 0,
    data: {
      marketplaceAccountId: "account-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      ...data,
    },
  } as Job<AdsRefreshJobData>;
}

describe("REC-005/006 | AdsRefreshProcessor", () => {
  it("preserva MlRateLimitError e registra o job como requeued", async () => {
    const rateLimitError = new MlRateLimitError("ads");
    const events: Array<Record<string, unknown>> = [];
    const terminalReports: unknown[] = [];
    const refreshRecentSnapshots = mock.fn(async () => {
      throw rateLimitError;
    });
    const processor = new AdsRefreshProcessor(
      { refreshRecentSnapshots } as never,
      {
        findById: async () => ({
          id: "account-1",
          userId: "user-1",
          marketplace: Marketplace.MERCADO_LIVRE,
          isActive: true,
        }),
      } as never,
      {
        recordSafe: async (event: Record<string, unknown>) => {
          events.push(event);
        },
      } as never,
      {
        handleAccountActionRequired: async () => false,
        reportTerminalJobFailure: async (input: unknown) => {
          terminalReports.push(input);
        },
      } as never,
      {} as never,
    );

    await assert.rejects(
      processor.process(buildJob()),
      (error: unknown) => error === rateLimitError,
    );

    assert.equal(refreshRecentSnapshots.mock.callCount(), 1);
    assert.equal(terminalReports.length, 1);
    assert.ok(
      events.some(
        (event) =>
          event.eventType === "rate_limit_hit" && event.status === "requeued",
      ),
    );
  });

  it("registra partial e não resolve falha manual se ainda há itens pendentes", async () => {
    const events: Array<Record<string, unknown>> = [];
    const resolveManualFailureIfPresent = mock.fn(async () => undefined);
    const processor = new AdsRefreshProcessor(
      {
        refreshRecentSnapshots: async () => ({
          campaignRows: 2,
          itemRows: 5,
          partialFailuresCount: 1,
        }),
      } as never,
      { findById: async () => ({ id: "account-1", isActive: true }) } as never,
      {
        recordSafe: async (event: Record<string, unknown>) => {
          events.push(event);
        },
      } as never,
      {
        resolveManualFailureIfPresent,
      } as never,
      {} as never,
    );

    await processor.process(buildJob({ manualFailureId: "failure-1" }));

    assert.equal(resolveManualFailureIfPresent.mock.callCount(), 0);
    assert.ok(
      events.some(
        (event) =>
          event.eventType === "job_completed" && event.status === "partial",
      ),
    );
  });

  it("resolve falha manual somente após execução sem pendências", async () => {
    const resolveManualFailureIfPresent = mock.fn(async () => undefined);
    const processor = new AdsRefreshProcessor(
      {
        refreshRecentSnapshots: async () => ({
          campaignRows: 2,
          itemRows: 5,
          partialFailuresCount: 0,
        }),
      } as never,
      { findById: async () => ({ id: "account-1", isActive: true }) } as never,
      { recordSafe: async () => undefined } as never,
      { resolveManualFailureIfPresent } as never,
      {} as never,
    );

    await processor.process(buildJob({ manualFailureId: "failure-1" }));

    assert.equal(resolveManualFailureIfPresent.mock.callCount(), 1);
    assert.deepEqual(resolveManualFailureIfPresent.mock.calls[0]?.arguments, [
      "failure-1",
      "Anúncio de Ads reprocessado manualmente com sucesso",
    ]);
  });
});
