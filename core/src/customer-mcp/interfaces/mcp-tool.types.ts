import type { DashboardPeriod } from "../../dashboard-analytics/interfaces/i-dashboard.service";
import type { McpToolName } from "../helpers/mcp-tool-catalog";
import type { McpErrorCode } from "./mcp-access.types";

export interface McpScopeArgs {
  /** Subset of the connection scope; omitted means every currently authorized account. */
  marketplaceAccountIds?: string[];
}

export interface McpPeriodArgs {
  period?: DashboardPeriod;
  /** Civil day keys (yyyy-MM-dd) in the user's timezone. */
  dateFrom?: string;
  dateTo?: string;
}

export interface McpPageArgs {
  page?: number;
  limit?: number;
}

export type McpFinancialEntryType = "REVENUE" | "EXPENSE" | "WITHDRAWAL";
export type McpFinancialEntryStatus = "PENDING" | "PAID" | "CANCELLED";

export interface McpToolArgsMap {
  list_accounts: Record<string, never>;
  get_sales_overview: McpScopeArgs & McpPeriodArgs;
  get_sales_trend: McpScopeArgs & McpPeriodArgs;
  get_top_products: McpScopeArgs &
    McpPeriodArgs & { sortBy?: "revenue" | "quantity" | "profit"; limit?: number };
  get_ads_overview: McpScopeArgs & McpPeriodArgs;
  list_ad_campaigns: McpScopeArgs & McpPeriodArgs & McpPageArgs;
  get_ad_campaign_detail: McpPeriodArgs & { marketplaceAccountId: string; campaignId: string };
  get_ad_items_performance: McpScopeArgs & McpPeriodArgs & McpPageArgs & { campaignId?: string };
  get_financial_dre: { month: string; marketplaceAccountId?: string };
  list_financial_entries: McpScopeArgs &
    McpPageArgs & {
      /** Competence date range (civil day keys); both are required. */
      dateFrom: string;
      dateTo: string;
      type?: McpFinancialEntryType;
      status?: McpFinancialEntryStatus;
      dreGroup?: string;
      search?: string;
    };
}

export type McpCoverageStatus = "complete" | "partial" | "unavailable" | "unknown";

export interface McpToolMeta {
  disclaimer: string;
  requestedPeriod: { period: string | null; dateFrom: string | null; dateTo: string | null };
  effectivePeriod: { dateFrom: string | null; dateTo: string | null; kind: "civil-day-keys" | "month" | "none" };
  timezone: string;
  /** Always BRL: OrbMetrics operates only in Brazil. */
  currency: string;
  dataThrough: string | null;
  /** Calculation or sync instant only when the source proves it. */
  syncedAt: string | "unknown";
  coverage: {
    accountsAuthorized: number;
    accountsQueried: number;
    accountsWithData: number | null;
    status: McpCoverageStatus;
  };
  completeness: McpCoverageStatus;
  omittedFields: string[];
  notes: string[];
  generatedAt: string;
}

export interface McpToolOutput {
  data: Record<string, unknown>;
  meta: McpToolMeta;
  resultCount: number;
}

export class McpToolError extends Error {
  constructor(
    readonly code: McpErrorCode,
    readonly detail?: string,
  ) {
    super(code);
    this.name = "McpToolError";
  }
}

/** Verified identifiers returned by admission; used for quotas, never a secret or PII. */
export interface McpAdmission {
  connectionId: string;
  ownerId: string;
  userId: string;
}

export const MCP_TOOL_SERVICE = Symbol("MCP_TOOL_SERVICE");

export interface IMcpToolService {
  /**
   * Authorizes the credential on this very call, runs one read-only tool and
   * writes the technical audit record. Throws `McpAuthorizationError` or `McpToolError`.
   */
  execute<T extends McpToolName>(
    tool: T,
    token: unknown,
    args: McpToolArgsMap[T],
    now?: Date,
  ): Promise<McpToolOutput>;
  /** Authenticates and re-reads plan/membership without running a tool (initialize, tools/list). */
  authenticate(token: unknown, now?: Date): Promise<McpAdmission>;
}

/** What a read service returns; the tool service completes the response metadata. */
export interface McpReadResult {
  data: Record<string, unknown>;
  resultCount: number;
  period?: McpToolMeta["effectivePeriod"];
  requestedPeriod?: McpToolMeta["requestedPeriod"];
  currency?: string;
  dataThrough?: string | null;
  syncedAt?: string;
  /**
   * True only when the source proves that data exists for the query. It gates the
   * `lastUsedAt` write and is never inferred from `resultCount` of a summary.
   */
  dataPresent?: boolean;
  accountsQueried: number;
  accountsWithData?: number | null;
  coverageStatus: McpCoverageStatus;
  omittedFields?: string[];
  notes?: string[];
}
