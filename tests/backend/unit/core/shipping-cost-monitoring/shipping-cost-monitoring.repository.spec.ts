import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import { ShippingCostMonitoringRepository } from "@orbmetrics/core/shipping-cost-monitoring/shipping-cost-monitoring.repository";

function prismaError(code: string) {
  return new Prisma.PrismaClientKnownRequestError("transaction failed", {
    code,
    clientVersion: "test",
  });
}

describe("ShippingCostMonitoringRepository transaction retry", () => {
  it("FR-SHIP-TX-01 repete a transação inteira somente para P2034", async () => {
    let attempts = 0;
    const repository = new ShippingCostMonitoringRepository({
      $transaction: async () => {
        attempts += 1;
        if (attempts < 3) throw prismaError("P2034");
        return { id: "observation", shouldProcess: true };
      },
    } as never);

    const result = await repository.upsertObservation({} as never);
    assert.equal(attempts, 3);
    assert.deepEqual(result, { id: "observation", shouldProcess: true });
  });

  it("FR-SHIP-TX-04 não repete outro erro Prisma", async () => {
    let attempts = 0;
    const expected = prismaError("P2002");
    const repository = new ShippingCostMonitoringRepository({
      $transaction: async () => {
        attempts += 1;
        throw expected;
      },
    } as never);

    await assert.rejects(repository.upsertObservation({} as never), expected);
    assert.equal(attempts, 1);
  });
});

describe("ShippingCostMonitoringRepository read query budget", () => {
  const filters = {
    accountIds: ["account-1"],
    dateFrom: new Date("2026-08-01T00:00:00.000Z"),
    dateTo: new Date("2026-08-31T23:59:59.999Z"),
    page: 1,
    pageSize: 25,
  };

  it("lista eventos em exatamente duas queries e não agrega indicadores", async () => {
    let queries = 0;
    const repository = new ShippingCostMonitoringRepository({
      shippingCostChangeEvent: {
        findMany: async () => { queries += 1; return []; },
        count: async () => { queries += 1; return 0; },
        groupBy: async () => { throw new Error("listagem não deve agregar"); },
      },
      shippingCostMonitorState: {
        groupBy: async () => { throw new Error("listagem não deve resumir"); },
      },
    } as never);

    const result = await repository.listEvents("owner-1", filters);
    assert.equal(queries, 2);
    assert.deepEqual(result, {
      items: [],
      page: 1,
      pageSize: 25,
      total: 0,
    });
  });

  it("consolida o resumo em duas agregações sem perder a fórmula", async () => {
    let queries = 0;
    const repository = new ShippingCostMonitoringRepository({
      shippingCostMonitorState: {
        groupBy: async () => {
          queries += 1;
          return [{ marketplaceAccountId: "account-1", externalItemId: "MLB1" }];
        },
      },
      shippingCostChangeEvent: {
        groupBy: async () => {
          queries += 1;
          return [
            { systemStatus: "CONFIRMED", direction: "INCREASE", _count: { _all: 2 }, _sum: { estimatedMonthlyImpactCents: 1500 } },
            { systemStatus: "CONFIRMED", direction: "DECREASE", _count: { _all: 1 }, _sum: { estimatedMonthlyImpactCents: -200 } },
            { systemStatus: "SUSPECTED", direction: "INCREASE", _count: { _all: 3 }, _sum: { estimatedMonthlyImpactCents: 900 } },
          ];
        },
      },
    } as never);

    const result = await repository.getMonitoringSummary("owner-1", filters);
    assert.equal(queries, 2);
    assert.deepEqual(result, {
      monitoredCount: 1,
      confirmedIncreases: 2,
      confirmedDecreases: 1,
      suspectedCount: 3,
      estimatedMonthlyImpactCents: 1500,
    });
  });

  it("lê todo o histórico na projeção de eventos, isolado por owner, contas e período", async () => {
    const requests: unknown[] = [];
    const detectedAt = new Date("2026-08-10T14:00:00.000Z");
    const repository = new ShippingCostMonitoringRepository({
      shippingCostChangeEvent: {
        groupBy: async (args: unknown) => {
          requests.push(args);
          return [
            {
              detectedAt,
              systemStatus: "CONFIRMED",
              direction: "INCREASE",
              _count: { _all: 140 },
            },
            {
              detectedAt,
              systemStatus: "SUSPECTED",
              direction: "DECREASE",
              _count: { _all: 2 },
            },
          ];
        },
      },
    } as never);

    assert.deepEqual(
      await repository.getMonitoringHistory("owner-1", filters),
      [
        {
          detectedAt,
          systemStatus: "CONFIRMED",
          direction: "INCREASE",
          count: 140,
        },
        {
          detectedAt,
          systemStatus: "SUSPECTED",
          direction: "DECREASE",
          count: 2,
        },
      ],
    );
    assert.deepEqual(requests, [
      {
        by: ["detectedAt", "systemStatus", "direction"],
        where: {
          userId: "owner-1",
          marketplaceAccountId: { in: ["account-1"] },
          detectedAt: { gte: filters.dateFrom, lte: filters.dateTo },
          systemStatus: { in: ["CONFIRMED", "SUSPECTED"] },
        },
        _count: { _all: true },
      },
    ]);
  });

  it("retorna histórico vazio sem consultar o banco quando não há conta autorizada", async () => {
    const repository = new ShippingCostMonitoringRepository({} as never);
    assert.deepEqual(
      await repository.getMonitoringHistory("owner-1", {
        ...filters,
        accountIds: [],
      }),
      [],
    );
  });
});
