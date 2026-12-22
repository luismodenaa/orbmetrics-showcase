import { Inject, Injectable } from "@nestjs/common";
import {
  contributionProfit as contributionProfitOf,
  marginPercent,
  profitAfterAds,
} from "../../dashboard-analytics/profit.formulas";
import {
  HIDDEN_METRICS_SCREEN,
  hiddenMetricsFor,
  hidesFinancialGroup,
  projectSalesSummary,
} from "../helpers/mcp-hidden-metrics";
import { MCP_CURRENCY } from "../helpers/mcp-currency";
import { adsDayCoverage, type McpAdsDayCoverage } from "../helpers/mcp-ads-coverage";
import { resolveAdsPeriod, resolveSalesPeriod } from "../helpers/mcp-period";
import { dailyCoverage, dayKeysBetween } from "../helpers/mcp-sales-coverage";
import { AdsSnapshotRepository } from "../../snapshots/ads-snapshot.repository";
import type { McpCallContext } from "../interfaces/i-mcp-authorization.service";
import {
  IMcpSalesSnapshotRepository,
  MCP_SALES_SNAPSHOT_REPOSITORY,
  type McpCostUniverse,
  type McpDailySalesRow,
  type McpSalesSnapshotScope,
} from "../interfaces/i-mcp-sales-snapshot.repository";
import { McpCoverageStatus, McpReadResult, McpToolArgsMap, McpToolError } from "../interfaces/mcp-tool.types";


const MAX_TOP_PRODUCTS = 20;
const SNAPSHOT_NOTE =
  "Os valores vêm dos snapshots diários de vendas, em BRL. Dia sem snapshot é 'ausente' (desconhecido), não zero; o dia corrente pode estar incompleto até a próxima apuração.";
/** What the cost estimates ARE; it never says whether Ads-dependent values are present (that depends on the call). */
const COST_NOTE =
  "Custos são ESTIMATIVAS persistidas na apuração: o CMV usa o custo unitário cadastrado no momento da apuração (cmvBasis/cmvComputedAt), não o custo histórico realizado. Lucro de contribuição = receita − taxas − frete − CMV estimado − imposto, sem Ads.";
const HIDDEN_FINANCIAL_NOTE =
  "Os campos financeiros restritos pela função do usuário foram omitidos desta resposta (veja omittedFields); contagens e cobertura continuam disponíveis.";
const RANKING_ADS_NOTE = "Este ranking não inclui Ads: o lucro é de contribuição, sem gasto com Ads por item.";
const TREND_ADS_NOTE = "Custos, gasto com Ads e lucro (antes ou após Ads) não são fornecidos por dia.";

/** The specific, true reason of each Ads unavailability: never a general rule that may not apply to this call. */
const ADS_UNAVAILABLE_TEXT: Record<string, string> = {
  ADS_NOT_CONSOLIDATED_FOR_PERIOD: "o período termina depois de D-1 e o Ads só é consolidado até D-1",
  ADS_COVERAGE_INCOMPLETE: "falta rollup diário de Ads em alguma conta e dia do período",
  NO_SALES_SNAPSHOT: "não há snapshot de vendas no período",
};

/** True to the response: states what this call returned or why it could not. */
function adsNote(ads: AdsView, provided: string[]): string {
  if (ads.adSpend === null) {
    const why = ADS_UNAVAILABLE_TEXT[ads.reason ?? ""] ?? "a fonte não comprova o gasto";
    return `Gasto com Ads e lucro após Ads indisponíveis nesta resposta (${ads.reason}): ${why}.`;
  }
  return provided.includes("netProfitAfterAds")
    ? "Gasto com Ads e lucro após Ads calculados nesta resposta: há rollup diário de Ads para todas as contas e dias do período (consolidado até D-1) e todos os componentes de custo são conhecidos."
    : "Gasto com Ads disponível nesta resposta (rollups diários completos até D-1); lucro após Ads indisponível porque algum componente de custo é desconhecido.";
}

/** Cost components and the contribution profit, unlocked when every row of the scope proves them. */
const COST_COMPONENT_METRICS = ["fees", "shippingCosts", "taxes", "estimatedCmv", "contributionProfit", "contributionMargin"] as const;

/** Depend on the Ads spend: available only when the Ads snapshots cover the whole sales period. */
const ADS_DEPENDENT_METRICS = ["adSpend", "netProfitAfterAds", "netMarginAfterAds", "grossProfit", "profitMargin"] as const;

