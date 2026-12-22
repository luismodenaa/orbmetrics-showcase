import { Module } from "@nestjs/common";
import { MarketplaceAccountsModule } from "../marketplace-accounts/marketplace-accounts.module";
import { OrdersModule } from "../orders/orders.module";
import { SnapshotsModule } from "../snapshots/snapshots.module";
import { FinancialRecurrenceGenerationService } from "./financial-recurrence-generation.service";
import { FinancialOverviewQuery } from "./financial-overview.query";
import { FinancialRepository } from "./financial.repository";
import { FinancialService } from "./financial.service";
import { FinancialStatementSnapshotRepository } from "./financial-statement-snapshot.repository";
import { FinancialStatementSnapshotService } from "./financial-statement-snapshot.service";

@Module({
  imports: [MarketplaceAccountsModule, OrdersModule, SnapshotsModule],
  providers: [
    FinancialRepository,
    FinancialService,
    FinancialStatementSnapshotRepository,
    FinancialStatementSnapshotService,
    FinancialRecurrenceGenerationService,
    FinancialOverviewQuery,
  ],
  exports: [
    FinancialRepository,
    FinancialService,
    FinancialStatementSnapshotRepository,
    FinancialStatementSnapshotService,
    FinancialRecurrenceGenerationService,
    FinancialOverviewQuery,
  ],
})
export class FinancialModule {}
