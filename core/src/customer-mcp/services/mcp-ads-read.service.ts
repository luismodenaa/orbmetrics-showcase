import { Inject, Injectable } from "@nestjs/common";
import { AdsCampaignDetailQuery } from "../../ads-analytics/queries/ads-campaign-detail.query";
import { AdsCampaignsQuery } from "../../ads-analytics/queries/ads-campaigns.query";
import { AdsItemsQuery } from "../../ads-analytics/queries/ads-items.query";
import { AdsOverviewQuery } from "../../ads-analytics/queries/ads-overview.query";
import type { AdsFilters, AdsResponseMeta } from "../../ads-analytics/interfaces/i-ads.service";
import { AdsSnapshotRepository } from "../../snapshots/ads-snapshot.repository";
import { adsDayCoverage, type McpAdsDayCoverage } from "../helpers/mcp-ads-coverage";
import { projectAdsItemCost } from "../helpers/mcp-ads-projection";
import { costEstimateNote, describeCostEstimate, type McpCostEstimateMetadata } from "../helpers/mcp-cost-estimate";
import {
  IMcpSalesSnapshotRepository,
  MCP_SALES_SNAPSHOT_REPOSITORY,
} from "../interfaces/i-mcp-sales-snapshot.repository";
import { MCP_CURRENCY } from "../helpers/mcp-currency";
import { dayKeysBetween } from "../helpers/mcp-sales-coverage";
import { resolveAdsPeriod } from "../helpers/mcp-period";
import type { McpCallContext } from "../interfaces/i-mcp-authorization.service";
import {
  McpCoverageStatus,
  McpReadResult,
  McpToolArgsMap,
  McpToolError,
} from "../interfaces/mcp-tool.types";

const ADS_NOTE =
  "Publicidade é consolidada até D-1 (ontem); hoje não é apresentado como período consolidado e o preset 1d significa ontem.";
const CURRENCY_NOTE = "Valores monetários de Ads em BRL (a OrbMetrics opera apenas no Brasil).";
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 20;
const MAX_PAGE = 100;

/**
 * "current" only says the accounts answered and the latest day is fresh: it does not prove that every day of
 * the period was collected. Complete additionally needs a persisted daily rollup for every account and day.
 */
function coverageOf(meta: AdsResponseMeta, days: McpAdsDayCoverage): McpCoverageStatus {
  if (meta.freshness === "unavailable") {
    return "unavailable";
  }
  const { expectedAccounts, successfulAccounts } = meta.coverage;
  if (expectedAccounts > 0 && successfulAccounts === expectedAccounts && meta.freshness === "current" && days.complete) {
    return "complete";
  }
  return "partial";
}

