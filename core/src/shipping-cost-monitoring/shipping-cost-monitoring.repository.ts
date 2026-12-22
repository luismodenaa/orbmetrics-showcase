import { Injectable } from "@nestjs/common";
import {
  Prisma,
  ShippingCostChangeDirection,
  ShippingCostEvidenceRole,
  ShippingCostObservationEligibility,
  ShippingCostPayerClass,
  ShippingCostReviewStatus,
  ShippingCostSystemStatus,
  ShippingPackageSource,
} from "@prisma/client";
import { format, subDays } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { PrismaService } from "../prisma/prisma.service";
import type {
  IShippingCostMonitoringRepository,
  ShippingCostEventDetailRecord,
  ShippingCostEventListRecord,
  ShippingCostEventsPage,
} from "./interfaces/i-shipping-cost-monitoring.repository";
import {
  SHIPPING_COST_EVENT_DETAIL_INCLUDE,
  SHIPPING_COST_EVENT_LIST_INCLUDE,
} from "./interfaces/i-shipping-cost-monitoring.repository";
import type {
  ShippingCostDetectorContext,
  ShippingCostDetectorDecision,
  ShippingCostMonitoringAlert,
  ShippingCostMonitoringHistoryGroup,
  ShippingCostMonitoringListFilters,
  ShippingCostObservationSnapshot,
  ShippingCostObservationWrite,
  ShippingCostOrderContext,
  ShippingCostLocalOrderRow,
  ShippingCostPlanningContext,
  ShippingCostProcessingResult,
  ShippingPackageSnapshotView,
  ShippingPackageSnapshotWrite,
} from "./shipping-cost-monitoring.types";

const SHIPPING_COST_TRANSACTION_OPTIONS = {
  maxWait: 5_000,
  timeout: 20_000,
  isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
} as const;

const SHIPPING_COST_TRANSACTION_MAX_ATTEMPTS = 3;
const SHIPPING_COST_TRANSACTION_RETRY_BASE_MS = 20;

