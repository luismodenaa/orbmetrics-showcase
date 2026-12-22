import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import { JwtAuthGuard } from "../auth/auth.guard";
import { PermissionGuard } from "../common/permission.guard";
import { Permissions } from "../common/permissions.decorator";
import { RequiresBillingFeature } from "../common/billing-feature.decorator";
import {
  MarketplaceAccountService,
  MarketplaceAccountScopeService,
  PromotionAttributionService,
  PromotionMutationQueryService,
  PromotionsService,
} from "@orbmetrics/core";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { CreateCampaignDto } from "./dto/create-campaign.dto";
import { UpdateCampaignDto } from "./dto/update-campaign.dto";
import {
  AddPromotionItemDto,
  UpdatePromotionItemDto,
} from "./dto/promotion-item.dto";
import { DuplicateCampaignDto } from "./dto/duplicate-campaign.dto";
import { ParticipateCampaignDto } from "./dto/participate-campaign.dto";
import { PosthogService } from "../posthog/posthog.service";
import { POSTHOG_API_EVENTS } from "../posthog/posthog-events";
import { PromotionMutationEnqueueService } from "./promotion-mutation-enqueue.service";
import { FilterPromotionsDto } from "./dto/filter-promotions.dto";
import {
  FilterPromotionMutationsDto,
  PromotionMutationDetailQueryDto,
} from "./dto/promotion-mutation-query.dto";

type PromotionsAuthenticatedRequest = {
  user: {
    id: string;
    ownerId?: string | null;
  };
};

/**
 * Controlador HTTP para o módulo de promoções.
 *
 * Todos os endpoints requerem autenticação JWT.
 * O `marketplaceAccountId` é sempre validado contra o usuário autenticado —
 * o seller só pode operar sobre contas que lhe pertencem.
 */
@Controller("promotions")
@UseGuards(JwtAuthGuard, PermissionGuard)
@RequiresBillingFeature(BILLING_FEATURES.PROMOTIONS_CAMPAIGNS)
export class PromotionsController {
  constructor(
    private readonly promotionsService: PromotionsService,
    private readonly accountService: MarketplaceAccountService,
    private readonly accountScopeService: MarketplaceAccountScopeService,
    private readonly posthogService: PosthogService,
    private readonly promotionMutationEnqueueService: PromotionMutationEnqueueService,
    private readonly promotionAttributionService: PromotionAttributionService,
    private readonly promotionMutationQueryService: PromotionMutationQueryService,
  ) {}

  /** GET /promotions — lista promoções consolidadas do escopo hierárquico. */
  @Get()
  @Permissions({ screen: "management.promotions", access: "read" })
  async list(@Request() req: any, @Query() query: FilterPromotionsDto) {
    const userId = req.user.ownerId ?? req.user.id;
    const accountIds = await this.accountScopeService.resolve(userId, {
      companyId: query.companyId,
      marketplace: query.marketplace,
      marketplaceAccountId: query.marketplaceAccountId ?? query.accountId,
    });
    return this.promotionsService.listPromotionsForAccounts(accountIds);
  }

  /** GET /promotions/mutations — acompanha criações e participações assíncronas. */
  @Get("mutations")
  @Permissions({ screen: "management.promotions", access: "read" })
  async listMutations(
    @Request() req: PromotionsAuthenticatedRequest,
    @Query() query: FilterPromotionMutationsDto,
  ) {
    const ownerId = req.user.ownerId ?? req.user.id;
    const marketplaceAccountIds = await this.accountScopeService.resolve(ownerId, {
      companyId: query.companyId,
      marketplace: query.marketplace,
      marketplaceAccountId:
        query.marketplaceAccountId ?? query.accountId,
    });

    return this.promotionMutationQueryService.listForScope({
      ownerId,
      currentUserId: req.user.id,
      marketplaceAccountIds,
    });
  }

