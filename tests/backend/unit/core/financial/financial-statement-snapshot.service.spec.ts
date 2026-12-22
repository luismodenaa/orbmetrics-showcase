import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FinancialStatementStatus, Marketplace } from "@prisma/client";
import { FinancialStatementSnapshotService } from "@orbmetrics/core/financial/financial-statement-snapshot.service";

const manual = {
  salesDeductions: 5, operationalExpenses: 10, financialExpenses: 2,
  otherIncome: 0, otherExpenses: 3, manualIncome: 4, manualExpenses: 15,
  importedAdjustments: 1, cogs: 6, taxes: 2,
};

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    id: "snapshot-1", userId: "user-1", marketplaceAccountId: null,
    granularity: "MONTH", monthKey: new Date("2026-06-01T00:00:00.000Z"),
    periodStart: new Date("2026-06-01T00:00:00.000Z"), periodEnd: new Date("2026-06-30T23:59:59.999Z"),
    status: FinancialStatementStatus.COMPLETE, sourceVersion: "v1", computedAt: new Date("2026-07-02T00:00:00.000Z"),
    grossRevenue: 100, salesDeductions: 5, netRevenue: 99, marketplaceFees: 5,
    shippingCosts: 3, adsSpend: 10, cogs: 26, taxes: 4, grossProfit: 48,
    operationalExpenses: 10, financialExpenses: 2, otherIncome: 0, otherExpenses: 3,
    manualIncome: 4, manualExpenses: 15, importedAdjustments: 1, netProfit: 37,
    contributionMarginPercent: 48.48, netMarginPercent: 37.37,
    statementJson: { lines: [{ key: "grossRevenue" }] }, createdAt: new Date(), updatedAt: new Date(),
    ...overrides,
  } as any;
}

function createHarness(options: {
  statement?: Record<string, (...args: any[]) => unknown>;
  snapshots?: Record<string, (...args: any[]) => unknown>;
} = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  const tracked = (target: string, methods: Record<string, (...args: any[]) => unknown>) => new Proxy(methods, {
    get(source, property: string) {
      return (...args: unknown[]) => {
        calls.push({ target, method: property, args });
        if (!(property in source)) throw new Error(`Método não configurado: ${target}.${property}`);
        return Promise.resolve(source[property](...args));
      };
    },
  });
  const statementRepository = tracked("statement", {
    findByScope: () => snapshot(), upsertByScope: (data: any) => snapshot(data),
    findMetadataForMonths: () => [], markStaleForMonth: () => 1, markStaleForMonths: () => 1,
    ...options.statement,
  });
  const snapshotRepository = tracked("snapshots", {
    getDailyRevenue: () => [{ date: new Date("2026-06-01T00:00:00.000Z"), revenue: 100 }],
    sumAdSpend: () => 10, getCmvAndTaxes: () => ({ cmv: 20, taxes: 2, hasAllCostData: true }),
    findLatestStatementSourceUpdatedAt: () => null,
    getDailyRevenueForPeriods: (_u: string, _s: unknown, ranges: unknown[]) => ranges.map(() => [{ revenue: 100 }]),
    getAdSpendForPeriods: (_u: string, _s: unknown, ranges: unknown[]) => ranges.map(() => 10),
    getCmvAndTaxesForPeriods: (_u: string, _s: unknown, ranges: unknown[]) => ranges.map(() => ({ cmv: 20, taxes: 2, hasAllCostData: true })),
    ...options.snapshots,
  });
  const service = new FinancialStatementSnapshotService(
    statementRepository as never,
    tracked("financial", {
      aggregateManualStatementTotals: () => manual,
      aggregateManualStatementTotalsForPeriods: (_u: string, _s: unknown, periods: unknown[]) => periods.map(() => manual),
    }) as never,
    snapshotRepository as never,
    tracked("costs", {
      sumFees: () => 5, sumShipping: () => 3, sumAccountTax: () => 2,
      getCostsForPeriods: (_u: string, ranges: unknown[]) => ranges.map(() => ({ fees: 5, shipping: 3, accountTax: 2 })),
    }) as never,
    tracked("scope", { resolve: () => ["account-1"] }) as never,
  );
  return { service, calls };
}

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

