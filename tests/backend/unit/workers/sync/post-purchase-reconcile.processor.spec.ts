import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace, MarketplaceAccount } from "@prisma/client";
import {
  MlRateLimitError,
  PostPurchaseReconcileResult,
  PostPurchaseService,
} from "@orbmetrics/core";
import type { PostPurchaseReconcileJobData } from "@orbmetrics/workers/sync/sync-job.types";
import { PostPurchaseReconcileProcessor } from "@orbmetrics/workers/sync/processors/post-purchase-reconcile.processor";

const ACCOUNT_ID = "account-1";
const USER_ID = "user-1";

function reconcileResult(
  overrides: Partial<PostPurchaseReconcileResult> = {},
): PostPurchaseReconcileResult {
  return {
    windowFrom: new Date("2026-11-03T00:00:00.000Z"),
    windowTo: new Date("2026-11-05T00:00:00.000Z"),
    pagesFetched: 1,
    claimsSeen: 1,
    claimsSkippedUnchanged: 0,
    claimsSynced: 1,
    claimsWithoutReturn: 0,
    returnsFetched: 1,
    returnedOrderExternalIds: ["order-1"],
    failures: [],
    ...overrides,
  };
}

function createFixture(
  input: {
    reconcileResults?: PostPurchaseReconcileResult[];
    reconcileError?: Error;
    syncClaimError?: Error;
    snapshotErrors?: Error[];
  } = {},
) {
  const operations: string[] = [];
  const events: Array<Record<string, unknown>> = [];
  const terminalErrors: unknown[] = [];
  const partialFailureReports: Array<Record<string, unknown>> = [];
  const manualFailureResolutions: unknown[] = [];
  const rateLimitHits: Array<Record<string, unknown>> = [];
  let findCount = 0;
  let reconcileCount = 0;
  let snapshotCount = 0;
  const account = {
    id: ACCOUNT_ID,
    userId: USER_ID,
    marketplace: Marketplace.MERCADO_LIVRE,
    isActive: true,
    actionRequiredReason: null,
    tokenStatus: "valid",
  } as MarketplaceAccount;

  const postPurchaseService: Pick<
    PostPurchaseService,
    "reconcileUpdatedClaims" | "syncClaim"
  > = {
    reconcileUpdatedClaims: async () => {
      operations.push("reconcile");
      if (input.reconcileError) throw input.reconcileError;
      const result =
        input.reconcileResults?.[reconcileCount] ?? reconcileResult();
      reconcileCount += 1;
      return result;
    },
    syncClaim: async () => {
      operations.push("sync-claim");
      if (input.syncClaimError) throw input.syncClaimError;
      return { claimId: "claim-1", returnedOrderExternalIds: [] };
    },
  };

  const processor = new PostPurchaseReconcileProcessor(
    postPurchaseService as never,
    {
      buildSnapshotsForAccount: async (marketplaceAccountId: string) => {
        operations.push(`snapshot:${marketplaceAccountId}`);
        const error = input.snapshotErrors?.[snapshotCount];
        snapshotCount += 1;
        if (error) throw error;
      },
    } as never,
    {
      checkHealth: async (marketplaceAccountId: string) => {
        operations.push(`health:${marketplaceAccountId}`);
      },
    } as never,
    {
      findById: async (marketplaceAccountId: string) => {
        operations.push(`account:${marketplaceAccountId}`);
        findCount += 1;
        return account;
      },
    } as never,
    {
      recordSafe: async (event: Record<string, unknown>) => {
        events.push(event);
        if (event.eventType === "rate_limit_hit") rateLimitHits.push(event);
      },
    } as never,
    {
      resolveManualFailureIfPresent: async (...args: unknown[]) => {
        manualFailureResolutions.push(args);
      },
      handleAccountActionRequired: async () => false,
      reportUnitPartialFailures: async (report: Record<string, unknown>) => {
        partialFailureReports.push(report);
      },
      reportTerminalJobFailure: async (failure: { error: unknown }) => {
        terminalErrors.push(failure.error);
      },
    } as never,
    {} as never,
  );

  return {
    processor,
    operations,
    events,
    terminalErrors,
    partialFailureReports,
    manualFailureResolutions,
    rateLimitHits,
  };
}

function job(data: Partial<PostPurchaseReconcileJobData> = {}) {
  return {
    id: "post-purchase-job-1",
    name: "marketplace.post_purchase.reconcile",
    queueName: "marketplace.post_purchase.reconcile",
    attemptsMade: 0,
    data: {
      marketplaceAccountId: ACCOUNT_ID,
      marketplace: Marketplace.MERCADO_LIVRE,
      ...data,
    },
  } as never;
}

