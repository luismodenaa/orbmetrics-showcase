import { Injectable } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { fromZonedTime } from "date-fns-tz";
import { MarketplaceAccountTaxService } from "../marketplace-accounts/marketplace-account-tax.service";
import { buildOrderItemCostKey } from "../shared/utils/order-item-cost-key";
import { OrderRepository } from "./order.repository";
import {
  ORDER_REVENUE_STATUSES,
  ORDER_REFUNDED_STATUSES,
} from "./order-status-groups";

const REVENUE_STATUS_SET = new Set<string>(ORDER_REVENUE_STATUSES);
const REFUNDED_STATUS_SET = new Set<string>(ORDER_REFUNDED_STATUSES);
const FALLBACK_MARKETPLACE_FEE_RATE = 0.14;

export interface OrderCostItemBreakdown {
  feesByItem: Map<string, number>;
  shippingByItem: Map<string, number>;
  accountTaxByItem: Map<string, number>;
}

export interface OrderCostMetrics {
  fees: number;
  shipping: number;
  accountTax: number;
  refundedOrders: number;
  itemBreakdown?: OrderCostItemBreakdown;
}

export interface OrderCostRangeMetrics {
  current: OrderCostMetrics;
  previous: OrderCostMetrics;
}

interface OrderCostMetricsAccumulator {
  fees: number;
  shipping: number;
  accountTax: number;
  refundedOrders: number;
  includeItemBreakdown: boolean;
  itemFees: Map<string, { fees: number; revenue: number; hasSaleFee: boolean }>;
  shippingByItem: Map<string, number>;
  accountTaxByItem: Map<string, number>;
}

@Injectable()
export class OrderCostsQuery {
  constructor(
    private readonly orderRepository: OrderRepository,
    private readonly marketplaceAccountTaxService: MarketplaceAccountTaxService,
  ) {}

  private orderDateBounds(
    dateFrom: Date,
    dateTo: Date,
    timezone: string,
  ): { from: Date; to: Date } {
    const fromStr = dateFrom.toISOString().slice(0, 10);
    const toStr = dateTo.toISOString().slice(0, 10);
    return {
      from: fromZonedTime(`${fromStr}T00:00:00`, timezone),
      to: fromZonedTime(`${toStr}T23:59:59.999`, timezone),
    };
  }

  async sumFees(
    userId: string,
    dateFrom: Date,
    dateTo: Date,
    timezone: string,
    marketplace?: string,
    accountIds?: string[],
  ): Promise<number> {
    const { from, to } = this.orderDateBounds(dateFrom, dateTo, timezone);
    const orders = await this.orderRepository.findConfirmedOrdersForMetrics(
      userId,
      from,
      to,
      this.toMarketplace(marketplace),
      accountIds,
    );

    const totalFees = orders.reduce(
      (sum, order) => sum + this.marketplaceFeeForOrder(order),
      0,
    );

    return this.round(totalFees);
  }

  async getDashboardCostsForRanges(
    userId: string,
    current: { dateFrom: Date; dateTo: Date },
    previous: { dateFrom: Date; dateTo: Date },
    timezone: string,
    marketplace?: string,
    accountIds?: string[],
  ): Promise<OrderCostRangeMetrics> {
    const currentBounds = this.orderDateBounds(
      current.dateFrom,
      current.dateTo,
      timezone,
    );
    const previousBounds = this.orderDateBounds(
      previous.dateFrom,
      previous.dateTo,
      timezone,
    );
    const from =
      previousBounds.from < currentBounds.from
        ? previousBounds.from
        : currentBounds.from;
    const to =
      previousBounds.to > currentBounds.to
        ? previousBounds.to
        : currentBounds.to;
    const orders = await this.orderRepository.findConfirmedOrdersForMetrics(
      userId,
      from,
      to,
      this.toMarketplace(marketplace),
      accountIds,
      true,
    );
    const taxAmountFor =
      await this.marketplaceAccountTaxService.createTaxAmountResolver(orders);
    const currentAccumulator = this.createMetricsAccumulator(true);
    const previousAccumulator = this.createMetricsAccumulator(true);

    for (const order of orders) {
      const referenceDate = order.dateClosed ?? order.dateCreated;
      if (
        referenceDate >= currentBounds.from &&
        referenceDate <= currentBounds.to
      ) {
        this.accumulateOrderCosts(
          currentAccumulator,
          order,
          taxAmountFor(order),
          marketplace,
        );
        continue;
      }

      if (
        referenceDate >= previousBounds.from &&
        referenceDate <= previousBounds.to
      ) {
        this.accumulateOrderCosts(
          previousAccumulator,
          order,
          taxAmountFor(order),
          marketplace,
        );
      }
    }

    return {
      current: this.finalizeMetrics(currentAccumulator),
      previous: this.finalizeMetrics(previousAccumulator),
    };
  }

