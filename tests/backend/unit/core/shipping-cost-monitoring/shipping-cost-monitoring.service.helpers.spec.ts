import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ShippingCostObservationEligibility, ShippingCostPayerClass, ShippingCostReviewStatus } from "@prisma/client";
import { ShippingCostMonitoringService } from "@orbmetrics/core/shipping-cost-monitoring/shipping-cost-monitoring.service";

function createService(repository: any = {}, cache: any = {}) {
  return new ShippingCostMonitoringService(repository, {} as never, cache) as any;
}

describe("ShippingCostMonitoringService | helpers", () => {
  it("resolve payer somente com evidência autoritativa e sem participação do comprador", () => {
    const service = createService();
    assert.deepEqual([
      service.resolvePayerClass(false, 10, 0), service.resolvePayerClass(true, null, 0),
      service.resolvePayerClass(true, 10, null), service.resolvePayerClass(true, 10, 1), service.resolvePayerClass(true, 10, 0),
    ], [ShippingCostPayerClass.UNKNOWN, ShippingCostPayerClass.UNKNOWN, ShippingCostPayerClass.UNKNOWN, ShippingCostPayerClass.BUYER, ShippingCostPayerClass.SELLER]);
  });

  it("classifica cada motivo de inelegibilidade e caminho elegível", () => {
    const service = createService();
    const base = { isSingleItemShipment: true, sellerCostAuthoritative: true, sellerCostCents: 100, payerClass: ShippingCostPayerClass.SELLER, order: { status: "paid" }, shipmentStatus: "delivered", logisticMode: "me2", logisticType: "fulfillment" };
    const cases = [
      [{ ...base, isSingleItemShipment: false }, "multi_item_shipment"],
      [{ ...base, sellerCostAuthoritative: false }, "seller_cost_unavailable"],
      [{ ...base, sellerCostCents: null }, "seller_cost_unavailable"],
      [{ ...base, payerClass: ShippingCostPayerClass.BUYER }, "buyer_or_unknown_payer"],
      [{ ...base, order: { status: "cancelled" } }, "order_not_revenue_eligible"],
      [{ ...base, shipmentStatus: "CANCELLED" }, "shipment_cancelled"],
      [{ ...base, logisticMode: null }, "logistics_unavailable"],
      [{ ...base, logisticType: null }, "logistics_unavailable"],
      [base, null],
    ] as const;
    for (const [input, reason] of cases) {
      const result = service.resolveEligibility(input);
      assert.equal(result.reason, reason);
      assert.equal(result.value, reason ? ShippingCostObservationEligibility.INELIGIBLE : ShippingCostObservationEligibility.ELIGIBLE);
    }
  });

  it("normaliza itens ou rejeita coleção inteira inválida", () => {
    const service = createService();
    for (const invalid of [null, {}, [null], [[]], [{ itemId: "", quantity: 1 }], [{ itemId: "MLB", quantity: 0 }], [{ itemId: "MLB", quantity: "bad" }]]) assert.deepEqual(service.normalizeOrderItems(invalid), []);
    assert.deepEqual(service.normalizeOrderItems([{ itemId: "MLB", quantity: 2.9, unitPrice: "10" }, { itemId: "MLB2", quantity: 1, unitPrice: "bad", title: "Title" }]), [
      { itemId: "MLB", quantity: 2, unitPrice: 10, title: "MLB" }, { itemId: "MLB2", quantity: 1, unitPrice: 0, title: "Title" },
    ]);
  });

  it("gera hashes canônicos, chaves e datas", () => {
    const service = createService();
    assert.equal(service.hashDimensions({ heightMm: null, widthMm: 2, lengthMm: 3, weightGrams: 4 }).length, 64);
    assert.equal(service.hashDiscounts([]), null);
    const a = service.hashDiscounts([{ type: "b", rate: 2, promotedAmountCents: 3 }, { type: "a", rate: 1, promotedAmountCents: 2 }]);
    const b = service.hashDiscounts([{ type: "a", rate: 1, promotedAmountCents: 2 }, { type: "b", rate: 2, promotedAmountCents: 3 }]);
    assert.equal(a, b);
    assert.equal(service.buildPlanningLookupKey("MLB", "v", 2), "MLB\u001fv\u001f2");
    assert.equal(service.buildPackageLookupKey("MLB", "v"), "MLB\u001fv");
    const early = new Date("2026-01-01"), late = new Date("2026-02-01");
    assert.equal(service.latestDate([null, late, early]), late);
    assert.equal(service.latestDate([null]), null);
  });

  it("constrói probe e ordena razões/limites por source", () => {
    const service = createService();
    assert.deepEqual(service.toPlannedProbe({ shipmentExternalId: "s", providerRevision: "r", profileHint: "p" }, "cold_sample", 2), { shipmentExternalId: "s", providerRevision: "r", profileHint: "p", sampleOrdinal: 2, reason: "cold_sample" });
    assert.deepEqual(["suspected_confirmation", "package_changed", "cold_sample", "cold_retry", "ttl_expired"].map((reason) => service.probeReasonPriority(reason)), [0, 1, 2, 3, 4]);
    for (const source of ["audit", "seed", "orders_reconcile", "webhook"]) assert.equal(service.resolvePassLimit(source) > 0, true);
  });

  it("delega disponibilidade/review e invalida caches somente após alteração", async () => {
    let event: any = null; const calls: string[] = [];
    const repository = { isShipmentPendingOrderAvailable: async () => true, updateReviewStatus: async () => event };
    const service = createService(repository, { delPattern: async (pattern: string) => calls.push(pattern) });
    assert.equal(await service.isShipmentPendingOrderAvailable("a", "o"), true);
    assert.equal(await service.updateReviewStatus("u", "e", "reviewer", ShippingCostReviewStatus.VERIFIED), null); assert.equal(calls.length, 0);
    event = { id: "e" }; assert.equal((await service.updateReviewStatus("u", "e", "reviewer", ShippingCostReviewStatus.VERIFIED)).id, "e"); assert.equal(calls.length, 2);
  });
});
