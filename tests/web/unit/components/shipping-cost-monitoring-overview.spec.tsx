import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ShippingCostMonitoringChart } from "@/app/dashboard/gestao/fretes/_components/shipping-cost-monitoring-chart";
import { ShippingCostEventFilters } from "@/app/dashboard/gestao/fretes/_components/shipping-cost-monitoring-filters";
import { ShippingCostMonitoringKpis } from "@/app/dashboard/gestao/fretes/_components/shipping-cost-monitoring-kpis";
import { ShippingCostMonitoringList } from "@/app/dashboard/gestao/fretes/_components/shipping-cost-monitoring-list";
import type {
  ShippingCostChangeEvent,
  ShippingCostMonitoringFilters,
  ShippingCostMonitoringSummary,
} from "@/lib/types/shipping-cost-monitoring";

vi.mock("framer-motion", () => ({ useReducedMotion: () => true }));
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  LineChart: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CartesianGrid: () => null,
  Line: () => null,
  Tooltip: ({
    formatter,
    labelFormatter,
  }: {
    formatter?: (value: number) => unknown;
    labelFormatter?: (value: string) => unknown;
  }) => {
    formatter?.(2);
    labelFormatter?.("2026-09-10");
    return null;
  },
  XAxis: ({
    tickFormatter,
  }: {
    tickFormatter?: (value: string) => unknown;
  }) => {
    tickFormatter?.("2026-09-10");
    return null;
  },
  YAxis: () => null,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

const FILTERS: ShippingCostMonitoringFilters = {
  dateFrom: "2026-09-01",
  dateTo: "2026-09-11",
  page: 1,
  pageSize: 25,
};

const SUMMARY: ShippingCostMonitoringSummary = {
  monitoredCount: 47,
  confirmedIncreases: 2,
  confirmedDecreases: 1,
  suspectedCount: 3,
  estimatedMonthlyImpactCents: 240,
  history: [
    {
      date: "2026-09-10",
      confirmedIncreases: 2,
      confirmedDecreases: 1,
      suspectedCount: 3,
    },
    {
      date: "2026-09-11",
      confirmedIncreases: 0,
      confirmedDecreases: 0,
      suspectedCount: 0,
    },
  ],
};

function event(
  overrides: Partial<ShippingCostChangeEvent> = {},
): ShippingCostChangeEvent {
  return {
    id: "event-1",
    marketplace: "MERCADO_LIVRE",
    marketplaceAccountId: "account-1",
    externalItemId: "MLB123",
    itemTitle: "Suporte para monitor",
    itemSku: "SUP-01",
    systemStatus: "SUSPECTED",
    reviewStatus: "PENDING",
    detectedAt: "2026-09-11T12:00:00.000Z",
    previousCostCents: 665,
    currentCostCents: 695,
    differenceCents: 30,
    differencePercent: 4.5,
    estimatedMonthlyImpactCents: 300,
    causeHint: "UNKNOWN",
    evidenceCount: 1,
    ...overrides,
  };
}

