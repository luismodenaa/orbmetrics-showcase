"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FileDown, FileText, Loader2 } from "lucide-react";
import { AttentionStrip } from "../../_components/attention-strip";
import { DashboardLoadingState } from "../../_components/dashboard-loading-state";
import { DataFreshness } from "../../_components/data-freshness";
import { GlobalFilterBar } from "../../_components/global-filter-bar";
import { MetricStrip } from "../../_components/metric-strip";
import { PageHeader } from "../../_components/page-header";
import { Button } from "@/components/ui/button";
import { fetchFinancialDre } from "@/lib/api/financial";
import {
  dashboardTableBodyClassName,
  dashboardTableHeaderRowClassName,
  dashboardTableNumericCellClassName,
  dashboardTableRowClassName,
  dashboardTableSurfaceClassName,
} from "@/lib/dashboard-table-styles";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";
import type { DreLine, DreResponse, FinancialDreGroup } from "@/lib/types/financial";
import { DrePeriodControl, type DreViewMode } from "../_components/dre-period-control";
import {
  currentMonthKeyForTimezone,
  formatBRL,
  formatDateTimeInTimezone,
} from "../_components/financial-format";

const LINE_GROUPS: Partial<Record<string, FinancialDreGroup>> = {
  marketplaceFees: "VARIABLE_COST",
  shippingCosts: "VARIABLE_COST",
  adsSpend: "VARIABLE_COST",
  cogs: "COGS",
  taxes: "VARIABLE_COST",
  otherExpenses: "OTHER",
  operationalExpenses: "OPERATING_EXPENSE",
  financialExpenses: "FINANCIAL_EXPENSE",
  otherIncome: "OTHER",
  importedAdjustments: "OTHER",
};

export default function FinancialDrePage() {
  return (
    <Suspense fallback={<DashboardLoadingState variant="financial-dre" />}>
      <FinancialDreContent />
    </Suspense>
  );
}

