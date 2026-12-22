"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
} from "recharts";
import { BarChart3, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { SalesDigestReport } from "@/lib/types/sales-digest";

const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export function SalesDigestReportDialog() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const reportId = searchParams.get("salesDigestReport");
  const [report, setReport] = useState<SalesDigestReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = useCallback(() => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("salesDigestReport");
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    setReport(null);
    setError(null);
  }, [pathname, router, searchParams]);

  useEffect(() => {
    if (!reportId) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch(`/api/sales-digest/reports/${encodeURIComponent(reportId)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? "Resumo indisponível");
        setReport(data as SalesDigestReport);
      })
      .catch((requestError: unknown) => {
        if (requestError instanceof DOMException && requestError.name === "AbortError") return;
        setError(
          requestError instanceof Error
            ? requestError.message
            : "Não foi possível carregar o resumo.",
        );
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [reportId]);

  useEffect(() => {
    if (!reportId) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [close, reportId]);

  if (!reportId) return null;
  const aggregate = report?.payload.consolidated;

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center sm:items-center sm:p-4">
      <button type="button" aria-label="Fechar resumo" className="absolute inset-0 bg-black/60 backdrop-blur-[2px]" onClick={close} />
      <section role="dialog" aria-modal="true" aria-labelledby="sales-digest-report-title" className="relative z-10 max-h-[94vh] w-full overflow-y-auto rounded-t-xl border border-border bg-background shadow-2xl sm:max-w-4xl sm:rounded-xl">
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-border bg-background/95 px-5 py-4 backdrop-blur sm:px-6">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <BarChart3 className="size-5" aria-hidden />
            </span>
            <div>
              <h2 id="sales-digest-report-title" className="text-lg font-semibold text-foreground">
                {report?.slot === "EVENING" ? "Resumo do dia" : "Resumo de ontem"}
              </h2>
              <p className="mt-0.5 text-sm text-muted-foreground">{report?.payload.reportDayLabel ?? "Carregando dados…"}</p>
            </div>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={close} autoFocus>
            <X className="size-4" aria-hidden />
            <span className="sr-only">Fechar</span>
          </Button>
        </header>

        <div className="space-y-5 p-5 sm:p-6">
          {loading ? (
            <div className="flex min-h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Preparando seu resumo…
            </div>
          ) : error ? (
            <div role="alert" className="rounded-lg border border-destructive/20 bg-destructive/10 p-4 text-sm text-destructive">{error}</div>
          ) : report && aggregate ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Metric label="Faturamento bruto" value={BRL.format(aggregate.revenue)} accent />
                <Metric label="Pedidos" value={aggregate.orders.toLocaleString("pt-BR")} />
                <Metric label="Ticket médio" value={BRL.format(aggregate.avgTicket)} />
                <Metric label="Margem de Contribuição" value={`${BRL.format(aggregate.contributionProfit)} (${aggregate.contributionMargin.toFixed(1)}%)`} />
              </div>

              {report.payload.comparison ? (
                <Card>
                  <CardContent className="grid gap-3 p-4 sm:grid-cols-2">
                    <Comparison label={`Faturamento vs. ${report.payload.comparison.comparisonDayLabel}`} value={report.payload.comparison.revenuePct} />
                    <Comparison label="Pedidos no comparativo" value={report.payload.comparison.ordersPct} />
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardContent className="p-4 sm:p-5">
                  <h3 className="text-sm font-semibold text-foreground">Vendas ao longo do dia</h3>
                  <div className="mt-4 h-56 w-full" aria-label="Gráfico de vendas por hora">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={report.payload.hourlyBuckets}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="hour" tickFormatter={(hour) => `${hour}h`} fontSize={11} />
                        <Tooltip formatter={(value) => [Number(value).toLocaleString("pt-BR"), "Pedidos"]} labelFormatter={(hour) => `${hour}h`} />
                        <Bar dataKey="orderCount" fill="var(--primary)" radius={[5, 5, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <div>
                <h3 className="mb-3 text-sm font-semibold text-foreground">Comparação entre contas</h3>
                {report.payload.accounts.length === 0 ? (
                  <p className="rounded-lg border border-border bg-muted/30 p-4 text-sm text-muted-foreground">Nenhuma venda consolidada neste período.</p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {report.payload.accounts.map((account) => (
                      <Card key={account.marketplaceAccountId}>
                        <CardContent className="p-4">
                          <p className="font-medium text-foreground">{account.label}</p>
                          <p className="mt-0.5 text-xs text-muted-foreground">{marketplaceLabel(account.marketplace)}</p>
                          <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                            <AccountMetric label="Faturamento" value={BRL.format(account.agg.revenue)} />
                            <AccountMetric label="Pedidos" value={account.agg.orders.toLocaleString("pt-BR")} />
                            <AccountMetric label="Ticket" value={BRL.format(account.agg.avgTicket)} />
                            <AccountMetric label="Margem de Contribuição" value={`${BRL.format(account.agg.contributionProfit)} (${account.agg.contributionMargin.toFixed(1)}%)`} />
                          </div>
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function Metric({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return <div className={accent ? "rounded-lg border border-primary/20 bg-primary/10 p-4" : "rounded-lg border border-border bg-card p-4"}><p className="text-xs font-medium text-muted-foreground">{label}</p><p className={accent ? "mt-1 text-lg font-bold text-primary" : "mt-1 text-lg font-bold text-foreground"}>{value}</p></div>;
}

function Comparison({ label, value }: { label: string; value: string | null }) {
  const numeric = value ? Number.parseFloat(value) : null;
  return <div><p className="text-xs text-muted-foreground">{label}</p><p className={numeric !== null && numeric < 0 ? "mt-1 font-semibold text-destructive" : "mt-1 font-semibold text-emerald-600 dark:text-emerald-400"}>{value ?? "Sem base anterior"}</p></div>;
}

function AccountMetric({ label, value }: { label: string; value: string }) {
  return <div><p className="text-xs text-muted-foreground">{label}</p><p className="mt-0.5 font-semibold text-foreground">{value}</p></div>;
}

function marketplaceLabel(value: string): string {
  return ({ MERCADO_LIVRE: "Mercado Livre", SHOPEE: "Shopee", AMAZON: "Amazon", MAGALU: "Magalu" } as Record<string, string>)[value] ?? value;
}
