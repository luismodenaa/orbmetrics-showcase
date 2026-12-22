import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AnchorHTMLAttributes, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/dashboard/ads",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>{children}</a>
  ),
}));

vi.mock("@/app/dashboard/_components/product-thumbnail", () => ({
  ProductThumbnail: ({ alt }: { alt: string }) => <span>{alt}</span>,
}));

vi.mock("@/app/dashboard/ads/_components/ads-chart", () => ({
  AdsChart: () => <div>Gráfico Ads</div>,
}));

vi.mock("@/app/dashboard/ads/_components/ads-campaign-list-filters", () => ({
  AdsCampaignListFilters: () => <div>Filtros</div>,
}));

vi.mock("@/app/dashboard/_components/dashboard-pagination", () => ({
  DashboardPagination: () => null,
}));

vi.mock("@/app/dashboard/ads/_hooks/use-ads-filters", () => ({
  useAdsFilters: () => ({
    status: "",
    bucket: "",
    sort: "",
    isPending: false,
    setStrategicFilter: vi.fn(),
  }),
}));

vi.mock("@/app/dashboard/ads/_components/ads-profit-composition", () => ({
  AdsProfitCompositionPanel: ({ breakdown }: { breakdown: { netProfit: number | null } }) => (
    <div>Composição {String(breakdown.netProfit)}</div>
  ),
  AdsProfitCompositionPopover: ({ children }: { children?: ReactNode }) => <>{children}</>,
  MissingCostWarningIcon: () => <span>Custo ausente</span>,
  MISSING_COST_CAMPAIGN_WARNING: "Custo incompleto",
  MISSING_COST_ITEM_WARNING: "Custo incompleto",
}));

import { AdsCampaignListSection } from "@/app/dashboard/ads/_components/ads-campaign-list-section";
import {
  adsCampaignListMetadata,
  adsCampaignStatusLabel,
  adsCampaignStructureLabel,
} from "@/lib/ads-campaign-presentation";
import { AdsItemsTab } from "@/app/dashboard/ads/_components/ads-items-tab";
import { AdsItemsTable } from "@/app/dashboard/ads/_components/ads-items-table";
import { CampaignPanel } from "@/app/dashboard/ads/_components/campaign-panel";
import type {
  AdsCampaignDetailResponse,
  AdsCampaignRow,
  AdsItemRow,
  AdsItemsResponse,
} from "@/lib/types/ads";

function campaign(overrides: Partial<AdsCampaignRow> = {}): AdsCampaignRow {
  return {
    campaignId: "campaign-1",
    marketplaceAccountId: "account-1",
    marketplace: "SHOPEE",
    campaignType: "ITEM_GMV_MAX",
    structureType: "INDIVIDUAL",
    linkedItemsQuantity: 1,
    metricAvailability: {},
    attributionModels: ["DIRECT_BROAD_INCLUSIVE"],
    campaignName: "Campanha Shopee",
    status: "active",
    health: "good",
    adSpend: 20,
    totalAmount: 100,
    roas: 5,
    acos: 20,
    acosTarget: 25,
    clicks: 10,
    unitsQuantity: 2,
    strategy: "PROFITABILITY",
    budget: 50,
    roasTarget: 4,
    organicUnitsAmount: null,
    netProfit: 30,
    netMargin: 30,
    missingCost: false,
    advertisingItemsQuantity: 1,
    cvr: 20,
    sov: null,
    effectiveTargets: {
      acosTarget: 25,
      roasTarget: 4,
      acosSource: "marketplace",
      roasSource: "marketplace",
    },
    goalStatus: "inside",
    decisionBucket: "monitor",
    priorityScore: 1,
    goalDeviationPercent: 0,
    saleDays: 2,
    spendWithoutRevenue: 0,
    dataQuality: "enough_data",
    recommendation: "Monitorar",
    ...overrides,
  };
}

