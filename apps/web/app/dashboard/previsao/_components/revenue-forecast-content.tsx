import { ChartFrame } from "../../_components/chart-frame";
import { MarketplaceLogo } from "../../_components/marketplace-logo";
import type { RevenueForecastResult } from "@/lib/types/dashboard";
import { RevenueForecastChart } from "./revenue-forecast-chart";

const formatBRL = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const formatDay = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

export function RevenueForecastContent({ forecast }: { forecast: RevenueForecastResult }) {
  const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${forecast.monthStart}T00:00:00.000Z`));
  const isLastDay = forecast.remainingDays === 0;

  if (forecast.status !== "ready") {
    const noAccounts = forecast.status === "no_accounts";
    return (
      <section className="rounded-xl border border-border bg-card p-6" role="status">
        <h2 className="text-base font-semibold text-foreground">
          {noAccounts ? "Nenhuma conta no escopo" : "Ainda não há base para estimar"}
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
          {noAccounts
            ? "Selecione uma conta conectada para consultar a previsão."
            : `Não houve vendas registradas de ${formatDay(forecast.sampleFrom)} a ${formatDay(forecast.sampleTo)}, os sete dias completos usados para calcular a média.`}
        </p>
        {!noAccounts && forecast.realized > 0 ? (
          <p className="mt-4 text-sm text-foreground">
            Já vendido neste mês: <strong className="tabular-nums">{formatBRL(forecast.realized)}</strong>.
          </p>
        ) : null}
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section aria-labelledby="forecast-title" className="rounded-xl border border-border bg-card px-5 py-6 sm:px-7 sm:py-8">
        <h2 id="forecast-title" className="text-base font-semibold text-foreground">
          {isLastDay ? `Vendido até agora em ${monthLabel}` : `Previsão de fechamento para ${monthLabel}`}
        </h2>
        <p className="mt-3 text-4xl font-semibold tracking-tight text-primary tabular-nums sm:text-5xl">
          {formatBRL(forecast.projectedTotal)}
        </p>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {isLastDay
            ? "O mês termina hoje. Vendas ainda não sincronizadas podem alterar este valor."
            : "Se as vendas seguirem o ritmo dos últimos sete dias completos."}
        </p>

        {!isLastDay ? <div className="mt-7 grid gap-5 border-t border-border pt-6 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-start sm:gap-6">
          <div>
            <p className="text-sm font-medium text-muted-foreground">Já vendido neste mês</p>
            <p className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
              {formatBRL(forecast.realized)}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              De {formatDay(forecast.monthStart)} a {formatDay(forecast.asOfDate)}, conforme sincronização.
            </p>
          </div>
          <span className="text-xl text-muted-foreground sm:pt-5">+</span>
          <div>
            <p className="text-sm font-medium text-muted-foreground">
              Estimado para os próximos {forecast.remainingDays} {forecast.remainingDays === 1 ? "dia" : "dias"}
            </p>
            <p className="mt-1 text-2xl font-semibold text-foreground tabular-nums">
              {formatBRL(forecast.projectedRemaining)}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              Até {formatDay(forecast.monthEnd)}, se o ritmo continuar.
            </p>
          </div>
        </div> : null}

        {!isLastDay ? <div className="mt-6 border-t border-border pt-5 text-sm leading-6 text-muted-foreground">
          <p className="font-medium text-foreground">Como calculamos</p>
          <p className="mt-1">
            A média foi de {formatBRL(forecast.dailyAverage)} por dia entre {formatDay(forecast.sampleFrom)} e {formatDay(forecast.sampleTo)}.
            Multiplicamos essa média pelos {forecast.remainingDays} dias que faltam e somamos ao valor já vendido.
          </p>
        </div> : null}
      </section>

      <ChartFrame
        title={isLastDay ? `Vendas registradas em ${monthLabel}` : `Caminho até o fim de ${monthLabel}`}
        description={isLastDay
          ? "Faturamento acumulado até hoje, conforme sincronização."
          : "Compare as vendas registradas com o fechamento estimado para o mês."}
      >
        <RevenueForecastChart data={forecast.chart} showProjection={!isLastDay} />
      </ChartFrame>

      {forecast.channels.length > 1 ? (
        <section aria-labelledby="forecast-channels-title">
          <h2 id="forecast-channels-title" className="text-base font-semibold text-foreground">
            {isLastDay ? "Vendido por canal" : "Previsão por canal"}
          </h2>
          {!isLastDay ? <p className="mt-1 text-sm text-muted-foreground">
            Cada conta usa suas próprias vendas dos últimos sete dias completos.
          </p> : null}
          <div className="mt-4 divide-y divide-border border-y border-border">
            {forecast.channels.map((channel) => (
              <div key={channel.marketplaceAccountId} className={`grid gap-3 py-4 sm:items-center sm:gap-8 ${isLastDay ? "sm:grid-cols-[minmax(0,1fr)_auto]" : "sm:grid-cols-[minmax(0,1fr)_auto_auto]"}`}>
                <p className="flex min-w-0 items-center gap-2 font-medium text-foreground">
                  <MarketplaceLogo marketplace={channel.marketplace} size={18} />
                  <span className="truncate">{channel.label}</span>
                </p>
                <p className="text-sm text-muted-foreground sm:text-right">
                  Vendido: <span className="tabular-nums">{formatBRL(channel.realized)}</span>
                </p>
                {!isLastDay ? <p className="text-sm font-semibold text-foreground tabular-nums sm:text-right">
                  <span className="font-normal text-muted-foreground">Fechamento estimado: </span>
                  {formatBRL(channel.projectedTotal)}
                </p> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
