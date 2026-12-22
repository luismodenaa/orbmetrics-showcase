import type { McpCoverageStatus } from "../interfaces/mcp-tool.types";
import type { McpDailySalesRow } from "../interfaces/i-mcp-sales-snapshot.repository";

const DAY_MS = 86_400_000;

export function dayKeysBetween(dateFrom: string, dateTo: string): string[] {
  const keys: string[] = [];
  for (let at = Date.parse(`${dateFrom}T00:00:00.000Z`); at <= Date.parse(`${dateTo}T00:00:00.000Z`); at += DAY_MS) {
    keys.push(new Date(at).toISOString().slice(0, 10));
  }
  return keys;
}

export interface McpDailyCoverage {
  status: McpCoverageStatus;
  accountsQueried: number;
  accountsWithData: number;
  daysRequested: number;
  daysWithSnapshot: number;
  accountDaysExpected: number;
  accountDaysPresent: number;
  dataThrough: string | null;
  updatedAt: string | null;
}

/**
 * Coverage is derived only from rows that exist: an account-day without a snapshot is
 * "absent" (unknown), never a proven zero. `complete` needs every account x day present.
 */
export function dailyCoverage(rows: McpDailySalesRow[], accountIds: string[], days: string[]): McpDailyCoverage {
  const present = new Set(rows.map((row) => `${row.marketplaceAccountId}:${row.date.toISOString().slice(0, 10)}`));
  const accounts = new Set(rows.map((row) => row.marketplaceAccountId));
  const snapshotDays = new Set(rows.map((row) => row.date.toISOString().slice(0, 10)));
  const expected = accountIds.length * days.length;
  const sortedDays = [...snapshotDays].sort();
  const latestDay = sortedDays.length > 0 ? sortedDays[sortedDays.length - 1] : null;
  const latestUpdate = rows.reduce<number | null>((max, row) => Math.max(max ?? 0, row.updatedAt.getTime()), null);
  return {
    status: present.size === 0 ? "unavailable" : present.size >= expected ? "complete" : "partial",
    accountsQueried: accountIds.length,
    accountsWithData: accounts.size,
    daysRequested: days.length,
    daysWithSnapshot: snapshotDays.size,
    accountDaysExpected: expected,
    accountDaysPresent: present.size,
    dataThrough: latestDay,
    updatedAt: latestUpdate === null ? null : new Date(latestUpdate).toISOString(),
  };
}
