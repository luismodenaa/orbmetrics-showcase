import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  Marketplace,
  Prisma,
  ShippingCostChangeDirection,
  ShippingCostObservationEligibility,
  ShippingCostPayerClass,
  ShippingCostReviewStatus,
  ShippingCostSystemStatus,
  ShippingPackageSource,
} from "@prisma/client";
import { ShippingCostMonitoringRepository } from "@orbmetrics/core/shipping-cost-monitoring/shipping-cost-monitoring.repository";

const observedAt = new Date("2026-08-20T12:00:00.000Z");

function transactionRepository(tx: Record<string, unknown>) {
  return new ShippingCostMonitoringRepository({
    $transaction: async (operation: (client: unknown) => unknown) => operation(tx),
  } as never);
}

function observation(overrides: Record<string, unknown> = {}) {
  return {
    id: "observation-1", marketplaceAccountId: "account-1", userId: "user-1",
    marketplace: Marketplace.MERCADO_LIVRE, monitorKey: "monitor-1",
    shipmentExternalId: "shipment-1", orderExternalId: "order-1", externalItemId: "MLB1",
    variationKey: "__NO_VARIATION__", quantity: 1, shipmentStatus: "delivered",
    shipmentSubstatus: null, logisticMode: "me2", logisticType: "fulfillment",
    logisticDirection: "forward", payerClass: ShippingCostPayerClass.SELLER,
    sellerCostCents: 1500, receiverCostCents: 0, grossCostCents: 1500,
    sellerDiscountSignature: "discount", contentHash: "hash",
    eligibility: ShippingCostObservationEligibility.ELIGIBLE, ineligibilityReason: null,
    source: "SALE", providerCreatedAt: observedAt, providerLastUpdatedAt: observedAt,
    saleAt: observedAt, packageSnapshotId: "package-current", processedAt: null,
    createdAt: observedAt, updatedAt: observedAt, ...overrides,
  } as any;
}