@Injectable()
export class ShippingCostMonitoringRepository implements IShippingCostMonitoringRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findOrderContexts(
    marketplaceAccountId: string,
    orderExternalIds: string[],
  ): Promise<Map<string, ShippingCostOrderContext>> {
    const ids = [...new Set(orderExternalIds.filter(Boolean))];
    if (ids.length === 0) return new Map();

    const rows = await this.prisma.order.findMany({
      where: {
        marketplaceAccountId,
        externalId: { in: ids },
      },
      select: {
        externalId: true,
        status: true,
        dateCreated: true,
        dateClosed: true,
      },
    });
    return new Map(rows.map((row) => [row.externalId, row]));
  }

  findLocalOrdersByShipmentId(
    marketplaceAccountId: string,
    shipmentExternalId: string,
  ): Promise<ShippingCostLocalOrderRow[]> {
    return this.prisma.order.findMany({
      where: {
        marketplaceAccountId,
        shippingId: shipmentExternalId,
      },
      select: {
        externalId: true,
        status: true,
        orderItems: true,
        dateCreated: true,
        dateClosed: true,
        dateLastUpdated: true,
      },
      orderBy: { externalId: "asc" },
    });
  }

  async findPlanningContext(
    marketplaceAccountId: string,
    externalItemIds: string[],
    shipmentExternalIds: string[],
  ): Promise<ShippingCostPlanningContext> {
    const itemIds = [...new Set(externalItemIds.filter(Boolean))];
    const shipmentIds = [
      ...new Set(shipmentExternalIds.filter(Boolean)),
    ];
    if (itemIds.length === 0) {
      return {
        states: [],
        observationSummaries: [],
        observedShipmentIds: new Set(),
        packages: [],
      };
    }

    const [states, observationGroups, observedShipments, packages] =
      await Promise.all([
        this.prisma.shippingCostMonitorState.findMany({
          where: {
            marketplaceAccountId,
            externalItemId: { in: itemIds },
            payerClass: ShippingCostPayerClass.SELLER,
          },
          select: {
            externalItemId: true,
            variationKey: true,
            quantity: true,
            baselineCents: true,
            candidateCount: true,
            activeChangeFingerprint: true,
            updatedAt: true,
          },
        }),
        this.prisma.shippingCostObservation.groupBy({
          by: ["externalItemId", "variationKey", "quantity"],
          where: {
            marketplaceAccountId,
            externalItemId: { in: itemIds },
            processedAt: { not: null },
          },
          _count: { _all: true },
          _max: { updatedAt: true },
        }),
        shipmentIds.length === 0
          ? Promise.resolve([])
          : this.prisma.shippingCostObservation.findMany({
              where: {
                marketplaceAccountId,
                shipmentExternalId: { in: shipmentIds },
                processedAt: { not: null },
              },
              select: { shipmentExternalId: true },
              distinct: ["shipmentExternalId"],
            }),
        this.prisma.listingPackageSnapshot.findMany({
          where: {
            marketplaceAccountId,
            externalItemId: { in: itemIds },
            source: ShippingPackageSource.LISTING_REGISTERED,
            validTo: null,
          },
          select: {
            externalItemId: true,
            variationKey: true,
            validFrom: true,
          },
        }),
      ]);

    return {
      states,
      observationSummaries: observationGroups.map((group) => ({
        externalItemId: group.externalItemId,
        variationKey: group.variationKey,
        quantity: group.quantity,
        sampleCount: group._count._all,
        lastObservedAt: group._max.updatedAt,
      })),
      observedShipmentIds: new Set(
        observedShipments.map((row) => row.shipmentExternalId),
      ),
      packages,
    };
  }

  async upsertPackageSnapshot(
    input: ShippingPackageSnapshotWrite,
  ): Promise<{ id: string }> {
    const lockKey = [
      "shipping-package",
      input.marketplaceAccountId,
      input.externalItemId,
      input.variationKey,
      input.source,
    ].join(":");

    return this.withTransactionRetry(async (tx) => {
      await this.lock(tx, lockKey);

      const preceding = await tx.listingPackageSnapshot.findFirst({
        where: {
          marketplaceAccountId: input.marketplaceAccountId,
          externalItemId: input.externalItemId,
          variationKey: input.variationKey,
          source: input.source,
          validFrom: { lte: input.observedAt },
        },
        orderBy: { validFrom: "desc" },
      });

      if (preceding?.contentHash === input.contentHash) {
        const lastObservedAt =
          preceding.lastObservedAt > input.observedAt
            ? preceding.lastObservedAt
            : input.observedAt;
        return tx.listingPackageSnapshot.update({
          where: { id: preceding.id },
          data: {
            lastObservedAt,
            captureReason: input.captureReason,
            shipmentExternalId:
              input.shipmentExternalId ?? preceding.shipmentExternalId,
          },
          select: { id: true },
        });
      }

      const following = await tx.listingPackageSnapshot.findFirst({
        where: {
          marketplaceAccountId: input.marketplaceAccountId,
          externalItemId: input.externalItemId,
          variationKey: input.variationKey,
          source: input.source,
          validFrom: { gt: input.observedAt },
        },
        orderBy: { validFrom: "asc" },
        select: { validFrom: true },
      });

      if (
        preceding &&
        (!preceding.validTo || preceding.validTo > input.observedAt)
      ) {
        await tx.listingPackageSnapshot.update({
          where: { id: preceding.id },
          data: { validTo: input.observedAt },
        });
      }

      const { heightMm, widthMm, lengthMm, weightGrams } = input.dimensions;
      const volumeCubicMm =
        heightMm !== null && widthMm !== null && lengthMm !== null
          ? BigInt(heightMm) * BigInt(widthMm) * BigInt(lengthMm)
          : null;

      return tx.listingPackageSnapshot.create({
        data: {
          marketplaceAccountId: input.marketplaceAccountId,
          userId: input.userId,
          marketplace: input.marketplace,
          externalItemId: input.externalItemId,
          variationKey: input.variationKey,
          source: input.source,
          heightMm,
          widthMm,
          lengthMm,
          weightGrams,
          volumeCubicMm,
          contentHash: input.contentHash,
          validFrom: input.observedAt,
          validTo: following?.validFrom ?? null,
          lastObservedAt: input.observedAt,
          captureReason: input.captureReason,
          shipmentExternalId: input.shipmentExternalId,
        },
        select: { id: true },
      });
    });
  }

  async upsertObservation(
    input: ShippingCostObservationWrite,
  ): Promise<{ id: string; shouldProcess: boolean }> {
    return this.withTransactionRetry(async (tx) => {
      await this.lock(
        tx,
        [
          "shipping-observation",
          input.marketplaceAccountId,
          input.shipmentExternalId,
          input.orderExternalId,
          input.externalItemId,
          input.variationKey,
        ].join(":"),
      );
      const where = {
        marketplaceAccountId_shipmentExternalId_orderExternalId_externalItemId_variationKey:
          {
            marketplaceAccountId: input.marketplaceAccountId,
            shipmentExternalId: input.shipmentExternalId,
            orderExternalId: input.orderExternalId,
            externalItemId: input.externalItemId,
            variationKey: input.variationKey,
          },
      } as const;
      const existing = await tx.shippingCostObservation.findUnique({
        where,
        select: { id: true, contentHash: true, processedAt: true },
      });

      if (existing?.contentHash === input.contentHash) {
        return {
          id: existing.id,
          shouldProcess: existing.processedAt === null,
        };
      }

      const data = {
        userId: input.userId,
        marketplace: input.marketplace,
        monitorKey: input.monitorKey,
        quantity: input.quantity,
        shipmentStatus: input.shipmentStatus,
        shipmentSubstatus: input.shipmentSubstatus,
        logisticMode: input.logisticMode,
        logisticType: input.logisticType,
        logisticDirection: input.logisticDirection,
        payerClass: input.payerClass,
        sellerCostCents: input.sellerCostCents,
        receiverCostCents: input.receiverCostCents,
        grossCostCents: input.grossCostCents,
        sellerDiscountSignature: input.sellerDiscountSignature,
        contentHash: input.contentHash,
        eligibility: input.eligibility,
        ineligibilityReason: input.ineligibilityReason,
        source: input.source,
        providerCreatedAt: input.providerCreatedAt,
        providerLastUpdatedAt: input.providerLastUpdatedAt,
        saleAt: input.saleAt,
        packageSnapshotId: input.packageSnapshotId,
        processedAt: null,
      };

      if (existing) {
        const row = await tx.shippingCostObservation.update({
          where: { id: existing.id },
          data,
          select: { id: true },
        });
        return { id: row.id, shouldProcess: true };
      }

      const row = await tx.shippingCostObservation.create({
        data: {
          marketplaceAccountId: input.marketplaceAccountId,
          shipmentExternalId: input.shipmentExternalId,
          orderExternalId: input.orderExternalId,
          externalItemId: input.externalItemId,
          variationKey: input.variationKey,
          ...data,
        },
        select: { id: true },
      });
      return { id: row.id, shouldProcess: true };
    });
  }

  async processObservationAtomically(
    observationId: string,
    evaluator: (
      context: ShippingCostDetectorContext,
    ) => ShippingCostDetectorDecision,
  ): Promise<ShippingCostProcessingResult> {
    return this.withTransactionRetry(async (tx) => {
      const initial = await tx.shippingCostObservation.findUnique({
        where: { id: observationId },
        select: { monitorKey: true },
      });
      if (!initial) {
        return { outcome: "duplicate", eventChanged: false, eventId: null };
      }

      await this.lock(tx, initial.monitorKey);
      const observation = await tx.shippingCostObservation.findUnique({
        where: { id: observationId },
      });
      if (!observation || observation.processedAt) {
        return { outcome: "duplicate", eventChanged: false, eventId: null };
      }

      if (
        observation.eligibility !==
          ShippingCostObservationEligibility.ELIGIBLE ||
        observation.sellerCostCents === null
      ) {
        await tx.shippingCostObservation.update({
          where: { id: observation.id },
          data: { processedAt: new Date() },
        });
        return { outcome: "stale", eventChanged: false, eventId: null };
      }

      const state = await tx.shippingCostMonitorState.findUnique({
        where: { monitorKey: observation.monitorKey },
      });
      const recent = await tx.shippingCostObservation.findMany({
        where: {
          monitorKey: observation.monitorKey,
          id: { not: observation.id },
          eligibility: ShippingCostObservationEligibility.ELIGIBLE,
          sellerCostCents: { not: null },
          processedAt: { not: null },
          ...(observation.source === "SEED" ||
          !state ||
          state.baselineCents === null
            ? {}
            : { saleAt: { lte: observation.saleAt } }),
        },
        select: {
          id: true,
          shipmentExternalId: true,
          sellerCostCents: true,
          sellerDiscountSignature: true,
          saleAt: true,
          packageSnapshotId: true,
        },
        orderBy: [{ saleAt: "desc" }, { createdAt: "desc" }],
        take: 10,
      });

      const item = await tx.item.findUnique({
        where: {
          marketplaceAccountId_externalId: {
            marketplaceAccountId: observation.marketplaceAccountId,
            externalId: observation.externalItemId,
          },
        },
        select: {
          title: true,
          sku: true,
          thumbnail: true,
          permalink: true,
          variations: {
            where: {
              externalVariationId:
                observation.variationKey === "__NO_VARIATION__"
                  ? "__never__"
                  : observation.variationKey,
            },
            select: { sku: true },
            take: 1,
          },
        },
      });

      const currentPackage = observation.packageSnapshotId
        ? await tx.listingPackageSnapshot.findUnique({
            where: { id: observation.packageSnapshotId },
          })
        : null;
      const previousPackage = recent[0]?.packageSnapshotId
        ? await tx.listingPackageSnapshot.findUnique({
            where: { id: recent[0].packageSnapshotId },
          })
        : null;

      const owner = await tx.user.findUnique({
        where: { id: observation.userId },
        select: { timezone: true },
      });
      const timezone = owner?.timezone ?? "America/Sao_Paulo";
      const todayKey = new Date(
        `${format(toZonedTime(new Date(), timezone), "yyyy-MM-dd")}T00:00:00.000Z`,
      );
      const performanceWindowFrom = subDays(todayKey, 30);
      const performanceRows =
        observation.quantity === 1
          ? await tx.itemPerformanceSnapshot.findMany({
              where: {
                marketplaceAccountId: observation.marketplaceAccountId,
                externalId: observation.externalItemId,
                // A estimativa representa 30 dias civis fechados. Limitar por
                // data evita que 30 linhas esparsas de um anúncio lento
                // acumulem vendas de vários meses.
                date: { gte: performanceWindowFrom, lt: todayKey },
              },
              select: { date: true, soldQty: true },
              orderBy: { date: "desc" },
            })
          : [];
      const estimatedMonthlyUnits =
        performanceRows.length > 0
          ? performanceRows.reduce((sum, row) => sum + row.soldQty, 0)
          : null;

      const context: ShippingCostDetectorContext = {
        observation: this.toObservationSnapshot(observation),
        state,
        recentEligibleCosts: recent.flatMap((entry) =>
          entry.sellerCostCents === null
            ? []
            : [
                {
                  observationId: entry.id,
                  shipmentExternalId: entry.shipmentExternalId,
                  sellerCostCents: entry.sellerCostCents,
                  sellerDiscountSignature: entry.sellerDiscountSignature,
                  saleAt: entry.saleAt,
                },
              ],
        ),
        item: {
          title: item?.title ?? observation.externalItemId,
          sku: item?.variations[0]?.sku ?? item?.sku ?? null,
          thumbnail: item?.thumbnail ?? null,
          permalink: item?.permalink ?? null,
        },
        estimatedMonthlyUnits,
        estimateWindowFrom:
          performanceRows.length > 0
            ? performanceRows[performanceRows.length - 1].date
            : null,
        estimateWindowTo: performanceRows[0]?.date ?? null,
        previousPackage: this.toPackageView(previousPackage),
        currentPackage: this.toPackageView(currentPackage),
      };
      const decision = evaluator(context);

      let eventId: string | null = null;
      let eventChanged = false;
      if (decision.state) {
        const savedState = await tx.shippingCostMonitorState.upsert({
          where: { monitorKey: observation.monitorKey },
          create: {
            marketplaceAccountId: observation.marketplaceAccountId,
            userId: observation.userId,
            marketplace: observation.marketplace,
            monitorKey: observation.monitorKey,
            externalItemId: observation.externalItemId,
            variationKey: observation.variationKey,
            logisticMode: observation.logisticMode ?? "unknown",
            logisticType: observation.logisticType ?? "unknown",
            quantity: observation.quantity,
            payerClass: observation.payerClass,
            ...decision.state,
          },
          update: decision.state,
        });

        if (decision.dismissFingerprint) {
          const dismissed = await tx.shippingCostChangeEvent.updateMany({
            where: {
              transitionFingerprint: decision.dismissFingerprint,
              systemStatus: ShippingCostSystemStatus.SUSPECTED,
            },
            data: { systemStatus: ShippingCostSystemStatus.DISMISSED },
          });
          eventChanged ||= dismissed.count > 0;
        }

        if (decision.createEvent) {
          const estimatedMonthlyImpactCents =
            estimatedMonthlyUnits === null
              ? null
              : decision.createEvent.differenceCents * estimatedMonthlyUnits;
          const event = await tx.shippingCostChangeEvent.upsert({
            where: {
              transitionFingerprint: decision.createEvent.fingerprint,
            },
            create: {
              monitorStateId: savedState.id,
              marketplaceAccountId: observation.marketplaceAccountId,
              userId: observation.userId,
              marketplace: observation.marketplace,
              externalItemId: observation.externalItemId,
              variationKey: observation.variationKey,
              itemTitle: context.item.title,
              itemSku: context.item.sku,
              itemThumbnail: context.item.thumbnail,
              itemPermalink: context.item.permalink,
              logisticMode: observation.logisticMode ?? "unknown",
              logisticType: observation.logisticType ?? "unknown",
              quantity: observation.quantity,
              direction: decision.createEvent.direction,
              systemStatus: ShippingCostSystemStatus.SUSPECTED,
              reviewStatus: ShippingCostReviewStatus.PENDING,
              previousCostCents: decision.createEvent.previousCostCents,
              currentCostCents: decision.createEvent.currentCostCents,
              differenceCents: decision.createEvent.differenceCents,
              causeHint: decision.createEvent.causeHint,
              // Momento em que a Orb detectou a transição. A data da venda
              // permanece na observação/evidência e não é confundida com o
              // instante transacional de detecção.
              detectedAt: new Date(),
              estimatedMonthlyUnits,
              estimatedMonthlyImpactCents,
              estimateWindowFrom: context.estimateWindowFrom,
              estimateWindowTo: context.estimateWindowTo,
              previousPackageSnapshotId: previousPackage?.id ?? null,
              currentPackageSnapshotId: currentPackage?.id ?? null,
              transitionFingerprint: decision.createEvent.fingerprint,
              ruleVersion: decision.state.ruleVersion,
            },
            update: {
              systemStatus: ShippingCostSystemStatus.SUSPECTED,
              currentCostCents: decision.createEvent.currentCostCents,
              differenceCents: decision.createEvent.differenceCents,
              causeHint: decision.createEvent.causeHint,
              estimatedMonthlyUnits,
              estimatedMonthlyImpactCents,
              estimateWindowFrom: context.estimateWindowFrom,
              estimateWindowTo: context.estimateWindowTo,
              previousPackageSnapshotId: previousPackage?.id ?? null,
              currentPackageSnapshotId: currentPackage?.id ?? null,
            },
          });
          eventId = event.id;
          eventChanged = true;
          await this.upsertEvidence(
            tx,
            event.id,
            observation.id,
            ShippingCostEvidenceRole.TRIGGER,
          );
        }

        if (decision.confirmFingerprint) {
          const event = await tx.shippingCostChangeEvent.findUnique({
            where: {
              transitionFingerprint: decision.confirmFingerprint,
            },
          });
          if (!event) {
            throw new Error(
              `Evento suspeito ${decision.confirmFingerprint} não encontrado para confirmação`,
            );
          }
          const confirmed = await tx.shippingCostChangeEvent.update({
            where: { id: event.id },
            data: {
              systemStatus: ShippingCostSystemStatus.CONFIRMED,
              confirmedAt: observation.saleAt,
              currentPackageSnapshotId:
                currentPackage?.id ?? event.currentPackageSnapshotId,
            },
          });
          eventId = confirmed.id;
          eventChanged = true;
          await this.upsertEvidence(
            tx,
            confirmed.id,
            observation.id,
            ShippingCostEvidenceRole.CONFIRMATION,
          );
        }
      }

      await tx.shippingCostObservation.update({
        where: { id: observation.id },
        data: { processedAt: new Date() },
      });

      return {
        outcome: decision.outcome,
        eventChanged,
        eventId,
      };
    });
  }

  async isShipmentPendingOrderAvailable(
    marketplaceAccountId: string,
    orderExternalId: string,
  ): Promise<boolean> {
    const count = await this.prisma.order.count({
      where: { marketplaceAccountId, externalId: orderExternalId },
    });
    return count > 0;
  }

  async listEvents(
    userId: string,
    filters: ShippingCostMonitoringListFilters,
  ): Promise<ShippingCostEventsPage> {
    if (filters.accountIds.length === 0) {
      return {
        items: [],
        page: filters.page,
        pageSize: filters.pageSize,
        total: 0,
      };
    }

    const scopeWhere: Prisma.ShippingCostChangeEventWhereInput = {
      userId,
      marketplaceAccountId: { in: filters.accountIds },
      detectedAt: { gte: filters.dateFrom, lte: filters.dateTo },
    };
    const where: Prisma.ShippingCostChangeEventWhereInput = {
      ...scopeWhere,
      ...(filters.systemStatus ? { systemStatus: filters.systemStatus } : {}),
      ...(filters.direction ? { direction: filters.direction } : {}),
      ...(filters.reviewStatus ? { reviewStatus: filters.reviewStatus } : {}),
      ...(filters.search?.trim()
        ? {
            OR: [
              {
                itemTitle: {
                  contains: filters.search.trim(),
                  mode: "insensitive",
                },
              },
              {
                itemSku: {
                  contains: filters.search.trim(),
                  mode: "insensitive",
                },
              },
              {
                externalItemId: {
                  contains: filters.search.trim(),
                  mode: "insensitive",
                },
              },
              {
                evidence: {
                  some: {
                    observation: {
                      OR: [
                        {
                          orderExternalId: {
                            contains: filters.search.trim(),
                            mode: "insensitive",
                          },
                        },
                        {
                          shipmentExternalId: {
                            contains: filters.search.trim(),
                            mode: "insensitive",
                          },
                        },
                      ],
                    },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.shippingCostChangeEvent.findMany({
        where,
        include: SHIPPING_COST_EVENT_LIST_INCLUDE,
        orderBy: [{ detectedAt: "desc" }, { id: "desc" }],
        skip: (filters.page - 1) * filters.pageSize,
        take: filters.pageSize,
      }),
      this.prisma.shippingCostChangeEvent.count({ where }),
    ]);

    return {
      items,
      page: filters.page,
      pageSize: filters.pageSize,
      total,
    };
  }

  async getMonitoringSummary(
    userId: string,
    filters: Pick<
      ShippingCostMonitoringListFilters,
      "accountIds" | "dateFrom" | "dateTo"
    >,
  ) {
    if (filters.accountIds.length === 0) {
      return {
        monitoredCount: 0,
        confirmedIncreases: 0,
        confirmedDecreases: 0,
        suspectedCount: 0,
        estimatedMonthlyImpactCents: 0,
      };
    }

    const [monitored, changes] = await Promise.all([
      this.prisma.shippingCostMonitorState.groupBy({
        by: ["marketplaceAccountId", "externalItemId"],
        where: {
          userId,
          marketplaceAccountId: { in: filters.accountIds },
          baselineCents: { not: null },
        },
      }),
      this.prisma.shippingCostChangeEvent.groupBy({
        by: ["systemStatus", "direction"],
        where: {
          userId,
          marketplaceAccountId: { in: filters.accountIds },
          detectedAt: { gte: filters.dateFrom, lte: filters.dateTo },
        },
        _count: { _all: true },
        _sum: { estimatedMonthlyImpactCents: true },
      }),
    ]);

    const count = (
      systemStatus: ShippingCostSystemStatus,
      direction?: ShippingCostChangeDirection,
    ) =>
      changes.reduce(
        (total, row) =>
          row.systemStatus === systemStatus &&
          (!direction || row.direction === direction)
            ? total + row._count._all
            : total,
        0,
      );

    return {
      monitoredCount: monitored.length,
      confirmedIncreases: count(
        ShippingCostSystemStatus.CONFIRMED,
        ShippingCostChangeDirection.INCREASE,
      ),
      confirmedDecreases: count(
        ShippingCostSystemStatus.CONFIRMED,
        ShippingCostChangeDirection.DECREASE,
      ),
      suspectedCount: count(ShippingCostSystemStatus.SUSPECTED),
      estimatedMonthlyImpactCents: changes.reduce(
        (total, row) =>
          row.systemStatus === ShippingCostSystemStatus.CONFIRMED &&
          row.direction === ShippingCostChangeDirection.INCREASE
            ? total + (row._sum.estimatedMonthlyImpactCents ?? 0)
            : total,
        0,
      ),
    };
  }

  async getMonitoringHistory(
    userId: string,
    filters: Pick<
      ShippingCostMonitoringListFilters,
      "accountIds" | "dateFrom" | "dateTo"
    >,
  ): Promise<ShippingCostMonitoringHistoryGroup[]> {
    if (filters.accountIds.length === 0) return [];

    // Os eventos são a projeção persistida das alterações. A série não usa
    // pedidos, anúncios crus nem o recorte paginado da listagem.
    const groups = await this.prisma.shippingCostChangeEvent.groupBy({
      by: ["detectedAt", "systemStatus", "direction"],
      where: {
        userId,
        marketplaceAccountId: { in: filters.accountIds },
        detectedAt: { gte: filters.dateFrom, lte: filters.dateTo },
        systemStatus: { in: ["CONFIRMED", "SUSPECTED"] },
      },
      _count: { _all: true },
    });

    return groups.map((group) => ({
      detectedAt: group.detectedAt,
      systemStatus: group.systemStatus,
      direction: group.direction,
      count: group._count._all,
    }));
  }

  findEventDetail(
    userId: string,
    eventId: string,
  ): Promise<ShippingCostEventDetailRecord | null> {
    return this.prisma.shippingCostChangeEvent.findFirst({
      where: { id: eventId, userId },
      include: SHIPPING_COST_EVENT_DETAIL_INCLUDE,
    });
  }

  async updateReviewStatus(
    userId: string,
    eventId: string,
    reviewerUserId: string,
    reviewStatus: ShippingCostReviewStatus,
  ): Promise<ShippingCostEventListRecord | null> {
    const existing = await this.prisma.shippingCostChangeEvent.findFirst({
      where: { id: eventId, userId },
      select: { id: true },
    });
    if (!existing) return null;

    return this.prisma.shippingCostChangeEvent.update({
      where: { id: existing.id },
      data: {
        reviewStatus,
        reviewedAt:
          reviewStatus === ShippingCostReviewStatus.PENDING ? null : new Date(),
        reviewedByUserId:
          reviewStatus === ShippingCostReviewStatus.PENDING
            ? null
            : reviewerUserId,
      },
      include: SHIPPING_COST_EVENT_LIST_INCLUDE,
    });
  }

  async getAlertSummary(
    userId: string,
    filters: Pick<
      ShippingCostMonitoringListFilters,
      "accountIds" | "dateFrom" | "dateTo"
    >,
  ): Promise<ShippingCostMonitoringAlert> {
    if (filters.accountIds.length === 0) {
      return { count: 0, estimatedMonthlyImpactCents: 0 };
    }

    const where: Prisma.ShippingCostChangeEventWhereInput = {
      userId,
      marketplaceAccountId: { in: filters.accountIds },
      detectedAt: { gte: filters.dateFrom, lte: filters.dateTo },
      systemStatus: ShippingCostSystemStatus.CONFIRMED,
      reviewStatus: ShippingCostReviewStatus.PENDING,
      direction: ShippingCostChangeDirection.INCREASE,
    };
    const [groups, aggregate] = await Promise.all([
      this.prisma.shippingCostChangeEvent.groupBy({
        by: ["marketplaceAccountId", "externalItemId"],
        where,
      }),
      this.prisma.shippingCostChangeEvent.aggregate({
        where,
        _sum: { estimatedMonthlyImpactCents: true },
      }),
    ]);

    return {
      count: groups.length,
      estimatedMonthlyImpactCents:
        aggregate._sum.estimatedMonthlyImpactCents ?? 0,
    };
  }

  private toObservationSnapshot(observation: {
    id: string;
    marketplaceAccountId: string;
    userId: string;
    marketplace: ShippingCostObservationSnapshot["marketplace"];
    monitorKey: string;
    shipmentExternalId: string;
    orderExternalId: string;
    externalItemId: string;
    variationKey: string;
    quantity: number;
    logisticMode: string | null;
    logisticType: string | null;
    payerClass: ShippingCostObservationSnapshot["payerClass"];
    sellerCostCents: number | null;
    sellerDiscountSignature: string | null;
    source: ShippingCostObservationSnapshot["source"];
    saleAt: Date;
    packageSnapshotId: string | null;
    processedAt: Date | null;
  }): ShippingCostObservationSnapshot {
    return observation;
  }

  private toPackageView(
    snapshot: {
      id: string;
      source: ShippingPackageSnapshotView["source"];
      heightMm: number | null;
      widthMm: number | null;
      lengthMm: number | null;
      weightGrams: number | null;
      validFrom: Date;
      lastObservedAt: Date;
    } | null,
  ): ShippingPackageSnapshotView | null {
    if (!snapshot) return null;
    return snapshot;
  }

  private async upsertEvidence(
    tx: Prisma.TransactionClient,
    eventId: string,
    observationId: string,
    role: ShippingCostEvidenceRole,
  ): Promise<void> {
    await tx.shippingCostChangeEvidence.upsert({
      where: {
        eventId_observationId: { eventId, observationId },
      },
      create: { eventId, observationId, role },
      update: { role },
    });
  }

  private async lock(tx: Prisma.TransactionClient, key: string): Promise<void> {
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text AS lock`,
    );
  }

  private async withTransactionRetry<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    for (
      let attempt = 1;
      attempt <= SHIPPING_COST_TRANSACTION_MAX_ATTEMPTS;
      attempt += 1
    ) {
      try {
        return await this.prisma.$transaction(
          operation,
          SHIPPING_COST_TRANSACTION_OPTIONS,
        );
      } catch (error) {
        if (
          !this.isTransactionWriteConflict(error) ||
          attempt === SHIPPING_COST_TRANSACTION_MAX_ATTEMPTS
        ) {
          throw error;
        }

        const jitterMs = Math.floor(
          Math.random() * SHIPPING_COST_TRANSACTION_RETRY_BASE_MS,
        );
        const delayMs =
          SHIPPING_COST_TRANSACTION_RETRY_BASE_MS * attempt + jitterMs;
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      }
    }

    throw new Error("Unreachable shipping transaction retry state");
  }

  private isTransactionWriteConflict(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2034"
    );
  }
}
