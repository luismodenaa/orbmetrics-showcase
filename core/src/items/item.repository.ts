import { Injectable } from "@nestjs/common";
import { Marketplace, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  IItemRepository,
  CreateOrUpdateItemData,
  ItemFilters,
  ItemListRow,
  ItemPromotionPriceMutationEligibility,
  ItemSkuEditor,
  ItemVariationAttributeCombination,
  PaginatedPromotionCandidateItems,
  PaginatedItems,
  PromotionCandidateItemFilters,
  UpdateCostData,
  UpdateItemSkuVariationData,
} from "./interfaces/i-item.repository";
import type { Item } from "@prisma/client";
import { forEachWithConcurrencyLimit } from "../shared/utils/bounded-concurrency";

const DEFAULT_LIMIT = 50;
const ITEM_UPSERT_CONCURRENCY = 2;
const ITEM_TRANSACTION_OPTIONS = {
  maxWait: 10_000,
  timeout: 30_000,
} as const;
const ITEM_LIST_ROW_INCLUDE = {
  variations: {
    where: { sku: { not: null } },
    select: { sku: true },
    orderBy: { externalVariationId: "asc" },
    take: 3,
  },
  _count: { select: { variations: true } },
} as const satisfies Prisma.ItemInclude;

const ITEM_SKU_EDITOR_INCLUDE = {
  variations: {
    orderBy: { externalVariationId: "asc" },
  },
  _count: { select: { variations: true } },
} as const satisfies Prisma.ItemInclude;

type ItemListRowRecord = Prisma.ItemGetPayload<{
  include: typeof ITEM_LIST_ROW_INCLUDE;
}>;

type ItemSkuEditorRecord = Prisma.ItemGetPayload<{
  include: typeof ITEM_SKU_EDITOR_INCLUDE;
}>;

@Injectable()
export class ItemRepository implements IItemRepository {
  constructor(private readonly prisma: PrismaService) {}

  private _toItemListRow(row: ItemListRowRecord): ItemListRow {
    const { variations, _count, ...item } = row;
    return {
      ...item,
      hasVariations: _count.variations > 0,
      variationCount: _count.variations,
      variationSkusPreview: variations
        .map((variation) => variation.sku)
        .filter((sku): sku is string => Boolean(sku)),
    };
  }

