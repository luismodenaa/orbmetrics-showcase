import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ShippingCostEnrichmentService } from "@orbmetrics/workers/sync/services/shipping-cost-enrichment.service";

describe("ShippingCostEnrichmentService | UF de destino", () => {
  it("persiste a UF pelo shipment antes de alocar o custo", async () => {
    const calls: string[] = [];
    const service = new ShippingCostEnrichmentService(
      {
        resolve: () => ({
          apiService: {
            getShipmentCostBatch: async () =>
              new Map([
                ["shipment-1", { cost: 12, destinationStateCode: "SP" }],
              ]),
          },
        }),
      } as never,
      {
        findEnrichedShippingIds: async () => new Set(),
        updateDestinationStates: async (_accountId: string, updates: unknown[]) => {
          calls.push(`state:${JSON.stringify(updates)}`);
        },
        findOrdersByShippingIds: async () => [
          {
            externalId: "order-1",
            shippingId: "shipment-1",
            totalAmount: 100,
            orderItems: [],
          },
          {
            externalId: "order-2",
            shippingId: "shipment-2",
            totalAmount: 80,
            orderItems: [],
          },
        ],
        updateShippingCostAllocations: async () => calls.push("cost"),
      } as never,
    );

    const result = await service.enrichShippingCosts(
      "MERCADO_LIVRE" as never,
      "account-1",
      "token",
      [
        {
          externalId: "order-1",
          marketplace: "MERCADO_LIVRE",
          shippingId: "shipment-1",
        },
        {
          externalId: "order-2",
          marketplace: "MERCADO_LIVRE",
          shippingId: "shipment-2",
        },
      ],
    );

    assert.deepEqual(calls, [
      'state:[{"shippingId":"shipment-1","destinationStateCode":"SP"}]',
      "cost",
      "cost",
    ]);
    assert.equal(result.updatedOrders, 2);
  });
});
