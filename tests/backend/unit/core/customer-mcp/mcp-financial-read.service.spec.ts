import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { McpFinancialReadService } from "@orbmetrics/core/customer-mcp/services/mcp-financial-read.service";
import { McpToolError } from "@orbmetrics/core/customer-mcp/interfaces/mcp-tool.types";
import { callContext } from "./fakes";

const COMPUTED = new Date("2026-11-01T10:00:00.000Z");

function dre(status: string) {
  return {
    status,
    computedAt: status === "MISSING" ? null : COMPUTED,
    kpis: { grossRevenue: 0, netProfit: 0 },
    lines: status === "MISSING" ? [] : [{ key: "a" }, { key: "b" }],
  };
}

function fixture(status = "COMPLETE", rowOverrides: Record<string, unknown> = {}) {
  const dreCalls: unknown[][] = [];
  const entryCalls: Array<{ userId: string; filters: Record<string, unknown> }> = [];
  const statements = {
    getStoredMonthlyDre: async (...args: unknown[]) => {
      dreCalls.push(args);
      return dre(status);
    },
  };
  const row = {
    id: "e1",
    competenceDate: new Date("2026-10-15T00:00:00.000Z"),
    cashDate: null,
    dueDate: new Date("2026-10-20T00:00:00.000Z"),
    type: "EXPENSE",
    status: "PENDING",
    origin: "MANUAL",
    amount: 12.5,
    category: { name: "Frete", dreGroup: "VARIABLE_COST", id: "secret-category-id" },
    marketplaceAccountId: null,
    description: "x".repeat(300),
    ...rowOverrides,
    notes: "private note",
    dedupeKey: "k",
    recurrenceId: "r",
  };
  const financial = {
    listEntriesReadOnly: async (userId: string, filters: Record<string, unknown>) => {
      entryCalls.push({ userId, filters });
      return { rows: [row], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 }, summary: { revenue: 1 } };
    },
  };
  return { service: new McpFinancialReadService(statements as never, financial as never), dreCalls, entryCalls };
}

const range = { dateFrom: "2026-10-01", dateTo: "2026-10-31" };

describe("McpFinancialReadService.dre", () => {
  it("reads the stored monthly statement without recomputing, with the computation instant", async () => {
    const { service, dreCalls } = fixture("COMPLETE");
    const result = await service.dre(callContext(), { month: "2026-10" }, ["acc-1", "acc-2"]);
    assert.deepEqual(dreCalls[0], ["owner-1", "2026-10", null]);
    assert.equal(result.syncedAt, COMPUTED.toISOString());
    assert.equal(result.coverageStatus, "complete");
    assert.equal(result.resultCount, 2);
    assert.equal(result.period?.kind, "month");
  });

  it("reports a missing snapshot as unavailable, never as zeros", async () => {
    const { service } = fixture("MISSING");
    const result = await service.dre(callContext(), { month: "2026-10" }, ["acc-1", "acc-2"]);
    assert.equal(result.data.kpis, null);
    assert.deepEqual(result.data.lines, []);
    assert.equal(result.data.status, "MISSING");
    assert.equal(result.coverageStatus, "unavailable");
    assert.equal(result.syncedAt, undefined);
    assert.match(result.notes?.join(" ") ?? "", /Não há snapshot/);
  });

  it("marks partial and stale statements honestly", async () => {
    const partial = await fixture("PARTIAL").service.dre(callContext(), { month: "2026-10" }, ["acc-1", "acc-2"]);
    assert.equal(partial.coverageStatus, "partial");
    const stale = await fixture("STALE").service.dre(callContext(), { month: "2026-10" }, ["acc-1", "acc-2"]);
    assert.equal(stale.coverageStatus, "partial");
    assert.match(stale.notes?.join(" ") ?? "", /desatualizado/);
  });

  it("validates the month format", async () => {
    const { service, dreCalls } = fixture();
    for (const month of ["2026-13", "2026-1", "26-10", "2026-10-01"]) {
      await assert.rejects(service.dre(callContext(), { month }, ["acc-1", "acc-2"]), (error: unknown) => error instanceof McpToolError && error.code === "INVALID_ARGUMENTS");
    }
    assert.equal(dreCalls.length, 0);
  });

  it("serves the tenant-wide DRE only to connections that cover every account", async () => {
    const { service, dreCalls } = fixture();
    const restricted = callContext({ coversAllOwnerAccounts: false });
    await assert.rejects(service.dre(restricted, { month: "2026-10" }, ["acc-1"]), (error: unknown) => error instanceof McpToolError && error.code === "FORBIDDEN");
    assert.equal(dreCalls.length, 0);
    const scoped = await service.dre(restricted, { month: "2026-10", marketplaceAccountId: "acc-1" }, ["acc-1"]);
    assert.deepEqual(dreCalls[0], ["owner-1", "2026-10", "acc-1"]);
    assert.equal(scoped.accountsQueried, 1);
  });
});

