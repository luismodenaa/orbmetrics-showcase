"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  EnqueuedPromotionMutation,
  Promotion,
  PromotionComposerConfig,
  PromotionItemEnriched,
  PromotionWithItems,
} from "@/lib/types/promotions";
import {
  promotionHasMarketplaceDefinedPrice,
  promotionRequiresDealPrice,
  promotionRequiresOfferId,
  promotionRequiresStock,
} from "../_lib/promotion-business-rules";
import {
  PromotionCampaignComposer,
  type PromotionComposerInitialItem,
} from "./promotion-campaign-composer";
import { getMaximumPromotionDealPrice } from "../_lib/promotion-discount-rules";
import { capturePosthogEvent } from "@/lib/analytics-vendors";
import { POSTHOG_WEB_EVENTS } from "@/lib/posthog-events";

interface ParticipateDrawerProps {
  source: Promotion;
  accountId: string;
  marketplace: string;
  marketplaceLabel: string;
  presentation?: "modal" | "page";
  canEditCosts?: boolean;
  onClose: () => void;
  onSuccess: (result: EnqueuedPromotionMutation) => void;
}

function resolveDealPrice(
  item: PromotionItemEnriched,
  originalPrice: number,
): number {
  if (item.priceMode === "marketplace_defined") {
    return (
      [
        item.effectiveDealPrice,
        item.suggestedDiscountedPrice,
        item.dealPrice,
      ].find(
        (value): value is number =>
          typeof value === "number" && Number.isFinite(value) && value > 0,
      ) ?? originalPrice
    );
  }

  const candidates = [
    item.suggestedDiscountedPrice ??
      item.effectiveDealPrice ??
      null,
    item.dealPrice,
    item.maxDiscountedPrice,
    item.minDiscountedPrice,
    originalPrice,
  ];

  const dealPrice = candidates.find(
    (value): value is number =>
      typeof value === "number" && Number.isFinite(value) && value > 0,
  ) ?? originalPrice;
  const maxDealPrice = getMaximumPromotionDealPrice(originalPrice);

  return maxDealPrice !== null && dealPrice > maxDealPrice
    ? maxDealPrice
    : dealPrice;
}

export function ParticipateDrawer({
  source,
  accountId,
  marketplace,
  marketplaceLabel,
  presentation = "modal",
  canEditCosts = false,
  onClose,
  onSuccess,
}: ParticipateDrawerProps) {
  const [loadingItems, setLoadingItems] = useState(true);
  const [items, setItems] = useState<PromotionComposerInitialItem[]>([]);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [composerConfig, setComposerConfig] =
    useState<PromotionComposerConfig | null>(null);

  const loadItems = useCallback(async () => {
    setLoadingItems(true);
    setItemsError(null);
    try {
      const res = await fetch(
        `/api/promotions/${source.id}?accountId=${accountId}`,
        { cache: "no-store" },
      );
      if (!res.ok) {
        setItemsError("Não foi possível carregar os itens elegíveis.");
        return;
      }

      const data: PromotionWithItems = await res.json();
      setComposerConfig(data.composerConfig ?? null);

      const requiresDealPrice = promotionRequiresDealPrice(source.type);
      const marketplaceDefinedPrice =
        promotionHasMarketplaceDefinedPrice(source.type);
      const requiresOfferId = promotionRequiresOfferId(source.type);
      const requiresStock = promotionRequiresStock(source.type, source.id);
      const eligibleItems = data.items.filter(
        (item) =>
          item.status === "candidate" && (!requiresOfferId || Boolean(item.offerId)),
      );

      setItems(
        eligibleItems.map((item) => {
          const stockMin = item.stock?.min ?? null;
          const stockMax = item.stock?.max ?? null;
          const originalPrice =
            typeof item.currentPrice === "number" && item.currentPrice > 0
              ? item.currentPrice
              : item.originalPrice;
          const meliPercent =
            item.meliPercent ?? source.benefits?.meli_percent ?? null;
          const sellerPercent =
            item.sellerPercent ?? source.benefits?.seller_percent ?? null;
          return {
            mlItemId: item.mlItemId,
            offerId: item.offerId,
            refId: item.refId,
            title: item.title,
            thumbnail: item.thumbnail,
            status: item.status,
            originalPrice,
            priceAutomationEnabled: item.priceAutomationEnabled ?? null,
            priceAutomationSyncedAt: item.priceAutomationSyncedAt ?? null,
            hasVariations: item.hasVariations ?? false,
            cost: item.cost,
            sku: item.sku,
            estimatedMarketplaceFeeRatePercent:
              item.estimatedMarketplaceFeeRatePercent,
            estimatedMarketplaceFeeAmount: item.estimatedMarketplaceFeeAmount,
            estimatedShippingCost: item.estimatedShippingCost,
            financialEstimateSource: item.financialEstimateSource,
            estimateSourceOrderId: item.estimateSourceOrderId,
            estimateSourceOrderDate: item.estimateSourceOrderDate,
            sellerCampaignParticipations:
              item.sellerCampaignParticipations ?? [],
            selected: true,
            dealPrice: resolveDealPrice(item, originalPrice),
            dealPriceRequired: requiresDealPrice,
            dealPriceReadOnly: marketplaceDefinedPrice,
            listingPriceReadOnly: marketplaceDefinedPrice,
            meliPercent,
            sellerPercent,
            topDealPrice: item.topDealPrice,
            stockRequired: requiresStock,
            stockMin,
            stockMax,
            stock: requiresStock ? stockMin ?? 1 : null,
          };
        }),
      );
      capturePosthogEvent(POSTHOG_WEB_EVENTS.promotionParticipationStarted, {
        campaign_type: source.type,
        campaign_id: source.id,
        items_count: data.items.filter((item) => item.status === "candidate").length,
      });
    } catch {
      setItemsError("Erro de conexão ao carregar itens elegíveis.");
    } finally {
      setLoadingItems(false);
    }
  }, [
    accountId,
    source.benefits?.meli_percent,
    source.benefits?.seller_percent,
    source.id,
    source.type,
  ]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  return (
    <PromotionCampaignComposer
      accountId={accountId}
      marketplace={marketplace}
      mode="participate"
      presentation={presentation}
      canEditCosts={canEditCosts}
      initialName={source.name}
      initialStartDate={source.start_date}
      initialFinishDate={source.finish_date}
      initialConfig={composerConfig}
      campaignFieldsReadOnly
      items={items}
      loadingItems={loadingItems}
      itemsError={itemsError}
      marketplaceLabel={marketplaceLabel}
      onClose={onClose}
      onSuccess={onSuccess}
      onSubmit={async (input) => {
        const res = await fetch(
          `/api/promotions/${source.id}/participate?accountId=${accountId}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...input,
              promotionType: source.type,
            }),
          },
        );

        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(
            err?.message ??
              err?.error ??
              "Erro ao participar da promoção. Tente novamente.",
          );
        }
        capturePosthogEvent(POSTHOG_WEB_EVENTS.promotionParticipationSubmitted, {
          campaign_type: source.type,
          campaign_id: source.id,
          item_count: input.items.length,
        });
        return (await res.json()) as EnqueuedPromotionMutation;
      }}
    />
  );
}
