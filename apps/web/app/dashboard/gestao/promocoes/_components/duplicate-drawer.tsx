"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  EnqueuedPromotionMutation,
  Promotion,
  PromotionComposerConfig,
  PromotionWithItems,
} from "@/lib/types/promotions";
import {
  PromotionCampaignComposer,
  type PromotionComposerInitialItem,
} from "./promotion-campaign-composer";

interface DuplicateDrawerProps {
  source: Promotion;
  accountId: string;
  marketplace: string;
  marketplaceLabel: string;
  presentation?: "modal" | "page";
  canEditCosts?: boolean;
  onClose: () => void;
  onSuccess: (result: EnqueuedPromotionMutation) => void;
}

export function DuplicateDrawer({
  source,
  accountId,
  marketplace,
  marketplaceLabel,
  presentation = "modal",
  canEditCosts = false,
  onClose,
  onSuccess,
}: DuplicateDrawerProps) {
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
        setItemsError("Não foi possível carregar os itens da promoção.");
        return;
      }
      const data: PromotionWithItems = await res.json();
      setComposerConfig(data.composerConfig ?? null);
      const duplicableItems = data.items.filter(
        (item) =>
          item.status === "active" ||
          item.status === "started" ||
          item.status === "pending" ||
          item.status === "paused" ||
          item.status === "finished",
      );

      setItems(
        duplicableItems.map((item) => {
          const originalPrice =
            typeof item.currentPrice === "number" &&
            Number.isFinite(item.currentPrice) &&
            item.currentPrice > 0
              ? item.currentPrice
              : typeof item.originalPrice === "number" &&
                  Number.isFinite(item.originalPrice) &&
                  item.originalPrice > 0
                ? item.originalPrice
                : 0;
          const dealPrice =
            typeof item.dealPrice === "number" && item.dealPrice > 0
              ? item.dealPrice
              : (item.effectiveDealPrice ?? 0);
          const topDealPrice =
            typeof item.topDealPrice === "number" &&
            item.topDealPrice > 0
              ? item.topDealPrice
              : null;

          return {
            mlItemId: item.mlItemId,
            title: item.title,
            thumbnail: item.thumbnail,
            status: item.status,
            originalPrice,
            priceAutomationEnabled: item.priceAutomationEnabled ?? null,
            priceAutomationSyncedAt: item.priceAutomationSyncedAt ?? null,
            hasVariations: item.hasVariations ?? false,
            cost: item.cost,
            estimatedMarketplaceFeeRatePercent:
              item.estimatedMarketplaceFeeRatePercent,
            estimatedMarketplaceFeeAmount: item.estimatedMarketplaceFeeAmount,
            estimatedShippingCost: item.estimatedShippingCost,
            financialEstimateSource: item.financialEstimateSource,
            estimateSourceOrderId: item.estimateSourceOrderId,
            estimateSourceOrderDate: item.estimateSourceOrderDate,
            selected: true,
            dealPrice,
            topDealPrice,
          };
        }),
      );
    } catch {
      setItemsError("Erro de conexão ao carregar itens.");
    } finally {
      setLoadingItems(false);
    }
  }, [source.id, accountId]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  return (
    <PromotionCampaignComposer
      accountId={accountId}
      marketplace={marketplace}
      mode="duplicate"
      presentation={presentation}
      canEditCosts={canEditCosts}
      initialName={`Cópia de ${source.name}`}
      initialConfig={composerConfig}
      items={items}
      loadingItems={loadingItems}
      itemsError={itemsError}
      marketplaceLabel={marketplaceLabel}
      onClose={onClose}
      onSuccess={onSuccess}
      onSubmit={async (input) => {
        const res = await fetch(
          `/api/promotions/${source.id}/duplicate?accountId=${accountId}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(input),
          },
        );

        if (!res.ok) {
          const err = await res.json().catch(() => null);
          throw new Error(
            err?.message ?? err?.error ?? "Erro ao criar campanha. Tente novamente.",
          );
        }
        return (await res.json()) as EnqueuedPromotionMutation;
      }}
    />
  );
}
