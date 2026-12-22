"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  EnqueuedPromotionMutation,
  PromotionCatalogItem,
  PromotionCatalogItemsResponse,
  PromotionCatalogPaging,
} from "@/lib/types/promotions";
import {
  PromotionCampaignComposer,
  type PromotionComposerInitialItem,
} from "./promotion-campaign-composer";
import { applyPromotionDiscount } from "../_lib/promotion-discount-rules";

const CATALOG_ITEMS_PAGE_SIZE = 20;

interface CreateCampaignDrawerProps {
  accountId: string;
  marketplace: string;
  marketplaceLabel: string;
  presentation?: "modal" | "page";
  canEditCosts?: boolean;
  onClose: () => void;
  onSuccess: (result: EnqueuedPromotionMutation) => void;
}

export function CreateCampaignDrawer({
  accountId,
  marketplace,
  marketplaceLabel,
  presentation = "modal",
  canEditCosts = false,
  onClose,
  onSuccess,
}: CreateCampaignDrawerProps) {
  const [loadingItems, setLoadingItems] = useState(true);
  const [itemsError, setItemsError] = useState<string | null>(null);
  const [items, setItems] = useState<PromotionComposerInitialItem[]>([]);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogOnlyWithCost, setCatalogOnlyWithCost] = useState(false);
  const [catalogPaging, setCatalogPaging] =
    useState<PromotionCatalogPaging | null>(null);
  const requestSeqRef = useRef(0);

  const loadItems = useCallback(async () => {
    const requestSeq = requestSeqRef.current + 1;
    requestSeqRef.current = requestSeq;
    setLoadingItems(true);
    setItemsError(null);
    try {
      const params = new URLSearchParams({
        accountId,
        page: String(catalogPage),
        pageSize: String(CATALOG_ITEMS_PAGE_SIZE),
      });
      const trimmedSearch = catalogSearch.trim();
      if (trimmedSearch) params.set("q", trimmedSearch);
      if (catalogOnlyWithCost) params.set("onlyWithCost", "true");

      const res = await fetch(`/api/promotions/items/catalog?${params}`, {
        cache: "no-store",
      });
      if (requestSeq !== requestSeqRef.current) return;
      if (!res.ok) {
        setItemsError("Não foi possível carregar os itens da conta.");
        return;
      }

      const data: PromotionCatalogItemsResponse | PromotionCatalogItem[] =
        await res.json();
      if (requestSeq !== requestSeqRef.current) return;

      const catalogItems = Array.isArray(data) ? data : data.items;
      setCatalogPaging(Array.isArray(data) ? null : data.paging);
      setItems(
        catalogItems.map((item) => ({
          mlItemId: item.mlItemId,
          title: item.title,
          thumbnail: item.thumbnail,
          status: item.status,
          originalPrice: item.originalPrice,
          priceAutomationEnabled: item.priceAutomationEnabled ?? null,
          priceAutomationSyncedAt: item.priceAutomationSyncedAt ?? null,
          hasVariations: item.hasVariations ?? false,
          availableQty: item.availableQty,
          soldQty: item.soldQty,
          cost: item.cost,
          sku: item.sku,
          estimatedMarketplaceFeeRatePercent:
            item.estimatedMarketplaceFeeRatePercent,
          estimatedMarketplaceFeeAmount: item.estimatedMarketplaceFeeAmount,
          estimatedShippingCost: item.estimatedShippingCost,
          financialEstimateSource: item.financialEstimateSource,
          estimateSourceOrderId: item.estimateSourceOrderId,
          estimateSourceOrderDate: item.estimateSourceOrderDate,
          selected: false,
          dealPrice: applyPromotionDiscount(item.originalPrice, 10),
        })),
      );
    } catch {
      if (requestSeq === requestSeqRef.current) {
        setItemsError("Erro de conexão ao carregar itens.");
      }
    } finally {
      if (requestSeq === requestSeqRef.current) {
        setLoadingItems(false);
      }
    }
  }, [accountId, catalogOnlyWithCost, catalogPage, catalogSearch]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const handleCatalogSearchChange = useCallback((value: string) => {
    setCatalogPage(1);
    setCatalogSearch(value);
  }, []);

  const handleCatalogCostFilterChange = useCallback((value: boolean) => {
    setCatalogPage(1);
    setCatalogOnlyWithCost(value);
  }, []);

  return (
    <PromotionCampaignComposer
      accountId={accountId}
      marketplace={marketplace}
      mode="create"
      presentation={presentation}
      canEditCosts={canEditCosts}
      initialName=""
      items={items}
      loadingItems={loadingItems}
      itemsError={itemsError}
      catalogPaging={catalogPaging}
      onCatalogPageChange={setCatalogPage}
      onCatalogSearchChange={handleCatalogSearchChange}
      onCatalogCostFilterChange={handleCatalogCostFilterChange}
      marketplaceLabel={marketplaceLabel}
      onClose={onClose}
      onSuccess={onSuccess}
      onSubmit={async (input) => {
        const res = await fetch(`/api/promotions?accountId=${accountId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });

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