  async getCostsForPeriods(
    userId: string,
    periods: Array<{ dateFrom: Date; dateTo: Date }>,
    timezone: string,
    marketplace?: string,
    accountIds?: string[],
  ): Promise<OrderCostMetrics[]> {
    if (periods.length === 0) return [];
    if (accountIds?.length === 0) {
      return periods.map(() => this.finalizeMetrics(this.createMetricsAccumulator(false)));
    }
    const bounds = periods.map((period) =>
      this.orderDateBounds(period.dateFrom, period.dateTo, timezone),
    );
    const from = bounds.reduce(
      (earliest, period) => period.from < earliest ? period.from : earliest,
      bounds[0].from,
    );
    const to = bounds.reduce(
      (latest, period) => period.to > latest ? period.to : latest,
      bounds[0].to,
    );
    const orders = await this.orderRepository.findConfirmedOrdersForMetrics(
      userId,
      from,
      to,
      this.toMarketplace(marketplace),
      accountIds,
      true,
    );
    const taxAmountFor =
      await this.marketplaceAccountTaxService.createTaxAmountResolver(orders);
    const accumulators = periods.map(() => this.createMetricsAccumulator(false));

    for (const order of orders) {
      const referenceDate = order.dateClosed ?? order.dateCreated;
      bounds.forEach((period, index) => {
        if (referenceDate >= period.from && referenceDate <= period.to) {
          this.accumulateOrderCosts(
            accumulators[index],
            order,
            taxAmountFor(order),
            marketplace,
          );
        }
      });
    }

    return accumulators.map((accumulator) => this.finalizeMetrics(accumulator));
  }