  private _normalizeAttributeCombinations(
    value: Prisma.JsonValue,
  ): ItemVariationAttributeCombination[] {
    if (!Array.isArray(value)) return [];

    return value.flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const record = entry as Record<string, unknown>;
      return {
        id: typeof record.id === "string" ? record.id : null,
        name: typeof record.name === "string" ? record.name : null,
        valueId: typeof record.valueId === "string" ? record.valueId : null,
        valueName:
          typeof record.valueName === "string" ? record.valueName : null,
      };
    });
  }

  private _toSkuEditor(row: ItemSkuEditorRecord): ItemSkuEditor {
    const { variations, _count, ...item } = row;
    const variationSkusPreview = variations
      .map((variation) => variation.sku)
      .filter((sku): sku is string => Boolean(sku))
      .slice(0, 3);

    return {
      item: {
        ...item,
        hasVariations: _count.variations > 0,
        variationCount: _count.variations,
        variationSkusPreview,
      },
      variations: variations.map((variation) => ({
        externalVariationId: variation.externalVariationId,
        sku: variation.sku,
        sellerCustomField: variation.sellerCustomField,
        attributeCombinations: this._normalizeAttributeCombinations(
          variation.attributeCombinations,
        ),
        availableQty: variation.availableQty,
        soldQty: variation.soldQty,
        price: variation.price,
        cost: variation.cost,
      })),
    };
  }

  upsert(data: CreateOrUpdateItemData): Promise<Item> {
    const { externalId, marketplace, marketplaceAccountId, variations, ...rest } = data;

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.item.upsert({
        where: { marketplaceAccountId_externalId: { marketplaceAccountId, externalId } },
        create: { externalId, marketplace, marketplaceAccountId, ...rest },
        update: {
          title: rest.title,
          price: rest.price,
          status: rest.status,
          thumbnail: rest.thumbnail,
          availableQty: rest.availableQty ?? 0,
          soldQty: rest.soldQty ?? 0,
          ...(rest.visits !== undefined ? { visits: rest.visits } : {}),
          healthScore: rest.healthScore,
          // Atualiza SKU apenas quando o marketplace retornou o campo explicitamente.
          ...(rest.sku !== undefined ? { sku: rest.sku } : {}),
          syncedAt: new Date(),
        },
      });

      if (variations !== undefined) {
        const existingCosts = new Map(
          (await tx.itemVariation.findMany({
            where: { itemId: item.id },
            select: { externalVariationId: true, cost: true },
          })).map((variation) => [variation.externalVariationId, variation.cost]),
        );
        await tx.itemVariation.deleteMany({ where: { itemId: item.id } });
        if (variations.length > 0) {
          await tx.itemVariation.createMany({
            data: variations.map((variation) => ({
              itemId: item.id,
              marketplaceAccountId,
              externalItemId: externalId,
              externalVariationId: variation.externalVariationId,
              sku: variation.sku?.trim() || null,
              sellerCustomField: variation.sellerCustomField?.trim() || null,
              attributeCombinations:
                variation.attributeCombinations as Prisma.InputJsonValue,
              availableQty: variation.availableQty,
              soldQty: variation.soldQty,
              price: variation.price ?? null,
              cost: existingCosts.get(variation.externalVariationId) ?? null,
              pictureIds: (variation.pictureIds ?? []) as Prisma.InputJsonValue,
              inventoryId: variation.inventoryId ?? null,
              userProductId: variation.userProductId ?? null,
              syncedAt: new Date(),
            })),
          });
        }
      }

      return item;
    }, ITEM_TRANSACTION_OPTIONS);
  }

  findByUserId(
    userId: string,
    status?: string,
    marketplace?: Marketplace,
  ): Promise<Item[]> {
    return this.prisma.item.findMany({
      where: {
        userId,
        ...(status ? { status } : {}),
        ...(marketplace ? { marketplace } : {}),
      },
      orderBy: { soldQty: "desc" },
    });
  }

  findById(id: string): Promise<Item | null> {
    return this.prisma.item.findUnique({ where: { id } });
  }

  getTopByRevenue(
    userId: string,
    limit = 10,
    marketplace?: Marketplace,
  ): Promise<Item[]> {
    return this.prisma.item.findMany({
      where: {
        userId,
        status: "active",
        ...(marketplace ? { marketplace } : {}),
      },
      orderBy: [{ soldQty: "desc" }, { visits: "desc" }],
      take: limit,
    });
  }

  findByMarketplaceAccountId(marketplaceAccountId: string): Promise<Item[]> {
    return this.prisma.item.findMany({
      where: { marketplaceAccountId },
      orderBy: { soldQty: "desc" },
    });
  }

  async findPromotionCandidateItems(
    marketplaceAccountId: string,
    filters: PromotionCandidateItemFilters,
  ): Promise<PaginatedPromotionCandidateItems> {
    const limit = Math.min(Math.max(Math.floor(filters.limit), 1), 100);
    const requestedPage = Math.max(Math.floor(filters.page), 1);
    const normalizedSearch = filters.search?.trim() ?? "";
    const where: Prisma.ItemWhereInput = {
      marketplaceAccountId,
      status: "active",
      ...(filters.onlyWithCost
        ? { cost: { not: null }, variations: { none: {} } }
        : {}),
      ...(normalizedSearch
        ? {
            OR: [
              { title: { contains: normalizedSearch, mode: "insensitive" } },
              { externalId: { contains: normalizedSearch, mode: "insensitive" } },
              { sku: { contains: normalizedSearch, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const total = await this.prisma.item.count({ where });
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requestedPage, totalPages);
    const items =
      total === 0
        ? []
        : await this.prisma.item.findMany({
            where,
            orderBy: [{ soldQty: "desc" }, { title: "asc" }],
            skip: (page - 1) * limit,
            take: limit,
          });

    return { items, total, page, limit, totalPages };
  }

  private _catalogSearchOr(term: string): Prisma.ItemWhereInput[] {
    return [
      { title: { contains: term, mode: "insensitive" } },
      { externalId: { contains: term, mode: "insensitive" } },
      { sku: { contains: term, mode: "insensitive" } },
      {
        variations: {
          some: { sku: { contains: term, mode: "insensitive" } },
        },
      },
    ];
  }

  private _resolveCatalogSearchTerm(filters: ItemFilters): string {
    return (
      filters.search?.trim() ||
      filters.name?.trim() ||
      filters.sku?.trim() ||
      ""
    );
  }

  async findExternalIdsByCatalogSearch(
    userId: string,
    search: string,
    scope: {
      accountIds?: string[];
      marketplaceAccountId?: string;
      marketplace?: Marketplace;
      externalIds?: string[];
    },
  ): Promise<string[]> {
    const term = search.trim();
    if (!term) return [];
    if (scope.externalIds?.length === 0) return [];

    const where: Prisma.ItemWhereInput = {
      userId,
      ...(scope.externalIds
        ? { externalId: { in: scope.externalIds } }
        : {}),
      OR: this._catalogSearchOr(term),
    };

    if (scope.accountIds) {
      where.marketplaceAccountId = { in: scope.accountIds };
    } else if (scope.marketplaceAccountId) {
      where.marketplaceAccountId = scope.marketplaceAccountId;
    }

    if (!scope.accountIds && scope.marketplace) {
      where.marketplace = scope.marketplace;
    }

    const rows = await this.prisma.item.findMany({
      where,
      select: { externalId: true },
    });

    return rows.map((row) => row.externalId);
  }

  async findExternalIdsPageByMarketplaceAccountId(
    marketplaceAccountId: string,
    page: { skip: number; take: number },
  ): Promise<string[]> {
    const rows = await this.prisma.item.findMany({
      where: { marketplaceAccountId },
      orderBy: [{ externalId: "asc" }],
      skip: page.skip,
      take: page.take,
      select: { externalId: true },
    });
    return rows.map((row) => row.externalId);
  }

  async findItemVisitRefreshCandidates(
    marketplaceAccountId: string,
    limit: number,
  ): Promise<string[]> {
    const cappedLimit = Math.min(Math.max(limit, 1), 100);
    const rows = await this.prisma.item.findMany({
      where: {
        marketplaceAccountId,
        status: "active",
      },
      orderBy: [
        { soldQty: "desc" },
        { visits: "desc" },
        { syncedAt: "desc" },
        { externalId: "asc" },
      ],
      take: cappedLimit,
      select: { externalId: true },
    });
    return rows.map((row) => row.externalId);
  }

  async findActiveVisitScanPage(
    marketplaceAccountId: string,
    afterExternalId: string | null,
    limit: number,
  ): Promise<{ itemIds: string[]; nextCursor: string | null }> {
    const pageSize = Math.min(Math.max(limit, 1), 20);
    const rows = await this.prisma.item.findMany({
      where: {
        marketplaceAccountId,
        marketplace: Marketplace.MERCADO_LIVRE,
        status: "active",
        ...(afterExternalId ? { externalId: { gt: afterExternalId } } : {}),
      },
      orderBy: { externalId: "asc" },
      take: pageSize + 1,
      select: { externalId: true },
    });
    const itemIds = rows.slice(0, pageSize).map((row) => row.externalId);
    return {
      itemIds,
      nextCursor: rows.length > pageSize ? itemIds[itemIds.length - 1] : null,
    };
  }

  async getOrCreateItemVisitCollectionState(
    marketplaceAccountId: string,
    coverageStartDate: Date,
  ): Promise<{ coverageStartDate: Date; cursor: string | null }> {
    return this.prisma.itemVisitCollectionState.upsert({
      where: { marketplaceAccountId },
      create: { marketplaceAccountId, coverageStartDate },
      update: {},
      select: { coverageStartDate: true, cursor: true },
    });
  }

  async findItemVisitCollectionStarts(
    accountIds: string[],
  ): Promise<Array<{ marketplaceAccountId: string; coverageStartDate: Date }>> {
    if (accountIds.length === 0) return [];
    return this.prisma.itemVisitCollectionState.findMany({
      where: { marketplaceAccountId: { in: accountIds } },
      select: { marketplaceAccountId: true, coverageStartDate: true },
    });
  }

  async updateItemVisitCollectionCursor(
    marketplaceAccountId: string,
    cursor: string | null,
  ): Promise<void> {
    await this.prisma.itemVisitCollectionState.update({
      where: { marketplaceAccountId },
      data: { cursor },
    });
  }

  async findActiveDiagnosticCatalog(
    userId: string,
    accountIds: string[],
  ): Promise<{
    marketplaceAccountId: string;
    externalId: string;
    title: string;
    thumbnail: string | null;
    categoryId: string | null;
    status: string;
    availableQty: number;
    price: number;
    permalink: string | null;
  }[]> {
    if (accountIds.length === 0) return [];
    return this.prisma.item.findMany({
      where: {
        userId,
        marketplaceAccountId: { in: accountIds },
        marketplace: Marketplace.MERCADO_LIVRE,
        status: "active",
      },
      select: {
        marketplaceAccountId: true,
        externalId: true,
        title: true,
        thumbnail: true,
        categoryId: true,
        status: true,
        availableQty: true,
        price: true,
        permalink: true,
      },
    });
  }

  async upsertMany(data: CreateOrUpdateItemData[]): Promise<void> {
    await forEachWithConcurrencyLimit(data, ITEM_UPSERT_CONCURRENCY, async (item) => {
      await this.upsert(item);
    });
  }

  async updatePriceAutomationStateForAccount(
    marketplaceAccountId: string,
    automatedExternalIds: string[],
    syncedAt = new Date(),
  ): Promise<{
    totalItems: number;
    automatedItems: number;
    manualItems: number;
    syncedAt: Date;
  }> {
    const uniqueAutomatedIds = Array.from(new Set(automatedExternalIds));

    return this.prisma.$transaction(async (tx) => {
      const reset = await tx.item.updateMany({
        where: { marketplaceAccountId },
        data: {
          priceAutomationEnabled: false,
          priceAutomationSyncedAt: syncedAt,
        },
      });

      let automatedItems = 0;
      for (let start = 0; start < uniqueAutomatedIds.length; start += 1_000) {
        const chunk = uniqueAutomatedIds.slice(start, start + 1_000);
        if (chunk.length === 0) continue;
        const updated = await tx.item.updateMany({
          where: {
            marketplaceAccountId,
            externalId: { in: chunk },
          },
          data: {
            priceAutomationEnabled: true,
            priceAutomationSyncedAt: syncedAt,
          },
        });
        automatedItems += updated.count;
      }

      return {
        totalItems: reset.count,
        automatedItems,
        manualItems: Math.max(reset.count - automatedItems, 0),
        syncedAt,
      };
    }, ITEM_TRANSACTION_OPTIONS);
  }

  async findExistingExternalIds(
    externalIds: string[],
    marketplace: Marketplace,
    marketplaceAccountId: string,
  ): Promise<Set<string>> {
    const rows = await this.prisma.item.findMany({
      where: { externalId: { in: externalIds }, marketplace, marketplaceAccountId },
      select: { externalId: true },
    });
    return new Set(rows.map((r) => r.externalId));
  }

  async deleteByMarketplaceAccountId(
    marketplaceAccountId: string,
  ): Promise<void> {
    await this.prisma.item.deleteMany({ where: { marketplaceAccountId } });
  }

  private _listingStatusWhere(
    listingStatus: ItemFilters["listingStatus"],
  ): Pick<Prisma.ItemWhereInput, "status"> | Record<string, never> {
    if (listingStatus === "paused") return { status: "paused" };
    if (listingStatus === "active") return { status: "active" };
    return {};
  }

  private _buildWhere(
    userId: string,
    filters: ItemFilters,
  ): Prisma.ItemWhereInput {
    const where: Prisma.ItemWhereInput = {
      userId,
      ...this._listingStatusWhere(filters.listingStatus),
    };

    if (filters.accountIds) {
      where.marketplaceAccountId = { in: filters.accountIds };
    } else if (filters.marketplaceAccountId) {
      where.marketplaceAccountId = filters.marketplaceAccountId;
    }

    if (!filters.accountIds && filters.marketplace) {
      where.marketplace = filters.marketplace as Marketplace;
    }

    const catalogSearchTerm = this._resolveCatalogSearchTerm(filters);
    if (catalogSearchTerm) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []),
        { OR: this._catalogSearchOr(catalogSearchTerm) },
      ];
    }

    // Filtros de ausência
    if (filters.noCost) {
      where.OR = [
        { variations: { none: {} }, cost: null },
        { variations: { some: { cost: null } } },
      ];
    } else {
      // Range de custo (só aplica quando não há filtro de ausência)
      if (filters.minCost !== undefined || filters.maxCost !== undefined) {
        const costRange = {
          ...(filters.minCost !== undefined ? { gte: filters.minCost } : {}),
          ...(filters.maxCost !== undefined ? { lte: filters.maxCost } : {}),
        };
        where.OR = [
          { variations: { none: {} }, cost: costRange },
          { variations: { some: { cost: costRange } } },
        ];
      }
    }

    return where;
  }

  async findManyWithFilters(
    userId: string,
    filters: ItemFilters,
  ): Promise<PaginatedItems> {
    const where = this._buildWhere(userId, filters);
    const limit = filters.limit ?? DEFAULT_LIMIT;
    const page = filters.page ?? 1;
    const skip = (page - 1) * limit;

    // Stats no mesmo recorte de conta e situação do anúncio; sem filtros de texto/custo
    const globalWhere: Prisma.ItemWhereInput = {
      userId,
      ...this._listingStatusWhere(filters.listingStatus),
      ...(filters.accountIds
        ? { marketplaceAccountId: { in: filters.accountIds } }
        : {}),
      ...(!filters.accountIds && filters.marketplaceAccountId
        ? { marketplaceAccountId: filters.marketplaceAccountId }
        : {}),
      ...(!filters.accountIds && !filters.marketplaceAccountId && filters.marketplace
        ? { marketplace: filters.marketplace as Marketplace }
        : {}),
    };

    const [items, total, withoutSku, withoutCost] =
      await Promise.all([
        this.prisma.item.findMany({
          where,
          orderBy: [{ soldQty: "desc" }, { title: "asc" }],
          skip,
          take: limit,
          include: ITEM_LIST_ROW_INCLUDE,
        }),
        this.prisma.item.count({ where }),
        this.prisma.item.count({
          where: {
            ...globalWhere,
            sku: null,
            variations: { none: { sku: { not: null } } },
          },
        }),
        this.prisma.item.count({
          where: {
            ...globalWhere,
            OR: [
              { variations: { none: {} }, cost: null },
              { variations: { some: { cost: null } } },
            ],
          },
        }),
      ]);

    return {
      items: items.map((item) => this._toItemListRow(item)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
      stats: { withoutSku, withoutCost },
    };
  }

  countActiveForAnalytics(
    userId: string,
    filters: {
      marketplace?: Marketplace;
      accountIds?: string[];
      sku?: string;
    },
  ): Promise<number> {
    const where: Prisma.ItemWhereInput = {
      userId,
      status: "active",
      ...(filters.accountIds
        ? { marketplaceAccountId: { in: filters.accountIds } }
        : {}),
      ...(!filters.accountIds && filters.marketplace
        ? { marketplace: filters.marketplace }
        : {}),
    };

    const sku = filters.sku?.trim();
    if (sku) {
      where.OR = [
        { sku: { contains: sku, mode: "insensitive" } },
        {
          variations: {
            some: { sku: { contains: sku, mode: "insensitive" } },
          },
        },
      ];
    }

    return this.prisma.item.count({ where });
  }

  findAllWithFiltersForExport(
    userId: string,
    filters: ItemFilters,
  ): Promise<Array<Item & { variations: Array<{ externalVariationId: string; sku: string | null; cost: number | null }> }>> {
    const where = this._buildWhere(userId, filters);
    return this.prisma.item.findMany({
      where,
      orderBy: [{ soldQty: "desc" }, { title: "asc" }],
      include: {
        variations: {
          select: { externalVariationId: true, sku: true, cost: true },
          orderBy: { externalVariationId: "asc" },
        },
      },
    });
  }

  async updateCostData(
    id: string,
    userId: string,
    data: UpdateCostData,
  ): Promise<ItemListRow> {
    await this.prisma.item.update({
      where: { id, userId },
      data: {
        ...(data.cost !== undefined ? { cost: data.cost } : {}),
      },
    });

    const row = await this.findListRowById(id, userId);
    if (!row) {
      throw new Error("Item not found after cost update");
    }
    return row;
  }

  async findSkuEditorById(
    id: string,
    userId: string,
  ): Promise<ItemSkuEditor | null> {
    const row = await this.prisma.item.findFirst({
      where: { id, userId },
      include: ITEM_SKU_EDITOR_INCLUDE,
    });
    return row ? this._toSkuEditor(row) : null;
  }

  async findListRowById(id: string, userId: string): Promise<ItemListRow | null> {
    const row = await this.prisma.item.findFirst({
      where: { id, userId },
      include: ITEM_LIST_ROW_INCLUDE,
    });
    return row ? this._toItemListRow(row) : null;
  }

  async updateItemSku(
    id: string,
    userId: string,
    sku: string | null,
  ): Promise<ItemListRow> {
    await this.prisma.item.update({
      where: { id, userId },
      data: { sku },
    });

    const row = await this.findListRowById(id, userId);
    if (!row) {
      throw new Error("Item not found after SKU update");
    }
    return row;
  }

  async updateVariationSkus(
    itemId: string,
    userId: string,
    variations: UpdateItemSkuVariationData[],
  ): Promise<ItemListRow> {
    await this.prisma.$transaction(async (tx) => {
      for (const variation of variations) {
        await tx.itemVariation.updateMany({
          where: {
            itemId,
            item: { userId },
            externalVariationId: variation.externalVariationId,
          },
          data: { sku: variation.sku?.trim() || null },
        });
      }
    }, ITEM_TRANSACTION_OPTIONS);

    const row = await this.findListRowById(itemId, userId);
    if (!row) {
      throw new Error("Item not found after variation SKU update");
    }
    return row;
  }

  async updateVariationCosts(
    itemId: string,
    userId: string,
    variations: Array<{ externalVariationId: string; cost?: number | null }>,
  ): Promise<ItemListRow> {
    await this.prisma.$transaction(async (tx) => {
      for (const variation of variations) {
        await tx.itemVariation.updateMany({
          where: {
            itemId,
            item: { userId },
            externalVariationId: variation.externalVariationId,
          },
          data: { cost: variation.cost ?? null },
        });
      }
    }, ITEM_TRANSACTION_OPTIONS);

    const row = await this.findListRowById(itemId, userId);
    if (!row) {
      throw new Error("Item not found after variation cost update");
    }
    return row;
  }

  async bulkUpdateBySku(
    userId: string,
    items: Array<{ sku: string; marketplaceAccountId: string; cost?: number | null }>,
  ): Promise<void> {
    const batchSize = 100;
    for (let offset = 0; offset < items.length; offset += batchSize) {
      const batch = items.slice(offset, offset + batchSize);
      await this.prisma.$transaction(
        batch.flatMap(({ sku, marketplaceAccountId, cost }) => [
          this.prisma.item.updateMany({
            where: {
              userId,
              sku,
              marketplaceAccountId,
              variations: { none: {} },
            },
            data: { ...(cost !== undefined ? { cost } : {}) },
          }),
          this.prisma.itemVariation.updateMany({
            where: {
              marketplaceAccountId,
              sku,
              item: { userId },
            },
            data: { ...(cost !== undefined ? { cost } : {}) },
          }),
        ]),
      );
    }
  }

  findByExternalIds(externalIds: string[]): Promise<Item[]> {
    if (externalIds.length === 0) return Promise.resolve([]);
    return this.prisma.item.findMany({
      where: { externalId: { in: externalIds } },
    });
  }

  findByExternalIdsForScope(
    userId: string,
    externalIds: string[],
    filters?: {
      marketplace?: Marketplace;
      accountIds?: string[];
    },
  ) {
    if (externalIds.length === 0) return Promise.resolve([]);
    return this.prisma.item.findMany({
      where: {
        userId,
        externalId: { in: externalIds },
        ...(filters?.accountIds
          ? { marketplaceAccountId: { in: filters.accountIds } }
          : {}),
        ...(!filters?.accountIds && filters?.marketplace
          ? { marketplace: filters.marketplace }
          : {}),
      },
      include: {
        variations: {
          where: { sku: { not: null } },
          select: { sku: true },
          orderBy: { externalVariationId: "asc" },
          take: 3,
        },
      },
    });
  }

  findOrderFinancialsByExternalIdsForScope(
    userId: string,
    externalIds: string[],
    accountIds: string[],
  ) {
    if (externalIds.length === 0 || accountIds.length === 0) {
      return Promise.resolve([]);
    }
    return this.prisma.item.findMany({
      where: {
        userId,
        externalId: { in: externalIds },
        marketplaceAccountId: { in: accountIds },
      },
      select: {
        id: true,
        externalId: true,
        marketplaceAccountId: true,
        cost: true,
        thumbnail: true,
        permalink: true,
        variations: { select: { externalVariationId: true, cost: true } },
      },
    });
  }

  findCostsByExternalIdsForScope(
    userId: string,
    externalIds: string[],
    filters: { marketplace?: Marketplace; accountIds?: string[] },
  ) {
    if (externalIds.length === 0 || filters.accountIds?.length === 0) {
      return Promise.resolve([]);
    }
    return this.prisma.item.findMany({
      where: {
        userId,
        externalId: { in: externalIds },
        ...(filters.accountIds
          ? { marketplaceAccountId: { in: filters.accountIds } }
          : filters.marketplace
            ? { marketplace: filters.marketplace }
            : {}),
      },
      select: {
        externalId: true,
        marketplaceAccountId: true,
        cost: true,
      },
    });
  }

  findByExternalIdsForAccount(
    externalIds: string[],
    marketplaceAccountId: string,
  ): Promise<Item[]> {
    if (externalIds.length === 0) return Promise.resolve([]);
    return this.prisma.item.findMany({
      where: {
        externalId: { in: externalIds },
        marketplaceAccountId,
      },
    });
  }

  async findPromotionPriceMutationEligibilityForAccount(
    externalIds: string[],
    marketplaceAccountId: string,
  ): Promise<ItemPromotionPriceMutationEligibility[]> {
    if (externalIds.length === 0) return [];

    const rows = await this.prisma.item.findMany({
      where: {
        externalId: { in: externalIds },
        marketplaceAccountId,
      },
      select: {
        externalId: true,
        price: true,
        priceAutomationEnabled: true,
        priceAutomationSyncedAt: true,
        _count: { select: { variations: true } },
      },
    });

    return rows.map((row) => ({
      externalId: row.externalId,
      price: row.price,
      priceAutomationEnabled: row.priceAutomationEnabled,
      priceAutomationSyncedAt: row.priceAutomationSyncedAt,
      variationCount: row._count.variations,
    }));
  }

  async updatePriceByExternalIdForAccount(
    marketplaceAccountId: string,
    externalId: string,
    price: number,
  ): Promise<void> {
    await this.prisma.item.updateMany({
      where: { marketplaceAccountId, externalId },
      data: { price, syncedAt: new Date() },
    });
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
    await Promise.all(
      items.map(({ externalId, marketplaceAccountId, externalVariationId, cost }) => {
        if (cost === undefined) return Promise.resolve();
        if (externalVariationId) {
          return this.prisma.itemVariation.updateMany({
            where: {
              externalVariationId,
              marketplaceAccountId,
              item: { userId, externalId },
            },
            data: { cost },
          });
        }
        return this.prisma.item.updateMany({
          where: {
            userId,
            externalId,
            marketplaceAccountId,
            variations: { none: {} },
          },
          data: { cost },
        });
      }),
    );
  }
}