const ADS_PERIOD_REASON = "ADS_NOT_CONSOLIDATED_FOR_PERIOD";
const ADS_COVERAGE_REASON = "ADS_COVERAGE_INCOMPLETE";
const COST_TOLERANCE = 0.01;

interface AdsView {
  adSpend: number | null;
  reason: string | null;
  coverage: McpAdsDayCoverage | null;
}

interface CostView {
  values: Record<string, number>;
  unavailable: Array<{ metric: string; reason: string }>;
  estimate: Record<string, unknown> | null;
}

type SalesArgs = McpToolArgsMap["get_sales_overview"];

const RANKING_COVERAGE_NOTE =
  "Cobertura do ranking: item e custo só têm snapshot nos dias com venda, então as linhas existentes não provam que todos os dias de cada conta foram apurados (um dia sem snapshot pode ser dia sem venda ou dia não apurado). A ordenação é global sobre os snapshots disponíveis; a cobertura de conta × dia é desconhecida.";

/**
 * Item snapshots exist only on sale days, so no row set proves the account x day universe: with data in every
 * account the coverage is "unknown" (never "complete"); an account without any row makes it "partial".
 */
function rankingCoverage(hasRows: boolean, accountsWithData: number, accountsQueried: number): McpCoverageStatus {
  if (!hasRows) return "unavailable";
  return accountsWithData < accountsQueried ? "partial" : "unknown";
}

const RANK_LABEL = {
  quantity: "quantidade vendida",
  revenue: "faturamento",
  profit: "lucro de contribuição estimado (sem Ads)",
} as const;

