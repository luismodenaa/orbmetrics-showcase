import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { notFound } from "next/navigation";
import { fetchAdsCampaignDetail } from "@/lib/api/ads";
import { resolveAdsDateRange } from "@/lib/ads-date-range";
import { AdsChart } from "../../_components/ads-chart";
import { AdsItemsTable } from "../../_components/ads-items-table";
import { AdsFilterBar } from "../../_components/ads-filter-bar";
import {
  AdsProfitCompositionPanel,
} from "../../_components/ads-profit-composition";
import { aggregateAdsProfitBreakdown } from "@/lib/ads-profit-breakdown";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartFrame } from "@/app/dashboard/_components/chart-frame";
import { MetricStrip, type MetricStripItem } from "@/app/dashboard/_components/metric-strip";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";
import { getServerBillingFeatureAccess } from "@/lib/server-billing-feature-access";
import { PlanAccessRequired } from "../../../_components/plan-access-required";
import {
  adsCampaignStatusLabel,
  adsCampaignStructureLabel,
} from "@/lib/ads-campaign-presentation";

const HEALTH_LABEL = {
  excellent: "Excelente",
  good: "Bom",
  warning: "Atenção",
  critical: "Crítico",
} as const;

const HEALTH_BADGE_CLASS = {
  excellent: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
  good: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
  warning: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
  critical: "bg-destructive/10 text-destructive border-destructive/20",
} as const;

