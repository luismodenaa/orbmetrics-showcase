import * as assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { McpAdsReadService } from "@orbmetrics/core/customer-mcp/services/mcp-ads-read.service";
import { calculateAdsItemFinancials, resolveAdsAttributedProductCost } from "@orbmetrics/core/ads-analytics/queries/ads-item-financials.helpers";
import { McpToolError } from "@orbmetrics/core/customer-mcp/interfaces/mcp-tool.types";
import { callContext } from "./fakes";

const AT = Date.parse("2026-11-08T02:30:00.000Z");

function metaOf(freshness: "current" | "partial" | "unavailable", expected = 2, ok = 2) {
  return {
    dataThrough: "2026-11-06",
    freshness,
    coverage: { expectedAccounts: expected, successfulAccounts: ok, failedAccounts: expected - ok, unsupportedAccounts: 0 },
    metricAvailability: { adSpend: "available" },
    attributionModels: ["DIRECT_INDIRECT_ADDITIVE"],
  };
}

const WINDOW = {
  rows: 2, withEstimate: 2, withBasis: 2, withComputedAt: 2, bases: ["CURRENT_REGISTERED_UNIT_COST"],
  computedAtFrom: new Date("2026-11-04T09:00:00.000Z"), computedAtTo: new Date("2026-11-06T09:00:00.000Z"),
};
type EstimateWindow = typeof WINDOW;
interface CostsDouble {
  costCalls: Array<{ ownerId: string; accountIds: string[]; dateFrom: Date; dateTo: Date }>;
  costs: { costEstimateWindow: (scope: { ownerId: string; accountIds: string[]; dateFrom: Date; dateTo: Date }) => Promise<EstimateWindow> };
}
function costsDouble(window: EstimateWindow | ((accountIds: string[]) => EstimateWindow) = WINDOW): CostsDouble {
  const costCalls: CostsDouble["costCalls"] = [];
  return {
    costCalls,
    costs: {
      costEstimateWindow: async (scope) => {
        costCalls.push(scope);
        return typeof window === "function" ? window(scope.accountIds) : window;
      },
    },
  };
}

function fixture(meta = metaOf("current"), rollups: { skipDays?: string[]; skipAccounts?: string[]; window?: EstimateWindow } = {}) {
  const cost = costsDouble(rollups.window);
  const rollupCalls: Array<{ userId: string; filters: { dateFrom: Date; dateTo: Date; accountIds: string[] } }> = [];
  const adsSnapshots = {
    // One persisted daily rollup (an explicit zero) per account and day, except what the scenario removes.
    getDailyAccountRollupsByUserId: async (userId: string, filters: { dateFrom: Date; dateTo: Date; accountIds: string[] }) => {
      rollupCalls.push({ userId, filters });
      const out: Array<{ marketplaceAccountId: string; date: Date; adSpend: number }> = [];
      for (const account of filters.accountIds) {
        if (rollups.skipAccounts?.includes(account)) continue;
        for (let at = filters.dateFrom.getTime(); at <= filters.dateTo.getTime(); at += 86_400_000) {
          const date = new Date(at);
          if (rollups.skipDays?.includes(date.toISOString().slice(0, 10))) continue;
          out.push({ marketplaceAccountId: account, date, adSpend: 0 });
        }
      }
      return out;
    },
  };
  const calls: Array<{ query: string; userId: string; filters: Record<string, unknown>; campaignId?: string }> = [];
  const rows = Array.from({ length: 25 }, (_, index) => ({ campaignId: `c${index}` }));
  const summary = {
    activeCampaigns: 25, totalAdSpend: 10, avgRoas: 2, avgAcos: 5, healthyCampaigns: 20, criticalCampaigns: 1,
    orbScore: { huge: true }, diagnostics: ["x"],
  };
  const record = (query: string, value: unknown) => ({
    execute: async (userId: string, ...rest: unknown[]) => {
      const filters = (rest.length === 2 ? rest[1] : rest[0]) as Record<string, unknown>;
      calls.push({ query, userId, filters, campaignId: rest.length === 2 ? (rest[0] as string) : undefined });
      return value;
    },
  });
  const service = new McpAdsReadService(
    record("overview", { meta, kpis: { adSpend: 1 } }) as never,
    record("campaigns", { meta, campaigns: rows, total: 25, summary }) as never,
    record("detail", { meta, campaign: { campaignId: "c1" }, items: [] }) as never,
    record("items", { meta, items: rows, total: 25 }) as never,
    adsSnapshots as never,
    cost.costs as never,
  );
  return { service, calls, rollupCalls, costCalls: cost.costCalls };
}

