import type { PaginatedOrderList } from "@orbmetrics/core";
import type { FilterOrdersDto } from "../dto/filter-orders.dto";

export interface OrderListStats {
  confirmedOrders: number;
  cancelledOrders: number;
  returnedOrders: number;
  refundedOrders: number;
  grossRevenue: number;
  contributionProfit: number;
  contributionMarginPercent: number;
}

export interface IOrdersService {
  list(userId: string, filters: FilterOrdersDto): Promise<PaginatedOrderList>;
}
