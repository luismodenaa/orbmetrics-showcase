import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseEnumPipe,
  Patch,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { type BillingAccess } from "@orbmetrics/core";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { AdsService } from "./ads.service";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions } from "../common/permissions.decorator";
import {
  DashboardPeriod,
  DASHBOARD_PERIOD_VALUES,
} from "@orbmetrics/core/dashboard-analytics/interfaces/i-dashboard.service";
import {
  UpdateAdsAccountGoalDto,
  UpdateAdsCampaignGoalDto,
} from "./dto/update-ads-goal.dto";
import { RequiresBillingFeature } from "../common/billing-feature.decorator";

type AdsAuthenticatedRequest = {
  user: {
    id: string;
    ownerId?: string | null;
    timezone?: string | null;
  };
  billingAccess?: BillingAccess;
};

@Controller("dashboard/ads")
@UseGuards(JwtAuthGuard, PermissionGuard)
export class AdsController {
  constructor(private readonly adsService: AdsService) {}

  @Get("live-cost")
  @RequiresBillingFeature(BILLING_FEATURES.ADS_BASIC)
  @Permissions({ screen: "ads.overview", access: "read" })
  liveCost(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.adsService.getLiveCost(userId, { companyId, marketplace, marketplaceAccountId });
  }

  @Get("overview")
  @RequiresBillingFeature(BILLING_FEATURES.ADS_BASIC)
  @Permissions({ screen: "ads.overview", access: "read" })
  overview(
    @Request() req: AdsAuthenticatedRequest,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query("period", new ParseEnumPipe(DASHBOARD_PERIOD_VALUES, { optional: true }))
    period?: DashboardPeriod,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    return this.adsService.getOverview(
      userId,
      { companyId, marketplace, period, timezone, dateFrom, dateTo, marketplaceAccountId },
      req.billingAccess?.accessPlan ?? "SCALE",
    );
  }

  @Get("goals")
  @RequiresBillingFeature(BILLING_FEATURES.ADS_ADVANCED)
  @Permissions({ screen: "ads.campaigns", access: "read" })
  goals(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.adsService.getGoals(userId, { companyId, marketplace, marketplaceAccountId });
  }

  @Patch("goals/account")
  @RequiresBillingFeature(BILLING_FEATURES.ADS_ADVANCED)
  @Permissions({ screen: "ads.campaigns", access: "write" })
  updateAccountGoal(
    @Request() req: any,
    @Body() dto: UpdateAdsAccountGoalDto,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.adsService.updateAccountGoal(userId, dto);
  }

  @Delete("goals/account")
  @RequiresBillingFeature(BILLING_FEATURES.ADS_ADVANCED)
  @HttpCode(204)
  @Permissions({ screen: "ads.campaigns", access: "write" })
  deleteAccountGoal(
    @Request() req: any,
    @Query("marketplaceAccountId") marketplaceAccountId: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.adsService.deleteAccountGoal(userId, marketplaceAccountId);
  }

  @Patch("goals/campaigns/:campaignId")
  @RequiresBillingFeature(BILLING_FEATURES.ADS_ADVANCED)
  @Permissions({ screen: "ads.campaigns", access: "write" })
  updateCampaignGoal(
    @Request() req: any,
    @Param("campaignId") campaignId: string,
    @Body() dto: UpdateAdsCampaignGoalDto,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.adsService.updateCampaignGoal(userId, campaignId, dto);
  }

  @Delete("goals/campaigns/:campaignId")
  @RequiresBillingFeature(BILLING_FEATURES.ADS_ADVANCED)
  @HttpCode(204)
  @Permissions({ screen: "ads.campaigns", access: "write" })
  deleteCampaignGoal(
    @Request() req: any,
    @Param("campaignId") campaignId: string,
    @Query("marketplaceAccountId") marketplaceAccountId: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.adsService.deleteCampaignGoal(userId, marketplaceAccountId, campaignId);
  }

  @Get("campaigns")
  @RequiresBillingFeature(BILLING_FEATURES.ADS_ADVANCED)
  @Permissions({ screen: "ads.campaigns", access: "read" })
  campaigns(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query("period", new ParseEnumPipe(DASHBOARD_PERIOD_VALUES, { optional: true }))
    period?: DashboardPeriod,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    return this.adsService.getCampaigns(userId, { companyId, marketplace, period, timezone, dateFrom, dateTo, marketplaceAccountId });
  }

  @Get("campaigns/:campaignId")
  @RequiresBillingFeature(BILLING_FEATURES.ADS_ADVANCED)
  @Permissions({ screen: "ads.campaignDetail", access: "read" })
  campaignDetail(
    @Request() req: any,
    @Param("campaignId") campaignId: string,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query("period", new ParseEnumPipe(DASHBOARD_PERIOD_VALUES, { optional: true }))
    period?: DashboardPeriod,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    return this.adsService.getCampaignDetail(userId, campaignId, { companyId, marketplace, period, timezone, dateFrom, dateTo, marketplaceAccountId });
  }

  @Get("items")
  @RequiresBillingFeature(BILLING_FEATURES.ADS_ADVANCED)
  @Permissions({ screen: "ads.items", access: "read" })
  items(
    @Request() req: any,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query("period", new ParseEnumPipe(DASHBOARD_PERIOD_VALUES, { optional: true }))
    period?: DashboardPeriod,
    @Query("dateFrom") dateFrom?: string,
    @Query("dateTo") dateTo?: string,
    @Query("campaignId") campaignId?: string,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ) {
    const userId: string = req.user.ownerId ?? req.user.id;
    const timezone: string = req.user.timezone ?? "America/Sao_Paulo";
    return this.adsService.getItems(userId, { companyId, marketplace, period, timezone, dateFrom, dateTo, campaignId, marketplaceAccountId });
  }
}
