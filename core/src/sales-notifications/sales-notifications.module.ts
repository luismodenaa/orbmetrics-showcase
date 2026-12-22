import { Module } from "@nestjs/common";
import { NotificationsModule } from "../notifications/notifications.module";
import { MarketplaceAccountsModule } from "../marketplace-accounts/marketplace-accounts.module";
import { OrdersModule } from "../orders/orders.module";
import { UserPreferencesModule } from "../users/user-preferences.module";
import { WebPushModule } from "../web-push/web-push.module";
import { SaleNotificationService } from "./sale-notification.service";

@Module({
  imports: [
    NotificationsModule,
    MarketplaceAccountsModule,
    OrdersModule,
    UserPreferencesModule,
    WebPushModule,
  ],
  providers: [SaleNotificationService],
  exports: [SaleNotificationService],
})
export class SalesNotificationsModule {}
