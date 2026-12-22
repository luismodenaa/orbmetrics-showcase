import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  MarketplaceAccount,
  MarketplaceAccountActionRequiredReason,
  NotificationType,
} from "@prisma/client";
import { IntegrationsService } from "../integrations/integrations.service";
import { classifyMarketplaceFailureFromUnknown } from "../integrations/marketplace-failure-classifier";
import { NotificationService } from "../notifications/notification.service";
import { UsersService } from "../users/users.service";
import { MarketplaceAccountRepository } from "./marketplace-account.repository";
import { buildShopeeSellerRegistrationRequiredEmail } from "./marketplace-account-action-email.builder";
import { IMarketplaceAccountActionService } from "./interfaces/i-marketplace-account-action.service";

@Injectable()
export class MarketplaceAccountActionService
  implements IMarketplaceAccountActionService
{
  private readonly logger = new Logger(MarketplaceAccountActionService.name);

  constructor(
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly integrationsService: IntegrationsService,
    private readonly notificationService: NotificationService,
    private readonly usersService: UsersService,
  ) {}

  async requireAction(
    marketplaceAccountId: string,
    reason: MarketplaceAccountActionRequiredReason,
  ): Promise<void> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) return;

    const markedAccount = await this.accountRepository.markActionRequired({
      marketplaceAccountId,
      reason,
      actionRequiredAt: account.actionRequiredAt ?? new Date(),
      previousSyncStatus:
        account.actionRequiredPreviousSyncStatus ?? account.syncStatus,
    });

    try {
      const notificationCreated = await this.notificationService.createOnce(
        account.userId,
        NotificationType.MARKETPLACE_ACTION_REQUIRED,
        "Finalize seu cadastro de vendedor na Shopee",
        "A Shopee ainda não liberou pedidos e anúncios. Conclua o cadastro no Seller Center e valide novamente na OrbMetrics.",
        `marketplace-action:${marketplaceAccountId}:${reason}:${markedAccount.actionRequiredOccurrence}`,
        {
          marketplace: account.marketplace,
          marketplaceAccountId,
          actionRequiredReason: reason,
          actionUrl: "/dashboard/marketplaces",
        },
      );

      if (!notificationCreated) return;

      const user = await this.usersService.findById(account.userId);
      if (!user?.email || !user.emailVerifiedAt) return;

      const email = buildShopeeSellerRegistrationRequiredEmail({
        userName: user.name,
        sellerName: account.sellerName,
      });
      await this.notificationService.sendEmail(
        user.email,
        email.subject,
        email.html,
        "noreply",
        "suporte",
      );
    } catch (error) {
      this.logger.warn(
        `Conta ${marketplaceAccountId} pausada, mas a notificação ao usuário falhou: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async validateAndRelease(
    userId: string,
    marketplaceAccountId: string,
  ): Promise<MarketplaceAccount> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account || account.userId !== userId) {
      throw new NotFoundException("Conta conectada não encontrada");
    }
    if (!account.isActive) {
      throw new ConflictException("A conta está desconectada");
    }
    if (!account.actionRequiredReason) {
      return account;
    }

    const integration = this.integrationsService.resolve(account.marketplace);

    try {
      const accessToken = await integration.getValidToken(account.id);
      await integration.searchItemsPage(
        accessToken,
        account.externalId,
        "active",
        0,
        "last_updated_desc",
        account.id,
      );
    } catch (error) {
      const resolution = classifyMarketplaceFailureFromUnknown(
        account.marketplace,
        error,
      );
      if (resolution.category === "account_action_required") {
        throw new ConflictException(
          "A Shopee ainda não liberou o acesso. Finalize o Cadastro do Vendedor no Seller Center e tente novamente.",
        );
      }
      throw new ServiceUnavailableException(
        "Não foi possível validar a liberação agora. Tente novamente em alguns minutos.",
      );
    }

    const restoredSyncStatus = this.restoreSyncStatus(account);
    return this.accountRepository.clearActionRequired({
      marketplaceAccountId,
      reason: account.actionRequiredReason,
      restoredSyncStatus,
    });
  }

  private restoreSyncStatus(account: MarketplaceAccount): string {
    const previous = account.actionRequiredPreviousSyncStatus;
    if (previous === "syncing" || previous === "action_required") {
      return "pending";
    }
    return previous ?? (account.lastSyncAt ? "completed" : "pending");
  }
}
