import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cookies } from "next/headers";

vi.mock("next/headers", () => ({
  cookies: vi.fn(),
}));

import {
  normalizeAdsLiveCostResponse,
  normalizeCampaignsResponse,
  normalizeItemsResponse,
  normalizeOverviewResult,
  isAdsMetricAvailable,
  fetchAdsCampaigns,
  fetchAdsCampaignDetail,
  fetchAdsItems,
  fetchAdsLiveCost,
  fetchAdsOverview,
} from "@/lib/api/ads";
import { aggregateAdsProfitBreakdown } from "@/lib/ads-profit-breakdown";
import { getAdsCampaignIdentity, isAdsEmpty } from "@/lib/types/ads";

describe("normalização multicanal de Ads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(cookies).mockResolvedValue({
      get: vi.fn(() => ({ value: "session-token" })),
    } as never);
  });

  it("preserva métricas provider-dependent como indisponíveis na Shopee", () => {
    const result = normalizeOverviewResult({
      accessLevel: "FULL",
      marketplace: "SHOPEE",
      marketplaceAccountId: "shopee-account",
      meta: {
        metricAvailability: {
          organicRevenue: "unavailable",
          organicUnits: "unavailable",
          sov: "unavailable",
          impressions: "available",
          totalAttributedRevenue: "available",
        },
        attributionModels: ["DIRECT_BROAD_INCLUSIVE"],
      },
      kpis: {
        adSpend: 25,
        totalAmount: 150,
        grossRevenue: 300,
        roas: 6,
        acos: 16.67,
        clicks: 20,
        prints: 200,
        ctr: 0.1,
        cpc: 1.25,
        organicUnitsAmount: 0,
        unitsAds: 4,
        unitsOrganic: 0,
        unitsTotal: 4,
        conversionRate: 20,
        sov: 0,
      },
      tacosGoal: {},
      chartData: [{ date: "2026-08-24", adSpend: 25, totalAmount: 150, organicUnitsAmount: 0 }],
      salesBreakdown: { adsAmount: 150, organicWithAds: 0, organicWithoutAds: 0 },
    });

    expect(isAdsEmpty(result)).toBe(false);
    if (isAdsEmpty(result) || result.accessLevel !== "FULL") throw new Error("overview inválido");
    expect(result.kpis.organicUnitsAmount).toBeNull();
    expect(result.kpis.unitsOrganic).toBeNull();
    expect(result.kpis.sov).toBeNull();
    expect(result.chartData[0]?.organicUnitsAmount).toBeNull();
    expect(result.salesBreakdown.organicWithAds).toBeNull();
    expect(result.metricAvailability.organicRevenue).toBe("unavailable");
    expect(result.attributionModels).toEqual(["DIRECT_BROAD_INCLUSIVE"]);
  });

  it("mantém o fallback de availability somente para o contrato legado do ML", () => {
    const campaigns = normalizeCampaignsResponse({
      campaigns: [
        {
          campaignId: "same-id",
          marketplaceAccountId: "ml-account",
          campaignName: "Legada",
          organicUnitsAmount: 42,
          sov: 18,
        },
        {
          campaignId: "same-id",
          marketplaceAccountId: "shopee-account",
          marketplace: "SHOPEE",
          campaignType: "ITEM_GMV_MAX",
          structureType: "GROUP",
          linkedItemsQuantity: 4,
          organicUnitsAmount: 0,
          sov: 0,
        },
      ],
    });

    expect(campaigns.campaigns[0]?.organicUnitsAmount).toBe(42);
    expect(campaigns.campaigns[0]?.sov).toBe(18);
    expect(campaigns.campaigns[1]?.organicUnitsAmount).toBeNull();
    expect(campaigns.campaigns[1]?.sov).toBeNull();
    expect(campaigns.campaigns[1]?.campaignType).toBe("ITEM_GMV_MAX");
    expect(campaigns.campaigns[1]?.structureType).toBe("GROUP");
    expect(campaigns.campaigns[1]?.linkedItemsQuantity).toBe(4);
    expect(getAdsCampaignIdentity("ml-account", "same-id")).not.toBe(
      getAdsCampaignIdentity("shopee-account", "same-id"),
    );
  });

  it("preserva os estados parcial e derivado como métricas utilizáveis", () => {
    expect(isAdsMetricAvailable({ cvr: "partial" }, "cvr", "SHOPEE")).toBe(true);
    expect(isAdsMetricAvailable({ cpc: "derived" }, "cpc", "SHOPEE")).toBe(true);
    expect(isAdsMetricAvailable({}, "sov", "SHOPEE")).toBe(false);
    expect(isAdsMetricAvailable({}, "sov", "MERCADO_LIVRE")).toBe(true);
    expect(isAdsMetricAvailable({}, "sov", null)).toBe(true);
  });

  it("normaliza o overview básico com metadata da resposta", () => {
    const result = normalizeOverviewResult({
      accessLevel: "BASIC",
      meta: {
        metricAvailability: { adSpend: "available", cpc: "inválido" },
        attributionModels: ["DIRECT_INDIRECT_ADDITIVE", "IGNORED"],
      },
      kpis: { adSpend: 12, totalAmount: 24 },
      chartData: [{ date: "2026-08-24", adSpend: 12, totalAmount: 24 }],
    });

    expect(result.accessLevel).toBe("BASIC");
    if (result.accessLevel !== "BASIC" || "noAds" in result) throw new Error("overview inválido");
    expect(result.metricAvailability).toEqual({ adSpend: "available" });
    expect(result.attributionModels).toEqual(["DIRECT_INDIRECT_ADDITIVE"]);
    expect(result.chartData).toHaveLength(1);
  });

  it("preserva o estado sem Ads e cobre fallbacks canônicos do overview completo", () => {
    expect(normalizeOverviewResult({ noAds: true, accessLevel: "BASIC" })).toEqual({
      noAds: true,
      accessLevel: "BASIC",
    });

    const result = normalizeOverviewResult({
      marketplace: "MERCADO_LIVRE",
      kpis: {
        adSpend: 20,
        totalAmount: 100,
        clicks: 10,
        unitsAds: 2,
        unitsOrganic: 3,
        organicUnitsAmount: 40,
      },
      tacosGoal: { status: "near_limit" },
      salesBreakdown: { adsAmount: 100, organicWithoutAds: 60 },
      alerts: [
        { type: "critical", message: "Crítico", count: 1 },
        { type: "warning", message: "Atenção", count: 2 },
        { type: "ignored" },
      ],
    });

    if (isAdsEmpty(result) || result.accessLevel !== "FULL") throw new Error("overview inválido");
    expect(result.kpis).toMatchObject({
      grossRevenue: 200,
      unitsTotal: 5,
      conversionRate: 20,
      cacAds: 10,
      cacTotal: 4,
    });
    expect(result.alerts).toHaveLength(2);
    expect(result.tacosGoal.status).toBe("near_limit");
  });

  it("normaliza enums, herança e fallbacks de campanhas sem criar identidade global", () => {
    const campaignTypes = [
      "PRODUCT_MANUAL",
      "PRODUCT_AUTO",
      "ITEM_GMV_MAX",
      "SHOP_GMV_MAX",
      "INVALID",
    ];
    const health = ["excellent", "good", "warning", "critical", "invalid"];
    const goals = ["inside", "near_limit", "outside", "no_goal", "invalid"];
    const buckets = [
      "ready_to_scale",
      "outside_goal",
      "subinvested",
      "monitor",
      "paused",
      "no_goal",
      "invalid",
    ];
    const qualities = ["enough_data", "low_volume", "no_sales", "no_goal", "invalid"];
    const campaigns = Array.from({ length: 7 }, (_, index) => ({
      campaignId: `campaign-${index}`,
      marketplaceAccountId: `account-${index}`,
      marketplace: "MERCADO_LIVRE",
      campaignType: campaignTypes[index % campaignTypes.length],
      structureType: ["INDIVIDUAL", "GROUP", "UNKNOWN", "INVALID"][index % 4],
      linkedItemsQuantity: index,
      health: health[index % health.length],
      goalStatus: goals[index % goals.length],
      decisionBucket: buckets[index],
      dataQuality: qualities[index % qualities.length],
      strategy: index === 0 ? "manual" : "",
      effectiveTargets: {
        acosTarget: index,
        roasTarget: index + 1,
        acosSource: ["campaign", "account", "marketplace", "none", "invalid"][index % 5],
        roasSource: ["campaign", "account", "marketplace", "none", "invalid"][index % 5],
      },
    }));
    const result = normalizeCampaignsResponse({
      meta: {
        metricAvailability: { organicRevenue: "available", sov: "available" },
        attributionModels: ["DIRECT_INDIRECT_ADDITIVE"],
      },
      campaigns,
      summary: {
        radar: {},
        readyToScale: {},
        outsideGoal: {},
        potentialSavings: {},
        subinvested: {},
        orbScore: { level: "Elite" },
        diagnostics: [
          { type: "success", count: 1 },
          { type: "growth" },
          { type: "warning" },
          { type: "savings" },
          { type: "invalid" },
        ],
      },
    });

    expect(result.campaigns.map((row) => row.campaignType)).toContain("UNKNOWN");
    expect(result.campaigns.map((row) => row.structureType)).toContain(null);
    expect(result.campaigns.at(-1)?.decisionBucket).toBe("monitor");
    expect(result.campaigns[4]?.health).toBeNull();
    expect(result.campaigns[4]?.goalStatus).toBe("no_goal");
    expect(result.campaigns[4]?.dataQuality).toBe("no_goal");
    expect(result.summary.orbScore.level).toBe("Elite");
    expect(result.summary.diagnostics.at(-1)?.type).toBe("info");
  });

  it("não soma receita orgânica quando algum item não oferece a métrica", () => {
    const result = normalizeItemsResponse({
      meta: {
        metricAvailability: {
          organicRevenue: "unavailable",
          organicUnits: "unavailable",
          financials: "unavailable",
        },
        attributionModels: ["DIRECT_BROAD_INCLUSIVE"],
      },
      items: [
        {
          itemId: "SHP-1",
          campaignId: "campaign-1",
          marketplaceAccountId: "shopee-account",
          marketplace: "SHOPEE",
          campaignType: "PRODUCT_AUTO",
          organicUnitsAmount: 0,
          organicUnitsQuantity: 0,
        },
      ],
      summary: {
        totalOrganicAmount: 0,
        netProfit: 0,
        netMargin: 0,
      },
    });

    expect(result.items[0]?.organicUnitsAmount).toBeNull();
    expect(result.items[0]?.organicUnitsQuantity).toBeNull();
    expect(result.summary.totalOrganicAmount).toBeNull();
    expect(result.items[0]?.fees).toBeNull();
    expect(result.items[0]?.shipping).toBeNull();
    expect(result.items[0]?.accountTax).toBeNull();
    expect(result.items[0]?.netProfit).toBeNull();
    expect(result.items[0]?.attributionModels).toEqual(["DIRECT_BROAD_INCLUSIVE"]);
    expect(result.summary.netProfit).toBeNull();
  });

  it("preserva financeiros derivados das vendas mesmo quando a Shopee Ads não os fornece", () => {
    const result = normalizeItemsResponse({
      meta: { metricAvailability: { financials: "unavailable" } },
      items: [
        {
          itemId: "SHP-1",
          campaignId: "campaign-1",
          marketplaceAccountId: "shopee-account",
          marketplace: "SHOPEE",
          metricAvailability: { financials: "derived" },
          fees: 561.73,
          shipping: 1.28,
          accountTax: 110.84,
          netProfit: 112.38,
          netMargin: 6.8,
        },
      ],
      summary: { radar: {} },
    });

    expect(result.items[0]).toMatchObject({
      fees: 561.73,
      shipping: 1.28,
      accountTax: 110.84,
      netProfit: 112.38,
      netMargin: 6.8,
    });
  });

  it("calcula os fallbacks do resumo de anúncios quando todas as métricas existem", () => {
    const result = normalizeItemsResponse({
      items: [
        {
          itemId: "item-1",
          adSpend: 20,
          totalAmount: 100,
          organicUnitsAmount: 30,
          netProfit: 40,
          goalStatus: "inside",
          decisionBucket: "ready_to_scale",
          health: "excellent",
        },
        {
          itemId: "item-2",
          adSpend: 0,
          totalAmount: 0,
          organicUnitsAmount: 10,
          netProfit: 5,
          goalStatus: "outside",
          decisionBucket: "paused",
          health: "critical",
          thumbnail: "https://example.test/item.jpg",
        },
      ],
      summary: { radar: {} },
    });

    expect(result.summary).toMatchObject({
      activeItems: 1,
      totalAdSpend: 20,
      totalAmount: 100,
      totalOrganicAmount: 40,
      avgRoas: 5,
      avgAcos: 20,
      netProfit: 45,
    });
    expect(result.summary.radar.scaleOpportunityCount).toBe(1);
    expect(result.summary.radar.pausedCount).toBe(1);
    expect(result.items[1]?.thumbnail).toContain("example.test");
  });

  it("invalida o somatório financeiro quando qualquer linha necessária está ausente", () => {
    const result = aggregateAdsProfitBreakdown([
      {
        totalRevenue: 100,
        productCost: 30,
        adSpend: 10,
        fees: 12,
        shipping: 5,
        accountTax: 4,
        netProfit: 39,
      },
      {
        totalRevenue: 80,
        productCost: 20,
        adSpend: 8,
        fees: null,
        shipping: 4,
        accountTax: 3,
        netProfit: null,
      },
    ]);

    expect(result.fees).toBeNull();
    expect(result.netProfit).toBeNull();
    expect(result.shipping).toBe(9);
    expect(result.accountTax).toBe(7);
  });
});