  /** GET /promotions/mutations/:requestId — detalhe seguro por item. */
  @Get("mutations/:requestId")
  @Permissions({ screen: "management.promotions", access: "read" })
  async getMutationDetail(
    @Request() req: PromotionsAuthenticatedRequest,
    @Param("requestId") requestId: string,
    @Query() query: PromotionMutationDetailQueryDto,
  ) {
    const ownerId = req.user.ownerId ?? req.user.id;
    const marketplaceAccountIds = await this.accountScopeService.resolve(ownerId, {
      companyId: query.companyId,
      marketplace: query.marketplace,
      marketplaceAccountId:
        query.marketplaceAccountId ?? query.accountId,
    });

    return this.promotionMutationQueryService.getDetail({
      requestId,
      ownerId,
      currentUserId: req.user.id,
      marketplaceAccountIds,
      query: {
        itemStatus: query.itemStatus,
        search: query.q,
        page: query.page,
        pageSize: query.pageSize,
      },
    });
  }

  /** GET /promotions/items/catalog?accountId=xxx&q=... */
  @Get("items/catalog")
  @Permissions({ screen: "management.promotions", access: "read" })
  async listCampaignCandidates(
    @Request() req: any,
    @Query("accountId") accountId: string,
    @Query("q") search?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("onlyWithCost") onlyWithCost?: string,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    await this.assertAccountOwnership(accountId, userId);
    return this.promotionsService.listCampaignCandidates(accountId, {
      search,
      page: page === undefined ? undefined : Number(page),
      pageSize: pageSize === undefined ? undefined : Number(pageSize),
      onlyWithCost: onlyWithCost === "true" || onlyWithCost === "1",
    });
  }

  /** GET /promotions/marketplace-fee-estimate?accountId=xxx */
  @Get("marketplace-fee-estimate")
  @Permissions({ screen: "management.promotions", access: "read" })
  async getMarketplaceFeeEstimate(
    @Request() req: any,
    @Query("accountId") accountId: string,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    await this.assertAccountOwnership(accountId, userId);
    return this.promotionsService.estimateMarketplaceFeeRate(
      accountId,
      req.user.timezone ?? "America/Sao_Paulo",
    );
  }

  /** GET /promotions/performance/overview?accountId=xxx&period=7d */
  @Get("performance/overview")
  @Permissions({ screen: "management.promotions", access: "read" })
  async getPerformanceOverview(
    @Request() req: any,
    @Query() query: FilterPromotionsDto,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    const marketplaceAccountIds = await this.accountScopeService.resolve(userId, {
      companyId: query.companyId,
      marketplace: query.marketplace,
      marketplaceAccountId: query.marketplaceAccountId ?? query.accountId,
    });
    return this.promotionAttributionService.getOverview({
      marketplaceAccountIds,
      period: query.period,
      dateFrom: query.dateFrom,
      dateTo: query.dateTo,
      timezone: req.user.timezone ?? "America/Sao_Paulo",
    });
  }

  /** GET /promotions/:id/performance?accountId=xxx */
  @Get(":id/performance")
  @Permissions({ screen: "management.promotions", access: "read" })
  async getPerformance(
    @Request() req: any,
    @Param("id") promotionId: string,
    @Query("accountId") accountId: string,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    await this.assertAccountOwnership(accountId, userId);
    return this.promotionAttributionService.getPerformance({
      marketplaceAccountId: accountId,
      promotionMlId: promotionId,
    });
  }

  /** GET /promotions/:id/items?accountId=xxx */
  @Get(":id/items")
  @Permissions({ screen: "management.promotions", access: "read" })
  async getItems(
    @Request() req: any,
    @Param("id") promotionId: string,
    @Query("accountId") accountId: string,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    await this.assertAccountOwnership(accountId, userId);
    return this.promotionsService.getPromotionWithItems(accountId, promotionId);
  }

