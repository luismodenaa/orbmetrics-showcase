import { Injectable } from "@nestjs/common";
import { Marketplace, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { ItemRepository } from "../items/item.repository";
import { OrderQuotaRepository } from "../order-quota/order-quota.repository";
import {
  IOrderRepository,
  CreateOrderData,
  OrderQueryFilters,
  ShippingCostState,
  ShippingCostAllocationOrder,
  ShippingCostAllocationUpdate,
  ShippingDestinationUpdate,
  ShippingCostBackfillCandidate,
  ShippingGroupLookupInput,
  ShippingGroupSummary,
} from "./interfaces/i-order.repository";
import type { Order } from "@prisma/client";
import type { FilterOrdersDto } from "./dto/filter-orders.dto";
import { fromZonedTime } from "date-fns-tz";
import {
  ORDER_REVENUE_STATUSES,
  ORDER_REFUNDED_STATUSES,
  resolveOrderStatusValues,
} from "./order-status-groups";
import { forEachWithConcurrencyLimit } from "../shared/utils/bounded-concurrency";

const ORDER_UPSERT_CONCURRENCY = 2;
const ORDER_WRITE_TRANSACTION_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const;

@Injectable()
export class OrderRepository implements IOrderRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly itemRepository: ItemRepository,
    private readonly orderQuotaRepository: OrderQuotaRepository,
  ) {}

  /**
   * Escrita canônica de pedidos. O pedido e o livro-razão da cota mensal são gravados na MESMA transação, sob o lock
   * por owner tomado ANTES do upsert: duas gravações concorrentes do mesmo pedido são serializadas e o ledger sempre
   * reflete o estado final persistido (nunca um estado anterior que terminou depois). Falha do ledger desfaz também o
   * pedido (o job repete, idempotente); a coleta nunca é descartada por causa da cota, só adiada para a repetição.
   */
  async upsert(data: CreateOrderData): Promise<Order> {
    const { externalId, marketplace, marketplaceAccountId, ...rest } = data;
    const shopeeShippingSyncedAt =
      marketplace === Marketplace.SHOPEE && rest.financialSyncedAt
        ? rest.financialSyncedAt
        : undefined;
    const upsertArgs: Prisma.OrderUpsertArgs = {
      where: { marketplaceAccountId_externalId: { marketplaceAccountId, externalId } },
      create: {
        marketplaceAccountId,
        externalId,
        marketplace,
        ...rest,
        buyerId: rest.buyerId != null ? String(rest.buyerId) : null,
        taxesAmount: rest.taxesAmount ?? 0,
        shippingCost: rest.shippingCost ?? 0,
        shippingId: rest.shippingId ?? null,
        destinationStateCode: rest.destinationStateCode ?? null,
        orderItems: rest.orderItems as object,
        financialDetails: rest.financialDetails as object | undefined,
        financialSyncedAt: rest.financialSyncedAt ?? null,
        shippingCostSyncedAt: shopeeShippingSyncedAt ?? null,
        marketplaceFeeAmount: rest.marketplaceFeeAmount ?? 0,
        sellerDiscountAmount: rest.sellerDiscountAmount ?? 0,
        marketplaceDiscountAmount: rest.marketplaceDiscountAmount ?? 0,
        escrowAmount: rest.escrowAmount ?? null,
        dateClosed: rest.dateClosed ?? null,
      },
      update: {
        status: rest.status,
        totalAmount: rest.totalAmount,
        taxesAmount: rest.taxesAmount ?? 0,
        shippingCost: rest.shippingCost ?? 0,
        shippingId: rest.shippingId ?? null,
        ...(rest.destinationStateCode
          ? { destinationStateCode: rest.destinationStateCode }
          : {}),
        orderItems: rest.orderItems as object,
        ...(rest.financialSyncedAt
          ? {
              financialDetails: rest.financialDetails as object,
              financialSyncedAt: rest.financialSyncedAt,
              marketplaceFeeAmount: rest.marketplaceFeeAmount ?? 0,
              sellerDiscountAmount: rest.sellerDiscountAmount ?? 0,
              marketplaceDiscountAmount: rest.marketplaceDiscountAmount ?? 0,
              escrowAmount: rest.escrowAmount ?? null,
              ...(shopeeShippingSyncedAt
                ? { shippingCostSyncedAt: shopeeShippingSyncedAt }
                : {}),
            }
          : {}),
        dateClosed: rest.dateClosed ?? null,
        dateLastUpdated: rest.dateLastUpdated,
        syncedAt: new Date(),
      },
    };
    return this.prisma.$transaction(async (tx) => {
      // O lock vem antes do upsert para que a ordem de gravação do pedido e do ledger seja a mesma ordem do lock.
      await this.orderQuotaRepository.lockOwner(tx, data.userId);
      const order = await tx.order.upsert(upsertArgs);
      await this.orderQuotaRepository.recordOrderInTransaction(tx, {
        ownerId: order.userId,
        marketplaceAccountId,
        externalId,
        status: order.status,
        dateCreated: order.dateCreated,
      });
      return order;
    }, ORDER_WRITE_TRANSACTION_OPTIONS);
  }

  async updateDestinationStates(
    marketplaceAccountId: string,
    updates: ShippingDestinationUpdate[],
  ): Promise<void> {
    const uniqueUpdates = new Map(
      updates
        .filter(
          (update) =>
            update.shippingId.trim().length > 0 &&
            update.destinationStateCode.trim().length === 2,
        )
        .map((update) => [update.shippingId, update.destinationStateCode]),
    );
    if (uniqueUpdates.size === 0) return;

    await this.prisma.$transaction(
      Array.from(uniqueUpdates, ([shippingId, destinationStateCode]) =>
        this.prisma.order.updateMany({
          where: { marketplaceAccountId, shippingId },
          data: { destinationStateCode },
        }),
      ),
    );
  }

  findByUserId(
    userId: string,
    filters?: OrderQueryFilters,
    limit = 50,
    offset = 0,
  ): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: {
        userId,
        ...(filters?.marketplace ? { marketplace: filters.marketplace } : {}),
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.dateFrom || filters?.dateTo
          ? {
              dateCreated: {
                ...(filters.dateFrom ? { gte: filters.dateFrom } : {}),
                ...(filters.dateTo ? { lte: filters.dateTo } : {}),
              },
            }
          : {}),
      },
      orderBy: { dateCreated: "desc" },
      take: limit,
      skip: offset,
    });
  }

  countByUserId(userId: string, marketplace?: Marketplace): Promise<number> {
    return this.prisma.order.count({
      where: { userId, ...(marketplace ? { marketplace } : {}) },
    });
  }

  findByMarketplaceAccountId(marketplaceAccountId: string): Promise<Order[]> {
    return this.prisma.order.findMany({
      where: { marketplaceAccountId },
      orderBy: { dateCreated: "desc" },
    });
  }

  findByExternalIdForUser(
    userId: string,
    marketplaceAccountId: string,
    externalId: string,
  ): Promise<Order | null> {
    return this.prisma.order.findFirst({
      where: { userId, marketplaceAccountId, externalId },
    });
  }

  async upsertMany(data: CreateOrderData[]): Promise<void> {
    await forEachWithConcurrencyLimit(data, ORDER_UPSERT_CONCURRENCY, async (order) => {
      await this.upsert(order);
    });
  }

  async updateShippingCost(
    marketplaceAccountId: string,
    externalId: string,
    shippingCost: number,
  ): Promise<void> {
    await this.prisma.order.updateMany({
      where: { marketplaceAccountId, externalId },
      data: { shippingCost, shippingCostSyncedAt: new Date() },
    });
  }

  async updateShippingCostAllocations(
    marketplaceAccountId: string,
    allocations: ShippingCostAllocationUpdate[],
  ): Promise<void> {
    if (allocations.length === 0) return;
    const syncedAt = new Date();
    await this.prisma.$transaction(
      allocations.map((allocation) =>
        this.prisma.order.updateMany({
          where: { marketplaceAccountId, externalId: allocation.externalId },
          data: {
            shippingCost: allocation.shippingCost,
            shippingCostSyncedAt: syncedAt,
          },
        }),
      ),
    );
  }

  async findOrdersByShippingIds(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    shippingIds: string[],
  ): Promise<ShippingCostAllocationOrder[]> {
    const uniqueShippingIds = [...new Set(shippingIds.filter(Boolean))];
    if (uniqueShippingIds.length === 0) return [];

    const rows = await this.prisma.order.findMany({
      where: {
        marketplaceAccountId,
        marketplace,
        shippingId: { in: uniqueShippingIds },
      },
      select: {
        externalId: true,
        marketplaceAccountId: true,
        shippingId: true,
        totalAmount: true,
        orderItems: true,
      },
      orderBy: { externalId: "asc" },
    });

    return rows
      .filter((row) => row.shippingId !== null)
      .map((row) => ({
        externalId: row.externalId,
        marketplaceAccountId: row.marketplaceAccountId,
        shippingId: row.shippingId!,
        totalAmount: row.totalAmount,
        orderItems: row.orderItems,
      }));
  }

  async findShippingGroupSummaries(
    groups: ShippingGroupLookupInput[],
  ): Promise<Map<string, ShippingGroupSummary>> {
    const byAccount = new Map<string, Set<string>>();
    for (const group of groups) {
      if (!group.shippingId) continue;
      const ids = byAccount.get(group.marketplaceAccountId) ?? new Set<string>();
      ids.add(group.shippingId);
      byAccount.set(group.marketplaceAccountId, ids);
    }

    if (byAccount.size === 0) return new Map();

    const groupedRows = await Promise.all(
      Array.from(byAccount.entries()).map(([marketplaceAccountId, shippingIds]) =>
        this.prisma.order.groupBy({
          by: ["marketplaceAccountId", "shippingId"],
          where: {
            marketplaceAccountId,
            shippingId: { in: [...shippingIds] },
          },
          _count: { _all: true },
          _sum: { shippingCost: true },
        }),
      ),
    );

    const result = new Map<string, ShippingGroupSummary>();
    for (const row of groupedRows.flat()) {
      if (!row.shippingId) continue;
      result.set(this.shippingGroupKey(row.marketplaceAccountId, row.shippingId), {
        marketplaceAccountId: row.marketplaceAccountId,
        shippingId: row.shippingId,
        orderCount: row._count._all,
        totalCost: Math.round((row._sum.shippingCost ?? 0) * 100) / 100,
      });
    }

    return result;
  }

  async findDuplicatedShippingCostGroupsForBackfill(params: {
    userId?: string;
    marketplaceAccountId?: string;
    syncedBefore?: Date;
    limit?: number;
  }): Promise<ShippingCostBackfillCandidate[]> {
    const rows = await this.prisma.order.groupBy({
      by: ["marketplaceAccountId", "marketplace", "shippingId"],
      where: {
        ...(params.userId ? { userId: params.userId } : {}),
        ...(params.marketplaceAccountId
          ? { marketplaceAccountId: params.marketplaceAccountId }
          : {}),
        shippingId: { not: null },
        shippingCost: { gt: 0 },
        ...(params.syncedBefore
          ? { shippingCostSyncedAt: { lte: params.syncedBefore } }
          : {}),
      },
      _count: { _all: true },
      _sum: { shippingCost: true },
      _min: { shippingCost: true },
      _max: { shippingCost: true },
    });

    return rows
      .filter((row) => {
        if (!row.shippingId || row._count._all <= 1) return false;
        const min = Math.round((row._min.shippingCost ?? 0) * 100);
        const max = Math.round((row._max.shippingCost ?? 0) * 100);
        return max > 0 && min === max;
      })
      .slice(0, params.limit)
      .map((row) => {
        const shipmentTotalCost = row._max.shippingCost ?? 0;
        return {
          marketplaceAccountId: row.marketplaceAccountId,
          marketplace: row.marketplace,
          shippingId: row.shippingId!,
          orderCount: row._count._all,
          shipmentTotalCost,
          currentDuplicatedCost: Math.round((row._sum.shippingCost ?? 0) * 100) / 100,
        };
      });
  }

  async findUnenrichedOrders(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    limit: number,
  ): Promise<Array<{ externalId: string; shippingId: string }>> {
    const rows = await this.prisma.order.findMany({
      where: {
        marketplaceAccountId,
        marketplace,
        shippingId: { not: null },
        shippingCostSyncedAt: null,
      },
      select: { externalId: true, shippingId: true },
      take: limit,
      orderBy: { dateCreated: "desc" },
    });
    return rows as Array<{ externalId: string; shippingId: string }>;
  }

  countUnenrichedOrders(
    marketplaceAccountId: string,
    marketplace: Marketplace,
  ): Promise<number> {
    return this.prisma.order.count({
      where: {
        marketplaceAccountId,
        marketplace,
        shippingId: { not: null },
        shippingCostSyncedAt: null,
      },
    });
  }

  async findEnrichedShippingIds(
    marketplaceAccountId: string,
    externalIds: string[],
  ): Promise<Set<string>> {
    const rows = await this.prisma.order.findMany({
      where: {
        marketplaceAccountId,
        externalId: { in: externalIds },
        shippingCostSyncedAt: { not: null },
      },
      select: { externalId: true },
    });
    return new Set(rows.map((r) => r.externalId));
  }

  async findStatusByExternalIds(
    externalIds: string[],
    marketplace: Marketplace,
    marketplaceAccountId: string,
  ): Promise<Map<string, string>> {
    const rows = await this.prisma.order.findMany({
      where: { externalId: { in: externalIds }, marketplace, marketplaceAccountId },
      select: { externalId: true, status: true },
    });
    return new Map(rows.map((r) => [r.externalId, r.status]));
  }

  async findShippingCostByExternalIds(
    externalIds: string[],
    marketplace: Marketplace,
    marketplaceAccountId: string,
  ): Promise<Map<string, number>> {
    const rows = await this.prisma.order.findMany({
      where: { externalId: { in: externalIds }, marketplace, marketplaceAccountId },
      select: { externalId: true, shippingCost: true },
    });
    return new Map(rows.map((r) => [r.externalId, r.shippingCost]));
  }

  async findShippingCostStateByExternalIds(
    externalIds: string[],
    marketplace: Marketplace,
    marketplaceAccountId: string,
  ): Promise<Map<string, ShippingCostState>> {
    const rows = await this.prisma.order.findMany({
      where: { externalId: { in: externalIds }, marketplace, marketplaceAccountId },
      select: { externalId: true, shippingCost: true, shippingCostSyncedAt: true },
    });
    return new Map(
      rows.map((r) => [
        r.externalId,
        {
          shippingCost: r.shippingCost,
          shippingCostSyncedAt: r.shippingCostSyncedAt,
        },
      ]),
    );
  }

  async deleteByMarketplaceAccountId(
    marketplaceAccountId: string,
  ): Promise<void> {
    await this.prisma.order.deleteMany({ where: { marketplaceAccountId } });
  }

  // ─── Orders List ───────────────────────────────────────────────────────────

  private async _buildListWhere(
    userId: string,
    filters: FilterOrdersDto,
  ): Promise<Prisma.OrderWhereInput> {
    const tz = filters.timezone ?? "America/Sao_Paulo";
    const where: Prisma.OrderWhereInput = { userId };

    if (filters.accountIds) {
      where.marketplaceAccountId = { in: filters.accountIds };
    } else if (filters.marketplaceAccountId) {
      where.marketplaceAccountId = filters.marketplaceAccountId;
    }

    if (!filters.accountIds && filters.marketplace) {
      where.marketplace = filters.marketplace as Marketplace;
    }

    const statusValues = resolveOrderStatusValues(filters.status);
    if (statusValues) {
      where.status =
        statusValues.length === 1 ? statusValues[0] : { in: statusValues };
    }

    if (filters.dateFrom || filters.dateTo) {
      const dateRange: { gte?: Date; lte?: Date } = {};
      if (filters.dateFrom) {
        const d = filters.dateFrom.slice(0, 10);
        dateRange.gte = fromZonedTime(`${d}T00:00:00`, tz);
      }
      if (filters.dateTo) {
        const d = filters.dateTo.slice(0, 10);
        dateRange.lte = fromZonedTime(`${d}T23:59:59.999`, tz);
      }
      where.dateCreated = dateRange;
    }

    const searchTerm = filters.search?.trim();
    if (searchTerm) {
      const searchOr: Prisma.OrderWhereInput[] = [
        { externalId: { contains: searchTerm, mode: "insensitive" } },
        { orderItems: { string_contains: searchTerm } },
      ];

      const matchingItemIds =
        await this.itemRepository.findExternalIdsByCatalogSearch(
          userId,
          searchTerm,
          {
            accountIds: filters.accountIds,
            marketplaceAccountId: filters.marketplaceAccountId,
            marketplace: filters.marketplace as Marketplace | undefined,
          },
        );

      if (matchingItemIds.length > 0) {
        const orderIds = await this._findOrderIdsByItemExternalIds(
          userId,
          matchingItemIds,
        );
        if (orderIds.length > 0) {
          searchOr.push({ id: { in: orderIds } });
        }
      }

      where.AND = [{ OR: searchOr }];
    }

    return where;
  }

  private async _findOrderIdsByItemExternalIds(
    userId: string,
    itemExternalIds: string[],
  ): Promise<string[]> {
    if (itemExternalIds.length === 0) return [];

    const rows = await this.prisma.$queryRaw<{ id: string }[]>(
      Prisma.sql`
        SELECT o.id
        FROM "Order" o
        WHERE o."userId" = ${userId}
          AND EXISTS (
            SELECT 1
            FROM jsonb_array_elements(o."orderItems"::jsonb) elem
            WHERE elem->>'itemId' IN (${Prisma.join(itemExternalIds)})
          )
      `,
    );

    return rows.map((row) => row.id);
  }

  async findPaginatedForList(
    userId: string,
    filters: FilterOrdersDto,
  ): Promise<{ orders: Order[]; total: number }> {
    const limit = filters.limit ?? 50;
    const page = filters.page ?? 1;
    const skip = (page - 1) * limit;

    if (filters.missingCost) {
      return this._findPaginatedWithMissingCost(userId, filters, limit, skip);
    }

    const where = await this._buildListWhere(userId, filters);

    const [orders, total] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { dateCreated: "desc" },
        take: limit,
        skip,
      }),
      this.prisma.order.count({ where }),
    ]);

    return { orders, total };
  }

  private _escapeLikePattern(value: string): string {
    return value.replace(/[\\%_]/g, "\\$&");
  }

  private async _findPaginatedWithMissingCost(
    userId: string,
    filters: FilterOrdersDto,
    limit: number,
    skip: number,
  ): Promise<{ orders: Order[]; total: number }> {
    const conditions: Prisma.Sql[] = [Prisma.sql`o."userId" = ${userId}`];

    if (filters.accountIds) {
      conditions.push(
        filters.accountIds.length > 0
          ? Prisma.sql`o."marketplaceAccountId" IN (${Prisma.join(filters.accountIds)})`
          : Prisma.sql`FALSE`,
      );
    } else if (filters.marketplaceAccountId) {
      conditions.push(
        Prisma.sql`o."marketplaceAccountId" = ${filters.marketplaceAccountId}`,
      );
    } else if (filters.marketplace) {
      conditions.push(Prisma.sql`o.marketplace::text = ${filters.marketplace}`);
    }

    const statusValues = resolveOrderStatusValues(filters.status);
    if (statusValues) {
      conditions.push(Prisma.sql`o.status IN (${Prisma.join(statusValues)})`);
    }

    const tz = filters.timezone ?? "America/Sao_Paulo";
    if (filters.dateFrom) {
      const date = filters.dateFrom.slice(0, 10);
      conditions.push(
        Prisma.sql`o."dateCreated" >= ${fromZonedTime(`${date}T00:00:00`, tz)}`,
      );
    }
    if (filters.dateTo) {
      const date = filters.dateTo.slice(0, 10);
      conditions.push(
        Prisma.sql`o."dateCreated" <= ${fromZonedTime(`${date}T23:59:59.999`, tz)}`,
      );
    }

    const searchTerm = filters.search?.trim();
    if (searchTerm) {
      const pattern = `%${this._escapeLikePattern(searchTerm)}%`;
      conditions.push(Prisma.sql`(
        o."externalId" ILIKE ${pattern} ESCAPE E'\\\\'
        OR o."orderItems"::text ILIKE ${pattern} ESCAPE E'\\\\'
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(o."orderItems"::jsonb) search_elem
          JOIN "Item" search_item
            ON search_item."marketplaceAccountId" = o."marketplaceAccountId"
           AND search_item."externalId" = search_elem->>'itemId'
          WHERE search_item."userId" = ${userId}
            AND (
              search_item."externalId" ILIKE ${pattern} ESCAPE E'\\\\'
              OR search_item.title ILIKE ${pattern} ESCAPE E'\\\\'
              OR search_item.sku ILIKE ${pattern} ESCAPE E'\\\\'
              OR EXISTS (
                SELECT 1
                FROM "ItemVariation" variation
                WHERE variation."itemId" = search_item.id
                  AND variation."marketplaceAccountId" = o."marketplaceAccountId"
                  AND variation.sku ILIKE ${pattern} ESCAPE E'\\\\'
              )
            )
        )
      )`);
    }

    conditions.push(Prisma.sql`EXISTS (
      SELECT 1
      FROM jsonb_array_elements(o."orderItems"::jsonb) elem
      LEFT JOIN "Item" item
        ON item."marketplaceAccountId" = o."marketplaceAccountId"
       AND item."externalId" = elem->>'itemId'
       AND item."userId" = ${userId}
      WHERE item.id IS NULL
         OR (
           EXISTS (SELECT 1 FROM "ItemVariation" any_variation WHERE any_variation."itemId" = item.id)
           AND NOT EXISTS (
             SELECT 1
             FROM "ItemVariation" matched_variation
             WHERE matched_variation."itemId" = item.id
               AND matched_variation."marketplaceAccountId" = o."marketplaceAccountId"
               AND matched_variation."externalVariationId" = COALESCE(
                 elem->>'variationId',
                 elem->>'variation_id'
               )
               AND matched_variation.cost IS NOT NULL
           )
         )
         OR (
           NOT EXISTS (SELECT 1 FROM "ItemVariation" any_variation WHERE any_variation."itemId" = item.id)
           AND item.cost IS NULL
         )
    )`);

    const predicate = Prisma.join(conditions, " AND ");
    const [pageRows, countRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT o.id
        FROM "Order" o
        WHERE ${predicate}
        ORDER BY o."dateCreated" DESC
        LIMIT ${limit} OFFSET ${skip}
      `),
      this.prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS total
        FROM "Order" o
        WHERE ${predicate}
      `),
    ]);

    const ids = pageRows.map((row) => row.id);
    const orders =
      ids.length === 0
        ? []
        : await this.prisma.order.findMany({
            where: { userId, id: { in: ids } },
            orderBy: { dateCreated: "desc" },
          });

    return { orders, total: Number(countRows[0]?.total ?? 0) };
  }

  private _buildMetricsWhere(
    userId: string,
    from: Date,
    to: Date,
    marketplace?: Marketplace,
    accountIds?: string[],
    includeRefunded = false,
  ): Prisma.OrderWhereInput {
    const statuses = includeRefunded
      ? [...ORDER_REVENUE_STATUSES, ...ORDER_REFUNDED_STATUSES]
      : [...ORDER_REVENUE_STATUSES];

    return {
      userId,
      ...(accountIds
        ? { marketplaceAccountId: { in: accountIds } }
        : marketplace ? { marketplace } : {}),
      status: { in: statuses },
      OR: [
        { dateClosed: { gte: from, lte: to } },
        { dateClosed: null, dateCreated: { gte: from, lte: to } },
      ],
    };
  }

  findConfirmedOrdersForMetrics(
    userId: string,
    from: Date,
    to: Date,
    marketplace?: Marketplace,
    accountIds?: string[],
    includeRefunded = false,
  ) {
    return this.prisma.order.findMany({
      where: this._buildMetricsWhere(
        userId,
        from,
        to,
        marketplace,
        accountIds,
        includeRefunded,
      ),
      select: {
        status: true,
        marketplace: true,
        marketplaceAccountId: true,
        totalAmount: true,
        shippingCost: true,
        marketplaceFeeAmount: true,
        dateCreated: true,
        dateClosed: true,
        orderItems: true,
      },
    });
  }

  findRecentConfirmedOrdersForMarketplaceFeeEstimate(
    userId: string,
    marketplaceAccountId: string,
    from: Date,
    to: Date,
    limit: number,
  ) {
    return this.prisma.order.findMany({
      where: this._buildMetricsWhere(
        userId,
        from,
        to,
        undefined,
        [marketplaceAccountId],
      ),
      select: {
        totalAmount: true,
        orderItems: true,
      },
      orderBy: { dateCreated: "desc" },
      take: limit,
    });
  }

  findRecentConfirmedOrdersForPromotionItemEstimates(
    marketplaceAccountId: string,
    limit: number,
  ) {
    const cappedLimit = Math.min(Math.max(Math.floor(limit), 1), 2_000);
    return this.prisma.order.findMany({
      where: {
        marketplaceAccountId,
        status: { in: [...ORDER_REVENUE_STATUSES] },
      },
      select: {
        externalId: true,
        totalAmount: true,
        shippingCost: true,
        shippingCostSyncedAt: true,
        orderItems: true,
        dateCreated: true,
        dateClosed: true,
      },
      orderBy: { dateCreated: "desc" },
      take: cappedLimit,
    });
  }

  async sumShippingForMetrics(
    userId: string,
    from: Date,
    to: Date,
    marketplace?: Marketplace,
    accountIds?: string[],
  ): Promise<number> {
    const result = await this.prisma.order.aggregate({
      _sum: { shippingCost: true },
      where: this._buildMetricsWhere(userId, from, to, marketplace, accountIds),
    });

    return Math.round((result._sum.shippingCost ?? 0) * 100) / 100;
  }

  findCreatedDatesForHeatmap(
    userId: string,
    from: Date,
    to: Date,
    marketplace?: Marketplace,
    accountIds?: string[],
  ): Promise<Array<{ dateCreated: Date }>> {
    return this.prisma.order.findMany({
      where: {
        userId,
        ...(accountIds
          ? { marketplaceAccountId: { in: accountIds } }
          : marketplace ? { marketplace } : {}),
        status: { notIn: ["cancelled"] },
        dateCreated: { gte: from, lte: to },
      },
      select: { dateCreated: true },
    });
  }

  private shippingGroupKey(
    marketplaceAccountId: string,
    shippingId: string,
  ): string {
    return `${marketplaceAccountId}:${shippingId}`;
  }
}
