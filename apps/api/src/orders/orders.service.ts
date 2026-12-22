import { Injectable } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import {
  MarketplaceAccountScopeService,
  OrderService,
} from "@orbmetrics/core";
import type { FilterOrdersDto } from "./dto/filter-orders.dto";
import type { IOrdersService } from "./interfaces/i-orders.service";
import type { PaginatedOrderList } from "@orbmetrics/core";

@Injectable()
export class OrdersService implements IOrdersService {
  constructor(
    private readonly orderService: OrderService,
    private readonly scopeService: MarketplaceAccountScopeService,
  ) {}

  async list(
    userId: string,
    filters: FilterOrdersDto,
  ): Promise<PaginatedOrderList> {
    const marketplace = filters.marketplace as Marketplace | undefined;
    const accountIds = await this.scopeService.resolve(
      userId,
      {
        companyId: filters.companyId,
        marketplace,
        marketplaceAccountId: filters.marketplaceAccountId,
      },
    );
    const resolvedFilters: FilterOrdersDto = { ...filters, accountIds };

    return this.orderService.findPaginatedForList(userId, resolvedFilters);
  }
}
