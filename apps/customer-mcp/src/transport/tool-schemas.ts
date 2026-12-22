import * as z from "zod/v4";
import type { McpToolArgsMap, McpToolName } from "@orbmetrics/core";

const accountId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const dayKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const accountSubset = z.array(accountId).min(1).max(20).optional();
const preset = z.enum(["1d", "yesterday", "7d", "14d", "30d"]).optional();
const page = z.number().int().min(1).max(100).optional();
const limit = z.number().int().min(1).max(20).optional();

const period = { period: preset, dateFrom: dayKey.optional(), dateTo: dayKey.optional() };
const scope = { marketplaceAccountIds: accountSubset };

/** Fixed allowlist; each schema is strict so unknown arguments are rejected, never ignored. */
export const CUSTOMER_TOOL_SCHEMAS = {
  list_accounts: z.object({}).strict(),
  get_sales_overview: z.object({ ...scope, ...period }).strict(),
  get_sales_trend: z.object({ ...scope, ...period }).strict(),
  get_top_products: z
    .object({
      ...scope,
      ...period,
      sortBy: z.enum(["revenue", "quantity", "profit"]).optional(),
      limit,
    })
    .strict(),
  get_ads_overview: z.object({ ...scope, ...period }).strict(),
  list_ad_campaigns: z.object({ ...scope, ...period, page, limit }).strict(),
  get_ad_campaign_detail: z
    .object({
      ...period,
      marketplaceAccountId: accountId,
      campaignId: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/),
    })
    .strict(),
  get_ad_items_performance: z
    .object({
      ...scope,
      ...period,
      page,
      limit,
      campaignId: z.string().regex(/^[A-Za-z0-9_.:-]{1,128}$/).optional(),
    })
    .strict(),
  get_financial_dre: z
    .object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), marketplaceAccountId: accountId.optional() })
    .strict(),
  list_financial_entries: z
    .object({
      ...scope,
      dateFrom: dayKey,
      dateTo: dayKey,
      type: z.enum(["REVENUE", "EXPENSE", "WITHDRAWAL"]).optional(),
      status: z.enum(["PENDING", "PAID", "CANCELLED"]).optional(),
      dreGroup: z
        .enum(["REVENUE", "DEDUCTION", "COGS", "VARIABLE_COST", "OPERATING_EXPENSE", "FINANCIAL_EXPENSE", "WITHDRAWAL", "OTHER"])
        .optional(),
      search: z.string().min(1).max(80).optional(),
      page: z.number().int().min(1).max(1000).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    })
    .strict(),
} satisfies { [K in McpToolName]: z.ZodType<McpToolArgsMap[K]> };