function fmt(n: number | null): string {
  return n === null
    ? "Indisponível"
    : `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtPct(n: number | null): string {
  return n === null ? "Indisponível" : `${n.toFixed(1)}%`;
}

interface PageProps {
  params: Promise<{ campaignId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function readSearchParam(
  params: Record<string, string | string[] | undefined>,
  key: string,
): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

export default async function CampaignDetailPage({ params, searchParams }: PageProps) {
  const featureAccess = await getServerBillingFeatureAccess(
    BILLING_FEATURES.ADS_ADVANCED,
  );
  if (!featureAccess.allowed) {
    return (
      <PlanAccessRequired
        feature={BILLING_FEATURES.ADS_ADVANCED}
        requiredPlan={featureAccess.requiredPlan}
      />
    );
  }

  const { campaignId } = await params;
  const sp = await searchParams;

  const period = readSearchParam(sp, "period") ?? "1d";
  const marketplace = readSearchParam(sp, "marketplace");
  const companyId = readSearchParam(sp, "companyId");
  const marketplaceAccountId = readSearchParam(sp, "marketplaceAccountId");
  const dateFrom = readSearchParam(sp, "dateFrom");
  const dateTo = readSearchParam(sp, "dateTo");
  const resolvedRange = resolveAdsDateRange(period, dateFrom, dateTo);

  const queryParams: Record<string, string> = {};
  if (companyId) queryParams.companyId = companyId;
  if (marketplace) queryParams.marketplace = marketplace;
  if (marketplaceAccountId) queryParams.marketplaceAccountId = marketplaceAccountId;
  if (resolvedRange) {
    queryParams.dateFrom = resolvedRange.dateFrom;
    queryParams.dateTo = resolvedRange.dateTo;
  }

  const backParams = new URLSearchParams();
  if (marketplace) backParams.set("marketplace", marketplace);
  if (marketplaceAccountId) backParams.set("marketplaceAccountId", marketplaceAccountId);
  if (companyId) backParams.set("companyId", companyId);
  if (dateFrom && dateTo) {
    backParams.set("dateFrom", dateFrom);
    backParams.set("dateTo", dateTo);
  } else {
    backParams.set("period", period);
  }

  let data;
  let errorStatus: number | null = null;
  try {
    data = await fetchAdsCampaignDetail(campaignId, queryParams);
  } catch (err) {
    const status = (err as { status?: number }).status ?? null;
    if (status === 404) {
      notFound();
    }
    errorStatus = status;
  }

  if (!data) {
    return (
      <div className="space-y-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Link
            href={`/dashboard/ads/campanhas?${backParams.toString()}`}
            className="flex items-center gap-1 hover:text-foreground transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
            Campanhas
          </Link>
        </div>

        <AdsFilterBar scopeMode="none" />

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {errorStatus === 400
                ? "Selecione uma conta para abrir esta campanha"
                : "Não foi possível carregar a campanha"}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {errorStatus === 400
              ? "Esta campanha existe em mais de uma conta conectada. Volte para a lista e selecione a conta correta antes de abrir o detalhe."
              : "O detalhe da campanha não pôde ser carregado agora. Tente novamente em instantes."}
          </CardContent>
        </Card>
      </div>
    );
  }

  const { campaign, kpis, chartData, items } = data;
  const totalRevenue = kpis.totalAmount;
  const conversionRate = kpis.clicks > 0 ? (kpis.unitsAds / kpis.clicks) * 100 : 0;
  const missingCost = items.some((item) => item.missingCost);
  const profitBreakdown = aggregateAdsProfitBreakdown(
    items.map((item) => ({
      totalRevenue: item.totalAmount,
      productCost: item.productCost,
      adSpend: item.adSpend,
      fees: item.fees,
      shipping: item.shipping,
      accountTax: item.accountTax,
      netProfit: item.netProfit,
    })),
  );
  const netProfit = profitBreakdown.netProfit;
  const netMargin =
    netProfit !== null && totalRevenue > 0 ? (netProfit / totalRevenue) * 100 : null;
  const primaryMetrics: MetricStripItem[] = [
    {
      label: "Investimento",
      value: fmt(kpis.adSpend),
      supporting: `ACOS ${kpis.acos.toFixed(1)}%`,
      state: "attention",
    },
    {
      label: "Receita por Ads",
      value: fmt(kpis.totalAmount),
      supporting: `${kpis.unitsAds.toLocaleString("pt-BR")} vendas atribuídas`,
      state: "positive",
    },
    {
      label: "ROAS",
      value: `${kpis.roas.toFixed(2)}x`,
      supporting:
        campaign.roasTarget === null
          ? "Meta não configurada"
          : `Meta ${campaign.roasTarget.toFixed(2)}x`,
    },
    {
      label: "Lucro após Ads",
      value: fmt(netProfit),
      supporting: missingCost ? "Existem anúncios sem custo" : "Custos completos no recorte",
      state:
        netProfit === null ? "default" : netProfit < 0 ? "danger" : "positive",
    },
    {
      label: "Margem após Ads",
      value: fmtPct(netMargin),
      supporting:
        campaign.acosTarget === null
          ? "Meta ACOS não configurada"
          : `Meta ACOS ${campaign.acosTarget.toFixed(1)}%`,
      state: netMargin !== null && netMargin < 0 ? "danger" : "positive",
    },
  ];
  const acquisitionMetrics: MetricStripItem[] = [
    {
      label: "Impressões",
      value: kpis.prints.toLocaleString("pt-BR"),
      supporting: "Exibições no período",
    },
    {
      label: "Cliques",
      value: kpis.clicks.toLocaleString("pt-BR"),
      supporting: `CTR ${(kpis.ctr * 100).toFixed(2)}%`,
    },
    {
      label: "Conversão",
      value: `${conversionRate.toFixed(2)}%`,
      supporting: `${kpis.unitsAds.toLocaleString("pt-BR")} vendas por Ads`,
    },
    {
      label: "CPC médio",
      value: fmt(kpis.cpc),
      supporting: "Custo por clique",
      state: "attention",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link
          href={`/dashboard/ads/campanhas?${backParams.toString()}`}
          className="flex items-center gap-1 hover:text-foreground transition-colors"
        >
          <ChevronLeft className="h-4 w-4" />
          Campanhas
        </Link>
        <span>/</span>
        <span className="text-foreground font-medium">{campaign.campaignName}</span>
      </div>

      {/* Campaign header */}
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <h1 className="text-xl font-bold text-foreground">{campaign.campaignName}</h1>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <span className="text-sm text-muted-foreground">ID {campaign.campaignId}</span>
            <Badge
              variant="outline"
              className={
                campaign.status === "active"
                  ? "border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs"
                  : "border-muted-foreground/30 text-muted-foreground text-xs"
              }
            >
              {adsCampaignStatusLabel(campaign.status)}
            </Badge>
            {campaign.marketplace === "SHOPEE" && campaign.structureType && (
              <Badge variant="outline" className="border-border text-xs text-foreground">
                {adsCampaignStructureLabel(campaign.structureType)}
                {campaign.linkedItemsQuantity && campaign.linkedItemsQuantity > 0
                  ? ` · ${campaign.linkedItemsQuantity.toLocaleString("pt-BR")} ${campaign.linkedItemsQuantity === 1 ? "produto" : "produtos"}`
                  : ""}
              </Badge>
            )}
            {campaign.health && (
              <Badge variant="outline" className={`text-xs border ${HEALTH_BADGE_CLASS[campaign.health]}`}>
                {HEALTH_LABEL[campaign.health]}
              </Badge>
            )}
            {campaign.acosTarget != null && (
              <span className="text-xs text-muted-foreground">
                Meta ACOS: {campaign.acosTarget.toFixed(1)}%
              </span>
            )}
          </div>
        </div>
      </div>

      <AdsFilterBar scopeMode="none" />

      {!data.hasDataInPeriod ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Nenhum dado desta campanha no período
            </CardTitle>
          </CardHeader>
          <CardContent className="max-w-2xl text-sm leading-6 text-muted-foreground">
            A campanha existe e continua vinculada à conta selecionada, mas não
            possui métricas consolidadas neste intervalo. Escolha outro período
            para continuar a análise.
          </CardContent>
        </Card>
      ) : (
        <>
          <MetricStrip items={primaryMetrics} />

          <AdsProfitCompositionPanel breakdown={profitBreakdown} missingCost={missingCost} />

          <MetricStrip items={acquisitionMetrics} />

          <ChartFrame
            title="Investimento e receita por dia"
            description="Compare a evolução do gasto com a receita atribuída à campanha."
          >
            <AdsChart data={chartData} />
          </ChartFrame>

          <div>
            <h2 className="mb-3 text-base font-semibold text-foreground">
              Anúncios desta campanha
            </h2>
            <AdsItemsTable items={items} />
          </div>
        </>
      )}
    </div>
  );
}
