import { cookies } from "next/headers";
import { Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DashboardHeader } from "../_components/dashboard-header";
import { MarketplaceBreakdown } from "../_components/marketplace-breakdown";
import { MetricStrip } from "../_components/metric-strip";
import { RevenueProfitChart } from "../_components/revenue-profit-chart";
import { SalesHeatmapChart } from "../_components/sales-heatmap-chart";
import { SalesByStateMap } from "../_components/sales-by-state-map";
import { TopItemsTable } from "../_components/top-items-table";
import {
  fetchDashboardOverview,
  fetchDashboardSalesHeatmap,
  fetchDashboardSalesByState,
  resolveDashboardPeriod,
} from "../_lib/dashboard-server-data";

function count(value: number | null | undefined): string {
  return typeof value === "number" ? value.toLocaleString("pt-BR") : "—";
}

function percent(value: number | null | undefined): string {
  return typeof value === "number"
    ? `${value.toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })}%`
    : "—";
}

function readErrorStatus(error: unknown): number | null {
  return typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
    ? (error as { status: number }).status
    : null;
}

export default async function DesempenhoPage({
  searchParams,
}: {
  searchParams: Promise<{
    period?: string;
    dateFrom?: string;
    dateTo?: string;
    marketplace?: string;
    companyId?: string;
    marketplaceAccountId?: string;
  }>;
}) {
  const cookieStore = await cookies();
  const token = cookieStore.get("orbmetrics_token")?.value ?? "";
  const params = await searchParams;
  const filters = {
    period: resolveDashboardPeriod(params.period),
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    marketplace: params.marketplace,
    companyId: params.companyId,
    marketplaceAccountId: params.marketplaceAccountId,
  };

  const [overviewResult, heatmapResult, salesByStateResult] =
    await Promise.allSettled([
      fetchDashboardOverview(token, filters),
      fetchDashboardSalesHeatmap(token, filters),
      fetchDashboardSalesByState(token, filters),
    ]);

  return (
    <div>
      <Suspense fallback={null}>
        <DashboardHeader
          title="Desempenho"
          description="Tendências de vendas, produtos, canais, horários e estados no escopo selecionado."
        />
      </Suspense>

      {overviewResult.status === "rejected" ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {readErrorStatus(overviewResult.reason) === 400
                ? "Os filtros informados não são mais válidos"
                : "Não foi possível carregar o desempenho"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Revise o escopo selecionado ou tente novamente em instantes.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          <MetricStrip
            items={[
              {
                label: "Pedidos",
                value: count(overviewResult.value.summary.totalOrders),
                delta: overviewResult.value.summary.totalOrdersDelta,
              },
              {
                label: "Unidades vendidas",
                value: count(overviewResult.value.summary.totalUnits),
                delta: overviewResult.value.summary.totalUnitsDelta,
              },
              {
                label: "Cancelados",
                value: count(overviewResult.value.summary.cancelledOrders),
                state:
                  overviewResult.value.summary.cancelledOrders > 0
                    ? "attention"
                    : "default",
              },
              {
                label: "Reembolsados",
                value: count(overviewResult.value.summary.refundedOrders),
                state:
                  overviewResult.value.summary.refundedOrders > 0
                    ? "attention"
                    : "default",
              },
              {
                label: "Conversão global",
                value: percent(overviewResult.value.summary.conversionRate),
                delta: overviewResult.value.summary.conversionRateDelta,
                supporting: `${count(overviewResult.value.summary.totalVisits)} visitas`,
              },
            ]}
          />

          <Card>
            <CardHeader className="border-b border-border">
              <CardTitle>Vendas no período</CardTitle>
              <p className="text-sm text-muted-foreground">
                Faturamento e lucro após Ads, consolidados por dia.
              </p>
            </CardHeader>
            <CardContent>
              <RevenueProfitChart data={overviewResult.value.chartData} />
            </CardContent>
          </Card>

          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(22rem,0.85fr)]">
            <TopItemsTable
              items={overviewResult.value.topItems}
              variant="compact"
            />
            <MarketplaceBreakdown data={overviewResult.value.byMarketplace} />
          </div>

          {heatmapResult.status === "fulfilled" ? (
            <SalesHeatmapChart data={heatmapResult.value} />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Concentração de vendas indisponível</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                As demais análises permanecem disponíveis. Tente carregar este
                gráfico novamente em instantes.
              </CardContent>
            </Card>
          )}

          {salesByStateResult.status === "fulfilled" ? (
            <SalesByStateMap data={salesByStateResult.value} />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Vendas por estado indisponíveis</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                As demais análises permanecem disponíveis. Tente carregar o
                mapa novamente em instantes.
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