describe("McpAdsReadService", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  it("resolves 1d as yesterday and exposes the source freshness and coverage", async () => {
    const { service, calls } = fixture();
    const result = await service.overview(callContext(), { period: "1d" }, ["acc-1", "acc-2"]);
    assert.deepEqual(result.period, { dateFrom: "2026-11-06", dateTo: "2026-11-06", kind: "civil-day-keys" });
    assert.equal(result.dataThrough, "2026-11-06");
    assert.equal(result.coverageStatus, "complete");
    assert.equal(result.accountsWithData, 2);
    assert.deepEqual(calls[0].filters.accountIds, ["acc-1", "acc-2"]);
    assert.equal(calls[0].userId, "owner-1");
    assert.match(result.notes?.join(" ") ?? "", /D-1/);
    assert.deepEqual(result.data.metricAvailability, { adSpend: "available" });
  });

  it("maps partial and unavailable source states honestly", async () => {
    const partial = await fixture(metaOf("partial", 2, 1)).service.overview(callContext(), {}, ["acc-1"]);
    assert.equal(partial.coverageStatus, "partial");
    const empty = await fixture(metaOf("current", 0, 0)).service.overview(callContext(), {}, ["acc-1"]);
    assert.equal(empty.coverageStatus, "partial");
    const down = await fixture(metaOf("unavailable", 2, 0)).service.overview(callContext(), {}, ["acc-1"]);
    assert.equal(down.coverageStatus, "unavailable");
  });

  it("rejects periods that include today", async () => {
    const { service, calls } = fixture();
    await assert.rejects(
      service.overview(callContext(), { dateFrom: "2026-11-01", dateTo: "2026-11-07" }, ["acc-1"]),
      (error: unknown) => error instanceof McpToolError && error.code === "INVALID_ARGUMENTS",
    );
    assert.equal(calls.length, 0);
  });

  it("never queries without an authorized account", async () => {
    const { service, calls } = fixture();
    const results = [
      await service.overview(callContext(), {}, []),
      await service.campaigns(callContext(), {}, []),
      await service.items(callContext(), {}, []),
    ];
    assert.equal(calls.length, 0);
    results.forEach((result) => assert.equal(result.coverageStatus, "unavailable"));
  });

  it("paginates campaigns with a small limit and a trimmed summary", async () => {
    const { service } = fixture();
    const first = await service.campaigns(callContext(), {}, ["acc-1"]);
    assert.equal((first.data.campaigns as unknown[]).length, 10);
    assert.equal(first.data.hasMore, true);
    assert.deepEqual(Object.keys(first.data.summary as object).sort(), [
      "activeCampaigns", "avgAcos", "avgRoas", "criticalCampaigns", "healthyCampaigns", "totalAdSpend",
    ]);
    const last = await service.campaigns(callContext(), { page: 3, limit: 10 }, ["acc-1"]);
    assert.equal((last.data.campaigns as unknown[]).length, 5);
    assert.equal(last.data.hasMore, false);
    const clamped = await service.campaigns(callContext(), { limit: 999, page: 0 }, ["acc-1"]);
    assert.equal(clamped.data.limit, 20);
    assert.equal(clamped.data.page, 1);
  });

  it("scopes campaign detail to the single authorized account and the requested campaign", async () => {
    const { service, calls } = fixture();
    const result = await service.campaignDetail(callContext(), { marketplaceAccountId: "acc-2", campaignId: "c1" }, ["acc-2"]);
    assert.equal(calls[0].campaignId, "c1");
    assert.deepEqual(calls[0].filters.accountIds, ["acc-2"]);
    assert.equal(result.accountsQueried, 1);
    assert.equal(result.resultCount, 1);
  });

  it("filters items by campaign and paginates", async () => {
    const { service, calls } = fixture();
    const result = await service.items(callContext(), { campaignId: "c9", page: 2, limit: 20 }, ["acc-1"]);
    assert.equal((calls[0].filters as { campaignId?: string }).campaignId, "c9");
    assert.equal((result.data.items as unknown[]).length, 5);
    const noCampaign = await service.items(callContext(), {}, ["acc-1"]);
    assert.equal("campaignId" in calls[1].filters, false);
    assert.equal(noCampaign.resultCount, 10);
  });
});

