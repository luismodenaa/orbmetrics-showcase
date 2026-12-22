import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Marketplace } from "@prisma/client";
import { ItemRepository } from "./item.repository";
import { IItemService } from "./interfaces/i-item.service";
import { CacheService } from "../cache/cache.service";
import { MarketplaceAccountScopeService } from "../marketplace-accounts/marketplace-account-scope.service";
import { IntegrationsService } from "../integrations/integrations.service";
import { FinancialStatementSnapshotRepository } from "../financial/financial-statement-snapshot.repository";
import type { Item } from "@prisma/client";
import type {
  ItemFilters,
  ItemListRow,
  ItemSkuEditor,
  PaginatedItems,
  UpdateCostData,
  UpdateItemSkuData,
} from "./interfaces/i-item.repository";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const ExcelJS = require("exceljs") as typeof import("exceljs");

@Injectable()
export class ItemService implements IItemService {
  constructor(
    private readonly itemRepository: ItemRepository,
    private readonly cacheService: CacheService,
    private readonly scopeService: MarketplaceAccountScopeService,
    private readonly integrationsService: IntegrationsService,
    private readonly statementSnapshotRepository: FinancialStatementSnapshotRepository,
  ) {}

  getActiveItems(userId: string, marketplace?: Marketplace): Promise<Item[]> {
    return this.itemRepository.findByUserId(userId, "active", marketplace);
  }

  getTopItems(
    userId: string,
    limit = 10,
    marketplace?: Marketplace,
  ): Promise<Item[]> {
    return this.itemRepository.getTopByRevenue(userId, limit, marketplace);
  }

  findByMarketplaceAccountId(marketplaceAccountId: string): Promise<Item[]> {
    return this.itemRepository.findByMarketplaceAccountId(marketplaceAccountId);
  }

  async listWithFilters(
    userId: string,
    filters: ItemFilters,
  ): Promise<PaginatedItems> {
    const accountIds = await this.scopeService.resolve(
      userId,
      {
        companyId: filters.companyId,
        marketplace: filters.marketplace as Marketplace | undefined,
        marketplaceAccountId: filters.marketplaceAccountId,
      },
    );
    return this.itemRepository.findManyWithFilters(userId, {
      ...filters,
      accountIds,
    });
  }

  async updateCostData(
    id: string,
    userId: string,
    data: UpdateCostData,
  ): Promise<ItemListRow> {
    const result = await this.itemRepository.updateCostData(id, userId, data);
    await this.invalidateItemCaches(userId);
    return result;
  }

  async getSkuEditor(id: string, userId: string): Promise<ItemSkuEditor> {
    const editor = await this.itemRepository.findSkuEditorById(id, userId);
    if (!editor) {
      throw new NotFoundException("Produto não encontrado");
    }

    await this.scopeService.resolve(
      userId,
      {
        marketplace: editor.item.marketplace,
        marketplaceAccountId: editor.item.marketplaceAccountId,
      },
    );

    return editor;
  }

  async updateSkuData(
    id: string,
    userId: string,
    data: UpdateItemSkuData,
  ): Promise<ItemListRow> {
    const editor = await this.getSkuEditor(id, userId);
    const integration = this.integrationsService.resolve(editor.item.marketplace);

    if (editor.item.hasVariations) {
      if (!data.variations || data.variations.length === 0) {
        throw new BadRequestException("Envie as variações para atualizar SKU");
      }
      if (data.sku !== undefined) {
        throw new BadRequestException(
          "Produto com variações deve atualizar SKU por variação",
        );
      }

      const currentById = new Map(
        editor.variations.map((variation) => [
          variation.externalVariationId,
          variation,
        ]),
      );
      const changedById = new Map<string, string | null>();

      for (const variation of data.variations) {
        if (!currentById.has(variation.externalVariationId)) {
          throw new BadRequestException(
            `Variação ${variation.externalVariationId} não pertence ao produto`,
          );
        }
        changedById.set(
          variation.externalVariationId,
          variation.sku?.trim() || null,
        );
      }

      await integration.updateItemSellerSkus(
        editor.item.marketplaceAccountId,
        editor.item.externalId,
        {
          variations: editor.variations.map((variation) => ({
            externalVariationId: variation.externalVariationId,
            sku: changedById.has(variation.externalVariationId)
              ? changedById.get(variation.externalVariationId)
              : variation.sku,
            updateSku: changedById.has(variation.externalVariationId),
          })),
        },
      );

      const result = await this.itemRepository.updateVariationSkus(
        id,
        userId,
        data.variations,
      );
      await this.invalidateItemCaches(userId);
      return result;
    }

    if (data.variations && data.variations.length > 0) {
      throw new BadRequestException("Produto sem variações deve atualizar SKU do item");
    }

    const sku = data.sku?.trim() || null;
    await integration.updateItemSellerSkus(
      editor.item.marketplaceAccountId,
      editor.item.externalId,
      { sku },
    );

    const result = await this.itemRepository.updateItemSku(id, userId, sku);
    await this.invalidateItemCaches(userId);
    return result;
  }

