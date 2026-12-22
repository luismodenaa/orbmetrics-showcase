import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("framer-motion", () => ({ useReducedMotion: () => false }));
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  LineChart: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  CartesianGrid: () => null,
  XAxis: ({ tickFormatter }: { tickFormatter: (value: string) => string }) => <span>{tickFormatter("2026-10-10")}</span>,
  YAxis: ({ tickFormatter }: { tickFormatter: (value: number) => string }) => <span>{tickFormatter(10000)}</span>,
  Tooltip: ({ formatter, labelFormatter }: { formatter: (value: number, name: string) => string[]; labelFormatter: (label: string) => string }) =>
    <span>{formatter(100, "actual")[1]} {formatter(200, "projected")[1]} {labelFormatter("2026-10-10")}</span>,
  Line: () => null,
}));

import { RevenueForecastChart } from "../../../../apps/web/app/dashboard/previsao/_components/revenue-forecast-chart";

afterEach(cleanup);

describe("RevenueForecastChart", () => {
  it("distingue realizado de estimado e descreve o gráfico", () => {
    render(<RevenueForecastChart data={[{ date: "2026-10-10", actual: 100, projected: 100 }]} />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("vendas registradas");
    expect(screen.getByText(/Realizado Estimado 10\/10/)).toBeTruthy();
    expect(screen.getByText("Vendido")).toBeTruthy();
    expect(screen.getByText("Estimado")).toBeTruthy();
  });

  it("oculta a legenda de estimativa quando não há dias futuros", () => {
    render(<RevenueForecastChart data={[]} showProjection={false} />);
    const legend = within(screen.getByLabelText("Legenda do gráfico"));
    expect(legend.getByText("Vendido")).toBeTruthy();
    expect(legend.queryByText("Estimado")).toBeNull();
  });
});
