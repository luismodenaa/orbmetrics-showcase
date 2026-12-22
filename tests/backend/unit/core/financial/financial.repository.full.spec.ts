import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  FinancialDreGroup,
  FinancialEntryOrigin,
  FinancialEntryStatus,
  FinancialEntryType,
} from "@prisma/client";
import { FinancialRepository } from "@orbmetrics/core/financial/financial.repository";

function createRepository(results: Record<string, unknown> = {}) {
  const calls: Array<{ key: string; args: unknown[] }> = [];
  const model = (name: string) => new Proxy({}, {
    get: (_target, method: string) => async (...args: unknown[]) => {
      const key = `${name}.${method}`;
      calls.push({ key, args });
      const value = results[key];
      return typeof value === "function" ? (value as (...values: unknown[]) => unknown)(...args) : value ?? (
        method === "count" ? 0 : method === "createMany" || method === "updateMany" ? { count: 0 } : []
      );
    },
  });
  const prisma = {
    financialCategory: model("financialCategory"),
    financialEntry: model("financialEntry"),
    financialRecurrence: model("financialRecurrence"),
    $transaction: async (work: Promise<unknown>[]) => {
      calls.push({ key: "$transaction", args: [work] });
      return Promise.all(work);
    },
  };
  return { calls, repository: new FinancialRepository(prisma as never) };
}

