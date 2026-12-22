import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import axios from "axios";
import type {
  MLSellerPromotion,
  MLPromotionItem,
  MLPromotionCandidate,
} from "../integrations/mercadolivre/mercadolivre-api.service";
import { MlRateLimitError } from "../integrations/mercadolivre/errors/ml-rate-limit.error";
import { PromotionsRepository } from "./promotions.repository";
import { PromotionMutationRepository } from "./promotion-mutation.repository";
import {
  PromotionAttributionRepository,
  UpsertPromotionOfferHistoryInput,
} from "./promotion-attribution.repository";
import type {
  IPromotionsService,
  PromotionRecord,
  PromotionsListResult,
  PromotionWithItems,
  PromotionItemEnriched,
  PromotionItemFinancialEstimateFields,
  PromotionSellerCampaignParticipation,
  ListCampaignCandidatesOptions,
  PromotionCatalogItemsResult,
  MarketplaceFeeEstimate,
  CreateCampaignInput,
  UpdateCampaignInput,
  AddPromotionItemInput,
  UpdatePromotionItemInput,
  DuplicateCampaignInput,
  PromotionsSyncFailure,
  PromotionsSyncResult,
  PromotionListingPriceState,
} from "./interfaces/i-promotions.service";
import type {
  PromotionListRecord,
  PromotionWithItemsRecord,
  SellerCampaignParticipationRecord,
  UpsertPromotionInput,
  UpsertPromotionItemInput,
} from "./interfaces/i-promotions.repository";
import type { Marketplace, Promotion } from "@prisma/client";
import { IntegrationsService } from "../integrations/integrations.service";
import {
  classifyMlFailure,
  classifyMlFailureFromUnknown,
} from "../integrations/mercadolivre/ml-failure-classifier";
import { MarketplaceAccountRepository } from "../marketplace-accounts/marketplace-account.repository";
import { ItemRepository } from "../items/item.repository";
import { CacheService } from "../cache/cache.service";
import { OrderRepository } from "../orders/order.repository";
import {
  ML_MINIMUM_PROMOTION_DISCOUNT_PERCENT,
  validateMinimumPromotionDiscount,
} from "./promotion-discount-rules";

const MARKETPLACE_FEE_ESTIMATE_DAYS = 15;
const MARKETPLACE_FEE_ESTIMATE_CACHE_TTL_SECONDS = 6 * 60 * 60;
const MARKETPLACE_FEE_ESTIMATE_SAMPLE_LIMIT = 1000;
const PROMOTION_ITEM_FINANCIAL_ESTIMATE_ORDER_LIMIT = 2000;
const DEFAULT_MARKETPLACE_FEE_RATE_PERCENT = 14;
const CATALOG_CANDIDATES_DEFAULT_PAGE_SIZE = 20;
const CATALOG_CANDIDATES_MAX_PAGE_SIZE = 100;
const PROMOTION_ITEM_STATUS_FILTERS = ["active", "paused"] as const;
const PROMOTION_PARTICIPATING_ITEM_STATUSES = new Set([
  "active",
  "started",
  "pending",
  "paused",
  "finished",
]);

interface PromotionEstimateOrderItem {
  itemId: string;
  quantity: number;
  unitPrice: number | null;
  saleFee: number | null;
}

type PromotionSyncOutcome = {
  promotion: PromotionRecord | null;
  failure: PromotionsSyncFailure | null;
};

function normalizePositiveInteger(
  value: number | undefined,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.floor(value));
}

@Injectable()
export class PromotionsService implements IPromotionsService {
  private readonly logger = new Logger(PromotionsService.name);
  private readonly promotionSyncsInFlight = new Map<
    string,
    Promise<PromotionSyncOutcome>
  >();

  constructor(
    private readonly integrationsService: IntegrationsService,
    private readonly accountRepository: MarketplaceAccountRepository,
    private readonly itemRepository: ItemRepository,
    private readonly orderRepository: OrderRepository,
    private readonly cacheService: CacheService,
    private readonly repository: PromotionsRepository,
    private readonly mutationRepository: PromotionMutationRepository,
    private readonly attributionRepository: PromotionAttributionRepository,
  ) {}

  // ── Lookup de candidato (ML API — necessário apenas no webhook handler) ───────

