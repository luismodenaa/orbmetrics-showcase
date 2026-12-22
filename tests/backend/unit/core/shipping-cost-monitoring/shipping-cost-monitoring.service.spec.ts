import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ShippingCostMonitoringService } from "@orbmetrics/core/shipping-cost-monitoring/shipping-cost-monitoring.service";
import { ShippingCostOrderPendingError } from "@orbmetrics/core/shipping-cost-monitoring/shipping-cost-monitoring.types";

function createService(options: {
  repository?: Record<string, (...args: any[]) => unknown>;
  detector?: Record<string, (...args: any[]) => unknown>;
} = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const repository = new Proxy(options.repository ?? {}, {
    get: (target, method: string) => {
      if (method in target) {
        return (...args: unknown[]) => {
          calls.push({ method, args });
          return target[method](...args);
        };
      }
      return async (...args: unknown[]) => {
        calls.push({ method, args });
        if (method === "findPlanningContext") {
          return { states: [], observationSummaries: [], packages: [], observedShipmentIds: new Set() };
        }
        if (method === "findLocalOrdersByShipmentId") return [];
        if (method === "findOrderContexts") return new Map();
        if (method === "upsertPackageSnapshot") return { id: "package-1" };
        if (method === "upsertObservation") return { id: "observation-1", shouldProcess: true };
        if (method === "processObservationAtomically") return { outcome: "stable", eventChanged: false, eventId: null };
        if (method === "isShipmentPendingOrderAvailable") return true;
        return null;
      };
    },
  });
  const detector = { evaluate: async () => ({ outcome: "stable" }), ...options.detector };
  const cacheCalls: string[] = [];
  const cache = { delPattern: async (pattern: string) => cacheCalls.push(pattern) };
  return {
    calls,
    cacheCalls,
    repository,
    service: new ShippingCostMonitoringService(repository as never, detector as never, cache as never),
  };
}

const now = new Date("2026-08-21T12:00:00Z");
const item = (itemId = "MLB1") => ({
  itemId,
  title: "Produto",
  quantity: 1,
  unitPrice: 100,
  variationId: null,
});
const candidate = (shipmentExternalId: string, itemId = "MLB1") => ({
  shipmentExternalId,
  orderExternalId: `order-${shipmentExternalId}`,
  status: "paid",
  orderItems: [item(itemId)],
  dateCreated: new Date("2026-08-20T10:00:00Z"),
  dateClosed: new Date("2026-08-20T11:00:00Z"),
  dateLastUpdated: new Date("2026-08-20T12:00:00Z"),
});

