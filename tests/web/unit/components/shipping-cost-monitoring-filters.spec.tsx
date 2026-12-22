import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getDashboardPresetRange } from "@/app/dashboard/_components/dashboard-date-filter";
import {
  ShippingCostEventFilters,
  ShippingCostMonitoringFiltersBar,
} from "@/app/dashboard/gestao/fretes/_components/shipping-cost-monitoring-filters";
import type { ShippingCostMonitoringFilters } from "@/lib/types/shipping-cost-monitoring";

vi.mock("@/app/dashboard/_components/global-filter-bar", () => ({
  GlobalFilterBar: (props: {
    period: string;
    dateFrom?: string;
    dateTo?: string;
    onScopeChange: (
      accountId?: string,
      marketplace?: string,
      companyId?: string,
    ) => void;
    onPeriodChange: (period: "7d") => void;
    onCustomRangeApply: (from: string, to: string) => void;
  }) => (
    <div>
      <span>{`Período ${props.period} ${props.dateFrom ?? "preset"} ${props.dateTo ?? "preset"}`}</span>
      <button
        type="button"
        onClick={() =>
          props.onScopeChange("account-2", "MERCADO_LIVRE", "company-2")
        }
      >
        Trocar escopo
      </button>
      <button type="button" onClick={() => props.onPeriodChange("7d")}>
        Escolher sete dias
      </button>
      <button
        type="button"
        onClick={() => props.onCustomRangeApply("2026-01-01", "2026-02-01")}
      >
        Aplicar intervalo
      </button>
    </div>
  ),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const BASE: ShippingCostMonitoringFilters = {
  dateFrom: "2026-01-01",
  dateTo: "2026-02-01",
  page: 3,
  pageSize: 25,
};

describe("filtros do monitoramento de frete", () => {
  it("propaga escopo, preset e intervalo customizado com paginação reiniciada", () => {
    const onChange = vi.fn();
    render(
      <ShippingCostMonitoringFiltersBar
        filters={BASE}
        loading={false}
        onChange={onChange}
      />,
    );
    expect(screen.getByText("Período 30d 2026-01-01 2026-02-01")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Trocar escopo" }));
    fireEvent.click(screen.getByRole("button", { name: "Escolher sete dias" }));
    fireEvent.click(screen.getByRole("button", { name: "Aplicar intervalo" }));
    expect(onChange.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        companyId: "company-2",
        marketplaceAccountId: "account-2",
        page: 1,
      }),
    );
    expect(onChange.mock.calls[1][0]).toEqual(
      expect.objectContaining({ ...getDashboardPresetRange("7d"), page: 1 }),
    );
    expect(onChange.mock.calls[2][0]).toEqual(
      expect.objectContaining({
        dateFrom: "2026-01-01",
        dateTo: "2026-02-01",
        page: 1,
      }),
    );
  });

  it("não envia datas customizadas quando o período corresponde a um preset", () => {
    const onChange = vi.fn();
    const range = getDashboardPresetRange("30d");
    render(
      <ShippingCostMonitoringFiltersBar
        filters={{ ...BASE, ...range }}
        loading
        onChange={onChange}
      />,
    );
    expect(screen.getByText("Período 30d preset preset")).toBeTruthy();
  });

  it("remove busca composta apenas por espaços e limpa o timer no unmount", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const view = render(
      <ShippingCostEventFilters filters={BASE} onChange={onChange} />,
    );
    fireEvent.change(screen.getByLabelText("Buscar anúncio ou pedido"), {
      target: { value: "   " },
    });
    vi.advanceTimersByTime(350);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ search: undefined }),
    );
    fireEvent.change(screen.getByLabelText("Buscar anúncio ou pedido"), {
      target: { value: "novo" },
    });
    view.unmount();
  });
});
