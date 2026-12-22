import * as assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FinancialService } from "@orbmetrics/core/financial/financial.service";
import { FinancialStatementSnapshotService } from "@orbmetrics/core/financial/financial-statement-snapshot.service";
import { MCP_TOOL_CATALOG } from "@orbmetrics/core/customer-mcp/helpers/mcp-tool-catalog";
import { McpFinancialReadService } from "@orbmetrics/core/customer-mcp/services/mcp-financial-read.service";
import { McpToolError } from "@orbmetrics/core/customer-mcp/interfaces/mcp-tool.types";
import { callContext, memberContext } from "./fakes";

/**
 * Real FinancialStatementSnapshotService.getStoredMonthlyDre and FinancialService.listEntriesReadOnly, wired the
 * way the MCP process wires them. Every dependency those two methods must NOT use is a trap that fails the test
 * when anything on it is touched (recompute, recurrence materialization, category seeding, orders, sync, scope
 * resolution, writes).
 */
const trap = (name: string) =>
  new Proxy({}, { get: (_target, member) => () => { throw new Error(`forbidden call: ${name}.${String(member)}`); } });

function stack() {
  const statementCalls: Array<{ method: string; args: any }> = [];
  const entryCalls: Array<{ method: string; args: any }> = [];
  let stored: any = null;
  const statementRepository = new Proxy(
    {},
    {
      get: (_target, method: string) => async (args: unknown) => {
        statementCalls.push({ method, args });
        if (method !== "findByScope") throw new Error(`forbidden call: statementRepository.${method}`);
        return stored;
      },
    },
  );
  const financialRepository = new Proxy(
    {},
    {
      get: (_target, method: string) => async (...args: unknown[]) => {
        entryCalls.push({ method, args });
        if (method !== "findEntries") throw new Error(`forbidden call: financialRepository.${method}`);
        return { rows: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 1 }, summary: { revenue: 1 } };
      },
    },
  );
  const statements = new FinancialStatementSnapshotService(
    statementRepository as never,
    financialRepository as never,
    trap("snapshotRepository") as never,
    trap("orderCostsQuery") as never,
    trap("scopeService") as never,
  );
  const financial = new FinancialService(
    financialRepository as never,
    trap("snapshotRepository") as never,
    trap("orderCostsQuery") as never,
    trap("statementService") as never,
    trap("scopeService") as never,
    trap("recurrenceGeneration") as never,
  );
  return {
    service: new McpFinancialReadService(statements, financial),
    statementCalls,
    entryCalls,
    store: (snapshot: unknown) => (stored = snapshot),
  };
}

const snapshot = (overrides: Record<string, unknown> = {}) => ({
  status: "COMPLETE",
  computedAt: new Date("2026-11-01T10:00:00.000Z"),
  sourceUpdatedAt: new Date("2026-11-01T09:00:00.000Z"),
  payload: { kpis: { grossRevenue: 100 }, lines: [{ key: "a" }], },
  ...overrides,
});
const range = { dateFrom: "2026-10-01", dateTo: "2026-10-31" };

describe("customer MCP financial reads are read-only and use the stored paths", () => {
  it("the DRE only reads the stored monthly statement: one findByScope, no recompute, no marking stale", async () => {
    const s = stack();
    s.store(null);
    const result = await s.service.dre(callContext(), { month: "2026-10" }, ["acc-1", "acc-2"]);
    assert.deepEqual(s.statementCalls.map((call) => call.method), ["findByScope"]);
    assert.equal(s.statementCalls[0].args.userId, "owner-1");
    assert.equal(s.statementCalls[0].args.marketplaceAccountId, null, "owner-level statement for a connection covering every account");
    assert.equal(s.entryCalls.length, 0);
    assert.equal(result.data.status, "MISSING", "a missing snapshot is reported, not computed");
    assert.equal(result.data.kpis, null);
    assert.equal(result.dataPresent, false);
    assert.equal(result.currency, "BRL");
  });

  it("an account-scoped DRE reads that account's statement; a restricted connection never gets the tenant-wide one", async () => {
    const s = stack();
    const restricted = callContext({ coversAllOwnerAccounts: false });
    await s.service.dre(restricted, { month: "2026-10", marketplaceAccountId: "acc-1" }, ["acc-1"]);
    assert.equal(s.statementCalls[0].args.marketplaceAccountId, "acc-1");
    await assert.rejects(s.service.dre(restricted, { month: "2026-10" }, ["acc-1"]), (error: unknown) => error instanceof McpToolError && error.code === "FORBIDDEN");
    assert.equal(s.statementCalls.length, 1, "the refused call never reached storage");
  });

  it("entries run validatePeriod + findEntries only: no recurrence materialization, no category seeding, no summary, no scope resolution", async () => {
    const s = stack();
    const result = await s.service.entries(callContext(), { ...range }, ["acc-1", "acc-2"], false);
    assert.deepEqual(s.entryCalls.map((call) => call.method), ["findEntries"]);
    assert.equal(s.entryCalls[0].args[0], "owner-1");
    assert.equal("accountIds" in s.entryCalls[0].args[1], false, "owner-level entries included only for full coverage without a subset");
    assert.equal("summary" in result.data, false, "the repository summary is never returned");
    assert.equal(result.currency, "BRL");
    const restricted = await s.service.entries(callContext({ coversAllOwnerAccounts: false }), { ...range }, ["acc-1"], false);
    assert.deepEqual(s.entryCalls[1].args[1].accountIds, ["acc-1"]);
    assert.equal(restricted.accountsQueried, 1);
    await s.service.entries(callContext(), { ...range }, ["acc-1"], true);
    assert.deepEqual(s.entryCalls[2].args[1].accountIds, ["acc-1"], "an explicit subset never widens to owner-level entries");
  });

  it("an invalid period is refused before any storage access", async () => {
    const s = stack();
    for (const bad of [{ dateFrom: "2026-10-31", dateTo: "2026-10-01" }, { dateFrom: "x", dateTo: "y" }]) {
      await assert.rejects(s.service.entries(callContext(), bad, ["acc-1"], false), (error: unknown) => error instanceof McpToolError && error.code === "INVALID_ARGUMENTS");
    }
    await assert.rejects(s.service.dre(callContext(), { month: "2026-13" }, ["acc-1"]), (error: unknown) => error instanceof McpToolError);
    assert.equal(s.entryCalls.length + s.statementCalls.length, 0);
  });

  it("DRE and entries are independent permissions in the catalog, and neither is implied by the other or by Ads", () => {
    const screens = Object.fromEntries(MCP_TOOL_CATALOG.map((tool) => [tool.name, tool.requiredScreens]));
    assert.deepEqual(screens.get_financial_dre, ["financial.dre"]);
    assert.deepEqual(screens.list_financial_entries, ["financial.entries"]);
    const adsOnly = memberContext({ "ads.campaigns": { access: "read" } });
    assert.equal(adsOnly.permissions?.["financial.dre"], undefined);
    assert.equal(adsOnly.permissions?.["financial.entries"], undefined);
  });
});
