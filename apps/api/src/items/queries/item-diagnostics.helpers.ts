import type { ItemDiagnosticCatalogRow, ItemDiagnosticMetric } from "@orbmetrics/core";

export type ItemDiagnosticKind =
  | "visits_without_sales"
  | "zero_visits_zero_sales"
  | "low_conversion"
  | "low_traffic_high_conversion"
  | "insufficient_data"
  | "out_of_stock"
  | "no_issue";

export interface ClassifiedItemDiagnostic {
  kind: ItemDiagnosticKind;
  visits: number | null;
  measuredVisits: number | null;
  soldQty: number;
  ordersCount: number | null;
  ordersPerVisitPercent: number | null;
  unitsPerVisitPercent: number | null;
  measuredDays: number;
  coverageDays: number;
  measuredAt: Date | null;
}

export function classifyItemDiagnostic(
  item: Pick<ItemDiagnosticCatalogRow, "availableQty">,
  metric: ItemDiagnosticMetric | undefined,
  coverageDays: number,
): ClassifiedItemDiagnostic {
  const measuredDays = metric?.measuredDays ?? 0;
  const measuredVisits = metric && measuredDays > 0 ? metric.visits : null;
  const soldQty = metric?.soldQty ?? 0;
  const ordersCount = metric?.ordersCount ?? null;
  const complete = coverageDays > 0 && measuredDays === coverageDays && metric?.ordersMeasuredDays === coverageDays;
  const visits = complete ? measuredVisits : null;
  const inconsistentSales =
    (soldQty > 0 && (!ordersCount || visits === 0)) ||
    (ordersCount !== null && ordersCount > 0 && soldQty === 0);
  const ordersPerVisitPercent = !inconsistentSales && visits && ordersCount !== null
    ? (ordersCount / visits) * 100
    : null;
  const unitsPerVisitPercent = !inconsistentSales && visits ? (soldQty / visits) * 100 : null;

  let kind: ItemDiagnosticKind = "no_issue";
  if (!complete || inconsistentSales) {
    kind = "insufficient_data";
  } else if (item.availableQty <= 0) {
    kind = "out_of_stock";
  } else if (visits === 0 && soldQty === 0) {
    kind = "zero_visits_zero_sales";
  } else if (visits !== null && visits > 0 && soldQty === 0) {
    kind = "visits_without_sales";
  } else if (
    ordersPerVisitPercent !== null &&
    ordersPerVisitPercent > 0 &&
    ordersPerVisitPercent < 1
  ) {
    kind = "low_conversion";
  }

  return {
    kind,
    visits,
    measuredVisits,
    soldQty,
    ordersCount,
    ordersPerVisitPercent,
    unitsPerVisitPercent,
    measuredDays,
    coverageDays,
    measuredAt: metric?.measuredAt ?? null,
  };
}
