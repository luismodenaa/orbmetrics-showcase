import { Module } from "@nestjs/common";
import { ItemRepository } from "./item.repository";
import { ItemService } from "./item.service";
import { MarketplaceAccountsModule } from "../marketplace-accounts/marketplace-accounts.module";
import { IntegrationsModule } from "../integrations/integrations.module";
import { FinancialStatementSnapshotRepository } from "../financial/financial-statement-snapshot.repository";

@Module({
  imports: [MarketplaceAccountsModule, IntegrationsModule],
  providers: [ItemRepository, ItemService, FinancialStatementSnapshotRepository],
  exports: [ItemRepository, ItemService],
})
export class ItemsModule {}
