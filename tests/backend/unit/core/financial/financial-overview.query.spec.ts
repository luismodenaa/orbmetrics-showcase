import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FinancialOverviewQuery } from "@orbmetrics/core/financial/financial-overview.query";

function statement(netRevenue: number, netProfit: number, overrides: Record<string, unknown> = {}) {
  return {
    kpis: {
      netRevenue,
      contributionMargin: netRevenue / 2,
      operationalExpenses: 10,
      netProfit,
      netMarginPercent: 20,
    },
    lines: [{
      key: "variableCosts", label: "Variáveis", amount: -30,
      children: [
        { key: "fees", label: "Taxas", amount: -20 },
        { key: "zero", label: "Zero", amount: 0 },
      ],
    }, {
      key: "operationalExpenses", label: "Operacionais", amount: -10,
    }, {
      key: "financialExpenses", label: "Financeiras", amount: -5,
    }],
    status: "CALCULATED",
    computedAt: new Date("2026-08-21T12:00:00.000Z"),
    ...overrides,
  };
}

function createQuery() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const statementService = {
    calculateStatementsReadOnly: async (...args: unknown[]) => {
      calls.push({ method: "calculateStatementsReadOnly", args });
      const periods = args[1] as unknown[];
      return periods.map((_period, index) => index === 0
        ? statement(100, 20)
        : index === 1 ? statement(50, -10) : statement(index * 10, index * 5));
    },
  };
  const financialRepository = {
    findOverviewAttention: async (...args: unknown[]) => {
      calls.push({ method: "findOverviewAttention", args });
      return { overdueEntries: 1, upcomingEntries: 2, pausedRecurrences: 3, endingRecurrences: 4, upcoming: [] };
    },
  };
  const scope = {
    resolve: async (...args: unknown[]) => {
      calls.push({ method: "resolve", args });
      return ["account-1"];
    },
  };
  return {
    calls,
    query: new FinancialOverviewQuery(statementService as never, financialRepository as never, scope as never),
  };
}

describe("FinancialOverviewQuery", () => {
  it("calcula KPIs, série, comparação e composição por escopo", async () => {
    const { calls, query } = createQuery();
    const start = new Date("2026-08-01T00:00:00.000Z");
    const end = new Date("2026-08-10T00:00:00.000Z");
    const result = await query.execute("user-1", {
      periodStart: start,
      periodEnd: end,
      timezone: "America/Sao_Paulo",
      companyId: "company-1",
      marketplace: "MERCADO_LIVRE",
    });
    assert.equal(result.period.previousStart.toISOString(), "2026-07-22T00:00:00.000Z");
    assert.equal(result.period.previousEnd.toISOString(), "2026-07-31T00:00:00.000Z");
    assert.equal(result.kpis.netRevenueDelta, 100);
    assert.equal(result.kpis.netProfitDelta, 300);
    assert.equal(result.series.length, 5);
    assert.deepEqual(result.expenseComposition.map((entry) => [entry.key, entry.amount, entry.percent]), [
      ["fees", 20, 57.14], ["operationalExpenses", 10, 28.57], ["financialExpenses", 5, 14.29],
    ]);
    const options = calls.find((call) => call.method === "calculateStatementsReadOnly")!.args[2] as any;
    assert.deepEqual(options.accountIds, ["account-1"]);
    assert.equal(options.useSnapshotMetadata, false);
  });

  it("mantém escopo global e cobre deltas sem base", async () => {
    const { calls, query } = createQuery();
    const subject = query as any;
    assert.equal(subject.percentDelta(0, 0), 0);
    assert.equal(subject.percentDelta(10, 0), null);
    assert.deepEqual(subject.expenseComposition([]), []);
    const result = await query.execute("user-1", {
      periodStart: new Date("2026-08-01T00:00:00.000Z"),
      periodEnd: new Date("2026-08-01T00:00:00.000Z"),
    });
    assert.equal(result.series.length, 1);
    assert.equal(calls.some((call) => call.method === "resolve"), false);
    const options = calls.find((call) => call.method === "calculateStatementsReadOnly")!.args[2] as any;
    assert.equal(options.useSnapshotMetadata, true);
  });

  it("consulta atenção com janela local e rejeita períodos invertidos", async () => {
    const { calls, query } = createQuery();
    const input = {
      periodStart: new Date("2026-08-01T00:00:00.000Z"),
      periodEnd: new Date("2026-08-31T00:00:00.000Z"),
      marketplaceAccountId: "account-1",
      timezone: "America/Sao_Paulo",
    };
    assert.equal((await query.executeAttention("user-1", input)).overdueEntries, 1);
    const filters = calls.find((call) => call.method === "findOverviewAttention")!.args[1] as any;
    assert.deepEqual(filters.accountIds, ["account-1"]);
    assert.equal(filters.upcomingEnd.getTime() - filters.today.getTime(), 30 * 86_400_000);

    const invalid = { periodStart: input.periodEnd, periodEnd: input.periodStart };
    await assert.rejects(query.execute("user-1", invalid), (error) => (error as any).getStatus?.() === 400);
    await assert.rejects(query.executeAttention("user-1", invalid), (error) => (error as any).getStatus?.() === 400);
  });
});