describe("FinancialRepository", () => {
  it("cria somente categorias de sistema ausentes", async () => {
    const { calls, repository } = createRepository({
      "financialCategory.findMany": [{ name: "Frete" }],
      "financialCategory.createMany": { count: 1 },
    });
    await repository.ensureSystemCategories([
      { name: "Frete", type: FinancialEntryType.EXPENSE } as never,
      { name: "Taxas", type: FinancialEntryType.EXPENSE } as never,
    ]);
    const create = calls.find((call) => call.key === "financialCategory.createMany")!;
    assert.equal((create.args[0] as any).data.length, 1);
    assert.equal((create.args[0] as any).data[0].isSystem, true);

    const complete = createRepository({ "financialCategory.findMany": [{ name: "Frete" }] });
    await complete.repository.ensureSystemCategories([{ name: "Frete" } as never]);
    assert.equal(complete.calls.some((call) => call.key === "financialCategory.createMany"), false);
  });

  it("lista categorias com uso restrito ao usuário e cobre CRUD", async () => {
    const { calls, repository } = createRepository({
      "financialCategory.findMany": [{ id: "cat-1", name: "Frete" }, { id: "cat-2", name: "Taxa" }],
      "financialEntry.groupBy": [{ categoryId: "cat-1", _count: { _all: 3 } }],
      "financialRecurrence.groupBy": [{ categoryId: "cat-2", _count: { _all: 2 } }],
      "financialEntry.count": 2,
      "financialRecurrence.count": 1,
    });
    assert.deepEqual(await repository.findCategories("user-1", {
      type: FinancialEntryType.EXPENSE, active: true,
    }), [
      { id: "cat-1", name: "Frete", _count: { entries: 3, recurrences: 0 } },
      { id: "cat-2", name: "Taxa", _count: { entries: 0, recurrences: 2 } },
    ]);
    await repository.findCategoryForUser("user-1", "cat-1");
    await repository.findCategoryByNameForUser("user-1", "Frete");
    await repository.createCategory({ name: "Nova" } as never);
    await repository.updateCategory("cat-1", { active: false });
    await repository.deleteCategory("cat-1");
    assert.equal(await repository.countCategoryUsage("cat-1"), 3);
    assert.equal(calls.some((call) => call.key === "financialCategory.delete"), true);

    const empty = createRepository({ "financialCategory.findMany": [] });
    assert.deepEqual(await empty.repository.findCategories("user-1", {}), []);
    assert.equal(empty.calls.some((call) => call.key.endsWith("groupBy")), false);
  });

  it("pagina lançamentos e resume receitas, despesas e ajustes", async () => {
    const summaryRows = [
      { type: FinancialEntryType.REVENUE, _sum: { amount: 100.126 } },
      { type: FinancialEntryType.EXPENSE, _sum: { amount: 30.005 } },
      { type: FinancialEntryType.WITHDRAWAL, _sum: { amount: 10 } },
      { type: FinancialEntryType.ADJUSTMENT, _sum: { amount: null } },
    ];
    let count = 0;
    const { calls, repository } = createRepository({
      "financialEntry.findMany": [{ id: "entry-1" }],
      "financialEntry.count": () => ++count === 1 ? 4 : 2,
      "financialEntry.groupBy": summaryRows,
    });
    const result = await repository.findEntries("user-1", {
      page: 2, limit: 2,
      type: FinancialEntryType.EXPENSE,
      status: FinancialEntryStatus.PENDING,
      categoryId: "cat-1",
      dreGroup: FinancialDreGroup.COGS,
      accountIds: ["account-1"],
      origin: FinancialEntryOrigin.MANUAL,
      search: "frete",
      periodStart: new Date("2026-08-01T00:00:00.000Z"),
      periodEnd: new Date("2026-08-31T23:59:59.999Z"),
    });
    assert.equal(result.pagination.totalPages, 2);
    assert.deepEqual(result.summary, {
      salesRevenue: 0,
      marketplaceContributionAfterAds: 0,
      manualRevenue: 100.13,
      totalRevenue: 100.13,
      totalExpenses: 40,
      balance: 60.12,
      count: 4,
      pendingCount: 2,
    });
    assert.equal((calls.find((call) => call.key === "financialEntry.findMany")!.args[0] as any).skip, 2);
  });

  it("consolida atenção financeira e remove entradas sem vencimento", async () => {
    let count = 0;
    const { repository } = createRepository({
      "financialEntry.count": () => ++count,
      "financialRecurrence.count": () => ++count,
      "financialEntry.findMany": [
        { id: "due", dueDate: new Date("2026-08-22T00:00:00.000Z") },
        { id: "invalid", dueDate: null },
      ],
    });
    const result = await repository.findOverviewAttention("user-1", {
      accountIds: ["account-1"],
      today: new Date("2026-08-21T00:00:00.000Z"),
      upcomingEnd: new Date("2026-08-28T23:59:59.999Z"),
    });
    assert.deepEqual(result.upcoming.map((entry) => entry.id), ["due"]);
    assert.deepEqual([
      result.overdueEntries,
      result.upcomingEntries,
      result.pausedRecurrences,
      result.endingRecurrences,
    ], [1, 2, 3, 4]);
  });

  it("agrega DRE manual por grupo, origem e tipo", async () => {
    const rows = [
      { type: FinancialEntryType.REVENUE, origin: FinancialEntryOrigin.MANUAL, amount: 10.126, category: { dreGroup: FinancialDreGroup.DEDUCTION } },
      { type: FinancialEntryType.REVENUE, origin: FinancialEntryOrigin.MANUAL, amount: 20, category: { dreGroup: FinancialDreGroup.OTHER } },
      { type: FinancialEntryType.REVENUE, origin: FinancialEntryOrigin.MANUAL, amount: 5, category: { dreGroup: FinancialDreGroup.REVENUE } },
      { type: FinancialEntryType.EXPENSE, origin: FinancialEntryOrigin.IMPORTED, amount: 4, category: { dreGroup: FinancialDreGroup.COGS } },
      { type: FinancialEntryType.EXPENSE, origin: FinancialEntryOrigin.MANUAL, amount: 3, category: { dreGroup: FinancialDreGroup.FINANCIAL_EXPENSE } },
      { type: FinancialEntryType.EXPENSE, origin: FinancialEntryOrigin.MANUAL, amount: 2, category: { dreGroup: FinancialDreGroup.OPERATING_EXPENSE } },
      { type: FinancialEntryType.EXPENSE, origin: FinancialEntryOrigin.MANUAL, amount: 1, category: { dreGroup: FinancialDreGroup.OTHER } },
    ];
    const { repository } = createRepository({ "financialEntry.findMany": rows });
    const result = await repository.aggregateManualStatementTotals("user-1", {
      accountIds: ["account-1"],
      periodStart: new Date("2026-08-01T00:00:00.000Z"),
      periodEnd: new Date("2026-08-31T23:59:59.999Z"),
    });
    assert.deepEqual(result, {
      salesDeductions: 10.13,
      operationalExpenses: 2,
      financialExpenses: 3,
      otherIncome: 20,
      otherExpenses: 1,
      manualIncome: 25,
      manualExpenses: 10,
      importedAdjustments: 4,
      cogs: 4,
      taxes: 0,
    });
  });

  it("agrega vários períodos em uma consulta e trata escopo vazio", async () => {
    const first = new Date("2026-08-01T00:00:00.000Z");
    const middle = new Date("2026-08-15T00:00:00.000Z");
    const end = new Date("2026-08-31T23:59:59.999Z");
    const { calls, repository } = createRepository({
      "financialEntry.findMany": [{
        type: FinancialEntryType.REVENUE,
        origin: FinancialEntryOrigin.MANUAL,
        amount: 10,
        competenceDate: middle,
        category: { dreGroup: FinancialDreGroup.OTHER },
      }],
    });
    const periods = [{ periodStart: middle, periodEnd: end }, { periodStart: first, periodEnd: middle }];
    const result = await repository.aggregateManualStatementTotalsForPeriods(
      "user-1", { marketplaceAccountId: "account-1" }, periods,
    );
    assert.deepEqual(result.map((entry) => entry.manualIncome), [10, 10]);
    assert.equal(calls.filter((call) => call.key === "financialEntry.findMany").length, 1);
    assert.deepEqual(await repository.aggregateManualStatementTotalsForPeriods("user-1", {}, []), []);
    assert.equal((await repository.aggregateManualStatementTotalsForPeriods("user-1", { accountIds: [] }, periods)).length, 2);
  });

  it("cobre CRUD de lançamentos e recorrências com filtros", async () => {
    const { calls, repository } = createRepository({
      "financialEntry.createMany": { count: 1 },
    });
    await repository.findEntryForUser("user-1", "entry-1");
    await repository.createEntry({ userId: "user-1" } as never);
    await repository.updateEntry("entry-1", { description: "Nova" });
    await repository.deleteEntry("entry-1");
    await repository.findRecurrences("user-1", {
      active: true,
      marketplaceAccountId: "account-1",
      type: FinancialEntryType.EXPENSE,
      categoryId: "cat-1",
      search: "mensal",
    });
    await repository.findDueRecurrences(new Date("2026-08-21T00:00:00.000Z"), "user-1");
    await repository.findDueRecurrences(new Date("2026-08-21T00:00:00.000Z"));
    await repository.findRecurrenceForUser("user-1", "rec-1");
    await repository.createRecurrence({ userId: "user-1" } as never);
    await repository.updateRecurrence("rec-1", { active: false });
    await repository.deleteRecurrence("rec-1");
    assert.equal(await repository.createGeneratedEntryIfMissing({ id: "generated" } as never), true);
    assert.equal(await repository.createGeneratedEntriesIfMissing([]), 0);
    assert.equal(calls.some((call) => call.key === "financialRecurrence.delete"), true);
  });

  it("agrupa checkpoints idênticos de materialização", async () => {
    const { calls, repository } = createRepository();
    const date = new Date("2026-09-01T00:00:00.000Z");
    await repository.updateRecurrenceMaterializationStates([]);
    await repository.updateRecurrenceMaterializationStates([
      { id: "rec-1", active: true, nextRunAt: date },
      { id: "rec-2", active: true, nextRunAt: date },
      { id: "rec-3", active: false, nextRunAt: date },
    ]);
    assert.equal(calls.filter((call) => call.key === "financialRecurrence.updateMany").length, 2);
    assert.equal(calls.filter((call) => call.key === "$transaction").length, 1);
  });

  it("cobre defaults de paginação, atenção e recorrências sem filtros", async () => {
    const { calls, repository } = createRepository({
      "financialEntry.findMany": [],
      "financialEntry.count": 0,
      "financialEntry.groupBy": [],
      "financialRecurrence.findMany": [],
    });
    const entries = await repository.findEntries("user", {});
    assert.deepEqual(entries.pagination, { page: 1, limit: 50, total: 0, totalPages: 1 });
    await repository.findOverviewAttention("user", {
      today: new Date("2026-08-01T00:00:00Z"),
      upcomingEnd: new Date("2026-08-08T00:00:00Z"),
    });
    await repository.findRecurrences("user", {});
    const recurrence = calls.find((call) => call.key === "financialRecurrence.findMany")!;
    assert.deepEqual((recurrence.args[0] as any).where, { userId: "user" });
  });

  it("monta todas as combinações alternativas do filtro de lançamentos", () => {
    const { repository } = createRepository();
    const internal = repository as any;
    assert.deepEqual(internal.buildEntryWhere("u", {}), {
      userId: "u", status: { not: FinancialEntryStatus.CANCELLED },
    });
    assert.deepEqual(internal.buildEntryWhere("u", {
      marketplaceAccountId: "account", marketplace: "SHOPEE", periodStart: new Date("2026-08-01T00:00:00Z"),
    }), {
      userId: "u", status: { not: FinancialEntryStatus.CANCELLED },
      marketplaceAccountId: "account",
      competenceDate: { gte: new Date("2026-08-01T00:00:00Z") },
    });
    assert.deepEqual(internal.buildEntryWhere("u", {
      marketplace: "SHOPEE", periodEnd: new Date("2026-08-31T00:00:00Z"),
    }), {
      userId: "u", status: { not: FinancialEntryStatus.CANCELLED },
      marketplaceAccount: { is: { marketplace: "SHOPEE" } },
      competenceDate: { lte: new Date("2026-08-31T00:00:00Z") },
    });
    const full = internal.buildEntryWhere("u", {
      type: FinancialEntryType.EXPENSE, status: FinancialEntryStatus.PAID,
      categoryId: "cat", dreGroup: FinancialDreGroup.COGS,
      accountIds: [], origin: FinancialEntryOrigin.IMPORTED, search: "taxa",
      periodStart: new Date("2026-08-01T00:00:00Z"), periodEnd: new Date("2026-08-31T00:00:00Z"),
    });
    assert.equal(full.type, FinancialEntryType.EXPENSE);
    assert.equal(full.status, FinancialEntryStatus.PAID);
    assert.deepEqual(full.marketplaceAccountId, { in: [] });
    assert.equal(full.OR.length, 3);
    assert.equal(full.competenceDate.gte instanceof Date, true);
    assert.equal(full.competenceDate.lte instanceof Date, true);
  });

  it("agrega statement com conta única e períodos em ordens opostas", async () => {
    const start = new Date("2026-08-01T00:00:00Z");
    const middle = new Date("2026-08-15T00:00:00Z");
    const end = new Date("2026-08-31T00:00:00Z");
    const { calls, repository } = createRepository({ "financialEntry.findMany": [] });
    await repository.aggregateManualStatementTotals("u", {
      marketplaceAccountId: "account", periodStart: start, periodEnd: end,
    });
    await repository.aggregateManualStatementTotals("u", {
      periodStart: start, periodEnd: end,
    });
    await repository.aggregateManualStatementTotalsForPeriods("u", {}, [
      { periodStart: start, periodEnd: middle },
      { periodStart: middle, periodEnd: end },
    ]);
    const where = (calls.find((call) => call.key === "financialEntry.findMany")!.args[0] as any).where;
    assert.equal(where.marketplaceAccountId, "account");
  });
});
