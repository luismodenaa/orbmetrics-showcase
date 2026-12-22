import { beforeEach, describe, expect, it, vi } from "vitest";
import { BILLING_FEATURES } from "@orbmetrics/core/billing/billing-features";

const mocks = vi.hoisted(() => ({
  fetchAdsCampaigns: vi.fn(),
  fetchAdsCampaignDetail: vi.fn(),
  fetchAdsItems: vi.fn(),
  getServerBillingFeatureAccess: vi.fn(),
}));

vi.mock("../../../../apps/web/lib/api/ads", () => ({
  fetchAdsCampaigns: mocks.fetchAdsCampaigns,
  fetchAdsCampaignDetail: mocks.fetchAdsCampaignDetail,
  fetchAdsItems: mocks.fetchAdsItems,
}));

vi.mock("../../../../apps/web/lib/server-billing-feature-access", () => ({
  getServerBillingFeatureAccess: mocks.getServerBillingFeatureAccess,
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

import AdsCampaignsPage from "../../../../apps/web/app/dashboard/ads/campanhas/page";
import AdsItemsPage from "../../../../apps/web/app/dashboard/ads/anuncios/page";
import CampaignDetailPage from "../../../../apps/web/app/dashboard/ads/campanhas/[campaignId]/page";

describe("bloqueio server-side das páginas avançadas de Ads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("não consulta campanhas quando o plano é insuficiente", async () => {
    mocks.getServerBillingFeatureAccess.mockResolvedValue({
      allowed: false,
      requiredPlan: "PRO",
    });

    const result = await AdsCampaignsPage({ searchParams: Promise.resolve({}) });

    expect(mocks.getServerBillingFeatureAccess).toHaveBeenCalledWith(
      BILLING_FEATURES.ADS_ADVANCED,
    );
    expect(mocks.fetchAdsCampaigns).not.toHaveBeenCalled();
    expect(result.props.requiredPlan).toBe("PRO");
  });

  it("não consulta anúncios nem detalhe de campanha quando o plano é insuficiente", async () => {
    mocks.getServerBillingFeatureAccess.mockResolvedValue({
      allowed: false,
      requiredPlan: "PRO",
    });

    const items = await AdsItemsPage({ searchParams: Promise.resolve({}) });
    const detail = await CampaignDetailPage({
      params: Promise.resolve({ campaignId: "campaign-1" }),
      searchParams: Promise.resolve({}),
    });

    expect(mocks.fetchAdsItems).not.toHaveBeenCalled();
    expect(mocks.fetchAdsCampaignDetail).not.toHaveBeenCalled();
    expect(items.props.requiredPlan).toBe("PRO");
    expect(detail.props.requiredPlan).toBe("PRO");
  });
});
