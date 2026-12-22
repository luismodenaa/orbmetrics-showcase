import { Injectable } from "@nestjs/common";
import { MarketplaceAccountRepository } from "./marketplace-account.repository";
import type { MarketplaceAccountTaxHistoryRecord } from "./interfaces/i-marketplace-account.repository";
import type { OrderItem } from "../integrations/base/marketplace.types";
import { buildOrderItemCostKey } from "../shared/utils/order-item-cost-key";

export interface TaxableOrderLike {
  marketplaceAccountId: string;
  totalAmount: number;
  dateCreated: Date;
  dateClosed?: Date | null;
  marketplace?: string;
}

export interface TaxableOrderWithItemsLike extends TaxableOrderLike {
  orderItems: unknown;
}

export interface TaxableOrderWithIdLike extends TaxableOrderLike {
  id: string;
}

@Injectable()
export class MarketplaceAccountTaxService {
  constructor(
    private readonly accountRepository: MarketplaceAccountRepository,
  ) {}

  async sumTaxesForOrders(orders: TaxableOrderLike[]): Promise<number> {
    const ratesByAccount = await this._getRatesByAccount(orders);

    let total = 0;
    for (const order of orders) {
      total += this._resolveTaxAmount(order, ratesByAccount);
    }

    return Math.round(total * 100) / 100;
  }

  async createTaxAmountResolver(
    orders: TaxableOrderLike[],
  ): Promise<(order: TaxableOrderLike) => number> {
    const ratesByAccount = await this._getRatesByAccount(orders);
    return (order) => this._resolveTaxAmount(order, ratesByAccount);
  }

  async sumTaxesByOrderId(
    orders: TaxableOrderWithIdLike[],
  ): Promise<Map<string, number>> {
    const ratesByAccount = await this._getRatesByAccount(orders);
    const result = new Map<string, number>();

    for (const order of orders) {
      result.set(
        order.id,
        Math.round(this._resolveTaxAmount(order, ratesByAccount) * 100) / 100,
      );
    }

    return result;
  }

  async sumTaxesByItem(
    orders: TaxableOrderWithItemsLike[],
  ): Promise<Map<string, number>> {
    const ratesByAccount = await this._getRatesByAccount(orders);
    const result = new Map<string, number>();

    for (const order of orders) {
      const orderTax = this._resolveTaxAmount(order, ratesByAccount);
      if (orderTax <= 0) continue;

      const orderItems = order.orderItems as OrderItem[];
      if (!Array.isArray(orderItems) || orderItems.length === 0) continue;

      const totalRevenue = orderItems.reduce(
        (sum, item) => sum + (item.unitPrice ?? 0) * (item.quantity ?? 1),
        0,
      );
      if (totalRevenue <= 0) continue;

      for (const item of orderItems) {
        const itemKey = buildOrderItemCostKey({
          item: item as unknown as Record<string, unknown>,
          marketplaceAccountId: order.marketplaceAccountId,
          orderMarketplace: order.marketplace,
        });
        if (!itemKey) continue;

        const itemRevenue = (item.unitPrice ?? 0) * (item.quantity ?? 1);
        const allocatedTax = orderTax * (itemRevenue / totalRevenue);
        result.set(
          itemKey.key,
          Math.round(((result.get(itemKey.key) ?? 0) + allocatedTax) * 100) / 100,
        );
      }
    }

    return result;
  }

  async getCurrentTaxRatePercent(
    marketplaceAccountId: string,
  ): Promise<number> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    return account?.taxRatePercent ?? 0;
  }

  private async _getRatesByAccount(
    orders: TaxableOrderLike[],
  ): Promise<Map<string, MarketplaceAccountTaxHistoryRecord[]>> {
    const accountIds = [...new Set(orders.map((order) => order.marketplaceAccountId))];
    const histories =
      await this.accountRepository.findTaxHistoriesByAccountIds(accountIds);

    const map = new Map<string, MarketplaceAccountTaxHistoryRecord[]>();
    for (const history of histories) {
      const current = map.get(history.marketplaceAccountId) ?? [];
      current.push(history);
      map.set(history.marketplaceAccountId, current);
    }

    return map;
  }

  private _resolveTaxAmount(
    order: TaxableOrderLike,
    ratesByAccount: Map<string, MarketplaceAccountTaxHistoryRecord[]>,
  ): number {
    const history = ratesByAccount.get(order.marketplaceAccountId) ?? [];
    if (history.length === 0) return 0;

    const referenceDate = order.dateClosed ?? order.dateCreated;
    let applicableRate = 0;

    for (const entry of history) {
      if (entry.effectiveFrom <= referenceDate) {
        applicableRate = entry.taxRatePercent;
      } else {
        break;
      }
    }

    // Pedidos anteriores à primeira configuração de imposto: usa a alíquota
    // mais antiga conhecida (retroativo para analytics histórico).
    if (applicableRate <= 0) {
      applicableRate = history[0].taxRatePercent;
    }

    if (applicableRate <= 0) return 0;
    return order.totalAmount * (applicableRate / 100);
  }
}