describe("ShippingCostMonitoringRepository | snapshots e observações", () => {
  it("deduplica IDs e monta contexto de planejamento", async () => {
    const repository = new ShippingCostMonitoringRepository({
      order: { findMany: async () => [{ externalId: "order-1", status: "paid", dateCreated: observedAt, dateClosed: null }] },
      shippingCostMonitorState: { findMany: async () => [{ externalItemId: "MLB1" }] },
      shippingCostObservation: {
        groupBy: async () => [{ externalItemId: "MLB1", variationKey: "v1", quantity: 1, _count: { _all: 2 }, _max: { updatedAt: observedAt } }],
        findMany: async () => [{ shipmentExternalId: "shipment-1" }],
      },
      listingPackageSnapshot: { findMany: async () => [{ externalItemId: "MLB1", variationKey: "v1", validFrom: observedAt }] },
    } as never);
    assert.deepEqual(await repository.findOrderContexts("account-1", []), new Map());
    const contexts = await repository.findOrderContexts("account-1", ["order-1", "", "order-1"]);
    assert.equal(contexts.get("order-1")?.status, "paid");
    await repository.findLocalOrdersByShipmentId("account-1", "shipment-1");
    assert.deepEqual(await repository.findPlanningContext("account-1", [], []), {
      states: [], observationSummaries: [], observedShipmentIds: new Set(), packages: [],
    });
    const plan = await repository.findPlanningContext("account-1", ["MLB1", "MLB1"], ["shipment-1"]);
    assert.equal(plan.states.length, 1);
    assert.equal(plan.observationSummaries[0]?.sampleCount, 2);
    assert.equal(plan.observedShipmentIds.has("shipment-1"), true);
  });

  it("reutiliza package idêntico e mantém o maior lastObservedAt", async () => {
    let updated: any;
    const preceding = { id: "package-1", contentHash: "same", lastObservedAt: new Date("2026-08-21T00:00:00.000Z"), shipmentExternalId: "old" };
    const tx = {
      $queryRaw: async () => [],
      listingPackageSnapshot: {
        findFirst: async () => preceding,
        update: async (args: any) => { updated = args; return { id: "package-1" }; },
      },
    };
    const repository = transactionRepository(tx);
    const result = await repository.upsertPackageSnapshot({
      marketplaceAccountId: "account-1", userId: "user-1", marketplace: Marketplace.MERCADO_LIVRE,
      externalItemId: "MLB1", variationKey: "v1", source: ShippingPackageSource.LISTING_REGISTERED,
      observedAt, contentHash: "same", captureReason: "sync", shipmentExternalId: null,
      dimensions: { heightMm: 10, widthMm: 20, lengthMm: 30, weightGrams: 400 },
    } as never);
    assert.equal(result.id, "package-1");
    assert.equal(updated.data.lastObservedAt, preceding.lastObservedAt);
    assert.equal(updated.data.shipmentExternalId, "old");
  });

  it("fecha package anterior e cria vigência com volume e próxima borda", async () => {
    const writes: any[] = [];
    let lookup = 0;
    const tx = {
      $queryRaw: async () => [],
      listingPackageSnapshot: {
        findFirst: async () => ++lookup === 1
          ? { id: "previous", contentHash: "old", validTo: null }
          : { validFrom: new Date("2026-08-22T00:00:00.000Z") },
        update: async (args: any) => writes.push(args),
        create: async (args: any) => { writes.push(args); return { id: "new" }; },
      },
    };
    const repository = transactionRepository(tx);
    const result = await repository.upsertPackageSnapshot({
      marketplaceAccountId: "account-1", userId: "user-1", marketplace: Marketplace.MERCADO_LIVRE,
      externalItemId: "MLB1", variationKey: "v1", source: ShippingPackageSource.LISTING_REGISTERED,
      observedAt, contentHash: "new", captureReason: "webhook", shipmentExternalId: "shipment-1",
      dimensions: { heightMm: 10, widthMm: 20, lengthMm: 30, weightGrams: 400 },
    } as never);
    assert.equal(result.id, "new");
    assert.equal(writes[0].data.validTo, observedAt);
    assert.equal(writes[1].data.volumeCubicMm, 6000n);
    assert.equal(writes[1].data.validTo.toISOString(), "2026-08-22T00:00:00.000Z");
  });

  it("cria primeiro package sem dimensões completas nem próxima vigência", async () => {
    let lookup = 0;
    let created: any;
    const repository = transactionRepository({
      $queryRaw: async () => [],
      listingPackageSnapshot: {
        findFirst: async () => { lookup += 1; return null; },
        create: async (args: any) => { created = args; return { id: "new" }; },
      },
    });
    const result = await repository.upsertPackageSnapshot({
      marketplaceAccountId: "account-1", userId: "user-1", marketplace: Marketplace.MERCADO_LIVRE,
      externalItemId: "MLB1", variationKey: "v1", source: ShippingPackageSource.LISTING_REGISTERED,
      observedAt, contentHash: "new", captureReason: "sync", shipmentExternalId: null,
      dimensions: { heightMm: 10, widthMm: null, lengthMm: 30, weightGrams: null },
    } as never);
    assert.equal(result.id, "new");
    assert.equal(lookup, 2);
    assert.equal(created.data.volumeCubicMm, null);
    assert.equal(created.data.validTo, null);
  });

  it("deduplica, atualiza ou cria observação conforme o hash", async () => {
    const input = observation();
    const execute = async (existing: any) => {
      const tx = {
        $queryRaw: async () => [],
        shippingCostObservation: {
          findUnique: async () => existing,
          update: async () => ({ id: existing.id }),
          create: async () => ({ id: "created" }),
        },
      };
      return transactionRepository(tx).upsertObservation(input);
    };
    assert.deepEqual(await execute({ id: "same", contentHash: "hash", processedAt: null }), { id: "same", shouldProcess: true });
    assert.deepEqual(await execute({ id: "done", contentHash: "hash", processedAt: observedAt }), { id: "done", shouldProcess: false });
    assert.deepEqual(await execute({ id: "changed", contentHash: "old", processedAt: observedAt }), { id: "changed", shouldProcess: true });
    assert.deepEqual(await execute(null), { id: "created", shouldProcess: true });
  });
});

