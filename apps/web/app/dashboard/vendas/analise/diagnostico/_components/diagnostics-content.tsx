"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { AlertCircle, ArrowUpRight, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DashboardPagination } from "@/app/dashboard/_components/dashboard-pagination";
import { ProductThumbnail } from "@/app/dashboard/_components/product-thumbnail";
import { DashboardFilterSelect } from "@/app/dashboard/_components/dashboard-filter-select";
import { DashboardFilterSearchInput } from "@/app/dashboard/_components/dashboard-filter-search-input";
import { DEFAULT_DASHBOARD_DATE_PRESETS, getDashboardPresetRange } from "@/app/dashboard/_components/dashboard-date-filter";
import { GlobalFilterBar } from "@/app/dashboard/_components/global-filter-bar";
import type { DashboardPeriod } from "@/lib/types/dashboard";

export type DiagnosticKind = "visits_without_sales" | "zero_visits_zero_sales" | "low_conversion" | "low_traffic_high_conversion" | "insufficient_data" | "out_of_stock" | "no_issue";
export interface DiagnosticItem {
  analysisDateFrom: string | null;
  marketplaceAccountId: string;
  externalId: string;
  title: string;
  thumbnail: string | null;
  availableQty: number;
  permalink: string | null;
  kind: DiagnosticKind;
  visits: number | null;
  measuredVisits?: number | null;
  soldQty: number;
  ordersCount: number | null;
  ordersPerVisitPercent: number | null;
  unitsPerVisitPercent: number | null;
  measuredDays: number;
  coverageDays: number;
  benchmark?: { maximumVisits: number; conversionPercentile: number };
}
export interface DiagnosticsResult {
  items: DiagnosticItem[];
  total: number;
  page: number;
  totalPages: number;
  dateFrom: string;
  dateTo: string;
  analysisDateTo: string | null;
  consolidatedThrough: string;
  includesToday: boolean;
  measuredAt: string | null;
  counts: Record<DiagnosticKind, number>;
  withSalesCount: number;
  benchmarkRequired: boolean;
}