describe("cliente server-side de Ads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(cookies).mockResolvedValue({
      get: vi.fn(() => ({ value: "session-token" })),
    } as never);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("encaminha todos os filtros e normaliza overview, campanhas, anúncios e live cost", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ noAds: true }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ campaigns: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ items: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ hasData: false }) });
    vi.stubGlobal("fetch", fetchMock);
    const params = {
      companyId: "company 1",
      period: "7d",
      marketplace: "SHOPEE",
      dateFrom: "2026-08-01",
      dateTo: "2026-08-24",
      campaignId: "campaign/1",
      marketplaceAccountId: "account-1",
    };

    await fetchAdsOverview(params);
    await fetchAdsCampaigns(params);
    await fetchAdsItems(params);
    const controller = new AbortController();
    await fetchAdsLiveCost(params, { signal: controller.signal });

    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("companyId=company+1");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("marketplaceAccountId=account-1");
    expect(fetchMock.mock.calls[3]?.[1]).toMatchObject({ signal: controller.signal });
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      headers: { Authorization: "Bearer session-token" },
      cache: "no-store",
    });
  });

  it("preserva status HTTP como erro tipado em cada leitura", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    vi.stubGlobal("fetch", fetchMock);

    for (const operation of [
      () => fetchAdsOverview({}),
      () => fetchAdsCampaigns({}),
      () => fetchAdsItems({}),
      () => fetchAdsLiveCost({}),
    ]) {
      await expect(operation()).rejects.toMatchObject({ status: 503 });
    }
  });

  it("normaliza detalhe de campanha e distingue 404 de falhas temporárias", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          hasDataInPeriod: false,
          marketplace: "SHOPEE",
          marketplaceAccountId: "account-1",
          meta: {
            metricAvailability: {
              organicRevenue: "unavailable",
              organicUnits: "unavailable",
              sov: "unavailable",
            },
            attributionModels: ["DIRECT_BROAD_INCLUSIVE"],
          },
          campaign: {
            campaignId: "campaign-1",
            campaignName: "Campanha",
            campaignType: "SHOP_GMV_MAX",
            health: "invalid",
          },
          kpis: { adSpend: 10, totalAmount: 20 },
          chartData: [{ date: "2026-08-24", organicUnitsAmount: 0 }],
          items: [
            {
              itemId: "item-1",
              campaignId: "campaign-1",
              marketplace: "SHOPEE",
            },
          ],
        }),
      })
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce({ ok: false, status: 502 });
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchAdsCampaignDetail("campaign-1", {
      marketplaceAccountId: "account-1",
      period: "7d",
    });
    expect(result.hasDataInPeriod).toBe(false);
    expect(result.campaign.campaignType).toBe("SHOP_GMV_MAX");
    expect(result.campaign.health).toBeNull();
    expect(result.kpis.organicUnitsAmount).toBeNull();
    expect(result.chartData[0]?.organicUnitsAmount).toBeNull();
    expect(result.items[0]?.marketplace).toBe("SHOPEE");

    await expect(fetchAdsCampaignDetail("missing", {})).rejects.toMatchObject({
      status: 404,
    });
    await expect(fetchAdsCampaignDetail("failed", {})).rejects.toMatchObject({
      status: 502,
    });
  });
});