describe("visão do monitoramento de frete", () => {
  it("separa a detecção automática da revisão e preserva valores e ações", () => {
    const onOpen = vi.fn();
    render(
      <ShippingCostMonitoringList
        loading={false}
        onOpen={onOpen}
        items={[
          event(),
          event({
            id: "event-2",
            itemTitle: "Capa de banco",
            systemStatus: "CONFIRMED",
            reviewStatus: "VERIFIED",
            differenceCents: -30,
            differencePercent: -4.3,
            evidenceCount: 2,
          }),
          event({
            id: "event-3",
            itemTitle: "Moldura",
            itemSku: null,
            variationKey: "COR-PRETA",
            systemStatus: "DISMISSED",
            reviewStatus: "IGNORED",
            differenceCents: 0,
            differencePercent: null,
          }),
        ]}
      />,
    );

    expect(screen.getAllByText("Detecção OrbMetrics").length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText("Sua revisão").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Aguarda outro envio").length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText("Verificada").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ignorada").length).toBeGreaterThan(0);
    const suspectedRow = screen
      .getAllByText("Suporte para monitor")[0]
      .closest("tr");
    expect(suspectedRow).not.toBeNull();
    expect(within(suspectedRow!).getByText("R$ 3,00")).toBeTruthy();
    fireEvent.click(
      screen.getAllByRole("button", {
        name: /Analisar Suporte para monitor/,
      })[0],
    );
    expect(onOpen).toHaveBeenCalledWith(
      expect.objectContaining({ id: "event-1" }),
    );
  });

  it("mostra skeleton da lista sem expor uma tabela vazia", () => {
    render(<ShippingCostMonitoringList loading items={[]} onOpen={vi.fn()} />);
    expect(
      screen.getByRole("status", { name: "Carregando alterações de frete" }),
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("aplica filtros de evento e limpa busca e estados juntos", () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const { rerender } = render(
      <ShippingCostEventFilters filters={FILTERS} onChange={onChange} />,
    );
    fireEvent.change(screen.getByLabelText("Buscar anúncio ou pedido"), {
      target: { value: "MLB123" },
    });
    vi.advanceTimersByTime(350);
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ search: "MLB123", page: 1 }),
    );

    rerender(
      <ShippingCostEventFilters
        filters={{ ...FILTERS, search: "MLB123", reviewStatus: "PENDING" }}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: undefined, reviewStatus: undefined }),
    );
  });

  it.each([
    ["Detecção OrbMetrics", "Confirmadas", { systemStatus: "CONFIRMED" }],
    ["Variação do frete", "Reduções", { direction: "DECREASE" }],
    ["Sua revisão", "Verificadas", { reviewStatus: "VERIFIED" }],
  ] as const)(
    "altera o filtro %s por controle acessível",
    (label, option, expected) => {
      const onChange = vi.fn();
      render(
        <ShippingCostEventFilters filters={FILTERS} onChange={onChange} />,
      );
      fireEvent.click(screen.getByRole("button", { name: label }));
      fireEvent.click(screen.getByRole("option", { name: option }));
      expect(onChange).toHaveBeenCalledWith(expect.objectContaining(expected));
    },
  );

  it("remove filtros categóricos sem depender de uma busca ativa", () => {
    const onChange = vi.fn();
    render(
      <ShippingCostEventFilters
        filters={{ ...FILTERS, systemStatus: "CONFIRMED" }}
        onChange={onChange}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Detecção OrbMetrics" }),
    );
    fireEvent.click(screen.getByRole("option", { name: "Todas as detecções" }));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ systemStatus: undefined }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ systemStatus: undefined }),
    );
  });

  it("apresenta resumo compacto e skeleton durante atualização", () => {
    const { rerender } = render(
      <ShippingCostMonitoringKpis summary={SUMMARY} loading={false} />,
    );
    expect(screen.getByText("47")).toBeTruthy();
    expect(screen.getByText(/R\$\s*2,40/)).toBeTruthy();
    rerender(<ShippingCostMonitoringKpis loading />);
    expect(
      screen.getByRole("status", { name: "Carregando resumo de frete" }),
    ).toBeTruthy();
    rerender(<ShippingCostMonitoringKpis loading={false} />);
    expect(screen.queryByText("47")).toBeNull();
    rerender(
      <ShippingCostMonitoringKpis
        loading={false}
        summary={{ ...SUMMARY, estimatedMonthlyImpactCents: 0 }}
      />,
    );
    expect(screen.getByText(/R\$\s*0,00/)).toBeTruthy();
  });

  it("mostra série real, resumo textual e tabela acessível", () => {
    render(<ShippingCostMonitoringChart summary={SUMMARY} />);
    expect(screen.getByText("Alterações ao longo do tempo")).toBeTruthy();
    expect(screen.getByText(/2 aumentos confirmados/)).toBeTruthy();
    fireEvent.click(screen.getByText("Ver dados por dia"));
    expect(screen.getByRole("table")).toBeTruthy();
    expect(screen.getByText("10/09/2026")).toBeTruthy();
  });

  it("distingue loading, indisponibilidade e período realmente vazio", () => {
    const retry = vi.fn();
    const { rerender } = render(<ShippingCostMonitoringChart loading />);
    expect(
      screen.getByRole("status", {
        name: "Carregando histórico de alterações de frete",
      }),
    ).toBeTruthy();
    rerender(<ShippingCostMonitoringChart summary={null} onRetry={retry} />);
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(retry).toHaveBeenCalledOnce();
    rerender(<ShippingCostMonitoringChart summary={null} />);
    expect(
      screen.queryByRole("button", { name: "Tentar novamente" }),
    ).toBeNull();
    rerender(
      <ShippingCostMonitoringChart
        summary={{
          ...SUMMARY,
          history: [
            {
              date: "2026-09-11",
              confirmedIncreases: 0,
              confirmedDecreases: 0,
              suspectedCount: 0,
            },
          ],
        }}
      />,
    );
    expect(
      screen.getByText("Nenhuma alteração detectada no período selecionado."),
    ).toBeTruthy();
  });
});
