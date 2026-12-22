import { Injectable, Logger } from "@nestjs/common";
import { Marketplace, Prisma } from "@prisma/client";
import { format } from "date-fns";
import { toZonedTime } from "date-fns-tz";
import { IntegrationsService } from "../integrations/integrations.service";
import { MarketplaceRateLimitError } from "../integrations/base/marketplace-rate-limit.error";
import { ORDER_REVENUE_STATUSES } from "../orders/order-status-groups";
import {
  PromotionAttributionRepository,
  PromotionPerformanceOverviewPeriod,
  PromotionOfferCandidate,
  UpsertOrderPromotionAttributionInput,
} from "./promotion-attribution.repository";
import { PromotionsService } from "./promotions.service";

export type PromotionPerformanceOverviewPeriodKey =
  | "1d"
  | "yesterday"
  | "7d"
  | "14d"
  | "30d"
  | "custom";

type AttributionStatus =
  | "EXACT_OFFER"
  | "EXACT_CAMPAIGN"
  | "UNIQUE_MATCH"
  | "PRICE_TIME_MATCH"
  | "AMBIGUOUS"
  | "NONE"
  | "EXPLICIT_FLOW_ONLY";

const CANONICAL_OFFER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CANONICAL_OFFER_CACHE_MAX_ENTRIES = 10_000;

interface ParsedOrderItem {
  itemId: string;
  title: string | null;
  quantity: number;
  unitPrice: number;
  fullUnitPrice: number | null;
  variationId: string | null;
  sellerSku: string | null;
  currencyId: string | null;
  saleFee: number;
  discountAmount: number;
  raw: Prisma.InputJsonValue;
}

interface DiscountSignal {
  offerId: string | null;
  promotionMlId: string | null;
  fundingMode: string | null;
  discountTotal: number | null;
  discountSeller: number | null;
  discountMeli: number | null;
  raw: Prisma.InputJsonValue | null;
}

interface DiscountFundingAmounts {
  total: number;
  seller: number | null;
  meli: number | null;
}

interface ResolvedAttribution {
  status: AttributionStatus;
  method: string;
  ignored: boolean;
  promotion: PromotionOfferCandidate | null;
  offerId: string | null;
  fundingMode: string | null;
  candidateCount: number;
  candidateOfferIds: string[];
  reason: string | null;
}

@Injectable()
export class PromotionAttributionService {
  private readonly logger = new Logger(PromotionAttributionService.name);
  private readonly promotionHistorySyncs = new Map<string, Promise<void>>();
  private readonly canonicalOfferLookupsInFlight = new Map<
    string,
    Promise<{ item_id: string; promotion_id: string; type: string }>
  >();
  private readonly canonicalOfferCache = new Map<
    string,
    {
      value: { item_id: string; promotion_id: string; type: string };
      expiresAt: number;
    }
  >();

  constructor(
    private readonly attributionRepository: PromotionAttributionRepository,
    private readonly integrationsService: IntegrationsService,
    private readonly promotionsService: PromotionsService,
  ) {}