describe("normalização do gasto intradiário", () => {
  it("preserva cobertura parcial, buckets e ausência de valor", () => {
    const result = normalizeAdsLiveCostResponse({
      mode: "intraday_cumulative",
      hasData: true,
      amount: null,
      currency: null,
      sourceDate: "2026-08-25",
      capturedAt: "2026-08-25T14:00:00.000Z",
      freshness: "partial",
      coverage: {
        expectedAccounts: 3,
        successfulAccounts: 1,
        failedAccounts: 1,
        unsupportedAccounts: 1,
      },
      updateIntervalMinutes: 60,
      series: [
        { bucketStart: "2026-08-25T13:00:00.000Z", amount: 28, currency: "BRL" },
        { bucketStart: "2026-08-25T14:00:00.000Z" },
      ],
      currencyBreakdown: [
        { currency: "BRL", amount: 28, accountCount: 1 },
        { currency: "USD", amount: 5, accountCount: 1 },
      ],
    });

    expect(result.freshness).toBe("partial");
    expect(result.coverage).toEqual({
      expectedAccounts: 3,
      successfulAccounts: 1,
      failedAccounts: 1,
      unsupportedAccounts: 1,
    });
    expect(result.amount).toBeNull();
    expect(result.history[1]?.amount).toBeNull();
    expect(result.history[0]?.bucketStart).toBe("2026-08-25T13:00:00.000Z");
    expect(result.currencyBreakdown).toHaveLength(2);
  });

  it("aceita histórico legado, breakdown opcional e descarta entradas inválidas", () => {
    const result = normalizeAdsLiveCostResponse({
      isStale: true,
      history: [
        {
          capturedAt: "2026-08-25T13:15:00.000Z",
          amount: 10,
          currency: "BRL",
          breakdown: [
            {
              marketplaceAccountId: "account-1",
              marketplace: "SHOPEE",
              amount: 10,
              currency: "BRL",
            },
            { amount: "inválido", currency: "BRL" },
          ],
        },
        { amount: 20, currency: "BRL" },
      ],
      currencyBreakdown: [
        { currency: "BRL", amount: 10, accountCount: -2 },
        { currency: "", amount: 10 },
      ],
    });

    expect(result.hasData).toBe(true);
    expect(result.freshness).toBe("stale");
    expect(result.history).toHaveLength(1);
    expect(result.history[0]?.breakdown).toEqual([
      {
        marketplaceAccountId: "account-1",
        marketplace: "SHOPEE",
        amount: 10,
        currency: "BRL",
      },
    ]);
    expect(result.currencyBreakdown).toEqual([
      { currency: "BRL", amount: 10, accountCount: 0 },
    ]);
  });

  it("usa defaults indisponíveis sem fabricar captura ou valor", () => {
    const result = normalizeAdsLiveCostResponse(null);

    expect(result).toMatchObject({
      mode: "intraday_cumulative",
      hasData: false,
      amount: null,
      currency: null,
      freshness: "unavailable",
      updateIntervalMinutes: 60,
      history: [],
      currencyBreakdown: [],
    });
  });
});