describe("McpAdsReadService effective scope and proven data presence", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  it("campaign detail only accepts the single effective account it was authorized for", async () => {
    const { service, calls } = fixture();
    const context = callContext({ effectiveAccountIds: ["acc-1"] });
    for (const accountIds of [["acc-1", "acc-2"], [], ["acc-2"]]) {
      await assert.rejects(
        service.campaignDetail(context, { marketplaceAccountId: "acc-1", campaignId: "c1" }, accountIds),
        (error: unknown) => error instanceof McpToolError && error.code === "FORBIDDEN",
      );
    }
    assert.equal(calls.length, 0, "a campaign is never queried outside the effective scope");
  });

  it("flags data presence only when the source proves it", async () => {
    const present = await fixture().service.overview(callContext(), {}, ["acc-1"]);
    assert.equal(present.dataPresent, true);
    const noAccountOk = await fixture(metaOf("unavailable", 2, 0)).service.overview(callContext(), {}, ["acc-1"]);
    assert.equal(noAccountOk.dataPresent, false);
    const noThrough = fixture({ ...metaOf("current"), dataThrough: null as never });
    assert.equal((await noThrough.service.overview(callContext(), {}, ["acc-1"])).dataPresent, false);
    const detailFailed = await fixture(metaOf("unavailable", 1, 0)).service.campaignDetail(
      callContext(), { marketplaceAccountId: "acc-1", campaignId: "c1" }, ["acc-1"],
    );
    assert.equal(detailFailed.dataPresent, false);
    assert.equal(detailFailed.resultCount, 1, "a fabricated count of 1 does not prove presence");
    assert.equal((await fixture().service.campaigns(callContext(), {}, ["acc-1"])).dataPresent, true);
    assert.equal((await fixture().service.items(callContext(), {}, ["acc-1"])).dataPresent, true);
    assert.equal((await fixture().service.overview(callContext(), {}, [])).dataPresent, undefined);
  });
});

describe("McpAdsReadService currency", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  it("declares BRL in results and notes, also for the empty scope, with no unknown-currency or multi-currency claims", async () => {
    const { service } = fixture();
    const results = [
      await service.overview(callContext(), {}, ["acc-1"]),
      await service.campaigns(callContext(), {}, ["acc-1"]),
      await service.items(callContext(), {}, ["acc-1"]),
      await service.overview(callContext(), {}, []),
    ];
    for (const result of results) {
      assert.equal(result.currency, "BRL");
      assert.doesNotMatch((result.notes ?? []).join(" "), /não é informada|entre moedas|moeda.*desconhecid/i);
    }
    assert.match((results[0].notes ?? []).join(" "), /BRL/);
  });
});

describe("McpAdsReadService day-level completeness", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  const PERIOD = { dateFrom: "2026-11-01", dateTo: "2026-11-03" };

  it("is complete only when the source is current AND every account has a rollup for every day", async () => {
    const { service, rollupCalls } = fixture();
    const result = await service.overview(callContext(), PERIOD, ["acc-1", "acc-2"]);
    assert.equal(result.coverageStatus, "complete");
    assert.deepEqual(result.data.adsDayCoverage, { accountDaysExpected: 6, accountDaysPresent: 6, complete: true });
    assert.equal(rollupCalls.length, 1, "one batched read per call");
    assert.equal(rollupCalls[0].userId, "owner-1");
    assert.deepEqual(rollupCalls[0].filters.accountIds, ["acc-1", "acc-2"]);
    assert.equal(rollupCalls[0].filters.dateFrom.toISOString(), "2026-11-01T00:00:00.000Z");
    assert.equal(rollupCalls[0].filters.dateTo.toISOString(), "2026-11-03T00:00:00.000Z");
  });

  it("regression: freshness 'current' with a missing intermediate day is partial, never complete, in all four Ads tools", async () => {
    const gap = fixture(metaOf("current"), { skipDays: ["2026-11-02"] });
    const results = [
      await gap.service.overview(callContext(), PERIOD, ["acc-1"]),
      await gap.service.campaigns(callContext(), PERIOD, ["acc-1"]),
      await gap.service.campaignDetail(callContext(), { ...PERIOD, marketplaceAccountId: "acc-1", campaignId: "c1" }, ["acc-1"]),
      await gap.service.items(callContext(), PERIOD, ["acc-1"]),
    ];
    for (const result of results) {
      assert.equal(result.coverageStatus, "partial");
      assert.deepEqual(result.data.adsDayCoverage, { accountDaysExpected: 3, accountDaysPresent: 2, complete: false });
      assert.match((result.notes ?? []).join(" "), /2 de 3 \(conta × dia\).*não prova todas as datas nem tempo real/);
      assert.equal(result.dataPresent, true, "the data that exists is still served");
    }
    assert.equal(gap.rollupCalls.length, 4);
  });

  it("an account without any rollup keeps the result partial even when the others are complete", async () => {
    const { service } = fixture(metaOf("current", 2, 2), { skipAccounts: ["acc-2"] });
    const result = await service.overview(callContext(), PERIOD, ["acc-1", "acc-2"]);
    assert.equal(result.coverageStatus, "partial");
    assert.deepEqual(result.data.adsDayCoverage, { accountDaysExpected: 6, accountDaysPresent: 3, complete: false });
  });

  it("unavailable stays unavailable and the empty scope never reads rollups", async () => {
    const { service } = fixture(metaOf("unavailable", 2, 0));
    assert.equal((await service.overview(callContext(), PERIOD, ["acc-1"])).coverageStatus, "unavailable");
    const empty = fixture();
    assert.equal((await empty.service.overview(callContext(), PERIOD, [])).coverageStatus, "unavailable");
    assert.equal(empty.rollupCalls.length, 0);
  });
});