function sum(rows: McpDailySalesRow[], pick: (row: McpDailySalesRow) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Sales reads straight from persisted snapshots through a focused repository. Orders, current item
 * prices/costs and recomputation are never a source. Existing snapshots are served as they are (BRL);
 * costs and profit are judged over the WHOLE scope first, and Ads-dependent profit stays unavailable.
 */
@Injectable()
export class McpSalesReadService {
  constructor(
    @Inject(MCP_SALES_SNAPSHOT_REPOSITORY) private readonly snapshots: IMcpSalesSnapshotRepository,
    private readonly adsSnapshots: AdsSnapshotRepository,
  ) {}

  async overview(context: McpCallContext, args: SalesArgs, accountIds: string[]): Promise<McpReadResult> {
    const period = resolveSalesPeriod(args, context.timezone);
    if (accountIds.length === 0) {
      return this.empty(period, { summary: null });
    }
    const days = dayKeysBetween(period.effective.dateFrom as string, period.effective.dateTo as string);
    const scope = this.scope(context, accountIds, period);
    const rows = await this.snapshots.findDailyRows(scope);
    const coverage = dailyCoverage(rows, accountIds, days);
    const totalRevenue = sum(rows, (row) => row.revenue);
    const totalOrders = sum(rows, (row) => row.orders);
    const cost = await this.costView(scope, rows.length, totalRevenue);
    const ads = await this.adsView(context, accountIds, period, rows.length > 0);
    const afterAds = this.afterAds(cost, ads, totalRevenue);
    const base: Record<string, unknown> = {
      totalOrders,
      totalUnits: sum(rows, (row) => row.totalUnits),
      cancelledOrders: sum(rows, (row) => row.cancelledOrders),
      returnedOrders: sum(rows, (row) => row.returnedOrders),
      totalRevenue: roundMoney(totalRevenue),
      returnedRevenue: roundMoney(sum(rows, (row) => row.returnedRevenue)),
      avgTicket: totalOrders > 0 ? roundMoney(totalRevenue / totalOrders) : null,
      ...cost.values,
      ...afterAds,
    };
    // hiddenMetrics removes values, derived ratios and deltas alike (never nulls them).
    const hidden = hiddenMetricsFor(context, HIDDEN_METRICS_SCREEN);
    const projected = projectSalesSummary(base, hidden);
    const unavailable = this.unavailable(cost, ads, Object.keys(afterAds));
    return {
      data: {
        summary: rows.length === 0 ? null : projected.summary,
        adsCoverage: {
          dataThrough: ads.coverage?.dataThrough ?? null,
          spendAvailable: ads.adSpend !== null,
          accountDaysExpected: ads.coverage?.accountDaysExpected ?? null,
          accountDaysPresent: ads.coverage?.accountDaysPresent ?? null,
        },
        snapshotCoverage: coverage,
        currency: MCP_CURRENCY,
        costEstimate: hidesFinancialGroup(hidden) ? null : cost.estimate,
        unavailableMetrics: unavailable,
      },
      resultCount: 1,
      dataPresent: rows.length > 0,
      period: period.effective,
      requestedPeriod: period.requested,
      currency: MCP_CURRENCY,
      dataThrough: coverage.dataThrough,
      syncedAt: coverage.updatedAt ?? undefined,
      accountsQueried: accountIds.length,
      accountsWithData: coverage.accountsWithData,
      coverageStatus: coverage.status,
      omittedFields: [...unavailable.map((item) => item.metric), ...projected.omitted],
      // A restricted role gets no statement about values it cannot see: neither "calculated" nor "unavailable".
      notes: hidesFinancialGroup(hidden)
        ? [SNAPSHOT_NOTE, HIDDEN_FINANCIAL_NOTE]
        : [SNAPSHOT_NOTE, COST_NOTE, adsNote(ads, Object.keys(afterAds))],
    };
  }

  async trend(context: McpCallContext, args: SalesArgs, accountIds: string[]): Promise<McpReadResult> {
    const period = resolveSalesPeriod(args, context.timezone);
    if (accountIds.length === 0) {
      return this.empty(period, { points: [] });
    }
    const days = dayKeysBetween(period.effective.dateFrom as string, period.effective.dateTo as string);
    const rows = await this.snapshots.findDailyRows(this.scope(context, accountIds, period));
    const showRevenue = !hidesFinancialGroup(hiddenMetricsFor(context, HIDDEN_METRICS_SCREEN));
    const byDay = new Map<string, McpDailySalesRow[]>();
    for (const row of rows) {
      const key = row.date.toISOString().slice(0, 10);
      byDay.set(key, [...(byDay.get(key) ?? []), row]);
    }
    const points = days.map((date) => {
      const dayRows = byDay.get(date) ?? [];
      const money = (value: number | null) => (showRevenue ? { revenue: value } : {});
      return dayRows.length === 0
        ? {
            date,
            snapshot: "absent",
            accountsWithSnapshot: 0,
            orders: null,
            totalUnits: null,
            cancelledOrders: null,
            returnedOrders: null,
            ...money(null),
          }
        : {
            date,
            snapshot: "present",
            accountsWithSnapshot: dayRows.length,
            orders: sum(dayRows, (row) => row.orders),
            totalUnits: sum(dayRows, (row) => row.totalUnits),
            cancelledOrders: sum(dayRows, (row) => row.cancelledOrders),
            returnedOrders: sum(dayRows, (row) => row.returnedOrders),
            ...money(roundMoney(sum(dayRows, (row) => row.revenue))),
          };
    });
    const coverage = dailyCoverage(rows, accountIds, days);
    const unavailable = this.unavailable(null, null, []);
    return {
      data: { points, snapshotCoverage: coverage, currency: MCP_CURRENCY, unavailableMetrics: unavailable },
      resultCount: points.length,
      dataPresent: rows.length > 0,
      period: period.effective,
      requestedPeriod: period.requested,
      currency: MCP_CURRENCY,
      dataThrough: coverage.dataThrough,
      syncedAt: coverage.updatedAt ?? undefined,
      accountsQueried: accountIds.length,
      accountsWithData: coverage.accountsWithData,
      coverageStatus: coverage.status,
      omittedFields: [...unavailable.map((item) => item.metric), ...(showRevenue ? [] : ["revenue"])],
      notes: [SNAPSHOT_NOTE, TREND_ADS_NOTE],
    };
  }

  async topProducts(
    context: McpCallContext,
    args: McpToolArgsMap["get_top_products"],
    accountIds: string[],
  ): Promise<McpReadResult> {
    const period = resolveSalesPeriod(args, context.timezone);
    const sortBy = args.sortBy ?? "quantity";
    const limit = Math.min(Math.max(args.limit ?? 5, 1), MAX_TOP_PRODUCTS);
    if (accountIds.length === 0) {
      return this.empty(period, { items: [], sortBy });
    }
    const scope = this.scope(context, accountIds, period);
    if (sortBy === "quantity") {
      return this.rank(context, period, accountIds, scope, limit, "quantity");
    }
    // A revenue or profit ordering reveals those values: roles that hide the financial group cannot receive it.
    if (hidesFinancialGroup(hiddenMetricsFor(context, HIDDEN_METRICS_SCREEN))) {
      throw new McpToolError("FORBIDDEN");
    }
    if (sortBy === "revenue") {
      return this.rank(context, period, accountIds, scope, limit, "revenue");
    }
    return this.profitRanking(context, period, accountIds, scope, limit);
  }

  private async profitRanking(
    context: McpCallContext,
    period: ReturnType<typeof resolveSalesPeriod>,
    accountIds: string[],
    scope: McpSalesSnapshotScope,
    limit: number,
  ): Promise<McpReadResult> {
    const universe = await this.snapshots.costUniverse(scope);
    if (universe.rows === 0) {
      return this.unavailableRanking(period, accountIds, "profit", "COST_SNAPSHOT_ABSENT", [COST_NOTE]);
    }
    // Any candidate with unknown profit, anywhere in the universe, forbids claiming a complete global top.
    const unknownRows = universe.rows - universe.known.contributionProfit;
    if (unknownRows > 0) {
      return this.unavailableRanking(period, accountIds, "profit", "PROFIT_COMPONENTS_INCOMPLETE", [COST_NOTE], {
        rowsWithUnknownProfit: unknownRows,
        rows: universe.rows,
      });
    }
    return this.rank(context, period, accountIds, scope, limit, "profit", universe);
  }

  private async rank(
    context: McpCallContext,
    period: ReturnType<typeof resolveSalesPeriod>,
    accountIds: string[],
    scope: McpSalesSnapshotScope,
    limit: number,
    sortBy: "quantity" | "revenue" | "profit",
    universe?: McpCostUniverse,
  ): Promise<McpReadResult> {
    const [ranked, coverage] =
      sortBy === "profit"
        ? [
            await this.snapshots.topItemsByProfit(scope, limit),
            {
              accountsWithData: universe?.accountsWithData ?? 0,
              dataThrough: universe?.dataThrough ?? null,
              updatedAt: universe?.updatedAt ?? null,
            },
          ]
        : await Promise.all([
            sortBy === "revenue" ? this.snapshots.topItemsByRevenue(scope, limit) : this.snapshots.topItemsByQuantity(scope, limit),
            this.snapshots.itemSnapshotCoverage(scope),
          ]);
    const identities = await this.snapshots.findItemIdentities(context.ownerId, ranked);
    const titleOf = new Map(identities.map((item) => [`${item.marketplaceAccountId}:${item.externalId}`, item]));
    const items = ranked.map((item) => {
      const identity = titleOf.get(`${item.marketplaceAccountId}:${item.externalId}`);
      return {
        marketplaceAccountId: item.marketplaceAccountId,
        externalId: item.externalId,
        marketplace: item.marketplace,
        title: identity?.title ?? null,
        sku: identity?.sku ?? null,
        soldQty: item.soldQty,
        ...("revenue" in item ? { revenue: roundMoney(item.revenue as number) } : {}),
        ...("contributionProfit" in item ? { contributionProfit: roundMoney(item.contributionProfit as number) } : {}),
      };
    });
    const hasRows = coverage.dataThrough !== null;
    const unavailable = this.unavailableRankingMetrics(sortBy);
    return {
      data: {
        sortBy,
        items,
        currency: MCP_CURRENCY,
        ...(sortBy === "profit"
          ? {
              profitMetric: "contributionProfit",
              costEstimate: {
                cmvBasis: universe?.cmvBases ?? [],
                cmvComputedAtFrom: universe?.cmvComputedAtFrom?.toISOString() ?? null,
                cmvComputedAtTo: universe?.cmvComputedAtTo?.toISOString() ?? null,
              },
            }
          : {}),
        unavailableMetrics: unavailable,
      },
      resultCount: items.length,
      dataPresent: hasRows,
      period: period.effective,
      requestedPeriod: period.requested,
      currency: MCP_CURRENCY,
      dataThrough: coverage.dataThrough?.toISOString().slice(0, 10) ?? null,
      syncedAt: coverage.updatedAt?.toISOString(),
      accountsQueried: accountIds.length,
      accountsWithData: coverage.accountsWithData,
      coverageStatus: rankingCoverage(hasRows, coverage.accountsWithData, accountIds.length),
      omittedFields: unavailable.map((item) => item.metric),
      notes: [
        SNAPSHOT_NOTE,
        RANKING_COVERAGE_NOTE,
        COST_NOTE,
        RANKING_ADS_NOTE,
        `Ranking global por ${RANK_LABEL[sortBy]}, somado e ordenado no banco antes do limite de ${limit}; título e SKU são apenas identificação.`,
      ],
    };
  }

  private unavailableRanking(
    period: ReturnType<typeof resolveSalesPeriod>,
    accountIds: string[],
    sortBy: string,
    reason: string,
    notes: string[],
    detail?: Record<string, number>,
  ): McpReadResult {
    // No truncated or partial ranking is ever offered as a global top.
    return {
      data: {
        sortBy,
        items: null,
        currency: MCP_CURRENCY,
        unavailable: { sortBy, reason, ...(detail ? { detail } : {}) },
        availableSortBy: ["quantity", "revenue", "profit"].filter((option) => option !== sortBy),
      },
      resultCount: 0,
      dataPresent: false,
      period: period.effective,
      requestedPeriod: period.requested,
      currency: MCP_CURRENCY,
      accountsQueried: accountIds.length,
      accountsWithData: null,
      coverageStatus: "unavailable",
      omittedFields: [sortBy],
      notes: [`A classificação por ${sortBy} está indisponível (${reason}).`, ...notes],
    };
  }

  private scope(
    context: McpCallContext,
    accountIds: string[],
    period: ReturnType<typeof resolveSalesPeriod>,
  ): McpSalesSnapshotScope {
    return {
      ownerId: context.ownerId,
      accountIds,
      dateFrom: new Date(`${period.effective.dateFrom}T00:00:00.000Z`),
      dateTo: new Date(`${period.effective.dateTo}T00:00:00.000Z`),
    };
  }

  private unavailable(cost: CostView | null, ads: AdsView | null, provided: string[]) {
    const adsReason = ads === null ? "NOT_PROVIDED_PER_DAY" : (ads.reason ?? "PROFIT_COMPONENTS_INCOMPLETE");
    return [
      ...(cost ? cost.unavailable : COST_COMPONENT_METRICS.map((metric) => ({ metric, reason: "NOT_PROVIDED_PER_DAY" }))),
      ...ADS_DEPENDENT_METRICS.filter((metric) => !provided.includes(metric)).map((metric) => ({
        metric,
        // adSpend itself depends only on the Ads snapshots; the net derivatives also need every cost component.
        reason: metric === "adSpend" || ads?.reason ? adsReason : "PROFIT_COMPONENTS_INCOMPLETE",
      })),
    ];
  }

  /**
   * Ads spend for the whole sales period from the canonical Ads daily rollups (Shopee shop-level rollups are
   * authoritative and never added to campaigns by the repository). Ads are consolidated until D-1, and the spend is
   * announced only when EVERY queried account has a rollup for EVERY day of the period: a missing day is unknown,
   * never a zero, and neither a successful query nor the latest date proves the days in between. One batched read.
   */
  private async adsView(
    context: McpCallContext,
    accountIds: string[],
    period: ReturnType<typeof resolveSalesPeriod>,
    hasSales: boolean,
  ): Promise<AdsView> {
    const none = (reason: string): AdsView => ({ adSpend: null, reason, coverage: null });
    if (!hasSales) return none("NO_SALES_SNAPSHOT");
    const dateFrom = period.effective.dateFrom as string;
    const dateTo = period.effective.dateTo as string;
    try {
      resolveAdsPeriod({ dateFrom, dateTo }, context.timezone);
    } catch (error) {
      if (error instanceof McpToolError) return none(ADS_PERIOD_REASON);
      throw error;
    }
    const rollups = await this.adsSnapshots.getDailyAccountRollupsByUserId(context.ownerId, {
      dateFrom: new Date(`${dateFrom}T00:00:00.000Z`),
      dateTo: new Date(`${dateTo}T00:00:00.000Z`),
      accountIds,
    });
    const coverage = adsDayCoverage(rollups, accountIds, dayKeysBetween(dateFrom, dateTo));
    return coverage.complete
      ? { adSpend: coverage.adSpend, reason: null, coverage }
      : { adSpend: null, reason: ADS_COVERAGE_REASON, coverage };
  }

  /** adSpend plus the dashboard's profit-after-Ads family, only when the Ads spend AND every cost are known. */
  private afterAds(cost: CostView, ads: AdsView, totalRevenue: number): Record<string, number> {
    if (ads.adSpend === null) return {};
    const out: Record<string, number> = { adSpend: roundMoney(ads.adSpend) };
    const { fees, shippingCosts, estimatedCmv, taxes } = cost.values;
    if ([fees, shippingCosts, estimatedCmv, taxes].some((value) => value === undefined)) return out;
    const net = profitAfterAds(totalRevenue, fees, shippingCosts, estimatedCmv, ads.adSpend, taxes);
    const margin = roundMoney(marginPercent(net, totalRevenue));
    // The dashboard names the same pair grossProfit/profitMargin.
    return { ...out, netProfitAfterAds: roundMoney(net), netMarginAfterAds: margin, grossProfit: roundMoney(net), profitMargin: margin };
  }

  private unavailableRankingMetrics(sortBy: "quantity" | "revenue" | "profit") {
    return [
      ...(sortBy === "quantity" ? [{ metric: "revenue", reason: "NOT_REQUESTED_USE_SORT_BY_REVENUE" }] : []),
      ...(sortBy !== "profit" ? [{ metric: "profit", reason: "NOT_REQUESTED_USE_SORT_BY_PROFIT" }] : []),
      { metric: "netProfitAfterAds", reason: "NOT_PROVIDED_PER_ITEM" },
    ];
  }

  /**
   * Cost components and contribution profit from the persisted estimates. Everything is judged over the
   * WHOLE scope first: a single unknown row makes that component unavailable, a null is never a zero,
   * and the cost revenue must reconcile with the daily revenue (otherwise some sales have no item row).
   */
  private async costView(scope: McpSalesSnapshotScope, dailyRows: number, totalRevenue: number): Promise<CostView> {
    const none = (reason: string): CostView => ({
      values: {},
      unavailable: COST_COMPONENT_METRICS.map((metric) => ({ metric, reason })),
      estimate: null,
    });
    if (dailyRows === 0) return none("NO_SALES_SNAPSHOT");
    const universe = await this.snapshots.costUniverse(scope);
    if (universe.rows === 0) return none("COST_SNAPSHOT_ABSENT");
    if (Math.abs(universe.sums.revenue - totalRevenue) > COST_TOLERANCE) return none("COST_COVERAGE_INCOMPLETE");

    const values: Record<string, number> = {};
    const unavailable: Array<{ metric: string; reason: string }> = [];
    const component = (metric: string, known: number, value: number, reason: string) =>
      known === universe.rows ? void (values[metric] = roundMoney(value)) : void unavailable.push({ metric, reason });
    component("fees", universe.known.fees, universe.sums.fees, "COMPONENT_INCOMPLETE");
    component("shippingCosts", universe.known.shipping, universe.sums.shipping, "COMPONENT_INCOMPLETE");
    component("taxes", universe.known.accountTax, universe.sums.accountTax, "COMPONENT_INCOMPLETE");
    component("estimatedCmv", universe.known.estimatedCmv, universe.sums.estimatedCmv, "UNIT_COST_NOT_REGISTERED");
    const complete = ["fees", "shippingCosts", "taxes", "estimatedCmv"].every((metric) => metric in values);
    if (complete && universe.known.contributionProfit === universe.rows) {
      const profit = contributionProfitOf(totalRevenue, values.fees, values.shippingCosts, values.estimatedCmv, values.taxes);
      values.contributionProfit = roundMoney(profit);
      values.contributionMargin = roundMoney(marginPercent(profit, totalRevenue));
    } else {
      unavailable.push(
        { metric: "contributionProfit", reason: "PROFIT_COMPONENTS_INCOMPLETE" },
        { metric: "contributionMargin", reason: "PROFIT_COMPONENTS_INCOMPLETE" },
      );
    }
    return {
      values,
      unavailable,
      estimate: {
        cmvBasis: universe.cmvBases,
        cmvComputedAtFrom: universe.cmvComputedAtFrom?.toISOString() ?? null,
        cmvComputedAtTo: universe.cmvComputedAtTo?.toISOString() ?? null,
        rowsConsidered: universe.rows,
        rowsWithUnknownCost: universe.rows - universe.known.estimatedCmv,
      },
    };
  }

  private empty(period: ReturnType<typeof resolveSalesPeriod>, data: Record<string, unknown>): McpReadResult {
    return {
      data,
      resultCount: 0,
      period: period.effective,
      requestedPeriod: period.requested,
      currency: MCP_CURRENCY,
      accountsQueried: 0,
      accountsWithData: 0,
      coverageStatus: "unavailable",
      notes: ["Nenhuma conta autorizada está ativa para esta conexão."],
    };
  }
}
