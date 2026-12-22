import {
  HERO_OVERVIEW,
  HERO_PROFIT_CHART,
  formatHeroBRL,
} from "../../../_lib/hero-demo-data";
import { HeroMockKpi } from "./hero-mock-kpi";
import { HeroMockProfitChart } from "./hero-mock-profit-chart";

export function HeroMockOverviewScene() {
  return (
    <div className="flex h-full flex-col gap-2.5">
      <div className="grid shrink-0 grid-cols-2 gap-2">
        <HeroMockKpi
          label="Faturamento Bruto"
          value={formatHeroBRL(HERO_OVERVIEW.revenue)}
          tone="blue"
          compact
        />
        <HeroMockKpi
          label="Pedidos"
          value={HERO_OVERVIEW.orders.toLocaleString("pt-BR")}
          tone="cyan"
          compact
        />
        <HeroMockKpi
          label="Margem de Contribuição"
          value={`${HERO_OVERVIEW.contributionMarginPct.toFixed(1)}%`}
          subValue={formatHeroBRL(HERO_OVERVIEW.contributionProfit)}
          tone="emerald"
          compact
        />
        <HeroMockKpi
          label="Margem após Ads"
          value={formatHeroBRL(HERO_OVERVIEW.profitAfterAds)}
          tone="emerald"
          compact
        />
      </div>
      <HeroMockProfitChart data={HERO_PROFIT_CHART} className="min-h-0 flex-1" />
    </div>
  );
}
