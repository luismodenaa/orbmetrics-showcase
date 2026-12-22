import type { McpCallContext } from "../interfaces/i-mcp-authorization.service";
import type { PermissionScreen } from "../../roles/permissions.types";
import { getScreenPermission } from "../../roles/permissions.types";

/** The only screen with a hiddenMetrics vocabulary today. */
export const HIDDEN_METRICS_SCREEN: PermissionScreen = "dashboard.overview";

/**
 * avgTicket is revenue / orders and the responses expose both: hiding it alone would still let a caller
 * rebuild it (and revenue is in turn derivable from profit, costs and margins). It therefore hides the
 * whole group; counts that are not part of the algebra (orders, units, cancellations) stay available.
 */
const FINANCIAL_GROUP = ["revenue", "profit", "margin", "cost", "tax", "avgTicket"];

const GROUP_FIELDS = [
  "totalRevenue",
  "returnedRevenue",
  "avgTicket",
  "taxes",
  "fees",
  "shippingCosts",
  "adSpend",
  "cmv",
  "estimatedCmv",
  "contributionProfit",
  "contributionMargin",
  "netProfitAfterAds",
  "netMarginAfterAds",
  "grossProfit",
  "profitMargin",
];

const AVG_TICKET_FIELDS = ["avgTicket"];

export function hiddenMetricsFor(context: McpCallContext, screen: PermissionScreen): string[] {
  if (context.isOwner) {
    return [];
  }
  return getScreenPermission(context.permissions, screen)?.hiddenMetrics ?? [];
}

/**
 * True when a required screen other than dashboard.overview restricts metrics.
 * Their vocabulary is not defined, so the tool fails closed instead of guessing.
 */
export function hasUnsupportedHiddenMetrics(
  context: McpCallContext,
  screens: PermissionScreen[],
): boolean {
  return screens
    .filter((screen) => screen !== HIDDEN_METRICS_SCREEN)
    .some((screen) => hiddenMetricsFor(context, screen).length > 0);
}

/** Revenue, profit, margin, cost and tax are algebraically linked: hiding one hides the group. */
export function hidesFinancialGroup(hidden: string[]): boolean {
  return FINANCIAL_GROUP.some((metric) => hidden.includes(metric));
}

function withDeltas(fields: string[]): string[] {
  return fields.flatMap((field) => [field, `${field}Delta`]);
}

/**
 * Removes hidden fields entirely (never nulls them) so totals, deltas and
 * ratios cannot leak what a role may not see. Returns the omitted field names.
 */
export function projectSalesSummary(
  summary: Record<string, unknown>,
  hidden: string[],
): { summary: Record<string, unknown>; omitted: string[] } {
  const omitted = new Set<string>();
  if (hidesFinancialGroup(hidden)) {
    withDeltas(GROUP_FIELDS).forEach((field) => omitted.add(field));
  }
  if (hidden.includes("avgTicket")) {
    withDeltas(AVG_TICKET_FIELDS).forEach((field) => omitted.add(field));
  }
  const projected: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(summary)) {
    if (!omitted.has(key)) {
      projected[key] = value;
    }
  }
  return { summary: projected, omitted: [...omitted].filter((field) => field in summary).sort() };
}
