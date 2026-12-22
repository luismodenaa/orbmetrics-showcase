import { Injectable, Logger } from "@nestjs/common";
import { Marketplace, type Order, Prisma } from "@prisma/client";
import { format } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { PrismaService } from "../prisma/prisma.service";

export const PROMOTION_ATTRIBUTION_COUNTED_STATUSES = [
  "EXACT_OFFER",
  "EXACT_CAMPAIGN",
  "UNIQUE_MATCH",
  "PRICE_TIME_MATCH",
] as const;

const SELLER_CAMPAIGN_TYPE = "SELLER_CAMPAIGN";
const PROMOTION_OVERVIEW_SELLER_STATUSES = [
  "started",
  "pending",
  "finished",
] as const;
const PROMOTION_OVERVIEW_PLATFORM_STATUSES = ["started", "pending"] as const;
const PROMOTION_OVERVIEW_PARTICIPATING_ITEM_STATUSES = [
  "active",
  "started",
  "pending",
  "paused",
  "finished",
] as const;
const OFFER_HISTORY_CREATE_BATCH_SIZE = 500;
const OFFER_HISTORY_UPSERT_CONCURRENCY = 10;
const SNAPSHOT_REBUILD_MAX_ATTEMPTS = 3;
const SNAPSHOT_REBUILD_TRANSACTION_MAX_WAIT_MS = 10_000;
const SNAPSHOT_REBUILD_TRANSACTION_TIMEOUT_MS = 30_000;

export type PromotionAttributionCountedStatus =
  (typeof PROMOTION_ATTRIBUTION_COUNTED_STATUSES)[number];

export interface UpsertPromotionOfferHistoryInput {
  historyKey: string;
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  promotionInternalId?: string | null;
  promotionMlId: string;
  promotionType: string;
  mlItemId: string;
  variationId?: string | null;
  offerId?: string | null;
  refId?: string | null;
  status: string;
  statusItem?: string | null;
  originalPrice?: number | null;
  dealPrice?: number | null;
  discountPercent?: number | null;
  fixedPercentage?: number | null;
  fixedAmount?: number | null;
  meliPercent?: number | null;
  sellerPercent?: number | null;
  startsAt?: Date | null;
  finishesAt?: Date | null;
  source: string;
  rawPayload?: Prisma.InputJsonValue | null;
}

export interface CatalogItemForAttribution {
  externalId: string;
  cost: number | null;
  sku: string | null;
  variations: Array<{
    externalVariationId: string;
    sku: string | null;
    cost: number | null;
  }>;
}

export interface PromotionOfferCandidate {
  id: string;
  promotionInternalId: string | null;
  promotionMlId: string;
  promotionType: string;
  mlItemId: string;
  variationId: string | null;
  offerId: string | null;
  status: string;
  originalPrice: number | null;
  dealPrice: number | null;
  discountPercent: number | null;
  startsAt: Date | null;
  finishesAt: Date | null;
}

export interface UpsertOrderPromotionAttributionInput {
  marketplaceAccountId: string;
  userId: string;
  marketplace: Marketplace;
  orderExternalId: string;
  orderLineKey: string;
  mlItemId: string;
  title?: string | null;
  variationId?: string | null;
  sellerSku?: string | null;
  soldAt: Date;
  quantity: number;
  unitPrice: number;
  fullUnitPrice?: number | null;
  saleFee?: number;
  shippingCostAllocated?: number;
  costAmount?: number;
  taxAmount?: number;
  discountTotal?: number;
  discountSeller?: number;
  discountMeli?: number;
  promotionInternalId?: string | null;
  promotionMlId?: string | null;
  promotionType?: string | null;
  offerId?: string | null;
  fundingMode?: string | null;
  attributionStatus: string;
  attributionMethod: string;
  candidateCount?: number;
  candidateOfferIds?: Prisma.InputJsonValue | null;
  ignoredFromCampaignMetrics?: boolean;
  reason?: string | null;
  rawOrderItemPayload?: Prisma.InputJsonValue | null;
  rawDiscountPayload?: Prisma.InputJsonValue | null;
}

export interface PromotionPerformancePoint {
  date: Date;
  revenue: number;
  grossProfit: number;
  discountSeller: number;
  discountMeli: number;
  unitsCount: number;
  ordersCount: number;
}

export interface PromotionPerformanceSummary {
  revenue: number;
  grossProfit: number;
  unitsCount: number;
  ordersCount: number;
  itemsCount: number;
  discountTotal: number;
  discountSeller: number;
  discountMeli: number;
  discountEfficiency: number | null;
  meliSharePercent: number;
}

export interface PromotionTopProduct {
  marketplaceAccountId?: string;
  mlItemId: string;
  title: string | null;
  unitsCount: number;
  revenue: number;
  grossProfit: number;
  discountSeller: number;
  discountMeli: number;
  profitMargin: number;
}

export interface PromotionLowMarginProduct extends PromotionTopProduct {}

export interface PromotionPerformanceResult {
  summary: PromotionPerformanceSummary;
  points: PromotionPerformancePoint[];
  topProducts: PromotionTopProduct[];
}

export interface PromotionPerformanceOverviewPeriod {
  key: string;
  label: string;
  dateFrom: Date | null;
  dateTo: Date | null;
}

export interface PromotionPerformanceOverviewByOrigin {
  origin: "seller" | "platform";
  label: string;
  campaignsCount: number;
  revenue: number;
  grossProfit: number;
  discountSeller: number;
  discountMeli: number;
  profitMargin: number;
  unitsCount: number;
  ordersCount: number;
}

export interface PromotionPerformanceOverviewCampaign {
  id: string;
  marketplaceAccountId: string;
  marketplace: Marketplace;
  name: string;
  type: string;
  status: string;
  startDate: Date | null;
  finishDate: Date | null;
  revenue: number;
  grossProfit: number;
  profitMargin: number;
  unitsCount: number;
  ordersCount: number;
  discountTotal: number;
  discountSeller: number;
  discountMeli: number;
  discountEfficiency: number | null;
}

export interface PromotionAttributionQuality {
  attributedItemsCount: number;
  ambiguousItemsCount: number;
  unattributedItemsCount: number;
  ignoredItemsCount: number;
  totalItemsCount: number;
  attributionRate: number;
}

