import { Module } from "@nestjs/common";
import { SnapshotRepository } from "./snapshot.repository";
import { AdsSnapshotRepository } from "./ads-snapshot.repository";
import { SnapshotService } from "./snapshot.service";
import { RevenueAwardAggregateRepository } from "./revenue-award-aggregate.repository";
import { RevenueAwardsService } from "./revenue-awards.service";
import { PrismaModule } from "../prisma/prisma.module";
import { OrdersModule } from "../orders/orders.module";
import { ItemsModule } from "../items/items.module";
import { MarketplaceAccountsModule } from "../marketplace-accounts/marketplace-accounts.module";
import { IntegrationsModule } from "../integrations/integrations.module";
import { UsersModule } from "../users/users.module";
import { PostPurchaseModule } from "../post-purchase/post-purchase.module";
import { FinancialStatementSnapshotRepository } from "../financial/financial-statement-snapshot.repository";

@Module({
  imports: [
    PrismaModule,
    OrdersModule,
    ItemsModule,
    MarketplaceAccountsModule,
    IntegrationsModule,
    UsersModule,
    PostPurchaseModule,
  ],
  providers: [
    SnapshotRepository,
    AdsSnapshotRepository,
    SnapshotService,
    RevenueAwardAggregateRepository,
    RevenueAwardsService,
    FinancialStatementSnapshotRepository,
  ],
  exports: [
    SnapshotService,
    SnapshotRepository,
    AdsSnapshotRepository,
    RevenueAwardAggregateRepository,
    RevenueAwardsService,
  ],
})
export class SnapshotsModule {}
