import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import type { Job, Queue } from "bullmq";
import type {
  MarketplaceAccountRepository,
  SyncEventService,
} from "@orbmetrics/core";
import { MarketplaceWebhookProcessor } from "@orbmetrics/workers/sync/processors/marketplace-webhook.processor";
import { AdsAuditProcessor } from "@orbmetrics/workers/sync/processors/ads-audit.processor";
import type { SyncDispatchService } from "@orbmetrics/workers/sync/sync-dispatch.service";
import type { AdsSyncService } from "@orbmetrics/workers/sync/services/ads-sync.service";
import type { OperationalFailureReporterService } from "@orbmetrics/workers/sync/services/operational-failure-reporter.service";
import type { SyncCapacityService } from "@orbmetrics/workers/sync/services/sync-capacity.service";
import type {
  AdsAuditJobData,
  MarketplaceWebhookJobData,
} from "@orbmetrics/workers/sync/sync-job.types";

describe("BILLING-003 | jobs suspensos já enfileirados", () => {
  it("encerra webhook enfileirado sem dispatch, evento ou retry", async () => {
    let dispatchCalls = 0;
    let eventCalls = 0;
    let failureCalls = 0;
    const processor = new MarketplaceWebhookProcessor(
      {
        syncResourceByExternalUser: async () => {
          dispatchCalls += 1;
        },
      } as unknown as SyncDispatchService,
      {
        recordSafe: async () => {
          eventCalls += 1;
        },
      } as unknown as SyncEventService,
      {
        resolveManualFailureIfPresent: async () => {
          failureCalls += 1;
        },
        reportTerminalJobFailure: async () => {
          failureCalls += 1;
        },
      } as unknown as OperationalFailureReporterService,
      {
        findAllByExternalId: async () => [
          {
            id: "marketplace-1",
            userId: "user-1",
            isActive: false,
            billingSuspendedAt: new Date("2026-07-18T21:00:00.000Z"),
          },
        ],
      } as unknown as MarketplaceAccountRepository,
      {} as never,
    );
    const job = {
      id: "job-1",
      attemptsMade: 0,
      data: {
        marketplace: Marketplace.MERCADO_LIVRE,
        externalUserId: "1103548678",
        topic: "items",
        resource: "/items/MLB123",
      },
    } as Job<MarketplaceWebhookJobData>;

    await processor.process(job);

    assert.equal(dispatchCalls, 0);
    assert.equal(eventCalls, 0);
    assert.equal(failureCalls, 0);
  });

  it("encerra auditoria de Ads antes de adquirir lease ou criar continuação", async () => {
    let adsCalls = 0;
    let eventCalls = 0;
    let leaseCalls = 0;
    let queueAdds = 0;
    const processor = new AdsAuditProcessor(
      {
        auditSnapshots: async () => {
          adsCalls += 1;
          throw new Error("auditoria suspensa não deve iniciar");
        },
      } as unknown as AdsSyncService,
      {
        findById: async () => ({ id: "marketplace-1", isActive: false }),
      } as unknown as MarketplaceAccountRepository,
      {
        recordSafe: async () => {
          eventCalls += 1;
        },
      } as unknown as SyncEventService,
      {} as OperationalFailureReporterService,
      {
        acquireHistoricalLease: async () => {
          leaseCalls += 1;
          return null;
        },
      } as unknown as SyncCapacityService,
      {} as never,
      {
        add: async () => {
          queueAdds += 1;
          return undefined;
        },
      } as unknown as Queue,
    );
    const job = {
      id: "ads-audit-1",
      attemptsMade: 0,
      data: {
        marketplaceAccountId: "marketplace-1",
        marketplace: Marketplace.MERCADO_LIVRE,
        targetDateKey: "2026-07-17",
        stage: "checksum",
      },
    } as Job<AdsAuditJobData>;

    await processor.process(job);

    assert.equal(adsCalls, 0);
    assert.equal(eventCalls, 0);
    assert.equal(leaseCalls, 0);
    assert.equal(queueAdds, 0);
  });
});
