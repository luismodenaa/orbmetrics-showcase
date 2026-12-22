import { Module } from "@nestjs/common";
import { PrismaModule } from "../prisma/prisma.module";
import { NotificationsModule } from "../notifications/notifications.module";
import { OrdersModule } from "../orders/orders.module";
import { SnapshotsModule } from "../snapshots/snapshots.module";
import { MarketplaceAccountsModule } from "../marketplace-accounts/marketplace-accounts.module";
import { UsersModule } from "../users/users.module";
import { UserPreferencesModule } from "../users/user-preferences.module";
import { SalesDigestService } from "./sales-digest.service";
import { SalesDigestReportRepository } from "./sales-digest-report.repository";
import { WebPushModule } from "../web-push/web-push.module";

@Module({
  imports: [
    PrismaModule,
    MarketplaceAccountsModule,
    SnapshotsModule,
    OrdersModule,
    NotificationsModule,
    UsersModule,
    UserPreferencesModule,
    WebPushModule,
  ],
  providers: [SalesDigestService, SalesDigestReportRepository],
  exports: [SalesDigestService, SalesDigestReportRepository],
})
export class SalesDigestModule {}
