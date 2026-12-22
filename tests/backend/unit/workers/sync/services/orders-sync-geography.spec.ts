import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Marketplace } from "@prisma/client";
import { OrdersSyncService } from "@orbmetrics/workers/sync/services/orders-sync.service";

describe("OrdersSyncService | UF de destino", () => {
  it("persiste a UF normalizada recebida da integração", async () => {
    const persisted: Array<{ destinationStateCode?: string | null }> = [];
    const normalizedOrder = {
      externalId: "order-1",
      marketplace: Marketplace.SHOPEE,
      buyerId: null,
      buyerNickname: null,
      status: "READY_TO_SHIP",
      totalAmount: 120,
      taxesAmount: 0,
      shippingCost: 5,
      shippingId: "package-1",
      destinationStateCode: "SP" as string | null,
      currencyId: "BRL",
      orderItems: [],
      dateCreated: new Date("2026-09-16T12:00:00.000Z"),
      dateClosed: null,
      dateLastUpdated: new Date("2026-09-16T12:00:00.000Z"),
    };
    const integration = {
      capabilities: {
        promotions: false,
        shippingCostMonitoring: false,
      },
      getValidToken: async () => "token",
      getSingleOrder: async () => normalizedOrder,
    };
    const service = new OrdersSyncService(
      { resolve: () => integration } as never,
      { findById: async () => ({ id: "account-1", userId: "user-1" }) } as never,
      {
        findShippingCostStateByExternalIds: async () => new Map(),
        upsert: async (data: { destinationStateCode?: string | null }) => {
          persisted.push(data);
        },
      } as never,
      {} as never,
      {} as never,
      { enrichShippingCosts: async () => undefined } as never,
      {} as never,
      {} as never,
      {} as never,
      { enqueueRecentConfirmedSales: async () => undefined } as never,
    );

    assert.deepEqual(
      await service.syncSingleOrder(
        "account-1",
        Marketplace.SHOPEE,
        "order-1",
      ),
      { userId: "user-1" },
    );
    normalizedOrder.destinationStateCode = null;
    await service.syncSingleOrder(
      "account-1",
      Marketplace.SHOPEE,
      "order-2",
    );

    assert.equal(persisted[0]?.destinationStateCode, "SP");
    assert.equal(persisted[1]?.destinationStateCode, null);
  });

  it("persiste UF presente e ausente no fluxo em lote", async () => {
    const destinations: Array<string | null | undefined> = [];
    const buildOrder = (externalId: string, destinationStateCode?: string) => ({
      externalId,
      marketplace: Marketplace.SHOPEE,
      status: "READY_TO_SHIP",
      totalAmount: 100,
      shippingCost: 0,
      shippingId: `package-${externalId}`,
      destinationStateCode,
      currencyId: "BRL",
      orderItems: [],
      dateCreated: new Date("2026-09-16T12:00:00.000Z"),
      dateClosed: null,
      dateLastUpdated: new Date("2026-09-16T12:00:00.000Z"),
    });
    const service = new OrdersSyncService(
      {
        resolve: () => ({
          capabilities: {
            promotions: false,
            shippingCostMonitoring: false,
          },
          getOrdersDetailed: async () => ({
            rows: [buildOrder("one", "RJ"), buildOrder("two")],
            failures: [],
          }),
        }),
      } as never,
      {} as never,
      {
        findStatusByExternalIds: async () => new Map(),
        findShippingCostStateByExternalIds: async () => new Map(),
        upsert: async (data: { destinationStateCode?: string | null }) => {
          destinations.push(data.destinationStateCode);
        },
      } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    const result = await service.syncHistoricalOrdersWindow({
      marketplaceAccountId: "account-1",
      marketplace: Marketplace.SHOPEE,
      sellerId: "seller-1",
      userId: "user-1",
      token: "token",
      dateFrom: new Date("2026-09-01T00:00:00.000Z"),
      dateTo: new Date("2026-09-16T23:59:59.999Z"),
    });

    assert.equal(result.processed, 2);
    assert.deepEqual(destinations, ["RJ", null]);
  });
});