  /** POST /promotions?accountId=xxx — cria nova SELLER_CAMPAIGN */
  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @Permissions({ screen: "management.promotions", access: "write" })
  async create(
    @Request() req: any,
    @Query("accountId") accountId: string,
    @Body() body: CreateCampaignDto,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    const account = await this.assertAccountOwnership(accountId, userId);
    const result = await this.promotionMutationEnqueueService.enqueue({
      ownerId: userId,
      requestedByUserId: req.user.id,
      marketplaceAccountId: accountId,
      marketplace: account.marketplace,
      operation: "CREATE",
      name: body.name,
      startDate: body.startDate,
      finishDate: body.finishDate,
      composerConfig: body.composerConfig ?? null,
      items: body.items,
    });

    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.promotionCampaignQueued,
      properties: {
        marketplace_account_id: accountId,
        promotion_mutation_request_id: result.requestId,
        queued_items: result.queuedItems,
      },
      groups: { marketplace_account: accountId },
    });

    return result;
  }

  /** PUT /promotions/:id?accountId=xxx — atualiza SELLER_CAMPAIGN */
  @Put(":id")
  @Permissions({ screen: "management.promotions", access: "write" })
  async update(
    @Request() req: any,
    @Param("id") promotionId: string,
    @Query("accountId") accountId: string,
    @Body() body: UpdateCampaignDto,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    await this.assertAccountOwnership(accountId, userId);
    return this.promotionsService.updateCampaign(accountId, promotionId, {
      name: body.name,
      startDate: body.startDate,
      finishDate: body.finishDate,
    });
  }

  /** DELETE /promotions/:id?accountId=xxx — exclui SELLER_CAMPAIGN */
  @Delete(":id")
  @Permissions({ screen: "management.promotions", access: "write" })
  async remove(
    @Request() req: any,
    @Param("id") promotionId: string,
    @Query("accountId") accountId: string,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    await this.assertAccountOwnership(accountId, userId);
    await this.promotionsService.deleteCampaign(accountId, promotionId);

    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.promotionCampaignDeleted,
      properties: { marketplace_account_id: accountId },
      groups: { marketplace_account: accountId },
    });

    return { deleted: true };
  }

  /** POST /promotions/:id/duplicate?accountId=xxx — duplica promoção */
  @Post(":id/duplicate")
  @HttpCode(HttpStatus.ACCEPTED)
  @Permissions({ screen: "management.promotions", access: "write" })
  async duplicate(
    @Request() req: any,
    @Param("id") sourceId: string,
    @Query("accountId") accountId: string,
    @Body() body: DuplicateCampaignDto,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    const account = await this.assertAccountOwnership(accountId, userId);
    const result = await this.promotionMutationEnqueueService.enqueue({
      ownerId: userId,
      requestedByUserId: req.user.id,
      marketplaceAccountId: accountId,
      marketplace: account.marketplace,
      operation: "DUPLICATE",
      sourcePromotionId: sourceId,
      name: body.name,
      startDate: body.startDate,
      finishDate: body.finishDate,
      composerConfig: body.composerConfig ?? null,
      items: body.items,
    });

    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.promotionCampaignDuplicateQueued,
      properties: {
        marketplace_account_id: accountId,
        source_promotion_id: sourceId,
        promotion_mutation_request_id: result.requestId,
        queued_items: result.queuedItems,
      },
      groups: { marketplace_account: accountId },
    });

    return result;
  }

  /** POST /promotions/:id/participate?accountId=xxx — participa de promoção nativa */
  @Post(":id/participate")
  @HttpCode(HttpStatus.ACCEPTED)
  @Permissions({ screen: "management.promotions", access: "write" })
  async participate(
    @Request() req: any,
    @Param("id") promotionId: string,
    @Query("accountId") accountId: string,
    @Body() body: ParticipateCampaignDto,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    const account = await this.assertAccountOwnership(accountId, userId);
    const result = await this.promotionMutationEnqueueService.enqueue({
      ownerId: userId,
      requestedByUserId: req.user.id,
      marketplaceAccountId: accountId,
      marketplace: account.marketplace,
      operation: "PARTICIPATE",
      sourcePromotionId: promotionId,
      campaignMlId: promotionId,
      campaignType: body.promotionType,
      name: body.name ?? promotionId,
      startDate: body.startDate ?? "",
      finishDate: body.finishDate ?? "",
      composerConfig: body.composerConfig ?? null,
      items: body.items,
    });

    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.promotionCampaignParticipationQueued,
      properties: {
        marketplace_account_id: accountId,
        promotion_id: promotionId,
        promotion_type: body.promotionType,
        promotion_mutation_request_id: result.requestId,
        queued_items: result.queuedItems,
      },
      groups: { marketplace_account: accountId },
    });

    return result;
  }

  /** POST /promotions/items/:mlItemId?accountId=xxx — adiciona item a uma promoção */
  @Post("items/:mlItemId")
  @Permissions({ screen: "management.promotions", access: "write" })
  async addItem(
    @Request() req: any,
    @Param("mlItemId") mlItemId: string,
    @Query("accountId") accountId: string,
    @Body() body: AddPromotionItemDto,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    await this.assertAccountOwnership(accountId, userId);
    const result = await this.promotionsService.addItem(accountId, mlItemId, {
      promotionId: body.promotionId,
      promotionType: body.promotionType,
      dealPrice: body.dealPrice,
      topDealPrice: body.topDealPrice,
      stock: body.stock,
      offerId: body.offerId,
    });

    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.promotionItemAdded,
      properties: {
        marketplace_account_id: accountId,
        promotion_id: body.promotionId,
        promotion_type: body.promotionType,
      },
      groups: { marketplace_account: accountId },
    });

    return result;
  }

  /** PUT /promotions/items/:mlItemId?accountId=xxx — atualiza item na promoção */
  @Put("items/:mlItemId")
  @Permissions({ screen: "management.promotions", access: "write" })
  async updateItem(
    @Request() req: any,
    @Param("mlItemId") mlItemId: string,
    @Query("accountId") accountId: string,
    @Body() body: UpdatePromotionItemDto,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    await this.assertAccountOwnership(accountId, userId);
    return this.promotionsService.updateItem(accountId, mlItemId, {
      promotionId: body.promotionId,
      promotionType: body.promotionType,
      dealPrice: body.dealPrice,
      topDealPrice: body.topDealPrice,
      removeLoyalty: body.removeLoyalty,
      stock: body.stock,
      offerId: body.offerId,
    });
  }

  /** PUT /promotions/items/:mlItemId/reapply?accountId=xxx — remove e adiciona novamente com novo preço */
  @Put("items/:mlItemId/reapply")
  @Permissions({ screen: "management.promotions", access: "write" })
  async reapplyItem(
    @Request() req: any,
    @Param("mlItemId") mlItemId: string,
    @Query("accountId") accountId: string,
    @Body() body: UpdatePromotionItemDto,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    await this.assertAccountOwnership(accountId, userId);
    const result = await this.promotionsService.reapplyItem(accountId, mlItemId, {
      promotionId: body.promotionId,
      promotionType: body.promotionType,
      dealPrice: body.dealPrice,
      topDealPrice: body.topDealPrice,
      removeLoyalty: body.removeLoyalty,
      stock: body.stock,
      offerId: body.offerId,
    });

    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.promotionItemReapplied,
      properties: {
        marketplace_account_id: accountId,
        promotion_id: body.promotionId,
        promotion_type: body.promotionType,
      },
      groups: { marketplace_account: accountId },
    });

    return result;
  }

  /** DELETE /promotions/items/:mlItemId?accountId=xxx&promotionId=xxx&type=xxx */
  @Delete("items/:mlItemId")
  @Permissions({ screen: "management.promotions", access: "write" })
  async removeItem(
    @Request() req: any,
    @Param("mlItemId") mlItemId: string,
    @Query("accountId") accountId: string,
    @Query("promotionId") promotionId: string,
    @Query("type") promotionType: string,
    @Query("offerId") offerId?: string,
  ) {
    const userId = req.user.ownerId ?? req.user.id;
    await this.assertAccountOwnership(accountId, userId);
    await this.promotionsService.removeItem(
      accountId,
      mlItemId,
      promotionId,
      promotionType,
      offerId,
    );

    this.posthogService.captureForUser({
      user: req.user,
      event: POSTHOG_API_EVENTS.promotionItemRemoved,
      properties: {
        marketplace_account_id: accountId,
        promotion_id: promotionId,
        promotion_type: promotionType,
      },
      groups: { marketplace_account: accountId },
    });

    return { deleted: true };
  }

  // ── Guard helper ────────────────────────────────────────────────────────────

  private async assertAccountOwnership(
    accountId: string,
    userId: string,
  ) {
    const account = await this.accountService.findById(accountId);
    if (!account || account.userId !== userId) {
      throw new ForbiddenException("Conta não encontrada ou acesso negado");
    }
    return account;
  }
}