describe("McpAdsReadService never exposes an unknown cost as zero", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  // Rows built with the canonical financials helper, exactly as the Query Objects emit them.
  const financialsOf = (hasAllCostData: boolean, resolvedProductCost: number, unitsAds = 5) =>
    calculateAdsItemFinancials({
      adRevenue: 500, organicRevenue: 0, adSpend: 20, unitsAds, unitsOrganic: 0, unitCost: null,
      resolvedProductCost, hasAllCostData,
      orderFinancials: { revenue: 500, fees: 50, shipping: 10, accountTax: 5 },
    });
  const itemRow = (itemId: string, financials: ReturnType<typeof financialsOf>) => ({
    itemId, productCost: financials.productCost, missingCost: financials.missingCost, netProfit: financials.netProfit,
    cost: financials.missingCost ? null : 8, fees: financials.fees,
  });
  const rows = {
    known: itemRow("KNOWN", financialsOf(true, 40)),
    unknown: itemRow("UNKNOWN", financialsOf(false, 0)),
    partial: itemRow("PARTIAL", financialsOf(false, 30)),
    zero: itemRow("ZERO-COST", financialsOf(true, 0)),
  };

  function serviceWith(items: unknown[]) {
    const meta = metaOf("current");
    const adsSnapshots = {
      getDailyAccountRollupsByUserId: async (_user: string, filters: { dateFrom: Date; dateTo: Date; accountIds: string[] }) => {
        const out: Array<{ marketplaceAccountId: string; date: Date; adSpend: number }> = [];
        for (let at = filters.dateFrom.getTime(); at <= filters.dateTo.getTime(); at += 86_400_000) {
          out.push({ marketplaceAccountId: filters.accountIds[0], date: new Date(at), adSpend: 0 });
        }
        return out;
      },
    };
    const detailResponse = { meta, hasDataInPeriod: true, campaign: { campaignId: "c1" }, kpis: { adSpend: 1 }, chartData: [], items };
    return new McpAdsReadService(
      {} as never,
      {} as never,
      { execute: async () => detailResponse } as never,
      { execute: async () => ({ meta, items, total: items.length, summary: {} }) } as never,
      adsSnapshots as never,
      costsDouble().costs as never,
    );
  }
  const PERIOD = { dateFrom: "2026-11-01", dateTo: "2026-11-03" };

  it("the canonical helper keeps its legacy contract: an unknown cost is productCost 0 with missingCost true", () => {
    assert.deepEqual([rows.unknown.productCost, rows.unknown.missingCost, rows.unknown.netProfit], [0, true, null]);
    assert.deepEqual([rows.partial.productCost, rows.partial.missingCost], [30, true]);
    assert.deepEqual([rows.zero.productCost, rows.zero.missingCost], [0, false]);
  });

  it("items: unknown and partially known costs are null, a known cost and a proven zero stay numbers", async () => {
    const result = await serviceWith(Object.values(rows)).items(callContext(), PERIOD, ["acc-1"]);
    const byId = new Map((result.data.items as Array<{ itemId: string; productCost: number | null; missingCost: boolean; cost: number | null }>).map((item) => [item.itemId, item]));
    assert.equal(byId.get("KNOWN")!.productCost, 40);
    assert.equal(byId.get("UNKNOWN")!.productCost, null, "an estimate that does not exist is not a zero cost");
    assert.equal(byId.get("PARTIAL")!.productCost, null, "the sum of the known days understates the cost");
    assert.equal(byId.get("ZERO-COST")!.productCost, 0, "a proven zero cost stays zero");
    for (const id of ["UNKNOWN", "PARTIAL"]) {
      assert.equal(byId.get(id)!.missingCost, true);
      assert.equal(byId.get(id)!.cost, null);
    }
    assert.equal(byId.get("ZERO-COST")!.missingCost, false);
  });

  it("campaign detail: the nested items get the same projection, and the other detail fields are untouched", async () => {
    const result = await serviceWith(Object.values(rows)).campaignDetail(callContext(), { ...PERIOD, marketplaceAccountId: "acc-1", campaignId: "c1" }, ["acc-1"]);
    const detail = result.data.detail as { items: Array<{ itemId: string; productCost: number | null; netProfit: number | null }>; kpis: { adSpend: number } };
    assert.deepEqual(detail.items.map((item) => [item.itemId, item.productCost]), [["KNOWN", 40], ["UNKNOWN", null], ["PARTIAL", null], ["ZERO-COST", 0]]);
    assert.equal(detail.items[1].netProfit, null);
    assert.equal(detail.kpis.adSpend, 1);
  });

  it("does not mutate the Query Object response it received", async () => {
    const original = [rows.unknown];
    await serviceWith(original).items(callContext(), PERIOD, ["acc-1"]);
    assert.equal(original[0].productCost, 0, "the legacy structure keeps its zero; only the MCP projection changes");
  });
});

