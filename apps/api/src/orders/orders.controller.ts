import { Controller, Get, Query, Request, UseGuards } from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions } from "../common/permissions.decorator";
import { FilterOrdersDto } from "./dto/filter-orders.dto";
import { FilterOrdersSummaryDto } from "./dto/filter-orders-summary.dto";
import { OrdersService } from "./orders.service";
import { OrdersSummaryQuery } from "./orders-summary.query";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { RequiresBillingFeature } from "../common/billing-feature.decorator";

/**
 * GET /orders — lista paginada de pedidos com detalhamento financeiro por ordem.
 * Filtros disponíveis: marketplace, status, dateFrom, dateTo, search, page, limit.
 * Timezone é injetado pelo controller a partir do JWT (não exposto na query).
 */
@Controller("orders")
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequiresBillingFeature(BILLING_FEATURES.CORE_ANALYTICS)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly ordersSummaryQuery: OrdersSummaryQuery,
  ) {}

  @Get("summary")
  @Permissions({ screen: "sales.orders", access: "read" })
  summary(@Request() req: any, @Query() filters: FilterOrdersSummaryDto) {
    const userId: string = req.user.ownerId ?? req.user.id;
    filters.timezone = req.user.timezone ?? "America/Sao_Paulo";
    return this.ordersSummaryQuery.execute(userId, filters);
  }

  @Get()
  @Permissions({ screen: "sales.orders", access: "read" })
  list(@Request() req: any, @Query() filters: FilterOrdersDto) {
    // Funcionários acessam dados do dono
    const userId: string = req.user.ownerId ?? req.user.id;
    filters.timezone = req.user.timezone ?? "America/Sao_Paulo";
    return this.ordersService.list(userId, filters);
  }
}
