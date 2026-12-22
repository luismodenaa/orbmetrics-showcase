"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CircleDollarSign, Clock3, RefreshCw } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import { Skeleton } from "@/components/ui/skeleton";
import type { AdsLiveCostResponse } from "@/lib/types/ads";

interface AdsLiveCostDrawerProps {
  initialLiveCost: AdsLiveCostResponse | null;
  companyId?: string;
  marketplace?: string;
  marketplaceAccountId?: string;
}

function formatCurrency(value: number | null, currency: string | null): string {
  if (value === null || !currency) return "Indisponível";
  try {
    return value.toLocaleString("pt-BR", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  } catch {
    return `${currency} ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}`;
  }
}

function formatDateTime(value: string | null): string {
  if (!value) return "Sem captura disponível";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sem captura disponível";
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatHour(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Horário indisponível";
  return date.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatSourceDate(value: string | null): string {
  if (!value) return "Data de origem indisponível";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function formatAxisCurrency(value: number, currency: string): string {
  const prefix = currency === "BRL" ? "R$" : currency;
  if (Math.abs(value) >= 1_000_000) return `${prefix} ${(value / 1_000_000).toFixed(1)} mi`;
  if (Math.abs(value) >= 1_000) return `${prefix} ${(value / 1_000).toFixed(1)} mil`;
  return `${prefix} ${value.toFixed(0)}`;
}

function buildClientQuery(props: AdsLiveCostDrawerProps): string {
  const query = new URLSearchParams();
  if (props.companyId) query.set("companyId", props.companyId);
  if (props.marketplace) query.set("marketplace", props.marketplace);
  if (props.marketplaceAccountId) query.set("marketplaceAccountId", props.marketplaceAccountId);
  const value = query.toString();
  return value ? `?${value}` : "";
}

export function AdsLiveCostDrawer(props: AdsLiveCostDrawerProps) {
  const { initialLiveCost } = props;
  const [open, setOpen] = useState(false);
  const [liveCost, setLiveCost] = useState(initialLiveCost);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const handledRetryRef = useRef(0);
  const liveCostRef = useRef(initialLiveCost);
  const query = buildClientQuery(props);
  const intervalMinutes = liveCost?.updateIntervalMinutes ?? 60;

  useEffect(() => {
    liveCostRef.current = initialLiveCost;
    setLiveCost(initialLiveCost);
    setError(null);
  }, [initialLiveCost, query]);

  const refresh = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(liveCostRef.current === null);
    setError(null);

    try {
      const response = await fetch(`/api/ads/live-cost${query}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`live-cost:${response.status}`);
      const payload = (await response.json()) as AdsLiveCostResponse;
      if (!controller.signal.aborted) {
        liveCostRef.current = payload;
        setLiveCost(payload);
      }
    } catch (requestError: unknown) {
      if (requestError instanceof DOMException && requestError.name === "AbortError") return;
      if (!controller.signal.aborted) setError("Não foi possível atualizar o gasto de Ads de hoje.");
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    let active = true;
    const clearTimer = () => {
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const schedule = () => {
      clearTimer();
      if (!active || document.visibilityState !== "visible") return;
      timer = setTimeout(() => void runAndSchedule(), intervalMinutes * 60_000);
    };
    const runAndSchedule = async () => {
      await refresh();
      schedule();
    };
    const handleVisibility = () => {
      clearTimer();
      if (document.visibilityState === "visible") void runAndSchedule();
      else abortRef.current?.abort();
    };

    document.addEventListener("visibilitychange", handleVisibility);
    if (document.visibilityState === "visible") {
      const retryRequested = retryKey > handledRetryRef.current;
      if (retryRequested) handledRetryRef.current = retryKey;
      if (liveCostRef.current === null || retryRequested) void runAndSchedule();
      else schedule();
    }

    return () => {
      active = false;
      clearTimer();
      abortRef.current?.abort();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [intervalMinutes, open, refresh, retryKey]);

  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger className="flex min-h-11 items-center gap-2 rounded-lg border border-border bg-background px-3 text-left text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <CircleDollarSign className="size-4 text-primary" aria-hidden="true" />
        <span>
          <span className="block leading-4">Gasto Ads hoje</span>
          <span className="block text-xs font-normal text-muted-foreground">Atualizado por hora</span>
        </span>
      </DrawerTrigger>
      <DrawerContent title="Gasto Ads hoje" description="Acumulado intradiário. Atualizado por hora.">
        <LiveCostContent
          liveCost={liveCost}
          loading={loading}
          error={error}
          onRetry={() => setRetryKey((value) => value + 1)}
        />
      </DrawerContent>
    </Drawer>
  );
}

function LiveCostContent({
  liveCost,
  loading,
  error,
  onRetry,
}: {
  liveCost: AdsLiveCostResponse | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  if (loading && liveCost === null) return <LiveCostLoading />;

  if (error && liveCost === null) {
    return (
      <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4">
        <p className="text-sm font-medium text-foreground">Falha ao carregar o gasto</p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">{error}</p>
        <Button type="button" variant="outline" className="mt-4 min-h-11" onClick={onRetry}>
          <RefreshCw className="size-4" aria-hidden="true" />
          Tentar novamente
        </Button>
      </div>
    );
  }

  if (!liveCost) return null;

  const unsupported =
    liveCost.coverage.expectedAccounts > 0 &&
    liveCost.coverage.successfulAccounts === 0 &&
    liveCost.coverage.unsupportedAccounts > 0;

  if (!liveCost.hasData || liveCost.freshness === "unavailable") {
    return (
      <div className="rounded-xl border border-border bg-background p-5">
        <p className="text-sm font-semibold text-foreground">
          {unsupported ? "Gasto intradiário indisponível neste escopo" : "Ainda não há capturas de hoje"}
        </p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {unsupported
            ? "Uma ou mais contas selecionadas ainda não oferecem esta métrica."
            : "A primeira captura aparecerá aqui quando o processamento horário for concluído."}
        </p>
        {error ? <InlineRefreshError message={error} onRetry={onRetry} /> : null}
      </div>
    );
  }

  return (
    <div className="space-y-6" aria-live="polite">
      <LiveCostSummary liveCost={liveCost} />
      <FreshnessNotice liveCost={liveCost} />
      {error ? <InlineRefreshError message={error} onRetry={onRetry} /> : null}
      <LiveCostChart liveCost={liveCost} />
      <LiveCostTable liveCost={liveCost} />
      <p className="text-xs leading-5 text-muted-foreground">{liveCost.disclaimer}</p>
    </div>
  );
}

function LiveCostSummary({ liveCost }: { liveCost: AdsLiveCostResponse }) {
  const hasMixedCurrencies = liveCost.currencyBreakdown.length > 1;
  return (
    <section aria-labelledby="live-cost-summary-title" className="border-b border-border pb-5">
      <h3 id="live-cost-summary-title" className="text-sm font-medium text-muted-foreground">
        {hasMixedCurrencies ? "Gasto por moeda" : "Gasto acumulado"}
      </h3>
      {hasMixedCurrencies ? (
        <dl className="mt-3 grid gap-3 sm:grid-cols-2">
          {liveCost.currencyBreakdown.map((entry) => (
            <div key={entry.currency} className="rounded-xl border border-border bg-background p-4">
              <dt className="text-xs text-muted-foreground">{entry.currency}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums text-foreground">
                {formatCurrency(entry.amount, entry.currency)}
              </dd>
              <p className="mt-1 text-xs text-muted-foreground">
                {entry.accountCount.toLocaleString("pt-BR")} conta(s)
              </p>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-3xl font-semibold tracking-tight tabular-nums text-foreground">
          {formatCurrency(liveCost.amount, liveCost.currency)}
        </p>
      )}
      <div className="mt-3 flex flex-col gap-1 text-xs text-muted-foreground sm:flex-row sm:gap-4">
        <span className="inline-flex items-center gap-1.5">
          <Clock3 className="size-3.5" aria-hidden="true" />
          Capturado em {formatDateTime(liveCost.capturedAt)}
        </span>
        <span>Origem: {formatSourceDate(liveCost.sourceDate)}</span>
      </div>
    </section>
  );
}

function FreshnessNotice({ liveCost }: { liveCost: AdsLiveCostResponse }) {
  const partial =
    liveCost.freshness === "partial" ||
    liveCost.coverage.successfulAccounts <
      liveCost.coverage.expectedAccounts ||
    liveCost.coverage.failedAccounts > 0 ||
    liveCost.coverage.unsupportedAccounts > 0 ||
    liveCost.currencyBreakdown.length > 1;
  const stale = liveCost.freshness === "stale";
  if (!partial && !stale) return null;
  return (
    <div className="space-y-3">
      {partial ? (
        <section
          role="status"
          className="rounded-xl border border-warning/30 bg-warning/5 p-4"
          aria-labelledby="live-cost-coverage-title"
        >
          <h3 id="live-cost-coverage-title" className="text-sm font-semibold text-foreground">
            Cobertura parcial
          </h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            O total considera somente as contas com captura disponível; moedas diferentes permanecem separadas.
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <CoverageFact label="Esperadas" value={liveCost.coverage.expectedAccounts} />
            <CoverageFact label="Com dados" value={liveCost.coverage.successfulAccounts} />
            <CoverageFact label="Com falha" value={liveCost.coverage.failedAccounts} />
            <CoverageFact label="Sem suporte" value={liveCost.coverage.unsupportedAccounts} />
          </dl>
        </section>
      ) : null}
      {stale ? (
        <section
          role="status"
          className="rounded-xl border border-warning/30 bg-warning/5 p-4"
          aria-labelledby="live-cost-freshness-title"
        >
          <h3 id="live-cost-freshness-title" className="text-sm font-semibold text-foreground">
            Atualização atrasada
          </h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">
            O valor abaixo é a última captura válida e pode estar desatualizado.
          </p>
        </section>
      ) : null}
    </div>
  );
}

function CoverageFact({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-semibold tabular-nums text-foreground">{value.toLocaleString("pt-BR")}</dd>
    </div>
  );
}

function LiveCostChart({ liveCost }: { liveCost: AdsLiveCostResponse }) {
  const chartData = useMemo(
    () =>
      liveCost.history
        .filter(
          (point) =>
            point.amount !== null &&
            liveCost.currency !== null &&
            (point.currency === null || point.currency === liveCost.currency),
        )
        .map((point) => ({
          bucketStart: point.bucketStart,
          hour: formatHour(point.bucketStart),
          amount: point.amount,
        })),
    [liveCost],
  );

  if (!liveCost.currency || chartData.length === 0) {
    return (
      <section aria-labelledby="live-cost-chart-title">
        <h3 id="live-cost-chart-title" className="text-sm font-semibold text-foreground">
          Acumulado ao longo do dia
        </h3>
        <p className="mt-3 rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          Série indisponível para este recorte.
        </p>
      </section>
    );
  }

  const currency = liveCost.currency;
  const first = chartData[0];
  const last = chartData[chartData.length - 1];
  const textualSummary =
    chartData.length === 1
      ? `${formatCurrency(last.amount, currency)} acumulados às ${last.hour}.`
      : `O acumulado passou de ${formatCurrency(first.amount, currency)} às ${first.hour} para ${formatCurrency(last.amount, currency)} às ${last.hour}.`;

  return (
    <section aria-labelledby="live-cost-chart-title">
      <h3 id="live-cost-chart-title" className="text-sm font-semibold text-foreground">
        Acumulado ao longo do dia
      </h3>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">{textualSummary}</p>
      <div
        className="mt-4 h-64 min-w-0"
        role="img"
        aria-label={`Linha cumulativa do gasto de Ads hoje. ${textualSummary}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="hour"
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={70}
              tickFormatter={(value: number) => formatAxisCurrency(value, currency)}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            />
            <Tooltip
              formatter={(value) => [formatCurrency(Number(value), currency), "Gasto acumulado"]}
              labelFormatter={(label) => `Horário ${String(label)}`}
              contentStyle={{
                background: "var(--card)",
                border: "1px solid var(--border)",
                borderRadius: 8,
                fontSize: 12,
              }}
            />
            <Line
              type="monotone"
              dataKey="amount"
              stroke="var(--chart-attention)"
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 4 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function LiveCostTable({ liveCost }: { liveCost: AdsLiveCostResponse }) {
  const rows = liveCost.history.filter((point) => point.amount !== null && point.currency !== null);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="live-cost-table-title">
      <h3 id="live-cost-table-title" className="text-sm font-semibold text-foreground">Capturas do dia</h3>
      <div className="mt-3 overflow-hidden rounded-xl border border-border">
        <table className="w-full text-sm">
          <caption className="sr-only">Valores acumulados de gasto de Ads por horário</caption>
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3 text-left font-medium">Horário</th>
              <th scope="col" className="px-4 py-3 text-left font-medium">Moeda</th>
              <th scope="col" className="px-4 py-3 text-right font-medium">Acumulado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((point) => (
              <tr key={`${point.bucketStart}:${point.currency}`}>
                <td className="px-4 py-3 text-foreground">{formatHour(point.bucketStart)}</td>
                <td className="px-4 py-3 text-muted-foreground">{point.currency}</td>
                <td className="px-4 py-3 text-right font-medium tabular-nums text-foreground">
                  {formatCurrency(point.amount, point.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function InlineRefreshError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-foreground">{message} O último valor válido foi preservado.</p>
      <Button type="button" variant="outline" className="min-h-11 shrink-0" onClick={onRetry}>
        <RefreshCw className="size-4" aria-hidden="true" />
        Tentar novamente
      </Button>
    </div>
  );
}

function LiveCostLoading() {
  return (
    <div aria-busy="true" aria-label="Carregando gasto de Ads de hoje" className="space-y-6">
      <div className="space-y-3 border-b border-border pb-5">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      <Skeleton className="h-64 w-full rounded-xl" />
      <Skeleton className="h-40 w-full rounded-xl" />
    </div>
  );
}