describe("FinancialStatementSnapshotService", () => {
  it("calcula DRE customizada por escopo agregado sem persistir snapshot", async () => {
    const { service, calls } = createHarness();
    const result = await service.getDre("user-1", {
      periodStart: new Date("2026-06-01T00:00:00.000Z"), periodEnd: new Date("2026-07-15T23:59:59.999Z"),
      companyId: "company-1", marketplace: Marketplace.MERCADO_LIVRE,
    });
    assert.equal(result.snapshot, null);
    assert.deepEqual(result.kpis, {
      grossRevenue: 100, netRevenue: 99, contributionMargin: 46,
      operationalExpenses: 10, netProfit: 35, contributionMarginPercent: 46.46, netMarginPercent: 35.35,
    });
    assert.equal(result.lines.length, 10);
    assert.equal(calls.some((call) => call.method === "upsertByScope"), false);
    assert.deepEqual(calls.find((call) => call.target === "scope")?.args[1], {
      companyId: "company-1", marketplace: Marketplace.MERCADO_LIVRE, marketplaceAccountId: undefined,
    });
  });

  it("retorna snapshot mensal fechado sem recomputar quando fontes não mudaram", async () => {
    const { service, calls } = createHarness();
    const result = await service.getDre("user-1", { monthKey: "2026-06" });
    assert.equal(result.snapshot?.id, "snapshot-1");
    assert.equal(result.status, FinancialStatementStatus.COMPLETE);
    assert.equal(result.shouldRecompute, false);
    assert.equal(calls.some((call) => call.method === "findLatestStatementSourceUpdatedAt"), true);
    assert.equal(calls.some((call) => call.method === "upsertByScope"), false);
  });

  it("recomputa snapshot ausente, stale ou com fonte posterior", async () => {
    for (const statementValue of [null, snapshot({ status: FinancialStatementStatus.STALE })]) {
      const { service, calls } = createHarness({ statement: { findByScope: () => statementValue } });
      const result = await service.getDre("user-1", { monthKey: "2026-06", marketplaceAccountId: "account-1" });
      assert.equal(result.snapshot?.marketplaceAccountId, "account-1");
      assert.equal(calls.some((call) => call.method === "upsertByScope"), true);
    }
    const computedAt = new Date("2026-07-02T00:00:00.000Z");
    const changed = createHarness({
      statement: { findByScope: () => snapshot({ computedAt }) },
      snapshots: { findLatestStatementSourceUpdatedAt: () => new Date("2026-07-03T00:00:00.000Z") },
    });
    await changed.service.getDre("user-1", { monthKey: "2026-06" });
    assert.equal(changed.calls.some((call) => call.method === "upsertByScope"), true);
  });

  it("mantém mês futuro sem fabricar snapshot", async () => {
    const { service } = createHarness({ statement: { findByScope: () => null } });
    const result = await service.getDre("user-1", { monthKey: "2099-01" });
    assert.equal(result.snapshot, null);
    assert.equal(result.status, "MISSING");
    assert.equal(result.recomputeReason, "MISSING");
  });

  it("recompute explícito persiste granularidade, escopo e versão", async () => {
    const { service, calls } = createHarness();
    const result = await service.recompute("user-1", { monthKey: "2026-06", marketplaceAccountId: "account-1" });
    assert.equal(result.marketplaceAccountId, "account-1");
    const data = calls.find((call) => call.method === "upsertByScope")?.args[0] as any;
    assert.equal(data.monthKey.toISOString(), "2026-06-01T00:00:00.000Z");
    assert.equal(data.granularity, "MONTH");
    assert.equal(typeof data.sourceVersion, "string");
  });

  it("marca escopos stale ignorando chaves inválidas", async () => {
    const { service, calls } = createHarness();
    await service.markStaleForEntryDate("user-1", new Date("2026-06-15T00:00:00.000Z"), "account-1");
    assert.equal(calls.filter((call) => call.method === "markStaleForMonth").length, 2);
    await service.markStaleForEntryDate("user-1", new Date("2026-06-15T00:00:00.000Z"));
    assert.equal(calls.filter((call) => call.method === "markStaleForMonth").length, 3);

    await service.markStaleForStatementScopes(new Set([
      "user-1|account-1|2026-06", "user-1||2026-07", "invalid", "user-1|a|06-2026",
    ]));
    const scopes = calls.find((call) => call.method === "markStaleForMonths")?.args[0] as any[];
    assert.equal(scopes.length, 2);
    assert.equal(scopes[1]?.marketplaceAccountId, null);
  });

  it("normaliza datas mensais e limita o dia ao fim do mês", () => {
    const { service } = createHarness();
    assert.equal(service.monthKeyFromDate(new Date("2026-02-15T00:00:00.000Z")), "2026-02");
    assert.equal(service.monthDate(2026, 1, 31).toISOString(), "2026-02-28T00:00:00.000Z");
    assert.equal(service.nextMonthlyRun(new Date("2026-01-15T00:00:00.000Z"), 31).toISOString(), "2026-02-28T00:00:00.000Z");
  });

  it("valida períodos e monthKey", async () => {
    const { service } = createHarness();
    await assert.rejects(service.getDre("user-1", { monthKey: "2026/06" }), (error) => statusOf(error) === 400);
    await assert.rejects(service.getDre("user-1", { monthKey: "2026-13" }), (error) => statusOf(error) === 400);
    await assert.rejects(service.getDre("user-1", { periodStart: new Date("2026-07-01"), periodEnd: new Date("2026-06-01") }), (error) => statusOf(error) === 400);
  });

  it("leitura batch vazia retorna cedo e metadata READY não pede recompute", async () => {
    const { service, calls } = createHarness({
      statement: { findMetadataForMonths: () => [{ monthKey: new Date("2026-06-01T00:00:00.000Z"), status: FinancialStatementStatus.COMPLETE, computedAt: new Date("2026-07-01T00:00:00.000Z") }] },
    });
    assert.deepEqual(await service.calculateStatementsReadOnly("user-1", [], { timezone: "UTC" }), []);
    const [result] = await service.calculateStatementsReadOnly("user-1", [{ periodStart: new Date("2026-06-01"), periodEnd: new Date("2026-06-30") }], { timezone: "UTC", useSnapshotMetadata: true });
    assert.equal(result?.status, FinancialStatementStatus.COMPLETE);
    assert.equal(result?.shouldRecompute, false);
    assert.equal(result?.recomputeReason, null);
    assert.equal(calls.some((call) => call.method === "findMetadataForMonths"), true);
  });

  it("marca cálculo parcial quando o CMV está incompleto e evita divisão por zero", async () => {
    const { service } = createHarness({
      snapshots: {
        getDailyRevenue: () => [{ date: new Date("2026-06-01"), revenue: 1 }],
        getCmvAndTaxes: () => ({ cmv: 0, taxes: 0, hasAllCostData: false }),
      },
    });
    const result = await service.getDre("user-1", { periodStart: new Date("2026-06-01"), periodEnd: new Date("2026-07-01") });
    assert.equal(result.status, FinancialStatementStatus.PARTIAL);
    assert.equal(result.kpis.contributionMarginPercent, 0);
    assert.equal((result.lines[3]?.children ?? []).every((line) => line.amount <= 0), true);
  });
});
