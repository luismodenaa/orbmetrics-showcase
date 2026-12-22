import { BadRequestException } from "@nestjs/common";
import { resolveAdsFiltersDateRange } from "../../ads-analytics/ads-date-range.helpers";
import { resolveFiltersDateRange } from "../../dashboard-analytics/dashboard.helpers";
import type { McpPeriodArgs, McpToolMeta } from "../interfaces/mcp-tool.types";
import { McpToolError } from "../interfaces/mcp-tool.types";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
export const MCP_MAX_PERIOD_DAYS = 90;

export interface McpResolvedPeriod {
  requested: McpToolMeta["requestedPeriod"];
  effective: McpToolMeta["effectivePeriod"];
  /** Arguments ready for the canonical Query Objects. */
  filters: { period?: McpPeriodArgs["period"]; dateFrom?: string; dateTo?: string };
}

/**
 * A real civil day: the engine normalizes impossible dates (2026-02-30 becomes 2026-03-02), so the key
 * must survive a round trip through ISO. Nothing is read from storage with a date that fails this.
 */
export function isCivilDateKey(value: string): boolean {
  if (!DATE_KEY.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function assertCustomRange(args: McpPeriodArgs, maxDays: number): void {
  if (args.period && (args.dateFrom || args.dateTo)) {
    throw new McpToolError("INVALID_ARGUMENTS", "period conflicts with dateFrom/dateTo");
  }
  if (!args.dateFrom && !args.dateTo) {
    return;
  }
  if (!args.dateFrom || !args.dateTo || !isCivilDateKey(args.dateFrom) || !isCivilDateKey(args.dateTo)) {
    throw new McpToolError("INVALID_ARGUMENTS", "dateFrom and dateTo must be yyyy-MM-dd");
  }
  const from = Date.parse(`${args.dateFrom}T00:00:00.000Z`);
  const to = Date.parse(`${args.dateTo}T00:00:00.000Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to) {
    throw new McpToolError("INVALID_ARGUMENTS", "invalid date range");
  }
  if ((to - from) / DAY_MS + 1 > maxDays) {
    throw new McpToolError("INVALID_ARGUMENTS", `period exceeds ${maxDays} days`);
  }
}

function requestedOf(args: McpPeriodArgs): McpToolMeta["requestedPeriod"] {
  return { period: args.period ?? null, dateFrom: args.dateFrom ?? null, dateTo: args.dateTo ?? null };
}

/** Sales use the canonical dashboard range (snapshot day keys in the user's timezone). */
export function resolveSalesPeriod(args: McpPeriodArgs, timezone: string): McpResolvedPeriod {
  assertCustomRange(args, MCP_MAX_PERIOD_DAYS);
  const filters = args.dateFrom ? { dateFrom: args.dateFrom, dateTo: args.dateTo } : { period: args.period ?? "7d" };
  const range = resolveFiltersDateRange({ ...filters, timezone });
  return {
    requested: requestedOf(args),
    effective: { dateFrom: dayKey(range.dateFrom), dateTo: dayKey(range.dateTo), kind: "civil-day-keys" },
    filters,
  };
}

/** Ads are consolidated until D-1; the canonical helper rejects "today" and resolves 1d as yesterday. */
export function resolveAdsPeriod(args: McpPeriodArgs, timezone: string): McpResolvedPeriod {
  assertCustomRange(args, MCP_MAX_PERIOD_DAYS);
  const filters = args.dateFrom ? { dateFrom: args.dateFrom, dateTo: args.dateTo } : { period: args.period ?? "30d" };
  try {
    const range = resolveAdsFiltersDateRange({ ...filters, timezone });
    return {
      requested: requestedOf(args),
      effective: { dateFrom: dayKey(range.dateFrom), dateTo: dayKey(range.dateTo), kind: "civil-day-keys" },
      filters,
    };
  } catch (error) {
    if (error instanceof BadRequestException) {
      throw new McpToolError("INVALID_ARGUMENTS", "ads period must end at D-1 or earlier");
    }
    throw error;
  }
}
