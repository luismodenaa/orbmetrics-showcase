import type { DailyAdAccountRollup } from "../../snapshots/interfaces/i-ads-snapshot.repository";

export interface McpAdsDayCoverage {
  accountDaysExpected: number;
  accountDaysPresent: number;
  /** True only when EVERY queried account has a persisted daily rollup for EVERY day of the period. */
  complete: boolean;
  /** Latest day with a rollup in the scope. */
  dataThrough: string | null;
  /** Sum of the persisted rollups; meaningful as the period total only when `complete`. */
  adSpend: number;
}

/**
 * Per account-and-day evidence from the canonical Ads daily rollups (one batched read). A persisted row
 * with adSpend 0 is an explicit zero; a missing row is unknown, never a zero: neither the success of the
 * query, nor freshness, nor the latest date proves that the days in between were collected.
 */
export function adsDayCoverage(
  rollups: Array<Pick<DailyAdAccountRollup, "marketplaceAccountId" | "date" | "adSpend">>,
  accountIds: string[],
  days: string[],
): McpAdsDayCoverage {
  const accounts = new Set(accountIds);
  const wanted = new Set(days);
  const present = new Set<string>();
  let adSpend = 0;
  let latest: string | null = null;
  for (const rollup of rollups) {
    const day = rollup.date.toISOString().slice(0, 10);
    if (!accounts.has(rollup.marketplaceAccountId) || !wanted.has(day)) continue;
    const key = `${rollup.marketplaceAccountId}:${day}`;
    adSpend += rollup.adSpend;
    present.add(key);
    if (latest === null || day > latest) latest = day;
  }
  const expected = accountIds.length * days.length;
  return {
    accountDaysExpected: expected,
    accountDaysPresent: present.size,
    complete: expected > 0 && present.size === expected,
    dataThrough: latest,
    adSpend,
  };
}