describe("McpAdsReadService describes the estimate behind cost-derived values", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  const PERIOD = { dateFrom: "2026-11-01", dateTo: "2026-11-03" };
  const estimateOf = (result: { data: Record<string, unknown> }) => result.data.costEstimate as Record<string, unknown>;
  const noteOf = (result: { notes?: string[] }) => (result.notes ?? []).join(" ");

  it("campaigns, detail and items report method, bases and the real apuration window of the effective scope", async () => {
    const { service, costCalls } = fixture();
    const results = [
      await service.campaigns(callContext(), PERIOD, ["acc-2"]),
      await service.campaignDetail(callContext(), { ...PERIOD, marketplaceAccountId: "acc-2", campaignId: "c1" }, ["acc-2"]),
      await service.items(callContext(), PERIOD, ["acc-2"]),
    ];
    for (const result of results) {
      assert.deepEqual(estimateOf(result), {
        coverageScope: "EFFECTIVE_ACCOUNTS_X_PERIOD",
        method: "ESTIMATED_FROM_REGISTERED_UNIT_COST_AT_COMPUTATION",
        cmvBasis: ["CURRENT_REGISTERED_UNIT_COST"], basisStatus: "known",
        cmvComputedAtFrom: "2026-11-04T09:00:00.000Z", cmvComputedAtTo: "2026-11-06T09:00:00.000Z",
        rowsConsidered: 2, rowsWithEstimate: 2, rowsWithoutEstimate: 0, rowsWithoutBasis: 0, rowsWithoutInstant: 0, complete: true,
      });
      assert.match(noteOf(result), /CMV ESTIMADO persistido na apuração.*não do custo realizado nem histórico/);
      assert.match(noteOf(result), /CURRENT_REGISTERED_UNIT_COST; apurações de 2026-11-04T09:00:00.000Z a 2026-11-06T09:00:00.000Z/);
    }
    assert.equal(costCalls.length, 3, "one batched read per call, no per-item lookup");
    for (const call of costCalls) {
      assert.equal(call.ownerId, "owner-1");
      assert.deepEqual(call.accountIds, ["acc-2"], "only the effective, authorized scope");
      assert.equal(call.dateFrom.toISOString(), "2026-11-01T00:00:00.000Z");
      assert.equal(call.dateTo.toISOString(), "2026-11-03T00:00:00.000Z");
    }
  });

  it("the Ads overview exposes no cost, so it neither reads nor claims an estimate", async () => {
    const { service, costCalls } = fixture();
    const result = await service.overview(callContext(), PERIOD, ["acc-1"]);
    assert.equal("costEstimate" in result.data, false);
    assert.equal(costCalls.length, 0);
  });

  it("legacy rows with a null basis or instant are unknown, never inferred from updatedAt or today", async () => {
    const legacy = { rows: 3, withEstimate: 3, withBasis: 0, withComputedAt: 0, bases: [], computedAtFrom: null, computedAtTo: null };
    const result = await fixture(metaOf("current"), { window: legacy }).service.items(callContext(), PERIOD, ["acc-1"]);
    const estimate = estimateOf(result);
    assert.deepEqual([estimate.basisStatus, estimate.cmvBasis, estimate.cmvComputedAtFrom, estimate.cmvComputedAtTo], ["unknown", [], null, null]);
    assert.deepEqual([estimate.rowsWithoutBasis, estimate.rowsWithoutInstant, estimate.complete], [3, 3, false]);
    assert.equal("rowsWithoutBasisOrInstant" in estimate, false, "no joint count that the aggregate cannot prove");
    assert.match(noteOf(result), /Base desconhecida; instante da apuração desconhecido/);
    assert.match(noteOf(result), /Cobertura parcial \(contagens independentes sobre 3 linha\(s\).*\): 0 sem estimativa, 3 sem base e 3 sem instante da apuração/);
    assert.doesNotMatch(noteOf(result), /2026-11-0[78]/, "no date is made up");
  });

  it("a mix of known and unknown rows is partial: the window only covers the rows that prove it", async () => {
    const mixed = {
      rows: 4, withEstimate: 3, withBasis: 3, withComputedAt: 3, bases: ["CURRENT_REGISTERED_UNIT_COST"],
      computedAtFrom: new Date("2026-11-02T09:00:00.000Z"), computedAtTo: new Date("2026-11-05T09:00:00.000Z"),
    };
    const result = await fixture(metaOf("current"), { window: mixed }).service.campaigns(callContext(), PERIOD, ["acc-1"]);
    const estimate = estimateOf(result);
    assert.deepEqual([estimate.basisStatus, estimate.rowsWithoutEstimate, estimate.complete], ["partial", 1, false]);
    assert.equal(estimate.cmvComputedAtFrom, "2026-11-02T09:00:00.000Z");
    assert.match(noteOf(result), /Cobertura parcial \(contagens independentes sobre 4 linha\(s\).*\): 1 sem estimativa, 1 sem base e 1 sem instante da apuração; a base e o intervalo cobrem apenas as linhas que os comprovam/);
  });

  it("without any cost apuration in the scope the base and date are unknown, without imposing null on the values", async () => {
    const none = { rows: 0, withEstimate: 0, withBasis: 0, withComputedAt: 0, bases: [], computedAtFrom: null, computedAtTo: null };
    const result = await fixture(metaOf("current"), { window: none }).service.items(callContext(), PERIOD, ["acc-1"]);
    assert.deepEqual([estimateOf(result).basisStatus, estimateOf(result).complete, estimateOf(result).rowsConsidered], ["unknown", false, 0]);
    assert.match(noteOf(result), /Nenhuma apuração de custo encontrada no escopo: base e data da estimativa desconhecidas/);
    assert.match(noteOf(result), /Isso não prova que não houve vendas e não altera os valores devolvidos/);
    assert.doesNotMatch(noteOf(result), /os custos ficam null/, "the old note imposed null on every value, including a proven zero");
  });

  it("two concurrent calls with different scopes each get their own window (no shared state, no leakage)", async () => {
    const byAccount = (accountIds: string[]) =>
      accountIds[0] === "acc-1"
        ? { ...WINDOW, bases: ["BASE-ONE"], computedAtFrom: new Date("2026-11-01T01:00:00.000Z"), computedAtTo: new Date("2026-11-01T02:00:00.000Z") }
        : { ...WINDOW, bases: ["BASE-TWO"], computedAtFrom: new Date("2026-11-03T01:00:00.000Z"), computedAtTo: new Date("2026-11-03T02:00:00.000Z") };
    const shared = new McpAdsReadService(
      {} as never, {} as never, {} as never,
      { execute: async () => ({ meta: metaOf("current"), items: [], total: 0, summary: {} }) } as never,
      { getDailyAccountRollupsByUserId: async () => [] } as never,
      costsDouble(byAccount).costs as never,
    );
    const [one, two] = await Promise.all([shared.items(callContext(), PERIOD, ["acc-1"]), shared.items(callContext(), PERIOD, ["acc-2"])]);
    assert.deepEqual(estimateOf(one).cmvBasis, ["BASE-ONE"]);
    assert.deepEqual(estimateOf(two).cmvBasis, ["BASE-TWO"]);
    assert.doesNotMatch(noteOf(one), /BASE-TWO|2026-11-03/);
    assert.doesNotMatch(noteOf(two), /BASE-ONE|2026-11-01/);
  });

  it("does not change the Query Object response (legacy shape) and keeps a proven zero cost at zero", async () => {
    const row = { itemId: "ZERO", productCost: 0, missingCost: false };
    const response = { meta: metaOf("current"), items: [row], total: 1, summary: {} };
    const service = new McpAdsReadService(
      {} as never, {} as never, {} as never, { execute: async () => response } as never,
      { getDailyAccountRollupsByUserId: async () => [] } as never, costsDouble().costs as never,
    );
    const result = await service.items(callContext(), PERIOD, ["acc-1"]);
    assert.equal((result.data.items as Array<{ productCost: number }>)[0].productCost, 0);
    assert.equal("costEstimate" in response, false);
    assert.deepEqual(Object.keys(response).sort(), ["items", "meta", "summary", "total"]);
  });
});