  /**
   * Busca um candidato de promoção no ML para descobrir o promotion_id e type.
   * Única chamada ML que o webhook handler precisa fazer antes de syncSinglePromotion.
   */
  async getCandidate(
    marketplaceAccountId: string,
    candidateId: string,
  ): Promise<MLPromotionCandidate> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    return integration.getPromotionCandidate(
      marketplaceAccountId,
      candidateId,
    );
  }

  async getOffer(
    marketplaceAccountId: string,
    offerId: string,
  ): Promise<{ item_id: string; promotion_id: string; type: string }> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    const offer = await integration.getPromotionOffer(marketplaceAccountId, offerId);
    return {
      item_id: offer.item_id,
      promotion_id: offer.promotion_id,
      type: offer.type,
    };
  }

  // ── Leitura (DB only) ────────────────────────────────────────────────────────

  async listPromotions(marketplaceAccountId: string): Promise<PromotionsListResult> {
    return this.listPromotionsForAccounts([marketplaceAccountId]);
  }

  async listPromotionsForAccounts(
    marketplaceAccountIds: string[],
  ): Promise<PromotionsListResult> {
    const promotions = await this.repository.findByAccounts(marketplaceAccountIds);
    const results = promotions.map((p) => this.mapPromotion(p));
    return {
      results,
      paging: { offset: 0, limit: results.length, total: results.length },
    };
  }

  async getPromotionWithItems(
    marketplaceAccountId: string,
    mlPromotionId: string,
  ): Promise<PromotionWithItems> {
    const record = await this.repository.findByMlIdWithItems(
      mlPromotionId,
      marketplaceAccountId,
    );
    const account = await this.accountRepository.findById(marketplaceAccountId);
    const accountTaxRate = account?.taxRatePercent ?? 0;

    if (!record) {
      return {
        promotion: {
          id: mlPromotionId,
          marketplaceAccountId,
          marketplace: account?.marketplace ?? "",
          type: "",
          status: "",
          start_date: null,
          finish_date: null,
          deadline_date: null,
          name: "Promoção não encontrada",
          sub_type: null,
          has_participation: false,
          benefits: null,
        },
        items: [],
        totalItems: 0,
        avgDiscountPercent: 0,
        projectedProfit: null,
      };
    }

    // Enriquece com cost/title/thumbnail do catálogo local
    const mlItemIds = record.items.map((i) => i.mlItemId);
    const localItems = await this.itemRepository.findByExternalIdsForAccount(
      mlItemIds,
      marketplaceAccountId,
    );
    const priceMutationEligibility =
      await this.itemRepository.findPromotionPriceMutationEligibilityForAccount(
        mlItemIds,
        marketplaceAccountId,
      );

    const localMap = new Map(localItems.map((i) => [i.externalId, i]));
    const priceMutationEligibilityMap = new Map(
      priceMutationEligibility.map((item) => [item.externalId, item]),
    );
    const composerConfig =
      await this.mutationRepository.findLatestComposerConfigForCampaign(
        marketplaceAccountId,
        record.mlId,
      );
    const financialEstimates =
      await this.buildPromotionItemFinancialEstimateMap(
        marketplaceAccountId,
        mlItemIds,
      );
    const hasMeliCoparticipation =
      this.promotionHasMeliCoparticipation(record);
    const sellerCampaignParticipationRows = hasMeliCoparticipation
      ? await this.repository.findSellerCampaignParticipationsForItems(
          marketplaceAccountId,
          mlItemIds,
          record.mlId,
        )
      : [];
    const sellerCampaignParticipationsByItemId =
      this.buildSellerCampaignParticipationMap(sellerCampaignParticipationRows);

    const enriched: PromotionItemEnriched[] = record.items.map((item) => {
      const local = localMap.get(item.mlItemId);
      const cost = local?.cost ?? null;
      const financialEstimate = this.repriceFinancialEstimate(
        financialEstimates.get(item.mlItemId),
        item.dealPrice > 0 ? item.dealPrice : null,
      );
      const hasEffectiveDealPrice = !(
        item.status === "candidate" && item.dealPrice <= 0
      );
      const effectiveDealPrice = hasEffectiveDealPrice ? item.dealPrice : null;
      const effectiveDiscountPercent = hasEffectiveDealPrice
        ? item.discountPercent
        : null;
      const meliPercent = item.meliPercent ?? record.benefitMeliPercent ?? null;
      const sellerPercent =
        item.sellerPercent ?? record.benefitSellerPercent ?? null;
      const meliSubsidyAmount =
        effectiveDealPrice !== null &&
        meliPercent !== null &&
        item.originalPrice > 0
          ? item.originalPrice * (meliPercent / 100)
          : null;
      const sellerDiscountAmount =
        sellerPercent !== null && item.originalPrice > 0
          ? item.originalPrice * (sellerPercent / 100)
          : null;
      const realRevenue =
        effectiveDealPrice !== null
          ? effectiveDealPrice + (meliSubsidyAmount ?? 0)
          : null;
      const accountTaxAmount =
        effectiveDealPrice !== null ? effectiveDealPrice * (accountTaxRate / 100) : null;
      const feeAmount =
        effectiveDealPrice !== null &&
        financialEstimate.estimatedMarketplaceFeeRatePercent !== null
          ? effectiveDealPrice *
            (financialEstimate.estimatedMarketplaceFeeRatePercent / 100)
          : null;
      const shippingCost = financialEstimate.estimatedShippingCost;
      const estimatedProceedsAmount =
        realRevenue !== null &&
        feeAmount !== null &&
        shippingCost !== null
          ? realRevenue - feeAmount - shippingCost
          : null;
      const grossProfit =
        cost !== null &&
        realRevenue !== null &&
        realRevenue > 0 &&
        estimatedProceedsAmount !== null
          ? estimatedProceedsAmount - cost - (accountTaxAmount ?? 0)
          : null;
      const marginPercent =
        grossProfit !== null && realRevenue !== null && realRevenue > 0
          ? (grossProfit / realRevenue) * 100
          : null;
      return {
        mlItemId: item.mlItemId,
        offerId: item.offerId,
        refId: item.refId,
        title: local?.title ?? item.mlItemId,
        thumbnail: local?.thumbnail ?? null,
        sku: local?.sku ?? null,
        status: item.status,
        originalPrice: item.originalPrice,
        currentPrice: local?.price ?? null,
        priceAutomationEnabled: local?.priceAutomationEnabled ?? null,
        priceAutomationSyncedAt:
          local?.priceAutomationSyncedAt?.toISOString() ?? null,
        hasVariations:
          (priceMutationEligibilityMap.get(item.mlItemId)?.variationCount ?? 0) > 0,
        dealPrice: item.dealPrice,
        effectiveDealPrice,
        discountPercent: item.discountPercent,
        effectiveDiscountPercent,
        priceMode: this.resolvePromotionPriceMode(record.type),
        fixedPercentage: item.fixedPercentage,
        fixedAmount: item.fixedAmount,
        meliPercent,
        sellerPercent,
        meliSubsidyAmount:
          meliSubsidyAmount !== null
            ? this.roundMoney(meliSubsidyAmount)
            : null,
        sellerDiscountAmount:
          sellerDiscountAmount !== null
            ? this.roundMoney(sellerDiscountAmount)
            : null,
        realRevenue: realRevenue !== null ? this.roundMoney(realRevenue) : null,
        estimatedProceedsAmount:
          estimatedProceedsAmount !== null
            ? this.roundMoney(estimatedProceedsAmount)
            : null,
        minDiscountedPrice: item.minDiscountedPrice,
        maxDiscountedPrice: item.maxDiscountedPrice,
        suggestedDiscountedPrice: item.suggestedPrice,
        cost,
        grossProfit:
          grossProfit !== null ? Math.round(grossProfit * 100) / 100 : null,
        marginPercent:
          marginPercent !== null ? Math.round(marginPercent * 10) / 10 : null,
        accountTaxRatePercent: accountTaxRate,
        accountTaxAmount:
          accountTaxAmount !== null ? this.roundMoney(accountTaxAmount) : null,
        sellerCampaignParticipations:
          sellerCampaignParticipationsByItemId.get(item.mlItemId) ?? [],
        ...financialEstimate,
        estimatedMarketplaceFeeAmount:
          feeAmount !== null ? this.roundMoney(feeAmount) : null,
        topDealPrice: item.topDealPrice,
        stock:
          item.stockMin !== null || item.remainingStock !== null
            ? {
                min: item.stockMin ?? undefined,
                max: item.stockMax ?? undefined,
                remaining_stock: item.remainingStock ?? undefined,
              }
            : null,
      };
    });

    const itemsWithProfit = enriched.filter((i) => i.grossProfit !== null);
    const projectedProfit =
      itemsWithProfit.length > 0
        ? itemsWithProfit.reduce((acc, i) => acc + (i.grossProfit ?? 0), 0)
        : null;

    const itemsWithEffectiveDiscount = enriched.filter(
      (i) => i.effectiveDiscountPercent !== null,
    );
    const totalDiscount = itemsWithEffectiveDiscount.reduce(
      (acc, i) => acc + (i.effectiveDiscountPercent ?? 0),
      0,
    );
    const avgDiscountPercent =
      itemsWithEffectiveDiscount.length > 0
        ? Math.round((totalDiscount / itemsWithEffectiveDiscount.length) * 10) / 10
        : 0;

    return {
      promotion: this.mapPromotion(record),
      items: enriched,
      totalItems: record.items.length,
      avgDiscountPercent,
      projectedProfit,
      composerConfig,
    };
  }

  async listCampaignCandidates(
    marketplaceAccountId: string,
    options: ListCampaignCandidatesOptions = {},
  ): Promise<PromotionCatalogItemsResult> {
    const page = normalizePositiveInteger(options.page, 1);
    const pageSize = Math.min(
      normalizePositiveInteger(
        options.pageSize,
        CATALOG_CANDIDATES_DEFAULT_PAGE_SIZE,
      ),
      CATALOG_CANDIDATES_MAX_PAGE_SIZE,
    );
    const result = await this.itemRepository.findPromotionCandidateItems(
      marketplaceAccountId,
      {
        search: options.search,
        onlyWithCost: options.onlyWithCost,
        page,
        limit: pageSize,
      },
    );
    const financialEstimates =
      await this.buildPromotionItemFinancialEstimateMap(
        marketplaceAccountId,
        result.items.map((item) => item.externalId),
      );
    const priceMutationEligibility =
      await this.itemRepository.findPromotionPriceMutationEligibilityForAccount(
        result.items.map((item) => item.externalId),
        marketplaceAccountId,
      );
    const priceMutationEligibilityMap = new Map(
      priceMutationEligibility.map((item) => [item.externalId, item]),
    );

    return {
      items: result.items.map((item) => {
        const eligibility = priceMutationEligibilityMap.get(item.externalId);
        const financialEstimate = this.repriceFinancialEstimate(
          financialEstimates.get(item.externalId),
          item.price,
        );
        return {
          mlItemId: item.externalId,
          title: item.title,
          thumbnail: item.thumbnail ?? null,
          status: item.status,
          originalPrice: item.price,
          priceAutomationEnabled: item.priceAutomationEnabled ?? null,
          priceAutomationSyncedAt:
            item.priceAutomationSyncedAt?.toISOString() ?? null,
          hasVariations: (eligibility?.variationCount ?? 0) > 0,
          availableQty: item.availableQty,
          soldQty: item.soldQty,
          // A simulacao nao identifica uma variacao; portanto nao inventa um
          // custo medio/unico para produtos variaveis.
          cost: (eligibility?.variationCount ?? 0) > 0 ? null : item.cost ?? null,
          sku: item.sku ?? null,
          ...financialEstimate,
        };
      }),
      paging: {
        page: result.page,
        pageSize: result.limit,
        total: result.total,
        totalPages: result.totalPages,
        offset: (result.page - 1) * result.limit,
        limit: result.limit,
        hasNextPage: result.page < result.totalPages,
        hasPreviousPage: result.page > 1,
      },
    };
  }

  async validateParticipationItems(
    marketplaceAccountId: string,
    promotionId: string,
    promotionType: string,
    items: Array<{ mlItemId: string; offerId?: string | null }>,
  ): Promise<void> {
    const record = await this.repository.findByMlIdWithItems(
      promotionId,
      marketplaceAccountId,
    );
    if (!record) {
      throw new BadRequestException(
        `Campanha ${promotionId} não encontrada. Sincronize as promoções e tente novamente.`,
      );
    }

    const normalizedType = this.normalizePromotionMutationType(promotionType);
    if (record.type !== normalizedType) {
      throw new BadRequestException(
        `A campanha ${promotionId} foi sincronizada como ${record.type}, não como ${normalizedType}.`,
      );
    }

    const candidates = new Map(
      record.items
        .filter((item) => item.status === "candidate")
        .map((item) => [item.mlItemId, item]),
    );

    for (const input of items) {
      const candidate = candidates.get(input.mlItemId);
      if (!candidate) {
        throw new BadRequestException(
          `O anúncio ${input.mlItemId} não está elegível para a campanha ${promotionId}.`,
        );
      }

      if (
        this.requiresOfferId(normalizedType) &&
        (!input.offerId || input.offerId !== candidate.offerId)
      ) {
        throw new BadRequestException(
          `O convite do anúncio ${input.mlItemId} está desatualizado. Atualize a campanha antes de participar.`,
        );
      }
    }
  }

  async estimateMarketplaceFeeRate(
    marketplaceAccountId: string,
    _timezone = "America/Sao_Paulo",
  ): Promise<MarketplaceFeeEstimate> {
    const cacheKey = `promotions:marketplace-fee-estimate:v1:${marketplaceAccountId}:${MARKETPLACE_FEE_ESTIMATE_DAYS}d`;
    const cached = await this.safeCacheGet<MarketplaceFeeEstimate>(cacheKey);
    if (cached) return cached;

    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) {
      return this.defaultMarketplaceFeeEstimate(marketplaceAccountId);
    }

    const to = new Date();
    const from = new Date(
      to.getTime() - MARKETPLACE_FEE_ESTIMATE_DAYS * 24 * 60 * 60 * 1000,
    );
    const orders =
      await this.orderRepository.findRecentConfirmedOrdersForMarketplaceFeeEstimate(
        account.userId,
        marketplaceAccountId,
        from,
        to,
        MARKETPLACE_FEE_ESTIMATE_SAMPLE_LIMIT,
      );

    let feeAmount = 0;
    let revenueAmount = 0;
    let sampleItems = 0;
    const orderIdsWithFee = new Set<number>();

    orders.forEach((order, orderIndex) => {
      const items = Array.isArray(order.orderItems)
        ? (order.orderItems as Array<Record<string, unknown>>)
        : [];

      for (const item of items) {
        const saleFee = this.numberFromUnknown(item.saleFee ?? item.sale_fee);
        const unitPrice = this.numberFromUnknown(
          item.unitPrice ?? item.unit_price,
        );
        const quantity = this.numberFromUnknown(item.quantity) ?? 1;

        if (saleFee === null || unitPrice === null || quantity <= 0) continue;

        const itemRevenue = unitPrice * quantity;
        if (itemRevenue <= 0) continue;

        feeAmount += saleFee * quantity;
        revenueAmount += itemRevenue;
        sampleItems++;
        orderIdsWithFee.add(orderIndex);
      }
    });

    const hasHistoricalEstimate = revenueAmount > 0 && feeAmount > 0;
    const estimate: MarketplaceFeeEstimate = hasHistoricalEstimate
      ? {
          marketplaceAccountId,
          ratePercent: this.roundPercent((feeAmount / revenueAmount) * 100),
          source: "historical",
          sampleOrders: orderIdsWithFee.size,
          sampleItems,
          revenueAmount: this.roundMoney(revenueAmount),
          feeAmount: this.roundMoney(feeAmount),
          days: MARKETPLACE_FEE_ESTIMATE_DAYS,
          generatedAt: new Date().toISOString(),
          cacheTtlSeconds: MARKETPLACE_FEE_ESTIMATE_CACHE_TTL_SECONDS,
        }
      : this.defaultMarketplaceFeeEstimate(marketplaceAccountId);

    await this.safeCacheSet(cacheKey, estimate);
    return estimate;
  }

  private async buildPromotionItemFinancialEstimateMap(
    marketplaceAccountId: string,
    itemIds: string[],
  ): Promise<Map<string, PromotionItemFinancialEstimateFields>> {
    const remaining = new Set(
      itemIds
        .map((itemId) => itemId.trim())
        .filter((itemId) => itemId.length > 0),
    );
    const estimates = new Map<string, PromotionItemFinancialEstimateFields>();
    if (remaining.size === 0) return estimates;

    const orders =
      await this.orderRepository.findRecentConfirmedOrdersForPromotionItemEstimates(
        marketplaceAccountId,
        PROMOTION_ITEM_FINANCIAL_ESTIMATE_ORDER_LIMIT,
      );

    const sortedOrders = [...orders].sort(
      (a, b) =>
        this.promotionEstimateReferenceDate(b).getTime() -
        this.promotionEstimateReferenceDate(a).getTime(),
    );

    for (const order of sortedOrders) {
      if (remaining.size === 0) break;

      const orderItems = this.extractPromotionEstimateOrderItems(
        order.orderItems,
      );
      if (orderItems.length === 0) continue;

      const totalUnits = orderItems.reduce(
        (sum, item) => sum + item.quantity,
        0,
      );
      if (totalUnits !== 1) continue;

      const item = orderItems.find(
        (entry) => entry.quantity === 1 && remaining.has(entry.itemId),
      );
      if (!item) continue;

      const feeRatePercent =
        item.saleFee !== null && item.unitPrice !== null && item.unitPrice > 0
          ? this.roundPercent((item.saleFee / item.unitPrice) * 100)
          : null;
      const shippingCost =
        order.shippingCostSyncedAt !== null
          ? this.roundMoney(order.shippingCost)
          : null;

      estimates.set(item.itemId, {
        estimatedMarketplaceFeeRatePercent: feeRatePercent,
        estimatedMarketplaceFeeAmount:
          item.saleFee !== null ? this.roundMoney(item.saleFee) : null,
        estimatedShippingCost: shippingCost,
        financialEstimateSource: "last_single_unit_sale",
        estimateSourceOrderId: order.externalId,
        estimateSourceOrderDate:
          this.promotionEstimateReferenceDate(order).toISOString(),
      });
      remaining.delete(item.itemId);
    }

    return estimates;
  }

  private repriceFinancialEstimate(
    estimate: PromotionItemFinancialEstimateFields | undefined,
    price: number | null,
  ): PromotionItemFinancialEstimateFields {
    const resolved = estimate ?? this.emptyFinancialEstimate();
    return {
      ...resolved,
      estimatedMarketplaceFeeAmount:
        price !== null &&
        price > 0 &&
        resolved.estimatedMarketplaceFeeRatePercent !== null
          ? this.roundMoney(
              price * (resolved.estimatedMarketplaceFeeRatePercent / 100),
            )
          : null,
    };
  }

  private emptyFinancialEstimate(): PromotionItemFinancialEstimateFields {
    return {
      estimatedMarketplaceFeeRatePercent: null,
      estimatedMarketplaceFeeAmount: null,
      estimatedShippingCost: null,
      financialEstimateSource: "none",
      estimateSourceOrderId: null,
      estimateSourceOrderDate: null,
    };
  }

  private extractPromotionEstimateOrderItems(
    rawItems: unknown,
  ): PromotionEstimateOrderItem[] {
    if (!Array.isArray(rawItems)) return [];

    return rawItems.flatMap((rawItem) => {
      if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
        return [];
      }
      const item = rawItem as Record<string, unknown>;
      const itemId =
        typeof item.itemId === "string"
          ? item.itemId
          : typeof item.item_id === "string"
            ? item.item_id
            : null;
      if (!itemId) return [];

      const quantity = this.numberFromUnknown(item.quantity) ?? 1;
      if (!Number.isFinite(quantity) || quantity <= 0) return [];

      return [
        {
          itemId,
          quantity,
          unitPrice: this.numberFromUnknown(item.unitPrice ?? item.unit_price),
          saleFee: this.numberFromUnknown(item.saleFee ?? item.sale_fee),
        },
      ];
    });
  }

  private promotionEstimateReferenceDate(order: {
    dateClosed: Date | null;
    dateCreated: Date;
  }): Date {
    return order.dateClosed ?? order.dateCreated;
  }

  // ── Sync (ML API → banco) ────────────────────────────────────────────────────

  /**
   * Sincroniza todas as promoções e seus itens para uma conta.
   * Chamado pelo onboarding e potencialmente por reconcile futuro.
   */
  async syncAllFromML(marketplaceAccountId: string): Promise<PromotionsSyncResult> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) {
      throw new Error(`MarketplaceAccount ${marketplaceAccountId} não encontrada`);
    }
    const integration = this.integrationsService.resolve(account.marketplace);

    this.logger.log(
      `[PromotionsService] syncAllFromML iniciado para conta ${marketplaceAccountId}`,
    );

    const { results: promotions } = await integration.listUserPromotions(
      marketplaceAccountId,
      account.externalId,
    );

    let synced = 0;
    const syncedPromotionIds: string[] = [];
    const failures: PromotionsSyncFailure[] = [];
    for (const mlPromo of promotions) {
      const result = await this.syncSinglePromotionDetailedInternal(
        marketplaceAccountId,
        mlPromo.id,
        mlPromo.type,
        account.userId,
        account.marketplace,
        account.externalId,
        mlPromo,
      );
      if (result.failure) {
        failures.push(result.failure);
        this.logger.warn(
          `[PromotionsService] syncAllFromML: falha ao sincronizar promoção ${mlPromo.id} — ${result.failure.error}`,
        );
        continue;
      }
      synced++;
      syncedPromotionIds.push(mlPromo.id);
    }

    this.logger.log(
      `[PromotionsService] syncAllFromML concluído para conta ${marketplaceAccountId}: ${synced}/${promotions.length} promoções`,
    );
    return { synced, syncedPromotionIds, failures };
  }

  async reconcileFromML(marketplaceAccountId: string): Promise<PromotionsSyncResult> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) {
      throw new Error(`MarketplaceAccount ${marketplaceAccountId} não encontrada`);
    }
    const integration = this.integrationsService.resolve(account.marketplace);

    this.logger.log(
      `[PromotionsService] reconcileFromML iniciado para conta ${marketplaceAccountId}`,
    );

    const { results: promotions } = await integration.listUserPromotions(
      marketplaceAccountId,
      account.externalId,
    );
    const mlIdsToKeep = promotions.map((promotion) => promotion.id);

    let synced = 0;
    const syncedPromotionIds: string[] = [];
    const failures: PromotionsSyncFailure[] = [];
    for (const mlPromo of promotions) {
      const result = await this.syncSinglePromotionDetailedInternal(
        marketplaceAccountId,
        mlPromo.id,
        mlPromo.type,
        account.userId,
        account.marketplace,
        account.externalId,
        mlPromo,
      );
      if (result.failure) {
        failures.push(result.failure);
        this.logger.warn(
          `[PromotionsService] reconcileFromML: falha ao sincronizar promoção ${mlPromo.id} — ${result.failure.error}`,
        );
        continue;
      }
      synced++;
      syncedPromotionIds.push(mlPromo.id);
    }

    await this.repository.deleteMissingByAccount(
      marketplaceAccountId,
      mlIdsToKeep,
    );

    this.logger.log(
      `[PromotionsService] reconcileFromML concluído para conta ${marketplaceAccountId}: ${synced}/${promotions.length} promoções sincronizadas`,
    );
    return { synced, syncedPromotionIds, failures };
  }

  /**
   * Sincroniza uma promoção específica (usada por webhook handlers).
   * Retorna o PromotionRecord persistido, ou null em caso de falha.
   */
  async syncSinglePromotion(
    marketplaceAccountId: string,
    mlPromotionId: string,
    promotionType?: string,
  ): Promise<PromotionRecord | null> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) {
      this.logger.warn(
        `[PromotionsService] syncSinglePromotion: conta ${marketplaceAccountId} não encontrada`,
      );
      return null;
    }

    const result = await this.syncSinglePromotionDetailedInternal(
      marketplaceAccountId,
      mlPromotionId,
      promotionType,
      account.userId,
      account.marketplace,
      account.externalId,
    );
    if (result.failure) {
      this.logger.error(
        `[PromotionsService] syncSinglePromotion: falha para promoção ${mlPromotionId} — ${result.failure.error}`,
      );
      return null;
    }

    return result.promotion;
  }

  async syncSinglePromotionDetailed(
    marketplaceAccountId: string,
    mlPromotionId: string,
    promotionType?: string,
  ): Promise<{ promotion: PromotionRecord | null; failure: PromotionsSyncFailure | null }> {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) {
      return {
        promotion: null,
        failure: {
          promotionId: mlPromotionId,
          promotionType: promotionType ?? null,
          statusCode: null,
          error: `MarketplaceAccount ${marketplaceAccountId} não encontrada`,
          retryable: false,
        },
      };
    }

    return this.syncSinglePromotionDetailedInternal(
      marketplaceAccountId,
      mlPromotionId,
      promotionType,
      account.userId,
      account.marketplace,
      account.externalId,
    );
  }

  // ── Escrita (ML API → banco) ─────────────────────────────────────────────────

  async createCampaign(
    marketplaceAccountId: string,
    input: CreateCampaignInput,
  ): Promise<MLSellerPromotion> {
    const campaign = await this.createCampaignOnMarketplace(marketplaceAccountId, input);
    // Persiste assincronamente — falha não bloqueia o retorno ao usuário
    this.syncSinglePromotion(marketplaceAccountId, campaign.id, campaign.type).catch(
      (err) =>
        this.logger.warn(
          `[PromotionsService] createCampaign: sync pós-criação falhou — ${String(err)}`,
        ),
    );
    return campaign;
  }

  async createCampaignOnMarketplace(
    marketplaceAccountId: string,
    input: CreateCampaignInput,
  ): Promise<MLSellerPromotion> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    return integration.createSellerCampaign(
      marketplaceAccountId,
      {
        name: input.name,
        start_date: input.startDate,
        finish_date: input.finishDate,
      },
    );
  }

  async updateCampaign(
    marketplaceAccountId: string,
    promotionId: string,
    input: UpdateCampaignInput,
  ): Promise<MLSellerPromotion> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    const campaign = await integration.updateSellerCampaign(
      marketplaceAccountId,
      promotionId,
      {
      ...(input.name ? { name: input.name } : {}),
      ...(input.startDate ? { start_date: input.startDate } : {}),
      ...(input.finishDate ? { finish_date: input.finishDate } : {}),
      },
    );
    this.syncSinglePromotion(marketplaceAccountId, promotionId, campaign.type).catch(
      (err) =>
        this.logger.warn(
          `[PromotionsService] updateCampaign: sync pós-atualização falhou — ${String(err)}`,
        ),
    );
    return campaign;
  }

  async deleteCampaign(
    marketplaceAccountId: string,
    promotionId: string,
  ): Promise<void> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    await integration.deleteSellerCampaign(
      marketplaceAccountId,
      promotionId,
    );
    await this.repository.deleteByMlId(promotionId, marketplaceAccountId);
  }

  async getListingPriceState(
    marketplaceAccountId: string,
    mlItemId: string,
  ): Promise<PromotionListingPriceState> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    const state = await integration.getListingPriceState(
      marketplaceAccountId,
      mlItemId,
    );
    if (Number.isFinite(state.price) && state.price > 0) {
      await this.itemRepository.updatePriceByExternalIdForAccount(
        marketplaceAccountId,
        mlItemId,
        state.price,
      );
    }
    return state;
  }

  async updateItemListingPrice(
    marketplaceAccountId: string,
    mlItemId: string,
    price: number,
  ): Promise<{ price: number }> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    const result = await integration.updateItemListingPrice(
      marketplaceAccountId,
      mlItemId,
      price,
    );
    await this.itemRepository.updatePriceByExternalIdForAccount(
      marketplaceAccountId,
      mlItemId,
      result.price,
    );
    return result;
  }

  async addItem(
    marketplaceAccountId: string,
    mlItemId: string,
    input: AddPromotionItemInput,
  ): Promise<{ price: number; original_price: number }> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    await this.assertMinimumDiscountForItem(
      marketplaceAccountId,
      mlItemId,
      input,
    );
    const payload = this.buildAddItemPayload(input);
    try {
      return await integration.addItemToPromotion(
        marketplaceAccountId,
        mlItemId,
        payload,
      );
    } catch (err) {
      this.throwPromotionProviderMutationError(err);
    }
  }

  async updateItem(
    marketplaceAccountId: string,
    mlItemId: string,
    input: UpdatePromotionItemInput,
  ): Promise<{ price: number; original_price: number }> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    await this.assertMinimumDiscountForItem(
      marketplaceAccountId,
      mlItemId,
      input,
    );
    const payload = this.buildUpdateItemPayload(input);
    try {
      return await integration.updateItemInPromotion(
        marketplaceAccountId,
        mlItemId,
        payload,
      );
    } catch (err) {
      this.throwPromotionProviderMutationError(err);
    }
  }

  async reapplyItem(
    marketplaceAccountId: string,
    mlItemId: string,
    input: UpdatePromotionItemInput,
  ): Promise<{ price: number; original_price: number }> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    await this.assertMinimumDiscountForItem(
      marketplaceAccountId,
      mlItemId,
      input,
    );

    const record = await this.repository.findByMlIdWithItems(
      input.promotionId,
      marketplaceAccountId,
    );
    const currentItem = record?.items.find((item) => item.mlItemId === mlItemId);

    if (!currentItem) {
      throw new BadRequestException(
        `Item ${mlItemId} não encontrado na campanha ${input.promotionId}. Sincronize a campanha e tente novamente.`,
      );
    }

    const removeInput = this.buildRemoveItemInput(
      input.promotionId,
      input.promotionType,
      input.offerId ?? currentItem.offerId ?? undefined,
    );
    const preservedTopDealPrice =
      input.topDealPrice ??
      (currentItem.topDealPrice !== null &&
      currentItem.topDealPrice !== undefined &&
      (input.dealPrice === undefined || currentItem.topDealPrice < input.dealPrice)
        ? currentItem.topDealPrice
        : undefined);
    const addPayload = this.buildAddItemPayload({
      promotionId: input.promotionId,
      promotionType: input.promotionType,
      dealPrice: input.dealPrice,
      topDealPrice: preservedTopDealPrice,
      stock: input.stock,
      offerId: input.offerId ?? currentItem.offerId ?? undefined,
    });
    const rollbackPayload = this.buildAddItemPayload({
      promotionId: input.promotionId,
      promotionType: input.promotionType,
      dealPrice: currentItem.dealPrice,
      topDealPrice: currentItem.topDealPrice ?? undefined,
      stock: input.stock,
      offerId: currentItem.offerId ?? input.offerId,
    });

    await integration.removeItemFromPromotion(
      marketplaceAccountId,
      mlItemId,
      removeInput,
    );

    try {
      const result = await integration.addItemToPromotion(
        marketplaceAccountId,
        mlItemId,
        addPayload,
      );
      await this.syncSinglePromotion(
        marketplaceAccountId,
        input.promotionId,
        input.promotionType,
      );
      return result;
    } catch (err) {
      try {
        await integration.addItemToPromotion(
          marketplaceAccountId,
          mlItemId,
          rollbackPayload,
        );
        await this.syncSinglePromotion(
          marketplaceAccountId,
          input.promotionId,
          input.promotionType,
        );
      } catch (rollbackErr) {
        this.logger.error(
          `[PromotionsService] reapplyItem: falha ao restaurar item ${mlItemId} na promoção ${input.promotionId}: ${String(rollbackErr)}`,
        );
      }

      this.throwPromotionProviderMutationError(err);
    }
  }

  async removeItem(
    marketplaceAccountId: string,
    mlItemId: string,
    promotionId: string,
    promotionType: string,
    offerId?: string,
  ): Promise<void> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    return integration.removeItemFromPromotion(
      marketplaceAccountId,
      mlItemId,
      this.buildRemoveItemInput(promotionId, promotionType, offerId),
    );
  }

  async duplicateCampaign(
    marketplaceAccountId: string,
    input: DuplicateCampaignInput,
  ): Promise<MLSellerPromotion> {
    const integration = await this.getIntegrationByAccountId(marketplaceAccountId);
    const campaign = await integration.createSellerCampaign(marketplaceAccountId, {
      name: input.name,
      start_date: input.startDate,
      finish_date: input.finishDate,
    });

    for (const item of input.items) {
      try {
        await integration.addItemToPromotion(marketplaceAccountId, item.mlItemId, {
          promotion_id: campaign.id,
          promotion_type: "SELLER_CAMPAIGN",
          deal_price: item.dealPrice,
          ...(item.topDealPrice ? { top_deal_price: item.topDealPrice } : {}),
        });
      } catch (err) {
        if (err instanceof MlRateLimitError) {
          throw err;
        }
        this.logger.warn(
          `[duplicateCampaign] Falha ao adicionar item ${item.mlItemId} na campanha ${campaign.id}: ${String(err)}`,
        );
      }
    }

    // Persiste a nova campanha + itens no banco
    this.syncSinglePromotion(marketplaceAccountId, campaign.id, campaign.type).catch(
      (err) =>
        this.logger.warn(
          `[PromotionsService] duplicateCampaign: sync pós-duplicação falhou — ${String(err)}`,
        ),
    );

    this.logger.log(
      `[duplicateCampaign] Campanha ${campaign.id} criada com ${input.items.length} item(ns) tentados`,
    );

    return campaign;
  }

  // ── Helpers privados ─────────────────────────────────────────────────────────

  private promotionHasMeliCoparticipation(
    record: PromotionWithItemsRecord,
  ): boolean {
    return (
      (record.benefitMeliPercent ?? 0) > 0 ||
      record.items.some((item) => (item.meliPercent ?? 0) > 0)
    );
  }

  private buildSellerCampaignParticipationMap(
    rows: SellerCampaignParticipationRecord[],
  ): Map<string, PromotionSellerCampaignParticipation[]> {
    const byItemId = new Map<string, PromotionSellerCampaignParticipation[]>();

    rows.forEach((row) => {
      const participations = byItemId.get(row.mlItemId) ?? [];
      participations.push(this.mapSellerCampaignParticipation(row));
      byItemId.set(row.mlItemId, participations);
    });

    return byItemId;
  }

  private mapSellerCampaignParticipation(
    row: SellerCampaignParticipationRecord,
  ): PromotionSellerCampaignParticipation {
    return {
      promotionId: row.promotion.mlId,
      name: row.promotion.name,
      status: row.promotion.status,
      itemStatus: row.status,
      originalPrice: row.originalPrice,
      dealPrice: row.dealPrice,
      discountPercent: row.discountPercent,
      meliPercent: row.meliPercent ?? row.promotion.benefitMeliPercent ?? null,
      sellerPercent:
        row.sellerPercent ?? row.promotion.benefitSellerPercent ?? null,
      startDate: row.promotion.startDate?.toISOString() ?? null,
      finishDate: row.promotion.finishDate?.toISOString() ?? null,
    };
  }

  /** Mapeia Prisma Promotion → shape snake_case compatível com o frontend */
  private mapPromotion(p: Promotion | PromotionListRecord): PromotionRecord {
    const participatingItems =
      "_count" in p
        ? (p._count?.items ?? 0)
        : "items" in p && Array.isArray(p.items)
          ? p.items.filter((item) =>
              PROMOTION_PARTICIPATING_ITEM_STATUSES.has(item.status),
            ).length
          : 0;

    return {
      id: p.mlId,
      marketplaceAccountId: p.marketplaceAccountId,
      marketplace: p.marketplace,
      type: p.type,
      status: p.status,
      start_date: p.startDate?.toISOString() ?? null,
      finish_date: p.finishDate?.toISOString() ?? null,
      deadline_date: p.deadlineDate?.toISOString() ?? null,
      name: p.name,
      sub_type: p.subType ?? null,
      has_participation: participatingItems > 0,
      benefits:
        p.benefitType || p.benefitMeliPercent != null || p.benefitSellerPercent != null
          ? {
              type: p.benefitType ?? "",
              ...(p.benefitMeliPercent != null
                ? { meli_percent: p.benefitMeliPercent }
                : {}),
              ...(p.benefitSellerPercent != null
                ? { seller_percent: p.benefitSellerPercent }
                : {}),
            }
          : null,
    };
  }

  /** Mapeia MLSellerPromotion → UpsertPromotionInput para persistência */
  private mapMLPromotionToInput(
    mlPromo: MLSellerPromotion,
    marketplaceAccountId: string,
    userId: string,
    marketplace: string,
    items: MLPromotionItem[] = [],
  ): UpsertPromotionInput {
    const startDate = this.resolvePromotionStartDate(mlPromo, items);
    const finishDate = this.resolvePromotionFinishDate(mlPromo, items);
    const deadlineDate = this.parseOptionalPromotionDate(mlPromo.deadline_date);

    return {
      mlId: mlPromo.id,
      marketplaceAccountId,
      userId,
      marketplace,
      type: mlPromo.type,
      status: mlPromo.status,
      name: mlPromo.name ?? mlPromo.id,
      startDate,
      finishDate,
      deadlineDate,
      subType: mlPromo.sub_type ?? null,
      benefitType: mlPromo.benefits?.type ?? null,
      benefitMeliPercent: mlPromo.benefits?.meli_percent ?? null,
      benefitSellerPercent: mlPromo.benefits?.seller_percent ?? null,
    };
  }

  /** Mapeia MLPromotionItem[] → UpsertPromotionItemInput[] para persistência */
  private mapMLItemsToInputs(
    items: MLPromotionItem[],
    promotionDbId: string,
    marketplaceAccountId: string,
    promotionType: string,
    campaignBenefits?: MLSellerPromotion["benefits"],
  ): UpsertPromotionItemInput[] {
    return items.map((mlItem) => {
      const meliPercent =
        mlItem.meli_percentage ?? campaignBenefits?.meli_percent ?? null;
      const sellerPercent =
        mlItem.seller_percentage ?? campaignBenefits?.seller_percent ?? null;
      const { originalPrice, dealPrice, suggestedPrice } =
        this.resolvePromotionItemPrices(
          mlItem,
          promotionType,
          meliPercent,
          sellerPercent,
        );
      const discountPercent = this.resolvePromotionItemDiscountPercent(
        mlItem,
        originalPrice,
        dealPrice,
      );

      return {
        promotionId: promotionDbId,
        marketplaceAccountId,
        mlItemId: mlItem.id,
        offerId: mlItem.offer_id ?? null,
        refId: mlItem.ref_id ?? null,
        status: mlItem.status,
        originalPrice,
        dealPrice,
        discountPercent,
        fixedPercentage: mlItem.fixed_percentage ?? null,
        fixedAmount: mlItem.fixed_amount ?? null,
        meliPercent,
        sellerPercent,
        minDiscountedPrice: mlItem.min_discounted_price ?? null,
        maxDiscountedPrice: mlItem.max_discounted_price ?? null,
        suggestedPrice,
        topDealPrice: mlItem.top_deal_price ?? null,
        stockMin: mlItem.stock?.min ?? null,
        stockMax: mlItem.stock?.max ?? null,
        remainingStock: mlItem.stock?.remaining_stock ?? null,
      };
    });
  }

  private mapMLItemsToOfferHistoryInputs(input: {
    items: MLPromotionItem[];
    promotion: Promotion;
    marketplaceAccountId: string;
    userId: string;
    marketplace: Marketplace;
    source: string;
  }): UpsertPromotionOfferHistoryInput[] {
    return input.items.map((mlItem) => {
      const pricing = this.resolvePromotionItemPrices(
        mlItem,
        input.promotion.type,
        mlItem.meli_percentage ?? input.promotion.benefitMeliPercent ?? null,
        mlItem.seller_percentage ??
          input.promotion.benefitSellerPercent ??
          null,
      );
      const originalPrice = pricing.originalPrice || null;
      const dealPrice = pricing.dealPrice || null;
      const discountPercent =
        originalPrice !== null && dealPrice !== null
          ? this.resolvePromotionItemDiscountPercent(
              mlItem,
              originalPrice,
              dealPrice,
            )
          : null;
      const offerId = mlItem.offer_id ?? null;

      return {
        historyKey: this.buildOfferHistoryKey({
          marketplaceAccountId: input.marketplaceAccountId,
          promotionMlId: input.promotion.mlId,
          promotionType: input.promotion.type,
          mlItemId: mlItem.id,
          offerId,
        }),
        marketplaceAccountId: input.marketplaceAccountId,
        userId: input.userId,
        marketplace: input.marketplace,
        promotionInternalId: input.promotion.id,
        promotionMlId: input.promotion.mlId,
        promotionType: input.promotion.type,
        mlItemId: mlItem.id,
        offerId,
        refId: mlItem.ref_id ?? null,
        status: mlItem.status,
        originalPrice,
        dealPrice,
        discountPercent,
        fixedPercentage: mlItem.fixed_percentage ?? null,
        fixedAmount: mlItem.fixed_amount ?? null,
        meliPercent: mlItem.meli_percentage ?? null,
        sellerPercent: mlItem.seller_percentage ?? null,
        startsAt:
          this.parseOptionalPromotionDate(mlItem.start_date) ??
          input.promotion.startDate,
        finishesAt:
          this.parseOptionalPromotionDate(
            mlItem.finish_date ?? mlItem.end_date,
          ) ?? input.promotion.finishDate,
        source: input.source,
        rawPayload: JSON.parse(JSON.stringify(mlItem)),
      };
    });
  }

  private buildOfferHistoryKey(input: {
    marketplaceAccountId: string;
    promotionMlId: string;
    promotionType: string;
    mlItemId: string;
    offerId?: string | null;
  }): string {
    return [
      input.marketplaceAccountId,
      input.promotionMlId,
      input.promotionType,
      input.mlItemId,
      input.offerId ?? "no-offer",
    ].join(":");
  }

  private async fetchAllPromotionItems(
    integration: Awaited<ReturnType<PromotionsService["getIntegrationByAccountId"]>>,
    marketplaceAccountId: string,
    promotion: Pick<
      MLSellerPromotion,
      "id" | "type" | "status" | "start_date" | "finish_date"
    >,
  ): Promise<MLPromotionItem[]> {
    const itemsById = new Map<string, MLPromotionItem>();
    const promotionStart = this.parseOptionalPromotionDate(promotion.start_date);
    const promotionFinish = this.parseOptionalPromotionDate(promotion.finish_date);
    let discardedOutsidePromotionWindow = 0;

    const mergeItems = (items: MLPromotionItem[]) => {
      for (const item of items) {
        // Campanhas SMART futuras podem retornar, para o mesmo item, o candidato
        // futuro e a oferta iniciada da geração anterior. A oferta antiga não
        // pertence ao período da promoção que está sendo sincronizada.
        if (
          !this.promotionItemOverlapsWindow(
            item,
            promotionStart,
            promotionFinish,
          )
        ) {
          discardedOutsidePromotionWindow++;
          continue;
        }

        const current = itemsById.get(item.id);
        if (!current) {
          itemsById.set(item.id, item);
          continue;
        }

        if (
          current.status === item.status &&
          (current.offer_id ?? null) === (item.offer_id ?? null)
        ) {
          itemsById.set(item.id, { ...current, ...item });
          continue;
        }

        // Registros com offer_id/status distintos representam participações
        // diferentes; nunca combine seus campos via spread.
        if (this.shouldReplacePromotionItem(current, item, promotion.status)) {
          itemsById.set(item.id, item);
        }
      }
    };

    mergeItems(
      await this.fetchPromotionItemsPage(
        integration,
        marketplaceAccountId,
        promotion.id,
        promotion.type,
      ),
    );

    for (const statusItem of PROMOTION_ITEM_STATUS_FILTERS) {
      mergeItems(
        await this.fetchPromotionItemsPage(
          integration,
          marketplaceAccountId,
          promotion.id,
          promotion.type,
          statusItem,
        ),
      );
    }

    if (discardedOutsidePromotionWindow > 0) {
      this.logger.warn(
        `[PromotionsService] promoção ${promotion.id}: descartados ${discardedOutsidePromotionWindow} registros de item fora do período da campanha`,
      );
    }

    return Array.from(itemsById.values());
  }

  private promotionItemOverlapsWindow(
    item: MLPromotionItem,
    promotionStart: Date | null,
    promotionFinish: Date | null,
  ): boolean {
    const itemStart = this.parseOptionalPromotionDate(item.start_date);
    const itemFinish = this.parseOptionalPromotionDate(
      item.finish_date ?? item.end_date,
    );

    if (
      promotionStart &&
      itemFinish &&
      itemFinish.getTime() < promotionStart.getTime()
    ) {
      return false;
    }
    if (
      promotionFinish &&
      itemStart &&
      itemStart.getTime() > promotionFinish.getTime()
    ) {
      return false;
    }
    return true;
  }

  private shouldReplacePromotionItem(
    current: MLPromotionItem,
    incoming: MLPromotionItem,
    promotionStatus: string,
  ): boolean {
    return (
      this.promotionItemStatusPriority(incoming.status, promotionStatus) >
      this.promotionItemStatusPriority(current.status, promotionStatus)
    );
  }

  private promotionItemStatusPriority(
    itemStatus: string,
    promotionStatus: string,
  ): number {
    const item = itemStatus.trim().toLowerCase();
    const promotion = promotionStatus.trim().toLowerCase();

    if (promotion === "pending" || promotion === "candidate") {
      if (item === "candidate") return 4;
      if (item === "pending") return 3;
      if (item === "started" || item === "active") return 2;
      if (item === "finished") return 1;
      return 0;
    }

    if (promotion === "started" || promotion === "active") {
      if (item === "started" || item === "active") return 4;
      if (item === "pending") return 3;
      if (item === "candidate") return 2;
      if (item === "finished") return 1;
      return 0;
    }

    if (promotion === "finished") {
      if (item === "finished") return 4;
      if (item === "started" || item === "active") return 3;
      if (item === "pending") return 2;
      if (item === "candidate") return 1;
      return 0;
    }

    return 0;
  }

  private async fetchPromotionItemsPage(
    integration: Awaited<ReturnType<PromotionsService["getIntegrationByAccountId"]>>,
    marketplaceAccountId: string,
    promotionId: string,
    promotionType?: string,
    statusItem?: "active" | "paused",
  ): Promise<MLPromotionItem[]> {
    const items: MLPromotionItem[] = [];
    let searchAfter: string | undefined;
    const itemsPromotionType =
      this.normalizePromotionTypeForItemsEndpoint(promotionType);

    do {
      const page = await integration.getPromotionItems(
        marketplaceAccountId,
        promotionId,
        itemsPromotionType,
        {
          searchAfter,
          ...(statusItem ? { statusItem } : {}),
        },
      );
      if (Array.isArray(page.results)) {
        items.push(...page.results);
      } else {
        this.logger.warn(
          `[PromotionsService] getPromotionItems retornou results não iterável para promoção ${promotionId}; tratando como vazio`,
        );
      }
      searchAfter = page.paging?.searchAfter || undefined;
    } while (searchAfter);

    return items;
  }

  private resolvePromotionItemDealPrice(
    mlItem: MLPromotionItem,
    originalPrice: number,
  ): number {
    if (typeof mlItem.price === "number" && mlItem.price > 0) {
      return mlItem.price;
    }

    if (typeof mlItem.fixed_amount === "number" && originalPrice > 0) {
      return this.roundMoney(Math.max(originalPrice - mlItem.fixed_amount, 0));
    }

    if (typeof mlItem.fixed_percentage === "number" && originalPrice > 0) {
      return this.roundMoney(
        Math.max(originalPrice * (1 - mlItem.fixed_percentage / 100), 0),
      );
    }

    return mlItem.price ?? 0;
  }

  private resolvePromotionItemPrices(
    mlItem: MLPromotionItem,
    promotionType: string,
    meliPercent: number | null,
    sellerPercent: number | null,
  ): {
    originalPrice: number;
    dealPrice: number;
    suggestedPrice: number | null;
  } {
    const explicitOriginal =
      typeof mlItem.original_price === "number" && mlItem.original_price > 0
        ? mlItem.original_price
        : null;
    const apiPrice =
      typeof mlItem.price === "number" && mlItem.price > 0
        ? mlItem.price
        : null;
    const explicitSuggestion =
      typeof mlItem.suggested_discounted_price === "number" &&
      mlItem.suggested_discounted_price > 0
        ? mlItem.suggested_discounted_price
        : null;
    const status = mlItem.status.toLowerCase();
    const priceMode = this.resolvePromotionPriceMode(promotionType);

    if (status === "candidate" && priceMode === "marketplace_defined") {
      const originalPrice = explicitOriginal ?? apiPrice ?? 0;
      const explicitFinalPrice =
        explicitOriginal !== null &&
        apiPrice !== null &&
        apiPrice < explicitOriginal
          ? apiPrice
          : explicitSuggestion;
      const totalContribution =
        Math.max(0, meliPercent ?? 0) + Math.max(0, sellerPercent ?? 0);
      const derivedFinalPrice =
        explicitFinalPrice ??
        (originalPrice > 0 && totalContribution > 0
          ? this.roundMoney(
              originalPrice * (1 - Math.min(totalContribution, 100) / 100),
            )
          : 0);

      return {
        originalPrice,
        dealPrice: derivedFinalPrice,
        suggestedPrice: derivedFinalPrice > 0 ? derivedFinalPrice : null,
      };
    }

    if (status === "candidate" && promotionType === "DEAL") {
      return {
        originalPrice: explicitOriginal ?? apiPrice ?? 0,
        dealPrice: 0,
        suggestedPrice: explicitSuggestion,
      };
    }

    const originalPrice = explicitOriginal ?? apiPrice ?? 0;
    const dealPrice = this.resolvePromotionItemDealPrice(mlItem, originalPrice);

    return {
      originalPrice,
      dealPrice,
      suggestedPrice:
        explicitSuggestion ??
        (status === "candidate" && priceMode === "marketplace_suggested"
          ? apiPrice
          : null),
    };
  }

  private resolvePromotionPriceMode(
    promotionType: string,
  ): "seller_defined" | "marketplace_suggested" | "marketplace_defined" {
    const normalized = promotionType.trim().toUpperCase();
    if (
      normalized === "MARKETPLACE_CAMPAIGN" ||
      normalized === "SMART" ||
      normalized.startsWith("PRICE_MATCHING") ||
      normalized === "PRE_NEGOTIATED" ||
      normalized === "UNHEALTHY_STOCK"
    ) {
      return "marketplace_defined";
    }
    if (normalized === "LIGHTNING" || normalized === "DOD") {
      return "marketplace_suggested";
    }
    return "seller_defined";
  }

  private resolvePromotionItemDiscountPercent(
    mlItem: MLPromotionItem,
    originalPrice: number,
    dealPrice: number,
  ): number {
    if (typeof mlItem.fixed_percentage === "number") {
      return this.roundPercent(mlItem.fixed_percentage);
    }

    if (typeof mlItem.fixed_amount === "number" && originalPrice > 0) {
      return this.roundPercent((mlItem.fixed_amount / originalPrice) * 100);
    }

    if (originalPrice <= 0 || dealPrice <= 0) {
      return 0;
    }

    return this.roundPercent(
      ((originalPrice - dealPrice) / originalPrice) * 100,
    );
  }

  private roundMoney(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private roundPercent(value: number): number {
    return Math.round(value * 10) / 10;
  }

  private async getIntegrationByAccountId(marketplaceAccountId: string) {
    const account = await this.accountRepository.findById(marketplaceAccountId);
    if (!account) {
      throw new Error(`MarketplaceAccount ${marketplaceAccountId} não encontrada`);
    }
    return this.integrationsService.resolve(account.marketplace);
  }

  private async syncSinglePromotionDetailedInternal(
    marketplaceAccountId: string,
    mlPromotionId: string,
    promotionType: string | undefined,
    userId: string,
    marketplace: Marketplace,
    marketplaceExternalUserId: string,
    promotionSummary?: MLSellerPromotion,
  ): Promise<PromotionSyncOutcome> {
    const syncKey = `${marketplaceAccountId}:${mlPromotionId}`;
    const inFlight = this.promotionSyncsInFlight.get(syncKey);
    if (inFlight) {
      this.logger.debug(
        `[PromotionsService] sync concorrente reutilizado para promoção ${mlPromotionId}`,
      );
      return inFlight;
    }

    const execution = this.performSinglePromotionSync(
      marketplaceAccountId,
      mlPromotionId,
      promotionType,
      userId,
      marketplace,
      marketplaceExternalUserId,
      promotionSummary,
    );
    this.promotionSyncsInFlight.set(syncKey, execution);

    try {
      return await execution;
    } finally {
      if (this.promotionSyncsInFlight.get(syncKey) === execution) {
        this.promotionSyncsInFlight.delete(syncKey);
      }
    }
  }

  private async performSinglePromotionSync(
    marketplaceAccountId: string,
    mlPromotionId: string,
    promotionType: string | undefined,
    userId: string,
    marketplace: Marketplace,
    marketplaceExternalUserId: string,
    promotionSummary?: MLSellerPromotion,
  ): Promise<PromotionSyncOutcome> {
    const integration = this.integrationsService.resolve(marketplace);

    try {
      const mlPromo = await this.resolvePromotionDetails(
        integration,
        marketplaceAccountId,
        marketplaceExternalUserId,
        mlPromotionId,
        promotionType,
        promotionSummary,
      );

      const items = await this.fetchAllPromotionItems(
        integration,
        marketplaceAccountId,
        mlPromo,
      );

      const stored = await this.repository.upsertPromotion(
        this.mapMLPromotionToInput(
          mlPromo,
          marketplaceAccountId,
          userId,
          marketplace,
          items,
        ),
      );

      await this.repository.upsertPromotionItems(
        stored.id,
        this.mapMLItemsToInputs(
          items,
          stored.id,
          marketplaceAccountId,
          mlPromo.type,
          mlPromo.benefits,
        ),
      );
      await this.attributionRepository.upsertOfferHistories(
        this.mapMLItemsToOfferHistoryInputs({
          items,
          promotion: stored,
          marketplaceAccountId,
          userId,
          marketplace,
          source: "promotion_reconcile",
        }),
      );

      this.logger.log(
        `[PromotionsService] syncSinglePromotion: promoção ${mlPromotionId} sincronizada (${items.length} itens)`,
      );

      return {
        promotion: this.mapPromotion(stored),
        failure: null,
      };
    } catch (err) {
      if (err instanceof MlRateLimitError) {
        throw err;
      }
      return {
        promotion: null,
        failure: this.classifyPromotionFailure(err, mlPromotionId, promotionType),
      };
    }
  }

  private classifyPromotionFailure(
    err: unknown,
    promotionId: string,
    promotionType?: string,
  ): PromotionsSyncFailure {
    const resolution = axios.isAxiosError(err)
      ? classifyMlFailure({
          statusCode: err.response?.status ?? null,
          errorMessage:
            typeof err.response?.data === "string"
              ? err.response.data
              : err.response?.data
                ? JSON.stringify(err.response.data)
                : err.message,
        })
      : classifyMlFailure({
          statusCode: null,
          errorMessage: err instanceof Error ? err.message : String(err),
        });

    return {
      promotionId,
      promotionType: promotionType ?? null,
      statusCode: resolution.statusCode ?? null,
      error: resolution.errorMessage,
      retryable: resolution.retryable,
    };
  }

  private throwPromotionProviderMutationError(err: unknown): never {
    if (err instanceof MlRateLimitError) {
      throw err;
    }

    const resolution = classifyMlFailureFromUnknown(err);
    if (resolution.category === "validation" || resolution.category === "not_found") {
      throw new BadRequestException(resolution.errorMessage);
    }

    throw err;
  }

  private async resolvePromotionDetails(
    integration: Awaited<ReturnType<PromotionsService["getIntegrationByAccountId"]>>,
    marketplaceAccountId: string,
    marketplaceExternalUserId: string,
    promotionId: string,
    promotionType?: string,
    promotionSummary?: MLSellerPromotion,
  ): Promise<MLSellerPromotion> {
    if (this.shouldUsePromotionSummaryAsDetails(promotionId, promotionType)) {
      const summary =
        promotionSummary ??
        (await this.findPromotionSummary(
          integration,
          marketplaceAccountId,
          marketplaceExternalUserId,
          promotionId,
        ));
      if (summary) {
        return summary;
      }
    }

    try {
      return await integration.getPromotionDetails(
        marketplaceAccountId,
        promotionId,
        promotionType,
      );
    } catch (err) {
      if (!this.isInvalidPromotionTypeError(err)) {
        throw err;
      }

      const summary =
        promotionSummary ??
        (await this.findPromotionSummary(
          integration,
          marketplaceAccountId,
          marketplaceExternalUserId,
          promotionId,
        ));
      if (summary) {
        this.logger.warn(
          `[PromotionsService] fallback para summary em listUserPromotions para promoção ${promotionId} (${promotionType ?? "sem tipo"})`,
        );
        return summary;
      }

      throw err;
    }
  }

  private async findPromotionSummary(
    integration: Awaited<ReturnType<PromotionsService["getIntegrationByAccountId"]>>,
    marketplaceAccountId: string,
    marketplaceExternalUserId: string,
    promotionId: string,
  ): Promise<MLSellerPromotion | null> {
    const page = await integration.listUserPromotions(
      marketplaceAccountId,
      marketplaceExternalUserId,
    );
    return page.results.find((promotion) => promotion.id === promotionId) ?? null;
  }

  private shouldUsePromotionSummaryAsDetails(
    promotionId: string,
    promotionType?: string,
  ): boolean {
    return promotionType === "LIGHTNING" || promotionId.startsWith("LGH-");
  }

  private async assertMinimumDiscountForItem(
    marketplaceAccountId: string,
    mlItemId: string,
    input: { dealPrice?: number | null; topDealPrice?: number | null },
  ): Promise<void> {
    const prices = [input.dealPrice, input.topDealPrice].filter(
      (price): price is number =>
        typeof price === "number" && Number.isFinite(price) && price > 0,
    );
    if (prices.length === 0) return;

    const [localItem] = await this.itemRepository.findByExternalIdsForAccount(
      [mlItemId],
      marketplaceAccountId,
    );
    const originalPrice = localItem?.price ?? null;
    if (
      typeof originalPrice !== "number" ||
      !Number.isFinite(originalPrice) ||
      originalPrice <= 0
    ) {
      return;
    }

    for (const dealPrice of prices) {
      const result = validateMinimumPromotionDiscount({
        originalPrice,
        dealPrice,
      });
      if (result.valid || result.maxDealPrice === null) continue;

      throw new BadRequestException(
        `O Mercado Livre exige desconto maior que ${ML_MINIMUM_PROMOTION_DISCOUNT_PERCENT}%. Ajuste ${mlItemId} para no máximo ${this.formatMoney(result.maxDealPrice)}.`,
      );
    }
  }

  private formatMoney(value: number): string {
    return value.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  }

  private buildAddItemPayload(input: AddPromotionItemInput) {
    const promotionType = this.normalizePromotionMutationType(input.promotionType);
    this.assertOfferIdIfRequired(promotionType, input.offerId);
    this.assertDealPriceIfRequired(promotionType, input.dealPrice);
    this.assertStockIfRequired(promotionType, input.stock);

    return {
      promotion_id: input.promotionId,
      promotion_type: promotionType,
      ...(input.dealPrice !== undefined ? { deal_price: input.dealPrice } : {}),
      ...(input.topDealPrice !== undefined
        ? { top_deal_price: input.topDealPrice }
        : {}),
      ...(input.stock !== undefined ? { stock: input.stock } : {}),
      ...(input.offerId ? { offer_id: input.offerId } : {}),
    };
  }

  private buildUpdateItemPayload(input: UpdatePromotionItemInput) {
    const promotionType = this.normalizePromotionMutationType(input.promotionType);
    if (promotionType === "SELLER_COUPON_CAMPAIGN") {
      throw new BadRequestException(
        "Mercado Livre não suporta atualização de item para SELLER_COUPON_CAMPAIGN",
      );
    }
    this.assertOfferIdIfRequired(promotionType, input.offerId);

    return {
      promotion_id: input.promotionId,
      promotion_type: promotionType,
      ...(input.dealPrice !== undefined ? { deal_price: input.dealPrice } : {}),
      ...(input.topDealPrice !== undefined
        ? { top_deal_price: input.topDealPrice }
        : {}),
      ...(input.stock !== undefined ? { stock: input.stock } : {}),
      ...(input.offerId ? { offer_id: input.offerId } : {}),
      ...(input.removeLoyalty ? { remove_loyalty: true } : {}),
    };
  }

  private buildRemoveItemInput(
    promotionId: string,
    promotionType: string,
    offerId?: string,
  ) {
    const normalizedType = this.normalizePromotionMutationType(promotionType);
    this.assertOfferIdIfRequired(normalizedType, offerId);

    return {
      promotionId,
      promotionType: normalizedType,
      ...(offerId ? { offerId } : {}),
    };
  }

  private normalizePromotionMutationType(promotionType: string): string {
    return promotionType.trim().toUpperCase();
  }

  private assertOfferIdIfRequired(
    promotionType: string,
    offerId?: string,
  ): void {
    if (!this.requiresOfferId(promotionType) || offerId) {
      return;
    }

    throw new BadRequestException(
      `offerId é obrigatório para promoções do tipo ${promotionType}`,
    );
  }

  private assertDealPriceIfRequired(
    promotionType: string,
    dealPrice?: number,
  ): void {
    if (!this.requiresDealPrice(promotionType) || dealPrice !== undefined) {
      return;
    }

    throw new BadRequestException(
      `dealPrice é obrigatório para promoções do tipo ${promotionType}`,
    );
  }

  private assertStockIfRequired(
    promotionType: string,
    stock?: number,
  ): void {
    if (promotionType !== "LIGHTNING" || stock !== undefined) {
      return;
    }

    throw new BadRequestException(
      "stock é obrigatório para promoções do tipo LIGHTNING",
    );
  }

  private requiresOfferId(promotionType: string): boolean {
    return (
      promotionType === "SMART" ||
      promotionType.startsWith("PRICE_MATCHING") ||
      promotionType === "PRE_NEGOTIATED" ||
      promotionType === "UNHEALTHY_STOCK"
    );
  }

  private requiresDealPrice(promotionType: string): boolean {
    return !(
      promotionType === "SELLER_COUPON_CAMPAIGN" ||
      promotionType === "MARKETPLACE_CAMPAIGN" ||
      promotionType === "SMART" ||
      promotionType.startsWith("PRICE_MATCHING") ||
      promotionType === "PRE_NEGOTIATED" ||
      promotionType === "UNHEALTHY_STOCK"
    );
  }

  private normalizePromotionTypeForItemsEndpoint(
    promotionType?: string,
  ): string | undefined {
    return promotionType;
  }

  private resolvePromotionStartDate(
    mlPromo: MLSellerPromotion,
    items: MLPromotionItem[],
  ): Date | null {
    const promotionStart = this.parseOptionalPromotionDate(mlPromo.start_date);
    if (promotionStart) {
      return promotionStart;
    }

    const itemStartDates = items
      .map((item) => this.parseOptionalPromotionDate(item.start_date))
      .filter((value): value is Date => value instanceof Date);

    if (itemStartDates.length === 0) {
      return null;
    }

    return new Date(
      Math.min(...itemStartDates.map((value) => value.getTime())),
    );
  }

  private resolvePromotionFinishDate(
    mlPromo: MLSellerPromotion,
    items: MLPromotionItem[],
  ): Date | null {
    const promotionFinish = this.parseOptionalPromotionDate(mlPromo.finish_date);
    if (promotionFinish) {
      return promotionFinish;
    }

    const itemFinishDates = items
      .map((item) =>
        this.parseOptionalPromotionDate(item.finish_date ?? item.end_date),
      )
      .filter((value): value is Date => value instanceof Date);

    if (itemFinishDates.length === 0) {
      return null;
    }

    return new Date(
      Math.max(...itemFinishDates.map((value) => value.getTime())),
    );
  }

  private parseOptionalPromotionDate(raw?: string | null): Date | null {
    if (!raw) {
      return null;
    }

    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  private defaultMarketplaceFeeEstimate(
    marketplaceAccountId: string,
  ): MarketplaceFeeEstimate {
    return {
      marketplaceAccountId,
      ratePercent: DEFAULT_MARKETPLACE_FEE_RATE_PERCENT,
      source: "default",
      sampleOrders: 0,
      sampleItems: 0,
      revenueAmount: 0,
      feeAmount: 0,
      days: MARKETPLACE_FEE_ESTIMATE_DAYS,
      generatedAt: new Date().toISOString(),
      cacheTtlSeconds: MARKETPLACE_FEE_ESTIMATE_CACHE_TTL_SECONDS,
    };
  }

  private numberFromUnknown(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number.parseFloat(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }

  private async safeCacheGet<T>(key: string): Promise<T | null> {
    try {
      return await this.cacheService.get<T>(key);
    } catch (error) {
      this.logger.warn(
        `[PromotionsService] cache get falhou para ${key}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return null;
    }
  }

  private async safeCacheSet(key: string, value: MarketplaceFeeEstimate) {
    try {
      await this.cacheService.set(
        key,
        value,
        MARKETPLACE_FEE_ESTIMATE_CACHE_TTL_SECONDS,
      );
    } catch (error) {
      this.logger.warn(
        `[PromotionsService] cache set falhou para ${key}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private isInvalidPromotionTypeError(err: unknown): boolean {
    if (!axios.isAxiosError(err)) {
      return false;
    }
    const status = err.response?.status ?? null;
    const message =
      typeof err.response?.data?.message === "string"
        ? err.response.data.message
        : typeof err.response?.data === "string"
          ? err.response.data
          : err.message;
    return status === 400 && /invalid promotion type/i.test(message);
  }
}
