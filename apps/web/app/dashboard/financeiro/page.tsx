"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { FileText, Plus, ReceiptText, Repeat2, WalletCards } from "lucide-react";
import { AttentionStrip } from "../_components/attention-strip";
import { ChartFrame } from "../_components/chart-frame";
import { DashboardLoadingState } from "../_components/dashboard-loading-state";
import { DataFreshness } from "../_components/data-freshness";
import { getDashboardPresetRange } from "../_components/dashboard-date-filter";
import { GlobalFilterBar } from "../_components/global-filter-bar";
import { MetricStrip } from "../_components/metric-strip";
import { PageHeader } from "../_components/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  fetchFinancialOverview,
  fetchFinancialOverviewAttention,
} from "@/lib/api/financial";
import { readLastDateFilter, resolveDateFilterRange } from "@/lib/last-date-filter";
import { userHasScreenPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/store/auth.store";
import type { DashboardPeriod } from "@/lib/types/dashboard";
import type {
  FinancialOverviewAttentionResponse,
  FinancialOverviewFilters,
  FinancialOverviewResponse,
} from "@/lib/types/financial";
import { FinancialExpenseComposition } from "./_components/financial-expense-composition";
import {
  formatBRL,
  formatDate,
  formatDateTimeInTimezone,
  periodRangeTouchesCurrentMonth,
} from "./_components/financial-format";
import { FinancialResultsChart } from "./_components/financial-results-chart";
import { NewEntryDrawer } from "./_components/new-entry-drawer";
import { useFinancialCategories } from "./_hooks/use-financial-categories";

const DEFAULT_PERIOD: DashboardPeriod = "30d";

export default function FinancialOverviewPage() {
  const user = useAuthStore((state) => state.user);
  const timezone = user?.timezone ?? "America/Sao_Paulo";
  const canWrite = userHasScreenPermission(user, "financial.entries", "write");
  const initialRange = getDashboardPresetRange(DEFAULT_PERIOD);
  const [filters, setFilters] = useState<FinancialOverviewFilters>({
    periodStart: initialRange.dateFrom,
    periodEnd: initialRange.dateTo,
  });
  const [data, setData] = useState<FinancialOverviewResponse | null>(null);
  const [attention, setAttention] =
    useState<FinancialOverviewAttentionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const requestRef = useRef(0);
  const { categories, refresh: refreshCategories } = useFinancialCategories();

  useEffect(() => {
    const stored = readLastDateFilter();
    if (!stored) return;
    const range = resolveDateFilterRange(stored);
    setFilters((current) => ({
      ...current,
      periodStart: range.dateFrom,
      periodEnd: range.dateTo,
    }));
  }, []);

  useEffect(() => {
    const requestId = ++requestRef.current;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    Promise.all([
      fetchFinancialOverview(filters, controller.signal),
      fetchFinancialOverviewAttention(filters, controller.signal),
    ])
      .then(([overviewResponse, attentionResponse]) => {
        if (requestId !== requestRef.current || controller.signal.aborted) return;
        setData(overviewResponse);
        setAttention(attentionResponse);
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === "AbortError") return;
        if (requestId !== requestRef.current) return;
        setError(reason instanceof Error ? reason.message : "Erro ao carregar a visão financeira");
      })
      .finally(() => {
        if (requestId === requestRef.current && !controller.signal.aborted) {
          setLoading(false);
        }
      });
    return () => controller.abort();
  }, [filters]);

  const activePeriod = useMemo(() => {
    const presets: DashboardPeriod[] = ["1d", "yesterday", "7d", "14d", "30d"];
    return presets.find((period) => {
      const range = getDashboardPresetRange(period);
      return range.dateFrom === filters.periodStart && range.dateTo === filters.periodEnd;
    });
  }, [filters.periodEnd, filters.periodStart]);

  function updateFilters(next: Partial<FinancialOverviewFilters>) {
    setFilters((current) => ({ ...current, ...next }));
  }

  async function refresh() {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const [overviewResponse, attentionResponse] = await Promise.all([
        fetchFinancialOverview(filters),
        fetchFinancialOverviewAttention(filters),
      ]);
      if (requestId === requestRef.current) {
        setData(overviewResponse);
        setAttention(attentionResponse);
      }
    } catch (reason) {
      if (requestId === requestRef.current) {
        setError(reason instanceof Error ? reason.message : "Erro ao carregar a visão financeira");
      }
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }

  const touchesCurrentMonth = periodRangeTouchesCurrentMonth(
    filters.periodStart,
    filters.periodEnd,
    timezone,
  );

  return (
    <div className="space-y-6">
      <PageHeader
        icon={WalletCards}
        title="Visão geral financeira"
        description="Resultado por competência, evolução do período e pendências que exigem ação."
        actions={
          canWrite ? (
            <Button onClick={() => setDrawerOpen(true)}>
              <Plus className="size-4" aria-hidden="true" />
              Novo lançamento
            </Button>
          ) : null
        }
      />

      <GlobalFilterBar
        companyId={filters.companyId}
        marketplace={filters.marketplace}
        marketplaceAccountId={filters.marketplaceAccountId}
        onScopeChange={(marketplaceAccountId, marketplace, companyId) =>
          updateFilters({ marketplaceAccountId, marketplace, companyId })
        }
        period={activePeriod ?? DEFAULT_PERIOD}
        dateFrom={activePeriod ? undefined : filters.periodStart}
        dateTo={activePeriod ? undefined : filters.periodEnd}
        onPeriodChange={(period) => {
          const range = getDashboardPresetRange(period);
          updateFilters({ periodStart: range.dateFrom, periodEnd: range.dateTo });
        }}
        onCustomRangeApply={(periodStart, periodEnd) => updateFilters({ periodStart, periodEnd })}
        isPending={loading && Boolean(data)}
      />

      {error ? (
        <AttentionStrip
          tone="danger"
          title="Não foi possível carregar a visão financeira"
          description={error}
          action={<Button variant="outline" size="sm" onClick={() => void refresh()}>Tentar novamente</Button>}
        />
      ) : null}

      {!data && loading ? <DashboardLoadingState variant="financial-overview" showChrome={false} /> : null}

      {data ? (
        <>
          {attention && attention.overdueEntries > 0 ? (
            <AttentionStrip
              tone="danger"
              title={`${attention.overdueEntries} lançamento(s) vencido(s)`}
              description="Revise os vencimentos e atualize o status para manter o resultado operacional confiável."
              action={<Link href="/dashboard/financeiro/movimentacoes?status=PENDING" className={buttonVariants({ variant: "outline", size: "sm" })}>Ver pendências</Link>}
            />
          ) : touchesCurrentMonth || data.statement.status === "PARTIAL" ? (
            <AttentionStrip
              tone="warning"
              title="Período ainda em andamento"
              description="Vendas, custos e lançamentos futuros podem alterar os totais até o fechamento da competência."
            />
          ) : attention && (attention.pausedRecurrences > 0 || attention.endingRecurrences > 0) ? (
            <AttentionStrip
              title="Recorrências precisam de revisão"
              description={`${attention.pausedRecurrences} pausada(s) e ${attention.endingRecurrences} encerrando nos próximos 30 dias.`}
              action={<Link href="/dashboard/financeiro/recorrencias" className={buttonVariants({ variant: "outline", size: "sm" })}>Revisar</Link>}
            />
          ) : null}

          <MetricStrip
            items={[
              { label: "Receita líquida", value: formatBRL(data.kpis.netRevenue), delta: data.kpis.netRevenueDelta, supporting: "vs. período anterior" },
              { label: "Margem de contribuição", value: formatBRL(data.kpis.contributionMargin), delta: data.kpis.contributionMarginDelta, supporting: "após custos variáveis", state: data.kpis.contributionMargin >= 0 ? "positive" : "danger" },
              { label: "Despesas operacionais", value: formatBRL(data.kpis.operationalExpenses), delta: data.kpis.operationalExpensesDelta, supporting: "vs. período anterior", state: data.kpis.operationalExpenses > 0 ? "attention" : "default" },
              { label: "Lucro líquido", value: formatBRL(data.kpis.netProfit), delta: data.kpis.netProfitDelta, supporting: `Margem ${data.kpis.netMarginPercent.toFixed(1)}%`, state: data.kpis.netProfit >= 0 ? "positive" : "danger" },
            ]}
          />

          <DataFreshness
            label={data.statement.computedAt ? `Consolidado em ${formatDateTimeInTimezone(data.statement.computedAt, timezone)}.` : "Cálculo sob demanda."}
            detail="A análise usa snapshots de vendas, custos e lançamentos por competência."
            state={data.statement.status === "STALE" ? "stale" : "current"}
          />

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <ChartFrame
              title="Evolução do resultado"
              description="Receita líquida, custos e despesas e lucro líquido ao longo do recorte."
            >
              <FinancialResultsChart data={data.series} />
            </ChartFrame>
            <ChartFrame
              title="Despesas por grupo"
              description="Participação dos principais grupos da DRE."
            >
              <FinancialExpenseComposition data={data.expenseComposition} />
            </ChartFrame>
          </div>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <ChartFrame
              title="Pendências e próximos vencimentos"
              description="Lançamentos pendentes vencidos ou com vencimento nos próximos 30 dias."
              action={<Link href="/dashboard/financeiro/movimentacoes" className={buttonVariants({ variant: "outline", size: "sm" })}>Abrir lançamentos</Link>}
            >
              {attention && attention.upcoming.length > 0 ? (
                <div className="divide-y divide-border/60">
                  {attention.upcoming.map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{entry.description ?? entry.category.name}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{entry.category.name} · vence em {formatDate(entry.dueDate)}</p>
                      </div>
                      <span className={cn("shrink-0 text-sm font-semibold tabular-nums", entry.type === "REVENUE" ? "text-success" : "text-destructive")}>
                        {entry.type === "REVENUE" ? "+" : "−"} {formatBRL(entry.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex min-h-32 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
                  Nenhuma pendência próxima.
                </div>
              )}
            </ChartFrame>

            <ChartFrame title="Atalhos" description="Acesse as rotinas financeiras mais usadas.">
              <div className="space-y-2">
                {[
                  { href: "/dashboard/financeiro/movimentacoes", label: "Lançamentos", icon: ReceiptText },
                  { href: "/dashboard/financeiro/dre", label: "Abrir DRE", icon: FileText },
                  { href: "/dashboard/financeiro/recorrencias", label: "Recorrências", icon: Repeat2 },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link key={item.href} href={item.href} className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-background px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <Icon className="size-4 text-primary" aria-hidden="true" />
                      {item.label}
                    </Link>
                  );
                })}
              </div>
            </ChartFrame>
          </div>
        </>
      ) : null}

      <NewEntryDrawer
        open={drawerOpen && canWrite}
        categories={categories}
        defaultMarketplaceAccountId={filters.marketplaceAccountId}
        onClose={() => setDrawerOpen(false)}
        onSaved={() => {
          void Promise.all([refresh(), refreshCategories()]);
        }}
      />
    </div>
  );
}
