import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DashboardController } from "@orbmetrics/api/dashboard/dashboard.controller";
import { DashboardModule } from "@orbmetrics/api/dashboard/dashboard.module";
import { DashboardService } from "@orbmetrics/api/dashboard/dashboard.service";
import { SalesByStateQuery } from "@orbmetrics/api/dashboard/queries/sales-by-state.query";

describe("SalesByStateQuery", () => {
  it("lê somente snapshots no escopo resolvido e soma os totais", async () => {
    let receivedFilters: unknown;
    const query = new SalesByStateQuery({
      getSalesByState: async (_userId: string, filters: unknown) => {
        receivedFilters = filters;
        return [
          { stateCode: "SP", revenue: 100.1, orders: 2, totalUnits: 3 },
          { stateCode: "RJ", revenue: 50.2, orders: 1, totalUnits: 1 },
        ];
      },
      getSalesByStateCoverage: async () => [
        {
          marketplace: "MERCADO_LIVRE",
          totalOrders: 3,
          identifiedOrders: 3,
        },
        { marketplace: "SHOPEE", totalOrders: 4, identifiedOrders: 0 },
        { marketplace: "AMAZON", totalOrders: 1, identifiedOrders: 2 },
      ],
    } as never);

    const result = await query.execute("user-1", {
      period: "7d",
      timezone: "America/Sao_Paulo",
      marketplace: "MERCADO_LIVRE" as never,
      accountIds: ["account-1"],
    });

    assert.deepEqual(result.totals, {
      revenue: 150.3,
      orders: 3,
      totalUnits: 4,
    });
    assert.deepEqual(result.unidentifiedOrders, [
      { marketplace: "SHOPEE", orders: 4 },
    ]);
    assert.deepEqual(
      (receivedFilters as { accountIds: string[] }).accountIds,
      ["account-1"],
    );
  });
});

describe("Dashboard | vendas por estado", () => {
  it("resolve o escopo, usa cache e publica o resultado", async () => {
    const result = {
      states: [{ stateCode: "SP", revenue: 100, orders: 2, totalUnits: 3 }],
      totals: { revenue: 100, orders: 2, totalUnits: 3 },
      unidentifiedOrders: [],
    };
    const cacheWrites: Array<{ key: string; value: unknown; ttl: number }> = [];
    let queryFilters: { accountIds?: string[] } | undefined;
    const service = new DashboardService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        execute: async (_userId: string, filters: { accountIds?: string[] }) => {
          queryFilters = filters;
          return result;
        },
      } as never,
      {} as never,
      {
        get: async () => null,
        set: async (key: string, value: unknown, ttl: number) => {
          cacheWrites.push({ key, value, ttl });
        },
      } as never,
      { resolve: async () => ["account-1"] } as never,
    );

    assert.deepEqual(
      await service.getSalesByState("user-1", {
        period: "30d",
        marketplaceAccountId: "account-1",
      }),
      result,
    );
    assert.deepEqual(queryFilters?.accountIds, ["account-1"]);
    assert.equal(cacheWrites.length, 1);
    assert.match(cacheWrites[0]!.key, /sales-by-state:v2/);
  });

  it("retorna o cache sem consultar novamente", async () => {
    const cached = {
      states: [],
      totals: { revenue: 0, orders: 0, totalUnits: 0 },
      unidentifiedOrders: [],
    };
    let queryCalls = 0;
    const service = new DashboardService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { execute: async () => queryCalls++ } as never,
      {} as never,
      { get: async () => cached } as never,
      { resolve: async () => [] } as never,
    );

    assert.equal(
      await service.getSalesByState("user-1", {
        dateFrom: "2026-09-01",
        dateTo: "2026-09-16",
      }),
      cached,
    );
    assert.equal(
      await service.getSalesByState("user-1", {
        dateFrom: "2026-09-01",
      }),
      cached,
    );
    assert.equal(queryCalls, 0);
  });

  it("encaminha filtros e identidade do owner no controller", async () => {
    const received: unknown[] = [];
    const controller = new DashboardController({
      getSalesByState: async (userId: string, filters: unknown) => {
        received.push({ userId, filters });
        return {
          states: [],
          totals: { revenue: 0, orders: 0, totalUnits: 0 },
          unidentifiedOrders: [],
        };
      },
    } as never);

    await controller.salesByState(
      { user: { id: "member-1", ownerId: "owner-1", timezone: "UTC" } },
      "company-1",
      "SHOPEE" as never,
      "7d",
      undefined,
      undefined,
      "account-1",
    );

    await controller.salesByState(
      { user: { id: "user-2" } },
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    );

    assert.deepEqual(received[0], {
      userId: "owner-1",
      filters: {
        companyId: "company-1",
        marketplace: "SHOPEE",
        marketplaceAccountId: "account-1",
        period: "7d",
        timezone: "UTC",
        dateFrom: undefined,
        dateTo: undefined,
      },
    });
    assert.deepEqual(received[1], {
      userId: "user-2",
      filters: {
        companyId: undefined,
        marketplace: undefined,
        marketplaceAccountId: undefined,
        period: undefined,
        timezone: "America/Sao_Paulo",
        dateFrom: undefined,
        dateTo: undefined,
      },
    });
  });

  it("registra a query no módulo", () => {
    const providers = Reflect.getMetadata("providers", DashboardModule) as unknown[];
    assert.equal(providers.includes(SalesByStateQuery), true);
  });
});
