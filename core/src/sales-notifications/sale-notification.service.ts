import { Injectable } from "@nestjs/common";
import { MarketplaceAccountRepository } from "../marketplace-accounts/marketplace-account.repository";
import { NotificationService } from "../notifications/notification.service";
import { OrderService } from "../orders/order.service";
import { UserPreferencesRepository } from "../users/user-preferences.repository";
import { WebPushRepository } from "../web-push/web-push.repository";
import type {
  ConfirmedSaleNotificationInput,
  ISaleNotificationService,
} from "./interfaces/i-sale-notification.service";
import { buildSaleNotificationCopy } from "./sale-notification-copy";

@Injectable()
export class SaleNotificationService implements ISaleNotificationService {
  constructor(
    private readonly marketplaceAccountRepository: MarketplaceAccountRepository,
    private readonly orderService: OrderService,
    private readonly preferencesRepository: UserPreferencesRepository,
    private readonly webPushRepository: WebPushRepository,
    private readonly notificationService: NotificationService,
  ) {}

  async notifyConfirmedSale(
    input: ConfirmedSaleNotificationInput,
  ): Promise<boolean> {
    if (process.env.WEB_PUSH_ENABLED !== "true") return false;
    const account = await this.marketplaceAccountRepository.findById(
      input.marketplaceAccountId,
    );
    if (!account?.isActive || account.userId !== input.userId) return false;
    const preferences =
      await this.preferencesRepository.findNotificationPreferencesByUserId(
        input.userId,
      );
    if (preferences?.salePushNotificationsEnabled === false) return false;
    if (!(await this.webPushRepository.hasActiveSubscription(input.userId))) {
      return false;
    }
    const dedupeKey =
      `sale-confirmed:${input.marketplaceAccountId}:${input.externalOrderId}`;
    if (
      await this.notificationService.existsByDedupe(
        input.userId,
        "SALE_CONFIRMED",
        dedupeKey,
      )
    ) {
      return false;
    }

    const profitability = await this.orderService.getSaleProfitability(
      input.userId,
      input.marketplaceAccountId,
      input.externalOrderId,
    );
    if (!profitability) return false;

    const copy = buildSaleNotificationCopy(
      profitability,
      preferences?.notificationTone ?? "SERIOUS",
      preferences?.saleNotificationValue ?? "GROSS_AMOUNT",
    );
    return this.notificationService.createPushOnlyOnce(
      input.userId,
      "SALE_CONFIRMED",
      copy.title,
      copy.body,
      dedupeKey,
      { actionUrl: "/dashboard/vendas" },
    );
  }
}
