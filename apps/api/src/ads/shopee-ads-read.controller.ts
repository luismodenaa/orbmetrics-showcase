import { Controller, Get, Query, Request, UseGuards } from "@nestjs/common";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { JwtAuthGuard } from "../auth/auth.guard";
import { RequiresBillingFeature } from "../common/billing-feature.decorator";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions } from "../common/permissions.decorator";
import {
  ShopeeAdsAccountQueryDto,
  ShopeeAdsBudgetQueryDto,
  ShopeeAdsDeletedItemsQueryDto,
  ShopeeAdsKeywordQueryDto,
  ShopeeAdsRoiQueryDto,
} from "./dto/shopee-ads-read.dto";
import { ShopeeAdsReadService } from "./shopee-ads-read.service";

interface AdsAuthenticatedRequest {
  user: { id: string; ownerId?: string };
}

@Controller("dashboard/ads/shopee")
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequiresBillingFeature(BILLING_FEATURES.ADS_ADVANCED)
@Permissions({ screen: "ads.overview", access: "read" })
export class ShopeeAdsReadController {
  constructor(private readonly readService: ShopeeAdsReadService) {}

  @Get("account-state")
  accountState(
    @Request() req: AdsAuthenticatedRequest,
    @Query() dto: ShopeeAdsAccountQueryDto,
  ) {
    return this.readService.getAccountState(
      this.ownerId(req),
      dto.marketplaceAccountId,
    );
  }

  @Get("gmv-max/eligibility")
  eligibility(
    @Request() req: AdsAuthenticatedRequest,
    @Query() dto: ShopeeAdsAccountQueryDto,
  ) {
    return this.readService.getEligibility(
      this.ownerId(req),
      dto.marketplaceAccountId,
    );
  }

  @Get("gmv-max/deleted-items")
  deletedItems(
    @Request() req: AdsAuthenticatedRequest,
    @Query() dto: ShopeeAdsDeletedItemsQueryDto,
  ) {
    return this.readService.listDeletedItems(this.ownerId(req), dto);
  }

  @Get("recommendations/items")
  recommendedItems(
    @Request() req: AdsAuthenticatedRequest,
    @Query() dto: ShopeeAdsAccountQueryDto,
  ) {
    return this.readService.getRecommendedItems(
      this.ownerId(req),
      dto.marketplaceAccountId,
    );
  }

  @Get("recommendations/keywords")
  recommendedKeywords(
    @Request() req: AdsAuthenticatedRequest,
    @Query() dto: ShopeeAdsKeywordQueryDto,
  ) {
    return this.readService.getRecommendedKeywords(this.ownerId(req), dto);
  }

  @Get("planning/budget-suggestion")
  budgetSuggestion(
    @Request() req: AdsAuthenticatedRequest,
    @Query() dto: ShopeeAdsBudgetQueryDto,
  ) {
    return this.readService.getBudgetSuggestion(this.ownerId(req), dto);
  }

  @Get("planning/roi-target")
  roiTarget(
    @Request() req: AdsAuthenticatedRequest,
    @Query() dto: ShopeeAdsRoiQueryDto,
  ) {
    return this.readService.getRecommendedRoiTarget(this.ownerId(req), dto);
  }

  private ownerId(req: AdsAuthenticatedRequest): string {
    return req.user.ownerId ?? req.user.id;
  }
}
