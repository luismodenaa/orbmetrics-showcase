import * as assert from "node:assert/strict";
import { it } from "node:test";
import { McpSalesSnapshotRepository } from "@orbmetrics/core/customer-mcp/repositories/mcp-sales-snapshot.repository";

// Regressões dos caminhos de ausência (null) das agregações do repositório de vendas MCP.
// Cada assert compara o valor de saída real: nulo não vira soma nem base de CMV, e timestamps
// ausentes não viram data. Banco substituído por um Prisma em memória; nenhuma conexão real.

const D = (value: string) => new Date(`${value}T00:00:00.000Z`);
const scope = { ownerId: "owner-1", accountIds: ["acc-1"], dateFrom: D("2026-11-01"), dateTo: D("2026-11-07") };

/** Grupo de item: somas e máximos podem vir nulos, como no Prisma quando não há linhas com valor. */
function groupedItem(overrides: { externalId?: string; soldQty?: number | null; revenue?: number | null; date?: Date | null; updatedAt?: Date | null }) {
  return {
    marketplaceAccountId: "acc-1",
    externalId: overrides.externalId ?? "P1",
    marketplace: "MERCADO_LIVRE",
    _sum: { soldQty: overrides.soldQty ?? null, revenue: overrides.revenue ?? null },
    _max: { date: overrides.date ?? null, updatedAt: overrides.updatedAt ?? null },
  };
}

/** Totais de custo sem nenhuma linha com valor: contagens zero e somas nulas. */
const emptyCostTotals = {
  _count: { _all: 1, marketplaceFees: 0, shippingCost: 0, accountTax: 0, estimatedCmv: 0, contributionProfit: 0 },
  _sum: { revenue: 100, marketplaceFees: null, shippingCost: null, accountTax: null, estimatedCmv: null, contributionProfit: null },
  _min: { cmvComputedAt: null },
  _max: { cmvComputedAt: null, date: D("2026-11-03"), updatedAt: null },
};

function fakeRepository(options: { itemGroups?: unknown[]; costTotals?: unknown; costGroups?: unknown[] }) {
  const prisma = {
    itemPerformanceSnapshot: {
      groupBy: async () => options.itemGroups ?? [],
    },
    itemSalesCostSnapshot: {
      aggregate: async () => options.costTotals ?? emptyCostTotals,
      groupBy: async () => options.costGroups ?? [],
    },
  };
  return new McpSalesSnapshotRepository(prisma as never);
}

it("ranking por quantidade: quantidade agregada nula vira zero contado, nunca nulo", async () => {
  const repository = fakeRepository({ itemGroups: [groupedItem({ soldQty: null })] });
  const rows = await repository.topItemsByQuantity(scope, 5);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].soldQty, 0);
});

it("ranking por receita: receita agregada nula vira zero no item existente, sem inventar produto", async () => {
  const repository = fakeRepository({ itemGroups: [groupedItem({ externalId: "P9", revenue: null })] });
  const rows = await repository.topItemsByRevenue(scope, 5);
  assert.deepEqual(rows.map((row) => [row.externalId, row.revenue]), [["P9", 0]]);
});

it("universo de custos: componentes nulos não entram como zero e bases ausentes não são inventadas", async () => {
  const repository = fakeRepository({ costTotals: emptyCostTotals, costGroups: [] });
  const universe = await repository.costUniverse(scope);
  assert.equal(universe.rows, 1);
  assert.equal(universe.known.estimatedCmv, 0, "no row carries a persisted CMV: the explicit known count is zero, so consumers can tell absence from zero");
  assert.deepEqual(universe.cmvBases, [], "no CMV basis is invented without a persisted basis");
  assert.equal(universe.cmvComputedAtFrom, null, "no computation instant is invented without a persisted timestamp");
  assert.equal(universe.updatedAt, null, "no update instant is invented without a persisted timestamp");
});

it("cobertura de itens: data de referência e atualização ausentes permanecem nulas", async () => {
  const repository = fakeRepository({ itemGroups: [groupedItem({ date: null, updatedAt: null })] });
  const coverage = await repository.itemSnapshotCoverage(scope);
  assert.equal(coverage.dataThrough, null, "an absent max date stays absent");
  assert.equal(coverage.updatedAt, null, "an absent max updatedAt stays absent");
});
