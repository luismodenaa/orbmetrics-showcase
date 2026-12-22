import { Injectable, Logger } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import {
  CacheService,
  type IMarketplaceIntegration,
  IntegrationsService,
  ItemRepository,
  MarketplaceAccountRepository,
  ShippingCostMonitoringService,
  SnapshotService,
  type NormalizedItem,
} from "@orbmetrics/core";

@Injectable()
export class ItemsSyncService {
  private readonly logger = new Logger(ItemsSyncService.name);
  private static readonly INCREMENTAL_PAGE_LIMIT = 100;
  private static readonly INCREMENTAL_MAX_PAGES = 5;
  private static readonly INCREMENTAL_FULLY_KNOWN_PAGE_LIMIT = 2;

  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly itemRepository: ItemRepository,
    private readonly cacheService: CacheService,
    private readonly snapshotService: SnapshotService,
    private readonly shippingCostMonitoringService: ShippingCostMonitoringService,
  ) {}

  async syncSingleItem(
    marketplaceAccountId: string,
    marketplace: Marketplace,
    itemId: string,
    triggerSource: "items_refresh" | "webhook" = "webhook",
  ): Promise<{ userId: string } | null> {
    const integration = this.integrationsService.resolve(marketplace);
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) return null;

    const token = await integration.getValidToken(marketplaceAccountId);
    const normalizedItem = await integration.getSingleItem(
      token,
      itemId,
      marketplaceAccountId,
    );

    await this.itemRepository.upsert({
      externalId: normalizedItem.externalId,
      marketplace,
      marketplaceAccountId,
      userId: account.userId,
      title: normalizedItem.title,
      price: normalizedItem.price,
      currencyId: normalizedItem.currencyId,
      status: normalizedItem.status,
      thumbnail: normalizedItem.thumbnail,
      categoryId: normalizedItem.categoryId,
      permalink: normalizedItem.permalink,
      availableQty: normalizedItem.availableQty,
      soldQty: normalizedItem.soldQty,
      visits: normalizedItem.visits,
      healthScore: normalizedItem.healthScore,
      sku: normalizedItem.sku,
      variations: normalizedItem.variations,
    });
    await this.shippingCostMonitoringService.recordListingPackages(
      account,
      [normalizedItem],
      new Date(),
      triggerSource,
    );

    this.logger.debug(
      `Item ${itemId} sincronizado para conta ${marketplaceAccountId}`,
    );

    return { userId: account.userId };
  }

  async syncItems(
    marketplaceAccountId: string,
    marketplace: Marketplace,
  ): Promise<number> {
    const integration = this.integrationsService.resolve(marketplace);
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) return 0;

    const token = await integration.getValidToken(marketplaceAccountId);
    const items = await integration.getItems(
      token,
      account.externalId,
      marketplaceAccountId,
    );

    if (items.length === 0) {
      this.logger.log(
        `syncItems: nenhum item/publicação encontrado para conta ${marketplaceAccountId}`,
      );
      return 0;
    }

    const existingIds = await this.itemRepository.findExistingExternalIds(
      items.map((i) => i.externalId),
      marketplace,
      marketplaceAccountId,
    );

    for (const item of items) {
      await this.itemRepository.upsert({
        externalId: item.externalId,
        marketplace,
        marketplaceAccountId,
        userId: account.userId,
        title: item.title,
        price: item.price,
        currencyId: item.currencyId,
        status: item.status,
        thumbnail: item.thumbnail,
        categoryId: item.categoryId,
        permalink: item.permalink,
        availableQty: item.availableQty,
        soldQty: item.soldQty,
        visits: item.visits,
        healthScore: item.healthScore,
        sku: item.sku,
        variations: item.variations,
      });
    }
    await this.shippingCostMonitoringService.recordListingPackages(
      account,
      items,
      new Date(),
      "items_full_sync",
    );

    const created = items.filter((i) => !existingIds.has(i.externalId)).length;
    const updated = items.length - created;

    await this.syncPriceAutomationState(
      integration,
      marketplaceAccountId,
      account.externalId,
    );

    this.logger.log(
      `syncItems: ${items.length} anúncios processados ` +
        `(${created} novos, ${updated} atualizados) ` +
        `para conta ${marketplaceAccountId}`,
    );

    await this.snapshotService.buildSnapshotsForAccount(marketplaceAccountId);
    await this.accountRepository.update(marketplaceAccountId, {
      lastSyncAt: new Date(),
    });

    return items.length;
  }

  async syncItemsIncremental(
    marketplaceAccountId: string,
    marketplace: Marketplace,
  ): Promise<{
    processed: number;
    failures: Array<{
      externalId: string;
      statusCode?: number | null;
      error: string;
      retryable: boolean;
    }>;
  }> {
    const integration = this.integrationsService.resolve(marketplace);
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) return { processed: 0, failures: [] };

    const token = await integration.getValidToken(marketplaceAccountId);

    let offset = 0;
    let processed = 0;
    let pageCount = 0;
    let fullyKnownPages = 0;
    const failures: Array<{
      externalId: string;
      statusCode?: number | null;
      error: string;
      retryable: boolean;
    }> = [];

    while (pageCount < ItemsSyncService.INCREMENTAL_MAX_PAGES) {
      const page = await integration.searchItemsPage(
        token,
        account.externalId,
        "active",
        offset,
        "last_updated_desc",
        marketplaceAccountId,
      );

      if (page.itemIds.length === 0) break;
      const existingIds = await this.itemRepository.findExistingExternalIds(
        page.itemIds,
        marketplace,
        marketplaceAccountId,
      );
      if (existingIds.size === page.itemIds.length) {
        fullyKnownPages += 1;
      } else {
        fullyKnownPages = 0;
      }

      for (
        let batchOffset = 0;
        batchOffset < page.itemIds.length;
        batchOffset += 20
      ) {
        const batchIds = page.itemIds.slice(batchOffset, batchOffset + 20);
        const batchResult = await integration.getItemsBatch(
          token,
          batchIds,
          marketplaceAccountId,
        );
        const items = Array.isArray(batchResult)
          ? batchResult
          : batchResult.rows;
        const batchFailures = Array.isArray(batchResult)
          ? []
          : batchResult.failures;
        failures.push(...batchFailures);
        if (items.length === 0) continue;

        await this.itemRepository.upsertMany(
          items.map((item) => ({
            externalId: item.externalId,
            marketplace,
            marketplaceAccountId,
            userId: account.userId,
            title: item.title,
            price: item.price,
            currencyId: item.currencyId,
            status: item.status,
            thumbnail: item.thumbnail,
            categoryId: item.categoryId,
            permalink: item.permalink,
            availableQty: item.availableQty,
            soldQty: item.soldQty,
            visits: undefined,
            healthScore: item.healthScore,
            sku: item.sku,
            variations: item.variations,
          })),
        );
        await this.shippingCostMonitoringService.recordListingPackages(
          account,
          items,
          new Date(),
          "items_incremental",
        );
        processed += items.length;
      }

      offset += page.limit;
      pageCount += 1;
      if (
        fullyKnownPages >= ItemsSyncService.INCREMENTAL_FULLY_KNOWN_PAGE_LIMIT
      ) {
        this.logger.log(
          `syncItemsIncremental: encerrando cedo após ${fullyKnownPages} páginas totalmente conhecidas para conta ${marketplaceAccountId}`,
        );
        break;
      }
      if (offset >= page.total) break;
    }

    await this.syncPriceAutomationState(
      integration,
      marketplaceAccountId,
      account.externalId,
    );

    await this.accountRepository.update(marketplaceAccountId, {
      lastSyncAt: new Date(),
    });

    if (processed === 0) {
      this.logger.log(
        `syncItemsIncremental: nenhum item alterado para conta ${marketplaceAccountId}`,
      );
      return { processed: 0, failures };
    }

    this.logger.log(
      `syncItemsIncremental: ${processed} itens reconciliados em ${pageCount} páginas para conta ${marketplaceAccountId}`,
    );

    return { processed, failures };
  }

  private async syncPriceAutomationState(
    integration: IMarketplaceIntegration,
    marketplaceAccountId: string,
    externalSellerId: string,
  ): Promise<void> {
    try {
      const automatedItemIds = await integration.listAutomatedPricingItemIds(
        marketplaceAccountId,
        externalSellerId,
      );
      const result =
        await this.itemRepository.updatePriceAutomationStateForAccount(
          marketplaceAccountId,
          Array.from(automatedItemIds),
        );
      this.logger.log(
        `syncPriceAutomationState: conta ${marketplaceAccountId} ` +
          `com ${result.automatedItems}/${result.totalItems} item(ns) automatizado(s)`,
      );
    } catch (error) {
      this.logger.warn(
        `syncPriceAutomationState: falha ao sincronizar automação de preço da conta ${marketplaceAccountId}; mantendo estado anterior. ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async invalidateDashboardCache(userId: string): Promise<void> {
    await this.cacheService.delPattern(`dashboard:${userId}:*`);
    await this.cacheService.del(`dashboard:${userId}`);
  }
}
