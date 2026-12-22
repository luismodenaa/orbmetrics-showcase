import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const useDashboardFilters = vi.hoisted(() => vi.fn());

vi.mock("@/app/dashboard/_hooks/use-dashboard-filters", () => ({ useDashboardFilters }));
vi.mock("@/app/dashboard/_components/global-filter-bar", () => ({
  GlobalFilterBar: ({ showDateFilter, leading }: { showDateFilter?: boolean; leading?: ReactNode }) => (
    <div data-testid="global-filters">
      <span>{showDateFilter === false ? "Somente escopo" : "Escopo e período"}</span>
      {leading}
    </div>
  ),
}));
vi.mock("@/app/dashboard/_components/ads-live-cost-drawer", () => ({
  AdsLiveCostDrawer: () => <span>Ads ao vivo</span>,
}));

import { DashboardHeader } from "../../../../apps/web/app/dashboard/_components/dashboard-header";

afterEach(() => {
  cleanup();
  useDashboardFilters.mockReset();
});

function filters() {
  return {
    period: "7d", setPeriod: vi.fn(), dateFrom: undefined, dateTo: undefined,
    isCustom: false, setCustomRange: vi.fn(), marketplace: undefined,
    companyId: undefined, marketplaceAccountId: undefined, setScope: vi.fn(),
    isPending: false,
  };
}

describe("DashboardHeader na previsão", () => {
  it("reutiliza os filtros de escopo sem período e sem custo de Ads", () => {
    useDashboardFilters.mockReturnValue(filters());
    render(<DashboardHeader title="Previsão" description="Fechamento do mês" filterMode="scope" />);
    expect(useDashboardFilters).toHaveBeenCalledWith({ persistDateFilter: false });
    expect(screen.getByText("Somente escopo")).toBeTruthy();
    expect(screen.queryByText("Ads ao vivo")).toBeNull();
  });

  it("preserva o cabeçalho padrão das outras páginas", () => {
    useDashboardFilters.mockReturnValue(filters());
    render(<DashboardHeader />);
    expect(useDashboardFilters).toHaveBeenCalledWith({ persistDateFilter: true });
    expect(screen.getByText("Escopo e período")).toBeTruthy();
    expect(screen.getByText("Ads ao vivo")).toBeTruthy();
  });
});