describe("McpFinancialReadService.entries", () => {
  it("returns only the minimal fields and caps free text", async () => {
    const { service } = fixture();
    const result = await service.entries(callContext(), { ...range }, ["acc-1", "acc-2"], false);
    const entry = (result.data.entries as Array<Record<string, unknown>>)[0];
    assert.deepEqual(Object.keys(entry).sort(), [
      "amount", "cashDate", "category", "competenceDate", "description", "dueDate", "id", "marketplaceAccountId", "origin", "status", "type",
    ]);
    assert.deepEqual(entry.category, { name: "Frete", dreGroup: "VARIABLE_COST" });
    assert.equal((entry.description as string).length, 200);
    assert.equal(entry.competenceDate, "2026-10-15");
    assert.equal(entry.dueDate, "2026-10-20");
    assert.equal("summary" in result.data, false);
    assert.equal(result.period?.dateTo, "2026-10-31");
  });

  it("limits a restricted connection to its accounts and excludes account-less entries", async () => {
    const { service, entryCalls } = fixture();
    await service.entries(callContext({ coversAllOwnerAccounts: false }), { ...range }, ["acc-1"], false);
    assert.deepEqual(entryCalls[0].filters.accountIds, ["acc-1"]);
    assert.equal(entryCalls[0].userId, "owner-1");
  });

  it("includes the whole business only for full coverage without a requested subset", async () => {
    const { service, entryCalls } = fixture();
    await service.entries(callContext(), { ...range }, ["acc-1", "acc-2"], false);
    assert.equal("accountIds" in entryCalls[0].filters, false);
    await service.entries(callContext(), { ...range }, ["acc-1"], true);
    assert.deepEqual(entryCalls[1].filters.accountIds, ["acc-1"]);
  });

  it("returns an empty unavailable page when no account is authorized and not whole-business", async () => {
    const { service, entryCalls } = fixture();
    const result = await service.entries(callContext({ coversAllOwnerAccounts: false, accounts: [], accountIds: [] }), { ...range }, [], false);
    assert.equal(entryCalls.length, 0);
    assert.equal(result.coverageStatus, "unavailable");
    assert.deepEqual(result.data.entries, []);
  });

  it("maps filters, clamps paging and rejects bad or oversized ranges", async () => {
    const { service, entryCalls } = fixture();
    await service.entries(callContext(), { ...range, type: "EXPENSE", status: "PAID", dreGroup: "COGS", search: "frete", page: 0, limit: 999 }, ["acc-1"], false);
    const filters = entryCalls[0].filters;
    assert.equal(filters.type, "EXPENSE");
    assert.equal(filters.status, "PAID");
    assert.equal(filters.dreGroup, "COGS");
    assert.equal(filters.search, "frete");
    assert.equal(filters.page, 1);
    assert.equal(filters.limit, 50);
    assert.equal((filters.periodStart as Date).toISOString(), "2026-10-01T00:00:00.000Z");
    assert.equal((filters.periodEnd as Date).toISOString(), "2026-10-31T23:59:59.999Z");
    for (const bad of [
      { dateFrom: "2026-10-31", dateTo: "2026-10-01" },
      { dateFrom: "2024-01-01", dateTo: "2026-01-01" },
      { dateFrom: "2026-02-30", dateTo: "2026-03-01" },
      { dateFrom: "x", dateTo: "y" },
    ]) {
      await assert.rejects(service.entries(callContext(), bad, ["acc-1"], false), (error: unknown) => error instanceof McpToolError && error.code === "INVALID_ARGUMENTS");
    }
  });
});

describe("McpFinancialReadService effective scope and proven data presence", () => {
  it("counts the DRE effective scope instead of the whole connection scope", async () => {
    const { service, dreCalls } = fixture();
    const twoAccounts = callContext({ coversAllOwnerAccounts: false, effectiveAccountIds: ["acc-2"] });
    const scoped = await service.dre(twoAccounts, { month: "2026-10", marketplaceAccountId: "acc-2" }, twoAccounts.effectiveAccountIds);
    assert.deepEqual(dreCalls[0], ["owner-1", "2026-10", "acc-2"]);
    assert.equal(scoped.accountsQueried, 1);
    const whole = await service.dre(callContext(), { month: "2026-10" }, ["acc-1", "acc-2"]);
    assert.equal(whole.accountsQueried, 2);
    assert.deepEqual(dreCalls[1], ["owner-1", "2026-10", null], "coversAllOwnerAccounts keeps the tenant-wide statement");
  });

  it("entries query only the effective subset and keep whole-business for full coverage", async () => {
    const { service, entryCalls } = fixture();
    const context = callContext({ coversAllOwnerAccounts: true, effectiveAccountIds: ["acc-1"] });
    const subset = await service.entries(context, { ...range }, context.effectiveAccountIds, true);
    assert.deepEqual(entryCalls[0].filters.accountIds, ["acc-1"]);
    assert.equal(subset.accountsQueried, 1);
    const whole = await service.entries(callContext(), { ...range }, ["acc-1", "acc-2"], false);
    assert.equal("accountIds" in entryCalls[1].filters, false);
    assert.equal(whole.accountsQueried, 2);
  });

  it("proves presence from the stored statement and rows, never from counts of fabricated summaries", async () => {
    assert.equal((await fixture("COMPLETE").service.dre(callContext(), { month: "2026-10" }, ["acc-1"])).dataPresent, true);
    assert.equal((await fixture("MISSING").service.dre(callContext(), { month: "2026-10" }, ["acc-1"])).dataPresent, false);
    assert.equal((await fixture().service.entries(callContext(), { ...range }, ["acc-1"], false)).dataPresent, true);
  });
});