const datePresets = DEFAULT_DASHBOARD_DATE_PRESETS.filter(({ value }) => value !== "1d" && value !== "yesterday");
const filters = [
  { value: "all", label: "Todos os diagnósticos" },
  { value: "with_sales", label: "Com vendas" },
  { value: "visits_without_sales", label: "Visitas sem vendas" },
  { value: "zero_visits_zero_sales", label: "Sem visitas e sem vendas" },
  { value: "low_conversion", label: "Baixa conversão" },
  { value: "low_traffic_high_conversion", label: "Poucas visitas e alta conversão" },
  { value: "insufficient_data", label: "Dados insuficientes" },
] as const;
const labels: Record<DiagnosticKind, string> = {
  visits_without_sales: "Visitas sem vendas",
  zero_visits_zero_sales: "Sem visitas e sem vendas",
  low_conversion: "Baixa conversão",
  low_traffic_high_conversion: "Poucas visitas e alta conversão",
  insufficient_data: "Dados insuficientes",
  out_of_stock: "Sem estoque",
  no_issue: "Sem sinal prioritário",
};
const descriptions: Record<DiagnosticKind, string> = {
  visits_without_sales: "O anúncio recebeu visitas, mas não registrou vendas neste período. Revise preço, frete e apresentação.",
  zero_visits_zero_sales: "O anúncio não registrou visitas nem vendas. Confira exposição e disponibilidade.",
  low_conversion: "Menos de 1 pedido a cada 100 visitas. Revise a oferta; este limite é uma referência inicial.",
  low_traffic_high_conversion: "O anúncio converte bem em relação à categoria. Avalie formas de aumentar a exposição.",
  insufficient_data: "O diagnóstico precisa de dados completos de visitas e pedidos para este período.",
  out_of_stock: "Sem estoque disponível agora. Reponha antes de avaliar a conversão.",
  no_issue: "Nenhum sinal prioritário nos dados disponíveis.",
};
const number = (value: number | null) => value === null ? "—" : value.toLocaleString("pt-BR");
const percent = (value: number | null) => value === null ? "—" : `${value.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
const dateLabel = (value: string) => value.split("-").reverse().join("/");

export function DiagnosticsContent({ result, error = false }: { result: DiagnosticsResult | null; error?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const period = (params.get("period") ?? "30d") as DashboardPeriod;
  const dateFrom = params.get("dateFrom") ?? undefined;
  const dateTo = params.get("dateTo") ?? undefined;
  const diagnostic = params.get("diagnostic") ?? "all";
  const appliedSearch = params.get("search") ?? "";
  const [search, setSearch] = useState(appliedSearch);
  const [isPending, startTransition] = useTransition();
  const [pendingQuery, setPendingQuery] = useOptimistic(params.toString());
  useEffect(() => setSearch(appliedSearch), [appliedSearch]);

  const diagnosticOptions = filters.map(({ value, label }) => {
    const count = value === "all" ? undefined : value === "with_sales" ? result?.withSalesCount : result?.counts[value];
    return {
      value,
      label: count === undefined ? label : `${label} (${number(count)})`,
    };
  });
  const needsBenchmark = diagnostic === "low_traffic_high_conversion" && result?.benchmarkRequired &&
    Object.values(result.counts).some((count) => count > 0);

  function update(changes: Record<string, string | undefined>, clearPage = true) {
    const next = new URLSearchParams(pendingQuery);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (clearPage) next.delete("page");
    const query = next.toString();
    startTransition(() => {
      setPendingQuery(query);
      router.push(query ? `${pathname}?${query}` : pathname);
    });
  }

  function applySearch(value: string) {
    const normalized = value.trim();
    setSearch(normalized);
    update({ search: normalized || undefined });
  }
  return <div className="space-y-5">
    <GlobalFilterBar
      companyId={params.get("companyId") ?? undefined}
      marketplace="MERCADO_LIVRE"
      marketplaceAccountId={params.get("marketplaceAccountId") ?? undefined}
      scopeAllowedMarketplaces={["MERCADO_LIVRE"]}
      onScopeChange={(accountId, _marketplace, companyId) => update({ marketplaceAccountId: accountId, companyId })}
      period={period}
      datePresets={datePresets}
      resetPeriod="30d"
      dateFrom={dateFrom}
      dateTo={dateTo}
      onPeriodChange={(value) => update({ period: value, dateFrom: undefined, dateTo: undefined })}
      onCustomRangeApply={(from, to) => update({ dateFrom: from, dateTo: to, period: undefined })}
      maxDate={result?.consolidatedThrough}
      maxRangeDays={149}
      getPresetRange={(value) => result ?? getDashboardPresetRange(value)}
      isPending={isPending}
    />
    <div className="space-y-3">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-foreground">Anúncios no período</h2>
        <p className="text-sm text-muted-foreground" role="status">{result ? `${number(result.total)} anúncio(s) no filtro · ${dateLabel(result.dateFrom)} a ${dateLabel(result.dateTo)}` : "Selecione um período para analisar."}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <form
          role="search"
          aria-label="Buscar anúncios"
          className="flex w-full min-w-0 gap-2 sm:max-w-md"
          onSubmit={(event) => {
            event.preventDefault();
            applySearch(search);
          }}
        >
          <DashboardFilterSearchInput
            ariaLabel="Título do anúncio"
            placeholder="Buscar por título do anúncio"
            className="relative min-w-0 flex-1"
            value={search}
            maxLength={200}
            onChange={setSearch}
            onClear={() => applySearch("")}
          />
          <Button type="submit" variant="outline" size="lg" className="h-auto">Buscar</Button>
        </form>
        <DashboardFilterSelect aria-label="Filtrar diagnóstico" value={diagnostic} options={diagnosticOptions} onChange={(value) => update({ diagnostic: value === "all" ? undefined : value })} className="min-w-56" />
      </div>
    </div>
    <div className="flex gap-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
      <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-1">
        <p>{result?.analysisDateTo
          ? `O diagnóstico considera visitas até ${result.analysisDateTo.split("-").reverse().join("/")}.${result.dateTo > result.analysisDateTo ? " Dias mais recentes ainda não estão consolidados." : ""} Cada conta é analisada desde o início da coleta por anúncio. Lacunas aparecem como “Dados insuficientes”.`
          : result
            ? "Este período ainda não tem visitas consolidadas. O Mercado Livre pode levar até 48 horas após o fim do dia para disponibilizá-las."
            : "Visitas podem levar até 48 horas após o fim do dia para ficar disponíveis."}</p>
        <p>Pedidos por visita considera cada pedido uma vez. Unidades por visita considera todos os itens vendidos.</p>
      </div>
    </div>
    {error ? <div role="alert" className="flex gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-foreground"><AlertCircle className="size-4 shrink-0" />Não foi possível carregar o diagnóstico. Atualize a página para tentar novamente.</div> : null}
    {!error && result?.items.length === 0 ? (
      <div className="rounded-xl border border-border bg-card px-6 py-12 text-center">
        {needsBenchmark ? <>
          <p className="font-medium text-foreground">Amostra insuficiente para comparar</p>
          <p className="mt-1 text-sm text-muted-foreground">São necessários mais anúncios da mesma categoria com visitas e pedidos no período. Tente ampliar o período ou a busca.</p>
        </> : <>
          <p className="font-medium text-foreground">Nenhum anúncio neste filtro</p>
          <p className="mt-1 text-sm text-muted-foreground">Ajuste o período, a conta ou o diagnóstico.</p>
        </>}
        {appliedSearch ? <Button variant="outline" className="mt-4" onClick={() => applySearch("")}>Limpar busca por título</Button> : null}
      </div>
    ) : null}
    {result && result.items.length > 0 ? <section aria-label="Resultados do diagnóstico" className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="divide-y divide-border/70">
        {result.items.map((item) => <article key={`${item.marketplaceAccountId}:${item.externalId}`} className="p-4 sm:p-5">
          <div className="flex gap-3 sm:gap-4">
            <ProductThumbnail src={item.thumbnail} alt={item.title} size={52} className="size-13 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <div className="min-w-0">
                  <h3 className="line-clamp-2 text-sm font-semibold text-foreground">{item.title}</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">{item.externalId}</p>
                </div>
                <strong className="text-sm font-semibold text-foreground">{labels[item.kind]}</strong>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">{descriptions[item.kind]}</p>
              {item.benchmark ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  Referência da categoria nesta conta: até {number(item.benchmark.maximumVisits)} visitas e acima de {percent(item.benchmark.conversionPercentile)} em pedidos por visita.
                </p>
              ) : null}
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border/70 pt-3 sm:grid-cols-4">
                <div>
                  <dt className="text-xs text-muted-foreground">
                    {item.measuredDays > 0 && item.measuredDays < item.coverageDays ? "Visitas (parcial)" : "Visitas"}
                  </dt>
                  <dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                    {number(item.measuredVisits ?? item.visits)}
                  </dd>
                </div>
                <div><dt className="text-xs text-muted-foreground">Pedidos</dt><dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{number(item.kind === "insufficient_data" && item.ordersCount === 0 ? null : item.ordersCount)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Pedidos / visita</dt><dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{percent(item.ordersPerVisitPercent)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Unidades / visita</dt><dd className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{percent(item.unitsPerVisitPercent)}</dd></div>
              </dl>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>{item.coverageDays > 0
                  ? `${item.measuredDays} de ${item.coverageDays} dias com visitas coletadas${item.analysisDateFrom && item.analysisDateFrom > result.dateFrom ? ` desde ${item.analysisDateFrom.split("-").reverse().join("/")}` : ""}`
                  : item.analysisDateFrom && result.analysisDateTo && item.analysisDateFrom > result.analysisDateTo
                    ? `Coleta desta conta começou em ${item.analysisDateFrom.split("-").reverse().join("/")}, após o período analisável`
                    : "Sem dias consolidados neste período"}
                  {item.coverageDays > 0 && (item.kind !== "insufficient_data" || item.soldQty > 0) ? ` · ${number(item.soldQty)} unidade(s) vendida(s) no período analisado` : null}
                </span>
                {item.permalink ? <a href={item.permalink} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">Ver anúncio <ArrowUpRight aria-hidden="true" className="size-3.5" /></a> : null}
              </div>
            </div>
          </div>
        </article>)}
      </div>
    </section> : null}
    {result ? <DashboardPagination page={result.page} totalPages={result.totalPages} total={result.total} pageStart={result.total ? (result.page - 1) * 25 + 1 : 0} pageEnd={Math.min(result.page * 25, result.total)} itemLabel="anúncios" onPage={(value) => update({ page: value > 1 ? String(value) : undefined }, false)} /> : null}
  </div>;
}
