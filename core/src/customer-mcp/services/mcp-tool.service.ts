import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import {
  hasUnsupportedHiddenMetrics,
} from "../helpers/mcp-hidden-metrics";
import { MCP_CURRENCY } from "../helpers/mcp-currency";
import {
  MCP_FRESHNESS_DISCLAIMER,
  MCP_TOOL_CATALOG,
  type McpToolName,
} from "../helpers/mcp-tool-catalog";
import {
  IMcpAuthorizationService,
  MCP_AUTHORIZATION_SERVICE,
  McpAuthorizationError,
  type McpCallContext,
} from "../interfaces/i-mcp-authorization.service";
import type { McpErrorCode } from "../interfaces/mcp-access.types";
import {
  IMcpToolService,
  McpAdmission,
  McpReadResult,
  McpToolArgsMap,
  McpToolError,
  McpToolMeta,
  McpToolOutput,
} from "../interfaces/mcp-tool.types";
import { McpAdsReadService } from "./mcp-ads-read.service";
import { McpAuditService } from "./mcp-audit.service";
import { McpFinancialReadService } from "./mcp-financial-read.service";
import { McpSalesReadService } from "./mcp-sales-read.service";

type McpToolHandler<K extends McpToolName> = (
  context: McpCallContext,
  args: McpToolArgsMap[K],
  accountIds: string[],
  subset: boolean,
) => Promise<McpReadResult>;

function errorCodeOf(error: unknown): McpErrorCode {
  if (error instanceof McpAuthorizationError || error instanceof McpToolError) {
    return error.code;
  }
  return error instanceof BadRequestException ? "INVALID_ARGUMENTS" : "UNAVAILABLE";
}

function requestedAccountIds(args: object): string[] {
  const input: { marketplaceAccountIds?: string[]; marketplaceAccountId?: string } = args;
  const ids = [...(input.marketplaceAccountIds ?? [])];
  if (input.marketplaceAccountId) {
    ids.push(input.marketplaceAccountId);
  }
  return [...new Set(ids)];
}

/** Read-only orchestration: authorize on this call, run one tool, audit technically, add metadata. */
@Injectable()
export class McpToolService implements IMcpToolService {
  constructor(
    @Inject(MCP_AUTHORIZATION_SERVICE) private readonly authorization: IMcpAuthorizationService,
    private readonly sales: McpSalesReadService,
    private readonly ads: McpAdsReadService,
    private readonly financial: McpFinancialReadService,
    private readonly audit: McpAuditService,
  ) {}

  authenticate(token: unknown, now = new Date()): Promise<McpAdmission> {
    return this.authorization.authenticate(token, now);
  }

  async execute<T extends McpToolName>(
    tool: T,
    token: unknown,
    args: McpToolArgsMap[T],
    now = new Date(),
  ): Promise<McpToolOutput> {
    const started = process.hrtime.bigint();
    const definition = MCP_TOOL_CATALOG.find((item) => item.name === tool);
    if (!definition) {
      throw new McpToolError("INVALID_ARGUMENTS");
    }
    const requested = requestedAccountIds(args);
    let context: McpCallContext | undefined;
    try {
      context = await this.authorization.authorize(
        token,
        { screens: definition.requiredScreens, requestedAccountIds: requested },
        now,
      );
      if (hasUnsupportedHiddenMetrics(context, definition.requiredScreens)) {
        throw new McpToolError("FORBIDDEN");
      }
      const result = await this.run(tool, context, args, context.effectiveAccountIds, requested.length > 0);
      const output: McpToolOutput = {
        data: result.data,
        meta: this.meta(context, result, now),
        resultCount: result.resultCount,
      };
      await this.record(context, tool, "SUCCESS", null, started, output.resultCount, now);
      if (result.dataPresent === true) {
        await this.authorization.recordUse(context.connectionId, now);
      }
      return output;
    } catch (error) {
      const code = errorCodeOf(error);
      const subject = context ?? (error instanceof McpAuthorizationError ? error.subject : undefined);
      if (subject) {
        const denied = code === "FORBIDDEN" || code === "PLAN_REQUIRED";
        await this.record(subject, tool, denied ? "DENIED" : "FAILED", code, started, null, now).catch(
          () => undefined,
        );
      }
      throw error instanceof McpAuthorizationError || error instanceof McpToolError
        ? error
        : new McpToolError(code);
    }
  }

