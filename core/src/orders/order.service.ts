import { Injectable } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import type { Order } from "@prisma/client";
import { OrderRepository } from "./order.repository";
import { ItemRepository } from "../items/item.repository";
import { MarketplaceAccountTaxService } from "../marketplace-accounts/marketplace-account-tax.service";
import { MarketplaceAccountScopeService } from "../marketplace-accounts/marketplace-account-scope.service";
import {
  IOrderService,
  EnrichedOrder,
  EnrichedOrderItem,
  PaginatedOrderList,
  SaleProfitability,
} from "./interfaces/i-order.service";
import type { ShippingGroupSummary } from "./interfaces/i-order.repository";
import type { FilterOrdersDto } from "./dto/filter-orders.dto";
import type { OrderItem } from "../integrations/base/marketplace.types";
import { resolveOrderPayout } from "./order-payout";
import type { OrderItemFinancialLookup } from "../items/interfaces/i-item.repository";
import { ORDER_CANCELLED_STATUSES } from "./order-status-groups";

@Injectable()
export class OrderService implements IOrderService {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly itemRepository: ItemRepository,
    private readonly marketplaceAccountTaxService: MarketplaceAccountTaxService,
    private readonly scopeService: MarketplaceAccountScopeService,
  ) {}

  getOrdersByUser(
    userId: string,
    marketplace?: Marketplace,
    limit?: number,
    offset?: number,
  ): Promise<Order[]> {
    return this.orderRepository.findByUserId(
      userId,
      marketplace ? { marketplace } : undefined,
      limit,
      offset,
    );
  }

  findByMarketplaceAccountId(marketplaceAccountId: string): Promise<Order[]> {
    return this.orderRepository.findByMarketplaceAccountId(
      marketplaceAccountId,
    );
  }

  async findPaginatedForList(
    userId: string,
    filters: FilterOrdersDto,
  ): Promise<PaginatedOrderList> {
    const accountIds =
      filters.accountIds ??
      (await this.scopeService.resolve(
        userId,
        {
          companyId: filters.companyId,
          marketplace: filters.marketplace as Marketplace | undefined,
          marketplaceAccountId: filters.marketplaceAccountId,
        },
      ));
    const resolvedFilters: FilterOrdersDto = {
      ...filters,
      accountIds,
    };

    const limit = filters.limit ?? 50;
    const page = filters.page ?? 1;

    const { orders, total } = await this.orderRepository.findPaginatedForList(
      userId,
      resolvedFilters,
    );

    // Collect all itemIds from this page → single batch query
    const itemIds = new Set<string>();
    for (const order of orders) {
      for (const oi of (order.orderItems as unknown as OrderItem[])) {
        itemIds.add(oi.itemId);
      }
    }

    const pageAccountIds = [...new Set(orders.map((order) => order.marketplaceAccountId))];
    const items =
      itemIds.size > 0
        ? await this.itemRepository.findOrderFinancialsByExternalIdsForScope(
            userId,
            [...itemIds],
            pageAccountIds,
          )
        : [];
    const itemMap = new Map<string, OrderItemFinancialLookup>(
      items.map((item) => [`${item.externalId}:${item.marketplaceAccountId}`, item]),
    );

    const enrichedOrders = await this._enrichOrders(orders, itemMap);

    return {
      orders: enrichedOrders,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getSaleProfitability(
    userId: string,
    marketplaceAccountId: string,
    externalId: string,
  ): Promise<SaleProfitability | null> {
    const order = await this.orderRepository.findByExternalIdForUser(
      userId,
      marketplaceAccountId,
      externalId,
    );
    if (!order) return null;

    const orderItems = order.orderItems as unknown as OrderItem[];
    const itemIds = [...new Set(orderItems.map((item) => item.itemId))];
    const items = await this.itemRepository.findOrderFinancialsByExternalIdsForScope(
      userId,
      itemIds,
      [marketplaceAccountId],
    );
    const itemMap = new Map<string, OrderItemFinancialLookup>(
      items.map((item) => [
        `${item.externalId}:${item.marketplaceAccountId}`,
        item,
      ]),
    );
    const enriched = (await this._enrichOrders([order], itemMap))[0];
    if (!enriched) return null;

    return {
      orderId: enriched.id,
      externalId: enriched.externalId,
      marketplaceAccountId,
      totalAmount: enriched.totalAmount,
      marketplaceFees: enriched.commission,
      productCost: enriched.costTotal,
      accountTax: enriched.accountTaxTotal,
      shippingCost: enriched.shippingCost,
      contributionAmount: enriched.resultado,
      contributionMarginPercent:
        enriched.totalAmount > 0
          ? (enriched.resultado / enriched.totalAmount) * 100
          : 0,
      hasAllCostData: enriched.hasAllCostData,
    };
  }

  // ─── Private helpers ────────────────────────────────────────────────────────

  private async _enrichOrders(
    orders: Order[],
    itemMap: Map<string, OrderItemFinancialLookup>,
  ): Promise<EnrichedOrder[]> {
    const accountTaxesByOrderId =
      await this.marketplaceAccountTaxService.sumTaxesByOrderId(
        orders.map((order) => ({
          id: order.id,
          marketplaceAccountId: order.marketplaceAccountId,
          totalAmount: order.totalAmount,
          dateCreated: order.dateCreated,
          dateClosed: order.dateClosed,
        })),
      );
    const shippingGroups = await this.orderRepository.findShippingGroupSummaries(
      orders
        .filter((order) => order.shippingId)
        .map((order) => ({
          marketplaceAccountId: order.marketplaceAccountId,
          shippingId: order.shippingId!,
        })),
    );

    return orders.map((order) =>
      this._enrichOrder(
        order,
        itemMap,
        accountTaxesByOrderId.get(order.id) ?? 0,
        order.shippingId
          ? shippingGroups.get(
              this.shippingGroupKey(order.marketplaceAccountId, order.shippingId),
            )
          : undefined,
      ),
    );
  }

  private _enrichOrder(
    order: Order,
    itemMap: Map<string, OrderItemFinancialLookup>,
    accountTaxTotal: number,
    shippingGroup?: ShippingGroupSummary,
  ): EnrichedOrder {
    const orderItems = order.orderItems as unknown as OrderItem[];

    let commission = 0;
    let discount = 0;
    let costTotal = 0;
    let totalQty = 0;
    let hasMissingCost = false;

    const enrichedItems: EnrichedOrderItem[] = orderItems.map((oi) => {
      const item = itemMap.get(`${oi.itemId}:${order.marketplaceAccountId}`);
      const hasVariations = (item?.variations?.length ?? 0) > 0;
      const variationId = hasVariations ? oi.variationId ?? null : null;
      const variation = item?.variations?.find(
        (candidate) => candidate.externalVariationId === variationId,
      );
      // Produto variavel nunca herda o custo pai: uma linha sem variationId,
      // com variationId desconhecido ou sem custo permanece incompleta.
      const resolvedCost = hasVariations
        ? variation?.cost ?? null
        : item?.cost ?? null;

      commission += (oi.saleFee ?? 0) * oi.quantity;
      discount += oi.discountAmount ?? 0;
      totalQty += oi.quantity;

      if (resolvedCost != null) costTotal += resolvedCost * oi.quantity;
      else hasMissingCost = true;

      return {
        id: item?.id ?? null,
        itemId: oi.itemId,
        variationId,
        title: oi.title,
        quantity: oi.quantity,
        unitPrice: oi.unitPrice,
        cost: resolvedCost,
        thumbnail:
          item?.thumbnail ?? oi.thumbnail ?? this.orderItemRawThumbnail(oi.raw),
        permalink: item?.permalink ?? null,
        listingTypeId: oi.listingTypeId ?? null,
        listingTypeLabel: oi.listingTypeLabel ?? null,
        saleFee: oi.saleFee ?? 0,
        discountAmount: oi.discountAmount ?? 0,
      };
    });

    const isCancelled = (ORDER_CANCELLED_STATUSES as readonly string[]).includes(
      order.status,
    );
    // O valor original e os custos unitarios permanecem disponiveis para
    // consulta, mas um pedido cancelado nao reconhece efeitos de uma venda.
    const recognizedCommission = isCancelled ? 0 : commission;
    const recognizedCostTotal = isCancelled ? 0 : costTotal;
    const recognizedAccountTaxTotal = isCancelled ? 0 : accountTaxTotal;
    const recognizedShippingCost = isCancelled ? 0 : order.shippingCost;
    const repasse = isCancelled
      ? 0
      : resolveOrderPayout({
          totalAmount: order.totalAmount,
          marketplaceFeeAmount: recognizedCommission,
          shippingCost: recognizedShippingCost,
          escrowAmount: order.escrowAmount,
        });
    const resultado =
      repasse - recognizedCostTotal - recognizedAccountTaxTotal;
    const commissionPct =
      order.totalAmount > 0
        ? (recognizedCommission / order.totalAmount) * 100
        : 0;
    const discountBase = order.totalAmount + discount;
    const discountPct =
      discount > 0 && discountBase > 0 ? (discount / discountBase) * 100 : 0;

    return {
      id: order.id,
      externalId: order.externalId,
      marketplaceUrl: this._buildOrderUrl(order.marketplace, order.externalId),
      marketplace: order.marketplace,
      status: order.status,
      dateCreated: order.dateCreated.toISOString(),
      dateClosed: order.dateClosed?.toISOString() ?? null,
      totalQty,
      totalAmount: order.totalAmount,
      currencyId: order.currencyId,
      commission: recognizedCommission,
      commissionPct,
      costTotal: recognizedCostTotal,
      accountTaxTotal: recognizedAccountTaxTotal,
      taxesTotal: recognizedAccountTaxTotal,
      shippingCost: recognizedShippingCost,
      shippingId: order.shippingId,
      shippingGroupSize: shippingGroup?.orderCount ?? 1,
      shippingTotalCost: isCancelled
        ? 0
        : shippingGroup?.totalCost ?? order.shippingCost,
      discount,
      discountPct,
      repasse,
      resultado,
      hasAllCostData: isCancelled || !hasMissingCost,
      items: enrichedItems,
    };
  }

  private _buildOrderUrl(
    marketplace: string,
    externalId: string,
  ): string | null {
    switch (marketplace) {
      case "MERCADO_LIVRE":
        return `https://www.mercadolivre.com.br/vendas/${externalId}/detalhe`;
      default:
        return null;
    }
  }

  private shippingGroupKey(
    marketplaceAccountId: string,
    shippingId: string,
  ): string {
    return `${marketplaceAccountId}:${shippingId}`;
  }

  private orderItemRawThumbnail(raw: unknown): string | null {
    if (!raw || typeof raw !== "object") return null;
    const imageInfo = (raw as Record<string, unknown>).image_info;
    if (!imageInfo || typeof imageInfo !== "object") return null;
    const imageUrl = (imageInfo as Record<string, unknown>).image_url;
    return typeof imageUrl === "string" && imageUrl.trim() ? imageUrl : null;
  }
}
