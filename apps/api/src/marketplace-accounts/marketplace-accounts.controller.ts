import {
  Body,
  Controller,
  Get,
  Delete,
  Patch,
  Post,
  Param,
  Query,
  ParseEnumPipe,
  Request,
  UseGuards,
  HttpCode,
  Inject,
} from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { JwtAuthGuard } from "../auth/auth.guard";
import { OwnerGuard } from "../common/owner.guard";
import { PermissionGuard } from "../common/permission.guard";
import {
  Permissions,
  type PermissionRequirement,
} from "../common/permissions.decorator";
import {
  IMarketplaceAccountActionService,
  MARKETPLACE_ACCOUNT_ACTION_SERVICE,
  MarketplaceAccountService,
} from "@orbmetrics/core";
import type { SyncStatusRow, SellerReputationRow } from "@orbmetrics/core";
import { Marketplace, type MarketplaceAccount } from "@prisma/client";
import { UpdateMarketplaceAccountTaxConfigDto } from "./dto/update-marketplace-account-tax-config.dto";
import {
  MarketplaceAccountResponseDto,
  toMarketplaceAccountResponseDto,
} from "./dto/marketplace-account-response.dto";
import { MarketplaceAccountSetupService } from "./marketplace-account-setup.service";

const ACCOUNT_SCOPE_READ_PERMISSIONS: PermissionRequirement[] = [
  { screen: "dashboard.overview", access: "read" },
  { screen: "sales.orders", access: "read" },
  { screen: "sales.analysis", access: "read" },
  { screen: "sales.abc", access: "read" },
  { screen: "products.catalog", access: "read" },
  { screen: "management.promotions", access: "read" },
  { screen: "ads.overview", access: "read" },
  { screen: "ads.campaigns", access: "read" },
  { screen: "ads.campaignDetail", access: "read" },
  { screen: "ads.items", access: "read" },
  { screen: "ads.positioning", access: "read" },
  { screen: "financial.entries", access: "read" },
  { screen: "financial.categories", access: "read" },
  { screen: "financial.dre", access: "read" },
];

@Controller("marketplace-accounts")
@UseGuards(JwtAuthGuard)
export class MarketplaceAccountsController {
  constructor(
    private readonly marketplaceAccountService: MarketplaceAccountService,
    @Inject(MARKETPLACE_ACCOUNT_ACTION_SERVICE)
    private readonly marketplaceAccountActionService: IMarketplaceAccountActionService,
    private readonly marketplaceAccountSetupService: MarketplaceAccountSetupService,
  ) {}

  /**
   * POST /marketplace-accounts/:id/action-required/validate
   * Valida se o marketplace já liberou a conta e remove o bloqueio.
   * A retomada fica a cargo dos schedulers normais; este endpoint não enfileira jobs.
   */
  @Post(":id/action-required/validate")
  @UseGuards(OwnerGuard)
  async validateRequiredAction(
    @Request() req,
    @Param("id") accountId: string,
  ): Promise<MarketplaceAccountResponseDto> {
    const account = await this.marketplaceAccountActionService.validateAndRelease(
      req.user.id,
      accountId,
    );
    return toMarketplaceAccountResponseDto(account);
  }

  /**
   * GET /marketplace-accounts
   * Lista todas as contas conectadas do usuário (ativas e inativas).
   */
  @Get()
  @UseGuards(PermissionGuard)
  @Permissions(ACCOUNT_SCOPE_READ_PERMISSIONS)
  async getAccounts(
    @Request() req,
  ): Promise<MarketplaceAccountResponseDto[]> {
    const userId: string = req.user.ownerId ?? req.user.id;
    const accounts = await this.marketplaceAccountService.findAllWithHealthCheck(
      userId,
    );
    return accounts.map(toMarketplaceAccountResponseDto);
  }

  /**
   * GET /marketplace-accounts/sync-status
   * Retorna o status e progresso do sync para cada conta conectada.
   */
  @Get("sync-status")
  @SkipThrottle({ short: true, medium: true, long: true })
  @UseGuards(PermissionGuard)
  @Permissions(ACCOUNT_SCOPE_READ_PERMISSIONS)
  getSyncStatus(@Request() req): Promise<SyncStatusRow[]> {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.marketplaceAccountService.getSyncStatusByUserId(userId);
  }

  /**
   * GET /marketplace-accounts/reputation
   * Retorna dados de reputação das contas conectadas.
   */
  @Get("reputation")
  @SkipThrottle({ short: true, medium: true, long: true })
  @UseGuards(PermissionGuard)
  @Permissions({ screen: "dashboard.overview", access: "read" })
  getReputation(
    @Request() req,
    @Query("companyId") companyId?: string,
    @Query("marketplace", new ParseEnumPipe(Marketplace, { optional: true }))
    marketplace?: Marketplace,
    @Query("marketplaceAccountId") marketplaceAccountId?: string,
  ): Promise<SellerReputationRow[]> {
    const userId: string = req.user.ownerId ?? req.user.id;
    return this.marketplaceAccountService.getReputationByUserId(
      userId,
      companyId,
      marketplace,
      marketplaceAccountId,
    );
  }

  /**
   * DELETE /marketplace-accounts/:id
   * Desconecta uma conta específica (soft-delete: isActive = false).
   */
  @Delete(":id")
  @HttpCode(204)
  @UseGuards(OwnerGuard)
  disconnectAccount(
    @Request() req,
    @Param("id") accountId: string,
  ): Promise<void> {
    return this.marketplaceAccountService.disconnectMarketplace(
      req.user.id,
      accountId,
    );
  }

  /**
   * PATCH /marketplace-accounts/:id/tax-config
   * Atualiza a configuração fiscal da conta conectada.
   */
  @Patch(":id/tax-config")
  @UseGuards(OwnerGuard)
  async updateTaxConfig(
    @Request() req,
    @Param("id") accountId: string,
    @Body() dto: UpdateMarketplaceAccountTaxConfigDto,
  ): Promise<MarketplaceAccountResponseDto> {
    const account = await this.marketplaceAccountSetupService.updateTaxConfiguration(
      req.user.id,
      accountId,
      dto,
    );
    return toMarketplaceAccountResponseDto(account);
  }
}