function FinancialDreContent() {
  const searchParams = useSearchParams();
  const user = useAuthStore((state) => state.user);
  const timezone = user?.timezone ?? "America/Sao_Paulo";
  const currentMonthKey = currentMonthKeyForTimezone(timezone);
  const requestedMonthKey = searchParams.get("monthKey");
  const initialMonthKey = requestedMonthKey && /^\d{4}-\d{2}$/.test(requestedMonthKey) ? requestedMonthKey : currentMonthKey;
  const [mode, setMode] = useState<DreViewMode>(searchParams.get("view") === "year" ? "year" : "month");
  const [year, setYear] = useState(Number(searchParams.get("year") ?? initialMonthKey.slice(0, 4)));
  const [month, setMonth] = useState(initialMonthKey.slice(5, 7));
  const [companyId, setCompanyId] = useState<string | undefined>(searchParams.get("companyId") ?? undefined);
  const [marketplace, setMarketplace] = useState<string | undefined>(searchParams.get("marketplace") ?? undefined);
  const [marketplaceAccountId, setMarketplaceAccountId] = useState<string | undefined>(searchParams.get("marketplaceAccountId") ?? undefined);
  const [data, setData] = useState<DreResponse | null>(null);
  const [previous, setPrevious] = useState<DreResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const requestRef = useRef(0);

  const filters = useMemo(() => {
    const scope = { companyId, marketplace, marketplaceAccountId };
    if (mode === "year") {
      return {
        current: { ...scope, periodStart: `${year}-01-01`, periodEnd: `${year}-12-31` },
        previous: { ...scope, periodStart: `${year - 1}-01-01`, periodEnd: `${year - 1}-12-31` },
      };
    }
    const currentDate = new Date(Date.UTC(year, Number(month) - 1, 1));
    const previousDate = new Date(Date.UTC(year, Number(month) - 2, 1));
    return {
      current: { ...scope, monthKey: currentDate.toISOString().slice(0, 7) },
      previous: { ...scope, monthKey: previousDate.toISOString().slice(0, 7) },
    };
  }, [companyId, marketplace, marketplaceAccountId, mode, month, year]);

  useEffect(() => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    Promise.all([fetchFinancialDre(filters.current), fetchFinancialDre(filters.previous)])
      .then(([currentResponse, previousResponse]) => {
        if (requestId !== requestRef.current) return;
        setData(currentResponse);
        setPrevious(previousResponse);
      })
      .catch((reason: unknown) => {
        if (requestId === requestRef.current) setError(reason instanceof Error ? reason.message : "Erro ao carregar DRE");
      })
      .finally(() => {
        if (requestId === requestRef.current) setLoading(false);
      });
  }, [filters]);

  async function exportPdf() {
    if (!data || data.status === "MISSING") return;
    setPdfLoading(true);
    try {
      const { exportFinancialDrePdf } = await import("@/lib/export-financial-dre-pdf");
      await exportFinancialDrePdf({
        periodKey: mode === "year" ? String(year) : `${year}-${month}`,
        periodLabel: mode === "year" ? `Ano de ${year}` : undefined,
        data,
      });
    } finally {
      setPdfLoading(false);
    }
  }

  const previousLines = new Map(flattenLines(previous?.lines ?? []).map((line) => [line.key, line]));
  const lines = flattenLines(data?.lines ?? []);
  const isCurrentPeriod = mode === "year" ? year === Number(currentMonthKey.slice(0, 4)) : `${year}-${month}` === currentMonthKey;
  const periodStart = mode === "year" ? `${year}-01-01` : `${year}-${month}-01`;
  const periodEnd = mode === "year" ? `${year}-12-31` : monthEndKey(year, Number(month));

  return (
    <div className="space-y-6">
      <PageHeader
        icon={FileText}
        title="DRE"
        description="Demonstrativo de resultado com comparação ao período anterior."
        actions={
          <Button variant="outline" onClick={() => void exportPdf()} disabled={pdfLoading || loading || !data || data.status === "MISSING"}>
            {pdfLoading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <FileDown className="size-4" aria-hidden="true" />}
            Exportar PDF
          </Button>
        }
      />

      <GlobalFilterBar
        companyId={companyId}
        marketplace={marketplace}
        marketplaceAccountId={marketplaceAccountId}
        onScopeChange={(accountId, nextMarketplace, nextCompanyId) => {
          setMarketplaceAccountId(accountId);
          setMarketplace(nextMarketplace);
          setCompanyId(nextCompanyId);
        }}
        showDateFilter={false}
        isPending={loading && Boolean(data)}
        trailing={
          <DrePeriodControl
            mode={mode}
            year={year}
            month={month}
            onChange={(next) => { setMode(next.mode); setYear(next.year); setMonth(next.month); }}
          />
        }
      />

      {error ? <AttentionStrip tone="danger" title="Erro ao carregar a DRE" description={error} /> : null}
      {isCurrentPeriod ? <AttentionStrip tone="warning" title={mode === "year" ? "Ano em andamento" : "Mês em andamento"} description="Os valores podem mudar conforme novas vendas, custos e lançamentos forem consolidados." /> : null}
      {data?.status === "STALE" ? <AttentionStrip tone="warning" title="Demonstrativo em atualização" description="Uma alteração recente marcou o consolidado como desatualizado. A próxima leitura recompõe o período." /> : null}

      {!data && loading ? <DashboardLoadingState variant="financial-dre" showChrome={false} /> : null}

      {data ? (
        <>
          <MetricStrip
            items={[
              { label: "Faturamento bruto", value: formatBRL(data.kpis.grossRevenue), delta: percentDelta(data.kpis.grossRevenue, previous?.kpis.grossRevenue), supporting: "vs. período anterior" },
              { label: "Margem de contribuição", value: formatBRL(data.kpis.contributionMargin), delta: percentDelta(data.kpis.contributionMargin, previous?.kpis.contributionMargin), supporting: `${data.kpis.contributionMarginPercent.toFixed(1)}% da receita líquida`, state: data.kpis.contributionMargin >= 0 ? "positive" : "danger" },
              { label: "Despesas operacionais", value: formatBRL(data.kpis.operationalExpenses), delta: invertDelta(percentDelta(data.kpis.operationalExpenses, previous?.kpis.operationalExpenses)), supporting: "queda é favorável", state: data.kpis.operationalExpenses > 0 ? "attention" : "default" },
              { label: "Lucro líquido", value: formatBRL(data.kpis.netProfit), delta: percentDelta(data.kpis.netProfit, previous?.kpis.netProfit), supporting: `Margem ${data.kpis.netMarginPercent.toFixed(1)}%`, state: data.kpis.netProfit >= 0 ? "positive" : "danger" },
            ]}
          />

          <DataFreshness
            label={data.computedAt ? `Consolidado em ${formatDateTimeInTimezone(data.computedAt, timezone)}.` : "Cálculo realizado sob demanda."}
            detail="Vendas, custos, Ads e lançamentos usam a mesma competência do demonstrativo."
            state={data.status === "STALE" ? "stale" : "current"}
          />

          {lines.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-card px-6 py-14 text-center">
              <p className="text-sm font-semibold text-foreground">Sem dados para o demonstrativo</p>
              <p className="mt-1 text-sm text-muted-foreground">Não há vendas ou lançamentos consolidados neste período.</p>
            </div>
          ) : (
            <section className="space-y-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">DRE detalhada</h2>
                <p className="mt-1 text-sm text-muted-foreground">Valores atuais, participação na receita e comparação equivalente.</p>
              </div>

              <div className={cn("hidden overflow-x-auto lg:block", dashboardTableSurfaceClassName)}>
                <table className="w-full min-w-[900px] text-sm">
                  <thead>
                    <tr className={dashboardTableHeaderRowClassName}>
                      <th className="px-4 py-3 text-left text-xs font-medium uppercase">Descrição</th>
                      <th className="px-4 py-3 text-right text-xs font-medium uppercase">Período atual</th>
                      <th className="px-4 py-3 text-right text-xs font-medium uppercase">% receita</th>
                      <th className="px-4 py-3 text-right text-xs font-medium uppercase">Período anterior</th>
                      <th className="px-4 py-3 text-right text-xs font-medium uppercase">Variação</th>
                    </tr>
                  </thead>
                  <tbody className={dashboardTableBodyClassName}>
                    {lines.map((line) => {
                      const prior = previousLines.get(line.key)?.amount ?? 0;
                      const href = drilldownHref(line, { periodStart, periodEnd, companyId, marketplace, marketplaceAccountId });
                      return (
                        <tr key={`${line.key}-${line.level}`} className={cn(dashboardTableRowClassName, line.kind === "total" && "bg-muted/30 font-semibold", line.kind === "section" && "bg-muted/15 font-medium")}>
                          <td className="px-4 py-3">
                            <span style={{ paddingLeft: line.level * 18 }}>
                              {href ? <Link href={href} className="text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{line.label}</Link> : line.label}
                            </span>
                          </td>
                          <td className={cn("px-4 py-3 font-medium", dashboardTableNumericCellClassName, amountClass(line.amount, line.kind))}>{formatBRL(line.amount)}</td>
                          <td className={cn("px-4 py-3 text-muted-foreground", dashboardTableNumericCellClassName)}>{line.percentOfRevenue.toFixed(1)}%</td>
                          <td className={cn("px-4 py-3 text-muted-foreground", dashboardTableNumericCellClassName)}>{formatBRL(prior)}</td>
                          <td className={cn("px-4 py-3", dashboardTableNumericCellClassName)}>{formatVariation(line.amount, prior)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2 lg:hidden">
                {lines.map((line) => {
                  const prior = previousLines.get(line.key)?.amount ?? 0;
                  const href = drilldownHref(line, { periodStart, periodEnd, companyId, marketplace, marketplaceAccountId });
                  return (
                    <article key={`${line.key}-${line.level}`} className={cn("rounded-xl border border-border bg-card p-4", line.kind === "total" && "bg-muted/30")}>
                      <div className="flex items-start justify-between gap-3">
                        <div style={{ paddingLeft: line.level * 8 }} className="min-w-0">
                          {href ? <Link href={href} className="text-sm font-medium text-foreground underline-offset-4 hover:underline">{line.label}</Link> : <p className="text-sm font-medium text-foreground">{line.label}</p>}
                          <p className="mt-1 text-xs text-muted-foreground">{line.percentOfRevenue.toFixed(1)}% da receita</p>
                        </div>
                        <p className={cn("shrink-0 text-sm font-semibold tabular-nums", amountClass(line.amount, line.kind))}>{formatBRL(line.amount)}</p>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-3 text-xs text-muted-foreground">
                        <span>Anterior {formatBRL(prior)}</span>
                        <span>{formatVariation(line.amount, prior)}</span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}

function flattenLines(lines: DreLine[]): DreLine[] {
  return lines.flatMap((line) => [line, ...(line.children ?? [])]);
}

function percentDelta(current: number, previous?: number): number | null {
  if (previous === undefined) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round((((current - previous) / Math.abs(previous)) * 100) * 10) / 10;
}

function invertDelta(value: number | null): number | null {
  return value === null ? null : -value;
}

function formatVariation(current: number, previous: number): string {
  const delta = percentDelta(current, previous);
  if (delta === null) return "Sem base";
  return `${delta > 0 ? "+" : ""}${delta.toFixed(1)}%`;
}

function amountClass(amount: number, kind: DreLine["kind"]): string {
  if (amount < 0) return "text-destructive";
  if (amount > 0 && kind !== "line") return "text-success";
  return "text-foreground";
}

function monthEndKey(year: number, month: number): string {
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function drilldownHref(
  line: DreLine,
  scope: {
    periodStart: string;
    periodEnd: string;
    companyId?: string;
    marketplace?: string;
    marketplaceAccountId?: string;
  },
): string | null {
  const dreGroup = LINE_GROUPS[line.key];
  if (!dreGroup) return null;
  const query = new URLSearchParams({
    periodStart: scope.periodStart,
    periodEnd: scope.periodEnd,
    dreGroup,
    type: line.key === "otherIncome" ? "REVENUE" : "EXPENSE",
  });
  if (scope.companyId) query.set("companyId", scope.companyId);
  if (scope.marketplace) query.set("marketplace", scope.marketplace);
  if (scope.marketplaceAccountId) query.set("marketplaceAccountId", scope.marketplaceAccountId);
  return `/dashboard/financeiro/movimentacoes?${query.toString()}`;
}
