import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RevenueForecastResult } from "../../../../apps/web/lib/types/dashboard";

vi.mock("@/app/dashboard/previsao/_components/revenue-forecast-chart", () => ({
  RevenueForecastChart: ({ showProjection }: { showProjection: boolean }) =>
    <div data-testid="forecast-chart" data-show-projection={String(showProjection)} />,
}));

import { RevenueForecastContent } from "../../../../apps/web/app/dashboard/previsao/_components/revenue-forecast-content";

afterEach(cleanup);

const forecast: RevenueForecastResult = {
  status: "ready",
  asOfDate: "2026-10-10",
  monthStart: "2026-10-01",
  monthEnd: "2026-10-31",
  sampleFrom: "2026-10-03",
  sampleTo: "2026-10-09",
  sampleDays: 7,
  remainingDays: 21,
  realized: 3450,
  sampleRevenue: 2450,
  dailyAverage: 350,
  projectedRemaining: 7350,
  projectedTotal: 10800,
  channels: [
    { marketplaceAccountId: "ml-1", marketplace: "MERCADO_LIVRE", label: "Loja ML", realized: 2050, projectedTotal: 5200 },
    { marketplaceAccountId: "sh-1", marketplace: "SHOPEE", label: "Loja Shopee", realized: 1400, projectedTotal: 5600 },
  ],
  chart: [],
};

describe("RevenueForecastContent", () => {
  it("explica cálculo, dados realizados, dias restantes e canais", () => {
    render(<RevenueForecastContent forecast={forecast} />);
    expect(screen.getByText(/R\$\s*10\.800,00/)).toBeTruthy();
    expect(screen.getByText("Já vendido neste mês")).toBeTruthy();
    expect(screen.getByText(/Estimado para os próximos 21 dias/)).toBeTruthy();
    expect(screen.getByText("Como calculamos")).toBeTruthy();
    expect(screen.getByText(/entre 03\/10 e 09\/10/)).toBeTruthy();
    expect(screen.getByText("Loja ML")).toBeTruthy();
    expect(screen.getByText("Loja Shopee")).toBeTruthy();
    expect(screen.getByTestId("forecast-chart")).toBeTruthy();
  });

  for (const [status, title] of [
    ["no_accounts", "Nenhuma conta no escopo"],
    ["no_sales", "Ainda não há base para estimar"],
  ] as const) {
    it(`apresenta estado ${status} sem número projetado`, () => {
      render(<RevenueForecastContent forecast={{ ...forecast, status }} />);
      expect(screen.getByText(title)).toBeTruthy();
      expect(screen.queryByText(/R\$\s*10\.800,00/)).toBeNull();
    });
  }

  it("preserva leitura simples com uma conta e exibe realizado sem base para previsão", () => {
    render(<RevenueForecastContent forecast={{ ...forecast, channels: forecast.channels.slice(0, 1) }} />);
    expect(screen.queryByText("Previsão por canal")).toBeNull();
    cleanup();
    render(<RevenueForecastContent forecast={{ ...forecast, status: "no_sales" }} />);
    expect(screen.getByText(/Já vendido neste mês:/)).toBeTruthy();
  });

  it("no último dia mostra o valor registrado sem prometer dias futuros", () => {
    render(<RevenueForecastContent forecast={{
      ...forecast, asOfDate: "2026-10-31", remainingDays: 0,
      projectedRemaining: 0, projectedTotal: forecast.realized,
    }} />);
    expect(screen.getByText(/Vendido até agora em outubro de 2026/)).toBeTruthy();
    expect(screen.queryByText(/Estimado para os próximos/)).toBeNull();
    expect(screen.getByTestId("forecast-chart").getAttribute("data-show-projection")).toBe("false");
  });
});
