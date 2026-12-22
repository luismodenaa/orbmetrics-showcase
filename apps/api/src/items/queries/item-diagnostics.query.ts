import { BadRequestException, Injectable } from "@nestjs/common";
import { formatInTimeZone } from "date-fns-tz";
import {
  ItemRepository,
  Marketplace,
  MarketplaceAccountScopeService,
  SnapshotRepository,
} from "@orbmetrics/core";
import { resolveFiltersDateRange } from "@orbmetrics/core/dashboard-analytics/dashboard.helpers";
import { PERIOD_DAYS } from "@orbmetrics/core/shared/utils/date.utils";
import {
  FilterItemDiagnosticsDto,
  ItemDiagnosticFilter,
} from "../dto/filter-item-diagnostics.dto";
import {
  classifyItemDiagnostic,
  type ClassifiedItemDiagnostic,
  type ItemDiagnosticKind,
} from "./item-diagnostics.helpers";
import {
  compareItemDiagnostics,
  type ItemDiagnosticBenchmark,
} from "./item-diagnostics-benchmark";

const DAY_MS = 86_400_000;

function dayKeyTime(value: string): number {
  return Date.parse(`${value}T00:00:00.000Z`);
}

function normalizeTitle(value: string): string {
  return value.trim().normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export interface ItemDiagnosticRow extends ClassifiedItemDiagnostic {
  analysisDateFrom: string | null;
  marketplaceAccountId: string;
  externalId: string;
  title: string;
  thumbnail: string | null;
  categoryId: string | null;
  availableQty: number;
  price: number;
  permalink: string | null;
  benchmark?: ItemDiagnosticBenchmark;
}

export interface ItemDiagnosticsResult {
  items: ItemDiagnosticRow[];
  total: number;
  page: number;
  totalPages: number;
  dateFrom: string;
  dateTo: string;
  analysisDateTo: string | null;
  consolidatedThrough: string;
  includesToday: boolean;
  measuredAt: string | null;
  counts: Record<ItemDiagnosticKind, number>;
  withSalesCount: number;
  benchmarkRequired: boolean;
}

@Injectable()
export class ItemDiagnosticsQuery {
  constructor(
    private readonly snapshotRepository: SnapshotRepository,
    private readonly itemRepository: ItemRepository,
    private readonly scopeService: MarketplaceAccountScopeService,
  ) {}

  async execute(
    userId: string,
    dto: FilterItemDiagnosticsDto,
    timezone: string,
  ): Promise<ItemDiagnosticsResult> {
    if ((dto.dateFrom && !dto.dateTo) || (!dto.dateFrom && dto.dateTo)) {
      throw new BadRequestException("Informe início e fim do período personalizado");
    }
    if (dto.dateFrom && dto.dateTo) {
      for (const value of [dto.dateFrom, dto.dateTo]) {
        const parsed = new Date(`${value}T00:00:00.000Z`);
        if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
          throw new BadRequestException("Data do período inválida");
        }
      }
    }

    const todayKey = formatInTimeZone(new Date(), timezone, "yyyy-MM-dd");
    const consolidatedThrough = new Date(dayKeyTime(todayKey) - 3 * DAY_MS);
    const consolidatedThroughKey = consolidatedThrough.toISOString().slice(0, 10);
    const period = dto.period ?? "30d";
    // Existing Today/Yesterday URLs retain their literal intervals.
    const useConsolidatedPreset = !dto.dateFrom && period !== "1d" && period !== "yesterday";
    const { dateFrom, dateTo } = useConsolidatedPreset
      ? {
          dateFrom: new Date(consolidatedThrough.getTime() - (PERIOD_DAYS[period] - 1) * DAY_MS),
          dateTo: consolidatedThrough,
        }
      : resolveFiltersDateRange({ period, dateFrom: dto.dateFrom, dateTo: dto.dateTo, timezone });
    const dateFromKey = dateFrom.toISOString().slice(0, 10);
    const dateToKey = dateTo.toISOString().slice(0, 10);
    const selectedDays = (dayKeyTime(dateToKey) - dayKeyTime(dateFromKey)) / DAY_MS + 1;
    if (selectedDays < 1 || selectedDays > 150 || dateToKey > todayKey) {
      throw new BadRequestException("O período deve ter de 1 a 150 dias e terminar até hoje");
    }
    const analysisDateTo = dateToKey < consolidatedThroughKey
      ? dateToKey
      : consolidatedThroughKey;
    const hasConsolidatedDays = analysisDateTo >= dateFromKey;
    const accountIds = await this.scopeService.resolve(userId, {
      companyId: dto.companyId,
      marketplace: Marketplace.MERCADO_LIVRE,
      marketplaceAccountId: dto.marketplaceAccountId,
    });
    const [catalog, starts] = await Promise.all([
      this.itemRepository.findActiveDiagnosticCatalog(userId, accountIds),
      this.itemRepository.findItemVisitCollectionStarts(accountIds),
    ]);
    const activeAccounts = new Set(catalog.map((item) => item.marketplaceAccountId));
    const analysisStartByAccount = new Map(starts
      .filter((state) => activeAccounts.has(state.marketplaceAccountId))
      .map((state) => [
        state.marketplaceAccountId,
        dateFromKey > state.coverageStartDate.toISOString().slice(0, 10)
          ? dateFromKey
          : state.coverageStartDate.toISOString().slice(0, 10),
      ]));
    const accountRanges = hasConsolidatedDays
      ? [...analysisStartByAccount].filter(([, start]) => start <= analysisDateTo)
          .map(([marketplaceAccountId, start]) => ({
            marketplaceAccountId,
            dateFrom: new Date(`${start}T00:00:00.000Z`),
          }))
      : [];
    const metrics = accountRanges.length
      ? await this.snapshotRepository.getItemDiagnosticMetrics(
          userId,
          accountRanges,
          new Date(`${analysisDateTo}T00:00:00.000Z`),
        )
      : [];
    const metricMap = new Map(
      metrics.map((metric) => [
        `${metric.marketplaceAccountId}\u0000${metric.externalId}`,
        metric,
      ]),
    );
    const counts: Record<ItemDiagnosticKind, number> = {
      visits_without_sales: 0,
      zero_visits_zero_sales: 0,
      low_conversion: 0,
      low_traffic_high_conversion: 0,
      insufficient_data: 0,
      out_of_stock: 0,
      no_issue: 0,
    };
    const classified: ItemDiagnosticRow[] = catalog.map((item) => {
      const metric = metricMap.get(
        `${item.marketplaceAccountId}\u0000${item.externalId}`,
      );
      const analysisDateFrom = analysisStartByAccount.get(item.marketplaceAccountId);
      const coverageDays = analysisDateFrom && hasConsolidatedDays && analysisDateFrom <= analysisDateTo
        ? (dayKeyTime(analysisDateTo) - dayKeyTime(analysisDateFrom)) / DAY_MS + 1
        : 0;
      const result = classifyItemDiagnostic(item, metric, coverageDays);
      return { ...item, ...result, analysisDateFrom: analysisDateFrom ?? null };
    });

    const { comparable, opportunities } = compareItemDiagnostics(classified);
    const search = normalizeTitle(dto.search ?? "");
    const matching = classified.filter((item) => !search || normalizeTitle(item.title).includes(search));
    let benchmarkRequired = true;
    let withSalesCount = 0;
    for (const item of matching) {
      if (comparable.has(item)) benchmarkRequired = false;
      const benchmark = opportunities.get(item);
      if (benchmark) {
        item.kind = "low_traffic_high_conversion";
        item.benchmark = benchmark;
      }
      counts[item.kind] += 1;
      if (item.soldQty > 0) withSalesCount++;
    }

    const diagnostic = dto.diagnostic ?? ItemDiagnosticFilter.ALL;
    const filtered = matching.filter((item) => {
      if (diagnostic === ItemDiagnosticFilter.ALL) return true;
      if (diagnostic === ItemDiagnosticFilter.WITH_SALES) return item.soldQty > 0;
      return item.kind === diagnostic;
    });
    filtered.sort((a, b) => {
      if (diagnostic === ItemDiagnosticFilter.LOW_TRAFFIC_HIGH_CONVERSION) {
        return Number(b.ordersCount) - Number(a.ordersCount) ||
          Number(a.visits) - Number(b.visits) ||
          a.title.localeCompare(b.title, "pt-BR");
      }
      if (a.kind === "insufficient_data" && b.kind !== "insufficient_data") return 1;
      if (b.kind === "insufficient_data" && a.kind !== "insufficient_data") return -1;
      if (a.kind === "insufficient_data" && b.kind === "insufficient_data") {
        return b.measuredDays - a.measuredDays || b.soldQty - a.soldQty || a.title.localeCompare(b.title, "pt-BR");
      }
      return (b.visits ?? -1) - (a.visits ?? -1)
        || a.title.localeCompare(b.title, "pt-BR");
    });
    const limit = dto.limit ?? 25;
    const totalPages = Math.max(1, Math.ceil(filtered.length / limit));
    const page = Math.min(dto.page ?? 1, totalPages);
    const measuredAt = metrics.reduce<Date | null>(
      (latest, row) =>
        row.measuredAt && (!latest || row.measuredAt > latest)
          ? row.measuredAt
          : latest,
      null,
    );

    return {
      items: filtered.slice((page - 1) * limit, page * limit),
      total: filtered.length,
      page,
      totalPages,
      dateFrom: dateFromKey,
      dateTo: dateToKey,
      analysisDateTo: hasConsolidatedDays ? analysisDateTo : null,
      consolidatedThrough: consolidatedThroughKey,
      includesToday: dateToKey === todayKey,
      measuredAt: measuredAt?.toISOString() ?? null,
      counts,
      withSalesCount,
      benchmarkRequired,
    };
  }
}