describe("ShippingCostMonitoringRepository | processamento e consultas", () => {
  it("trata observação ausente, já processada ou inelegível sem efeitos", async () => {
    const absent = transactionRepository({
      shippingCostObservation: { findUnique: async () => null },
    });
    assert.deepEqual(await absent.processObservationAtomically("missing", () => { throw new Error("must not evaluate"); }), {
      outcome: "duplicate", eventChanged: false, eventId: null,
    });

    let reads = 0;
    const processed = transactionRepository({
      $queryRaw: async () => [],
      shippingCostObservation: { findUnique: async () => ++reads === 1 ? { monitorKey: "m" } : observation({ processedAt: observedAt }) },
    });
    assert.equal((await processed.processObservationAtomically("done", () => null as never)).outcome, "duplicate");

    const updates: any[] = [];
    reads = 0;
    const stale = transactionRepository({
      $queryRaw: async () => [],
      shippingCostObservation: {
        findUnique: async () => ++reads === 1 ? { monitorKey: "m" } : observation({ eligibility: ShippingCostObservationEligibility.INELIGIBLE }),
        update: async (args: any) => updates.push(args),
      },
    });
    assert.equal((await stale.processObservationAtomically("stale", () => null as never)).outcome, "stale");
    assert.equal(updates.length, 1);
  });

  it("persiste estado, evento, confirmação e evidências atomicamente", async () => {
    let observationRead = 0;
    const evidence: any[] = [];
    const eventUpdates: any[] = [];
    const current = observation();
    const tx = {
      $queryRaw: async () => [],
      shippingCostObservation: {
        findUnique: async () => ++observationRead === 1 ? { monitorKey: "monitor-1" } : current,
        findMany: async () => [{ id: "previous-observation", shipmentExternalId: "shipment-0", sellerCostCents: 1000, sellerDiscountSignature: "old", saleAt: new Date("2026-08-10T00:00:00.000Z"), packageSnapshotId: "package-old" }],
        update: async () => undefined,
      },
      shippingCostMonitorState: {
        findUnique: async () => ({ monitorKey: "monitor-1", baselineCents: 1000 }),
        upsert: async () => ({ id: "state-1" }),
      },
      item: { findUnique: async () => ({ title: "Produto", sku: "ITEM-SKU", thumbnail: "thumb", permalink: "link", variations: [] }) },
      listingPackageSnapshot: { findUnique: async ({ where }: any) => ({ id: where.id, source: ShippingPackageSource.LISTING_REGISTERED, heightMm: 10, widthMm: 20, lengthMm: 30, weightGrams: 400, validFrom: observedAt, lastObservedAt: observedAt }) },
      user: { findUnique: async () => ({ timezone: "America/Sao_Paulo" }) },
      itemPerformanceSnapshot: { findMany: async () => [{ date: new Date("2026-08-19T00:00:00.000Z"), soldQty: 4 }] },
      shippingCostChangeEvent: {
        updateMany: async () => ({ count: 1 }),
        upsert: async () => ({ id: "event-1" }),
        findUnique: async () => ({ id: "event-1", currentPackageSnapshotId: null }),
        update: async (args: any) => { eventUpdates.push(args); return { id: "event-1" }; },
      },
      shippingCostChangeEvidence: { upsert: async (args: any) => evidence.push(args) },
    };
    const result = await transactionRepository(tx).processObservationAtomically("observation-1", (context) => {
      assert.equal(context.item.title, "Produto");
      assert.equal(context.estimatedMonthlyUnits, 4);
      assert.equal(context.recentEligibleCosts.length, 1);
      assert.equal(context.previousPackage?.id, "package-old");
      return {
        outcome: "confirmed",
        state: { baselineCents: 1500, candidateCount: 0, candidateCents: null, candidateFirstSeenAt: null, activeChangeFingerprint: "fingerprint", ruleVersion: "v1" },
        dismissFingerprint: "dismiss-me",
        createEvent: { fingerprint: "fingerprint", direction: ShippingCostChangeDirection.INCREASE, previousCostCents: 1000, currentCostCents: 1500, differenceCents: 500, causeHint: "PACKAGE_CHANGED" },
        confirmFingerprint: "fingerprint",
      } as never;
    });
    assert.deepEqual(result, { outcome: "confirmed", eventChanged: true, eventId: "event-1" });
    assert.equal(evidence.length, 2);
    assert.equal(eventUpdates[0].data.systemStatus, ShippingCostSystemStatus.CONFIRMED);
  });

  it("processa decisão sem mutação usando defaults e contexto vazio", async () => {
    let reads = 0;
    let processed = false;
    const current = observation({
      variationKey: "variation-1", quantity: 2, logisticMode: null, logisticType: null,
      packageSnapshotId: null, source: "SEED",
    });
    const repository = transactionRepository({
      $queryRaw: async () => [],
      shippingCostObservation: {
        findUnique: async () => ++reads === 1 ? { monitorKey: "monitor-1" } : current,
        findMany: async () => [{ id: "old", shipmentExternalId: "s", sellerCostCents: null, sellerDiscountSignature: null, saleAt: observedAt, packageSnapshotId: null }],
        update: async () => { processed = true; },
      },
      shippingCostMonitorState: { findUnique: async () => null },
      item: { findUnique: async () => null },
      user: { findUnique: async () => null },
      itemPerformanceSnapshot: { findMany: async () => { throw new Error("não deveria consultar"); } },
    });
    const result = await repository.processObservationAtomically("observation-1", (context) => {
      assert.deepEqual(context.recentEligibleCosts, []);
      assert.deepEqual(context.item, { title: "MLB1", sku: null, thumbnail: null, permalink: null });
      assert.equal(context.estimatedMonthlyUnits, null);
      assert.equal(context.estimateWindowFrom, null);
      assert.equal(context.estimateWindowTo, null);
      assert.equal(context.previousPackage, null);
      assert.equal(context.currentPackage, null);
      return { outcome: "stable" } as never;
    });
    assert.deepEqual(result, { outcome: "stable", eventChanged: false, eventId: null });
    assert.equal(processed, true);
  });

  it("falha ao confirmar fingerprint sem evento suspeito", async () => {
    let reads = 0;
    const current = observation({ packageSnapshotId: null, quantity: 2 });
    const repository = transactionRepository({
      $queryRaw: async () => [],
      shippingCostObservation: {
        findUnique: async () => ++reads === 1 ? { monitorKey: "monitor-1" } : current,
        findMany: async () => [], update: async () => undefined,
      },
      shippingCostMonitorState: { findUnique: async () => null, upsert: async () => ({ id: "state" }) },
      item: { findUnique: async () => null }, user: { findUnique: async () => null },
      shippingCostChangeEvent: { findUnique: async () => null },
    });
    await assert.rejects(repository.processObservationAtomically("observation-1", () => ({
      outcome: "confirmed", state: { ruleVersion: "v1" }, confirmFingerprint: "missing",
    } as never)), /não encontrado/);
  });

  it("lista, resume, detalha e revisa eventos no escopo", async () => {
    const rows = [
      { systemStatus: ShippingCostSystemStatus.CONFIRMED, direction: ShippingCostChangeDirection.INCREASE, _count: { _all: 2 }, _sum: { estimatedMonthlyImpactCents: 1500 } },
      { systemStatus: ShippingCostSystemStatus.CONFIRMED, direction: ShippingCostChangeDirection.DECREASE, _count: { _all: 1 }, _sum: { estimatedMonthlyImpactCents: -100 } },
      { systemStatus: ShippingCostSystemStatus.SUSPECTED, direction: ShippingCostChangeDirection.INCREASE, _count: { _all: 3 }, _sum: { estimatedMonthlyImpactCents: null } },
    ];
    let existing = true;
    const repository = new ShippingCostMonitoringRepository({
      order: { count: async () => 1 },
      shippingCostMonitorState: { groupBy: async () => [{ externalItemId: "MLB1" }] },
      shippingCostChangeEvent: {
        findMany: async () => [{ id: "event-1" }], count: async () => 1,
        groupBy: async () => rows,
        aggregate: async () => ({ _sum: { estimatedMonthlyImpactCents: 1500 } }),
        findFirst: async () => existing ? { id: "event-1" } : null,
        update: async (args: any) => args.data,
      },
    } as never);
    const filters = { accountIds: ["account-1"], dateFrom: observedAt, dateTo: observedAt, page: 2, pageSize: 10, search: " MLB1 ", systemStatus: ShippingCostSystemStatus.CONFIRMED } as any;
    assert.equal(await repository.isShipmentPendingOrderAvailable("account-1", "order-1"), true);
    assert.equal((await repository.listEvents("user-1", filters)).total, 1);
    assert.deepEqual(await repository.getMonitoringSummary("user-1", filters), {
      monitoredCount: 1, confirmedIncreases: 2, confirmedDecreases: 1, suspectedCount: 3, estimatedMonthlyImpactCents: 1500,
    });
    assert.equal((await repository.findEventDetail("user-1", "event-1"))?.id, "event-1");
    assert.equal((await repository.updateReviewStatus("user-1", "event-1", "reviewer", ShippingCostReviewStatus.VERIFIED) as any).reviewedByUserId, "reviewer");
    assert.deepEqual(await repository.getAlertSummary("user-1", filters), { count: 3, estimatedMonthlyImpactCents: 1500 });
    existing = false;
    assert.equal(await repository.updateReviewStatus("user-1", "missing", "reviewer", ShippingCostReviewStatus.PENDING), null);
  });

  it("aplica filtros opcionais, revisão pendente e somas nulas", async () => {
    let listedWhere: any;
    const repository = new ShippingCostMonitoringRepository({
      shippingCostMonitorState: { groupBy: async () => [] },
      shippingCostChangeEvent: {
        findMany: async (args: any) => { listedWhere = args.where; return []; }, count: async () => 0,
        groupBy: async () => [{ systemStatus: ShippingCostSystemStatus.CONFIRMED, direction: ShippingCostChangeDirection.INCREASE, _count: { _all: 1 }, _sum: { estimatedMonthlyImpactCents: null } }],
        aggregate: async () => ({ _sum: { estimatedMonthlyImpactCents: null } }),
        findFirst: async () => ({ id: "event" }), update: async (args: any) => args.data,
      },
    } as never);
    const filters = {
      accountIds: ["a"], dateFrom: observedAt, dateTo: observedAt, page: 1, pageSize: 10,
      direction: ShippingCostChangeDirection.INCREASE, reviewStatus: ShippingCostReviewStatus.PENDING, search: "   ",
    } as any;
    await repository.listEvents("u", filters);
    assert.equal(listedWhere.systemStatus, undefined);
    assert.equal(listedWhere.direction, ShippingCostChangeDirection.INCREASE);
    assert.equal(listedWhere.reviewStatus, ShippingCostReviewStatus.PENDING);
    assert.equal(listedWhere.OR, undefined);
    assert.equal((await repository.getMonitoringSummary("u", filters)).estimatedMonthlyImpactCents, 0);
    assert.deepEqual(await repository.updateReviewStatus("u", "event", "reviewer", ShippingCostReviewStatus.PENDING), {
      reviewStatus: ShippingCostReviewStatus.PENDING, reviewedAt: null, reviewedByUserId: null,
    });
    assert.deepEqual(await repository.getAlertSummary("u", filters), { count: 1, estimatedMonthlyImpactCents: 0 });
  });

  it("repete somente conflito serializável e propaga outras falhas", async () => {
    let attempts = 0;
    const conflict = new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "test" });
    const repository = new ShippingCostMonitoringRepository({
      $transaction: async (operation: (tx: unknown) => unknown) => {
        attempts += 1;
        if (attempts < 3) throw conflict;
        return operation({});
      },
    } as never);
    assert.equal(await (repository as any).withTransactionRetry(async () => "ok"), "ok");
    assert.equal(attempts, 3);
    assert.equal((repository as any).isTransactionWriteConflict(conflict), true);
    assert.equal((repository as any).isTransactionWriteConflict(new Error("x")), false);

    const failure = new Error("fatal");
    const fatal = new ShippingCostMonitoringRepository({ $transaction: async () => { throw failure; } } as never);
    await assert.rejects((fatal as any).withTransactionRetry(async () => "x"), (error: unknown) => error === failure);
  });

  it("retorna estruturas vazias para escopo sem contas", async () => {
    const repository = new ShippingCostMonitoringRepository({} as never);
    const filters = { accountIds: [], dateFrom: observedAt, dateTo: observedAt, page: 1, pageSize: 20 };
    assert.deepEqual(await repository.listEvents("user-1", filters), { items: [], page: 1, pageSize: 20, total: 0 });
    assert.deepEqual(await repository.getMonitoringSummary("user-1", filters), { monitoredCount: 0, confirmedIncreases: 0, confirmedDecreases: 0, suspectedCount: 0, estimatedMonthlyImpactCents: 0 });
    assert.deepEqual(await repository.getAlertSummary("user-1", filters), { count: 0, estimatedMonthlyImpactCents: 0 });
  });
});