function item(overrides: Partial<AdsItemRow> = {}): AdsItemRow {
  return {
    itemId: "item-1",
    marketplaceAccountId: "account-1",
    marketplace: "SHOPEE",
    campaignType: "ITEM_GMV_MAX",
    metricAvailability: {},
    attributionModels: ["DIRECT_BROAD_INCLUSIVE"],
    title: "Produto Shopee",
    thumbnail: null,
    campaignId: "campaign-1",
    status: "active",
    health: "good",
    cost: 10,
    adSpend: 20,
    totalAmount: 100,
    roas: 5,
    acos: 20,
    clicks: 10,
    unitsQuantity: 2,
    organicUnitsQuantity: null,
    productCost: 20,
    fees: 10,
    shipping: 5,
    accountTax: 5,
    netProfit: 40,
    netMargin: 40,
    missingCost: false,
    organicUnitsAmount: null,
    campaignName: "Campanha Shopee",
    acosTarget: 25,
    roasTarget: 4,
    effectiveTargets: {
      acosTarget: 25,
      roasTarget: 4,
      acosSource: "marketplace",
      roasSource: "marketplace",
    },
    goalStatus: "inside",
    decisionBucket: "monitor",
    priorityScore: 1,
    goalDeviationPercent: 0,
    saleDays: 2,
    spendWithoutRevenue: 0,
    dataQuality: "enough_data",
    recommendation: "Monitorar",
    ...overrides,
  };
}

function detail(detailItem: AdsItemRow, totalAmount = 100): AdsCampaignDetailResponse {
  return {
    hasDataInPeriod: true,
    marketplace: "SHOPEE",
    marketplaceAccountId: "account-1",
    metricAvailability: {},
    attributionModels: ["DIRECT_BROAD_INCLUSIVE"],
    campaign: {
      campaignId: detailItem.campaignId,
      marketplaceAccountId: detailItem.marketplaceAccountId,
      marketplace: "SHOPEE",
      campaignType: "ITEM_GMV_MAX",
      structureType: "INDIVIDUAL",
      linkedItemsQuantity: 1,
      metricAvailability: {},
      attributionModels: ["DIRECT_BROAD_INCLUSIVE"],
      campaignName: detailItem.campaignName,
      status: "active",
      health: "good",
      acosTarget: 25,
      strategy: "PROFITABILITY",
      roasTarget: 4,
    },
    kpis: {
      adSpend: 20,
      totalAmount,
      roas: totalAmount > 0 ? 5 : 0,
      acos: 20,
      clicks: 10,
      prints: 100,
      ctr: 0.1,
      cpc: 2,
      organicUnitsAmount: null,
      unitsAds: 2,
      unitsOrganic: null,
      sov: null,
    },
    chartData: [],
    items: [detailItem],
  };
}

function itemsResponse(netProfit: number | null, netMargin: number | null): AdsItemsResponse {
  return {
    items: [item({ netProfit, netMargin })],
    total: 1,
    summary: {
      activeItems: 1,
      totalAdSpend: 20,
      totalAmount: 100,
      totalOrganicAmount: null,
      avgRoas: 5,
      avgAcos: 20,
      netProfit,
      netMargin,
      radar: {
        acosTarget: 25,
        roasTarget: 4,
        avgAcos: 20,
        avgRoas: 5,
        insideCount: 1,
        nearLimitCount: 0,
        outsideCount: 0,
        noGoalCount: 0,
        pausedCount: 0,
        criticalCount: 0,
        attentionCount: 0,
        insideGoalCount: 1,
        scaleOpportunityCount: 0,
        highPerformanceCount: 0,
      },
    },
  };
}