  async sumFeesByItem(
    userId: string,
    dateFrom: Date,
    dateTo: Date,
    timezone: string,
    marketplace?: string,
    accountIds?: string[],
  ): Promise<Map<string, number>> {
    const { from, to } = this.orderDateBounds(dateFrom, dateTo, timezone);
    const orders = await this.orderRepository.findConfirmedOrdersForMetrics(
      userId,
      from,
      to,
      this.toMarketplace(marketplace),
      accountIds,
    );

    const itemData = new Map<
      string,
      { fees: number; revenue: number; hasSaleFee: boolean }
    >();
    const requestedMarketplace = this.toMarketplace(marketplace);

    for (const order of orders) {
      const items = order.orderItems as Array<Record<string, unknown>>;
      if (!Array.isArray(items)) continue;
      const orderRevenue = items.reduce(
        (sum, item) => sum + this.itemRevenue(item),
        0,
      );
      const orderLevelFee = this.numberFromUnknown(order.marketplaceFeeAmount);
      let orderHasItemFee = false;

      for (const item of items) {
        const itemKey = buildOrderItemCostKey({
          item,
          marketplaceAccountId: order.marketplaceAccountId,
          requestedMarketplace,
          orderMarketplace: order.marketplace,
        });
        if (!itemKey) continue;

        const existing = itemData.get(itemKey.key) ?? {
          fees: 0,
          revenue: 0,
          hasSaleFee: false,
        };
        const fee = item.saleFee ?? item.sale_fee;
        const unitPrice = Number(item.unit_price ?? item.unitPrice ?? 0);
        const quantity = Number(item.quantity ?? 1);

        if (typeof fee === "number") {
          existing.fees += fee * quantity;
          existing.hasSaleFee = true;
          orderHasItemFee = true;
        }
        existing.revenue += unitPrice * quantity;
        itemData.set(itemKey.key, existing);
      }

      if (!orderHasItemFee && orderLevelFee > 0 && orderRevenue > 0) {
        for (const item of items) {
          const itemKey = buildOrderItemCostKey({
            item,
            marketplaceAccountId: order.marketplaceAccountId,
            requestedMarketplace,
            orderMarketplace: order.marketplace,
          });
          if (!itemKey) continue;
          const existing = itemData.get(itemKey.key);
          if (!existing) continue;
          existing.fees += orderLevelFee * (this.itemRevenue(item) / orderRevenue);
          existing.hasSaleFee = true;
        }
      }
    }

    const result = new Map<string, number>();
    for (const [key, data] of itemData) {
      result.set(key, this.round(data.hasSaleFee ? data.fees : data.revenue * 0.14));
    }

    return result;
  }

  async sumShipping(
    userId: string,
    dateFrom: Date,
    dateTo: Date,
    timezone: string,
    marketplace?: string,
    accountIds?: string[],
  ): Promise<number> {
    const { from, to } = this.orderDateBounds(dateFrom, dateTo, timezone);
    return this.orderRepository.sumShippingForMetrics(
      userId,
      from,
      to,
      this.toMarketplace(marketplace),
      accountIds,
    );
  }

  async sumAccountTax(
    userId: string,
    dateFrom: Date,
    dateTo: Date,
    timezone: string,
    marketplace?: string,
    accountIds?: string[],
  ): Promise<number> {
    const { from, to } = this.orderDateBounds(dateFrom, dateTo, timezone);
    const orders = await this.orderRepository.findConfirmedOrdersForMetrics(
      userId,
      from,
      to,
      this.toMarketplace(marketplace),
      accountIds,
    );

    return this.marketplaceAccountTaxService.sumTaxesForOrders(orders);
  }

  async sumAccountTaxByItem(
    userId: string,
    dateFrom: Date,
    dateTo: Date,
    timezone: string,
    marketplace?: string,
    accountIds?: string[],
  ): Promise<Map<string, number>> {
    const { from, to } = this.orderDateBounds(dateFrom, dateTo, timezone);
    const orders = await this.orderRepository.findConfirmedOrdersForMetrics(
      userId,
      from,
      to,
      this.toMarketplace(marketplace),
      accountIds,
    );

    return this.marketplaceAccountTaxService.sumTaxesByItem(orders);
  }

  async sumShippingByItem(
    userId: string,
    dateFrom: Date,
    dateTo: Date,
    timezone: string,
    marketplace?: string,
    accountIds?: string[],
  ): Promise<Map<string, number>> {
    const { from, to } = this.orderDateBounds(dateFrom, dateTo, timezone);
    const orders = await this.orderRepository.findConfirmedOrdersForMetrics(
      userId,
      from,
      to,
      this.toMarketplace(marketplace),
      accountIds,
    );

    const result = new Map<string, number>();
    const requestedMarketplace = this.toMarketplace(marketplace);

    for (const order of orders) {
      if ((order.shippingCost ?? 0) <= 0) continue;

      const items = order.orderItems as Array<Record<string, unknown>>;
      if (!Array.isArray(items) || items.length === 0) continue;

      const totalRevenue = items.reduce((sum, item) => {
        const unitPrice = Number(item.unitPrice ?? item.unit_price ?? 0);
        const quantity = Number(item.quantity ?? 1);
        return sum + unitPrice * quantity;
      }, 0);

      if (totalRevenue <= 0) continue;

      for (const item of items) {
        const itemKey = buildOrderItemCostKey({
          item,
          marketplaceAccountId: order.marketplaceAccountId,
          requestedMarketplace,
          orderMarketplace: order.marketplace,
        });
        if (!itemKey) continue;
        const itemRevenue =
          Number(item.unitPrice ?? item.unit_price ?? 0) *
          Number(item.quantity ?? 1);
        const allocatedShipping = order.shippingCost * (itemRevenue / totalRevenue);

        result.set(
          itemKey.key,
          this.round((result.get(itemKey.key) ?? 0) + allocatedShipping),
        );
      }
    }

    return result;
  }

