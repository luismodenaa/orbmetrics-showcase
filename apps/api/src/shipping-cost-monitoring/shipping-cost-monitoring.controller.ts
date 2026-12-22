import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import {
  ShippingCostMonitoringService,
} from "@orbmetrics/core";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions } from "../common/permissions.decorator";
import { FilterShippingCostEventsDto } from "./dto/filter-shipping-cost-events.dto";
import { FilterShippingCostSummaryDto } from "./dto/filter-shipping-cost-summary.dto";
import { UpdateShippingCostReviewDto } from "./dto/update-shipping-cost-review.dto";
import { ShippingCostMonitoringQuery } from "./shipping-cost-monitoring.query";
import { RequiresBillingFeature } from "../common/billing-feature.decorator";

interface AuthenticatedShippingCostRequest {
  user: {
    id: string;
    ownerId?: string;
    timezone?: string;
  };
}

@Controller("shipping-cost-monitoring")
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequiresBillingFeature(BILLING_FEATURES.FREIGHT_MANAGEMENT)
export class ShippingCostMonitoringController {
  constructor(
    private readonly queryService: ShippingCostMonitoringQuery,
    private readonly monitoringService: ShippingCostMonitoringService,
  ) {}

  @Get("events")
  @Permissions({
    screen: "management.freightMonitoring",
    access: "read",
  })
  list(
    @Request() req: AuthenticatedShippingCostRequest,
    @Query() filters: FilterShippingCostEventsDto,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    return this.queryService.list(userId, timezone, filters);
  }

  @Get("summary")
  @Permissions({
    screen: "management.freightMonitoring",
    access: "read",
  })
  summary(
    @Request() req: AuthenticatedShippingCostRequest,
    @Query() filters: FilterShippingCostSummaryDto,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    return this.queryService.summary(userId, timezone, filters);
  }

  @Get("events/:id")
  @Permissions({
    screen: "management.freightMonitoring",
    access: "read",
  })
  async detail(
    @Request() req: AuthenticatedShippingCostRequest,
    @Param("id") id: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const event = await this.queryService.detail(userId, id);
    if (!event)
      throw new NotFoundException("Alteração de frete não encontrada");
    return event;
  }

  @Patch("events/:id/review-status")
  @Permissions({
    screen: "management.freightMonitoring",
    access: "write",
  })
  async updateReviewStatus(
    @Request() req: AuthenticatedShippingCostRequest,
    @Param("id") id: string,
    @Body() body: UpdateShippingCostReviewDto,
  ) {
    const ownerUserId: string = req.user.ownerId ?? req.user.id;
    const event = await this.monitoringService.updateReviewStatus(
      ownerUserId,
      id,
      req.user.id,
      body.reviewStatus,
    );
    if (!event)
      throw new NotFoundException("Alteração de frete não encontrada");
    return this.queryService.toListItem(event);
  }
}