describe("componentes multicanal de Publicidade", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("lista lucro e margem disponível, ausente e negativo sem fabricar zero", () => {
    render(
      <AdsCampaignListSection
        campaigns={[
          campaign({ campaignId: "null", netProfit: null, netMargin: null }),
          campaign({ campaignId: "margin-null", netProfit: 10, netMargin: null }),
          campaign({ campaignId: "negative", netProfit: -10, netMargin: -10 }),
        ]}
      />,
    );
    expect(screen.getAllByText("Indisponível").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Margem Indisponível/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/-10\.0%/).length).toBeGreaterThan(0);
  });

  it("exibe estrutura e status da Shopee sem alterar o resumo do Mercado Livre", () => {
    render(
      <AdsCampaignListSection
        campaigns={[
          campaign({
            campaignId: "individual",
            campaignName: "Individual ativa",
            structureType: "INDIVIDUAL",
            linkedItemsQuantity: 1,
            status: "active",
          }),
          campaign({
            campaignId: "group",
            campaignName: "Grupo encerrado",
            structureType: "GROUP",
            linkedItemsQuantity: 3,
            status: "archived",
          }),
          campaign({
            campaignId: "unknown",
            campaignName: "Estrutura pendente",
            structureType: "UNKNOWN",
            linkedItemsQuantity: 0,
            status: "paused",
          }),
          campaign({
            campaignId: "ml",
            campaignName: "Campanha ML",
            marketplace: "MERCADO_LIVRE",
            structureType: null,
            linkedItemsQuantity: null,
            advertisingItemsQuantity: 7,
          }),
        ]}
      />,
    );

    expect(screen.getAllByText("1 produto · Individual · Ativa").length).toBeGreaterThan(0);
    expect(screen.getAllByText("3 produtos · Em grupo · Encerrada").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Estrutura não identificada · Pausada").length).toBeGreaterThan(0);
    expect(screen.getAllByText("7 anúncio(s) · Ativa").length).toBeGreaterThan(0);
  });

  it("mantém fallbacks seguros para metadados incompletos da Shopee", () => {
    expect(adsCampaignStatusLabel("unexpected")).toBe("Pausada");
    expect(adsCampaignStructureLabel(null)).toBeNull();
    expect(
      adsCampaignListMetadata(
        campaign({ structureType: null, linkedItemsQuantity: null, status: "paused" }),
      ),
    ).toBe("Estrutura não identificada · Pausada");
    expect(
      adsCampaignListMetadata(
        campaign({ structureType: null, linkedItemsQuantity: 2, status: "paused" }),
      ),
    ).toBe("2 produtos · Estrutura não identificada · Pausada");
  });

  it("tabela de anúncios preserva resultado null, negativo e positivo", () => {
    render(
      <AdsItemsTable
        items={[
          item({ itemId: "null", title: "Nulo", netProfit: null, netMargin: null }),
          item({ itemId: "negative", title: "Negativo", netProfit: -5, netMargin: -5 }),
          item({ itemId: "positive", title: "Positivo", netProfit: 5, netMargin: 5 }),
        ]}
      />,
    );
    expect(screen.getAllByText("Indisponível").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/-R\$|R\$\s*-5,00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/R\$\s*5,00/).length).toBeGreaterThan(0);
  });

  it("resumo de anúncios diferencia financeiro ausente, prejuízo e lucro", () => {
    const first = render(<AdsItemsTab data={itemsResponse(null, null)} />);
    expect(screen.getAllByText("Indisponível").length).toBeGreaterThan(0);
    first.unmount();
    const second = render(<AdsItemsTab data={itemsResponse(-10, -10)} />);
    expect(screen.getAllByText(/-R\$|R\$\s*-10,00/).length).toBeGreaterThan(0);
    second.unmount();
    render(<AdsItemsTab data={itemsResponse(10, 10)} />);
    expect(screen.getAllByText(/R\$\s*10,00/).length).toBeGreaterThan(0);
  });

  it("painel de campanha cobre detalhes financeiros ausentes, positivos e negativos", async () => {
    const cases = [
      {
        name: "Campanha nula",
        value: detail(item({ netProfit: null, netMargin: null, fees: null })),
      },
      {
        name: "Campanha positiva",
        value: detail(item({ netProfit: 10, netMargin: 10 })),
      },
      {
        name: "Campanha negativa",
        value: detail(item({ netProfit: -10, netMargin: null }), 0),
      },
    ];

    for (const entry of cases) {
      cleanup();
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: vi.fn().mockResolvedValue(entry.value),
      });
      vi.stubGlobal("fetch", fetchMock);
      render(
        <CampaignPanel
          campaign={campaign({ campaignId: entry.name, campaignName: entry.name })}
        />,
      );
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: new RegExp(entry.name, "i") }));
        await Promise.resolve();
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.getByText(/Composição/)).not.toBeNull());
    }
  });
});
