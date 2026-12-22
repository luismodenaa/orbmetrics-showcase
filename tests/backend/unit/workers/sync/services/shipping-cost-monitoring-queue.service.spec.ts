import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { ShippingCostMonitoringQueueService } from "@orbmetrics/workers/sync/services/shipping-cost-monitoring-queue.service";

describe("ShippingCostMonitoringQueueService pending checks", () => {
  it("agenda a rodada a partir de firstSeenAt e não da execução anterior", async () => {
    let added:
      | {
          data: Record<string, unknown>;
          options: Record<string, unknown>;
        }
      | undefined;
    const queue = {
      add: async (
        _name: string,
        data: Record<string, unknown>,
        options: Record<string, unknown>,
      ) => {
        added = { data, options };
      },
    };
    const service = new ShippingCostMonitoringQueueService(queue as never);
    const before = Date.now();
    const firstSeenAt = new Date(before);

    await service.enqueuePendingCheck({
      orderExternalId: "order-1",
      firstSeenAt,
      checkCount: 2,
      marketplaceAccountId: "account-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      shipmentExternalId: "shipment-1",
      source: "webhook",
    });

    const after = Date.now();
    assert.equal(added?.data.pendingCheckCount, 2);
    assert.equal(added?.data.pendingFirstSeenAt, firstSeenAt.toISOString());
    assert.notEqual(added?.options.removeOnFail, true);
    const delay = added?.options.delay as number;
    assert.equal(delay <= 2 * 60 * 60_000, true);
    assert.equal(delay >= 2 * 60 * 60_000 - (after - before) - 10, true);
  });

  it("rejeita rodada acima do limite sem publicar job", async () => {
    let enqueueCount = 0;
    const service = new ShippingCostMonitoringQueueService({
      add: async () => {
        enqueueCount += 1;
      },
    } as never);

    await assert.rejects(
      service.enqueuePendingCheck({
        orderExternalId: "order-1",
        firstSeenAt: new Date(),
        checkCount: 4,
        marketplaceAccountId: "account-1",
        marketplace: Marketplace.MERCADO_LIVRE,
        shipmentExternalId: "shipment-1",
        source: "webhook",
      }),
      /Invalid shipment pending check schedule/,
    );
    assert.equal(enqueueCount, 0);
  });
});