describe("ShippingCostMonitoringService", () => {
  it("delega a verificação de pedido pendente com a identidade da conta", async () => {
    const { service } = createService({
      repository: { isShipmentPendingOrderAvailable: async (accountId: string, orderId: string) => accountId === "account-1" && orderId === "order-1" },
    });
    assert.equal(await service.isShipmentPendingOrderAvailable("account-1", "order-1"), true);
  });

  it("descarta candidatos ambíguos, inválidos e sem status de receita", async () => {
    const { service } = createService();
    const result = await service.planShipmentReconciles({
      marketplaceAccountId: "account-1",
      source: "seed",
      now,
      candidates: [
        candidate("duplicate"),
        candidate("duplicate"),
        { ...candidate("cancelled"), status: "cancelled" },
        { ...candidate("multi"), orderItems: [item(), item("MLB2")] },
        { ...candidate("malformed"), orderItems: [{ quantity: 0 }] as never },
      ],
    });
    assert.deepEqual(result.probes, []);
    assert.equal(result.stats.skipped.invalidContext, 4);
    assert.equal(result.stats.skipped.ineligibleOrder, 1);
  });

  it("prioriza confirmação suspeita e amostra fria sem repetir shipment observado", async () => {
    const { service } = createService({
      repository: {
        findPlanningContext: async () => ({
          states: [
            { externalItemId: "MLB1", variationKey: "__NO_VARIATION__", quantity: 1, baselineCents: null, candidateCount: 1, activeChangeFingerprint: "change", updatedAt: new Date("2026-08-01T00:00:00Z") },
          ],
          observationSummaries: [
            { externalItemId: "MLB2", variationKey: "__NO_VARIATION__", quantity: 1, sampleCount: 1, lastObservedAt: new Date("2026-08-01T00:00:00Z") },
          ],
          packages: [],
          observedShipmentIds: new Set(["observed"]),
        }),
      },
    });
    const result = await service.planShipmentReconciles({
      marketplaceAccountId: "account-1",
      source: "seed",
      now,
      candidates: [candidate("suspected", "MLB1"), candidate("cold", "MLB2"), candidate("observed", "MLB3")],
    });
    assert.deepEqual(result.probes.map((probe) => probe.reason), ["suspected_confirmation", "cold_sample"]);
    assert.equal(result.probes[1]!.sampleOrdinal, 2);
    assert.equal(result.stats.skipped.alreadyObserved, 1);
  });

  it("agenda mudança de pacote e TTL, mas respeita baseline pronta no seed", async () => {
    const state = (externalItemId: string, updatedAt: Date) => ({
      externalItemId,
      variationKey: "__NO_VARIATION__",
      quantity: 1,
      baselineCents: 1000,
      candidateCount: 0,
      activeChangeFingerprint: null,
      updatedAt,
    });
    const planning = {
      states: [state("MLB1", new Date("2026-08-20T00:00:00Z")), state("MLB2", new Date("2026-01-01T00:00:00Z")), state("MLB3", new Date("2026-08-21T11:59:00Z"))],
      observationSummaries: [],
      packages: [{ externalItemId: "MLB1", variationKey: "__NO_VARIATION__", validFrom: new Date("2026-08-21T00:00:00Z") }],
      observedShipmentIds: new Set(),
    };
    const recent = createService({ repository: { findPlanningContext: async () => planning } });
    const result = await recent.service.planShipmentReconciles({
      marketplaceAccountId: "account-1",
      source: "orders_reconcile",
      now,
      candidates: [candidate("package", "MLB1"), candidate("ttl", "MLB2"), candidate("stable", "MLB3")],
    });
    assert.deepEqual(result.probes.map((probe) => probe.reason), ["package_changed", "ttl_expired"]);
    assert.equal(result.stats.skipped.stableWithinTtl, 1);

    const seed = createService({ repository: { findPlanningContext: async () => planning } });
    const seedResult = await seed.service.planShipmentReconciles({
      marketplaceAccountId: "account-1",
      source: "seed",
      now,
      candidates: [candidate("seed", "MLB1")],
    });
    assert.equal(seedResult.stats.skipped.seedBaselineReady, 1);
  });

  it("prepara probe local e explica cada bloqueio observável", async () => {
    const noOrder = createService();
    assert.deepEqual(await noOrder.service.prepareShipmentProbe({
      marketplaceAccountId: "account-1", shipmentExternalId: "shipment-1", source: "webhook", allowLocalItems: true,
    }), { shouldProbe: true, skipReason: null, knownContext: null, profileHint: null });

    const invalid = createService({
      repository: { findLocalOrdersByShipmentId: async () => [{ ...candidate("shipment-1"), externalId: "order-1", status: "cancelled" }] },
    });
    assert.equal((await invalid.service.prepareShipmentProbe({ marketplaceAccountId: "account-1", shipmentExternalId: "shipment-1", source: "webhook", allowLocalItems: true })).skipReason, "local_order_not_revenue_eligible");

    const observed = createService({
      repository: {
        findLocalOrdersByShipmentId: async () => [{ ...candidate("shipment-1"), externalId: "order-1" }],
        findPlanningContext: async () => ({ states: [], observationSummaries: [], packages: [], observedShipmentIds: new Set(["shipment-1"]) }),
      },
    });
    const result = await observed.service.prepareShipmentProbe({ marketplaceAccountId: "account-1", shipmentExternalId: "shipment-1", source: "webhook", allowLocalItems: true });
    assert.equal(result.skipReason, "shipment_already_observed");
    assert.equal(result.knownContext?.items[0]!.externalItemId, "MLB1");
    assert.equal(typeof result.profileHint, "string");
  });

  it("ignora observação duplicada e processa evidência nova com pacote", async () => {
    let saved = 0;
    const order = { status: "paid", dateCreated: new Date("2026-08-20T10:00:00Z"), dateClosed: new Date("2026-08-20T11:00:00Z") };
    const { service, calls, cacheCalls } = createService({
      repository: {
        findOrderContexts: async () => new Map([["order-1", order], ["order-2", order]]),
        upsertPackageSnapshot: async () => ({ id: "package-1" }),
        upsertObservation: async () => ({ id: `observation-${++saved}`, shouldProcess: saved > 1 }),
        processObservationAtomically: async (_id: string, evaluator: (context: unknown) => unknown) => {
          await evaluator({ baseline: null });
          return { outcome: "changed", eventChanged: true, eventId: "event-1" };
        },
      },
      detector: { evaluate: async () => ({ outcome: "changed" }) },
    });
    const result = await service.recordShipmentEvidence({
      marketplaceAccountId: "account-1",
      userId: "user-1",
      marketplace: "MERCADO_LIVRE" as never,
      source: "WEBHOOK" as never,
      evidence: {
        shipmentExternalId: "shipment-1",
        status: "delivered",
        substatus: null,
        providerCreatedAt: new Date("2026-08-20T10:00:00Z"),
        providerLastUpdatedAt: new Date("2026-08-20T12:00:00Z"),
        logisticMode: "me2",
        logisticType: "cross_docking",
        logisticDirection: "forward",
        dimensions: { heightMm: 100, widthMm: 200, lengthMm: 300, weightGrams: 500 },
        items: [
          { externalItemId: "MLB1", variationId: null, quantity: 1, orderExternalId: "order-1", dimensions: null },
          { externalItemId: "MLB2", variationId: "v2", quantity: 1, orderExternalId: "order-2", dimensions: null },
        ],
        grossCostCents: 2000,
        receiverCostCents: 0,
        sellerCostCents: 2000,
        sellerCostAuthoritative: true,
        sellerDiscounts: [{ type: "loyalty", rate: 0.1, promotedAmountCents: 200 }],
      },
    });
    assert.deepEqual(result.map((entry) => entry.outcome), ["duplicate", "changed"]);
    assert.equal(calls.filter((call) => call.method === "upsertPackageSnapshot").length, 2);
    assert.deepEqual(cacheCalls, ["dashboard:user-1:*", "shipping-cost-monitoring:user-1:*"]);
  });

  it("falha cedo quando o pedido da evidência ainda não foi persistido", async () => {
    const { service } = createService();
    await assert.rejects(service.recordShipmentEvidence({
      marketplaceAccountId: "account-1",
      userId: "user-1",
      marketplace: "MERCADO_LIVRE" as never,
      source: "WEBHOOK" as never,
      evidence: {
        shipmentExternalId: "shipment-1", status: null, substatus: null,
        providerCreatedAt: null, providerLastUpdatedAt: null, logisticMode: null, logisticType: null, logisticDirection: null,
        dimensions: null,
        items: [{ externalItemId: "MLB1", variationId: null, quantity: 1, orderExternalId: "missing", dimensions: null }],
        grossCostCents: null, receiverCostCents: null, sellerCostCents: null, sellerCostAuthoritative: false, sellerDiscounts: [],
      },
    }), (error) => error instanceof ShippingCostOrderPendingError);
  });

  it("persiste pacotes de listing e invalida cache somente quando há review", async () => {
    const { service, calls, cacheCalls } = createService({
      repository: { updateReviewStatus: async () => ({ id: "event-1" }) },
    });
    await service.recordListingPackages(
      { id: "account-1", userId: "user-1", marketplace: "MERCADO_LIVRE" as never },
      [
        { externalId: "MLB1", marketplace: "MERCADO_LIVRE", title: "A", price: 10, currencyId: "BRL", status: "active", availableQty: 1, soldQty: 0, visits: 0, variations: [], listingPackage: { heightMm: 10, widthMm: 20, lengthMm: 30, weightGrams: 40 } },
        { externalId: "MLB2", marketplace: "MERCADO_LIVRE", title: "B", price: 10, currencyId: "BRL", status: "active", availableQty: 1, soldQty: 0, visits: 0, variations: [], listingPackage: null },
      ] as never,
      now,
      "items_sync",
    );
    assert.equal(calls.filter((call) => call.method === "upsertPackageSnapshot").length, 1);
    assert.deepEqual(await service.updateReviewStatus("user-1", "event-1", "admin-1", "CONFIRMED" as never), { id: "event-1" });
    assert.deepEqual(cacheCalls, ["dashboard:user-1:*", "shipping-cost-monitoring:user-1:*"]);
  });

  it("agenda retry frio e bloqueia nova amostra no seed", async () => {
    const planning = {
      states: [],
      observationSummaries: [{
        externalItemId: "MLB1",
        variationKey: "__NO_VARIATION__",
        quantity: 1,
        sampleCount: 999,
        lastObservedAt: null,
      }],
      packages: [],
      observedShipmentIds: new Set(),
    };
    const retry = createService({ repository: { findPlanningContext: async () => planning } });
    const retryResult = await retry.service.planShipmentReconciles({
      marketplaceAccountId: "account-1",
      source: "orders_reconcile",
      now,
      candidates: [candidate("cold-retry")],
    });
    assert.equal(retryResult.probes[0]?.reason, "cold_retry");

    const seed = createService({ repository: { findPlanningContext: async () => planning } });
    const seedResult = await seed.service.planShipmentReconciles({
      marketplaceAccountId: "account-1",
      source: "seed",
      now,
      candidates: [candidate("cold-seed")],
    });
    assert.equal(seedResult.probes.length, 0);
    assert.equal(seedResult.stats.skipped.coldSampleLimit, 1);
  });

  it("prepara probe cobrindo múltiplos pedidos, itens, supersessão e força", async () => {
    const localOrder = {
      ...candidate("shipment-1"),
      externalId: "order-1",
      orderItems: [{ ...item(), variationId: 7 }],
    };
    const multiple = createService({
      repository: { findLocalOrdersByShipmentId: async () => [localOrder, localOrder] },
    });
    assert.equal((await multiple.service.prepareShipmentProbe({
      marketplaceAccountId: "account-1", shipmentExternalId: "shipment-1", source: "webhook", allowLocalItems: false,
    })).skipReason, "local_multi_order_shipment");

    const multiItem = createService({
      repository: { findLocalOrdersByShipmentId: async () => [{ ...localOrder, orderItems: [item(), item("MLB2")] }] },
    });
    assert.equal((await multiItem.service.prepareShipmentProbe({
      marketplaceAccountId: "account-1", shipmentExternalId: "shipment-1", source: "webhook", allowLocalItems: false,
    })).skipReason, "local_multi_item_shipment");

    const superseded = createService({
      repository: {
        findLocalOrdersByShipmentId: async () => [localOrder],
        findPlanningContext: async () => ({
          states: [{
            externalItemId: "MLB1", variationKey: "7", quantity: 1,
            baselineCents: 100, candidateCount: 0, activeChangeFingerprint: null,
            updatedAt: new Date("2026-08-21T11:00:00Z"),
          }],
          observationSummaries: [], packages: [], observedShipmentIds: new Set(),
        }),
      },
    });
    const supersededResult = await superseded.service.prepareShipmentProbe({
      marketplaceAccountId: "account-1", shipmentExternalId: "shipment-1", source: "webhook",
      allowLocalItems: false, plannedAt: new Date("2026-08-21T10:00:00Z"),
    });
    assert.equal(supersededResult.skipReason, "profile_probe_superseded");
    assert.equal(supersededResult.knownContext, null);

    const forced = await superseded.service.prepareShipmentProbe({
      marketplaceAccountId: "account-1", shipmentExternalId: "shipment-1", source: "webhook",
      allowLocalItems: true, force: true,
    });
    assert.equal(forced.shouldProbe, true);
    assert.equal(forced.knownContext?.items[0]?.variationId, "7");
  });

  it("persiste evidência mínima com fallbacks e aceita lote vazio", async () => {
    const order = { status: "paid", dateCreated: new Date("2026-08-20T10:00:00Z"), dateClosed: null };
    const { service, calls } = createService({
      repository: {
        findOrderContexts: async () => new Map([["order-1", order]]),
        upsertObservation: async () => ({ id: "observation-1", shouldProcess: false }),
      },
    });
    const baseEvidence = {
      shipmentExternalId: "shipment-minimal", status: null, substatus: null,
      providerCreatedAt: null, providerLastUpdatedAt: null,
      logisticMode: null, logisticType: null, logisticDirection: null,
      dimensions: null, grossCostCents: null, receiverCostCents: null,
      sellerCostCents: null, sellerCostAuthoritative: false, sellerDiscounts: [],
    };
    assert.deepEqual(await service.recordShipmentEvidence({
      marketplaceAccountId: "account-1", userId: "user-1", marketplace: "MERCADO_LIVRE" as never,
      source: "WEBHOOK" as never, evidence: { ...baseEvidence, items: [] },
    }), []);
    const result = await service.recordShipmentEvidence({
      marketplaceAccountId: "account-1", userId: "user-1", marketplace: "MERCADO_LIVRE" as never,
      source: "WEBHOOK" as never,
      evidence: {
        ...baseEvidence,
        items: [{ externalItemId: "MLB1", variationId: undefined, quantity: 1, orderExternalId: "order-1", dimensions: null }],
      },
    });
    assert.equal(result[0]?.outcome, "duplicate");
    assert.equal(calls.some((call) => call.method === "upsertPackageSnapshot"), false);
    const observation = calls.find((call) => call.method === "upsertObservation")?.args[0] as any;
    assert.equal(observation.saleAt, order.dateCreated);
    assert.equal(observation.ineligibilityReason, "seller_cost_unavailable");
    assert.equal(observation.packageSnapshotId, null);
  });
});