  async updateVariationCosts(
    id: string,
    userId: string,
    variations: Array<{ externalVariationId: string; cost?: number | null }>,
  ): Promise<ItemListRow> {
    const editor = await this.getSkuEditor(id, userId);
    if (!editor.item.hasVariations) {
      throw new BadRequestException("Produto não possui variações");
    }

    const currentIds = new Set(
      editor.variations.map((variation) => variation.externalVariationId),
    );
    for (const variation of variations) {
      if (!currentIds.has(variation.externalVariationId)) {
        throw new BadRequestException(
          `Variação ${variation.externalVariationId} não pertence ao produto`,
        );
      }
    }

    const result = await this.itemRepository.updateVariationCosts(
      id,
      userId,
      variations,
    );
    await this.invalidateItemCaches(userId);
    return result;
  }

  private async invalidateItemCaches(userId: string): Promise<void> {
    await this.cacheService.delPattern(`dashboard:${userId}:*`);
    await this.cacheService.delPattern(`dashboard:heatmap:${userId}:*`);
    await this.cacheService.delPattern(`orders-stats:${userId}:*`);
    await this.cacheService.delPattern(`ads:${userId}:*`);
    await this.statementSnapshotRepository.markAllStaleForUser(userId);
  }

  async bulkUpdateCostData(
    userId: string,
    items: Array<{
      externalId: string;
      marketplace: string;
      marketplaceAccountId: string;
      externalVariationId?: string;
      cost?: number | null;
    }>,
  ): Promise<void> {
    const scopedAccounts = new Map<string, string>();
    for (const item of items) {
      const accountMarketplace = item.marketplace as Marketplace;
      if (!scopedAccounts.has(item.marketplaceAccountId)) {
        await this.scopeService.resolve(
          userId,
          {
            marketplace: accountMarketplace,
            marketplaceAccountId: item.marketplaceAccountId,
          },
        );
        scopedAccounts.set(item.marketplaceAccountId, item.marketplace);
        continue;
      }

      const previousMarketplace = scopedAccounts.get(item.marketplaceAccountId);
      if (previousMarketplace !== item.marketplace) {
        await this.scopeService.resolve(
          userId,
          {
            marketplace: accountMarketplace,
            marketplaceAccountId: item.marketplaceAccountId,
          },
        );
        scopedAccounts.set(item.marketplaceAccountId, item.marketplace);
      }
    }

    await this.itemRepository.bulkUpdateCostData(userId, items);
    await this.invalidateItemCaches(userId);
  }

  async bulkUpdateBySku(
    userId: string,
    items: Array<{ sku: string; marketplaceAccountId: string; cost?: number | null }>,
  ): Promise<void> {
    for (const item of items) {
      await this.scopeService.resolve(
        userId,
        { marketplaceAccountId: item.marketplaceAccountId },
      );
    }
    await this.itemRepository.bulkUpdateBySku(userId, items);
    await this.cacheService.delPattern(`dashboard:${userId}:*`);
    await this.cacheService.delPattern(`dashboard:heatmap:${userId}:*`);
    await this.cacheService.delPattern(`orders-stats:${userId}:*`);
    await this.cacheService.delPattern(`ads:${userId}:*`);
  }

  async exportXlsx(userId: string, filters: ItemFilters): Promise<Buffer> {
    const accountIds = await this.scopeService.resolve(
      userId,
      {
        companyId: filters.companyId,
        marketplace: filters.marketplace as Marketplace | undefined,
        marketplaceAccountId: filters.marketplaceAccountId,
      },
    );
    const items = await this.itemRepository.findAllWithFiltersForExport(userId, {
      ...filters,
      accountIds,
    });

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Produtos");

    sheet.columns = [
      { key: "externalId",  header: "externalId",  width: 20, hidden: true },
      { key: "marketplace", header: "marketplace", width: 20, hidden: true },
      { key: "marketplaceAccountId", header: "marketplaceAccountId", width: 36, hidden: true },
      { key: "externalVariationId", header: "externalVariationId", width: 24, hidden: true },
      { key: "sku",    header: "sku",                width: 25 },
      { key: "titulo", header: "nome do produto",    width: 50 },
      { key: "custo",  header: "custo",               width: 15 },
    ];

    for (const item of items) {
      const rows = item.variations.length > 0 ? item.variations : [null];
      for (const variation of rows) {
        sheet.addRow({
          externalId: item.externalId,
          marketplace: item.marketplace,
          marketplaceAccountId: item.marketplaceAccountId,
          externalVariationId: variation?.externalVariationId ?? "",
          sku: variation?.sku ?? item.sku ?? "",
          titulo: variation ? `${item.title} · ${variation.externalVariationId}` : item.title ?? "",
          custo: variation ? variation.cost ?? "" : item.cost ?? "",
        });
      }
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return Buffer.from(buffer);
  }
}
