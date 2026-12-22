import { Injectable, Logger } from "@nestjs/common";
import { subDays } from "date-fns";
import { Marketplace } from "@prisma/client";
import {
  CacheService,
  IntegrationsService,
  MarketplaceRateLimitError,
  MarketplaceAccountRepository,
  OrderRepository,
  PromotionAttributionService,
  OrdersBatchResult,
  type NormalizedOrder,
  SnapshotService,
  ShippingCostMonitoringService,
} from "@orbmetrics/core";
import { ShippingCostEnrichmentService } from "./shipping-cost-enrichment.service";
import { ShippingCostMonitoringQueueService } from "./shipping-cost-monitoring-queue.service";
import { SaleNotificationQueueService } from "./sale-notification-queue.service";

type ShippingCostState = {
  shippingCost: number;
  shippingCostSyncedAt: Date | null;
};

export interface OrdersSyncFailure {
  externalId: string;
  statusCode?: number | null;
  error: string;
  retryable: boolean;
}

export interface OrdersSyncResult {
  processed: number;
  failures: OrdersSyncFailure[];
}

@Injectable()
export class OrdersSyncService {
  private readonly logger = new Logger(OrdersSyncService.name);

  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly orderRepository: OrderRepository,
    private readonly cacheService: CacheService,
    private readonly snapshotService: SnapshotService,
    private readonly shippingCostEnrichmentService: ShippingCostEnrichmentService,
    private readonly shippingCostMonitoringQueue: ShippingCostMonitoringQueueService,
    private readonly shippingCostMonitoringService: ShippingCostMonitoringService,
    private readonly promotionAttributionService: PromotionAttributionService,
    private readonly saleNotificationQueueService: SaleNotificationQueueService,
  ) {}

  async syncSingleOrder(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    orderId: string,
    options?: { source?: "webhook" | "manual" | "scheduler" },
  ): Promise<{ userId: string } | null> {
    const integration = this.integrationsService.resolve(marketplace);
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) return null;

    const token = await integration.getValidToken(marketplaceAccountId);
    const normalizedOrder = await integration.getSingleOrder(
      token,
      orderId,
      marketplaceAccountId,
      options,
    );
    const existingShippingCosts =
      await this.orderRepository.findShippingCostStateByExternalIds(
        [normalizedOrder.externalId],
        marketplace,
        marketplaceAccountId,
      );
    const preservedShippingCost = this.resolveShippingCost(
      normalizedOrder.externalId,
      normalizedOrder.shippingCost,
      existingShippingCosts,
    );

    await this.orderRepository.upsert({
      externalId: normalizedOrder.externalId,
      marketplace,
      marketplaceAccountId,
      userId: account.userId,
      buyerId: normalizedOrder.buyerId ?? null,
      buyerNickname: normalizedOrder.buyerNickname ?? null,
      status: normalizedOrder.status,
      totalAmount: normalizedOrder.totalAmount,
      taxesAmount: normalizedOrder.taxesAmount ?? 0,
      shippingCost: preservedShippingCost,
      shippingId: normalizedOrder.shippingId ?? null,
      destinationStateCode: normalizedOrder.destinationStateCode ?? null,
      currencyId: normalizedOrder.currencyId,
      orderItems: normalizedOrder.orderItems,
      financialDetails: normalizedOrder.financialDetails,
      financialSyncedAt: normalizedOrder.financialSyncedAt ?? null,
      marketplaceFeeAmount: normalizedOrder.marketplaceFeeAmount ?? 0,
      sellerDiscountAmount: normalizedOrder.sellerDiscountAmount ?? 0,
      marketplaceDiscountAmount: normalizedOrder.marketplaceDiscountAmount ?? 0,
      escrowAmount: normalizedOrder.escrowAmount ?? null,
      dateCreated: normalizedOrder.dateCreated,
      dateClosed: normalizedOrder.dateClosed ?? null,
      dateLastUpdated: normalizedOrder.dateLastUpdated,
    });
    await this.shippingCostEnrichmentService.enrichShippingCosts(
      marketplace,
      marketplaceAccountId,
      token,
      [normalizedOrder],
    );
    await this.saleNotificationQueueService.enqueueRecentConfirmedSales(
      account.userId,
      marketplaceAccountId,
      [normalizedOrder],
    );
    if (integration.capabilities.promotions) {
      await this.attributeOrdersSafe(marketplaceAccountId, [
        {
          externalId: normalizedOrder.externalId,
          orderItems: normalizedOrder.orderItems,
        },
      ]);
    }
    if (
      integration.capabilities.shippingCostMonitoring &&
      normalizedOrder.shippingId
    ) {
      await this.enqueueShipmentMonitoring(
        marketplaceAccountId,
        marketplace,
        "orders_reconcile",
        [normalizedOrder],
        false,
      );
    }

    this.logger.debug(
      `Order ${orderId} sincronizado para conta ${marketplaceAccountId}`,
    );

    return { userId: account.userId };
  }

  async syncRecentOrders(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    daysBack = 90,
    options?: {
      mode?: "recent" | "audit";
      dateFilter?: "date_closed" | "date_last_updated";
    },
  ): Promise<OrdersSyncResult> {
    const integration = this.integrationsService.resolve(marketplace);
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) return { processed: 0, failures: [] };

    const token = await integration.getValidToken(marketplaceAccountId);
    const dateFrom = subDays(new Date(), daysBack);

    const result = await this.syncOrdersWindow(
      marketplaceAccountId,
      marketplace,
      {
        dateFrom,
        dateTo: undefined,
        dateFilter: options?.dateFilter ?? "date_closed",
        buildSnapshots: true,
        updateLastSyncAt: true,
        invalidateDashboardCache: true,
        enrichShippingCosts: true,
        enrichRecentOnly: true,
        shipmentSource:
          options?.mode === "audit" ? "audit" : "orders_reconcile",
      },
      account.externalId,
      account.userId,
      token,
    );

    if (result.processed === 0) {
      this.logger.log(
        `syncRecentOrders: nenhum pedido válido encontrado para conta ${marketplaceAccountId}`,
      );
      return result;
    }

    const orders = result.persistedOrders;
    const existingStatusMap = result.existingStatusMap;

    const created = orders.filter(
      (o) => !existingStatusMap.has(o.externalId),
    ).length;
    const statusChanged = orders.filter(
      (o) =>
        existingStatusMap.has(o.externalId) &&
        existingStatusMap.get(o.externalId) !== o.status,
    ).length;
    const unchanged = orders.length - created - statusChanged;

    this.logger.log(
      `syncRecentOrders: ${orders.length} pedidos processados ` +
        `(${created} novos, ${statusChanged} mudaram status, ${unchanged} sem alteração) ` +
        `para conta ${marketplaceAccountId} ` +
        `(mode=${options?.mode ?? "legacy"}, filter=${options?.dateFilter ?? "date_closed"})`,
    );

    return {
      processed: result.processed,
      failures: result.failures,
    };
  }

  async syncHistoricalOrdersWindow(params: {
    marketplaceAccountId: string;
    marketplace: Marketplace;
    sellerId: string;
    userId: string;
    token: string;
    dateFrom: Date;
    dateTo: Date;
    dateFilter?: "date_closed" | "date_last_updated";
    attributeAllOrders?: boolean;
  }): Promise<OrdersSyncResult> {
    const result = await this.syncOrdersWindow(
      params.marketplaceAccountId,
      params.marketplace,
      {
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
        dateFilter: params.dateFilter ?? "date_closed",
        buildSnapshots: false,
        updateLastSyncAt: false,
        invalidateDashboardCache: false,
        enrichShippingCosts: false,
        enrichRecentOnly: false,
        shipmentSource: "seed",
        attributeAllOrders: params.attributeAllOrders ?? false,
      },
      params.sellerId,
      params.userId,
      params.token,
    );

    return {
      processed: result.processed,
      failures: result.failures,
    };
  }

  private async invalidateDashboardCache(userId: string): Promise<void> {
    await this.cacheService.delPattern(`dashboard:${userId}:*`);
    await this.cacheService.del(`dashboard:${userId}`);
  }

  private resolveShippingCost(
    externalId: string,
    incomingShippingCost: number | undefined,
    existingShippingCosts: Map<string, ShippingCostState>,
  ): number {
    const existing = existingShippingCosts.get(externalId);
    if (existing?.shippingCostSyncedAt) {
      return existing.shippingCost;
    }
    return incomingShippingCost ?? 0;
  }

  private async syncOrdersWindow(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    options: {
      dateFrom: Date;
      dateTo?: Date;
      dateFilter?: "date_closed" | "date_last_updated";
      buildSnapshots: boolean;
      updateLastSyncAt: boolean;
      invalidateDashboardCache: boolean;
      enrichShippingCosts: boolean;
      enrichRecentOnly: boolean;
      shipmentSource: "orders_reconcile" | "audit" | "seed";
      attributeAllOrders?: boolean;
    },
    externalSellerId: string,
    userId: string,
    token: string,
  ): Promise<
    OrdersSyncResult & {
      persistedOrders: Array<
        Awaited<
          ReturnType<OrdersSyncService["loadOrdersWindow"]>
        >["rows"][number]
      >;
      existingStatusMap: Map<string, string>;
    }
  > {
    const integration = this.integrationsService.resolve(marketplace);
    const fetched = await this.loadOrdersWindow(
      integration,
      token,
      externalSellerId,
      marketplaceAccountId,
      options.dateFrom,
      options.dateTo,
      options.dateFilter,
    );

    if (fetched.rows.length === 0) {
      if (options.updateLastSyncAt) {
        await this.accountRepository.update(marketplaceAccountId, {
          lastSyncAt: new Date(),
        });
      }
      if (options.buildSnapshots) {
        await this.snapshotService.buildSnapshotsForAccount(
          marketplaceAccountId,
        );
      }
      if (options.invalidateDashboardCache) {
        await this.invalidateDashboardCache(userId);
      }
      return {
        processed: 0,
        failures: fetched.failures,
        persistedOrders: [],
        existingStatusMap: new Map<string, string>(),
      };
    }

    const existingStatusMap =
      await this.orderRepository.findStatusByExternalIds(
        fetched.rows.map((o) => o.externalId),
        marketplace,
        marketplaceAccountId,
      );
    const existingShippingCosts =
      await this.orderRepository.findShippingCostStateByExternalIds(
        fetched.rows.map((o) => o.externalId),
        marketplace,
        marketplaceAccountId,
      );

    const persistedOrders: typeof fetched.rows = [];
    const failures: OrdersSyncFailure[] = [...fetched.failures];

    for (const order of fetched.rows) {
      try {
        await this.orderRepository.upsert({
          externalId: order.externalId,
          marketplace,
          marketplaceAccountId,
          userId,
          buyerId: order.buyerId ?? null,
          buyerNickname: order.buyerNickname ?? null,
          status: order.status,
          totalAmount: order.totalAmount,
          taxesAmount: order.taxesAmount ?? 0,
          shippingCost: this.resolveShippingCost(
            order.externalId,
            order.shippingCost,
            existingShippingCosts,
          ),
          shippingId: order.shippingId ?? null,
          destinationStateCode: order.destinationStateCode ?? null,
          currencyId: order.currencyId,
          orderItems: order.orderItems,
          financialDetails: order.financialDetails,
          financialSyncedAt: order.financialSyncedAt ?? null,
          marketplaceFeeAmount: order.marketplaceFeeAmount ?? 0,
          sellerDiscountAmount: order.sellerDiscountAmount ?? 0,
          marketplaceDiscountAmount: order.marketplaceDiscountAmount ?? 0,
          escrowAmount: order.escrowAmount ?? null,
          dateCreated: order.dateCreated,
          dateClosed: order.dateClosed ?? null,
          dateLastUpdated: order.dateLastUpdated,
        });
        persistedOrders.push(order);
      } catch (err) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        failures.push({
          externalId: order.externalId,
          statusCode: null,
          error: errorMessage,
          retryable: false,
        });
        this.logger.warn(
          `[syncOrdersWindow] Falha unitária ao persistir pedido ${order.externalId} da conta ${marketplaceAccountId}: ${errorMessage}`,
        );
      }
    }

    if (options.enrichShippingCosts && persistedOrders.length > 0) {
      const ordersForShipping = options.enrichRecentOnly
        ? persistedOrders.filter(
            (order) => order.dateCreated >= subDays(new Date(), 7),
          )
        : persistedOrders;
      await this.shippingCostEnrichmentService.enrichShippingCosts(
        marketplace,
        marketplaceAccountId,
        token,
        ordersForShipping,
      );
    }

    if (options.shipmentSource === "orders_reconcile") {
      await this.saleNotificationQueueService.enqueueRecentConfirmedSales(
        userId,
        marketplaceAccountId,
        persistedOrders,
      );
    }

    if (integration.capabilities.promotions) {
      await this.attributeOrdersSafe(
        marketplaceAccountId,
        persistedOrders.map((order) => ({
          externalId: order.externalId,
          orderItems: order.orderItems,
        })),
        options.attributeAllOrders ?? false,
      );
    }

    if (integration.capabilities.shippingCostMonitoring) {
      await this.enqueueShipmentMonitoring(
        marketplaceAccountId,
        marketplace,
        options.shipmentSource,
        persistedOrders,
        failures.length === 0,
      );
    }

    if (options.buildSnapshots) {
      await this.snapshotService.buildSnapshotsForAccount(marketplaceAccountId);
    }
    if (options.updateLastSyncAt) {
      await this.accountRepository.update(marketplaceAccountId, {
        lastSyncAt: new Date(),
      });
    }
    if (options.invalidateDashboardCache) {
      await this.invalidateDashboardCache(userId);
    }

    return {
      processed: persistedOrders.length,
      failures,
      persistedOrders,
      existingStatusMap,
    };
  }

  private loadOrdersWindow(
    integration: ReturnType<IntegrationsService["resolve"]>,
    token: string,
    sellerId: string,
    marketplaceAccountId: string,
    dateFrom: Date,
    dateTo?: Date,
    dateFilter?: "date_closed" | "date_last_updated",
  ): Promise<OrdersBatchResult> {
    return integration.getOrdersDetailed(token, {
      sellerId,
      dateFrom,
      dateTo,
      orderDateFilter: dateFilter,
      marketplaceAccountId,
    });
  }

  private async enqueueShipmentMonitoring(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    source: "orders_reconcile" | "audit" | "seed",
    orders: NormalizedOrder[],
    allowLocalItems: boolean,
  ): Promise<void> {
    const candidates = orders.flatMap((order) =>
      order.shippingId
        ? [
            {
              shipmentExternalId: order.shippingId,
              orderExternalId: order.externalId,
              status: order.status,
              orderItems: order.orderItems,
              dateCreated: order.dateCreated,
              dateClosed: order.dateClosed ?? null,
              dateLastUpdated: order.dateLastUpdated,
              providerRevision: order.dateLastUpdated.toISOString(),
            },
          ]
        : [],
    );
    if (candidates.length === 0) return;

    const plannedAt = new Date();
    const plan = await this.shippingCostMonitoringService.planShipmentReconciles(
      {
        marketplaceAccountId,
        source,
        candidates,
        now: plannedAt,
      },
    );
    await this.shippingCostMonitoringQueue.enqueueMany(
      plan.probes.map((probe) => ({
        marketplaceAccountId,
        marketplace,
        shipmentExternalId: probe.shipmentExternalId,
        source,
        providerRevision: probe.providerRevision,
        plannedAt: plannedAt.toISOString(),
        profileHint: probe.profileHint,
        profileSampleOrdinal: probe.sampleOrdinal,
        probeReason: probe.reason,
        allowLocalItems,
      })),
    );

    this.logger.log(
      `[shipping-cost-plan] account=${marketplaceAccountId} source=${source} ` +
        `candidates=${plan.stats.candidates} profiles=${plan.stats.profiles} ` +
        `selected=${plan.stats.selected} deferred=${plan.stats.deferredByPassLimit} ` +
        `skipped=${JSON.stringify(plan.stats.skipped)}`,
    );
  }

  private async attributeOrdersSafe(
    marketplaceAccountId: string,
    orders: Array<{ externalId: string; orderItems: unknown }>,
    force = false,
  ): Promise<void> {
    for (const order of orders) {
      if (!force && !this.orderLooksDiscounted(order.orderItems)) continue;
      try {
        await this.promotionAttributionService.attributeOrder(
          marketplaceAccountId,
          order.externalId,
        );
      } catch (err) {
        if (err instanceof MarketplaceRateLimitError) {
          throw err;
        }
        this.logger.warn(
          `[promotion-attribution] Falha ao atribuir order ${order.externalId} da conta ${marketplaceAccountId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }
  }

  private orderLooksDiscounted(orderItems: unknown): boolean {
    if (!Array.isArray(orderItems)) return false;
    return orderItems.some((item) => {
      if (!item || typeof item !== "object") return false;
      const value = (item as { discountAmount?: unknown }).discountAmount;
      if (typeof value === "number" && value > 0) return true;

      const unitPrice = this.numberFromPaths(item, [
        ["unitPrice"],
        ["unit_price"],
        ["raw", "unit_price"],
      ]);
      const fullUnitPrice = this.numberFromPaths(item, [
        ["fullUnitPrice"],
        ["full_unit_price"],
        ["grossPrice"],
        ["gross_price"],
        ["raw", "full_unit_price"],
        ["raw", "gross_price"],
      ]);

      return (
        typeof unitPrice === "number" &&
        typeof fullUnitPrice === "number" &&
        fullUnitPrice > unitPrice
      );
    });
  }

  private numberFromPaths(source: unknown, paths: string[][]): number | null {
    for (const path of paths) {
      const value = this.valueAtPath(source, path);
      if (typeof value === "number" && Number.isFinite(value)) return value;
    }
    return null;
  }

  private valueAtPath(source: unknown, path: string[]): unknown {
    let current = source;
    for (const key of path) {
      if (!current || typeof current !== "object") return null;
      current = (current as Record<string, unknown>)[key];
    }
    return current;
  }
}
