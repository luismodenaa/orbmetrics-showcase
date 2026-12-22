import { Module } from "@nestjs/common";
import { AdsCampaignDetailQuery } from "../ads-analytics/queries/ads-campaign-detail.query";
import { AdsCampaignsQuery } from "../ads-analytics/queries/ads-campaigns.query";
import { AdsItemsQuery } from "../ads-analytics/queries/ads-items.query";
import { AdsOverviewQuery } from "../ads-analytics/queries/ads-overview.query";
import { AdsGoalRepository } from "../ads-goals/ads-goal.repository";
import { FinancialRecurrenceGenerationService } from "../financial/financial-recurrence-generation.service";
import { FinancialStatementSnapshotRepository } from "../financial/financial-statement-snapshot.repository";
import { FinancialStatementSnapshotService } from "../financial/financial-statement-snapshot.service";
import { FinancialRepository } from "../financial/financial.repository";
import { FinancialService } from "../financial/financial.service";
import { ItemRepository } from "../items/item.repository";
import { CompanyRepository } from "../marketplace-accounts/company.repository";
import { MarketplaceAccountRepository } from "../marketplace-accounts/marketplace-account.repository";
import { MarketplaceAccountScopeService } from "../marketplace-accounts/marketplace-account-scope.service";
import { MarketplaceAccountTaxService } from "../marketplace-accounts/marketplace-account-tax.service";
import { OrderCostsQuery } from "../orders/order-costs.query";
import { OrderRepository } from "../orders/order.repository";
import { OrderQuotaRepository } from "../order-quota/order-quota.repository";
import { AdsSnapshotRepository } from "../snapshots/ads-snapshot.repository";
import { SnapshotRepository } from "../snapshots/snapshot.repository";
import { McpSnapshotRepository } from "./repositories/mcp-snapshot.repository";
import { CustomerMcpModule } from "./customer-mcp.module";
import { MCP_SALES_SNAPSHOT_REPOSITORY } from "./interfaces/i-mcp-sales-snapshot.repository";
import { MCP_TOOL_SERVICE } from "./interfaces/mcp-tool.types";
import { McpSalesSnapshotRepository } from "./repositories/mcp-sales-snapshot.repository";
import { McpAdsReadService } from "./services/mcp-ads-read.service";
import { McpFinancialReadService } from "./services/mcp-financial-read.service";
import { McpSalesReadService } from "./services/mcp-sales-read.service";
import { McpToolService } from "./services/mcp-tool.service";

/**
 * Lean composition of the read path used by the MCP process. It lists only
 * Prisma-backed repositories and Query Objects: no cache, queue, scheduler or
 * marketplace integration (and therefore no Redis) is reachable from here.
 */
@Module({
  imports: [CustomerMcpModule],
  providers: [
    // Same token the canonical Ads/financial Query Objects inject, backed by persisted cost estimates.
    McpSnapshotRepository,
    { provide: SnapshotRepository, useExisting: McpSnapshotRepository },
    AdsSnapshotRepository,
    AdsGoalRepository,
    ItemRepository,
    // OrderRepository exige o repositório do livro-razão por DI; o MCP é somente leitura e nunca chama upsert.
    OrderQuotaRepository,
    OrderRepository,
    OrderCostsQuery,
    MarketplaceAccountRepository,
    CompanyRepository,
    MarketplaceAccountScopeService,
    MarketplaceAccountTaxService,
    FinancialRepository,
    FinancialStatementSnapshotRepository,
    FinancialStatementSnapshotService,
    FinancialRecurrenceGenerationService,
    FinancialService,
    McpSalesSnapshotRepository,
    { provide: MCP_SALES_SNAPSHOT_REPOSITORY, useExisting: McpSalesSnapshotRepository },
    AdsOverviewQuery,
    AdsCampaignsQuery,
    AdsCampaignDetailQuery,
    AdsItemsQuery,
    McpSalesReadService,
    McpAdsReadService,
    McpFinancialReadService,
    McpToolService,
    { provide: MCP_TOOL_SERVICE, useExisting: McpToolService },
  ],
  exports: [MCP_TOOL_SERVICE],
})
export class CustomerMcpToolsModule {}