  async attributeOrder(
    marketplaceAccountId: string,
    orderExternalId: string,
  ): Promise<void> {
    const order = await this.attributionRepository.findOrderForAttribution(
      marketplaceAccountId,
      orderExternalId,
    );
    if (!order) return;

    const soldAt = order.dateClosed ?? order.dateCreated;
    if (!(ORDER_REVENUE_STATUSES as readonly string[]).includes(order.status)) {
      await this.attributionRepository.replaceOrderAttributions(
        marketplaceAccountId,
        orderExternalId,
        [],
      );
      await this.attributionRepository.rebuildDailySnapshotsForDates(
        marketplaceAccountId,
        [soldAt],
      );
      return;
    }

    const orderItems = this.parseOrderItems(order.orderItems);
    if (orderItems.length === 0) return;

    const catalogItems = await this.attributionRepository.findCatalogItems(
      marketplaceAccountId,
      orderItems.map((item) => item.itemId),
    );
    const discounts = await this.getOrderDiscountsSafe(
      order.marketplace,
      marketplaceAccountId,
      orderExternalId,
    );

    const attributions: UpsertOrderPromotionAttributionInput[] = [];
    for (const [index, item] of orderItems.entries()) {
      const discountSignal = this.extractDiscountSignal(
        discounts?.raw ?? null,
        item,
        orderItems.length,
      );
      const resolved = await this.resolveAttribution(
        marketplaceAccountId,
        item,
        soldAt,
        discountSignal,
      );
      const lineRevenue = item.unitPrice * item.quantity;
      const allocationRatio =
        order.totalAmount > 0 ? lineRevenue / order.totalAmount : 0;
      const catalogItem = catalogItems.get(item.itemId);
      const variationSku = item.variationId
        ? catalogItem?.variations.find(
            (variation) => variation.externalVariationId === item.variationId,
          )?.sku ?? null
        : null;
      const sellerSku = item.sellerSku ?? variationSku ?? catalogItem?.sku ?? null;
      const resolvedUnitCost = catalogItem?.variations.length
        ? item.variationId
          ? catalogItem.variations.find(
              (variation) => variation.externalVariationId === item.variationId,
            )?.cost ?? null
          : null
        : catalogItem?.cost ?? null;
      const costAmount = (resolvedUnitCost ?? 0) * item.quantity;
      const discountTotal = this.roundMoney(
        discountSignal.discountTotal ?? item.discountAmount,
      );
      const discountSeller = this.roundMoney(
        discountSignal.discountSeller ??
          this.defaultSellerDiscount(discountSignal, item),
      );
      const discountMeli = this.roundMoney(
        discountSignal.discountMeli ??
          Math.max(0, discountTotal - discountSeller),
      );

      attributions.push({
        marketplaceAccountId,
        userId: order.userId,
        marketplace: order.marketplace,
        orderExternalId,
        orderLineKey: this.orderLineKey(item, index),
        mlItemId: item.itemId,
        title: item.title,
        variationId: item.variationId,
        sellerSku,
        soldAt,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        fullUnitPrice: item.fullUnitPrice,
        saleFee: item.saleFee,
        shippingCostAllocated: this.roundMoney(order.shippingCost * allocationRatio),
        taxAmount: this.roundMoney(order.taxesAmount * allocationRatio),
        costAmount: this.roundMoney(costAmount),
        discountTotal,
        discountSeller,
        discountMeli,
        promotionInternalId: resolved.promotion?.promotionInternalId ?? null,
        promotionMlId: resolved.promotion?.promotionMlId ?? null,
        promotionType: resolved.promotion?.promotionType ?? null,
        offerId: resolved.offerId ?? resolved.promotion?.offerId ?? null,
        fundingMode: resolved.fundingMode,
        attributionStatus: resolved.status,
        attributionMethod: resolved.method,
        candidateCount: resolved.candidateCount,
        candidateOfferIds: resolved.candidateOfferIds,
        ignoredFromCampaignMetrics: resolved.ignored,
        reason: resolved.reason,
        rawOrderItemPayload: item.raw,
        rawDiscountPayload: discountSignal.raw,
      });
    }

    await this.attributionRepository.replaceOrderAttributions(
      marketplaceAccountId,
      orderExternalId,
      attributions,
    );
    await this.attributionRepository.rebuildDailySnapshotsForDates(
      marketplaceAccountId,
      [soldAt],
    );
  }

  async getPerformance(params: {
    marketplaceAccountId: string;
    promotionMlId: string;
    dateFrom?: Date;
    dateTo?: Date;
  }) {
    return this.attributionRepository.getPromotionPerformance(params);
  }

  async getOverview(params: {
    marketplaceAccountIds: string[];
    period?: PromotionPerformanceOverviewPeriodKey | string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    timezone: string;
  }) {
    return this.attributionRepository.getPromotionsPerformanceOverview({
      marketplaceAccountIds: params.marketplaceAccountIds,
      period: this.resolveOverviewPeriod(params.period, {
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
      }, params.timezone),
    });
  }

  private resolveOverviewPeriod(
    period?: PromotionPerformanceOverviewPeriodKey | string | null,
    customRange?: { dateFrom?: string | null; dateTo?: string | null },
    timezone = "America/Sao_Paulo",
  ): PromotionPerformanceOverviewPeriod {
    if (customRange?.dateFrom && customRange?.dateTo) {
      const dateFrom = this.parseUtcDateKey(customRange.dateFrom);
      const dateTo = this.parseUtcDateKey(customRange.dateTo);
      return {
        key: "custom",
        label: "Período personalizado",
        dateFrom,
        dateTo,
      };
    }

    const key = this.normalizeOverviewPeriod(period);
    const today = this.parseUtcDateKey(
      format(toZonedTime(new Date(), timezone), "yyyy-MM-dd"),
    );

    if (key === "yesterday") {
      const yesterday = this.addUtcDays(today, -1);
      return {
        key,
        label: "Ontem",
        dateFrom: yesterday,
        dateTo: yesterday,
      };
    }

    if (key === "1d") {
      return {
        key,
        label: "Hoje",
        dateFrom: today,
        dateTo: today,
      };
    }

    if (key === "14d") {
      return {
        key,
        label: "14 dias",
        dateFrom: this.addUtcDays(today, -13),
        dateTo: today,
      };
    }

    if (key === "30d") {
      return {
        key,
        label: "30 dias",
        dateFrom: this.addUtcDays(today, -29),
        dateTo: today,
      };
    }

    return {
      key: "7d",
      label: "7 dias",
      dateFrom: this.addUtcDays(today, -6),
      dateTo: today,
    };
  }

