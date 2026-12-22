import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { BillingService } from "@orbmetrics/core";
import { AdminGuard } from "./admin.guard";
import { AdminBillingQueryDto, AdminCaktoWebhookQueryDto } from "./dto/admin-billing-query.dto";
import {
  AdminBillingManualAccessDto,
  AdminBillingManualAccessRevokeDto,
} from "./dto/admin-billing-manual-access.dto";

@Controller("admin/billing")
@UseGuards(AuthGuard("jwt"), AdminGuard)
export class AdminBillingOverviewController {
  constructor(private readonly billingService: BillingService) {}

  @Get()
  getOverview(@Query() query: AdminBillingQueryDto) {
    return this.billingService.getAdminBilling({
      page: query.page,
      pageSize: query.pageSize,
      search: query.search?.trim() || undefined,
      status: query.status,
      plan: query.plan,
      billingInterval: query.billingInterval,
      accessSource: query.accessSource,
    });
  }

  @Get("cakto/webhooks")
  listCaktoWebhooks(@Query() query: AdminCaktoWebhookQueryDto) {
    return this.billingService.listAdminCaktoWebhooks(query);
  }

  @Post("users/:userId/manual-access")
  grantManualAccess(
    @Request() request: { user: { id: string } },
    @Param("userId") userId: string,
    @Body() dto: AdminBillingManualAccessDto,
  ) {
    return this.billingService.grantManualAccess({
      userId,
      adminUserId: request.user.id,
      plan: dto.plan,
      mode: dto.mode,
      endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
      reason: dto.reason,
    });
  }

  @Patch("users/:userId/manual-access")
  updateManualAccess(
    @Request() request: { user: { id: string } },
    @Param("userId") userId: string,
    @Body() dto: AdminBillingManualAccessDto,
  ) {
    return this.billingService.updateManualAccess({
      userId,
      adminUserId: request.user.id,
      plan: dto.plan,
      mode: dto.mode,
      endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
      reason: dto.reason,
    });
  }

  @Delete("users/:userId/manual-access")
  revokeManualAccess(
    @Request() request: { user: { id: string } },
    @Param("userId") userId: string,
    @Body() dto: AdminBillingManualAccessRevokeDto,
  ) {
    return this.billingService.revokeManualAccess({
      userId,
      adminUserId: request.user.id,
      reason: dto.reason,
    });
  }
}