export interface PromotionPerformanceOverviewResult {
  period: PromotionPerformanceOverviewPeriod;
  summary: PromotionPerformanceSummary & {
    profitMargin: number;
    campaignsWithSales: number;
    campaignsWithoutSales: number;
  };
  byOrigin: PromotionPerformanceOverviewByOrigin[];
  points: PromotionPerformancePoint[];
  campaigns: PromotionPerformanceOverviewCampaign[];
  profitRanking: PromotionPerformanceOverviewCampaign[];
  topProducts: PromotionTopProduct[];
  lowMarginProducts: PromotionLowMarginProduct[];
  attributionQuality: PromotionAttributionQuality;
}

@Injectable()
export class PromotionAttributionRepository {
  private readonly logger = new Logger(PromotionAttributionRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async upsertOfferHistories(
    inputs: UpsertPromotionOfferHistoryInput[],
  ): Promise<void> {
    if (inputs.length === 0) return;
    const now = new Date();
    const uniqueInputs = this.dedupeBy(inputs, (input) => input.historyKey);
    const historyKeys = uniqueInputs.map((input) => input.historyKey);

    const existingRows = await this.prisma.promotionOfferHistory.findMany({
      where: { historyKey: { in: historyKeys } },
      select: { historyKey: true },
    });
    const existingKeys = new Set(existingRows.map((row) => row.historyKey));
    const existingInputs = uniqueInputs.filter((input) =>
      existingKeys.has(input.historyKey),
    );
    const newInputs = uniqueInputs.filter(
      (input) => !existingKeys.has(input.historyKey),
    );

    let attemptedCreateCount = 0;
    let createdCount = 0;
    for (const batch of this.chunkArray(
      newInputs,
      OFFER_HISTORY_CREATE_BATCH_SIZE,
    )) {
      attemptedCreateCount += batch.length;
      const result = await this.prisma.promotionOfferHistory.createMany({
        data: batch.map((input) =>
          this.toOfferHistoryCreateInput(input, now),
        ),
        skipDuplicates: true,
      });
      createdCount += result.count;
    }

    const needsRaceUpdate =
      attemptedCreateCount > 0 && createdCount < attemptedCreateCount;
    const updateInputs = needsRaceUpdate
      ? uniqueInputs
      : existingInputs;

    for (const batch of this.chunkArray(
      updateInputs,
      OFFER_HISTORY_UPSERT_CONCURRENCY,
    )) {
      // Cada upsert fica em uma operação atômica e independente. Um único lote
      // transacional pode exceder o timeout padrão do Prisma em promoções grandes.
      await Promise.all(
        batch.map((input) =>
          this.prisma.promotionOfferHistory.upsert({
            where: { historyKey: input.historyKey },
            create: this.toOfferHistoryCreateInput(input, now),
            update: this.toOfferHistoryUpdateInput(input, now),
          }),
        ),
      );
    }
  }

  findOrderForAttribution(
    marketplaceAccountId: string,
    orderExternalId: string,
  ): Promise<Order | null> {
    return this.prisma.order.findUnique({
      where: {
        marketplaceAccountId_externalId: {
          marketplaceAccountId,
          externalId: orderExternalId,
        },
      },
    });
  }

  async findCatalogItems(
    marketplaceAccountId: string,
    mlItemIds: string[],
  ): Promise<Map<string, CatalogItemForAttribution>> {
    if (mlItemIds.length === 0) return new Map();
    const rows = await this.prisma.item.findMany({
      where: {
        marketplaceAccountId,
        externalId: { in: [...new Set(mlItemIds)] },
      },
      select: {
        externalId: true,
        cost: true,
        sku: true,
        variations: {
          select: {
            externalVariationId: true,
            sku: true,
            cost: true,
          },
        },
      },
    });

    return new Map(rows.map((row) => [row.externalId, row]));
  }

  async findOfferCandidatesByOfferId(params: {
    marketplaceAccountId: string;
    offerId: string;
    mlItemId: string;
    soldAt: Date;
    promotionMlId?: string | null;
  }): Promise<PromotionOfferCandidate[]> {
    const rows = await this.prisma.promotionOfferHistory.findMany({
      where: {
        marketplaceAccountId: params.marketplaceAccountId,
        offerId: params.offerId,
        mlItemId: params.mlItemId,
        ...(params.promotionMlId
          ? { promotionMlId: params.promotionMlId }
          : {}),
        ...this.offerActiveAt(params.soldAt),
      },
      orderBy: [{ lastSeenAt: "desc" }, { fetchedAt: "desc" }],
    });
    return rows.map((row) => this.mapOfferCandidate(row));
  }

  async findPromotionItemCandidates(params: {
    marketplaceAccountId: string;
    mlItemId: string;
    variationId?: string | null;
    soldAt: Date;
    promotionMlId?: string | null;
  }): Promise<PromotionOfferCandidate[]> {
    const rows = await this.prisma.promotionOfferHistory.findMany({
      where: {
        marketplaceAccountId: params.marketplaceAccountId,
        mlItemId: params.mlItemId,
        ...(params.promotionMlId ? { promotionMlId: params.promotionMlId } : {}),
        AND: [
          this.offerActiveAt(params.soldAt),
          ...(params.variationId
            ? [
                {
                  OR: [
                    { variationId: null },
                    { variationId: params.variationId },
                  ],
                },
              ]
            : []),
        ],
      },
      orderBy: [{ lastSeenAt: "desc" }, { fetchedAt: "desc" }],
    });

    return rows.map((row) => this.mapOfferCandidate(row));
  }

  private offerActiveAt(
    soldAt: Date,
  ): Prisma.PromotionOfferHistoryWhereInput {
    return {
      AND: [
        // A vigência do item não basta: payloads mistos do marketplace podem
        // associar a oferta anterior a uma campanha pai futura.
        {
          OR: [{ startsAt: null }, { startsAt: { lte: soldAt } }],
        },
        {
          OR: [{ finishesAt: null }, { finishesAt: { gte: soldAt } }],
        },
        {
          OR: [
            { promotionInternalId: null },
            {
              promotion: {
                is: {
                  AND: [
                    {
                      OR: [
                        { startDate: null },
                        { startDate: { lte: soldAt } },
                      ],
                    },
                    {
                      OR: [
                        { finishDate: null },
                        { finishDate: { gte: soldAt } },
                      ],
                    },
                  ],
                },
              },
            },
          ],
        },
      ],
    };
  }

  async replaceOrderAttributions(
    marketplaceAccountId: string,
    orderExternalId: string,
    inputs: UpsertOrderPromotionAttributionInput[],
  ): Promise<void> {
    const now = new Date();
    const uniqueInputs = this.dedupeBy(
      inputs,
      (input) => input.orderLineKey,
    );

    await this.prisma.$transaction([
      this.prisma.orderPromotionAttribution.deleteMany({
        where: {
          marketplaceAccountId,
          orderExternalId,
          ...(uniqueInputs.length > 0
            ? {
                orderLineKey: {
                  notIn: uniqueInputs.map((input) => input.orderLineKey),
                },
              }
            : {}),
        },
      }),
      ...uniqueInputs.map((input) =>
        this.prisma.orderPromotionAttribution.upsert({
          where: {
            marketplaceAccountId_orderExternalId_orderLineKey: {
              marketplaceAccountId,
              orderExternalId,
              orderLineKey: input.orderLineKey,
            },
          },
          create: this.toOrderAttributionCreateInput(input, now),
          update: this.toOrderAttributionUpdateInput(input, now),
        }),
      ),
    ]);
  }

  async rebuildDailySnapshotsForDates(
    marketplaceAccountId: string,
    dates: Date[],
  ): Promise<void> {
    const timezone = await this.timezoneForMarketplaceAccount(marketplaceAccountId);
    const uniqueDates = [
      ...new Set(dates.map((date) => this.localDateKey(date, timezone))),
    ];

    for (const dateKey of uniqueDates) {
      const date = new Date(`${dateKey}T00:00:00.000Z`);
      const nextDateKey = this.dateKey(this.addUtcDays(date, 1));
      const windowStart = fromZonedTime(`${dateKey}T00:00:00`, timezone);
      const windowEnd = fromZonedTime(`${nextDateKey}T00:00:00`, timezone);

      await this.rebuildDailySnapshotForDateWithRetry({
        marketplaceAccountId,
        date,
        dateKey,
        windowStart,
        windowEnd,
      });
    }
  }

  private async rebuildDailySnapshotForDateWithRetry(params: {
    marketplaceAccountId: string;
    date: Date;
    dateKey: string;
    windowStart: Date;
    windowEnd: Date;
  }): Promise<void> {
    for (
      let attempt = 1;
      attempt <= SNAPSHOT_REBUILD_MAX_ATTEMPTS;
      attempt += 1
    ) {
      try {
        await this.prisma.$transaction(
          async (tx) => {
            await this.lockDailySnapshotRebuild(
              tx,
              params.marketplaceAccountId,
              params.dateKey,
            );
            await this.rebuildDailySnapshotForDate(tx, params);
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
            maxWait: SNAPSHOT_REBUILD_TRANSACTION_MAX_WAIT_MS,
            timeout: SNAPSHOT_REBUILD_TRANSACTION_TIMEOUT_MS,
          },
        );
        return;
      } catch (error) {
        const canRetry =
          attempt < SNAPSHOT_REBUILD_MAX_ATTEMPTS &&
          this.isRetryableSnapshotRebuildError(error);
        if (!canRetry) throw error;

        this.logger.warn(
          `[promotion-attribution] Conflito ao reconstruir snapshots da conta ${params.marketplaceAccountId} em ${params.dateKey}; retry ${attempt + 1}/${SNAPSHOT_REBUILD_MAX_ATTEMPTS}`,
        );
      }
    }
  }

  private async lockDailySnapshotRebuild(
    tx: Prisma.TransactionClient,
    marketplaceAccountId: string,
    dateKey: string,
  ): Promise<void> {
    const lockKey = `promotion-snapshot:${marketplaceAccountId}:${dateKey}`;
    // Serializa a mesma conta/data entre workers e pods. ReadCommitted garante
    // que a leitura seguinte enxergue commits feitos enquanto este lock aguardava.
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text AS lock`,
    );
  }

  private async rebuildDailySnapshotForDate(
    tx: Prisma.TransactionClient,
    params: {
      marketplaceAccountId: string;
      date: Date;
      windowStart: Date;
      windowEnd: Date;
    },
  ): Promise<void> {
    const { marketplaceAccountId, date, windowStart, windowEnd } = params;

    const rows = await tx.orderPromotionAttribution.findMany({
      where: {
        marketplaceAccountId,
        soldAt: { gte: windowStart, lt: windowEnd },
        ignoredFromCampaignMetrics: false,
        attributionStatus: {
          in: [...PROMOTION_ATTRIBUTION_COUNTED_STATUSES],
        },
        promotionMlId: { not: null },
      },
    });

    const groups = new Map<
      string,
      {
        userId: string;
        marketplace: Marketplace;
        promotionInternalId: string | null;
        promotionMlId: string;
        promotionType: string | null;
        orderIds: Set<string>;
        itemsCount: number;
        unitsCount: number;
        revenue: number;
        discountTotal: number;
        discountSeller: number;
        discountMeli: number;
        fees: number;
        shippingCost: number;
        taxes: number;
        cost: number;
      }
    >();
    const productGroups = new Map<
      string,
      {
        userId: string;
        marketplace: Marketplace;
        promotionInternalId: string | null;
        promotionMlId: string;
        promotionType: string | null;
        mlItemId: string;
        title: string | null;
        sellerSku: string | null;
        itemsCount: number;
        unitsCount: number;
        revenue: number;
        discountTotal: number;
        discountSeller: number;
        discountMeli: number;
        fees: number;
        shippingCost: number;
        taxes: number;
        cost: number;
      }
    >();

    for (const row of rows) {
      if (!row.promotionMlId) continue;
      const current = groups.get(row.promotionMlId) ?? {
        userId: row.userId,
        marketplace: row.marketplace,
        promotionInternalId: row.promotionInternalId,
        promotionMlId: row.promotionMlId,
        promotionType: row.promotionType,
        orderIds: new Set<string>(),
        itemsCount: 0,
        unitsCount: 0,
        revenue: 0,
        discountTotal: 0,
        discountSeller: 0,
        discountMeli: 0,
        fees: 0,
        shippingCost: 0,
        taxes: 0,
        cost: 0,
      };

      current.orderIds.add(row.orderExternalId);
      current.itemsCount += 1;
      current.unitsCount += row.quantity;
      current.revenue += row.unitPrice * row.quantity;
      current.discountTotal += row.discountTotal;
      current.discountSeller += row.discountSeller;
      current.discountMeli += row.discountMeli;
      current.fees += row.saleFee * row.quantity;
      current.shippingCost += row.shippingCostAllocated;
      current.taxes += row.taxAmount;
      current.cost += row.costAmount;
      groups.set(row.promotionMlId, current);

      const productKey = `${row.promotionMlId}:${row.mlItemId}`;
      const productCurrent = productGroups.get(productKey) ?? {
        userId: row.userId,
        marketplace: row.marketplace,
        promotionInternalId: row.promotionInternalId,
        promotionMlId: row.promotionMlId,
        promotionType: row.promotionType,
        mlItemId: row.mlItemId,
        title: row.title,
        sellerSku: row.sellerSku,
        itemsCount: 0,
        unitsCount: 0,
        revenue: 0,
        discountTotal: 0,
        discountSeller: 0,
        discountMeli: 0,
        fees: 0,
        shippingCost: 0,
        taxes: 0,
        cost: 0,
      };
      productCurrent.itemsCount += 1;
      productCurrent.unitsCount += row.quantity;
      productCurrent.revenue += row.unitPrice * row.quantity;
      productCurrent.discountTotal += row.discountTotal;
      productCurrent.discountSeller += row.discountSeller;
      productCurrent.discountMeli += row.discountMeli;
      productCurrent.fees += row.saleFee * row.quantity;
      productCurrent.shippingCost += row.shippingCostAllocated;
      productCurrent.taxes += row.taxAmount;
      productCurrent.cost += row.costAmount;
      productGroups.set(productKey, productCurrent);
    }

    const performanceSnapshots = Array.from(groups.values()).map((group) => {
      const realRevenue = group.revenue + group.discountMeli;
      const grossProfit =
        realRevenue -
        group.fees -
        group.shippingCost -
        group.taxes -
        group.cost;
      return {
        marketplaceAccountId,
        userId: group.userId,
        marketplace: group.marketplace,
        date,
        promotionInternalId: group.promotionInternalId,
        promotionMlId: group.promotionMlId,
        promotionType: group.promotionType,
        ordersCount: group.orderIds.size,
        itemsCount: group.itemsCount,
        unitsCount: group.unitsCount,
        revenue: this.roundMoney(group.revenue),
        discountTotal: this.roundMoney(group.discountTotal),
        discountSeller: this.roundMoney(group.discountSeller),
        discountMeli: this.roundMoney(group.discountMeli),
        fees: this.roundMoney(group.fees),
        shippingCost: this.roundMoney(group.shippingCost),
        taxes: this.roundMoney(group.taxes),
        cost: this.roundMoney(group.cost),
        grossProfit: this.roundMoney(grossProfit),
        profitMargin:
          realRevenue > 0
            ? Math.round((grossProfit / realRevenue) * 1000) / 10
            : 0,
      };
    });
    const productSnapshots = Array.from(productGroups.values()).map((group) => {
      const realRevenue = group.revenue + group.discountMeli;
      const grossProfit =
        realRevenue -
        group.fees -
        group.shippingCost -
        group.taxes -
        group.cost;
      return {
        marketplaceAccountId,
        userId: group.userId,
        marketplace: group.marketplace,
        date,
        promotionInternalId: group.promotionInternalId,
        promotionMlId: group.promotionMlId,
        promotionType: group.promotionType,
        mlItemId: group.mlItemId,
        title: group.title,
        sellerSku: group.sellerSku,
        itemsCount: group.itemsCount,
        unitsCount: group.unitsCount,
        revenue: this.roundMoney(group.revenue),
        discountTotal: this.roundMoney(group.discountTotal),
        discountSeller: this.roundMoney(group.discountSeller),
        discountMeli: this.roundMoney(group.discountMeli),
        fees: this.roundMoney(group.fees),
        shippingCost: this.roundMoney(group.shippingCost),
        taxes: this.roundMoney(group.taxes),
        cost: this.roundMoney(group.cost),
        grossProfit: this.roundMoney(grossProfit),
        profitMargin:
          realRevenue > 0
            ? Math.round((grossProfit / realRevenue) * 1000) / 10
            : 0,
      };
    });

    await tx.dailyPromotionPerformanceSnapshot.deleteMany({
      where: { marketplaceAccountId, date },
    });
    await tx.dailyPromotionProductPerformanceSnapshot.deleteMany({
      where: { marketplaceAccountId, date },
    });
    if (performanceSnapshots.length > 0) {
      await tx.dailyPromotionPerformanceSnapshot.createMany({
        data: performanceSnapshots,
      });
    }
    if (productSnapshots.length > 0) {
      await tx.dailyPromotionProductPerformanceSnapshot.createMany({
        data: productSnapshots,
      });
    }
  }

  private isRetryableSnapshotRebuildError(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" || error.code === "P2034")
    );
  }

  async getPromotionPerformance(params: {
    marketplaceAccountId: string;
    promotionMlId: string;
    dateFrom?: Date;
    dateTo?: Date;
  }): Promise<PromotionPerformanceResult> {
    const [snapshots, productSnapshots] = await Promise.all([
      this.prisma.dailyPromotionPerformanceSnapshot.findMany({
        where: {
          marketplaceAccountId: params.marketplaceAccountId,
          promotionMlId: params.promotionMlId,
          ...(params.dateFrom || params.dateTo
            ? {
                date: {
                  ...(params.dateFrom ? { gte: params.dateFrom } : {}),
                  ...(params.dateTo ? { lte: params.dateTo } : {}),
                },
              }
            : {}),
        },
        orderBy: { date: "asc" },
      }),
      this.prisma.dailyPromotionProductPerformanceSnapshot.findMany({
        where: {
          marketplaceAccountId: params.marketplaceAccountId,
          promotionMlId: params.promotionMlId,
          ...(params.dateFrom || params.dateTo
            ? {
                date: {
                  ...(params.dateFrom ? { gte: params.dateFrom } : {}),
                  ...(params.dateTo ? { lte: params.dateTo } : {}),
                },
              }
            : {}),
        },
      }),
    ]);

    const topProductsMap = new Map<string, PromotionTopProduct>();
    for (const row of productSnapshots) {
      const current = topProductsMap.get(row.mlItemId) ?? {
        mlItemId: row.mlItemId,
        title: row.title,
        unitsCount: 0,
        revenue: 0,
        grossProfit: 0,
        discountSeller: 0,
        discountMeli: 0,
        profitMargin: 0,
      };
      current.title = current.title ?? row.title;
      current.unitsCount += row.unitsCount;
      current.revenue += row.revenue;
      current.grossProfit += row.grossProfit;
      current.discountSeller += row.discountSeller;
      current.discountMeli += row.discountMeli;
      topProductsMap.set(row.mlItemId, current);
    }

    const summary = snapshots.reduce<PromotionPerformanceSummary>(
      (acc, row) => ({
        revenue: acc.revenue + row.revenue,
        grossProfit: acc.grossProfit + row.grossProfit,
        unitsCount: acc.unitsCount + row.unitsCount,
        ordersCount: acc.ordersCount + row.ordersCount,
        itemsCount: acc.itemsCount + row.itemsCount,
        discountTotal: acc.discountTotal + row.discountTotal,
        discountSeller: acc.discountSeller + row.discountSeller,
        discountMeli: acc.discountMeli + row.discountMeli,
        discountEfficiency: null,
        meliSharePercent: 0,
      }),
      {
        revenue: 0,
        grossProfit: 0,
        unitsCount: 0,
        ordersCount: 0,
        itemsCount: 0,
        discountTotal: 0,
        discountSeller: 0,
        discountMeli: 0,
        discountEfficiency: null,
        meliSharePercent: 0,
      },
    );

    return {
      summary: {
        revenue: this.roundMoney(summary.revenue),
        grossProfit: this.roundMoney(summary.grossProfit),
        unitsCount: summary.unitsCount,
        ordersCount: summary.ordersCount,
        itemsCount: summary.itemsCount,
        discountTotal: this.roundMoney(summary.discountTotal),
        discountSeller: this.roundMoney(summary.discountSeller),
        discountMeli: this.roundMoney(summary.discountMeli),
        discountEfficiency: this.discountEfficiency(
          summary.grossProfit,
          summary.discountSeller,
        ),
        meliSharePercent: this.percentage(
          summary.discountMeli,
          summary.discountTotal,
        ),
      },
      points: snapshots.map((row) => ({
        date: row.date,
        revenue: row.revenue,
        grossProfit: row.grossProfit,
        discountSeller: row.discountSeller,
        discountMeli: row.discountMeli,
        unitsCount: row.unitsCount,
        ordersCount: row.ordersCount,
      })),
      topProducts: Array.from(topProductsMap.values())
        .map((row) => ({
          ...row,
          revenue: this.roundMoney(row.revenue),
          grossProfit: this.roundMoney(row.grossProfit),
          discountSeller: this.roundMoney(row.discountSeller),
          discountMeli: this.roundMoney(row.discountMeli),
          profitMargin: this.profitMargin(
            row.grossProfit,
            row.revenue + row.discountMeli,
          ),
        }))
        .sort((a, b) => b.revenue - a.revenue)
        .slice(0, 5),
    };
  }

  async getPromotionsPerformanceOverview(params: {
    marketplaceAccountIds: string[];
    period: PromotionPerformanceOverviewPeriod;
  }): Promise<PromotionPerformanceOverviewResult> {
    const dateFilter =
      params.period.dateFrom || params.period.dateTo
        ? {
            date: {
              ...(params.period.dateFrom ? { gte: params.period.dateFrom } : {}),
              ...(params.period.dateTo ? { lte: params.period.dateTo } : {}),
            },
          }
        : {};

    const [snapshots, productSnapshots] = await Promise.all([
      this.prisma.dailyPromotionPerformanceSnapshot.findMany({
        where: {
          marketplaceAccountId: { in: params.marketplaceAccountIds },
          ...dateFilter,
        },
        orderBy: { date: "asc" },
      }),
      this.prisma.dailyPromotionProductPerformanceSnapshot.findMany({
        where: {
          marketplaceAccountId: { in: params.marketplaceAccountIds },
          ...dateFilter,
        },
      }),
    ]);

    const snapshotPromotionIds = [
      ...new Set(snapshots.map((row) => row.promotionMlId)),
    ];
    const promotions = await this.prisma.promotion.findMany({
      where: {
        marketplaceAccountId: { in: params.marketplaceAccountIds },
        OR: [
          {
            type: SELLER_CAMPAIGN_TYPE,
            status: { in: [...PROMOTION_OVERVIEW_SELLER_STATUSES] },
          },
          {
            type: { not: SELLER_CAMPAIGN_TYPE },
            status: { in: [...PROMOTION_OVERVIEW_PLATFORM_STATUSES] },
          },
          {
            type: { not: SELLER_CAMPAIGN_TYPE },
            status: "finished",
            items: {
              some: {
                status: {
                  in: [...PROMOTION_OVERVIEW_PARTICIPATING_ITEM_STATUSES],
                },
              },
            },
          },
          ...(snapshotPromotionIds.length > 0
            ? [{ mlId: { in: snapshotPromotionIds } }]
            : []),
        ],
      },
    });
    const promotionByScopeKey = new Map(
      promotions.map((promotion) => [
        this.promotionScopeKey(promotion.marketplaceAccountId, promotion.mlId),
        promotion,
      ]),
    );
    const listablePromotionKeys = new Set(
      promotions
        .filter((promotion) => this.isListablePromotion(promotion))
        .map((promotion) =>
          this.promotionScopeKey(
            promotion.marketplaceAccountId,
            promotion.mlId,
          ),
        ),
    );

    const campaignMap = new Map<string, PromotionPerformanceOverviewCampaign>();
    const pointMap = new Map<string, PromotionPerformancePoint>();

    let summaryRevenue = 0;
    let summaryGrossProfit = 0;
    let summaryUnits = 0;
    let summaryOrders = 0;
    let summaryItems = 0;
    let summaryDiscount = 0;
    let summaryDiscountSeller = 0;
    let summaryDiscountMeli = 0;

    for (const row of snapshots) {
      const promotionKey = this.promotionScopeKey(
        row.marketplaceAccountId,
        row.promotionMlId,
      );
      const promotion = promotionByScopeKey.get(promotionKey);
      const existing = campaignMap.get(promotionKey) ?? {
        id: row.promotionMlId,
        marketplaceAccountId: row.marketplaceAccountId,
        marketplace: row.marketplace,
        name: promotion?.name ?? row.promotionMlId,
        type: promotion?.type ?? row.promotionType ?? "",
        status: promotion?.status ?? "",
        startDate: promotion?.startDate ?? null,
        finishDate: promotion?.finishDate ?? null,
        revenue: 0,
        grossProfit: 0,
        profitMargin: 0,
        unitsCount: 0,
        ordersCount: 0,
        discountTotal: 0,
        discountSeller: 0,
        discountMeli: 0,
        discountEfficiency: null,
      };

      existing.revenue += row.revenue;
      existing.grossProfit += row.grossProfit;
      existing.unitsCount += row.unitsCount;
      existing.ordersCount += row.ordersCount;
      existing.discountTotal += row.discountTotal;
      existing.discountSeller += row.discountSeller;
      existing.discountMeli += row.discountMeli;
      campaignMap.set(promotionKey, existing);

      const dateKey = this.dateKey(row.date);
      const point = pointMap.get(dateKey) ?? {
        date: row.date,
        revenue: 0,
        grossProfit: 0,
        discountSeller: 0,
        discountMeli: 0,
        unitsCount: 0,
        ordersCount: 0,
      };
      point.revenue += row.revenue;
      point.grossProfit += row.grossProfit;
      point.discountSeller += row.discountSeller;
      point.discountMeli += row.discountMeli;
      point.unitsCount += row.unitsCount;
      point.ordersCount += row.ordersCount;
      pointMap.set(dateKey, point);

      summaryRevenue += row.revenue;
      summaryGrossProfit += row.grossProfit;
      summaryUnits += row.unitsCount;
      summaryOrders += row.ordersCount;
      summaryItems += row.itemsCount;
      summaryDiscount += row.discountTotal;
      summaryDiscountSeller += row.discountSeller;
      summaryDiscountMeli += row.discountMeli;
    }

    const topProductsMap = new Map<string, PromotionTopProduct>();
    for (const row of productSnapshots) {
      const productKey = `${row.marketplaceAccountId}:${row.mlItemId}`;
      const current = topProductsMap.get(productKey) ?? {
        marketplaceAccountId: row.marketplaceAccountId,
        mlItemId: row.mlItemId,
        title: row.title,
        unitsCount: 0,
        revenue: 0,
        grossProfit: 0,
        discountSeller: 0,
        discountMeli: 0,
        profitMargin: 0,
      };
      current.title = current.title ?? row.title;
      current.unitsCount += row.unitsCount;
      current.revenue += row.revenue;
      current.grossProfit += row.grossProfit;
      current.discountSeller += row.discountSeller;
      current.discountMeli += row.discountMeli;
      topProductsMap.set(productKey, current);
    }

    const campaigns = Array.from(campaignMap.values())
      .map((campaign) => ({
        ...campaign,
        revenue: this.roundMoney(campaign.revenue),
        grossProfit: this.roundMoney(campaign.grossProfit),
        discountTotal: this.roundMoney(campaign.discountTotal),
        discountSeller: this.roundMoney(campaign.discountSeller),
        discountMeli: this.roundMoney(campaign.discountMeli),
        profitMargin: this.profitMargin(
          campaign.grossProfit,
          campaign.revenue + campaign.discountMeli,
        ),
        discountEfficiency: this.discountEfficiency(
          campaign.grossProfit,
          campaign.discountSeller,
        ),
      }))
      .sort((a, b) => b.revenue - a.revenue);
    const profitRanking = [...campaigns].sort(
      (a, b) => b.grossProfit - a.grossProfit,
    );

    const campaignSalesKeys = new Set(
      campaigns.map((campaign) =>
        this.promotionScopeKey(campaign.marketplaceAccountId, campaign.id),
      ),
    );
    const listableCampaignsWithSales = [...listablePromotionKeys].filter((key) =>
      campaignSalesKeys.has(key),
    ).length;

    const originMap = new Map<
      "seller" | "platform",
      PromotionPerformanceOverviewByOrigin
    >([
      [
        "seller",
        {
          origin: "seller",
          label: "Campanha do Vendedor",
          campaignsCount: promotions.filter(
            (promotion) =>
              this.isListablePromotion(promotion) &&
              promotion.type === SELLER_CAMPAIGN_TYPE,
          ).length,
          revenue: 0,
          grossProfit: 0,
          discountSeller: 0,
          discountMeli: 0,
          profitMargin: 0,
          unitsCount: 0,
          ordersCount: 0,
        },
      ],
      [
        "platform",
        {
          origin: "platform",
          label: "Campanha do marketplace",
          campaignsCount: promotions.filter(
            (promotion) =>
              this.isListablePromotion(promotion) &&
              promotion.type !== SELLER_CAMPAIGN_TYPE,
          ).length,
          revenue: 0,
          grossProfit: 0,
          discountSeller: 0,
          discountMeli: 0,
          profitMargin: 0,
          unitsCount: 0,
          ordersCount: 0,
        },
      ],
    ]);

    for (const campaign of campaigns) {
      const origin =
        campaign.type === SELLER_CAMPAIGN_TYPE ? "seller" : "platform";
      const current = originMap.get(origin)!;
      current.revenue += campaign.revenue;
      current.grossProfit += campaign.grossProfit;
      current.discountSeller += campaign.discountSeller;
      current.discountMeli += campaign.discountMeli;
      current.unitsCount += campaign.unitsCount;
      current.ordersCount += campaign.ordersCount;
    }

    const byOrigin = Array.from(originMap.values()).map((origin) => ({
      ...origin,
      revenue: this.roundMoney(origin.revenue),
      grossProfit: this.roundMoney(origin.grossProfit),
      discountSeller: this.roundMoney(origin.discountSeller),
      discountMeli: this.roundMoney(origin.discountMeli),
      profitMargin: this.profitMargin(
        origin.grossProfit,
        origin.revenue + origin.discountMeli,
      ),
    }));

    const topProducts = Array.from(topProductsMap.values())
      .map((product) => ({
        ...product,
        revenue: this.roundMoney(product.revenue),
        grossProfit: this.roundMoney(product.grossProfit),
        discountSeller: this.roundMoney(product.discountSeller),
        discountMeli: this.roundMoney(product.discountMeli),
        profitMargin: this.profitMargin(
          product.grossProfit,
          product.revenue + product.discountMeli,
        ),
      }))
      .sort((a, b) => b.revenue - a.revenue);
    const attributionQuality = await this.getAttributionQuality({
      marketplaceAccountIds: params.marketplaceAccountIds,
      period: params.period,
    });

    return {
      period: params.period,
      summary: {
        revenue: this.roundMoney(summaryRevenue),
        grossProfit: this.roundMoney(summaryGrossProfit),
        profitMargin: this.profitMargin(
          summaryGrossProfit,
          summaryRevenue + summaryDiscountMeli,
        ),
        unitsCount: summaryUnits,
        ordersCount: summaryOrders,
        itemsCount: summaryItems,
        discountTotal: this.roundMoney(summaryDiscount),
        discountSeller: this.roundMoney(summaryDiscountSeller),
        discountMeli: this.roundMoney(summaryDiscountMeli),
        discountEfficiency: this.discountEfficiency(
          summaryGrossProfit,
          summaryDiscountSeller,
        ),
        meliSharePercent: this.percentage(
          summaryDiscountMeli,
          summaryDiscount,
        ),
        campaignsWithSales: listableCampaignsWithSales,
        campaignsWithoutSales: Math.max(
          listablePromotionKeys.size - listableCampaignsWithSales,
          0,
        ),
      },
      byOrigin,
      points: Array.from(pointMap.values())
        .map((point) => ({
          ...point,
          revenue: this.roundMoney(point.revenue),
          grossProfit: this.roundMoney(point.grossProfit),
          discountSeller: this.roundMoney(point.discountSeller),
          discountMeli: this.roundMoney(point.discountMeli),
        }))
        .sort((a, b) => a.date.getTime() - b.date.getTime()),
      campaigns,
      profitRanking: profitRanking.slice(0, 5),
      topProducts: topProducts.slice(0, 5),
      lowMarginProducts: topProducts
        .filter((product) => product.profitMargin <= 5)
        .sort((a, b) => b.unitsCount - a.unitsCount)
        .slice(0, 5),
      attributionQuality,
    };
  }

  private isListablePromotion(promotion: {
    type: string;
    status: string;
  }): boolean {
    if (promotion.type === SELLER_CAMPAIGN_TYPE) {
      return (PROMOTION_OVERVIEW_SELLER_STATUSES as readonly string[]).includes(
        promotion.status,
      );
    }
    return (
      (PROMOTION_OVERVIEW_PLATFORM_STATUSES as readonly string[]).includes(
        promotion.status,
      ) || promotion.status === "finished"
    );
  }

  private async getAttributionQuality(params: {
    marketplaceAccountIds: string[];
    period: PromotionPerformanceOverviewPeriod;
  }): Promise<PromotionAttributionQuality> {
    const dateFilter =
      params.period.dateFrom || params.period.dateTo
        ? {
            soldAt: {
              ...(params.period.dateFrom ? { gte: params.period.dateFrom } : {}),
              ...(params.period.dateTo
                ? { lt: this.addUtcDays(params.period.dateTo, 1) }
                : {}),
            },
          }
        : {};

    const rows = await this.prisma.orderPromotionAttribution.groupBy({
      by: ["attributionStatus", "ignoredFromCampaignMetrics"],
      where: {
        marketplaceAccountId: { in: params.marketplaceAccountIds },
        ...dateFilter,
      },
      _count: { _all: true },
    });

    let attributedItemsCount = 0;
    let ambiguousItemsCount = 0;
    let unattributedItemsCount = 0;
    let ignoredItemsCount = 0;

    for (const row of rows) {
      const count = row._count._all;
      if (
        (PROMOTION_ATTRIBUTION_COUNTED_STATUSES as readonly string[]).includes(
          row.attributionStatus,
        ) &&
        !row.ignoredFromCampaignMetrics
      ) {
        attributedItemsCount += count;
        continue;
      }

      if (row.attributionStatus === "AMBIGUOUS") {
        ambiguousItemsCount += count;
      } else {
        unattributedItemsCount += count;
      }

      if (row.ignoredFromCampaignMetrics) {
        ignoredItemsCount += count;
      }
    }

    const totalItemsCount =
      attributedItemsCount + ambiguousItemsCount + unattributedItemsCount;

    return {
      attributedItemsCount,
      ambiguousItemsCount,
      unattributedItemsCount,
      ignoredItemsCount,
      totalItemsCount,
      attributionRate: this.percentage(attributedItemsCount, totalItemsCount),
    };
  }

  private mapOfferCandidate(row: {
    id: string;
    promotionInternalId: string | null;
    promotionMlId: string;
    promotionType: string;
    mlItemId: string;
    variationId: string | null;
    offerId: string | null;
    status: string;
    originalPrice: number | null;
    dealPrice: number | null;
    discountPercent: number | null;
    startsAt: Date | null;
    finishesAt: Date | null;
  }): PromotionOfferCandidate {
    return row;
  }

  private toOfferHistoryCreateInput(
    input: UpsertPromotionOfferHistoryInput,
    now: Date,
  ): Prisma.PromotionOfferHistoryCreateManyInput {
    return {
      historyKey: input.historyKey,
      marketplaceAccountId: input.marketplaceAccountId,
      userId: input.userId,
      marketplace: input.marketplace,
      promotionInternalId: input.promotionInternalId ?? null,
      promotionMlId: input.promotionMlId,
      promotionType: input.promotionType,
      mlItemId: input.mlItemId,
      variationId: input.variationId ?? null,
      offerId: input.offerId ?? null,
      refId: input.refId ?? null,
      status: input.status,
      statusItem: input.statusItem ?? null,
      originalPrice: input.originalPrice ?? null,
      dealPrice: input.dealPrice ?? null,
      discountPercent: input.discountPercent ?? null,
      fixedPercentage: input.fixedPercentage ?? null,
      fixedAmount: input.fixedAmount ?? null,
      meliPercent: input.meliPercent ?? null,
      sellerPercent: input.sellerPercent ?? null,
      startsAt: input.startsAt ?? null,
      finishesAt: input.finishesAt ?? null,
      source: input.source,
      rawPayload: input.rawPayload ?? Prisma.JsonNull,
      firstSeenAt: now,
      lastSeenAt: now,
      fetchedAt: now,
    };
  }

  private toOfferHistoryUpdateInput(
    input: UpsertPromotionOfferHistoryInput,
    now: Date,
  ): Prisma.PromotionOfferHistoryUncheckedUpdateInput {
    return {
      promotionInternalId: input.promotionInternalId ?? null,
      promotionType: input.promotionType,
      variationId: input.variationId ?? null,
      offerId: input.offerId ?? null,
      refId: input.refId ?? null,
      status: input.status,
      statusItem: input.statusItem ?? null,
      originalPrice: input.originalPrice ?? null,
      dealPrice: input.dealPrice ?? null,
      discountPercent: input.discountPercent ?? null,
      fixedPercentage: input.fixedPercentage ?? null,
      fixedAmount: input.fixedAmount ?? null,
      meliPercent: input.meliPercent ?? null,
      sellerPercent: input.sellerPercent ?? null,
      startsAt: input.startsAt ?? null,
      finishesAt: input.finishesAt ?? null,
      source: input.source,
      rawPayload: input.rawPayload ?? Prisma.JsonNull,
      lastSeenAt: now,
      fetchedAt: now,
    };
  }

  private toOrderAttributionCreateInput(
    input: UpsertOrderPromotionAttributionInput,
    now: Date,
  ): Prisma.OrderPromotionAttributionUncheckedCreateInput {
    return {
      marketplaceAccountId: input.marketplaceAccountId,
      userId: input.userId,
      marketplace: input.marketplace,
      orderExternalId: input.orderExternalId,
      orderLineKey: input.orderLineKey,
      mlItemId: input.mlItemId,
      title: input.title ?? null,
      variationId: input.variationId ?? null,
      sellerSku: input.sellerSku ?? null,
      soldAt: input.soldAt,
      quantity: input.quantity,
      unitPrice: input.unitPrice,
      fullUnitPrice: input.fullUnitPrice ?? null,
      saleFee: input.saleFee ?? 0,
      shippingCostAllocated: input.shippingCostAllocated ?? 0,
      costAmount: input.costAmount ?? 0,
      taxAmount: input.taxAmount ?? 0,
      discountTotal: input.discountTotal ?? 0,
      discountSeller: input.discountSeller ?? 0,
      discountMeli: input.discountMeli ?? 0,
      promotionInternalId: input.promotionInternalId ?? null,
      promotionMlId: input.promotionMlId ?? null,
      promotionType: input.promotionType ?? null,
      offerId: input.offerId ?? null,
      fundingMode: input.fundingMode ?? null,
      attributionStatus: input.attributionStatus,
      attributionMethod: input.attributionMethod,
      candidateCount: input.candidateCount ?? 0,
      candidateOfferIds: input.candidateOfferIds ?? Prisma.JsonNull,
      ignoredFromCampaignMetrics: input.ignoredFromCampaignMetrics ?? true,
      reason: input.reason ?? null,
      rawOrderItemPayload: input.rawOrderItemPayload ?? Prisma.JsonNull,
      rawDiscountPayload: input.rawDiscountPayload ?? Prisma.JsonNull,
      attributedAt: now,
    };
  }

  private toOrderAttributionUpdateInput(
    input: UpsertOrderPromotionAttributionInput,
    now: Date,
  ): Prisma.OrderPromotionAttributionUncheckedUpdateInput {
    return {
      userId: input.userId,
      marketplace: input.marketplace,
      mlItemId: input.mlItemId,
      title: input.title ?? null,
      variationId: input.variationId ?? null,
      sellerSku: input.sellerSku ?? null,
      soldAt: input.soldAt,
      quantity: input.quantity,
      unitPrice: input.unitPrice,
      fullUnitPrice: input.fullUnitPrice ?? null,
      saleFee: input.saleFee ?? 0,
      shippingCostAllocated: input.shippingCostAllocated ?? 0,
      costAmount: input.costAmount ?? 0,
      taxAmount: input.taxAmount ?? 0,
      discountTotal: input.discountTotal ?? 0,
      discountSeller: input.discountSeller ?? 0,
      discountMeli: input.discountMeli ?? 0,
      promotionInternalId: input.promotionInternalId ?? null,
      promotionMlId: input.promotionMlId ?? null,
      promotionType: input.promotionType ?? null,
      offerId: input.offerId ?? null,
      fundingMode: input.fundingMode ?? null,
      attributionStatus: input.attributionStatus,
      attributionMethod: input.attributionMethod,
      candidateCount: input.candidateCount ?? 0,
      candidateOfferIds: input.candidateOfferIds ?? Prisma.JsonNull,
      ignoredFromCampaignMetrics: input.ignoredFromCampaignMetrics ?? true,
      reason: input.reason ?? null,
      rawOrderItemPayload: input.rawOrderItemPayload ?? Prisma.JsonNull,
      rawDiscountPayload: input.rawDiscountPayload ?? Prisma.JsonNull,
      attributedAt: now,
    };
  }

  private dedupeBy<T>(items: T[], keyFor: (item: T) => string): T[] {
    const map = new Map<string, T>();
    for (const item of items) {
      map.set(keyFor(item), item);
    }
    return Array.from(map.values());
  }

  private chunkArray<T>(items: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let index = 0; index < items.length; index += size) {
      chunks.push(items.slice(index, index + size));
    }
    return chunks;
  }

  private dateKey(date: Date): string {
    return date.toISOString().slice(0, 10);
  }

  private promotionScopeKey(
    marketplaceAccountId: string,
    promotionMlId: string,
  ): string {
    return `${marketplaceAccountId}:${promotionMlId}`;
  }

  private localDateKey(date: Date, timezone: string): string {
    return format(toZonedTime(date, timezone), "yyyy-MM-dd");
  }

  private async timezoneForMarketplaceAccount(
    marketplaceAccountId: string,
  ): Promise<string> {
    const account = await this.prisma.marketplaceAccount.findUnique({
      where: { id: marketplaceAccountId },
      select: { user: { select: { timezone: true } } },
    });
    return account?.user.timezone ?? "America/Sao_Paulo";
  }

  private addUtcDays(date: Date, days: number): Date {
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate() + days);
    return next;
  }

  private roundMoney(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private profitMargin(grossProfit: number, revenue: number): number {
    if (revenue <= 0) return 0;
    return Math.round((grossProfit / revenue) * 1000) / 10;
  }

  private discountEfficiency(
    grossProfit: number,
    discountSeller: number,
  ): number | null {
    if (discountSeller <= 0) return null;
    return Math.round((grossProfit / discountSeller) * 100) / 100;
  }

  private percentage(value: number, total: number): number {
    if (total <= 0) return 0;
    return Math.round((value / total) * 1000) / 10;
  }
}
