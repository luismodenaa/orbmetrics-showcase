import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FinancialService } from "@orbmetrics/core/financial/financial.service";

function createService(options: {
  repository?: Record<string, (...args: any[]) => unknown>;
  snapshot?: Record<string, (...args: any[]) => unknown>;
  costs?: Record<string, (...args: any[]) => unknown>;
} = {}) {
  const calls: Array<{ target: string; method: string; args: unknown[] }> = [];
  const wrap = (target: string, overrides: Record<string, (...args: any[]) => unknown>, defaults: Record<string, unknown>) =>
    new Proxy(overrides, {
      get: (source, method: string) => (...args: unknown[]) => {
        calls.push({ target, method, args });
        if (method in source) return Promise.resolve(source[method](...args));
        return Promise.resolve(defaults[method]);
      },
    });
  const repository = wrap("repository", options.repository ?? {}, {
    findCategories: [],
    findEntries: { rows: [], total: 0, summary: { manualRevenue: 0, totalRevenue: 0, balance: 0 } },
    findRecurrences: [],
  });
  const snapshot = wrap("snapshot", options.snapshot ?? {}, {
    getRevenue: [],
    sumAdSpend: 0,
    getCmvAndTaxes: { cmv: 0, taxes: 0 },
  });
  const costs = wrap("costs", options.costs ?? {}, {
    sumFees: 0,
    sumShipping: 0,
    sumAccountTax: 0,
  });
  const statement = wrap("statement", {}, {});
  const scope = wrap("scope", { resolve: async () => ["account-1"] }, {});
  const recurrence = wrap("recurrence", {}, {});
  return {
    calls,
    service: new FinancialService(
      repository as never,
      snapshot as never,
      costs as never,
      statement as never,
      scope as never,
      recurrence as never,
    ),
  };
}

const date = (day: number) => new Date(Date.UTC(2026, 7, day));
const category = (overrides: Record<string, unknown> = {}) => ({
  id: "category-1",
  userId: "user-1",
  name: "Receita",
  type: "REVENUE",
  active: true,
  isSystem: false,
  ...overrides,
});
const entry = (overrides: Record<string, unknown> = {}) => ({
  id: "entry-1",
  userId: "user-1",
  categoryId: "category-1",
  type: "REVENUE",
  competenceDate: date(1),
  marketplaceAccountId: "account-1",
  ...overrides,
});
const recurrence = (overrides: Record<string, unknown> = {}) => ({
  id: "recurrence-1",
  userId: "user-1",
  categoryId: "category-1",
  type: "REVENUE",
  description: "Mensalidade",
  startDate: date(1),
  endDate: null,
  marketplaceAccountId: null,
  ...overrides,
});

function statusOf(error: unknown): number | undefined {
  return (error as { getStatus?: () => number }).getStatus?.();
}