describe("McpFinancialReadService currency", () => {
  it("declares BRL in the DRE, the entries and the empty entries page, without unknown-currency claims", async () => {
    const { service } = fixture("COMPLETE");
    const dre = await service.dre(callContext(), { month: "2026-10" }, ["acc-1"]);
    const entries = await service.entries(callContext(), { ...range }, ["acc-1"], false);
    const empty = await service.entries(callContext({ coversAllOwnerAccounts: false, accounts: [], accountIds: [] }), { ...range }, [], false);
    const missing = await fixture("MISSING").service.dre(callContext(), { month: "2026-10" }, ["acc-1"]);
    for (const result of [dre, entries, empty, missing]) {
      assert.equal(result.currency, "BRL");
      assert.doesNotMatch((result.notes ?? []).join(" "), /não registra moeda|entre moedas|desconhecid/i);
    }
    assert.match((dre.notes ?? []).join(" "), /BRL/);
  });
});

describe("McpFinancialReadService entry dates are real civil days", () => {
  const accounts = ["acc-1"];

  it("regression: 2026-02-30 used to query March and report February; it is now refused before any storage access", async () => {
    const { service, entryCalls } = fixture();
    for (const bad of [
      { dateFrom: "2026-02-30", dateTo: "2026-03-05" },
      { dateFrom: "2026-02-01", dateTo: "2026-02-30" },
      { dateFrom: "2026-02-29", dateTo: "2026-03-01" },
      { dateFrom: "2026-13-01", dateTo: "2026-13-02" },
      { dateFrom: "2026-04-31", dateTo: "2026-05-02" },
    ]) {
      await assert.rejects(service.entries(callContext(), bad, accounts, false), (error: unknown) => error instanceof McpToolError && error.code === "INVALID_ARGUMENTS", JSON.stringify(bad));
    }
    assert.equal(entryCalls.length, 0);
  });

  it("accepts 29/02 only in leap years and keeps the civil keys as the effective period", async () => {
    const { service, entryCalls } = fixture();
    const leap = await service.entries(callContext(), { dateFrom: "2028-02-29", dateTo: "2028-03-01" }, accounts, false);
    assert.deepEqual([leap.period?.dateFrom, leap.period?.dateTo], ["2028-02-29", "2028-03-01"]);
    assert.equal((entryCalls[0].filters.periodStart as Date).toISOString(), "2028-02-29T00:00:00.000Z");
    await assert.rejects(service.entries(callContext(), { dateFrom: "2027-02-29", dateTo: "2027-03-01" }, accounts, false), (error: unknown) => error instanceof McpToolError);
    assert.equal(entryCalls.length, 1);
  });

  it("keeps ordering and the inclusive 366-day limit for real dates", async () => {
    const { service, entryCalls } = fixture();
    await assert.rejects(service.entries(callContext(), { dateFrom: "2026-03-02", dateTo: "2026-03-01" }, accounts, false), (error: unknown) => error instanceof McpToolError);
    await service.entries(callContext(), { dateFrom: "2026-01-01", dateTo: "2027-01-01" }, accounts, false);
    assert.equal(entryCalls.length, 1, "366 days inclusive is accepted");
    await assert.rejects(service.entries(callContext(), { dateFrom: "2026-01-01", dateTo: "2027-01-02" }, accounts, false), (error: unknown) => error instanceof McpToolError);
    assert.equal(entryCalls.length, 1, "367 days is refused before storage");
  });
});

describe("McpFinancialReadService entry optional fields", () => {
  it("keeps a paid entry's cash date and returns null (not a made-up value) for a missing due date and description", async () => {
    const { service } = fixture("COMPLETE", { cashDate: new Date("2026-10-16T00:00:00.000Z"), dueDate: null, description: null, status: "PAID" });
    const result = await service.entries(callContext(), { ...range }, ["acc-1"], false);
    const entry = (result.data.entries as Array<Record<string, unknown>>)[0];
    assert.equal(entry.cashDate, "2026-10-16");
    assert.equal(entry.dueDate, null);
    assert.equal(entry.description, null);
    assert.equal(entry.competenceDate, "2026-10-15");
  });
});