describe("PostPurchaseReconcileProcessor snapshot recovery", () => {
  it("retry rebuilds snapshots for an unchanged persisted claim after preserving the first snapshot error", async () => {
    const snapshotError = new Error("snapshot rebuild failed");
    const fixture = createFixture({
      snapshotErrors: [snapshotError],
      reconcileResults: [
        reconcileResult(),
        reconcileResult({
          claimsSeen: 1,
          claimsSkippedUnchanged: 1,
          claimsSynced: 0,
          returnsFetched: 0,
          returnedOrderExternalIds: [],
        }),
      ],
    });

    await assert.rejects(fixture.processor.process(job()), (error: unknown) => {
      assert.equal(error, snapshotError);
      return true;
    });
    await fixture.processor.process(job());

    assert.deepEqual(
      fixture.operations.filter(
        (operation) =>
          operation === "reconcile" || operation.startsWith("snapshot:"),
      ),
      [
        "reconcile",
        `snapshot:${ACCOUNT_ID}`,
        "reconcile",
        `snapshot:${ACCOUNT_ID}`,
      ],
    );
    assert.deepEqual(fixture.terminalErrors, [snapshotError]);
    assert.equal(
      fixture.operations.filter(
        (operation) => operation === `health:${ACCOUNT_ID}`,
      ).length,
      2,
    );
    assert.equal(
      fixture.operations.filter(
        (operation) => operation === `account:${ACCOUNT_ID}`,
      ).length,
      4,
    );
    assert.equal(
      fixture.events.filter((event) => event.eventType === "job_completed")
        .length,
      1,
    );
    assert.equal(fixture.manualFailureResolutions.length, 1);
  });

  it("retry rebuilds snapshots after an empty reconcile following a snapshot error", async () => {
    const snapshotError = new Error("snapshot rebuild failed");
    const fixture = createFixture({
      snapshotErrors: [snapshotError],
      reconcileResults: [
        reconcileResult(),
        reconcileResult({
          claimsSeen: 0,
          claimsSkippedUnchanged: 0,
          claimsSynced: 0,
          claimsWithoutReturn: 0,
          returnsFetched: 0,
          returnedOrderExternalIds: [],
        }),
      ],
    });

    await assert.rejects(fixture.processor.process(job()), (error: unknown) => {
      assert.equal(error, snapshotError);
      return true;
    });
    await fixture.processor.process(job());

    assert.deepEqual(
      fixture.operations.filter(
        (operation) =>
          operation === "reconcile" || operation.startsWith("snapshot:"),
      ),
      [
        "reconcile",
        `snapshot:${ACCOUNT_ID}`,
        "reconcile",
        `snapshot:${ACCOUNT_ID}`,
      ],
    );
    assert.deepEqual(fixture.terminalErrors, [snapshotError]);
    assert.equal(
      fixture.events.filter((event) => event.eventType === "job_completed")
        .length,
      1,
    );
    assert.equal(fixture.manualFailureResolutions.length, 1);
  });

  it("manual claim retry rebuilds snapshots even when there are no returned orders", async () => {
    const fixture = createFixture();

    await fixture.processor.process(
      job({
        manualRetry: {
          resourceType: "post_purchase_claim",
          claimId: "claim-1",
        },
      }),
    );

    assert.deepEqual(
      fixture.operations.filter(
        (operation) =>
          operation === "sync-claim" || operation.startsWith("snapshot:"),
      ),
      ["sync-claim", `snapshot:${ACCOUNT_ID}`],
    );
    assert.equal(
      fixture.events.filter((event) => event.eventType === "job_completed")
        .length,
      1,
    );
  });

  it("rebuilds snapshots even when reconcile sees no claims", async () => {
    const fixture = createFixture({
      reconcileResults: [
        reconcileResult({
          claimsSeen: 0,
          claimsSkippedUnchanged: 0,
          claimsSynced: 0,
          claimsWithoutReturn: 0,
          returnsFetched: 0,
          returnedOrderExternalIds: [],
        }),
      ],
    });

    await fixture.processor.process(job());

    assert.deepEqual(
      fixture.operations.filter((operation) =>
        operation.startsWith("snapshot:"),
      ),
      [`snapshot:${ACCOUNT_ID}`],
    );
    assert.equal(
      fixture.events.filter((event) => event.eventType === "job_completed")
        .length,
      1,
    );
  });

  it("propagates the original MlRateLimitError without rebuilding snapshots", async () => {
    const rateLimitError = new MlRateLimitError("post_purchase_claims");
    const fixture = createFixture({ reconcileError: rateLimitError });

    await assert.rejects(fixture.processor.process(job()), (error: unknown) => {
      assert.equal(error, rateLimitError);
      return true;
    });

    assert.deepEqual(
      fixture.operations.filter((operation) =>
        operation.startsWith("snapshot:"),
      ),
      [],
    );
    assert.equal(fixture.rateLimitHits.length, 1);
    assert.deepEqual(fixture.terminalErrors, [rateLimitError]);
  });
});