describe("FinancialService", () => {
  it("lista categorias com uso agregado e cria nome normalizado", async () => {
    const { service, calls } = createService({
      repository: {
        findCategories: async () => [{ ...category(), _count: { entries: 2, recurrences: 3 } }],
        findCategoryByNameForUser: async () => null,
        createCategory: async (data: unknown) => data,
      },
    });
    assert.equal((await service.listCategories("user-1", {}))[0]!.usageCount, 5);
    const created = await service.createCategory("user-1", { name: "  Nova  ", type: "REVENUE", active: true } as never);
    assert.equal(created.name, "Nova");
    assert.equal(created.userId, "user-1");
    assert.equal(created.isSystem, false);
    assert.equal(calls.filter((call) => call.method === "ensureSystemCategories").length, 2);
  });

  it("impede nome duplicado, categoria do sistema e troca de tipo em uso", async () => {
    const duplicate = createService({ repository: { findCategoryByNameForUser: async () => category() } });
    await assert.rejects(duplicate.service.createCategory("user-1", { name: "Receita", type: "REVENUE", active: true } as never), (error) => statusOf(error) === 400);
    await assert.rejects(duplicate.service.createCategory("user-1", { name: "   ", type: "REVENUE", active: true } as never), (error) => statusOf(error) === 400);

    const system = createService({ repository: { findCategoryForUser: async () => category({ isSystem: true }) } });
    await assert.rejects(system.service.updateCategory("user-1", "category-1", { name: "X" }), (error) => statusOf(error) === 400);
    await assert.rejects(system.service.deleteCategory("user-1", "category-1"), (error) => statusOf(error) === 400);

    const used = createService({ repository: { findCategoryForUser: async () => category(), countCategoryUsage: async () => 2 } });
    await assert.rejects(used.service.updateCategory("user-1", "category-1", { type: "EXPENSE" as never }), (error) => statusOf(error) === 400);
  });

  it("edita, desativa ou exclui categoria conforme uso", async () => {
    const editable = createService({
      repository: {
        findCategoryForUser: async () => category(),
        findCategoryByNameForUser: async () => category({ id: "category-1" }),
        countCategoryUsage: async () => 0,
        updateCategory: async (_id: string, data: unknown) => ({ ...category(), ...(data as object) }),
      },
    });
    assert.equal((await editable.service.updateCategory("user-1", "category-1", { name: "  Editada " })).name, "Editada");
    assert.equal(await editable.service.deleteCategory("user-1", "category-1"), null);

    const used = createService({
      repository: { findCategoryForUser: async () => category(), countCategoryUsage: async () => 1, updateCategory: async () => category({ active: false }) },
    });
    assert.equal((await used.service.deleteCategory("user-1", "category-1"))?.active, false);
  });

  it("aceita troca de tipo sem uso e rejeita categoria ausente ou global", async () => {
    const editable = createService({
      repository: {
        findCategoryForUser: async () => category(),
        countCategoryUsage: async () => 0,
        updateCategory: async (_id: string, data: unknown) => ({
          ...category(),
          ...(data as object),
        }),
      },
    });
    assert.equal(
      (await editable.service.updateCategory("user-1", "category-1", {
        type: "EXPENSE" as never,
      })).type,
      "EXPENSE",
    );

    const missing = createService({
      repository: { findCategoryForUser: async () => null },
    });
    await assert.rejects(
      missing.service.updateCategory("user-1", "missing", {}),
      (error) => statusOf(error) === 404,
    );

    const global = createService({
      repository: {
        findCategoryForUser: async () => category({ userId: null }),
      },
    });
    await assert.rejects(
      global.service.updateCategory("user-1", "category-1", {}),
      (error) => statusOf(error) === 400,
    );
  });

  it("lista lançamentos com escopo e injeta contribuição líquida de marketplace", async () => {
    const { service, calls } = createService({
      repository: {
        findEntries: async () => ({ rows: [], total: 0, summary: { manualRevenue: 20, totalRevenue: 20, balance: 5 } }),
      },
      snapshot: {
        getRevenue: async () => [{ revenue: 200 }, { revenue: 50 }],
        sumAdSpend: async () => 10,
        getCmvAndTaxes: async () => ({ cmv: 40, taxes: 2 }),
      },
      costs: { sumFees: async () => 25, sumShipping: async () => 15, sumAccountTax: async () => 8 },
    });
    const result = await service.listEntries("user-1", {
      periodStart: date(1), periodEnd: date(31), marketplaceAccountId: "account-1",
    } as never, "UTC");
    assert.equal(result.summary.marketplaceContributionAfterAds, 150);
    assert.equal(result.summary.totalRevenue, 170);
    assert.equal(result.summary.balance, 155);
    assert.equal(calls.some((call) => call.target === "scope" && call.method === "resolve"), true);
    assert.equal(calls.some((call) => call.target === "recurrence" && call.method === "ensureMaterializedThrough"), true);
  });

  it("valida período e mantém summary original quando contribuição não se aplica", async () => {
    const { service } = createService();
    await assert.rejects(service.listEntries("user-1", { periodStart: date(2), periodEnd: date(1) } as never), (error) => statusOf(error) === 400);
    const result = await service.listEntries("user-1", { origin: "MANUAL" } as never);
    assert.deepEqual(result.summary, { manualRevenue: 0, totalRevenue: 0, balance: 0 });
  });

  it("valida categoria do filtro e atalhos de contribuição financeira", async () => {
    const inactive = createService({
      repository: {
        findCategoryForUser: async () => category({ active: false }),
      },
    });
    await assert.rejects(
      inactive.service.listEntries("user-1", { categoryId: "category-1" } as never),
      (error) => statusOf(error) === 400,
    );

    const { service, calls } = createService({
      repository: {
        findCategoryForUser: async () => category(),
      },
    });
    for (const filters of [
      { periodStart: date(1), periodEnd: date(2), categoryId: "category-1" },
      { periodStart: date(1), periodEnd: date(2), type: "EXPENSE" },
      { periodStart: date(1), periodEnd: date(2), status: "PENDING" },
    ]) {
      await service.listEntries("user-1", filters as never);
    }
    assert.equal(
      calls.some((call) => call.target === "snapshot" && call.method === "getRevenue"),
      false,
    );
  });

  it("monta filtros de snapshot por marketplace ou sem escopo", async () => {
    const marketplace = createService();
    await (marketplace.service as any)
      .getMarketplaceContributionAfterAdsForEntriesSummary(
        "user-1",
        {
          periodStart: date(1),
          periodEnd: date(2),
          marketplace: "MERCADO_LIVRE",
        },
        "UTC",
      );
    const marketplaceCall = marketplace.calls.find(
      (call) => call.target === "snapshot" && call.method === "getRevenue",
    );
    assert.equal((marketplaceCall?.args[1] as any).marketplace, "MERCADO_LIVRE");

    const unscoped = createService();
    await unscoped.service.listEntries("user-1", {
      periodStart: date(1),
      periodEnd: date(2),
    } as never);
    const unscopedCall = unscoped.calls.find(
      (call) => call.target === "snapshot" && call.method === "getRevenue",
    );
    assert.equal("marketplace" in (unscopedCall?.args[1] as object), false);
    assert.equal("accountIds" in (unscopedCall?.args[1] as object), false);
  });

  it("cria, atualiza e exclui lançamento com stale nas duas datas", async () => {
    const existing = entry();
    const { service, calls } = createService({
      repository: {
        findCategoryForUser: async () => category(),
        createEntry: async (data: unknown) => ({ ...entry(), ...(data as object) }),
        findEntryForUser: async () => existing,
        updateEntry: async (_id: string, data: unknown) => ({ ...existing, competenceDate: date(2), ...(data as object) }),
      },
    });
    const created = await service.createEntry("user-1", {
      categoryId: "category-1", type: "REVENUE" as never, competenceDate: date(1), amount: 100,
      marketplaceAccountId: " account-1 ", description: "  Venda  ", notes: "   ", status: "PAID" as never,
    } as never);
    assert.equal(created.description, "Venda");
    assert.equal(created.notes, null);
    assert.equal(created.marketplaceAccountId, "account-1");
    const updated = await service.updateEntry("user-1", "entry-1", { competenceDate: date(2), description: null, notes: " nota " } as never);
    assert.equal(updated.notes, "nota");
    await service.deleteEntry("user-1", "entry-1");
    assert.equal(calls.filter((call) => call.target === "statement" && call.method === "markStaleForEntryDate").length, 4);
    assert.equal(calls.some((call) => call.method === "deleteEntry"), true);
  });

  it("rejeita categoria incompatível, conta vazia e entidades ausentes", async () => {
    const expense = createService({ repository: { findCategoryForUser: async () => category({ type: "EXPENSE" }) } });
    await assert.rejects(expense.service.createEntry("user-1", { categoryId: "category-1", type: "REVENUE", marketplaceAccountId: null } as never), (error) => statusOf(error) === 400);
    const account = createService({ repository: { findCategoryForUser: async () => category() } });
    await assert.rejects(account.service.createEntry("user-1", { categoryId: "category-1", type: "REVENUE", marketplaceAccountId: " " } as never), (error) => statusOf(error) === 400);
    const missing = createService();
    await assert.rejects(missing.service.updateEntry("user-1", "missing", {}), (error) => statusOf(error) === 404);
    await assert.rejects(missing.service.deleteEntry("user-1", "missing"), (error) => statusOf(error) === 404);

    const revenueCategory = createService({
      repository: { findCategoryForUser: async () => category() },
    });
    await assert.rejects(
      revenueCategory.service.createEntry("user-1", {
        categoryId: "category-1",
        type: "EXPENSE",
      } as never),
      (error) => statusOf(error) === 400,
    );
  });

  it("gerencia recorrências, defaults e materialização", async () => {
    const existing = recurrence();
    const { service, calls } = createService({
      repository: {
        findCategoryForUser: async () => category(),
        findRecurrences: async () => [existing],
        createRecurrence: async (data: unknown) => ({ ...existing, ...(data as object) }),
        findRecurrenceForUser: async () => existing,
        updateRecurrence: async (_id: string, data: unknown) => ({ ...existing, ...(data as object) }),
      },
    });
    assert.equal((await service.listRecurrences("user-1", { marketplaceAccountId: "account-1" }))[0]!.id, "recurrence-1");
    const created = await service.createRecurrence("user-1", {
      categoryId: "category-1", type: "REVENUE" as never, description: "  Mensal ", startDate: date(1), marketplaceAccountId: null,
    } as never, "UTC");
    assert.equal(created.description, "Mensal");
    assert.equal(created.frequency, "MONTHLY");
    const updated = await service.updateRecurrence("user-1", "recurrence-1", { description: "  Nova " } as never);
    assert.equal(updated.description, "Nova");
    await service.deleteRecurrence("user-1", "recurrence-1");
    assert.equal(calls.filter((call) => call.target === "recurrence" && call.method === "ensureRecurrenceMaterializedThrough").length, 2);
  });

  it("atualiza recorrência com conta, data final e frequência explícitas", async () => {
    const existing = recurrence({
      categoryId: "expense-category",
      type: "EXPENSE",
    });
    const { service, calls } = createService({
      repository: {
        findCategoryForUser: async () => category({
          id: "expense-category",
          type: "EXPENSE",
        }),
        createRecurrence: async (data: unknown) => ({
          ...existing,
          ...(data as object),
        }),
        findRecurrenceForUser: async () => existing,
        updateRecurrence: async (_id: string, data: unknown) => ({
          ...existing,
          ...(data as object),
        }),
      },
    });
    const created = await service.createRecurrence("user-1", {
      categoryId: "expense-category",
      type: "EXPENSE",
      description: "Semanal",
      startDate: date(1),
      frequency: "WEEKLY",
    } as never);
    assert.equal(created.frequency, "WEEKLY");

    const updated = await service.updateRecurrence("user-1", "recurrence-1", {
      marketplaceAccountId: " account-2 ",
      endDate: null,
    } as never, "UTC");
    assert.equal(updated.marketplaceAccountId, "account-2");
    assert.equal(updated.endDate, null);
    assert.equal(
      calls.some((call) => call.target === "scope" && call.method === "resolve"),
      true,
    );
  });

  it("rejeita recorrência ausente, descrição vazia e datas invertidas", async () => {
    const validCategory = { findCategoryForUser: async () => category() };
    const { service } = createService({ repository: validCategory });
    await assert.rejects(service.createRecurrence("user-1", { categoryId: "category-1", type: "REVENUE", description: " ", startDate: date(1) } as never), (error) => statusOf(error) === 400);
    await assert.rejects(service.createRecurrence("user-1", { categoryId: "category-1", type: "REVENUE", description: "X", startDate: date(2), endDate: date(1) } as never), (error) => statusOf(error) === 400);
    await assert.rejects(service.updateRecurrence("user-1", "missing", {}), (error) => statusOf(error) === 404);
    await assert.rejects(service.deleteRecurrence("user-1", "missing"), (error) => statusOf(error) === 404);
  });
});
