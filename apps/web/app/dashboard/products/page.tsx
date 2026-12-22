"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useSearchParams } from "next/navigation";
import { Package } from "lucide-react";
import { ProductsFilters } from "./_components/products-filters";
import { ProductsTable } from "./_components/products-table";
import { ProductsStats } from "./_components/products-stats";
import { PageHeader } from "../_components/page-header";
import { DashboardPagination } from "../_components/dashboard-pagination";
import { DashboardRowsLoading } from "../_components/dashboard-loading-state";
import { userHasScreenPermission } from "@/lib/permissions";
import { useAuthStore } from "@/store/auth.store";
import type {
  ProductItem,
  ProductFilters,
  ProductListingStatusFilter,
  PaginatedProducts,
} from "@/lib/types/products";

const PAGE_SIZE = 50;
const VALID_LISTING_STATUSES: ProductListingStatusFilter[] = [
  "active",
  "paused",
  "all",
];

function readProductFilters(searchParams: {
  get: (name: string) => string | null;
}): ProductFilters {
  const listingStatus = searchParams.get("listingStatus");
  const noCost = searchParams.get("noCost") === "true";
  const filters: ProductFilters = {
    listingStatus: VALID_LISTING_STATUSES.includes(
      listingStatus as ProductListingStatusFilter,
    )
      ? (listingStatus as ProductListingStatusFilter)
      : "active",
  };

  const search =
    searchParams.get("search") ??
    searchParams.get("name") ??
    searchParams.get("sku");
  const minCost = searchParams.get("minCost");
  const maxCost = searchParams.get("maxCost");
  const marketplace = searchParams.get("marketplace");
  const companyId = searchParams.get("companyId");
  const marketplaceAccountId = searchParams.get("marketplaceAccountId");

  if (search) filters.search = search;
  if (marketplace) filters.marketplace = marketplace;
  if (companyId) filters.companyId = companyId;
  if (marketplaceAccountId) filters.marketplaceAccountId = marketplaceAccountId;
  if (noCost) {
    filters.noCost = true;
  } else {
    if (minCost) filters.minCost = minCost;
    if (maxCost) filters.maxCost = maxCost;
  }

  return filters;
}

async function fetchItems(
  filters: ProductFilters,
  page: number,
): Promise<PaginatedProducts | null> {
  const params = new URLSearchParams();
  if (filters.search) params.set("search", filters.search);
  if (filters.minCost) params.set("minCost", filters.minCost);
  if (filters.maxCost) params.set("maxCost", filters.maxCost);
  if (filters.noCost) params.set("noCost", "true");
  if (filters.marketplace) params.set("marketplace", filters.marketplace);
  if (filters.companyId) params.set("companyId", filters.companyId);
  if (filters.marketplaceAccountId) {
    params.set("marketplaceAccountId", filters.marketplaceAccountId);
  }
  if (filters.listingStatus) {
    params.set("listingStatus", filters.listingStatus);
  }
  params.set("page", String(page));
  params.set("limit", String(PAGE_SIZE));

  const res = await fetch(`/api/items?${params.toString()}`, {
    cache: "no-store",
  });
  if (!res.ok) return null;
  return res.json();
}

export default function ProductsPage() {
  const searchParams = useSearchParams();
  const searchKey = searchParams.toString();
  const initialFilters = useMemo(
    () => readProductFilters(searchParams),
    [searchKey, searchParams],
  );
  const lastSearchKey = useRef(searchKey);
  const user = useAuthStore((state) => state.user);
  const canWrite = userHasScreenPermission(user, "products.catalog", "write");
  const [filters, setFilters] = useState<ProductFilters>(() => initialFilters);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PaginatedProducts | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (f: ProductFilters, p: number) => {
    setLoading(true);
    try {
      const data = await fetchItems(f, p);
      setResult(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(filters, page);
  }, [filters, page, load]);

  useEffect(() => {
    if (lastSearchKey.current === searchKey) return;
    lastSearchKey.current = searchKey;
    setPage(1);
    setFilters(readProductFilters(searchParams));
  }, [searchKey, searchParams]);

  function handleFiltersChange(next: ProductFilters) {
    setPage(1);
    setFilters(next);
  }

  function handleItemUpdated(updated: ProductItem) {
    setResult((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((item) =>
              item.id === updated.id ? updated : item,
            ),
          }
        : prev,
    );
  }

  const items = result?.items ?? [];
  const total = result?.total ?? 0;
  const totalPages = result?.totalPages ?? 1;
  const stats = result?.stats;

  const pageStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const pageEnd = Math.min(page * PAGE_SIZE, total);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Package}
        title="Catálogo de produtos"
        description="Consulte o catálogo e mantenha o custo unitário de cada produto atualizado. O SKU permanece disponível apenas como referência."
      />

      <ProductsFilters
        filters={filters}
        onChange={handleFiltersChange}
        onImportDone={() => load(filters, page)}
        canWrite={canWrite}
      />

      <ProductsStats loading={loading} total={total} stats={stats} />

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <header className="border-b border-border/60 px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                Catálogo
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {loading
                  ? "Carregando produtos para os filtros selecionados."
                  : total > 0
                    ? `${total.toLocaleString("pt-BR")} produto(s) com os filtros atuais.`
                    : "Nenhum produto encontrado para os filtros selecionados."}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Edite somente o custo unitário. As alterações são salvas ao confirmar o campo.
              </p>
            </div>

            <div className="flex items-center gap-3">
              {!loading && totalPages > 1 && (
                <DashboardPagination
                  page={page}
                  totalPages={totalPages}
                  pageStart={pageStart}
                  pageEnd={pageEnd}
                  total={total}
                  itemLabel="produtos"
                  onPage={setPage}
                  compact
                />
              )}
            </div>
          </div>
        </header>

        <div className="p-4 sm:p-5">
          {loading ? (
            <DashboardRowsLoading />
          ) : (
            <div className="space-y-4">
              <ProductsTable
                items={items}
                onItemUpdated={handleItemUpdated}
                canWrite={canWrite}
              />
              <DashboardPagination
                page={page}
                totalPages={totalPages}
                pageStart={pageStart}
                pageEnd={pageEnd}
                total={total}
                itemLabel="produtos"
                onPage={setPage}
              />
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
