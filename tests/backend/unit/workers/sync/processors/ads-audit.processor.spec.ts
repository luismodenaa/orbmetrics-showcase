import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace, MarketplaceAccount } from "@prisma/client";
import { AdsAuditProcessor } from "@orbmetrics/workers/sync/processors/ads-audit.processor";

describe("AdsAuditProcessor atomic repair", () => {
  it("enfileira reparo quando o checksum diverge sem depender de feature flag", async () => {
    const enqueued: Array<Record<string, unknown>> = [];
    const account = {
      id: "account-1",
      userId: "user-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      isActive: true,
      actionRequiredReason: null,
    } as MarketplaceAccount;
    const processor = new AdsAuditProcessor(
      {
        auditSnapshots: async () => ({
          targetDateKey: "2026-08-12",
          stage: "checksum",
          status: "completed",
          campaignRows: 0,
          itemRows: 0,
          campaignRepairNeeded: true,
          itemRepairNeeded: false,
        }),
      } as never,
      { findById: async () => account } as never,
      { recordSafe: async () => undefined } as never,
      {} as never,
      {
        acquireHistoricalLease: async () => ({ lease: "account" }),
        acquireDomainLease: async () => ({ lease: "domain" }),
        release: async () => undefined,
      } as never,
      {} as never,
      {
        add: async (
          _name: string,
          data: Record<string, unknown>,
          options: Record<string, unknown>,
        ) => {
          enqueued.push({ data, options });
        },
      } as never,
    );

    await processor.process({
      id: "checksum-job",
      attemptsMade: 0,
      data: {
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
        targetDateKey: "2026-08-12",
        stage: "checksum",
      },
    } as never);

    assert.equal(enqueued.length, 1);
    const data = enqueued[0]?.data as Record<string, unknown>;
    assert.equal(data.stage, "campaign_repair");
    assert.equal(data.campaignOffset, 0);
  });

  it("reagenda P2028 de forma durável sem marcar o audit run como falho", async () => {
    const enqueued: Array<Record<string, unknown>> = [];
    const requeues: Array<Record<string, unknown>> = [];
    let markedFailed = 0;
    let terminalFailures = 0;
    const p2028WithRunId = Object.assign(new Error("Transaction API error"), {
      code: "P2028",
      adsAuditRunId: "run-1",
    });
    const p2028WithoutRunId = Object.assign(
      new Error("Transaction API error without run id"),
      { code: "P2028" },
    );
    let auditAttempts = 0;
    const account = {
      id: "account-1",
      userId: "user-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      isActive: true,
      actionRequiredReason: null,
    } as MarketplaceAccount;
    const processor = new AdsAuditProcessor(
      {
        auditSnapshots: async () => {
          auditAttempts += 1;
          throw auditAttempts === 1 ? p2028WithRunId : p2028WithoutRunId;
        },
        markAuditRunFailed: async () => {
          markedFailed += 1;
        },
      } as never,
      { findById: async () => account } as never,
      {
        recordSafe: async (event: Record<string, unknown>) => {
          if (event.eventType === "job_requeued") requeues.push(event);
        },
      } as never,
      {
        handleAccountActionRequired: async () => false,
        reportTerminalJobFailure: async () => {
          terminalFailures += 1;
        },
      } as never,
      {
        acquireHistoricalLease: async () => ({ lease: "account" }),
        acquireDomainLease: async () => ({ lease: "domain" }),
        release: async () => undefined,
      } as never,
      {} as never,
      {
        add: async (
          _name: string,
          data: Record<string, unknown>,
          options: Record<string, unknown>,
        ) => {
          enqueued.push({ data, options });
        },
      } as never,
    );

    await processor.process({
      id: "item-repair-job",
      attemptsMade: 0,
      data: {
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
        targetDateKey: "2026-08-30",
        stage: "item_repair",
        auditRunId: "run-1",
      },
    } as never);

    await processor.process({
      id: "item-repair-job-fallback",
      attemptsMade: 0,
      data: {
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
        targetDateKey: "2026-08-30",
        stage: "item_repair",
        auditRunId: "run-fallback",
      },
    } as never);

    assert.equal(enqueued.length, 2);
    assert.deepEqual(
      {
        auditRunId: (enqueued[0]?.data as Record<string, unknown>).auditRunId,
        databaseRetries: (enqueued[0]?.data as Record<string, unknown>)
          .databaseRetries,
        requeueSequence: (enqueued[0]?.data as Record<string, unknown>)
          .requeueSequence,
      },
      { auditRunId: "run-1", databaseRetries: 1, requeueSequence: 1 },
    );
    assert.deepEqual(
      {
        auditRunId: (enqueued[1]?.data as Record<string, unknown>).auditRunId,
        databaseRetries: (enqueued[1]?.data as Record<string, unknown>)
          .databaseRetries,
        requeueSequence: (enqueued[1]?.data as Record<string, unknown>)
          .requeueSequence,
      },
      { auditRunId: "run-fallback", databaseRetries: 1, requeueSequence: 1 },
    );
    assert.match(
      String((enqueued[0]?.options as Record<string, unknown>).jobId),
      /database-1.*run-1-1/,
    );
    assert.equal(requeues.length, 2);
    assert.equal(markedFailed, 0);
    assert.equal(terminalFailures, 0);
  });

  it("encerra a inspeção causal para valores inválidos e cadeias profundas", () => {
    const processor = Object.create(
      AdsAuditProcessor.prototype,
    ) as AdsAuditProcessor;
    const classifier = (
      processor as unknown as {
        isRetryablePrismaTransactionError(error: unknown): boolean;
      }
    ).isRetryablePrismaTransactionError.bind(processor);
    let deepCause: Record<string, unknown> = {};
    for (let depth = 0; depth < 8; depth += 1) {
      deepCause = { cause: deepCause };
    }

    assert.equal(classifier(null), false);
    assert.equal(classifier(deepCause), false);
  });

  it("encerra P2028 depois de três requeues e preserva a falha original", async () => {
    const p2028 = Object.assign(new Error("expired transaction"), {
      code: "P2028",
      adsAuditRunId: "run-exhausted",
    });
    let markedRunId: string | undefined;
    let reportedError: unknown;
    const account = {
      id: "account-1",
      userId: "user-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      isActive: true,
      actionRequiredReason: null,
    } as MarketplaceAccount;
    const processor = new AdsAuditProcessor(
      {
        auditSnapshots: async () => {
          throw { cause: p2028, adsAuditRunId: "run-exhausted" };
        },
        markAuditRunFailed: async (runId: string) => {
          markedRunId = runId;
        },
      } as never,
      { findById: async () => account } as never,
      { recordSafe: async () => undefined } as never,
      {
        handleAccountActionRequired: async () => false,
        reportTerminalJobFailure: async (input: { error: unknown }) => {
          reportedError = input.error;
        },
      } as never,
      {
        acquireHistoricalLease: async () => ({ lease: "account" }),
        acquireDomainLease: async () => ({ lease: "domain" }),
        release: async () => undefined,
      } as never,
      {} as never,
      { add: async () => assert.fail("não deveria reagendar") } as never,
    );
    const job = {
      id: "item-repair-exhausted",
      attemptsMade: 0,
      data: {
        marketplaceAccountId: account.id,
        marketplace: account.marketplace,
        targetDateKey: "2026-08-30",
        stage: "item_repair",
        auditRunId: "run-exhausted",
        databaseRetries: 3,
      },
    } as never;

    await assert.rejects(processor.process(job));

    assert.equal(markedRunId, "run-exhausted");
    assert.ok(reportedError);
  });
});