  /** One entry per allowlisted tool; the table is the only dispatch point. */
  private readonly handlers: { [K in McpToolName]: McpToolHandler<K> } = {
    list_accounts: async (context) => this.accounts(context),
    get_sales_overview: (context, args, accountIds) => this.sales.overview(context, args, accountIds),
    get_sales_trend: (context, args, accountIds) => this.sales.trend(context, args, accountIds),
    get_top_products: (context, args, accountIds) => this.sales.topProducts(context, args, accountIds),
    get_ads_overview: (context, args, accountIds) => this.ads.overview(context, args, accountIds),
    list_ad_campaigns: (context, args, accountIds) => this.ads.campaigns(context, args, accountIds),
    get_ad_campaign_detail: (context, args, accountIds) => this.ads.campaignDetail(context, args, accountIds),
    get_ad_items_performance: (context, args, accountIds) => this.ads.items(context, args, accountIds),
    get_financial_dre: (context, args, accountIds) => this.financial.dre(context, args, accountIds),
    list_financial_entries: (context, args, accountIds, subset) =>
      this.financial.entries(context, args, accountIds, subset),
  };

  private run<T extends McpToolName>(
    tool: T,
    context: McpCallContext,
    args: McpToolArgsMap[T],
    accountIds: string[],
    subset: boolean,
  ): Promise<McpReadResult> {
    // TypeScript cannot correlate the key with its handler; the table above enforces it per key.
    const handler = this.handlers[tool] as McpToolHandler<T>;
    return handler(context, args, accountIds, subset);
  }

  private accounts(context: McpCallContext): McpReadResult {
    const accounts = context.accounts.map((account) => ({
      id: account.id,
      marketplace: account.marketplace,
      label: account.label,
      status: "ACTIVE",
      lastSyncAt: account.lastSyncAt?.toISOString() ?? null,
    }));
    return {
      data: { accounts },
      resultCount: accounts.length,
      dataPresent: accounts.length > 0,
      accountsQueried: accounts.length,
      accountsWithData: accounts.length,
      coverageStatus: "complete",
      notes: [
        "lastSyncAt é a última execução de sincronização da conta, quando conhecida; não prova a data dos dados de cada relatório.",
      ],
    };
  }

  private meta(context: McpCallContext, result: McpReadResult, now: Date): McpToolMeta {
    return {
      disclaimer: MCP_FRESHNESS_DISCLAIMER,
      requestedPeriod: result.requestedPeriod ?? { period: null, dateFrom: null, dateTo: null },
      effectivePeriod: result.period ?? { dateFrom: null, dateTo: null, kind: "none" },
      timezone: context.timezone,
      currency: result.currency ?? MCP_CURRENCY,
      dataThrough: result.dataThrough ?? null,
      syncedAt: result.syncedAt ?? "unknown",
      coverage: {
        accountsAuthorized: context.accountIds.length,
        accountsQueried: result.accountsQueried,
        accountsWithData: result.accountsWithData ?? null,
        status: result.coverageStatus,
      },
      completeness: result.coverageStatus,
      omittedFields: result.omittedFields ?? [],
      notes: result.notes ?? [],
      generatedAt: now.toISOString(),
    };
  }

  private record(
    context: Pick<McpCallContext, "connectionId" | "ownerId" | "userId">,
    tool: McpToolName,
    outcome: "SUCCESS" | "DENIED" | "FAILED",
    errorCode: McpErrorCode | null,
    started: bigint,
    resultCount: number | null,
    now: Date,
  ): Promise<void> {
    return this.audit.record(
      {
        connectionId: context.connectionId,
        ownerId: context.ownerId,
        userId: context.userId,
        tool,
        outcome,
        errorCode,
        durationMs: Number((process.hrtime.bigint() - started) / 1_000_000n),
        resultCount,
      },
      now,
    );
  }
}