  private round(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private createMetricsAccumulator(
    includeItemBreakdown: boolean,
  ): OrderCostMetricsAccumulator {
    return {
      fees: 0,
      shipping: 0,
      accountTax: 0,
      refundedOrders: 0,
      includeItemBreakdown,
      itemFees: new Map<
        string,
        { fees: number; revenue: number; hasSaleFee: boolean }
      >(),
      shippingByItem: new Map<string, number>(),
      accountTaxByItem: new Map<string, number>(),
    };
  }

  private accumulateOrderCosts(
    accumulator: OrderCostMetricsAccumulator,
    order: Awaited<ReturnType<OrderRepository["findConfirmedOrdersForMetrics"]>>[number],
    orderTax: number,
    marketplace?: string,
  ): void {
    if (REFUNDED_STATUS_SET.has(order.status)) {
      accumulator.refundedOrders += 1;
    }

    if (!REVENUE_STATUS_SET.has(order.status)) {
      return;
    }

    accumulator.fees += this.marketplaceFeeForOrder(order);
    accumulator.shipping += order.shippingCost ?? 0;
    accumulator.accountTax += orderTax;

    const items = order.orderItems as Array<Record<string, unknown>>;
    if (!Array.isArray(items)) return;

    let orderItemsRevenue = 0;
    for (const item of items) {
      orderItemsRevenue += this.itemRevenue(item);
    }

    let orderHasItemFee = false;
    const orderLevelFee = this.numberFromUnknown(order.marketplaceFeeAmount);
    const requestedMarketplace = this.toMarketplace(marketplace);

    for (const item of items) {
      const fee = item.saleFee ?? item.sale_fee;
      const quantity = Number(item.quantity ?? 1);
      if (typeof fee === "number") {
        orderHasItemFee = true;
      }

      if (!accumulator.includeItemBreakdown) continue;

      const feeItemId = item.item_id ?? item.itemId;
      const itemRevenue = this.itemRevenue(item);
      if (feeItemId) {
        const itemKey = buildOrderItemCostKey({
          item,
          marketplaceAccountId: order.marketplaceAccountId,
          requestedMarketplace,
          orderMarketplace: order.marketplace,
        });
        if (!itemKey) continue;
        const existing = accumulator.itemFees.get(itemKey.key) ?? {
          fees: 0,
          revenue: 0,
          hasSaleFee: false,
        };
        if (typeof fee === "number") {
          existing.fees += fee * quantity;
          existing.hasSaleFee = true;
        }
        existing.revenue += itemRevenue;
        accumulator.itemFees.set(itemKey.key, existing);
      }

      if (orderItemsRevenue > 0 && (order.shippingCost ?? 0) > 0) {
        const itemKey = buildOrderItemCostKey({
          item,
          marketplaceAccountId: order.marketplaceAccountId,
          requestedMarketplace,
          orderMarketplace: order.marketplace,
        });
        if (itemKey) {
          const allocatedShipping =
            (order.shippingCost ?? 0) * (itemRevenue / orderItemsRevenue);
          accumulator.shippingByItem.set(
            itemKey.key,
            this.round(
              (accumulator.shippingByItem.get(itemKey.key) ?? 0) +
                allocatedShipping,
            ),
          );
        }
      }

      if (orderItemsRevenue > 0 && orderTax > 0) {
        const itemKey = buildOrderItemCostKey({
          item,
          marketplaceAccountId: order.marketplaceAccountId,
          requestedMarketplace,
          orderMarketplace: order.marketplace,
        });
        if (itemKey) {
          const allocatedTax = orderTax * (itemRevenue / orderItemsRevenue);
          accumulator.accountTaxByItem.set(
            itemKey.key,
            this.round(
              (accumulator.accountTaxByItem.get(itemKey.key) ?? 0) +
                allocatedTax,
            ),
          );
        }
      }
    }

    if (!orderHasItemFee && orderLevelFee > 0) {
      if (accumulator.includeItemBreakdown && orderItemsRevenue > 0) {
        for (const item of items) {
          const itemKey = buildOrderItemCostKey({
            item,
            marketplaceAccountId: order.marketplaceAccountId,
            requestedMarketplace,
            orderMarketplace: order.marketplace,
          });
          if (!itemKey) continue;
          const existing = accumulator.itemFees.get(itemKey.key) ?? {
            fees: 0,
            revenue: 0,
            hasSaleFee: false,
          };
          existing.fees +=
            orderLevelFee * (this.itemRevenue(item) / orderItemsRevenue);
          existing.hasSaleFee = true;
          accumulator.itemFees.set(itemKey.key, existing);
        }
      }
    }
  }

  private finalizeMetrics(
    accumulator: OrderCostMetricsAccumulator,
  ): OrderCostMetrics {
    const metrics: OrderCostMetrics = {
      fees: this.round(accumulator.fees),
      shipping: this.round(accumulator.shipping),
      accountTax: this.round(accumulator.accountTax),
      refundedOrders: accumulator.refundedOrders,
    };

    if (!accumulator.includeItemBreakdown) return metrics;

    const feesByItem = new Map<string, number>();
    for (const [key, data] of accumulator.itemFees) {
      feesByItem.set(
        key,
        this.round(data.hasSaleFee ? data.fees : data.revenue * 0.14),
      );
    }

    return {
      ...metrics,
      itemBreakdown: {
        feesByItem,
        shippingByItem: accumulator.shippingByItem,
        accountTaxByItem: accumulator.accountTaxByItem,
      },
    };
  }

  private itemRevenue(item: Record<string, unknown>): number {
    return (
      Number(item.unitPrice ?? item.unit_price ?? 0) *
      Number(item.quantity ?? 1)
    );
  }

  /**
   * Regra canônica de taxa por pedido, compartilhada pela Dashboard, DRE e
   * Análise de Vendas. O fallback precisa ser decidido por pedido: a presença
   * de taxa explícita em outra venda do período não elimina esta estimativa.
   */
  private marketplaceFeeForOrder(
    order: Awaited<ReturnType<OrderRepository["findConfirmedOrdersForMetrics"]>>[number],
  ): number {
    const items = order.orderItems as Array<Record<string, unknown>>;
    if (Array.isArray(items)) {
      let itemFees = 0;
      let hasItemFee = false;

      for (const item of items) {
        const fee = item.saleFee ?? item.sale_fee;
        if (typeof fee !== "number") continue;
        itemFees += fee * Number(item.quantity ?? 1);
        hasItemFee = true;
      }

      if (hasItemFee) return itemFees;
    }

    const orderLevelFee = this.numberFromUnknown(order.marketplaceFeeAmount);
    if (orderLevelFee > 0) return orderLevelFee;

    return order.totalAmount * FALLBACK_MARKETPLACE_FEE_RATE;
  }

  private numberFromUnknown(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  }

  private toMarketplace(value?: string): Marketplace | undefined {
    if (!value) return undefined;
    return Object.values(Marketplace).includes(value as Marketplace)
      ? (value as Marketplace)
      : undefined;
  }
}