function pageOf(args: { page?: number; limit?: number }): { page: number; limit: number; offset: number } {
  const limit = Math.min(Math.max(args.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const page = Math.min(Math.max(args.page ?? 1, 1), MAX_PAGE);
  return { page, limit, offset: (page - 1) * limit };
}

/** Day-level evidence plus, for tools that expose cost-derived values, the description of the estimates behind them. */
type AdsEvidence = McpAdsDayCoverage & { estimate?: McpCostEstimateMetadata };

/** Ads reads through the canonical Query Objects, always scoped to explicit account ids. */
@Injectable()
export class McpAdsReadService {
  constructor(
    private readonly overviewQuery: AdsOverviewQuery,
    private readonly campaignsQuery: AdsCampaignsQuery,
    private readonly campaignDetailQuery: AdsCampaignDetailQuery,
    private readonly itemsQuery: AdsItemsQuery,
    private readonly adsSnapshots: AdsSnapshotRepository,
    @Inject(MCP_SALES_SNAPSHOT_REPOSITORY) private readonly costs: IMcpSalesSnapshotRepository,
  ) {}

  async overview(
    context: McpCallContext,
    args: McpToolArgsMap["get_ads_overview"],
    accountIds: string[],
  ): Promise<McpReadResult> {
    const period = resolveAdsPeriod(args, context.timezone);
    if (accountIds.length === 0) {
      return this.empty(period);
    }
    const response = await this.overviewQuery.execute(
      context.ownerId,
      this.filters(context, period.filters, accountIds),
    );
    return this.result(await this.dayCoverage(context.ownerId, accountIds, period), period, accountIds, response.meta, { overview: response }, 1, response.meta.coverage.successfulAccounts > 0 && response.meta.dataThrough !== null);
  }

  async campaigns(
    context: McpCallContext,
    args: McpToolArgsMap["list_ad_campaigns"],
    accountIds: string[],
  ): Promise<McpReadResult> {
    const period = resolveAdsPeriod(args, context.timezone);
    if (accountIds.length === 0) {
      return this.empty(period);
    }
    const paging = pageOf(args);
    const response = await this.campaignsQuery.execute(
      context.ownerId,
      this.filters(context, period.filters, accountIds),
    );
    const campaigns = response.campaigns.slice(paging.offset, paging.offset + paging.limit);
    const { summary } = response;
    return this.result(
      await this.evidence(context.ownerId, accountIds, period),
      period,
      accountIds,
      response.meta,
      {
        campaigns,
        total: response.total,
        page: paging.page,
        limit: paging.limit,
        hasMore: paging.offset + campaigns.length < response.total,
        summary: {
          activeCampaigns: summary.activeCampaigns,
          totalAdSpend: summary.totalAdSpend,
          avgRoas: summary.avgRoas,
          avgAcos: summary.avgAcos,
          healthyCampaigns: summary.healthyCampaigns,
          criticalCampaigns: summary.criticalCampaigns,
        },
      },
      campaigns.length,
      response.total > 0,
    );
  }

  async campaignDetail(
    context: McpCallContext,
    args: McpToolArgsMap["get_ad_campaign_detail"],
    accountIds: string[],
  ): Promise<McpReadResult> {
    const period = resolveAdsPeriod(args, context.timezone);
    // accountIds is the effective scope: exactly the single account already validated against the live connection.
    if (accountIds.length !== 1 || accountIds[0] !== args.marketplaceAccountId) {
      throw new McpToolError("FORBIDDEN");
    }
    const response = await this.campaignDetailQuery.execute(
      context.ownerId,
      args.campaignId,
      this.filters(context, period.filters, accountIds),
    );
    const detail = { ...response, items: response.items.map(projectAdsItemCost) };
    return this.result(await this.evidence(context.ownerId, accountIds, period), period, accountIds, response.meta, { detail }, 1, response.meta.coverage.successfulAccounts > 0);
  }

  async items(
    context: McpCallContext,
    args: McpToolArgsMap["get_ad_items_performance"],
    accountIds: string[],
  ): Promise<McpReadResult> {
    const period = resolveAdsPeriod(args, context.timezone);
    if (accountIds.length === 0) {
      return this.empty(period);
    }
    const paging = pageOf(args);
    const response = await this.itemsQuery.execute(context.ownerId, {
      ...this.filters(context, period.filters, accountIds),
      ...(args.campaignId ? { campaignId: args.campaignId } : {}),
    });
    const items = response.items.slice(paging.offset, paging.offset + paging.limit).map(projectAdsItemCost);
    return this.result(
      await this.evidence(context.ownerId, accountIds, period),
      period,
      accountIds,
      response.meta,
      {
        items,
        total: response.total,
        page: paging.page,
        limit: paging.limit,
        hasMore: paging.offset + items.length < response.total,
      },
      items.length,
      response.total > 0,
    );
  }

  private filters(
    context: McpCallContext,
    period: ReturnType<typeof resolveAdsPeriod>["filters"],
    accountIds: string[],
  ): AdsFilters {
    return { ...period, timezone: context.timezone, accountIds };
  }

  /** One batched read of the daily rollups of the scope: the evidence behind "every day collected". */
  private async dayCoverage(
    ownerId: string,
    accountIds: string[],
    period: ReturnType<typeof resolveAdsPeriod>,
  ): Promise<McpAdsDayCoverage> {
    const dateFrom = period.effective.dateFrom as string;
    const dateTo = period.effective.dateTo as string;
    const rollups = await this.adsSnapshots.getDailyAccountRollupsByUserId(ownerId, {
      dateFrom: new Date(`${dateFrom}T00:00:00.000Z`),
      dateTo: new Date(`${dateTo}T00:00:00.000Z`),
      accountIds,
    });
    return adsDayCoverage(rollups, accountIds, dayKeysBetween(dateFrom, dateTo));
  }

  /** Day coverage and the estimate description of the effective scope and period, read in parallel and in batch. */
  private async evidence(
    ownerId: string,
    accountIds: string[],
    period: ReturnType<typeof resolveAdsPeriod>,
  ): Promise<AdsEvidence> {
    const dateFrom = new Date(`${period.effective.dateFrom}T00:00:00.000Z`);
    const dateTo = new Date(`${period.effective.dateTo}T00:00:00.000Z`);
    const [days, window] = await Promise.all([
      this.dayCoverage(ownerId, accountIds, period),
      this.costs.costEstimateWindow({ ownerId, accountIds, dateFrom, dateTo }),
    ]);
    return { ...days, estimate: describeCostEstimate(window) };
  }

  private result(
    days: AdsEvidence,
    period: ReturnType<typeof resolveAdsPeriod>,
    accountIds: string[],
    meta: AdsResponseMeta,
    data: Record<string, unknown>,
    resultCount: number,
    dataPresent: boolean,
  ): McpReadResult {
    return {
      dataPresent,
      data: {
        ...data,
        metricAvailability: meta.metricAvailability,
        attributionModels: meta.attributionModels,
        adsDayCoverage: {
          accountDaysExpected: days.accountDaysExpected,
          accountDaysPresent: days.accountDaysPresent,
          complete: days.complete,
        },
        ...(days.estimate ? { costEstimate: days.estimate } : {}),
      },
      resultCount,
      period: period.effective,
      requestedPeriod: period.requested,
      currency: MCP_CURRENCY,
      dataThrough: meta.dataThrough,
      accountsQueried: accountIds.length,
      accountsWithData: meta.coverage.successfulAccounts,
      coverageStatus: coverageOf(meta, days),
      notes: [
        ADS_NOTE,
        CURRENCY_NOTE,
        ...(days.estimate ? [costEstimateNote(days.estimate)] : []),
        `Dias de Ads com dado persistido: ${days.accountDaysPresent} de ${days.accountDaysExpected} (conta × dia). Dia sem linha é desconhecido, não gasto zero; "current" não prova todas as datas nem tempo real.`,
        `Contas esperadas ${meta.coverage.expectedAccounts}, com sucesso ${meta.coverage.successfulAccounts}, com falha ${meta.coverage.failedAccounts}, sem suporte ${meta.coverage.unsupportedAccounts}.`,
      ],
    };
  }

  private empty(period: ReturnType<typeof resolveAdsPeriod>): McpReadResult {
    return {
      data: {},
      resultCount: 0,
      period: period.effective,
      requestedPeriod: period.requested,
      currency: MCP_CURRENCY,
      accountsQueried: 0,
      accountsWithData: 0,
      coverageStatus: "unavailable",
      notes: [ADS_NOTE, "Nenhuma conta autorizada está ativa para esta conexão."],
    };
  }
}
