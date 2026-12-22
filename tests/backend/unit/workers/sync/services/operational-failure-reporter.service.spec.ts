import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Job } from "bullmq";
import {
  CacheService,
  IMarketplaceAccountActionService,
  NotificationService,
  OperationalSyncFailureService,
  SyncEventService,
} from "@orbmetrics/core";
import { OperationalFailureReporterService } from "@orbmetrics/workers/sync/services/operational-failure-reporter.service";

describe("OperationalFailureReporterService", () => {
  it("preserva jobs sem conta no dedupe e classifica deadlock como transitório", async () => {
    const persisted: Array<Record<string, unknown>> = [];
    const service = new OperationalFailureReporterService(
      {
        upsert: async (input: Record<string, unknown>) => {
          persisted.push(input);
          return input as never;
        },
      } as unknown as OperationalSyncFailureService,
      {
        requireAction: async () => undefined,
      } as unknown as IMarketplaceAccountActionService,
      {
        sendDiscordAlert: async () => undefined,
      } as unknown as NotificationService,
      {
        recordSafe: async () => undefined,
      } as unknown as SyncEventService,
      {
        get: async () => false,
        set: async () => undefined,
      } as unknown as CacheService,
    );

    const buildJob = (id: string) =>
      ({
        id,
        data: {},
        attemptsMade: 2,
        opts: { attempts: 3 },
      }) as Job<{ manualFailureId?: string }>;

    await service.reportTerminalJobFailure({
      job: buildJob("job-1"),
      source: "webhook",
      queueName: "marketplace.webhook.ingest",
      error: new Error("deadlock detected while updating snapshots"),
    });
    await service.reportTerminalJobFailure({
      job: buildJob("job-2"),
      source: "webhook",
      queueName: "marketplace.webhook.ingest",
      error: new Error("deadlock detected while updating snapshots"),
    });
    await service.reportTerminalJobFailure({
      job: buildJob("job-3"),
      source: "ads_audit",
      queueName: "marketplace.ads.audit",
      error: {
        cause: Object.assign(new Error("expired transaction"), {
          code: "P2028",
        }),
      },
    });
    let deepCause: Record<string, unknown> = {};
    for (let depth = 0; depth < 8; depth += 1) {
      deepCause = { cause: deepCause };
    }
    await service.reportTerminalJobFailure({
      job: buildJob("job-4"),
      source: "ads_audit",
      queueName: "marketplace.ads.audit",
      error: deepCause,
    });

    assert.equal(persisted.length, 4);
    assert.equal(persisted[0]?.classification, "transient_database");
    assert.equal(persisted[0]?.retryable, true);
    assert.equal(
      persisted[0]?.dedupeKey,
      "system:marketplace.webhook.ingest:job-1:job:transient_database",
    );
    assert.equal(
      persisted[1]?.dedupeKey,
      "system:marketplace.webhook.ingest:job-2:job:transient_database",
    );
    assert.equal(persisted[2]?.classification, "transient_database");
    assert.equal(persisted[2]?.retryable, true);
    assert.equal(persisted[3]?.classification, "unknown_terminal");
    assert.equal(persisted[3]?.retryable, false);
  });
});