describe("McpAdsReadService estimate note states its universe and respects a proven zero", () => {
  beforeEach(() => mock.timers.enable({ apis: ["Date"], now: AT }));
  afterEach(() => mock.timers.reset());

  const PERIOD = { dateFrom: "2026-11-01", dateTo: "2026-11-03" };
  const SCOPE = /Abrangência: base, intervalo, contagens e complete valem para TODAS as contas autorizadas efetivas × o período consultado, e podem incluir outros itens e campanhas fora desta página ou deste detalhe; não provam a janela nem a completude de um único item, campanha ou página\. complete refere-se à estimativa, base e instante das linhas desse universo, não a todos os dias de Ads\./;
  const noteOf = (result: { notes?: string[] }) => (result.notes ?? []).join(" ");
  const estimateOf = (result: { data: Record<string, unknown> }) => result.data.costEstimate as Record<string, unknown>;

  const windows = {
    complete: { rows: 2, withEstimate: 2, withBasis: 2, withComputedAt: 2, bases: ["CURRENT_REGISTERED_UNIT_COST"], computedAtFrom: new Date("2026-11-04T09:00:00.000Z"), computedAtTo: new Date("2026-11-06T09:00:00.000Z") },
    partial: { rows: 4, withEstimate: 3, withBasis: 3, withComputedAt: 3, bases: ["CURRENT_REGISTERED_UNIT_COST"], computedAtFrom: new Date("2026-11-04T09:00:00.000Z"), computedAtTo: new Date("2026-11-06T09:00:00.000Z") },
    legacy: { rows: 3, withEstimate: 3, withBasis: 0, withComputedAt: 0, bases: [], computedAtFrom: null, computedAtTo: null },
    none: { rows: 0, withEstimate: 0, withBasis: 0, withComputedAt: 0, bases: [], computedAtFrom: null, computedAtTo: null },
  };

  it("the three Ads tools send the universe sentence and the machine-readable scope, with and without rows", async () => {
    for (const [label, window] of Object.entries(windows)) {
      const { service } = fixture(metaOf("current"), { window });
      const results = [
        await service.campaigns(callContext(), PERIOD, ["acc-1"]),
        await service.campaignDetail(callContext(), { ...PERIOD, marketplaceAccountId: "acc-1", campaignId: "campaignA" }, ["acc-1"]),
        await service.items(callContext(), { ...PERIOD, campaignId: "campaignA" }, ["acc-1"]),
      ];
      for (const result of results) {
        assert.match(noteOf(result), SCOPE, label);
        assert.equal(estimateOf(result).coverageScope, "EFFECTIVE_ACCOUNTS_X_PERIOD", label);
      }
    }
  });

  it("detail of campaign A and filtered items still report the window of the whole scope, including other campaigns' apurations, and ask for no new ids", async () => {
    // The window comes from apurations of other campaigns of the same accounts (earlier than anything of campaign A).
    const wider = { ...windows.complete, computedAtFrom: new Date("2026-10-01T00:00:00.000Z") };
    const { service, costCalls } = fixture(metaOf("current"), { window: wider });
    const detail = await service.campaignDetail(callContext(), { ...PERIOD, marketplaceAccountId: "acc-1", campaignId: "campaignA" }, ["acc-1"]);
    const items = await service.items(callContext(), { ...PERIOD, campaignId: "campaignA" }, ["acc-1"]);
    for (const result of [detail, items]) {
      assert.equal(estimateOf(result).cmvComputedAtFrom, "2026-10-01T00:00:00.000Z", "the interval is the scope's, not narrowed to campaign A");
      assert.match(noteOf(result), /podem incluir outros itens e campanhas fora desta página ou deste detalhe/);
      assert.match(noteOf(result), /não provam a janela nem a completude de um único item, campanha ou página/);
    }
    for (const call of costCalls) {
      assert.deepEqual(Object.keys(call).sort(), ["accountIds", "dateFrom", "dateTo", "ownerId"], "no campaign or item id is sent");
    }
  });

  it("complete never claims every day of Ads: the sentence says it only covers estimate, basis and instant of the rows", async () => {
    const result = await fixture(metaOf("current"), { window: windows.complete }).service.items(callContext(), PERIOD, ["acc-1"]);
    assert.equal(estimateOf(result).complete, true);
    assert.match(noteOf(result), /complete refere-se à estimativa, base e instante das linhas desse universo, não a todos os dias de Ads/);
  });

  it("realistic: impressions and spend with zero sales keep a proven productCost 0, and the note does not impose null on it", async () => {
    // Rows exactly as the Query Object builds them: the real unit-cost resolution and financials for zero attributed units.
    const resolved = resolveAdsAttributedProductCost({ units: 0 });
    const financials = calculateAdsItemFinancials({
      adRevenue: 0, organicRevenue: 0, adSpend: 35, unitsAds: 0, unitsOrganic: 0, unitCost: null,
      resolvedProductCost: resolved.productCost, hasAllCostData: resolved.hasAllCostData,
      orderFinancials: { revenue: 0, fees: 0, shipping: 0, accountTax: 0 },
    });
    assert.deepEqual([financials.productCost, financials.missingCost], [0, false], "legacy helper: zero units is a proven zero");
    const itemsQuery = { execute: async () => ({ meta: metaOf("current"), total: 1, summary: {}, items: [{ itemId: "IMPRESSIONS-ONLY", adSpend: 35, unitsQuantity: 0, productCost: financials.productCost, missingCost: financials.missingCost }] }) };
    const service = new McpAdsReadService(
      {} as never, {} as never, {} as never, itemsQuery as never,
      { getDailyAccountRollupsByUserId: async () => [] } as never, costsDouble(windows.none).costs as never,
    );
    const result = await service.items(callContext(), PERIOD, ["acc-1"]);
    const item = (result.data.items as Array<{ productCost: number | null }>)[0];
    assert.equal(item.productCost, 0, "zero stays zero even though no cost apuration exists in the scope");
    assert.match(noteOf(result), /um item sem unidades vendidas tem custo de produto 0 comprovado, sem depender dessa estimativa/);
    assert.match(noteOf(result), /Isso não prova que não houve vendas/);
    assert.doesNotMatch(noteOf(result), /os custos ficam null|todos os custos são null/);
    assert.deepEqual([estimateOf(result).basisStatus, estimateOf(result).cmvComputedAtFrom, estimateOf(result).rowsConsidered], ["unknown", null, 0], "no base or date is made up");
  });

  it("units without an estimate stay null and no metadata is invented, while the note says exactly that", async () => {
    const resolved = resolveAdsAttributedProductCost({ units: 4 });
    const financials = calculateAdsItemFinancials({
      adRevenue: 200, organicRevenue: 0, adSpend: 20, unitsAds: 4, unitsOrganic: 0, unitCost: null,
      resolvedProductCost: resolved.productCost, hasAllCostData: resolved.hasAllCostData,
      orderFinancials: { revenue: 200, fees: 20, shipping: 5, accountTax: 3 },
    });
    assert.deepEqual([financials.productCost, financials.missingCost], [0, true], "legacy helper: unknown cost is 0 + missingCost");
    const itemsQuery = { execute: async () => ({ meta: metaOf("current"), total: 1, summary: {}, items: [{ itemId: "SOLD-NO-COST", productCost: financials.productCost, missingCost: financials.missingCost, netProfit: financials.netProfit }] }) };
    const service = new McpAdsReadService(
      {} as never, {} as never, {} as never, itemsQuery as never,
      { getDailyAccountRollupsByUserId: async () => [] } as never, costsDouble(windows.none).costs as never,
    );
    const result = await service.items(callContext(), PERIOD, ["acc-1"]);
    const item = (result.data.items as Array<{ productCost: number | null; netProfit: number | null }>)[0];
    assert.deepEqual([item.productCost, item.netProfit], [null, null]);
    assert.match(noteOf(result), /unidades sem estimativa ficam null/);
    assert.equal(estimateOf(result).cmvBasis instanceof Array && (estimateOf(result).cmvBasis as string[]).length, 0);
  });
});
