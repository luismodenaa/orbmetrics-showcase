import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace, MarketplaceAccount } from "@prisma/client";
import { ShippingCostOrderPendingError } from "@orbmetrics/core";
import type { ShipmentReconcileJobData } from "@orbmetrics/workers/sync/sync-job.types";
import { buildShippingCostReconcileJobId } from "@orbmetrics/workers/sync/services/shipping-cost-monitoring-queue.service";
import { ShipmentReconcileProcessor } from "@orbmetrics/workers/sync/processors/shipment-reconcile.processor";

const FIRST_SEEN_AT = "2026-08-13T10:00:00.000Z";

function createFixture(input: {
  orderAvailable?: boolean;
  evidenceError?: Error;
  enqueueError?: Error;
} = {}) {
  const operations: string[] = [];
  const pendingChecks: Array<Record<string, unknown>> = [];
  const events: Array<Record<string, unknown>> = [];
  const terminalErrors: unknown[] = [];
  const account = {
    id: "account-1",
    userId: "user-1",
    marketplace: Marketplace.MERCADO_LIVRE,
    isActive: true,
    actionRequiredReason: null,
    tokenStatus: "valid",
  } as MarketplaceAccount;
  const integration = {
    capabilities: { shippingCostMonitoring: true },
    getShipmentEvidence: async () => {
      operations.push("fetch");
      if (input.evidenceError) throw input.evidenceError;
      return {
        shipmentExternalId: "shipment-1",
        items: [{ orderExternalId: "order-1" }],
      };
    },
  };
  const monitoringService = {
    isShipmentPendingOrderAvailable: async () => {
      operations.push("local-order-check");
      return input.orderAvailable ?? true;
    },
    prepareShipmentProbe: async () => ({
      shouldProbe: true,
      skipReason: null,
      knownContext: null,
      profileHint: null,
    }),
    recordShipmentEvidence: async () => {
      operations.push("record");
      return [];
    },
  };
  const processor = new ShipmentReconcileProcessor(
    { resolve: () => integration } as never,
    monitoringService as never,
    { checkHealth: async () => undefined } as never,
    { findById: async () => account } as never,
    {
      recordSafe: async (event: Record<string, unknown>) => {
        events.push(event);
      },
    } as never,
    {
      resolveManualFailureIfPresent: async () => undefined,
      handleAccountActionRequired: async () => false,
      reportTerminalJobFailure: async (failure: { error: unknown }) => {
        terminalErrors.push(failure.error);
      },
    } as never,
    {
      enqueuePendingCheck: async (pending: Record<string, unknown>) => {
        if (input.enqueueError) throw input.enqueueError;
        pendingChecks.push(pending);
      },
    } as never,
    {} as never,
  );

  return { processor, operations, pendingChecks, events, terminalErrors };
}

function job(data: Partial<ShipmentReconcileJobData> = {}) {
  return {
    id: "job-1",
    name: "marketplace.shipments.reconcile",
    queueName: "marketplace.shipments.reconcile",
    attemptsMade: 0,
    data: {
      marketplaceAccountId: "account-1",
      marketplace: Marketplace.MERCADO_LIVRE,
      shipmentExternalId: "shipment-1",
      source: "webhook",
      ...data,
    },
  } as never;
}

describe("ShipmentReconcileProcessor pending checks", () => {
  it("consulta o pedido local e processa a evidência quando ele apareceu", async () => {
    const fixture = createFixture({ orderAvailable: true });

    await fixture.processor.process(
      job({
        pendingOrderExternalId: "order-1",
        pendingFirstSeenAt: FIRST_SEEN_AT,
        pendingCheckCount: 1,
      }),
    );

    assert.deepEqual(fixture.operations, [
      "local-order-check",
      "fetch",
      "record",
    ]);
    assert.deepEqual(fixture.pendingChecks, []);
  });

  it("agenda o segundo check sem chamar o marketplace quando o pedido segue ausente", async () => {
    const fixture = createFixture({ orderAvailable: false });

    await fixture.processor.process(
      job({
        pendingOrderExternalId: "order-1",
        pendingFirstSeenAt: FIRST_SEEN_AT,
        pendingCheckCount: 1,
      }),
    );

    assert.deepEqual(fixture.operations, ["local-order-check"]);
    assert.equal(fixture.pendingChecks.length, 1);
    assert.equal(fixture.pendingChecks[0]?.checkCount, 2);
    assert.equal(
      (fixture.pendingChecks[0]?.firstSeenAt as Date).toISOString(),
      FIRST_SEEN_AT,
    );
  });

  it("encerra controladamente no terceiro check sem chamada externa", async () => {
    const fixture = createFixture({ orderAvailable: false });

    await fixture.processor.process(
      job({
        pendingOrderExternalId: "order-1",
        pendingFirstSeenAt: FIRST_SEEN_AT,
        pendingCheckCount: 3,
      }),
    );

    assert.deepEqual(fixture.operations, ["local-order-check"]);
    assert.deepEqual(fixture.pendingChecks, []);
    const metadata = fixture.events[fixture.events.length - 1]?.metadata as
      | Record<string, unknown>
      | undefined;
    assert.equal(metadata?.pendingStatus, "discarded");
    assert.equal(metadata?.marketplaceRequests, 0);
  });

  it("agenda o primeiro check quando o shipment chega antes do pedido", async () => {
    const fixture = createFixture({
      evidenceError: new ShippingCostOrderPendingError("order-1"),
    });

    await fixture.processor.process(job());

    assert.deepEqual(fixture.operations, ["fetch"]);
    assert.equal(fixture.pendingChecks.length, 1);
    assert.equal(fixture.pendingChecks[0]?.checkCount, 1);
    assert.equal(fixture.pendingChecks[0]?.orderExternalId, "order-1");
  });

  it("preserva o retry nativo quando o enqueue do check falha", async () => {
    const enqueueError = new Error("redis unavailable");
    const fixture = createFixture({
      evidenceError: new ShippingCostOrderPendingError("order-1"),
      enqueueError,
    });

    await assert.rejects(fixture.processor.process(job()), enqueueError);
    assert.deepEqual(fixture.terminalErrors, [enqueueError]);
  });

  it("gera jobId estável sem expor IDs externos", () => {
    const data: ShipmentReconcileJobData = {
      marketplaceAccountId: "account-sensitive",
      marketplace: Marketplace.MERCADO_LIVRE,
      shipmentExternalId: "shipment-sensitive",
      source: "webhook",
      pendingOrderExternalId: "order-sensitive",
      pendingFirstSeenAt: FIRST_SEEN_AT,
      pendingCheckCount: 2,
    };

    const first = buildShippingCostReconcileJobId(data);
    const second = buildShippingCostReconcileJobId(data);

    assert.equal(first, second);
    assert.equal(first.startsWith("shipping-cost-pending-"), true);
    assert.equal(first.includes("account-sensitive"), false);
    assert.equal(first.includes("shipment-sensitive"), false);
    assert.equal(first.includes("order-sensitive"), false);
  });
});