  private normalizeOverviewPeriod(
    period?: PromotionPerformanceOverviewPeriodKey | string | null,
  ): PromotionPerformanceOverviewPeriodKey {
    if (
      period === "1d" ||
      period === "yesterday" ||
      period === "7d" ||
      period === "14d" ||
      period === "30d" ||
      period === "custom"
    ) {
      return period;
    }

    if (period === "last_7_days") return "7d";
    if (period === "last_30_days") return "30d";
    if (period === "current_month") return "30d";

    return "7d";
  }

  private parseUtcDateKey(value: string): Date {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day));
  }

  private addUtcDays(date: Date, days: number): Date {
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate() + days);
    return next;
  }

  private async resolveAttribution(
    marketplaceAccountId: string,
    item: ParsedOrderItem,
    soldAt: Date,
    discountSignal: DiscountSignal,
  ): Promise<ResolvedAttribution> {
    if (discountSignal.offerId) {
      const offer = await this.resolveOfferHistory(
        marketplaceAccountId,
        discountSignal.offerId,
        item.itemId,
        soldAt,
      );
      if (offer) {
        return {
          status: "EXACT_OFFER",
          method: "order_discounts.offer_id",
          ignored: false,
          promotion: offer,
          offerId: discountSignal.offerId,
          fundingMode: discountSignal.fundingMode,
          candidateCount: 1,
          candidateOfferIds: [discountSignal.offerId],
          reason: null,
        };
      }
    }

    if (discountSignal.promotionMlId) {
      const campaignCandidates = this.filterUsableCandidates(
        await this.attributionRepository.findPromotionItemCandidates({
          marketplaceAccountId,
          mlItemId: item.itemId,
          variationId: item.variationId,
          soldAt,
          promotionMlId: discountSignal.promotionMlId,
        }),
      );
      if (campaignCandidates.length === 1) {
        return {
          status: "EXACT_CAMPAIGN",
          method: "order_discounts.campaign",
          ignored: false,
          promotion: campaignCandidates[0]!,
          offerId: discountSignal.offerId,
          fundingMode: discountSignal.fundingMode,
          candidateCount: campaignCandidates.length,
          candidateOfferIds: this.offerIds(campaignCandidates),
          reason: null,
        };
      }
    }

    const candidates = this.filterUsableCandidates(
      await this.attributionRepository.findPromotionItemCandidates({
        marketplaceAccountId,
        mlItemId: item.itemId,
        variationId: item.variationId,
        soldAt,
      }),
    );

    if (candidates.length === 0) {
      return {
        status: this.hasB2bSignal(discountSignal.raw)
          ? "EXPLICIT_FLOW_ONLY"
          : "NONE",
        method: this.hasB2bSignal(discountSignal.raw)
          ? "order_context.flow"
          : "no_candidate",
        ignored: true,
        promotion: null,
        offerId: discountSignal.offerId,
        fundingMode: discountSignal.fundingMode,
        candidateCount: 0,
        candidateOfferIds: [],
        reason: this.hasB2bSignal(discountSignal.raw)
          ? "Venda sinalizada como fluxo específico, mas sem promoção rastreável."
          : "Nenhuma oferta promocional compatível foi encontrada.",
      };
    }

    if (candidates.length === 1) {
      return {
        status: "UNIQUE_MATCH",
        method: "item_time_unique",
        ignored: false,
        promotion: candidates[0]!,
        offerId: discountSignal.offerId,
        fundingMode: discountSignal.fundingMode,
        candidateCount: 1,
        candidateOfferIds: this.offerIds(candidates),
        reason: null,
      };
    }

    const priceMatches = candidates.filter((candidate) =>
      this.priceMatches(candidate, item),
    );
    if (priceMatches.length === 1) {
      return {
        status: "PRICE_TIME_MATCH",
        method: "item_time_price",
        ignored: false,
        promotion: priceMatches[0]!,
        offerId: discountSignal.offerId,
        fundingMode: discountSignal.fundingMode,
        candidateCount: candidates.length,
        candidateOfferIds: this.offerIds(candidates),
        reason: null,
      };
    }

    return {
      status: "AMBIGUOUS",
      method: "ambiguous_candidates",
      ignored: true,
      promotion: null,
      offerId: discountSignal.offerId,
      fundingMode: discountSignal.fundingMode,
      candidateCount: candidates.length,
      candidateOfferIds: this.offerIds(priceMatches.length > 0 ? priceMatches : candidates),
      reason:
        "Mais de uma oferta promocional compatível foi encontrada para item, período e preço.",
    };
  }

  private async resolveOfferHistory(
    marketplaceAccountId: string,
    offerId: string,
    mlItemId: string,
    soldAt: Date,
  ): Promise<PromotionOfferCandidate | null> {
    const existing = this.uniquePromotionCandidates(
      this.filterUsableCandidates(
        await this.attributionRepository.findOfferCandidatesByOfferId({
          marketplaceAccountId,
          offerId,
          mlItemId,
          soldAt,
        }),
      ),
    );
    if (existing.length === 1) return existing[0]!;

    try {
      const offer = await this.getCanonicalOfferOnce(
        marketplaceAccountId,
        offerId,
      );
      if (!offer.promotion_id) {
        return null;
      }
      if (offer.item_id !== mlItemId) {
        this.logger.warn(
          `[promotion-attribution] offerId=${offerId} pertence ao item ${offer.item_id}, não ao item vendido ${mlItemId}`,
        );
        return null;
      }
      await this.syncPromotionHistoryOnce(
        marketplaceAccountId,
        offer.promotion_id,
        offer.type,
      );
      const canonicalCandidates = this.uniquePromotionCandidates(
        this.filterUsableCandidates(
          await this.attributionRepository.findOfferCandidatesByOfferId({
            marketplaceAccountId,
            offerId,
            mlItemId,
            soldAt,
            promotionMlId: offer.promotion_id,
          }),
        ),
      );
      return canonicalCandidates.length === 1 ? canonicalCandidates[0]! : null;
    } catch (err) {
      if (err instanceof MarketplaceRateLimitError) {
        throw err;
      }
      this.logger.warn(
        `[promotion-attribution] Falha ao resolver offerId=${offerId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return null;
    }
  }

  private async getCanonicalOfferOnce(
    marketplaceAccountId: string,
    offerId: string,
  ): Promise<{ item_id: string; promotion_id: string; type: string }> {
    const key = `${marketplaceAccountId}:${offerId}`;
    const cached = this.canonicalOfferCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      this.canonicalOfferCache.delete(key);
      this.canonicalOfferCache.set(key, cached);
      return cached.value;
    }
    if (cached) {
      this.canonicalOfferCache.delete(key);
    }

    const existing = this.canonicalOfferLookupsInFlight.get(key);
    if (existing) {
      return existing;
    }

    const lookup = this.promotionsService.getOffer(
      marketplaceAccountId,
      offerId,
    );
    this.canonicalOfferLookupsInFlight.set(key, lookup);
    try {
      const value = await lookup;
      this.canonicalOfferCache.set(key, {
        value,
        expiresAt: Date.now() + CANONICAL_OFFER_CACHE_TTL_MS,
      });
      while (
        this.canonicalOfferCache.size > CANONICAL_OFFER_CACHE_MAX_ENTRIES
      ) {
        const oldestKey = this.canonicalOfferCache.keys().next().value;
        if (!oldestKey) break;
        this.canonicalOfferCache.delete(oldestKey);
      }
      return value;
    } finally {
      if (this.canonicalOfferLookupsInFlight.get(key) === lookup) {
        this.canonicalOfferLookupsInFlight.delete(key);
      }
    }
  }

  private async syncPromotionHistoryOnce(
    marketplaceAccountId: string,
    promotionId: string,
    promotionType: string,
  ): Promise<void> {
    const key = `${marketplaceAccountId}:${promotionType}:${promotionId}`;
    const existing = this.promotionHistorySyncs.get(key);
    if (existing) {
      return existing;
    }

    const sync = this.promotionsService
      .syncSinglePromotion(marketplaceAccountId, promotionId, promotionType)
      .then(() => undefined)
      .catch((error) => {
        this.promotionHistorySyncs.delete(key);
        throw error;
      });
    this.promotionHistorySyncs.set(key, sync);
    return sync;
  }

  private async getOrderDiscountsSafe(
    marketplace: Marketplace,
    marketplaceAccountId: string,
    orderExternalId: string,
  ) {
    try {
      const integration = this.integrationsService.resolve(marketplace);
      return await integration.getOrderDiscounts(
        marketplaceAccountId,
        orderExternalId,
      );
    } catch (err) {
      if (err instanceof MarketplaceRateLimitError) {
        throw err;
      }
      this.logger.warn(
        `[promotion-attribution] Falha ao buscar discounts da order ${orderExternalId}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return null;
    }
  }

  private parseOrderItems(raw: unknown): ParsedOrderItem[] {
    if (!Array.isArray(raw)) return [];

    return raw.flatMap((entry, index) => {
      if (!this.isRecord(entry)) return [];
      const itemId = this.optionalString(entry.itemId);
      const unitPrice = this.optionalNumber(entry.unitPrice);
      const quantity = this.optionalNumber(entry.quantity);
      if (!itemId || unitPrice === null || quantity === null || quantity <= 0) {
        return [];
      }

      return [
        {
          itemId,
          title: this.optionalString(entry.title),
          quantity: Math.round(quantity),
          unitPrice,
          fullUnitPrice: this.resolveFullUnitPrice(entry),
          variationId: this.optionalString(entry.variationId),
          sellerSku: this.optionalString(entry.sellerSku),
          currencyId: this.optionalString(entry.currencyId),
          saleFee: this.optionalNumber(entry.saleFee) ?? 0,
          discountAmount: this.resolveDiscountAmount(
            entry,
            unitPrice,
            Math.round(quantity),
          ),
          raw: this.toJsonInput(entry, { index }),
        },
      ];
    });
  }

  private resolveFullUnitPrice(entry: Record<string, unknown>): number | null {
    const rawGrossLineTotal = this.numberFromPaths(entry, [
      ["raw", "gross_price"],
      ["grossPrice"],
      ["gross_price"],
    ]);
    const rawFullUnitPrice = this.numberFromPaths(entry, [
      ["raw", "full_unit_price"],
      ["full_unit_price"],
    ]);
    const quantity = this.optionalNumber(entry.quantity);
    const explicitFullUnitPrice = this.numberFromPaths(entry, [
      ["fullUnitPrice"],
      ["full_unit_price"],
      ["raw", "full_unit_price"],
    ]);

    if (rawFullUnitPrice !== null) {
      return rawFullUnitPrice;
    }

    if (
      rawGrossLineTotal !== null &&
      quantity !== null &&
      quantity > 0 &&
      explicitFullUnitPrice !== null &&
      Math.abs(explicitFullUnitPrice - rawGrossLineTotal) < 0.01
    ) {
      return this.roundMoney(rawGrossLineTotal / quantity);
    }

    if (explicitFullUnitPrice !== null) {
      return explicitFullUnitPrice;
    }

    return rawGrossLineTotal !== null && quantity !== null && quantity > 0
      ? this.roundMoney(rawGrossLineTotal / quantity)
      : null;
  }

  private resolveDiscountAmount(
    entry: Record<string, unknown>,
    unitPrice: number,
    quantity: number,
  ): number {
    const rawFullUnitPrice = this.numberFromPaths(entry, [
      ["raw", "full_unit_price"],
    ]);
    if (rawFullUnitPrice !== null) {
      return this.roundMoney(Math.max(0, (rawFullUnitPrice - unitPrice) * quantity));
    }

    const rawGrossLineTotal = this.numberFromPaths(entry, [
      ["raw", "gross_price"],
      ["grossPrice"],
      ["gross_price"],
    ]);
    if (rawGrossLineTotal !== null) {
      return this.roundMoney(Math.max(0, rawGrossLineTotal - unitPrice * quantity));
    }

    const explicit = this.optionalNumber(entry.discountAmount);
    if (explicit !== null && explicit > 0) return explicit;

    const fullUnitPrice = this.resolveFullUnitPrice(entry);
    if (fullUnitPrice !== null && fullUnitPrice > unitPrice) {
      return this.roundMoney((fullUnitPrice - unitPrice) * quantity);
    }

    return 0;
  }

  private extractDiscountSignal(
    raw: unknown,
    item: ParsedOrderItem,
    lineCount: number,
  ): DiscountSignal {
    if (raw === null || raw === undefined) {
      return this.emptyDiscountSignal(null);
    }

    const structuredSignal = this.extractStructuredDiscountSignal(
      raw,
      item,
      lineCount,
    );
    if (structuredSignal) {
      return structuredSignal;
    }

    const objects = this.collectObjects(raw);
    const discountNodes = objects.filter((node) =>
      this.nodeLooksLikeDiscount(node),
    );
    const itemNodes = discountNodes.filter((node) =>
      this.nodeMentionsItem(node, item.itemId, item.variationId),
    );
    const relevantNodes =
      itemNodes.length > 0
        ? itemNodes
        : lineCount === 1
          ? discountNodes
          : [];

    if (relevantNodes.length === 0) {
      return this.emptyDiscountSignal(this.toJsonInput(raw));
    }

    // `collectObjects` inclui tanto containers quanto seus filhos. Quando um
    // container também parece um desconto por conter `discount`/`offer_id`,
    // somar ambos duplica os mesmos valores. Mantém apenas o nó relevante mais
    // específico, preservando descontos irmãos independentes.
    const relevantNodeSet = new Set(relevantNodes);
    const amountNodes = relevantNodes.filter(
      (node) =>
        !Object.values(node).some((value) =>
          this.collectObjects(value).some((child) => relevantNodeSet.has(child)),
        ),
    );

    const offerIds = this.uniqueStrings(
      relevantNodes.flatMap((node) =>
        this.collectStringValues(node, ["offer_id", "offerId"]),
      ),
    );
    const promotionIds = this.uniqueStrings(
      relevantNodes.flatMap((node) =>
        this.collectStringValues(node, [
          "promotion_id",
          "promotionId",
          "meli_campaign",
          "campaign_id",
          "campaignId",
        ]),
      ),
    );
    const fundingModes = this.uniqueStrings(
      relevantNodes.flatMap((node) =>
        this.collectStringValues(node, ["funding_mode", "fundingMode"]),
      ),
    );
    const amounts = amountNodes
      .map((node) => this.extractDiscountFundingAmounts(node))
      .filter((value): value is DiscountFundingAmounts => value !== null);
    const discountTotal =
      amounts.length > 0
        ? this.roundMoney(
            amounts.reduce((acc, value) => acc + value.total, 0),
          )
        : null;
    const sellerAmounts = amounts
      .map((value) => value.seller)
      .filter((value): value is number => value !== null);
    const discountSeller =
      sellerAmounts.length > 0
        ? this.roundMoney(sellerAmounts.reduce((acc, value) => acc + value, 0))
        : null;
    const meliAmounts = amounts
      .map((value) => value.meli)
      .filter((value): value is number => value !== null);
    const discountMeli =
      meliAmounts.length > 0
        ? this.roundMoney(meliAmounts.reduce((acc, value) => acc + value, 0))
        : null;

    return {
      offerId: offerIds.length === 1 ? offerIds[0]! : null,
      promotionMlId: promotionIds.length === 1 ? promotionIds[0]! : null,
      fundingMode: fundingModes.length === 1 ? fundingModes[0]! : null,
      discountTotal,
      discountSeller,
      discountMeli,
      raw: this.toJsonInput(amountNodes),
    };
  }

  private extractStructuredDiscountSignal(
    raw: unknown,
    item: ParsedOrderItem,
    lineCount: number,
  ): DiscountSignal | null {
    const details = this.collectDiscountDetails(raw);
    if (details.length === 0) return null;

    const matched = details.flatMap((detail) => {
      const items = Array.isArray(detail.items) ? detail.items : [];
      const itemMatches = items.filter(
        (entry): entry is Record<string, unknown> =>
          this.isRecord(entry) &&
          this.discountItemMatches(entry, item.itemId, item.variationId),
      );

      if (itemMatches.length > 0) {
        return itemMatches.map((itemNode) => ({ detail, itemNode }));
      }

      if (lineCount === 1 && items.length === 1 && this.isRecord(items[0])) {
        return [{ detail, itemNode: items[0] }];
      }

      return [];
    });

    if (matched.length === 0) return null;

    const amounts = matched
      .map(({ itemNode }) => this.extractDiscountFundingAmountsFromItem(itemNode))
      .filter((value): value is DiscountFundingAmounts => value !== null);
    if (amounts.length === 0) return null;

    const offerIds = this.uniqueStrings(
      matched.flatMap(({ detail }) =>
        this.collectStringValues(detail, ["offer_id", "offerId"]),
      ),
    );
    const promotionIds = this.uniqueStrings(
      matched.flatMap(({ detail }) =>
        this.collectStringValues(detail, [
          "promotion_id",
          "promotionId",
          "meli_campaign",
          "campaign_id",
          "campaignId",
        ]),
      ),
    );
    const fundingModes = this.uniqueStrings(
      matched.flatMap(({ detail }) =>
        this.collectStringValues(detail, ["funding_mode", "fundingMode"]),
      ),
    );

    const discountTotal = this.roundMoney(
      amounts.reduce((acc, value) => acc + value.total, 0),
    );
    const sellerAmounts = amounts
      .map((value) => value.seller)
      .filter((value): value is number => value !== null);
    const discountSeller =
      sellerAmounts.length > 0
        ? this.roundMoney(sellerAmounts.reduce((acc, value) => acc + value, 0))
        : null;
    const meliAmounts = amounts
      .map((value) => value.meli)
      .filter((value): value is number => value !== null);
    const discountMeli =
      meliAmounts.length > 0
        ? this.roundMoney(meliAmounts.reduce((acc, value) => acc + value, 0))
        : null;

    return {
      offerId: offerIds.length === 1 ? offerIds[0]! : null,
      promotionMlId: promotionIds.length === 1 ? promotionIds[0]! : null,
      fundingMode: fundingModes.length === 1 ? fundingModes[0]! : null,
      discountTotal,
      discountSeller,
      discountMeli,
      raw: this.toJsonInput(matched.map(({ detail }) => detail)),
    };
  }

  private emptyDiscountSignal(raw: Prisma.InputJsonValue | null): DiscountSignal {
    return {
      offerId: null,
      promotionMlId: null,
      fundingMode: null,
      discountTotal: null,
      discountSeller: null,
      discountMeli: null,
      raw,
    };
  }

  private filterUsableCandidates(
    candidates: PromotionOfferCandidate[],
  ): PromotionOfferCandidate[] {
    return candidates.filter((candidate) => {
      const status = candidate.status.toLowerCase();
      return !["candidate", "pending", "eligible", "invited"].includes(status);
    });
  }

  private uniquePromotionCandidates(
    candidates: PromotionOfferCandidate[],
  ): PromotionOfferCandidate[] {
    const byPromotion = new Map<string, PromotionOfferCandidate>();
    for (const candidate of candidates) {
      if (!byPromotion.has(candidate.promotionMlId)) {
        byPromotion.set(candidate.promotionMlId, candidate);
      }
    }
    return Array.from(byPromotion.values());
  }

  private priceMatches(
    candidate: PromotionOfferCandidate,
    item: ParsedOrderItem,
  ): boolean {
    return (
      typeof candidate.dealPrice === "number" &&
      Math.abs(candidate.dealPrice - item.unitPrice) <= 0.05
    );
  }

  private defaultSellerDiscount(
    discountSignal: DiscountSignal,
    item: ParsedOrderItem,
  ): number {
    const total = discountSignal.discountTotal ?? item.discountAmount;
    const funding = discountSignal.fundingMode?.toLowerCase() ?? "";
    if (funding.includes("meli") || funding.includes("marketplace")) {
      return 0;
    }
    return total;
  }

  private offerIds(candidates: PromotionOfferCandidate[]): string[] {
    return this.uniqueStrings(
      candidates
        .map((candidate) => candidate.offerId)
        .filter((value): value is string => Boolean(value)),
    );
  }

  private orderLineKey(item: ParsedOrderItem, index: number): string {
    return [
      index,
      item.itemId,
      item.variationId ?? "no-variation",
      item.unitPrice,
      item.quantity,
    ].join(":");
  }

  private nodeLooksLikeDiscount(node: Record<string, unknown>): boolean {
    const asString = JSON.stringify(node).toLowerCase();
    return (
      asString.includes("offer_id") ||
      asString.includes("promotion_id") ||
      asString.includes("meli_campaign") ||
      asString.includes("funding_mode") ||
      asString.includes("discount")
    );
  }

  private nodeMentionsItem(
    node: Record<string, unknown>,
    itemId: string,
    _variationId: string | null,
  ): boolean {
    const asString = JSON.stringify(node);
    return asString.includes(itemId);
  }

  private hasB2bSignal(raw: Prisma.InputJsonValue | null): boolean {
    if (!raw) return false;
    return JSON.stringify(raw).toLowerCase().includes("b2b");
  }

  private extractDiscountAmount(node: Record<string, unknown>): number | null {
    const amounts = this.collectNumberValues(node, [
      "total",
      "amount",
      "discount_amount",
      "discountAmount",
    ]);
    return amounts.length > 0 ? Math.max(...amounts) : null;
  }

  private extractDiscountFundingAmounts(
    node: Record<string, unknown>,
  ): DiscountFundingAmounts | null {
    const total = this.extractDiscountAmount(node);
    if (total === null) return null;

    const sellerAmounts = this.collectNumberValues(node, ["seller"]);
    const seller =
      sellerAmounts.length > 0
        ? Math.min(total, Math.max(...sellerAmounts))
        : null;

    return {
      total,
      seller,
      meli: seller === null ? null : this.roundMoney(Math.max(0, total - seller)),
    };
  }

  private extractDiscountFundingAmountsFromItem(
    node: Record<string, unknown>,
  ): DiscountFundingAmounts | null {
    const amounts = this.isRecord(node.amounts) ? node.amounts : node;
    const total =
      this.optionalNumber(amounts.total) ??
      this.optionalNumber(amounts.amount) ??
      this.optionalNumber(amounts.discount_amount) ??
      this.optionalNumber(amounts.discountAmount);
    if (total === null) return null;

    const seller = this.optionalNumber(amounts.seller);
    const meli =
      this.optionalNumber(amounts.meli) ??
      this.optionalNumber(amounts.marketplace);

    return {
      total,
      seller,
      meli: meli ?? (seller === null ? null : this.roundMoney(Math.max(0, total - seller))),
    };
  }

  private collectDiscountDetails(raw: unknown): Record<string, unknown>[] {
    const details: Record<string, unknown>[] = [];
    const collect = (value: unknown) => {
      if (Array.isArray(value)) {
        value.forEach(collect);
        return;
      }
      if (!this.isRecord(value)) return;

      if (Array.isArray(value.details)) {
        for (const detail of value.details) {
          if (this.isRecord(detail)) details.push(detail);
        }
      } else if (Array.isArray(value.items) && this.nodeLooksLikeDiscount(value)) {
        details.push(value);
      }
    };

    collect(raw);

    const seen = new Set<string>();
    return details.filter((detail) => {
      const key = JSON.stringify(detail);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  private discountItemMatches(
    node: Record<string, unknown>,
    itemId: string,
    _variationId: string | null,
  ): boolean {
    return this.optionalString(node.id) === itemId;
  }

  private collectObjects(value: unknown): Record<string, unknown>[] {
    if (Array.isArray(value)) {
      return value.flatMap((entry) => this.collectObjects(entry));
    }
    if (!this.isRecord(value)) return [];

    return [
      value,
      ...Object.values(value).flatMap((entry) => this.collectObjects(entry)),
    ];
  }

  private collectStringValues(
    value: unknown,
    keys: string[],
  ): string[] {
    if (Array.isArray(value)) {
      return value.flatMap((entry) => this.collectStringValues(entry, keys));
    }
    if (!this.isRecord(value)) return [];

    const direct = Object.entries(value).flatMap(([key, entry]) =>
      keys.includes(key) && entry != null ? [String(entry)] : [],
    );
    return [
      ...direct,
      ...Object.values(value).flatMap((entry) =>
        this.collectStringValues(entry, keys),
      ),
    ];
  }

  private collectNumberValues(value: unknown, keys: string[]): number[] {
    if (Array.isArray(value)) {
      return value.flatMap((entry) => this.collectNumberValues(entry, keys));
    }
    if (!this.isRecord(value)) return [];

    const direct = Object.entries(value).flatMap(([key, entry]) => {
      if (!keys.includes(key)) return [];
      const parsed =
        typeof entry === "number"
          ? entry
          : typeof entry === "string"
            ? Number(entry)
            : Number.NaN;
      return Number.isFinite(parsed) ? [Math.abs(parsed)] : [];
    });
    return [
      ...direct,
      ...Object.values(value).flatMap((entry) =>
        this.collectNumberValues(entry, keys),
      ),
    ];
  }

  private uniqueStrings(values: string[]): string[] {
    return [...new Set(values.filter(Boolean))];
  }

  private optionalString(value: unknown): string | null {
    return value === null || value === undefined || value === ""
      ? null
      : String(value);
  }

  private optionalNumber(value: unknown): number | null {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    if (typeof value === "string") {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }

  private numberFromPaths(
    source: unknown,
    paths: string[][],
  ): number | null {
    for (const path of paths) {
      const value = this.valueAtPath(source, path);
      const numberValue = this.optionalNumber(value);
      if (numberValue !== null) return numberValue;
    }
    return null;
  }

  private valueAtPath(source: unknown, path: string[]): unknown {
    let current = source;
    for (const key of path) {
      if (!this.isRecord(current)) return null;
      current = current[key];
    }
    return current;
  }

  private isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  private toJsonInput(
    value: unknown,
    fallback: Prisma.InputJsonValue = {},
  ): Prisma.InputJsonValue {
    if (value === null || value === undefined) return fallback;
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }

  private roundMoney(value: number): number {
    return Math.round(value * 100) / 100;
  }
}
